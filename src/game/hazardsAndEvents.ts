import * as THREE from 'three';
import {
  ARENA_HAZARD_MAP,
  HAZARD_EVENT_LABELS,
  POWERUP_SPECS,
  RANDOM_EVENT_LABELS,
  type ActiveEventHud,
  type HazardEventKind,
  type PowerUpKind,
  type RandomEventKind,
} from './packDefs';
import type { ArenaThemeId } from './types';
import type { CoopEventSync, CoopHazardItemSync, CoopPowerUpSync } from './multiplayerTypes';

export interface HazardsCallbacks {
  onBanner: (text: string, duration?: number, priority?: 'normal' | 'boss') => void;
  onPickupText: (text: string) => void;
  onPlayerHit: (damage: number, sourceX: number, sourceY: number, heavy?: boolean) => void;
  onNearMiss: (x: number, y: number) => void;
  onScoreBonus: (points: number) => void;
  onPowerUpCollected: (kind: PowerUpKind) => void;
  onRescueComplete: () => void;
  onRingRunComplete: (ringsHit: number) => void;
  onHazardEventComplete: (kind: HazardEventKind, tookHit: boolean) => void;
  onRandomEventComplete: (kind: RandomEventKind, tookHit: boolean) => void;
  onRequestRearAmbush: () => void;
  onPlayChime: () => void;
  onPlayWarning: () => void;
  onPlayExplosion: (x: number, y: number, z: number, colorHex: number, size: number) => void;
}

interface HazardItem {
  active: boolean;
  id: number;
  kind: HazardEventKind | 'meteor' | 'cargo' | 'rescue' | 'ring';
  mesh: THREE.Group;
  warnMesh?: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  gapX: number;
  phase: number;
  warnTimer: number;
  hitPlayer: boolean;
  nearMissed: boolean;
  scale: number;
  leftGate?: THREE.Mesh;
  rightGate?: THREE.Mesh;
  cranePivot?: THREE.Group;
}

interface PowerUpItem {
  active: boolean;
  id: number;
  kind: PowerUpKind;
  mesh: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
  ringMat: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  age: number;
}

interface ActiveEventState {
  kind: HazardEventKind | RandomEventKind;
  category: 'hazard' | 'event';
  timeLeft: number;
  duration: number;
  spawnTimer: number;
  tookHit: boolean;
  progress: number;
  progressTarget: number;
  ambushSpawned: boolean;
  rescueCharge: number;
  ringsCollected: number;
  ringsSpawned: number;
  blackoutHold: boolean;
}

const HAZARD_DURATION = 16.5;
const RANDOM_EVENT_POOL: RandomEventKind[] = [
  'meteor_shower',
  'rear_ambush',
  'cargo_ship',
  'blackout',
  'rescue_ship',
  'bonus_ring_run',
];

export class HazardsAndEventsSystem {
  private group = new THREE.Group();
  private scene: THREE.Scene;
  private cb: HazardsCallbacks;

  private activeEvent: ActiveEventState | null = null;
  private hazardCooldown = 10;
  private eventCooldown = 14;
  private hazardDoneThisLevel = false;
  private eventIdx = 0;
  private nextItemId = 1;
  private nextPowerUpId = 1;
  private blackoutFactor = 0;

  // Fixed object pools (zero per-spawn geometry/material allocations)
  private asteroidPool: HazardItem[] = [];
  private icePool: HazardItem[] = [];
  private lavaPool: HazardItem[] = [];
  private gatePool: HazardItem[] = [];
  private cranePool: HazardItem[] = [];
  private meteorPool: HazardItem[] = [];
  private cargoItem!: HazardItem;
  private rescueItem!: HazardItem;
  private ringPool: HazardItem[] = [];
  private powerUpPool: PowerUpItem[] = [];

  private sharedGeos: THREE.BufferGeometry[] = [];
  private sharedMats: THREE.Material[] = [];

  private boundsX = 11.4;
  private boundsYMin = -4.2;
  private boundsYMax = 5.4;

  constructor(scene: THREE.Scene, callbacks: HazardsCallbacks) {
    this.scene = scene;
    this.cb = callbacks;
    this.buildPools();
    scene.add(this.group);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.sharedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.sharedMats.push(m);
    return m;
  }

