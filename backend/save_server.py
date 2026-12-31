#!/usr/bin/env python3
"""
Vanguard Vector - Python SQLite Save-State & Telemetry Backend
Zero external dependencies (uses Python 3 standard library: http.server, sqlite3, json).
"""

import argparse
import json
import math
import os
import re
import sqlite3
import sys
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

DB_PATH = os.environ.get(
    "DB_PATH",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "game_saves.db"),
)
DB_LOCK = threading.Lock()
RATE_LOCK = threading.Lock()
LAST_SCORE_SUBMIT_AT: dict[str, float] = {}

MAX_REQUEST_BYTES = 1024 * 1024  # 1 MB
MAX_CHECKPOINT_JSON_BYTES = 256 * 1024  # 256 KB
MAX_WAVE = 30
MAX_MULTIPLIER = 10
MAX_KILLS_PER_RUN = 1500
MAX_SCORE_PER_RUN = 1_500_000
MAX_CREDITS_PER_RUN = 6_000
MAX_STAT_VALUE = 2000.0
MAX_LASER_LEVEL = 10
SCORE_COOLDOWN_SECONDS = 1.0
BASE_REVIVE_COST = 1000
MAX_REVIVE_DOUBLINGS = 20


def compute_revive_cost(revives_used: int) -> int:
    count = max(0, min(int(revives_used), MAX_REVIVE_DOUBLINGS))
    return BASE_REVIVE_COST * (2 ** count)

PLAYER_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{8,64}$")
SLOT_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,32}$")
SECTOR_MODE_RE = re.compile(r"^[a-zA-Z0-9_-]{1,32}$")

VALID_JETS = (
    "vanguard",
    "phantom",
    "valkyrie",
    "chrono",
    "cyber_kitsune",
    "ronin_x",
    "netrunner",
    "shogun_mk9",
)
VALID_UPGRADES = {
    "hull_upgrade": "hull_upgrade",
    "shield_upgrade": "shield_upgrade",
    "laser_upgrade": "laser_upgrade",
}
SKIN_COSTS = {
    "factory": 0,
    "cyber_cobalt": 0,
    "emerald_matrix": 0,
    "carbon_stealth": 250,
    "crimson_vortex": 320,
    "solar_gold": 400,
    "holo_magenta": 500,
    "quantum_prism": 550,
    "arctic_chrome": 650,
    "void_obsidian": 750,
}
TRAIL_COSTS = {
    "jet_default": 0,
    "hyper_aqua": 0,
    "cyan_ion": 150,
    "crimson_flare": 200,
    "acid_emerald": 250,
    "plasma_cobalt": 280,
    "solar_gold": 300,
    "ultraviolet": 350,
    "cyber_prism": 400,
    "antimatter_violet": 450,
}
MOD_COSTS = {
    "shield_siphon": 220,
    "extended_overdrive": 260,
    "twin_homing_pods": 320,
    "afterburner_capacitor": 240,
    "reactive_plating": 280,
    "fragment_magnet": 180,
}
VALID_BADGES = {
    "first_clear",
    "dodge_master",
    "hazard_survivor",
    "ring_ace",
    "savior",
    "blackout_hunter",
    "cargo_dodger",
    "ambush_breaker",
    "mission_triple",
    "power_collector",
    "enemy_scholar",
    "sector_veteran",
}


def merge_player_badges(cur: sqlite3.Cursor, player_id: str, incoming) -> None:
    if not isinstance(incoming, list) or not incoming:
        return
    clean = [str(b) for b in incoming if isinstance(b, str) and b in VALID_BADGES]
    if not clean:
        return
    cur.execute("SELECT unlocked_badges_json FROM pilot_profile WHERE player_id = ?", (player_id,))
    row = cur.fetchone()
    try:
        existing = json.loads(row["unlocked_badges_json"]) if row and row["unlocked_badges_json"] else []
        if not isinstance(existing, list):
            existing = []
    except Exception:
        existing = []
    merged = sorted({b for b in existing if isinstance(b, str) and b in VALID_BADGES}.union(clean))
    cur.execute(
        "UPDATE pilot_profile SET unlocked_badges_json = ? WHERE player_id = ?",
        (json.dumps(merged), player_id),
    )


class BadRequestError(Exception):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def get_table_columns(cur: sqlite3.Cursor, table: str) -> set[str]:
    cur.execute(f"PRAGMA table_info({table})")
    return {row[1] for row in cur.fetchall()}


def ensure_column(cur: sqlite3.Cursor, table: str, column: str, definition: str) -> None:
    if column not in get_table_columns(cur, table):
        cur.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def table_exists(cur: sqlite3.Cursor, table: str) -> bool:
    cur.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (table,))
    return cur.fetchone() is not None


