import type { ArenaThemeId, EnemyKind } from './types';

export type HazardEventKind =
  | 'asteroids'
  | 'falling_ice'
  | 'lava_eruption'
  | 'closing_gates'
  | 'swinging_cranes';

export type RandomEventKind =
  | 'meteor_shower'
  | 'rear_ambush'
  | 'cargo_ship'
  | 'blackout'
  | 'rescue_ship'
  | 'bonus_ring_run';

export type PowerUpKind = 'slow_mo' | 'magnet' | 'double_score' | 'invincible';

export type BadgeId =
  | 'first_clear'
  | 'dodge_master'
  | 'hazard_survivor'
  | 'ring_ace'
  | 'savior'
  | 'blackout_hunter'
  | 'cargo_dodger'
  | 'ambush_breaker'
  | 'mission_triple'
  | 'power_collector'
  | 'enemy_scholar'
  | 'sector_veteran';

export interface BadgeSpec {
  id: BadgeId;
  name: string;
  desc: string;
  color: string;
}

export const BADGE_LIST: BadgeSpec[] = [
  { id: 'first_clear', name: 'First Victor', desc: 'Clear any level boss.', color: '#34d399' },
  { id: 'dodge_master', name: 'Near-Miss Ace', desc: 'Score 5 near-miss dodges.', color: '#38bdf8' },
  { id: 'hazard_survivor', name: 'Storm Runner', desc: 'Survive a sector hazard wave.', color: '#f97316' },
  { id: 'ring_ace', name: 'Ring Virtuoso', desc: 'Fly through 4+ bonus rings in one run.', color: '#facc15' },
  { id: 'savior', name: 'Guardian Wing', desc: 'Rescue a damaged friendly ship.', color: '#2dd4bf' },
  { id: 'blackout_hunter', name: 'Night Vision', desc: 'Destroy 3 enemies during a blackout.', color: '#a78bfa' },
  { id: 'cargo_dodger', name: 'Traffic Ghost', desc: 'Pass a giant cargo ship unscathed.', color: '#94a3b8' },
  { id: 'ambush_breaker', name: 'Rear Guard', desc: 'Survive a rear ambush event.', color: '#fb7185' },
  { id: 'mission_triple', name: 'Triple Crown', desc: 'Finish all 3 missions in one level.', color: '#fbbf24' },
  { id: 'power_collector', name: 'Overcharged', desc: 'Collect 5 temporary power-ups.', color: '#e879f9' },
  { id: 'enemy_scholar', name: 'Apex Hunter', desc: 'Defeat all 5 special enemy types.', color: '#f43f5e' },
  { id: 'sector_veteran', name: 'Deep Vector', desc: 'Reach level 10 or higher.', color: '#67e8f9' },
];

export const BADGE_MAP: Record<BadgeId, BadgeSpec> = Object.fromEntries(
  BADGE_LIST.map((b) => [b.id, b])
) as Record<BadgeId, BadgeSpec>;

export const VALID_BADGE_IDS: BadgeId[] = BADGE_LIST.map((b) => b.id);

export const SPECIAL_ENEMY_KINDS: EnemyKind[] = [
  'kamikaze',
  'shielded',
  'sniper',
  'mine_layer',
  'splitter',
];

export const ARENA_HAZARD_MAP: Partial<Record<ArenaThemeId, HazardEventKind>> = {
  violet_void: 'asteroids',
  cryo_prism: 'falling_ice',
  crimson_magma: 'lava_eruption',
  cobalt_tunnel: 'closing_gates',
  hyperion_foundry: 'swinging_cranes',
};

export const HAZARD_EVENT_LABELS: Record<HazardEventKind, string> = {
  asteroids: 'ASTEROID STORM',
  falling_ice: 'FALLING ICE SHARDS',
  lava_eruption: 'LAVA ERUPTION',
  closing_gates: 'CLOSING BLAST GATES',
  swinging_cranes: 'SWINGING CRANES',
};

