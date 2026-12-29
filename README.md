# Vanguard Vector

A 30-level 3D cyberpunk trench space shooter built with React, Three.js, WebSockets, and a zero-dependency Python SQLite backend.

**Live Demo:** https://cyber-space-y4l2.onrender.com

![Vanguard Vector Gameplay](public/assets/aistudio/Screenshot_from_2026-11-23_23-08-41_23d3b2a9.png)

## Features

- **30 Levels & 15 Arenas:** Escalating waves across distinct neon cyber-trenches, ending every level with a Dreadnought boss fight and takedown slow-motion finish.
- **Combo Overcharge Fever:** Chain a 5-kill combo (`x6`) to trigger a fast-draining golden Fever burst with boosted fire rate, `+25%` damage, and `+25%` score bonus.
- **Golden Supply Drones & V-Formation Squads:** Rare gilded drones sweep the arena with guaranteed dual upgrades while coordinated 3- and 5-ship interceptor chevrons attack in formation.
- **Hangar & Progression:** 8 playable jets, 10 liveries, 10 wingtip thrusters, hull/shield/laser upgrades, 6 cyber-mods, and a 6-tier Pilot Rank badge system.
- **2-Player Online Co-Op:** Strict 2-pilot WebSocket rooms with room codes, invite links, automatic reconnection, and a 45-second lobby grace period.
- **Per-Browser Player Isolation:** Each browser generates a unique `player_id` stored in `localStorage` and passed via `X-Player-Id` so players keep separate profiles, credits, and save slots while sharing a global leaderboard (IDs are never exposed publicly).
- **Mobile & PWA Ready:** Landscape touch controls, device detection badge on the title screen, offline solo play with `localStorage` fallback, and Android TWA Digital Asset Links (`/.well-known/assetlinks.json`).

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS, Vite, Three.js, `vite-plugin-pwa`
- **Node Server & Co-Op:** Express 4, `ws` WebSocket server (`server.ts`, `backend/coopWsServer.ts`)
- **Save Backend:** Python 3 standard library (`http.server`, `sqlite3`, `json`) in `backend/save_server.py`
- **Deployment:** Docker (`Dockerfile`) & Render (`render.yaml`)

## Running Locally

### Prerequisites
- Node.js 22+
- Python 3.10+

### Start the App
```bash
npm ci
npm run dev
```
The server starts on `http://localhost:3000`, automatically spawns the Python SQLite backend on `127.0.0.1:3001`, and attaches the Co-Op WebSocket server at `/ws`.

### Production Build
```bash
npm run build
NODE_ENV=production npm start
```

### Run with Docker
```bash
docker build -t vanguard-vector .
docker run -p 3000:3000 vanguard-vector
```

## Validation & Persistence Notes

- **Per-Player Saves:** All profile and save-slot routes require a valid `X-Player-Id` header. Number fields are strictly validated (bad inputs return HTTP `400`), request bodies are size-capped, and score/credit submissions are checked against plausible per-wave limits. Because this runs in the browser without user accounts, server checks curb obvious tampering but cannot prevent determined client-side spoofing.
- **Hosting Persistence:** `render.yaml` currently targets Render's free plan, which wipes `/tmp` whenever the container sleeps, restarts, or redeploys. For permanent saves in production, switch to a paid Render plan with a Persistent Disk mounted at `/var/data` (`DB_PATH=/var/data/game_saves.db`) or connect a hosted database.

## Planned Architecture Cleanup

- Split `src/game/engine.ts` (~5,000 lines) and `src/components/GameModals.tsx` (~1,700 lines) into focused modules (combat, spawning, networking, hangar/lobby panels).