def parse_int(
    value,
    field: str,
    *,
    default: int = 0,
    min_val: int | None = None,
    max_val: int | None = None,
    clamp: bool = False,
) -> int:
    if value is None:
        num = default
    elif isinstance(value, bool):
        raise BadRequestError(f"Field '{field}' must be an integer")
    elif isinstance(value, int):
        num = value
    elif isinstance(value, float):
        if not math.isfinite(value) or not value.is_integer():
            raise BadRequestError(f"Field '{field}' must be an integer")
        num = int(value)
    elif isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            num = default
        else:
            try:
                num = int(stripped)
            except ValueError as exc:
                raise BadRequestError(f"Field '{field}' must be a valid integer") from exc
    else:
        raise BadRequestError(f"Field '{field}' must be an integer")

    if clamp:
        if min_val is not None:
            num = max(min_val, num)
        if max_val is not None:
            num = min(max_val, num)
    else:
        if min_val is not None and num < min_val:
            raise BadRequestError(f"Field '{field}' must be >= {min_val}")
        if max_val is not None and num > max_val:
            raise BadRequestError(f"Field '{field}' must be <= {max_val}")
    return num


def parse_float(
    value,
    field: str,
    *,
    default: float = 0.0,
    min_val: float | None = None,
    max_val: float | None = None,
    clamp: bool = False,
) -> float:
    if value is None:
        num = float(default)
    elif isinstance(value, bool):
        raise BadRequestError(f"Field '{field}' must be a number")
    elif isinstance(value, (int, float)):
        num = float(value)
    elif isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            num = float(default)
        else:
            try:
                num = float(stripped)
            except ValueError as exc:
                raise BadRequestError(f"Field '{field}' must be a valid number") from exc
    else:
        raise BadRequestError(f"Field '{field}' must be a number")

    if not math.isfinite(num):
        raise BadRequestError(f"Field '{field}' must be a finite number")

    if clamp:
        if min_val is not None:
            num = max(min_val, num)
        if max_val is not None:
            num = min(max_val, num)
    else:
        if min_val is not None and num < min_val:
            raise BadRequestError(f"Field '{field}' must be >= {min_val}")
        if max_val is not None and num > max_val:
            raise BadRequestError(f"Field '{field}' must be <= {max_val}")
    return num


def parse_bool(value, default: bool = False) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    raise BadRequestError("Expected a boolean value")


def parse_pilot_name(value) -> str:
    if value is None:
        return "VANGUARD-01"
    if not isinstance(value, str):
        raise BadRequestError("Field 'pilot_name' must be a string")
    cleaned = re.sub(r"[^a-zA-Z0-9 _\-']", "", value).strip()[:24]
    return cleaned or "VANGUARD-01"


def parse_slot_id(value, fallback: str | None = "autosave") -> str:
    if value is None:
        if fallback is not None:
            return fallback
        raise BadRequestError("Missing slot parameter")
    if not isinstance(value, str):
        raise BadRequestError("Field 'slot_id' must be a string")
    cleaned = value.strip()
    if not SLOT_ID_RE.match(cleaned):
        raise BadRequestError("Invalid slot_id format")
    return cleaned


def parse_sector_mode(value) -> str:
    if value is None:
        return "emerald_trench"
    if not isinstance(value, str):
        raise BadRequestError("Field 'sector_mode' must be a string")
    cleaned = value.strip()
    if not SECTOR_MODE_RE.match(cleaned):
        return "emerald_trench"
    return cleaned


def parse_jet_id(value) -> str:
    if value is None:
        return "vanguard"
    if not isinstance(value, str):
        raise BadRequestError("Field 'selected_jet' must be a string")
    cleaned = value.strip()
    return cleaned if cleaned in VALID_JETS else "vanguard"