export const RANDOM_EVENT_LABELS: Record<RandomEventKind, string> = {
  meteor_shower: 'METEOR SHOWER',
  rear_ambush: 'AMBUSH FROM BEHIND',
  cargo_ship: 'CARGO SHIP CROSSING',
  blackout: 'POWER BLACKOUT',
  rescue_ship: 'RESCUE FRIENDLY SHIP',
  bonus_ring_run: 'BONUS RING RUN',
};

export const POWERUP_SPECS: Record<
  PowerUpKind,
  { label: string; shortLabel: string; color: string; hex: number; duration: number }
> = {
  slow_mo: {
    label: 'SLOW MOTION',
    shortLabel: 'SLOW',
    color: '#38bdf8',
    hex: 0x38bdf8,
    duration: 6.5,
  },
  magnet: {
    label: 'MAGNET',
    shortLabel: 'MAG',
    color: '#e879f9',
    hex: 0xe879f9,
    duration: 9.0,
  },
  double_score: {
    label: 'DOUBLE SCORE',
    shortLabel: '2X',
    color: '#facc15',
    hex: 0xfacc15,
    duration: 10.0,
  },
  invincible: {
    label: 'INVINCIBLE',
    shortLabel: 'INV',
    color: '#4ade80',
    hex: 0x4ade80,
    duration: 5.0,
  },
};

export type MissionMetric =
  | 'kills'
  | 'near_miss'
  | 'pickups'
  | 'powerups'
  | 'boss_clear'
  | 'high_hull'
  | 'event_complete'
  | 'special_kills';

export interface LevelMission {
  id: string;
  label: string;
  metric: MissionMetric;
  target: number;
  progress: number;
  completed: boolean;
  rewardScore: number;
}

export function generateLevelMissions(level: number, arena: ArenaThemeId): LevelMission[] {
  const hasHazard = Boolean(ARENA_HAZARD_MAP[arena]);
  const missions: LevelMission[] = [
    {
      id: `m_${level}_kills`,
      label: `Eliminate ${Math.min(18, 5 + Math.floor(level * 0.7))} hostiles`,
      metric: 'kills',
      target: Math.min(18, 5 + Math.floor(level * 0.7)),
      progress: 0,
      completed: false,
      rewardScore: 450 + level * 40,
    },
    hasHazard
      ? {
          id: `m_${level}_dodge`,
          label: 'Score 2 near-miss dodges',
          metric: 'near_miss',
          target: 2,
          progress: 0,
          completed: false,
          rewardScore: 600 + level * 50,
        }
      : level % 2 === 0
      ? {
          id: `m_${level}_power`,
          label: 'Collect 2 power-ups',
          metric: 'powerups',
          target: 2,
          progress: 0,
          completed: false,
          rewardScore: 500 + level * 40,
        }
      : {
          id: `m_${level}_pick`,
          label: 'Collect 2 fragments',
          metric: 'pickups',
          target: 2,
          progress: 0,
          completed: false,
          rewardScore: 500 + level * 40,
        },
    level >= 2
      ? {
          id: `m_${level}_spec`,
          label: level % 3 === 0 ? 'Complete a sector event' : 'Defeat 2 special enemies',
          metric: level % 3 === 0 ? 'event_complete' : 'special_kills',
          target: level % 3 === 0 ? 1 : 2,
          progress: 0,
          completed: false,
          rewardScore: 650 + level * 55,
        }
      : {
          id: `m_${level}_boss`,
          label: 'Keep hull above 60% & clear boss',
          metric: 'high_hull',
          target: 1,
          progress: 0,
          completed: false,
          rewardScore: 700,
        },
  ];
  return missions;
}

export interface ActivePowerUpHud {
  kind: PowerUpKind;
  timeLeft: number;
  maxDuration: number;
}

export interface ActiveEventHud {
  kind: HazardEventKind | RandomEventKind;
  category: 'hazard' | 'event';
  label: string;
  timeLeft: number;
  duration: number;
  progress?: number;
  progressTarget?: number;
}