  private buildPools(): void {
    const warnRingGeo = this.trackGeo(new THREE.RingGeometry(1.15, 1.42, 20));
    const warnCyanMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      })
    );
    const warnRedMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff5522,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
      })
    );
    const warnVioletMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe879f9,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
      })
    );
    const warnAmberMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
      })
    );

    // 1. Asteroids (Violet Void)
    const rockGeo = this.trackGeo(new THREE.DodecahedronGeometry(1.45, 0));
    const rockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4b3863,
        emissive: 0x9333ea,
        emissiveIntensity: 0.45,
        roughness: 0.82,
        metalness: 0.15,
      })
    );
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      const rock = new THREE.Mesh(rockGeo, rockMat);
      g.add(rock);
      const warn = new THREE.Mesh(warnRingGeo, warnVioletMat);
      warn.position.z = 2.0;
      g.add(warn);
      g.visible = false;
      this.group.add(g);
      this.asteroidPool.push(this.makeItem('asteroids', g, 1.45, warn));
    }

    // 2. Falling Ice (Cryo Prism)
    const iceGeo = this.trackGeo(new THREE.ConeGeometry(1.15, 4.4, 6));
    const iceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9eeeff,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.55,
        roughness: 0.15,
        metalness: 0.3,
        transparent: true,
        opacity: 0.88,
      })
    );
    for (let i = 0; i < 9; i++) {
      const g = new THREE.Group();
      const shard = new THREE.Mesh(iceGeo, iceMat);
      shard.rotation.x = Math.PI; // point downward
      g.add(shard);
      const warn = new THREE.Mesh(warnRingGeo, warnCyanMat);
      warn.rotation.x = Math.PI / 2;
      warn.position.y = -3.8;
      g.add(warn);
      g.visible = false;
      this.group.add(g);
      this.icePool.push(this.makeItem('falling_ice', g, 1.4, warn));
    }

    // 3. Lava Eruptions (Crimson Magma)
    const lavaGeo = this.trackGeo(new THREE.CylinderGeometry(0.95, 1.55, 8.6, 8));
    const lavaMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff6b2b,
        emissive: 0xff2e00,
        emissiveIntensity: 1.15,
        roughness: 0.35,
        metalness: 0.1,
      })
    );
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      const plume = new THREE.Mesh(lavaGeo, lavaMat);
      g.add(plume);
      const warn = new THREE.Mesh(warnRingGeo, warnRedMat);
      warn.rotation.x = Math.PI / 2;
      warn.position.y = 4.6;
      g.add(warn);
      g.visible = false;
      this.group.add(g);
      this.lavaPool.push(this.makeItem('lava_eruption', g, 1.5, warn));
    }

    // 4. Closing Blast Gates (Cobalt Tunnel) — paired slabs leaving a guaranteed safe gap
    const gateSlabGeo = this.trackGeo(new THREE.BoxGeometry(16, 11.5, 1.4));
    const gateMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e3a5f,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.4,
        metalness: 0.78,
        roughness: 0.32,
      })
    );
    const gateTrimGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 11.6, 1.55));
    const gateTrimMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const left = new THREE.Mesh(gateSlabGeo, gateMat);
      const leftEdge = new THREE.Mesh(gateTrimGeo, gateTrimMat);
      leftEdge.position.x = 8.0;
      left.add(leftEdge);
      const right = new THREE.Mesh(gateSlabGeo, gateMat);
      const rightEdge = new THREE.Mesh(gateTrimGeo, gateTrimMat);
      rightEdge.position.x = -8.0;
      right.add(rightEdge);
      g.add(left, right);
      g.visible = false;
      this.group.add(g);
      const item = this.makeItem('closing_gates', g, 1.2);
      item.leftGate = left;
      item.rightGate = right;
      this.gatePool.push(item);
    }

    // 5. Swinging Cranes (Hyperion Foundry) — overhead girder arm + wrecking claw
    const armGeo = this.trackGeo(new THREE.BoxGeometry(1.1, 8.8, 1.1));
    const armMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd97706,
        emissive: 0x92400e,
        emissiveIntensity: 0.55,
        metalness: 0.65,
        roughness: 0.4,
      })
    );
    const clawGeo = this.trackGeo(new THREE.OctahedronGeometry(1.45, 0));
    const clawMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.9,
        metalness: 0.5,
        roughness: 0.3,
      })
    );
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const pivot = new THREE.Group();
      pivot.position.set(0, 7.6, 0);
      const arm = new THREE.Mesh(armGeo, armMat);
      arm.position.set(0, -4.4, 0);
      const claw = new THREE.Mesh(clawGeo, clawMat);
      claw.position.set(0, -8.8, 0);
      pivot.add(arm, claw);
      g.add(pivot);
      const warn = new THREE.Mesh(warnRingGeo, warnAmberMat);
      warn.position.set(0, -1.2, 1.5);
      g.add(warn);
      g.visible = false;
      this.group.add(g);
      const item = this.makeItem('swinging_cranes', g, 1.65, warn);
      item.cranePivot = pivot;
      this.cranePool.push(item);
    }

    // 6. Meteor Shower (orange-gold streaking meteors)
    const meteorGeo = this.trackGeo(new THREE.IcosahedronGeometry(0.95, 0));
    const meteorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfb923c,
        emissive: 0xff6b00,
        emissiveIntensity: 1.2,
        roughness: 0.5,
        metalness: 0.2,
      })
    );
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(meteorGeo, meteorMat);
      m.scale.set(1, 0.9, 1.6);
      g.add(m);
      g.visible = false;
      this.group.add(g);
      this.meteorPool.push(this.makeItem('meteor', g, 1.15));
    }

    // 7. Giant Cargo Ship (lateral crossing freighter with glowing containers)
    {
      const g = new THREE.Group();
      const hullMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x334155,
          emissive: 0x0f172a,
          emissiveIntensity: 0.35,
          metalness: 0.72,
          roughness: 0.45,
        })
      );
      const hull = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(15, 2.7, 3.6)), hullMat);
      g.add(hull);
      const podColors = [0xf59e0b, 0x38bdf8, 0xf97316, 0x22c55e];
      const podGeo = this.trackGeo(new THREE.BoxGeometry(2.6, 1.35, 2.8));
      for (let i = 0; i < 4; i++) {
        const podMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: podColors[i],
            emissive: podColors[i],
            emissiveIntensity: 0.55,
            roughness: 0.4,
            metalness: 0.4,
          })
        );
        const pod = new THREE.Mesh(podGeo, podMat);
        pod.position.set(-4.8 + i * 3.2, 1.85, 0);
        g.add(pod);
      }
      const beaconMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
      const beaconL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.6, 0.4, 3.8)), beaconMat);
      beaconL.position.set(-7.5, 0, 0);
      const beaconR = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.6, 0.4, 3.8)), beaconMat);
      beaconR.position.set(7.5, 0, 0);
      g.add(beaconL, beaconR);
      g.visible = false;
      this.group.add(g);
      this.cargoItem = this.makeItem('cargo', g, 2.4);
    }

    // 8. Damaged Friendly Rescue Ship (cyan-white beacon cruiser)
    {
      const g = new THREE.Group();
      const bodyMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xe0f2fe,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.95,
          roughness: 0.25,
          metalness: 0.55,
        })
      );
      const body = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(1.1, 3.6, 5)), bodyMat);
      body.rotation.x = -Math.PI / 2;
      g.add(body);
      const wing = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.2, 0.16, 1.2)), bodyMat);
      wing.position.z = 0.4;
      g.add(wing);
      const auraGeo = this.trackGeo(new THREE.TorusGeometry(3.2, 0.08, 6, 28));
      const auraMat = this.trackMat(
        new THREE.MeshBasicMaterial({ color: 0x2dd4bf, transparent: true, opacity: 0.8 })
      );
      const aura = new THREE.Mesh(auraGeo, auraMat);
      g.add(aura);
      g.visible = false;
      this.group.add(g);
      this.rescueItem = this.makeItem('rescue', g, 3.6, aura);
    }

    // 9. Bonus Ring Run (golden torus gates)
    const ringGeo = this.trackGeo(new THREE.TorusGeometry(2.85, 0.2, 8, 28));
    const ringMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.92 })
    );
    const ringInnerGeo = this.trackGeo(new THREE.TorusGeometry(2.35, 0.06, 6, 24));
    const ringInnerMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.65 })
    );
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(ringGeo, ringMat), new THREE.Mesh(ringInnerGeo, ringInnerMat));
      g.visible = false;
      this.group.add(g);
      this.ringPool.push(this.makeItem('ring', g, 3.1));
    }

    // 10. Power-Up Orbs (reusable pool across all 4 types)
    const puCoreGeo = this.trackGeo(new THREE.OctahedronGeometry(0.75, 0));
    const puRingGeo = this.trackGeo(new THREE.TorusGeometry(1.15, 0.07, 6, 20));
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      const coreMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0x38bdf8,
          emissiveIntensity: 1.5,
          roughness: 0.15,
          metalness: 0.4,
        })
      );
      const ringMat = this.trackMat(
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 })
      );
      g.add(new THREE.Mesh(puCoreGeo, coreMat), new THREE.Mesh(puRingGeo, ringMat));
      g.visible = false;
      this.group.add(g);
      this.powerUpPool.push({
        active: false,
        id: 0,
        kind: 'slow_mo',
        mesh: g,
        coreMat,
        ringMat,
        x: 0,
        y: 0,
        z: -80,
        age: 0,
      });
    }
  }

  private makeItem(
    kind: HazardItem['kind'],
    mesh: THREE.Group,
    radius: number,
    warnMesh?: THREE.Mesh
  ): HazardItem {
    return {
      active: false,
      id: 0,
      kind,
      mesh,
      warnMesh,
      x: 0,
      y: 0,
      z: -100,
      vx: 0,
      vy: 0,
      vz: 0,
      radius,
      gapX: 0,
      phase: 0,
      warnTimer: 0,
      hitPlayer: false,
      nearMissed: false,
      scale: 1,
    };
  }

  public setBounds(x: number, yMin: number, yMax: number): void {
    this.boundsX = x;
    this.boundsYMin = yMin;
    this.boundsYMax = yMax;
  }

  public isHazardEventActive(): boolean {
    return this.activeEvent?.category === 'hazard';
  }

  public getBlackoutFactor(): number {
    return this.blackoutFactor;
  }

  public getActiveEventHud(): ActiveEventHud | null {
    if (!this.activeEvent) return null;
    const label =
      this.activeEvent.category === 'hazard'
        ? HAZARD_EVENT_LABELS[this.activeEvent.kind as HazardEventKind]
        : RANDOM_EVENT_LABELS[this.activeEvent.kind as RandomEventKind];
    return {
      kind: this.activeEvent.kind,
      category: this.activeEvent.category,
      label,
      timeLeft: Math.max(0, this.activeEvent.timeLeft),
      duration: this.activeEvent.duration,
      progress: this.activeEvent.progressTarget > 0 ? this.activeEvent.progress : undefined,
      progressTarget: this.activeEvent.progressTarget > 0 ? this.activeEvent.progressTarget : undefined,
    };
  }

  public resetLevel(): void {
    this.clearAll();
    this.hazardCooldown = 8.5;
    this.eventCooldown = 11.5;
    this.hazardDoneThisLevel = false;
  }

  public clearAll(): void {
    this.activeEvent = null;
    this.blackoutFactor = 0;
    const allPools = [
      this.asteroidPool,
      this.icePool,
      this.lavaPool,
      this.gatePool,
      this.cranePool,
      this.meteorPool,
      this.ringPool,
    ];
    for (const pool of allPools) {
      for (const item of pool) {
        item.active = false;
        item.mesh.visible = false;
      }
    }
    this.cargoItem.active = false;
    this.cargoItem.mesh.visible = false;
    this.rescueItem.active = false;
    this.rescueItem.mesh.visible = false;
    for (const p of this.powerUpPool) {
      p.active = false;
      p.mesh.visible = false;
    }
  }

  public spawnPowerUp(x: number, y: number, z: number, kind?: PowerUpKind): void {
    const slot = this.powerUpPool.find((p) => !p.active);
    if (!slot) return;
    const kinds: PowerUpKind[] = ['slow_mo', 'magnet', 'double_score', 'invincible'];
    const chosen = kind ?? kinds[Math.floor(Math.random() * kinds.length)];
    const spec = POWERUP_SPECS[chosen];
    slot.active = true;
    slot.id = this.nextPowerUpId++;
    slot.kind = chosen;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.age = 0;
    slot.coreMat.emissive.setHex(spec.hex);
    slot.ringMat.color.setHex(spec.hex);
    slot.mesh.position.set(x, y, z);
    slot.mesh.visible = true;
  }

  public update(
    dt: number,
    realDt: number,
    arena: ArenaThemeId,
    bossActive: boolean,
    isAuthoritative: boolean,
    playerX: number,
    playerY: number,
    playerZ: number,
    magnetRange: number,
    invincible: boolean
  ): void {
    // 1. Update blackout dimming smoothly
    const wantsBlackout = this.activeEvent?.kind === 'blackout' && !bossActive;
    this.blackoutFactor = THREE.MathUtils.damp(this.blackoutFactor, wantsBlackout ? 1 : 0, 3.0, realDt);
    if (this.blackoutFactor < 0.004 && !wantsBlackout) this.blackoutFactor = 0;

    // 2. Host/Solo schedules hazards & random events (one at a time, never during a boss fight)
    if (isAuthoritative) {
      if (this.activeEvent) {
        if (bossActive && this.activeEvent.category === 'event') {
          // Never run random events during a boss fight
          this.finishActiveEvent(false);
        } else {
          this.activeEvent.timeLeft -= realDt;
          this.tickActiveEventSpawns(realDt, playerX, playerY);
          if (this.activeEvent.timeLeft <= 0) {
            this.finishActiveEvent(true);
          }
        }
      } else if (!bossActive) {
        const sectorHazard = ARENA_HAZARD_MAP[arena];
        if (sectorHazard && !this.hazardDoneThisLevel) {
          this.hazardCooldown -= realDt;
          if (this.hazardCooldown <= 0) {
            this.hazardDoneThisLevel = true;
            this.startHazardEvent(sectorHazard);
          }
        } else {
          this.eventCooldown -= realDt;
          if (this.eventCooldown <= 0) {
            const pick = RANDOM_EVENT_POOL[this.eventIdx % RANDOM_EVENT_POOL.length];
            this.eventIdx++;
            this.startRandomEvent(pick);
            this.eventCooldown = THREE.MathUtils.randFloat(18, 26);
          }
        }
      }
    }

    // 3. Update active pooled items & check collisions + near-miss bonuses
    this.updatePool(this.asteroidPool, dt, realDt, playerX, playerY, playerZ, invincible, 18);
    this.updatePool(this.icePool, dt, realDt, playerX, playerY, playerZ, invincible, 18);
    this.updatePool(this.lavaPool, dt, realDt, playerX, playerY, playerZ, invincible, 22);
    this.updateGates(dt, realDt, playerX, playerY, playerZ, invincible);
    this.updateCranes(dt, realDt, playerX, playerY, playerZ, invincible);
    this.updatePool(this.meteorPool, dt, realDt, playerX, playerY, playerZ, invincible, 16);
    this.updateCargo(dt, realDt, playerX, playerY, playerZ, invincible);
    this.updateRescue(realDt, playerX, playerY, playerZ, isAuthoritative);
    this.updateRings(dt, realDt, playerX, playerY, playerZ, isAuthoritative);
    this.updatePowerUps(realDt, playerX, playerY, playerZ, magnetRange, isAuthoritative);
  }

  private startHazardEvent(kind: HazardEventKind): void {
    this.activeEvent = {
      kind,
      category: 'hazard',
      timeLeft: HAZARD_DURATION,
      duration: HAZARD_DURATION,
      spawnTimer: 0.45,
      tookHit: false,
      progress: 0,
      progressTarget: 0,
      ambushSpawned: false,
      rescueCharge: 0,
      ringsCollected: 0,
      ringsSpawned: 0,
      blackoutHold: false,
    };
    this.cb.onPlayWarning();
    this.cb.onBanner(`HAZARD · ${HAZARD_EVENT_LABELS[kind]}`, 1.6, 'boss');
  }

  private startRandomEvent(kind: RandomEventKind): void {
    const duration =
      kind === 'blackout'
        ? 9.5
        : kind === 'rear_ambush'
        ? 8.5
        : kind === 'cargo_ship'
        ? 9.5
        : kind === 'rescue_ship'
        ? 11.5
        : kind === 'bonus_ring_run'
        ? 11.5
        : 10.5;
    this.activeEvent = {
      kind,
      category: 'event',
      timeLeft: duration,
      duration,
      spawnTimer: kind === 'bonus_ring_run' ? 0.25 : 0.6,
      tookHit: false,
      progress: 0,
      progressTarget: kind === 'bonus_ring_run' ? 6 : kind === 'rescue_ship' ? 100 : 0,
      ambushSpawned: false,
      rescueCharge: 0,
      ringsCollected: 0,
      ringsSpawned: 0,
      blackoutHold: kind === 'blackout',
    };
    this.cb.onPlayWarning();
    this.cb.onBanner(`EVENT · ${RANDOM_EVENT_LABELS[kind]}`, 1.5, 'normal');

    if (kind === 'cargo_ship') {
      const fromLeft = Math.random() < 0.5;
      const yBand = Math.random() < 0.5 ? -1.4 : 2.8;
      this.cargoItem.active = true;
      this.cargoItem.id = this.nextItemId++;
      this.cargoItem.x = fromLeft ? -this.boundsX - 16 : this.boundsX + 16;
      this.cargoItem.y = yBand;
      this.cargoItem.z = -18;
      this.cargoItem.vx = fromLeft ? 7.6 : -7.6;
      this.cargoItem.vy = 0;
      this.cargoItem.vz = 3.2;
      this.cargoItem.hitPlayer = false;
      this.cargoItem.nearMissed = false;
      this.cargoItem.mesh.position.set(this.cargoItem.x, this.cargoItem.y, this.cargoItem.z);
      this.cargoItem.mesh.visible = true;
    } else if (kind === 'rescue_ship') {
      this.rescueItem.active = true;
      this.rescueItem.id = this.nextItemId++;
      this.rescueItem.x = THREE.MathUtils.randFloat(-this.boundsX * 0.55, this.boundsX * 0.55);
      this.rescueItem.y = THREE.MathUtils.randFloat(-0.6, 2.8);
      this.rescueItem.z = -52;
      this.rescueItem.vx = 0;
      this.rescueItem.vy = 0;
      this.rescueItem.vz = 0;
      this.rescueItem.phase = Math.random() * Math.PI * 2;
      this.rescueItem.hitPlayer = false;
      this.rescueItem.mesh.position.set(this.rescueItem.x, this.rescueItem.y, this.rescueItem.z);
      this.rescueItem.mesh.visible = true;
    }
  }

  private finishActiveEvent(completedNormally: boolean): void {
    const ev = this.activeEvent;
    this.activeEvent = null;
    if (!ev) return;

    if (completedNormally) {
      if (ev.category === 'hazard') {
        this.cb.onHazardEventComplete(ev.kind as HazardEventKind, ev.tookHit);
      } else {
        if (ev.kind === 'bonus_ring_run') {
          this.cb.onRingRunComplete(ev.ringsCollected);
        }
        this.cb.onRandomEventComplete(ev.kind as RandomEventKind, ev.tookHit);
      }
    }
  }

  private tickActiveEventSpawns(dt: number, playerX: number, playerY: number): void {
    const ev = this.activeEvent;
    if (!ev) return;

    if (ev.kind === 'rear_ambush') {
      if (!ev.ambushSpawned && ev.duration - ev.timeLeft >= 1.1) {
        ev.ambushSpawned = true;
        this.cb.onRequestRearAmbush();
      }
      return;
    }

    if (ev.kind === 'blackout' || ev.kind === 'cargo_ship' || ev.kind === 'rescue_ship') {
      return;
    }

    ev.spawnTimer -= dt;
    if (ev.spawnTimer > 0) return;

    if (ev.kind === 'asteroids') {
      ev.spawnTimer = 0.85;
      const slot = this.asteroidPool.find((a) => !a.active);
      if (slot) {
        // Keep safe lane offset away from direct guaranteed lock
        const targetX = THREE.MathUtils.clamp(
          THREE.MathUtils.randFloat(-this.boundsX * 0.92, this.boundsX * 0.92),
          -this.boundsX,
          this.boundsX
        );
        const targetY = THREE.MathUtils.randFloat(this.boundsYMin + 0.8, this.boundsYMax - 0.6);
        slot.active = true;
        slot.id = this.nextItemId++;
        slot.x = targetX;
        slot.y = targetY;
        slot.z = -92;
        slot.vx = THREE.MathUtils.randFloat(-1.4, 1.4);
        slot.vy = THREE.MathUtils.randFloat(-0.6, 0.6);
        slot.vz = 34 + Math.random() * 10;
        slot.warnTimer = 0.65;
        slot.hitPlayer = false;
        slot.nearMissed = false;
        slot.scale = THREE.MathUtils.randFloat(0.85, 1.35);
        slot.mesh.scale.setScalar(slot.scale);
        slot.mesh.position.set(slot.x, slot.y, slot.z);
        slot.mesh.visible = true;
      }
    } else if (ev.kind === 'falling_ice') {
      ev.spawnTimer = 0.82;
      const slot = this.icePool.find((a) => !a.active);
      if (slot) {
        const laneX = THREE.MathUtils.randFloat(-this.boundsX * 0.9, this.boundsX * 0.9);
        slot.active = true;
        slot.id = this.nextItemId++;
        slot.x = laneX;
        slot.y = 14.5;
        slot.z = THREE.MathUtils.randFloat(-24, -6);
        slot.vx = 0;
        slot.vy = -12.5;
        slot.vz = 14;
        slot.warnTimer = 0.72;
        slot.hitPlayer = false;
        slot.nearMissed = false;
        slot.mesh.position.set(slot.x, slot.y, slot.z);
        slot.mesh.visible = true;
      }
    } else if (ev.kind === 'lava_eruption') {
      ev.spawnTimer = 0.95;
      const slot = this.lavaPool.find((a) => !a.active);
      if (slot) {
        // Avoid spawning right on top of player immediately — always leave escape lane
        let laneX = THREE.MathUtils.randFloat(-this.boundsX * 0.88, this.boundsX * 0.88);
        if (Math.abs(laneX - playerX) < 2.2) {
          laneX = THREE.MathUtils.clamp(laneX + (laneX >= 0 ? -4.2 : 4.2), -this.boundsX, this.boundsX);
        }
        slot.active = true;
        slot.id = this.nextItemId++;
        slot.x = laneX;
        slot.y = -11.5;
        slot.z = -14;
        slot.vx = 0;
        slot.vy = 13.5;
        slot.vz = 13;
        slot.warnTimer = 0.78;
        slot.hitPlayer = false;
        slot.nearMissed = false;
        slot.mesh.position.set(slot.x, slot.y, slot.z);
        slot.mesh.visible = true;
      }
    } else if (ev.kind === 'closing_gates') {
      ev.spawnTimer = 2.65;
      const slot = this.gatePool.find((a) => !a.active);
      if (slot) {
        slot.active = true;
        slot.id = this.nextItemId++;
        slot.x = 0;
        slot.y = 0.5;
        slot.z = -84;
        slot.vz = 27;
        // Guaranteed wide safe gap (7.4 units wide)
        slot.gapX = THREE.MathUtils.randFloat(-this.boundsX * 0.58, this.boundsX * 0.58);
        slot.phase = 0;
        slot.warnTimer = 0.7;
        slot.hitPlayer = false;
        slot.nearMissed = false;
        slot.mesh.position.set(0, slot.y, slot.z);
        slot.mesh.visible = true;
      }
    } else if (ev.kind === 'swinging_cranes') {
      ev.spawnTimer = 2.4;
      const slot = this.cranePool.find((a) => !a.active);
      if (slot) {
        slot.active = true;
        slot.id = this.nextItemId++;
        slot.x = THREE.MathUtils.randFloat(-this.boundsX * 0.45, this.boundsX * 0.45);
        slot.y = 0;
        slot.z = -82;
        slot.vz = 26;
        slot.phase = Math.random() * Math.PI * 2;
        slot.warnTimer = 0.6;
        slot.hitPlayer = false;
        slot.nearMissed = false;
        slot.mesh.position.set(slot.x, 0, slot.z);
        slot.mesh.visible = true;
      }
    } else if (ev.kind === 'meteor_shower') {
      ev.spawnTimer = 0.52;
      const slot = this.meteorPool.find((a) => !a.active);
      if (slot) {
        slot.active = true;
        slot.id = this.nextItemId++;
        slot.x = THREE.MathUtils.randFloat(-this.boundsX * 0.95, this.boundsX * 0.95);
        slot.y = THREE.MathUtils.randFloat(playerY - 3.5, playerY + 4.5);
        slot.z = -88;
        slot.vx = THREE.MathUtils.randFloat(-4.2, 4.2);
        slot.vy = THREE.MathUtils.randFloat(-2.5, -0.4);
        slot.vz = 42 + Math.random() * 14;
        slot.hitPlayer = false;
        slot.nearMissed = false;
        slot.mesh.position.set(slot.x, slot.y, slot.z);
        slot.mesh.visible = true;
      }
    } else if (ev.kind === 'bonus_ring_run' && ev.ringsSpawned < 6) {
      ev.spawnTimer = 1.25;
      const slot = this.ringPool.find((a) => !a.active);
      if (slot) {
        const idx = ev.ringsSpawned;
        ev.ringsSpawned++;
        slot.active = true;
        slot.id = this.nextItemId++;
        slot.x = Math.sin(idx * 1.1) * (this.boundsX * 0.52);
        slot.y = Math.cos(idx * 0.9) * 2.1 + 0.6;
        slot.z = -78;
        slot.vz = 26;
        slot.hitPlayer = false;
        slot.nearMissed = false;
        slot.mesh.position.set(slot.x, slot.y, slot.z);
        slot.mesh.visible = true;
      }
    }
  }

  private updatePool(
    pool: HazardItem[],
    dt: number,
    realDt: number,
    px: number,
    py: number,
    pz: number,
    invincible: boolean,
    damage: number
  ): void {
    for (const item of pool) {
      if (!item.active) continue;
      if (item.warnTimer > 0) {
        item.warnTimer -= realDt;
        if (item.warnMesh) {
          item.warnMesh.visible = true;
          item.warnMesh.scale.setScalar(1.0 + Math.sin(realDt * 30 + item.id) * 0.14);
        }
      } else if (item.warnMesh) {
        item.warnMesh.visible = false;
      }

      item.x += item.vx * dt;
      item.y += item.vy * dt;
      item.z += item.vz * dt;
      item.mesh.position.set(item.x, item.y, item.z);

      if (item.kind === 'asteroids' || item.kind === 'meteor') {
        item.mesh.rotation.x += dt * 1.8;
        item.mesh.rotation.y += dt * 2.2;
      }

      const dz = Math.abs(item.z - pz);
      const hitDist = item.radius * item.scale + 1.05;
      if (!item.hitPlayer && dz < 2.2) {
        const d = Math.hypot(item.x - px, item.y - py);
        if (d < hitDist) {
          item.hitPlayer = true;
          if (this.activeEvent) this.activeEvent.tookHit = true;
          if (!invincible) {
            this.cb.onPlayerHit(damage, item.x, item.y, item.kind === 'asteroids');
          }
          this.cb.onPlayExplosion(item.x, item.y, item.z, item.kind === 'falling_ice' ? 0x67e8f9 : 0xff7b1c, 0.95);
          item.active = false;
          item.mesh.visible = false;
          continue;
        }
      }

      // Near-miss bonus once item passes behind player's plane without colliding
      if (!item.hitPlayer && !item.nearMissed && item.z > pz + 1.5 && item.z < pz + 6.5) {
        const d = Math.hypot(item.x - px, item.y - py);
        if (d < hitDist + 3.4) {
          item.nearMissed = true;
          this.cb.onNearMiss(item.x, item.y);
        }
      }

      if (item.z > pz + 14 || item.y < -18 || item.y > 24) {
        item.active = false;
        item.mesh.visible = false;
      }
    }
  }

  private updateGates(
    dt: number,
    realDt: number,
    px: number,
    py: number,
    pz: number,
    invincible: boolean
  ): void {
    const halfGap = 3.85; // 7.7 unit wide guaranteed safe opening
    for (const g of this.gatePool) {
      if (!g.active) continue;
      g.phase += realDt;
      g.z += g.vz * dt;
      g.mesh.position.set(0, g.y, g.z);

      // Smoothly close toward gap edges as gate approaches
      const closeFrac = THREE.MathUtils.clamp((g.z + 78) / 60, 0, 1);
      const currentHalfGap = THREE.MathUtils.lerp(11.5, halfGap, closeFrac);
      if (g.leftGate && g.rightGate) {
        g.leftGate.position.x = g.gapX - currentHalfGap - 8.0;
        g.rightGate.position.x = g.gapX + currentHalfGap + 8.0;
      }

      if (!g.hitPlayer && Math.abs(g.z - pz) < 1.8) {
        const distFromGap = Math.abs(px - g.gapX);
        if (distFromGap > currentHalfGap - 0.6) {
          g.hitPlayer = true;
          if (this.activeEvent) this.activeEvent.tookHit = true;
          if (!invincible) {
            this.cb.onPlayerHit(22, px, py, true);
          }
          this.cb.onPlayExplosion(px, py, pz, 0x38bdf8, 1.0);
        } else if (!g.nearMissed && distFromGap > currentHalfGap - 2.3) {
          g.nearMissed = true;
          this.cb.onNearMiss(px, py);
        }
      }

      if (g.z > pz + 12) {
        g.active = false;
        g.mesh.visible = false;
      }
    }
  }

  private updateCranes(
    dt: number,
    realDt: number,
    px: number,
    py: number,
    pz: number,
    invincible: boolean
  ): void {
    for (const c of this.cranePool) {
      if (!c.active) continue;
      c.phase += realDt * 2.2;
      c.z += c.vz * dt;
      c.mesh.position.set(c.x, 0, c.z);
      const angle = Math.sin(c.phase) * 0.85;
      if (c.cranePivot) {
        c.cranePivot.rotation.z = angle;
      }

      const clawX = c.x + Math.sin(angle) * 8.8;
      const clawY = 7.6 - Math.cos(angle) * 8.8;
      if (c.warnMesh) {
        c.warnMesh.visible = c.z < -26;
        c.warnMesh.position.set(clawX - c.x, clawY, 1.2);
      }

      if (!c.hitPlayer && Math.abs(c.z - pz) < 2.2) {
        const d = Math.hypot(clawX - px, clawY - py);
        if (d < 2.45) {
          c.hitPlayer = true;
          if (this.activeEvent) this.activeEvent.tookHit = true;
          if (!invincible) {
            this.cb.onPlayerHit(22, clawX, clawY, true);
          }
          this.cb.onPlayExplosion(clawX, clawY, pz, 0xfbbf24, 1.1);
        } else if (!c.nearMissed && d < 5.2) {
          c.nearMissed = true;
          this.cb.onNearMiss(clawX, clawY);
        }
      }

      if (c.z > pz + 12) {
        c.active = false;
        c.mesh.visible = false;
      }
    }
  }

  private updateCargo(
    dt: number,
    realDt: number,
    px: number,
    py: number,
    pz: number,
    invincible: boolean
  ): void {
    const c = this.cargoItem;
    if (!c.active) return;
    c.x += c.vx * dt;
    c.z += c.vz * realDt;
    c.mesh.position.set(c.x, c.y, c.z);

    if (!c.hitPlayer && Math.abs(c.z - pz) < 2.8) {
      if (Math.abs(px - c.x) < 8.1 && Math.abs(py - c.y) < 2.35) {
        c.hitPlayer = true;
        if (this.activeEvent) this.activeEvent.tookHit = true;
        if (!invincible) {
          this.cb.onPlayerHit(26, c.x, c.y, true);
        }
        this.cb.onPlayExplosion(px, py, pz, 0xf59e0b, 1.2);
      } else if (!c.nearMissed && Math.abs(px - c.x) < 10.2 && Math.abs(py - c.y) < 4.5) {
        c.nearMissed = true;
        this.cb.onNearMiss(px, py);
      }
    }

    if (Math.abs(c.x) > this.boundsX + 20 || c.z > pz + 15) {
      c.active = false;
      c.mesh.visible = false;
    }
  }

  private updateRescue(
    realDt: number,
    px: number,
    py: number,
    pz: number,
    isAuthoritative: boolean
  ): void {
    const r = this.rescueItem;
    if (!r.active) return;
    r.phase += realDt * 1.4;
    r.z = THREE.MathUtils.damp(r.z, -10, 1.6, realDt);
    r.x = THREE.MathUtils.damp(r.x, Math.sin(r.phase) * (this.boundsX * 0.45), 1.8, realDt);
    r.y = THREE.MathUtils.damp(r.y, 1.0 + Math.cos(r.phase * 1.3) * 1.3, 1.8, realDt);
    r.mesh.position.set(r.x, r.y, r.z);
    if (r.warnMesh) {
      r.warnMesh.rotation.z += realDt * 2.4;
    }

    const dist = Math.hypot(r.x - px, r.y - py, (r.z - pz) * 0.3);
    if (dist < 6.2 && this.activeEvent?.kind === 'rescue_ship') {
      this.activeEvent.rescueCharge = Math.min(100, this.activeEvent.rescueCharge + realDt * 38);
      this.activeEvent.progress = Math.round(this.activeEvent.rescueCharge);
      if (this.activeEvent.rescueCharge >= 100 && isAuthoritative) {
        this.cb.onPlayChime();
        this.cb.onRescueComplete();
        this.cb.onPickupText('SHIP RESCUED +1200');
        r.active = false;
        r.mesh.visible = false;
        this.finishActiveEvent(true);
      }
    }

    if (this.activeEvent?.kind !== 'rescue_ship') {
      r.active = false;
      r.mesh.visible = false;
    }
  }

  private updateRings(
    dt: number,
    realDt: number,
    px: number,
    py: number,
    pz: number,
    isAuthoritative: boolean
  ): void {
    for (const ring of this.ringPool) {
      if (!ring.active) continue;
      ring.z += ring.vz * dt;
      ring.mesh.position.set(ring.x, ring.y, ring.z);
      ring.mesh.rotation.z += realDt * 1.8;

      if (!ring.hitPlayer && Math.abs(ring.z - pz) < 2.2) {
        const d = Math.hypot(ring.x - px, ring.y - py);
        if (d < 3.45) {
          ring.hitPlayer = true;
          ring.active = false;
          ring.mesh.visible = false;
          this.cb.onPlayChime();
          if (this.activeEvent?.kind === 'bonus_ring_run') {
            this.activeEvent.ringsCollected++;
            this.activeEvent.progress = this.activeEvent.ringsCollected;
          }
          const bonus = 400 + (this.activeEvent?.ringsCollected ?? 1) * 150;
          this.cb.onScoreBonus(bonus);
          this.cb.onPickupText(`RING +${bonus}`);
          if (isAuthoritative && Math.random() < 0.35) {
            this.spawnPowerUp(ring.x, ring.y, pz - 18);
          }
          continue;
        }
      }

      if (ring.z > pz + 10) {
        ring.active = false;
        ring.mesh.visible = false;
      }
    }
  }

  private updatePowerUps(
    dt: number,
    px: number,
    py: number,
    pz: number,
    magnetRange: number,
    isAuthoritative: boolean
  ): void {
    for (const p of this.powerUpPool) {
      if (!p.active) continue;
      p.age += dt;
      p.z += 15 * dt;
      const dx = px - p.x;
      const dy = py - p.y;
      const dz = pz - p.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < magnetRange && dist > 0.01) {
        const pull = 28 * dt;
        p.x += (dx / dist) * pull;
        p.y += (dy / dist) * pull;
        p.z += (dz / dist) * pull;
      }
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.rotation.y += dt * 3.0;
      p.mesh.rotation.x += dt * 1.4;

      if (Math.hypot(p.x - px, p.y - py, (p.z - pz) * 0.7) < 2.25) {
        p.active = false;
        p.mesh.visible = false;
        this.cb.onPlayChime();
        this.cb.onPowerUpCollected(p.kind);
        continue;
      }

      if (p.z > pz + 10 || p.age > 14) {
        p.active = false;
        p.mesh.visible = false;
      }
    }
    void isAuthoritative;
  }

  // ─── Co-op Sync (Host -> Guest) ──────────────────────────────────────────────
  public exportSync(): {
    activeEvent: CoopEventSync | null;
    hazards: CoopHazardItemSync[];
    powerUps: CoopPowerUpSync[];
  } {
    const hazards: CoopHazardItemSync[] = [];
    const pushPool = (pool: HazardItem[]) => {
      for (const h of pool) {
        if (!h.active) continue;
        hazards.push({
          id: h.id,
          kind: h.kind,
          x: Number(h.x.toFixed(2)),
          y: Number(h.y.toFixed(2)),
          z: Number(h.z.toFixed(2)),
          vx: Number(h.vx.toFixed(2)),
          vy: Number(h.vy.toFixed(2)),
          vz: Number(h.vz.toFixed(2)),
          radius: h.radius,
          gapX: h.gapX,
          phase: Number(h.phase.toFixed(2)),
          warnTimer: Number(h.warnTimer.toFixed(2)),
          scale: h.scale,
        });
      }
    };
    pushPool(this.asteroidPool);
    pushPool(this.icePool);
    pushPool(this.lavaPool);
    pushPool(this.gatePool);
    pushPool(this.cranePool);
    pushPool(this.meteorPool);
    pushPool(this.ringPool);
    if (this.cargoItem.active) {
      const c = this.cargoItem;
      hazards.push({
        id: c.id,
        kind: 'cargo',
        x: Number(c.x.toFixed(2)),
        y: Number(c.y.toFixed(2)),
        z: Number(c.z.toFixed(2)),
        vx: c.vx,
        vy: c.vy,
        vz: c.vz,
        radius: c.radius,
      });
    }
    if (this.rescueItem.active) {
      const r = this.rescueItem;
      hazards.push({
        id: r.id,
        kind: 'rescue',
        x: Number(r.x.toFixed(2)),
        y: Number(r.y.toFixed(2)),
        z: Number(r.z.toFixed(2)),
        vx: 0,
        vy: 0,
        vz: 0,
        radius: r.radius,
        phase: Number(r.phase.toFixed(2)),
      });
    }

    const powerUps: CoopPowerUpSync[] = this.powerUpPool
      .filter((p) => p.active)
      .map((p) => ({
        id: p.id,
        kind: p.kind,
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        z: Number(p.z.toFixed(2)),
      }));

    return {
      activeEvent: this.activeEvent
        ? {
            kind: this.activeEvent.kind,
            category: this.activeEvent.category,
            timeLeft: Number(this.activeEvent.timeLeft.toFixed(2)),
            duration: this.activeEvent.duration,
            blackoutFactor: Number(this.blackoutFactor.toFixed(2)),
            progress: this.activeEvent.progress,
            progressTarget: this.activeEvent.progressTarget,
          }
        : null,
      hazards,
      powerUps,
    };
  }

  public applySync(
    syncEvent: CoopEventSync | null | undefined,
    syncHazards: CoopHazardItemSync[] | undefined,
    syncPowerUps: CoopPowerUpSync[] | undefined
  ): void {
    if (syncEvent) {
      const prevKind = this.activeEvent?.kind;
      this.activeEvent = {
        kind: syncEvent.kind,
        category: syncEvent.category,
        timeLeft: syncEvent.timeLeft,
        duration: syncEvent.duration,
        spawnTimer: 99,
        tookHit: false,
        progress: syncEvent.progress,
        progressTarget: syncEvent.progressTarget,
        ambushSpawned: true,
        rescueCharge: syncEvent.progress,
        ringsCollected: syncEvent.progress,
        ringsSpawned: 6,
        blackoutHold: syncEvent.kind === 'blackout',
      };
      if (prevKind !== syncEvent.kind) {
        const label =
          syncEvent.category === 'hazard'
            ? HAZARD_EVENT_LABELS[syncEvent.kind as HazardEventKind]
            : RANDOM_EVENT_LABELS[syncEvent.kind as RandomEventKind];
        this.cb.onBanner(
          `${syncEvent.category === 'hazard' ? 'HAZARD' : 'EVENT'} · ${label}`,
          1.5,
          syncEvent.category === 'hazard' ? 'boss' : 'normal'
        );
      }
    } else if (syncEvent === null) {
      this.activeEvent = null;
    }

    if (syncHazards) {
      const byPool: Record<string, HazardItem[]> = {
        asteroids: this.asteroidPool,
        falling_ice: this.icePool,
        lava_eruption: this.lavaPool,
        closing_gates: this.gatePool,
        swinging_cranes: this.cranePool,
        meteor: this.meteorPool,
        ring: this.ringPool,
      };
      const usedCount: Record<string, number> = {};
      let sawCargo = false;
      let sawRescue = false;

      for (const h of syncHazards) {
        if (h.kind === 'cargo') {
          sawCargo = true;
          this.cargoItem.active = true;
          this.cargoItem.x = h.x;
          this.cargoItem.y = h.y;
          this.cargoItem.z = h.z;
          this.cargoItem.vx = h.vx;
          this.cargoItem.vz = h.vz;
          this.cargoItem.mesh.position.set(h.x, h.y, h.z);
          this.cargoItem.mesh.visible = true;
          continue;
        }
        if (h.kind === 'rescue') {
          sawRescue = true;
          this.rescueItem.active = true;
          this.rescueItem.x = h.x;
          this.rescueItem.y = h.y;
          this.rescueItem.z = h.z;
          this.rescueItem.phase = h.phase ?? 0;
          this.rescueItem.mesh.position.set(h.x, h.y, h.z);
          this.rescueItem.mesh.visible = true;
          continue;
        }
        const pool = byPool[h.kind];
        if (!pool) continue;
        const idx = usedCount[h.kind] ?? 0;
        if (idx >= pool.length) continue;
        usedCount[h.kind] = idx + 1;
        const slot = pool[idx];
        slot.active = true;
        slot.id = h.id;
        slot.x = h.x;
        slot.y = h.y;
        slot.z = h.z;
        slot.vx = h.vx;
        slot.vy = h.vy;
        slot.vz = h.vz;
        slot.gapX = h.gapX ?? 0;
        slot.phase = h.phase ?? 0;
        slot.warnTimer = h.warnTimer ?? 0;
        slot.scale = h.scale ?? 1;
        slot.mesh.scale.setScalar(slot.scale);
        slot.mesh.position.set(h.x, h.y, h.z);
        slot.mesh.visible = true;
      }

      for (const [k, pool] of Object.entries(byPool)) {
        const start = usedCount[k] ?? 0;
        for (let i = start; i < pool.length; i++) {
          pool[i].active = false;
          pool[i].mesh.visible = false;
        }
      }
      if (!sawCargo) {
        this.cargoItem.active = false;
        this.cargoItem.mesh.visible = false;
      }
      if (!sawRescue) {
        this.rescueItem.active = false;
        this.rescueItem.mesh.visible = false;
      }
    }

    if (syncPowerUps) {
      for (let i = 0; i < this.powerUpPool.length; i++) {
        const slot = this.powerUpPool[i];
        const src = syncPowerUps[i];
        if (!src) {
          slot.active = false;
          slot.mesh.visible = false;
          continue;
        }
        const spec = POWERUP_SPECS[src.kind];
        slot.active = true;
        slot.id = src.id;
        slot.kind = src.kind;
        slot.x = src.x;
        slot.y = src.y;
        slot.z = src.z;
        slot.coreMat.emissive.setHex(spec.hex);
        slot.ringMat.color.setHex(spec.hex);
        slot.mesh.position.set(src.x, src.y, src.z);
        slot.mesh.visible = true;
      }
    }
  }

  public dispose(): void {
    this.scene.remove(this.group);
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
  }
}