def init_db() -> None:
    db_directory = os.path.dirname(os.path.abspath(DB_PATH))
    os.makedirs(db_directory, exist_ok=True)
    with DB_LOCK:
        conn = get_conn()
        try:
            cur = conn.cursor()

            # Migrate legacy single-player pilot_profile table (id=1) to player_id primary key
            if table_exists(cur, "pilot_profile") and "player_id" not in get_table_columns(cur, "pilot_profile"):
                cur.execute("ALTER TABLE pilot_profile RENAME TO pilot_profile_legacy")
                cur.execute(
                    """
                    CREATE TABLE pilot_profile (
                        player_id TEXT PRIMARY KEY,
                        pilot_name TEXT NOT NULL DEFAULT 'VANGUARD-01',
                        selected_jet TEXT NOT NULL DEFAULT 'vanguard',
                        selected_skin TEXT NOT NULL DEFAULT 'factory',
                        selected_trail TEXT NOT NULL DEFAULT 'jet_default',
                        unlocked_skins_json TEXT NOT NULL DEFAULT '["factory"]',
                        unlocked_trails_json TEXT NOT NULL DEFAULT '["jet_default"]',
                        unlocked_mods_json TEXT NOT NULL DEFAULT '[]',
                        equipped_mods_json TEXT NOT NULL DEFAULT '[]',
                        high_score INTEGER NOT NULL DEFAULT 0,
                        best_wave INTEGER NOT NULL DEFAULT 1,
                        total_kills INTEGER NOT NULL DEFAULT 0,
                        total_runs INTEGER NOT NULL DEFAULT 0,
                        credits INTEGER NOT NULL DEFAULT 0,
                        hull_upgrade INTEGER NOT NULL DEFAULT 0,
                        shield_upgrade INTEGER NOT NULL DEFAULT 0,
                        laser_upgrade INTEGER NOT NULL DEFAULT 0,
                        updated_at TEXT NOT NULL
                    )
                    """
                )
                legacy_cols = get_table_columns(cur, "pilot_profile_legacy")
                cur.execute("SELECT * FROM pilot_profile_legacy LIMIT 1")
                row = cur.fetchone()
                if row is not None:
                    r = dict(row)
                    cur.execute(
                        """
                        INSERT INTO pilot_profile (
                            player_id, pilot_name, selected_jet, selected_skin, selected_trail,
                            unlocked_skins_json, unlocked_trails_json, unlocked_mods_json, equipped_mods_json,
                            high_score, best_wave, total_kills, total_runs, credits,
                            hull_upgrade, shield_upgrade, laser_upgrade, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            "legacy-player-0001",
                            r.get("pilot_name", "VANGUARD-01"),
                            r.get("selected_jet", "vanguard"),
                            r.get("selected_skin", "factory") if "selected_skin" in legacy_cols else "factory",
                            r.get("selected_trail", "jet_default") if "selected_trail" in legacy_cols else "jet_default",
                            r.get("unlocked_skins_json", '["factory"]') if "unlocked_skins_json" in legacy_cols else '["factory"]',
                            r.get("unlocked_trails_json", '["jet_default"]') if "unlocked_trails_json" in legacy_cols else '["jet_default"]',
                            r.get("unlocked_mods_json", "[]") if "unlocked_mods_json" in legacy_cols else "[]",
                            r.get("equipped_mods_json", "[]") if "equipped_mods_json" in legacy_cols else "[]",
                            int(r.get("high_score", 0) or 0),
                            int(r.get("best_wave", 1) or 1),
                            int(r.get("total_kills", 0) or 0),
                            int(r.get("total_runs", 0) or 0),
                            int(r.get("credits", 0) or 0),
                            int(r.get("hull_upgrade", 0) or 0),
                            int(r.get("shield_upgrade", 0) or 0),
                            int(r.get("laser_upgrade", 0) or 0),
                            r.get("updated_at", utc_now_iso()),
                        ),
                    )
                cur.execute("DROP TABLE pilot_profile_legacy")
            else:
                cur.execute(
                    """
                    CREATE TABLE IF NOT EXISTS pilot_profile (
                        player_id TEXT PRIMARY KEY,
                        pilot_name TEXT NOT NULL DEFAULT 'VANGUARD-01',
                        selected_jet TEXT NOT NULL DEFAULT 'vanguard',
                        selected_skin TEXT NOT NULL DEFAULT 'factory',
                        selected_trail TEXT NOT NULL DEFAULT 'jet_default',
                        unlocked_skins_json TEXT NOT NULL DEFAULT '["factory"]',
                        unlocked_trails_json TEXT NOT NULL DEFAULT '["jet_default"]',
                        unlocked_mods_json TEXT NOT NULL DEFAULT '[]',
                        equipped_mods_json TEXT NOT NULL DEFAULT '[]',
                        high_score INTEGER NOT NULL DEFAULT 0,
                        best_wave INTEGER NOT NULL DEFAULT 1,
                        total_kills INTEGER NOT NULL DEFAULT 0,
                        total_runs INTEGER NOT NULL DEFAULT 0,
                        credits INTEGER NOT NULL DEFAULT 0,
                        hull_upgrade INTEGER NOT NULL DEFAULT 0,
                        shield_upgrade INTEGER NOT NULL DEFAULT 0,
                        laser_upgrade INTEGER NOT NULL DEFAULT 0,
                        updated_at TEXT NOT NULL
                    )
                    """
                )

            # Migrate legacy save_slots table to composite PRIMARY KEY (player_id, slot_id)
            if table_exists(cur, "save_slots") and "player_id" not in get_table_columns(cur, "save_slots"):
                cur.execute("ALTER TABLE save_slots RENAME TO save_slots_legacy")
                cur.execute(
                    """
                    CREATE TABLE save_slots (
                        player_id TEXT NOT NULL,
                        slot_id TEXT NOT NULL,
                        pilot_name TEXT NOT NULL,
                        selected_jet TEXT NOT NULL DEFAULT 'vanguard',
                        wave INTEGER NOT NULL,
                        score INTEGER NOT NULL,
                        multiplier INTEGER NOT NULL,
                        health REAL NOT NULL,
                        max_health REAL NOT NULL,
                        shield REAL NOT NULL,
                        max_shield REAL NOT NULL,
                        laser_level INTEGER NOT NULL,
                        kills INTEGER NOT NULL,
                        sector_mode TEXT NOT NULL,
                        payload_json TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        PRIMARY KEY (player_id, slot_id)
                    )
                    """
                )
                cur.execute(
                    """
                    INSERT OR IGNORE INTO save_slots (
                        player_id, slot_id, pilot_name, selected_jet, wave, score, multiplier,
                        health, max_health, shield, max_shield, laser_level, kills,
                        sector_mode, payload_json, updated_at
                    )
                    SELECT 'legacy-player-0001', slot_id, pilot_name,
                           COALESCE(selected_jet, 'vanguard'), wave, score, multiplier,
                           health, max_health, shield, max_shield, laser_level, kills,
                           sector_mode, payload_json, updated_at
                    FROM save_slots_legacy
                    """
                )
                cur.execute("DROP TABLE save_slots_legacy")
            else:
                cur.execute(
                    """
                    CREATE TABLE IF NOT EXISTS save_slots (
                        player_id TEXT NOT NULL,
                        slot_id TEXT NOT NULL,
                        pilot_name TEXT NOT NULL,
                        selected_jet TEXT NOT NULL DEFAULT 'vanguard',
                        wave INTEGER NOT NULL,
                        score INTEGER NOT NULL,
                        multiplier INTEGER NOT NULL,
                        health REAL NOT NULL,
                        max_health REAL NOT NULL,
                        shield REAL NOT NULL,
                        max_shield REAL NOT NULL,
                        laser_level INTEGER NOT NULL,
                        kills INTEGER NOT NULL,
                        sector_mode TEXT NOT NULL,
                        payload_json TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        PRIMARY KEY (player_id, slot_id)
                    )
                    """
                )

            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS high_scores (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    player_id TEXT NOT NULL DEFAULT '',
                    pilot_name TEXT NOT NULL,
                    selected_jet TEXT NOT NULL DEFAULT 'vanguard',
                    score INTEGER NOT NULL,
                    wave INTEGER NOT NULL,
                    kills INTEGER NOT NULL,
                    max_multiplier INTEGER NOT NULL,
                    accuracy REAL NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                )
                """
            )
            ensure_column(cur, "high_scores", "selected_jet", "TEXT NOT NULL DEFAULT 'vanguard'")
            ensure_column(cur, "high_scores", "player_id", "TEXT NOT NULL DEFAULT ''")
            ensure_column(cur, "pilot_profile", "unlocked_badges_json", "TEXT NOT NULL DEFAULT '[]'")
            ensure_column(cur, "pilot_profile", "run_revives", "INTEGER NOT NULL DEFAULT 0")

            cur.execute("CREATE INDEX IF NOT EXISTS idx_save_slots_player ON save_slots(player_id)")
            cur.execute("CREATE INDEX IF NOT EXISTS idx_high_scores_rank ON high_scores(score DESC, wave DESC)")
            conn.commit()
        finally:
            conn.close()


def ensure_player_profile(cur: sqlite3.Cursor, player_id: str) -> None:
    cur.execute("SELECT 1 FROM pilot_profile WHERE player_id = ?", (player_id,))
    if cur.fetchone() is None:
        cur.execute(
            """
            INSERT INTO pilot_profile (
                player_id, pilot_name, selected_jet, selected_skin, selected_trail,
                unlocked_skins_json, unlocked_trails_json, unlocked_mods_json, equipped_mods_json,
                high_score, best_wave, total_kills, total_runs, credits,
                hull_upgrade, shield_upgrade, laser_upgrade, updated_at
            ) VALUES (?, 'VANGUARD-01', 'vanguard', 'factory', 'jet_default', '["factory"]', '["jet_default"]', '[]', '[]', 0, 1, 0, 0, 0, 0, 0, 0, ?)
            """,
            (player_id, utc_now_iso()),
        )


def fetch_full_state(player_id: str) -> dict:
    with DB_LOCK:
        conn = get_conn()
        try:
            cur = conn.cursor()
            ensure_player_profile(cur, player_id)
            conn.commit()

            cur.execute(
                """
                SELECT rowid AS id, pilot_name, selected_jet, selected_skin, selected_trail,
                       unlocked_skins_json, unlocked_trails_json, unlocked_mods_json, equipped_mods_json,
                       unlocked_badges_json,
                       high_score, best_wave, total_kills, total_runs, credits,
                       hull_upgrade, shield_upgrade, laser_upgrade, run_revives, updated_at
                FROM pilot_profile
                WHERE player_id = ?
                """,
                (player_id,),
            )
            profile_row = cur.fetchone()
            profile = dict(profile_row) if profile_row else {}
            if profile:
                def parse_list(key: str, fallback: list) -> list:
                    raw = profile.pop(key, None)
                    if not raw:
                        return list(fallback)
                    try:
                        parsed = json.loads(raw)
                        return parsed if isinstance(parsed, list) else list(fallback)
                    except Exception:
                        return list(fallback)

                profile["unlocked_skins"] = parse_list("unlocked_skins_json", ["factory"])
                profile["unlocked_trails"] = parse_list("unlocked_trails_json", ["jet_default"])
                profile["unlocked_mods"] = parse_list("unlocked_mods_json", [])
                profile["equipped_mods"] = parse_list("equipped_mods_json", [])
                profile["unlocked_badges"] = parse_list("unlocked_badges_json", [])
                profile.setdefault("selected_skin", "factory")
                profile.setdefault("selected_trail", "jet_default")
                run_revives = max(0, int(profile.get("run_revives", 0) or 0))
                profile["run_revives"] = run_revives
                profile["next_revive_cost"] = compute_revive_cost(run_revives)

            cur.execute(
                """
                SELECT slot_id, pilot_name, selected_jet, wave, score, multiplier, health, max_health,
                       shield, max_shield, laser_level, kills, sector_mode, payload_json, updated_at
                FROM save_slots
                WHERE player_id = ?
                ORDER BY updated_at DESC
                """,
                (player_id,),
            )
            slots = []
            for row in cur.fetchall():
                item = dict(row)
                try:
                    item["payload"] = json.loads(item.pop("payload_json"))
                except Exception:
                    item["payload"] = {}
                slots.append(item)

            # Shared global leaderboard — never expose player_id
            cur.execute(
                """
                SELECT id, pilot_name, selected_jet, score, wave, kills, max_multiplier, accuracy, created_at
                FROM high_scores
                ORDER BY score DESC, wave DESC
                LIMIT 10
                """
            )
            leaderboard = [dict(r) for r in cur.fetchall()]
            return {
                "profile": profile,
                "slots": slots,
                "leaderboard": leaderboard,
            }
        finally:
            conn.close()


class SaveStateHandler(BaseHTTPRequestHandler):
    server_version = "VanguardPythonSaveServer/3.0"

    def log_message(self, format: str, *args) -> None:
        pass

    def send_json(self, status: int, data: dict) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def get_player_id(self) -> str:
        raw = (self.headers.get("X-Player-Id") or "").strip()
        if not raw or not PLAYER_ID_RE.match(raw):
            raise BadRequestError("Missing or invalid X-Player-Id header", 400)
        return raw

    def read_json_body(self) -> dict:
        raw_len = self.headers.get("Content-Length", "0")
        try:
            length = int(raw_len)
        except ValueError as exc:
            raise BadRequestError("Invalid Content-Length header", 400) from exc
        if length < 0:
            raise BadRequestError("Invalid Content-Length header", 400)
        if length > MAX_REQUEST_BYTES:
            raise BadRequestError("Request payload too large", 413)
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            raise BadRequestError(f"Invalid JSON payload: {exc}", 400) from exc
        if not isinstance(parsed, dict):
            raise BadRequestError("JSON body must be an object", 400)
        return parsed

    def do_GET(self) -> None:
        try:
            parsed = urlparse(self.path)
            path = parsed.path
            query = parse_qs(parsed.query)

            if path == "/api/health":
                self.send_json(
                    200,
                    {
                        "ok": True,
                        "backend": "python3-sqlite",
                        "python_version": sys.version.split()[0],
                        "db_path": os.path.basename(DB_PATH),
                    },
                )
                return

            if path == "/api/state":
                player_id = self.get_player_id()
                self.send_json(200, fetch_full_state(player_id))
                return

            if path == "/api/load":
                player_id = self.get_player_id()
                slot_id = parse_slot_id(query.get("slot", ["autosave"])[0])
                with DB_LOCK:
                    conn = get_conn()
                    try:
                        cur = conn.cursor()
                        cur.execute(
                            """
                            SELECT slot_id, pilot_name, selected_jet, wave, score, multiplier,
                                   health, max_health, shield, max_shield, laser_level, kills,
                                   sector_mode, payload_json, updated_at
                            FROM save_slots
                            WHERE player_id = ? AND slot_id = ?
                            """,
                            (player_id, slot_id),
                        )
                        row = cur.fetchone()
                        if row is None:
                            self.send_json(404, {"error": f"Save slot '{slot_id}' not found"})
                            return
                        data = dict(row)
                        try:
                            data["payload"] = json.loads(data.pop("payload_json"))
                        except Exception:
                            data["payload"] = {}
                        self.send_json(200, {"slot": data})
                    finally:
                        conn.close()
                return

            self.send_json(404, {"error": "Not found"})
        except BadRequestError as exc:
            self.send_json(exc.status, {"error": str(exc)})
        except Exception:
            self.send_json(500, {"error": "Internal server error"})

    def do_POST(self) -> None:
        try:
            parsed = urlparse(self.path)
            path = parsed.path
            player_id = self.get_player_id()
            body = self.read_json_body()

            if path == "/api/save":
                slot_id = parse_slot_id(body.get("slot_id"))
                pilot_name = parse_pilot_name(body.get("pilot_name"))
                selected_jet = parse_jet_id(body.get("selected_jet"))
                wave = parse_int(body.get("wave"), "wave", default=1, min_val=1, max_val=MAX_WAVE, clamp=True)
                score = parse_int(body.get("score"), "score", default=0, min_val=0, max_val=MAX_SCORE_PER_RUN)
                multiplier = parse_int(
                    body.get("multiplier"), "multiplier", default=1, min_val=1, max_val=MAX_MULTIPLIER, clamp=True
                )
                health = parse_float(body.get("health"), "health", default=100.0, min_val=0.0, max_val=MAX_STAT_VALUE, clamp=True)
                max_health = parse_float(
                    body.get("max_health"), "max_health", default=100.0, min_val=1.0, max_val=MAX_STAT_VALUE, clamp=True
                )
                shield = parse_float(body.get("shield"), "shield", default=100.0, min_val=0.0, max_val=MAX_STAT_VALUE, clamp=True)
                max_shield = parse_float(
                    body.get("max_shield"), "max_shield", default=100.0, min_val=1.0, max_val=MAX_STAT_VALUE, clamp=True
                )
                laser_level = parse_int(
                    body.get("laser_level"), "laser_level", default=1, min_val=1, max_val=MAX_LASER_LEVEL, clamp=True
                )
                kills = parse_int(body.get("kills"), "kills", default=0, min_val=0, max_val=MAX_KILLS_PER_RUN)
                sector_mode = parse_sector_mode(body.get("sector_mode"))
                payload = body.get("payload")
                if payload is None:
                    payload = {}
                if not isinstance(payload, dict):
                    raise BadRequestError("Field 'payload' must be an object")
                payload_json = json.dumps(payload)
                if len(payload_json.encode("utf-8")) > MAX_CHECKPOINT_JSON_BYTES:
                    raise BadRequestError("Checkpoint payload too large", 413)
                now = utc_now_iso()

                with DB_LOCK:
                    conn = get_conn()
                    try:
                        cur = conn.cursor()
                        ensure_player_profile(cur, player_id)
                        cur.execute(
                            """
                            INSERT INTO save_slots (
                                player_id, slot_id, pilot_name, selected_jet, wave, score, multiplier,
                                health, max_health, shield, max_shield,
                                laser_level, kills, sector_mode, payload_json, updated_at
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            ON CONFLICT(player_id, slot_id) DO UPDATE SET
                                pilot_name = excluded.pilot_name,
                                selected_jet = excluded.selected_jet,
                                wave = excluded.wave,
                                score = excluded.score,
                                multiplier = excluded.multiplier,
                                health = excluded.health,
                                max_health = excluded.max_health,
                                shield = excluded.shield,
                                max_shield = excluded.max_shield,
                                laser_level = excluded.laser_level,
                                kills = excluded.kills,
                                sector_mode = excluded.sector_mode,
                                payload_json = excluded.payload_json,
                                updated_at = excluded.updated_at
                            """,
                            (
                                player_id,
                                slot_id,
                                pilot_name,
                                selected_jet,
                                wave,
                                score,
                                multiplier,
                                health,
                                max_health,
                                shield,
                                max_shield,
                                laser_level,
                                kills,
                                sector_mode,
                                payload_json,
                                now,
                            ),
                        )
                        cur.execute(
                            """
                            UPDATE pilot_profile
                            SET pilot_name = ?,
                                selected_jet = ?,
                                high_score = MAX(high_score, ?),
                                best_wave = MAX(best_wave, ?),
                                updated_at = ?
                            WHERE player_id = ?
                            """,
                            (pilot_name, selected_jet, score, wave, now, player_id),
                        )
                        try:
                            payload_obj = json.loads(payload_json)
                            if isinstance(payload_obj, dict):
                                merge_player_badges(cur, player_id, payload_obj.get("unlockedBadges"))
                        except Exception:
                            pass
                        conn.commit()
                    finally:
                        conn.close()

                self.send_json(
                    200,
                    {"ok": True, "slot_id": slot_id, "updated_at": now, "state": fetch_full_state(player_id)},
                )
                return

            if path == "/api/score":
                pilot_name = parse_pilot_name(body.get("pilot_name"))
                selected_jet = parse_jet_id(body.get("selected_jet"))
                score = parse_int(body.get("score"), "score", default=0, min_val=0, max_val=MAX_SCORE_PER_RUN)
                wave = parse_int(body.get("wave"), "wave", default=1, min_val=1, max_val=MAX_WAVE)
                kills = parse_int(body.get("kills"), "kills", default=0, min_val=0, max_val=MAX_KILLS_PER_RUN)
                max_multiplier = parse_int(
                    body.get("max_multiplier"), "max_multiplier", default=1, min_val=1, max_val=MAX_MULTIPLIER, clamp=True
                )
                accuracy = parse_float(
                    body.get("accuracy"), "accuracy", default=0.0, min_val=0.0, max_val=100.0, clamp=True
                )
                max_plausible_score = min(MAX_SCORE_PER_RUN, 50_000 + wave * 45_000 + kills * 5_000)
                if score > max_plausible_score:
                    raise BadRequestError("Submitted score exceeds plausible limits for wave and kills", 400)

                now_mono = time.monotonic()
                with RATE_LOCK:
                    prev = LAST_SCORE_SUBMIT_AT.get(player_id, 0.0)
                    if now_mono - prev < SCORE_COOLDOWN_SECONDS:
                        raise BadRequestError("Score submitted too quickly; please wait a moment", 429)
                    LAST_SCORE_SUBMIT_AT[player_id] = now_mono

                raw_credits = max(15, score // 220 + kills * 6 + wave * 25)
                earned_credits = min(MAX_CREDITS_PER_RUN, raw_credits)
                clear_autosave = parse_bool(body.get("clear_autosave"), default=False)
                now = utc_now_iso()

                with DB_LOCK:
                    conn = get_conn()
                    try:
                        cur = conn.cursor()
                        ensure_player_profile(cur, player_id)
                        cur.execute(
                            """
                            INSERT INTO high_scores (
                                player_id, pilot_name, selected_jet, score, wave, kills, max_multiplier, accuracy, created_at
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                            """,
                            (player_id, pilot_name, selected_jet, score, wave, kills, max_multiplier, accuracy, now),
                        )
                        cur.execute(
                            """
                            UPDATE pilot_profile
                            SET pilot_name = ?,
                                selected_jet = ?,
                                high_score = MAX(high_score, ?),
                                best_wave = MAX(best_wave, ?),
                                total_kills = total_kills + ?,
                                total_runs = total_runs + 1,
                                credits = credits + ?,
                                updated_at = ?
                            WHERE player_id = ?
                            """,
                            (pilot_name, selected_jet, score, wave, kills, earned_credits, now, player_id),
                        )
                        if clear_autosave:
                            cur.execute(
                                "DELETE FROM save_slots WHERE player_id = ? AND slot_id = 'autosave'",
                                (player_id,),
                            )
                        merge_player_badges(cur, player_id, body.get("unlocked_badges"))
                        conn.commit()
                    finally:
                        conn.close()

                self.send_json(
                    200,
                    {"ok": True, "earned_credits": earned_credits, "state": fetch_full_state(player_id)},
                )
                return

            if path == "/api/upgrade":
                upgrade_type = str(body.get("type") or "")
                col = VALID_UPGRADES.get(upgrade_type)
                if col is None:
                    raise BadRequestError("Invalid upgrade type")

                with DB_LOCK:
                    conn = get_conn()
                    try:
                        cur = conn.cursor()
                        ensure_player_profile(cur, player_id)
                        cur.execute("SELECT * FROM pilot_profile WHERE player_id = ?", (player_id,))
                        profile = dict(cur.fetchone())
                        current_lvl = int(profile[col])
                        max_lvl = 5
                        if current_lvl >= max_lvl:
                            raise BadRequestError("Maximum upgrade tier reached")
                        cost = 120 * (current_lvl + 1)
                        if int(profile["credits"]) < cost:
                            raise BadRequestError(f"Need {cost} credits")

                        cur.execute(
                            f"""
                            UPDATE pilot_profile
                            SET {col} = {col} + 1,
                                credits = credits - ?,
                                updated_at = ?
                            WHERE player_id = ?
                            """,
                            (cost, utc_now_iso(), player_id),
                        )
                        conn.commit()
                    finally:
                        conn.close()

                self.send_json(200, {"ok": True, "state": fetch_full_state(player_id)})
                return

            if path == "/api/jet":
                raw_jet = body.get("jet_id")
                if not isinstance(raw_jet, str) or raw_jet.strip() not in VALID_JETS:
                    raise BadRequestError("Unknown jet id")
                jet_id = raw_jet.strip()
                with DB_LOCK:
                    conn = get_conn()
                    try:
                        cur = conn.cursor()
                        ensure_player_profile(cur, player_id)
                        cur.execute(
                            "UPDATE pilot_profile SET selected_jet = ?, updated_at = ? WHERE player_id = ?",
                            (jet_id, utc_now_iso(), player_id),
                        )
                        conn.commit()
                    finally:
                        conn.close()
                self.send_json(200, {"ok": True, "state": fetch_full_state(player_id)})
                return

            if path == "/api/pilot":
                pilot_name = parse_pilot_name(body.get("pilot_name"))
                with DB_LOCK:
                    conn = get_conn()
                    try:
                        cur = conn.cursor()
                        ensure_player_profile(cur, player_id)
                        cur.execute(
                            "UPDATE pilot_profile SET pilot_name = ?, updated_at = ? WHERE player_id = ?",
                            (pilot_name, utc_now_iso(), player_id),
                        )
                        conn.commit()
                    finally:
                        conn.close()
                self.send_json(200, {"ok": True, "state": fetch_full_state(player_id)})
                return

            if path == "/api/run/reset":
                with DB_LOCK:
                    conn = get_conn()
                    try:
                        cur = conn.cursor()
                        ensure_player_profile(cur, player_id)
                        cur.execute(
                            "UPDATE pilot_profile SET run_revives = 0, updated_at = ? WHERE player_id = ?",
                            (utc_now_iso(), player_id),
                        )
                        conn.commit()
                    finally:
                        conn.close()
                self.send_json(200, {"ok": True, "state": fetch_full_state(player_id)})
                return

            if path == "/api/revive":
                with DB_LOCK:
                    conn = get_conn()
                    try:
                        cur = conn.cursor()
                        ensure_player_profile(cur, player_id)
                        cur.execute(
                            "SELECT credits, run_revives FROM pilot_profile WHERE player_id = ?",
                            (player_id,),
                        )
                        row = cur.fetchone()
                        current_credits = int(row["credits"]) if row else 0
                        run_revives = max(0, int(row["run_revives"] or 0)) if row else 0
                        revive_cost = compute_revive_cost(run_revives)
                        if current_credits < revive_cost:
                            raise BadRequestError(
                                f"Need {revive_cost:,} credits to continue (current: {current_credits:,})"
                            )

                        cur.execute(
                            """
                            UPDATE pilot_profile
                            SET credits = credits - ?,
                                run_revives = run_revives + 1,
                                updated_at = ?
                            WHERE player_id = ? AND credits >= ?
                            """,
                            (revive_cost, utc_now_iso(), player_id, revive_cost),
                        )
                        if cur.rowcount != 1:
                            raise BadRequestError(
                                f"Need {revive_cost:,} credits to continue"
                            )
                        conn.commit()
                    finally:
                        conn.close()

                next_revives = run_revives + 1
                self.send_json(
                    200,
                    {
                        "ok": True,
                        "cost": revive_cost,
                        "run_revives": next_revives,
                        "next_cost": compute_revive_cost(next_revives),
                        "state": fetch_full_state(player_id),
                    },
                )
                return

            if path == "/api/cosmetic":
                kind = body.get("kind")
                item_id = body.get("id")
                if not isinstance(kind, str) or not isinstance(item_id, str):
                    raise BadRequestError("Fields 'kind' and 'id' must be strings")
                if kind == "skin" and item_id in SKIN_COSTS:
                    cost = SKIN_COSTS[item_id]
                    unlocked_col = "unlocked_skins_json"
                    selected_col = "selected_skin"
                    default_list = ["factory"]
                elif kind == "trail" and item_id in TRAIL_COSTS:
                    cost = TRAIL_COSTS[item_id]
                    unlocked_col = "unlocked_trails_json"
                    selected_col = "selected_trail"
                    default_list = ["jet_default"]
                else:
                    raise BadRequestError("Unknown cosmetic kind or id")

                with DB_LOCK:
                    conn = get_conn()
                    try:
                        cur = conn.cursor()
                        ensure_player_profile(cur, player_id)
                        cur.execute("SELECT * FROM pilot_profile WHERE player_id = ?", (player_id,))
                        profile = dict(cur.fetchone())
                        try:
                            unlocked = json.loads(profile.get(unlocked_col) or "[]")
                            if not isinstance(unlocked, list):
                                unlocked = list(default_list)
                        except Exception:
                            unlocked = list(default_list)

                        credits_left = int(profile["credits"])
                        if item_id not in unlocked:
                            if credits_left < cost:
                                raise BadRequestError(f"Need {cost} credits")
                            credits_left -= cost
                            unlocked.append(item_id)

                        cur.execute(
                            f"""
                            UPDATE pilot_profile
                            SET {selected_col} = ?,
                                {unlocked_col} = ?,
                                credits = ?,
                                updated_at = ?
                            WHERE player_id = ?
                            """,
                            (item_id, json.dumps(unlocked), credits_left, utc_now_iso(), player_id),
                        )
                        conn.commit()
                    finally:
                        conn.close()

                self.send_json(200, {"ok": True, "state": fetch_full_state(player_id)})
                return

            if path == "/api/mod":
                mod_id = body.get("mod_id")
                action = body.get("action") or "toggle"
                if not isinstance(mod_id, str) or mod_id not in MOD_COSTS:
                    raise BadRequestError("Unknown cyber-mod id")
                if not isinstance(action, str) or action not in ("buy", "toggle"):
                    raise BadRequestError("Invalid cyber-mod action")

                with DB_LOCK:
                    conn = get_conn()
                    try:
                        cur = conn.cursor()
                        ensure_player_profile(cur, player_id)
                        cur.execute("SELECT * FROM pilot_profile WHERE player_id = ?", (player_id,))
                        profile = dict(cur.fetchone())
                        try:
                            unlocked = json.loads(profile.get("unlocked_mods_json") or "[]")
                            if not isinstance(unlocked, list):
                                unlocked = []
                        except Exception:
                            unlocked = []
                        try:
                            equipped = json.loads(profile.get("equipped_mods_json") or "[]")
                            if not isinstance(equipped, list):
                                equipped = []
                        except Exception:
                            equipped = []

                        credits_left = int(profile["credits"])
                        if mod_id not in unlocked:
                            cost = MOD_COSTS[mod_id]
                            if credits_left < cost:
                                raise BadRequestError(f"Need {cost} credits")
                            credits_left -= cost
                            unlocked.append(mod_id)
                            if len(equipped) < 2:
                                equipped.append(mod_id)
                        elif action == "toggle":
                            if mod_id in equipped:
                                equipped = [m for m in equipped if m != mod_id]
                            else:
                                if len(equipped) >= 2:
                                    equipped.pop(0)
                                equipped.append(mod_id)

                        cur.execute(
                            """
                            UPDATE pilot_profile
                            SET unlocked_mods_json = ?,
                                equipped_mods_json = ?,
                                credits = ?,
                                updated_at = ?
                            WHERE player_id = ?
                            """,
                            (json.dumps(unlocked), json.dumps(equipped), credits_left, utc_now_iso(), player_id),
                        )
                        conn.commit()
                    finally:
                        conn.close()

                self.send_json(200, {"ok": True, "state": fetch_full_state(player_id)})
                return

            self.send_json(404, {"error": "Not found"})
        except BadRequestError as exc:
            self.send_json(exc.status, {"error": str(exc)})
        except Exception:
            self.send_json(500, {"error": "Internal server error"})

    def do_DELETE(self) -> None:
        try:
            parsed = urlparse(self.path)
            if parsed.path == "/api/save":
                player_id = self.get_player_id()
                query = parse_qs(parsed.query)
                slot_id = parse_slot_id(query.get("slot", [None])[0], fallback=None)
                with DB_LOCK:
                    conn = get_conn()
                    try:
                        cur = conn.cursor()
                        cur.execute(
                            "DELETE FROM save_slots WHERE player_id = ? AND slot_id = ?",
                            (player_id, slot_id),
                        )
                        conn.commit()
                    finally:
                        conn.close()
                self.send_json(200, {"ok": True, "state": fetch_full_state(player_id)})
                return

            self.send_json(404, {"error": "Not found"})
        except BadRequestError as exc:
            self.send_json(exc.status, {"error": str(exc)})
        except Exception:
            self.send_json(500, {"error": "Internal server error"})


def main() -> None:
    parser = argparse.ArgumentParser(description="Vanguard Vector Python Save Backend")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=3001)
    args = parser.parse_args()

    init_db()
    server = ThreadingHTTPServer((args.host, args.port), SaveStateHandler)
    print(f"[python-backend] SQLite save server listening on http://{args.host}:{args.port} (db: {DB_PATH})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
