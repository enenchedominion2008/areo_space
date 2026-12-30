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

import { mergeNormalizedGeometries } from './geometryMerge';
import {
  getAsteroidRockTextures,
  getBlastWallTextures,
  getCargoContainerTexture,
  getHazardStripeTexture,
  getIceCrystalTextures,
  getMagmaTextures,
} from './hazardTextures';

export interface HazardsCallbacks {
  onBanner: (text: string, duration?: number, priority?: 'normal' | 'boss') => void;
  onPickupText: (text: string) => void;
  onPlayerHit: (
    damage: number,
    sourceX: number,
    sourceY: number,
    heavy?: boolean,
    pierceHullDamage?: number
  ) => void;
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
  leftGate?: THREE.Object3D;
  rightGate?: THREE.Object3D;
  leftBroken?: boolean;
  rightBroken?: boolean;
  cranePivot?: THREE.Group;
}

interface DebrisChunk {
  active: boolean;
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
  maxLife: number;
  baseScale: number;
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
  private debrisPool: DebrisChunk[] = [];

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

    const wallTex = getBlastWallTextures();
    const stripeTex = getHazardStripeTexture();
    const rockTex = getAsteroidRockTextures();
    const magmaTex = getMagmaTextures();
    const iceTex = getIceCrystalTextures();
    const containerTex = getCargoContainerTexture();

    const makeM = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(sx, sy, sz)
      );

    // 1. Asteroids (Violet Void) — cratered multi-boulder cluster with glowing violet ore spikes
    const rockParts: Array<{ geometry: THREE.BufferGeometry; matrix?: THREE.Matrix4 }> = [];
    const mainRock = new THREE.DodecahedronGeometry(1.38, 1);
    const rp = mainRock.getAttribute('position');
    for (let i = 0; i < rp.count; i++) {
      const vx = rp.getX(i);
      const vy = rp.getY(i);
      const vz = rp.getZ(i);
      const n = 1 + 0.17 * Math.sin(vx * 3.1 + vy * 2.2) * Math.cos(vz * 2.7 - vx * 1.4);
      rp.setXYZ(i, vx * n, vy * n * 0.92, vz * n);
    }
    mainRock.computeVertexNormals();
    rockParts.push({ geometry: mainRock });
    rockParts.push({ geometry: new THREE.DodecahedronGeometry(0.68, 0), matrix: makeM(0.92, 0.48, 0.35, 0.4, 0.8, 0.2) });
    rockParts.push({ geometry: new THREE.DodecahedronGeometry(0.56, 0), matrix: makeM(-0.88, -0.45, -0.25, 0.9, 0.2, 0.5) });
    rockParts.push({ geometry: new THREE.DodecahedronGeometry(0.45, 0), matrix: makeM(0.25, -0.82, 0.62, 0.2, 1.1, 0.3) });
    const rockGeo = this.trackGeo(mergeNormalizedGeometries(rockParts));
    const oreGeo = this.trackGeo(
      mergeNormalizedGeometries([
        { geometry: new THREE.ConeGeometry(0.24, 1.15, 5), matrix: makeM(0.75, 0.88, 0.42, 0.2, 0.3, -0.58) },
        { geometry: new THREE.ConeGeometry(0.2, 0.95, 5), matrix: makeM(-0.92, 0.35, 0.48, 0.3, 0.1, 1.05) },
        { geometry: new THREE.ConeGeometry(0.18, 0.82, 5), matrix: makeM(0.18, -0.55, 1.08, 1.18, 0, -0.2) },
      ])
    );
    const rockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x6b5686,
        map: rockTex.map,
        bumpMap: rockTex.bumpMap,
        bumpScale: 0.14,
        emissive: 0x6d28d9,
        emissiveMap: rockTex.emissiveMap,
        emissiveIntensity: 0.95,
        roughness: 0.86,
        metalness: 0.18,
      })
    );
    const oreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf5d0fe,
        emissive: 0xc026d3,
        emissiveIntensity: 1.55,
        roughness: 0.18,
        metalness: 0.35,
      })
    );
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(rockGeo, rockMat), new THREE.Mesh(oreGeo, oreMat));
      const warn = new THREE.Mesh(warnRingGeo, warnVioletMat);
      warn.position.z = 2.1;
      g.add(warn);
      g.visible = false;
      this.group.add(g);
      this.asteroidPool.push(this.makeItem('asteroids', g, 1.55, warn));
    }

    // 2. Falling Ice (Cryo Prism) — multi-shard glacial stalactite cluster with frozen core
    const iceClusterGeo = this.trackGeo(
      mergeNormalizedGeometries([
        { geometry: new THREE.ConeGeometry(1.05, 4.6, 6), matrix: makeM(0, -0.1, 0, Math.PI, 0, 0) },
        { geometry: new THREE.ConeGeometry(0.48, 2.8, 5), matrix: makeM(0.68, 0.55, 0.32, Math.PI + 0.08, 0.4, -0.12) },
        { geometry: new THREE.ConeGeometry(0.42, 2.45, 5), matrix: makeM(-0.62, 0.72, -0.25, Math.PI - 0.06, 0.2, 0.14) },
        { geometry: new THREE.ConeGeometry(0.35, 1.9, 5), matrix: makeM(0.18, 0.95, -0.64, Math.PI + 0.1, 0.8, 0.06) },
        { geometry: new THREE.DodecahedronGeometry(1.12, 0), matrix: makeM(0, 2.05, 0, 0.2, 0.6, 0.1, 1.15, 0.55, 1.05) },
      ])
    );
    const iceCoreGeo = this.trackGeo(new THREE.OctahedronGeometry(0.62, 0));
    const iceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcffafe,
        map: iceTex.map,
        bumpMap: iceTex.bumpMap,
        bumpScale: 0.09,
        emissive: 0x0ea5e9,
        emissiveMap: iceTex.emissiveMap,
        emissiveIntensity: 0.65,
        roughness: 0.12,
        metalness: 0.28,
        transparent: true,
        opacity: 0.9,
      })
    );
    const iceCoreMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.88 })
    );
    for (let i = 0; i < 9; i++) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(iceCoreGeo, iceCoreMat);
      core.scale.set(0.75, 1.9, 0.75);
      core.position.y = 0.55;
      g.add(new THREE.Mesh(iceClusterGeo, iceMat), core);
      const warn = new THREE.Mesh(warnRingGeo, warnCyanMat);
      warn.rotation.x = Math.PI / 2;
      warn.position.y = -3.9;
      g.add(warn);
      g.visible = false;
      this.group.add(g);
      this.icePool.push(this.makeItem('falling_ice', g, 1.45, warn));
    }

    // 3. Lava Eruptions (Crimson Magma) — basalt fissure vent + magma plume + molten crown
    const lavaColumnGeo = this.trackGeo(
      mergeNormalizedGeometries([
        { geometry: new THREE.CylinderGeometry(0.88, 1.42, 8.6, 10) },
        { geometry: new THREE.CylinderGeometry(1.15, 0.92, 0.95, 10), matrix: makeM(0, 4.35, 0) },
        { geometry: new THREE.DodecahedronGeometry(0.55, 0), matrix: makeM(0.85, 4.55, 0.25, 0.3, 0.6, 0.1) },
        { geometry: new THREE.DodecahedronGeometry(0.45, 0), matrix: makeM(-0.78, 4.7, -0.3, 0.7, 0.2, 0.4) },
      ])
    );
    const basaltVentGeo = this.trackGeo(
      mergeNormalizedGeometries([
        { geometry: new THREE.CylinderGeometry(1.55, 2.2, 1.4, 8), matrix: makeM(0, -4.0, 0) },
        { geometry: new THREE.TorusGeometry(1.38, 0.24, 6, 10), matrix: makeM(0, -3.25, 0, Math.PI / 2, 0, 0) },
      ])
    );
    const lavaMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b170f,
        map: magmaTex.map,
        bumpMap: magmaTex.bumpMap,
        bumpScale: 0.14,
        emissive: 0xff4500,
        emissiveMap: magmaTex.emissiveMap,
        emissiveIntensity: 1.85,
        roughness: 0.42,
        metalness: 0.12,
      })
    );
    const basaltMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x261d1b,
        bumpMap: rockTex.bumpMap,
        bumpScale: 0.12,
        emissive: 0x7c1d05,
        emissiveIntensity: 0.45,
        roughness: 0.92,
        metalness: 0.15,
      })
    );
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lavaColumnGeo, lavaMat), new THREE.Mesh(basaltVentGeo, basaltMat));
      const warn = new THREE.Mesh(warnRingGeo, warnRedMat);
      warn.rotation.x = Math.PI / 2;
      warn.position.y = 4.95;
      g.add(warn);
      g.visible = false;
      this.group.add(g);
      this.lavaPool.push(this.makeItem('lava_eruption', g, 1.55, warn));
    }

    // 4. Closing Blast Gates (Cobalt Tunnel) — heavy industrial breakable bulkhead walls
    // Build a single detailed left-side slab (inner edge at x = +8.0); mirror rotation.y = PI for right slab
    const makeGateSlab = (isRight: boolean) => {
      const sideSign = isRight ? -1 : 1;
      const armorGeo = this.trackGeo(
        mergeNormalizedGeometries([
          // Main thick reinforced bulkhead core
          { geometry: new THREE.BoxGeometry(15.6, 11.4, 1.35), matrix: makeM(isRight ? 0.2 : -0.2, 0, 0) },
          // Projecting horizontal blast ribs (front & back)
          { geometry: new THREE.BoxGeometry(15.4, 0.72, 1.88), matrix: makeM(isRight ? 0.15 : -0.15, 4.15, 0) },
          { geometry: new THREE.BoxGeometry(15.4, 0.72, 1.88), matrix: makeM(isRight ? 0.15 : -0.15, 1.45, 0) },
          { geometry: new THREE.BoxGeometry(15.4, 0.72, 1.88), matrix: makeM(isRight ? 0.15 : -0.15, -1.45, 0) },
          { geometry: new THREE.BoxGeometry(15.4, 0.72, 1.88), matrix: makeM(isRight ? 0.15 : -0.15, -4.15, 0) },
          // Top & bottom armored hydraulic track housings
          { geometry: new THREE.BoxGeometry(16.0, 1.05, 2.25), matrix: makeM(0, 5.75, 0) },
          { geometry: new THREE.BoxGeometry(16.0, 1.05, 2.25), matrix: makeM(0, -5.75, 0) },
        ])
      );
      const steelParts: Array<{ geometry: THREE.BufferGeometry; matrix?: THREE.Matrix4 }> = [];
      // Vertical reinforced structural I-beam buttresses
      for (const bx of [-5.8, -1.8, 2.2, 6.2]) {
        const px = isRight ? -bx : bx;
        steelParts.push({ geometry: new THREE.BoxGeometry(0.68, 11.8, 2.05), matrix: makeM(px, 0, 0) });
      }
      // Heavy sloped hydraulic piston cylinders along top & bottom edges
      for (const py of [-4.9, 0, 4.9]) {
        steelParts.push({
          geometry: new THREE.CylinderGeometry(0.32, 0.32, 10.5, 8),
          matrix: makeM(isRight ? 3.2 : -3.2, py, 0.75, 0, 0, Math.PI / 2),
        });
      }
      // Reinforced blast locking teeth on the closing inner edge
      for (const ty of [-3.6, -1.2, 1.2, 3.6]) {
        steelParts.push({
          geometry: new THREE.BoxGeometry(0.55, 0.95, 1.98),
          matrix: makeM(sideSign * 7.85, ty, 0),
        });
      }
      const steelGeo = this.trackGeo(mergeNormalizedGeometries(steelParts));
      const bumperGeo = this.trackGeo(new THREE.BoxGeometry(0.78, 11.7, 2.02));
      const beaconGeo = this.trackGeo(
        mergeNormalizedGeometries([
          { geometry: new THREE.BoxGeometry(0.18, 11.4, 2.1), matrix: makeM(sideSign * 7.98, 0, 0) },
          { geometry: new THREE.BoxGeometry(0.55, 0.45, 2.18), matrix: makeM(sideSign * 7.55, 4.85, 0) },
          { geometry: new THREE.BoxGeometry(0.55, 0.45, 2.18), matrix: makeM(sideSign * 7.55, -4.85, 0) },
          { geometry: new THREE.BoxGeometry(14.5, 0.2, 1.98), matrix: makeM(isRight ? 0.4 : -0.4, 0, 0) },
        ])
      );
      return { armorGeo, steelGeo, bumperGeo, beaconGeo };
    };

    const gateArmorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b5878,
        map: wallTex.map,
        bumpMap: wallTex.bumpMap,
        bumpScale: 0.14,
        emissive: 0x0ea5e9,
        emissiveMap: wallTex.emissiveMap,
        emissiveIntensity: 0.85,
        metalness: 0.72,
        roughness: 0.36,
      })
    );
    const gateSteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1a2636,
        metalness: 0.88,
        roughness: 0.28,
      })
    );
    const gateBumperMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        map: stripeTex.map,
        bumpMap: stripeTex.bumpMap,
        bumpScale: 0.08,
        emissive: 0xf59e0b,
        emissiveMap: stripeTex.emissiveMap,
        emissiveIntensity: 0.9,
        metalness: 0.45,
        roughness: 0.42,
      })
    );
    const gateBeaconMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));

    const leftGeos = makeGateSlab(false);
    const rightGeos = makeGateSlab(true);
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();

      const left = new THREE.Group();
      const lBumper = new THREE.Mesh(leftGeos.bumperGeo, gateBumperMat);
      lBumper.position.x = 7.62;
      left.add(
        new THREE.Mesh(leftGeos.armorGeo, gateArmorMat),
        new THREE.Mesh(leftGeos.steelGeo, gateSteelMat),
        lBumper,
        new THREE.Mesh(leftGeos.beaconGeo, gateBeaconMat)
      );

      const right = new THREE.Group();
      const rBumper = new THREE.Mesh(rightGeos.bumperGeo, gateBumperMat);
      rBumper.position.x = -7.62;
      right.add(
        new THREE.Mesh(rightGeos.armorGeo, gateArmorMat),
        new THREE.Mesh(rightGeos.steelGeo, gateSteelMat),
        rBumper,
        new THREE.Mesh(rightGeos.beaconGeo, gateBeaconMat)
      );

      g.add(left, right);
      g.visible = false;
      this.group.add(g);
      const item = this.makeItem('closing_gates', g, 1.2);
      item.leftGate = left;
      item.rightGate = right;
      item.leftBroken = false;
      item.rightBroken = false;
      this.gatePool.push(item);
    }

    // 5. Swinging Cranes (Hyperion Foundry) — overhead truss gantry + trolley + girder arm + demolition claw
    const gantryGeo = this.trackGeo(
      mergeNormalizedGeometries([
        { geometry: new THREE.BoxGeometry(11.5, 0.9, 1.3), matrix: makeM(0, 8.15, 0) },
        { geometry: new THREE.BoxGeometry(11.5, 0.4, 1.65), matrix: makeM(0, 7.6, 0) },
        { geometry: new THREE.BoxGeometry(1.4, 1.35, 1.75), matrix: makeM(0, 7.35, 0) },
        // End support columns framing overhead beam
        { geometry: new THREE.BoxGeometry(0.9, 2.2, 1.5), matrix: makeM(-5.4, 8.4, 0) },
        { geometry: new THREE.BoxGeometry(0.9, 2.2, 1.5), matrix: makeM(5.4, 8.4, 0) },
      ])
    );
    const armGeo = this.trackGeo(
      mergeNormalizedGeometries([
        // Twin steel girder rails
        { geometry: new THREE.BoxGeometry(0.28, 8.4, 0.78), matrix: makeM(-0.42, -4.2, 0) },
        { geometry: new THREE.BoxGeometry(0.28, 8.4, 0.78), matrix: makeM(0.42, -4.2, 0) },
        // Cross-brace truss bars
        { geometry: new THREE.BoxGeometry(0.95, 0.2, 0.24), matrix: makeM(0, -1.2, 0, 0, 0, 0.45) },
        { geometry: new THREE.BoxGeometry(0.95, 0.2, 0.24), matrix: makeM(0, -2.8, 0, 0, 0, -0.45) },
        { geometry: new THREE.BoxGeometry(0.95, 0.2, 0.24), matrix: makeM(0, -4.4, 0, 0, 0, 0.45) },
        { geometry: new THREE.BoxGeometry(0.95, 0.2, 0.24), matrix: makeM(0, -6.0, 0, 0, 0, -0.45) },
        { geometry: new THREE.BoxGeometry(0.95, 0.2, 0.24), matrix: makeM(0, -7.4, 0, 0, 0, 0.45) },
        // Heavy suspension collar
        { geometry: new THREE.CylinderGeometry(0.65, 0.78, 0.7, 8), matrix: makeM(0, -8.1, 0) },
      ])
    );
    const clawGeo = this.trackGeo(
      mergeNormalizedGeometries([
        // Heavy wrecking magnet head
        { geometry: new THREE.CylinderGeometry(1.15, 1.38, 0.95, 8), matrix: makeM(0, -8.85, 0) },
        // 4 curved demolition claw prongs
        { geometry: new THREE.BoxGeometry(0.32, 1.15, 0.36), matrix: makeM(1.1, -9.55, 0, 0, 0, -0.32) },
        { geometry: new THREE.BoxGeometry(0.32, 1.15, 0.36), matrix: makeM(-1.1, -9.55, 0, 0, 0, 0.32) },
        { geometry: new THREE.BoxGeometry(0.36, 1.15, 0.32), matrix: makeM(0, -9.55, 1.1, 0.32, 0, 0) },
        { geometry: new THREE.BoxGeometry(0.36, 1.15, 0.32), matrix: makeM(0, -9.55, -1.1, -0.32, 0, 0) },
      ])
    );
    const craneStripeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        map: stripeTex.map,
        bumpMap: stripeTex.bumpMap,
        bumpScale: 0.08,
        emissive: 0x92400e,
        emissiveMap: stripeTex.emissiveMap,
        emissiveIntensity: 0.65,
        metalness: 0.62,
        roughness: 0.42,
      })
    );
    const clawMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.35,
        metalness: 0.85,
        roughness: 0.28,
      })
    );
    const clawCoreMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    const clawCoreGeo = this.trackGeo(new THREE.CylinderGeometry(0.75, 0.75, 0.28, 12));
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(gantryGeo, craneStripeMat));
      const pivot = new THREE.Group();
      pivot.position.set(0, 7.6, 0);
      const coreGlow = new THREE.Mesh(clawCoreGeo, clawCoreMat);
      coreGlow.position.set(0, -9.32, 0);
      pivot.add(
        new THREE.Mesh(armGeo, craneStripeMat),
        new THREE.Mesh(clawGeo, clawMat),
        coreGlow
      );
      g.add(pivot);
      const warn = new THREE.Mesh(warnRingGeo, warnAmberMat);
      warn.position.set(0, -1.2, 1.5);
      g.add(warn);
      g.visible = false;
      this.group.add(g);
      const item = this.makeItem('swinging_cranes', g, 1.75, warn);
      item.cranePivot = pivot;
      this.cranePool.push(item);
    }

    // 6. Meteor Shower — jagged cratered meteor core + fiery trailing plasma tail
    const meteorGeo = this.trackGeo(new THREE.DodecahedronGeometry(0.95, 1));
    const meteorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x451a03,
        map: magmaTex.map,
        bumpMap: magmaTex.bumpMap,
        bumpScale: 0.14,
        emissive: 0xff6b00,
        emissiveMap: magmaTex.emissiveMap,
        emissiveIntensity: 1.9,
        roughness: 0.55,
        metalness: 0.15,
      })
    );
    const tailGeo = this.trackGeo(new THREE.ConeGeometry(0.85, 4.8, 8));
    const tailMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfb923c,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group();
      const rock = new THREE.Mesh(meteorGeo, meteorMat);
      rock.scale.set(1.0, 0.88, 1.35);
      const tail = new THREE.Mesh(tailGeo, tailMat);
      tail.rotation.x = -Math.PI / 2;
      tail.position.z = -2.85;
      g.add(rock, tail);
      g.visible = false;
      this.group.add(g);
      this.meteorPool.push(this.makeItem('meteor', g, 1.2));
    }

    // 7. Giant Cargo Ship — detailed orbital freighter with bridge tower, engine pods & corrugated containers
    {
      const g = new THREE.Group();
      const hullGeo = this.trackGeo(
        mergeNormalizedGeometries([
          // Lower keel & main deck
          { geometry: new THREE.BoxGeometry(16.2, 2.2, 3.8) },
          { geometry: new THREE.BoxGeometry(14.8, 0.55, 4.2), matrix: makeM(0, 1.05, 0) },
          // Chamfered armored bow & stern blocks
          { geometry: new THREE.CylinderGeometry(1.6, 2.2, 3.4, 4), matrix: makeM(8.5, 0, 0, 0, Math.PI / 4, -Math.PI / 2) },
          { geometry: new THREE.BoxGeometry(2.6, 3.8, 3.4), matrix: makeM(-7.4, 1.4, 0) },
          // Twin side thruster nacelles
          { geometry: new THREE.CylinderGeometry(0.95, 1.1, 4.6, 10), matrix: makeM(-8.6, 0.4, 2.3, 0, 0, Math.PI / 2) },
          { geometry: new THREE.CylinderGeometry(0.95, 1.1, 4.6, 10), matrix: makeM(-8.6, 0.4, -2.3, 0, 0, Math.PI / 2) },
          // Overhead container crane arches
          { geometry: new THREE.BoxGeometry(0.42, 2.6, 4.4), matrix: makeM(-2.8, 2.1, 0) },
          { geometry: new THREE.BoxGeometry(0.42, 2.6, 4.4), matrix: makeM(3.0, 2.1, 0) },
          // Antenna mast
          { geometry: new THREE.CylinderGeometry(0.08, 0.14, 2.4, 6), matrix: makeM(-7.4, 4.2, 0) },
        ])
      );
      const hullMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x3b485b,
          map: wallTex.map,
          bumpMap: wallTex.bumpMap,
          bumpScale: 0.08,
          emissive: 0x0f172a,
          emissiveIntensity: 0.35,
          metalness: 0.78,
          roughness: 0.42,
        })
      );
      g.add(new THREE.Mesh(hullGeo, hullMat));

      // 6 corrugated color-coded cargo containers stacked in two tiers
      const podColors = [0xf59e0b, 0x38bdf8, 0xf97316, 0x22c55e, 0xeab308, 0x06b6d4];
      const podGeo = this.trackGeo(new THREE.BoxGeometry(2.55, 1.15, 2.95));
      for (let i = 0; i < 6; i++) {
        const podMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: podColors[i],
            map: containerTex.map,
            bumpMap: containerTex.bumpMap,
            bumpScale: 0.1,
            emissive: podColors[i],
            emissiveIntensity: 0.28,
            roughness: 0.48,
            metalness: 0.38,
          })
        );
        const pod = new THREE.Mesh(podGeo, podMat);
        const col = i % 4;
        const row = Math.floor(i / 4);
        pod.position.set(-4.3 + col * 2.95, 1.75 + row * 1.22, 0);
        g.add(pod);
      }

      const beaconGeo = this.trackGeo(
        mergeNormalizedGeometries([
          { geometry: new THREE.BoxGeometry(0.45, 0.42, 4.1), matrix: makeM(9.2, 0.15, 0) },
          { geometry: new THREE.BoxGeometry(0.35, 0.45, 3.0), matrix: makeM(-6.15, 2.6, 0) }, // bridge windows
          { geometry: new THREE.CylinderGeometry(0.75, 0.95, 0.9, 10), matrix: makeM(-10.8, 0.4, 2.3, 0, 0, Math.PI / 2) },
          { geometry: new THREE.CylinderGeometry(0.75, 0.95, 0.9, 10), matrix: makeM(-10.8, 0.4, -2.3, 0, 0, Math.PI / 2) },
        ])
      );
      const beaconMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
      g.add(new THREE.Mesh(beaconGeo, beaconMat));
      g.visible = false;
      this.group.add(g);
      this.cargoItem = this.makeItem('cargo', g, 2.6);
    }

    // 8. Damaged Friendly Rescue Ship — detailed corvette with wings, dish & pulsing rescue beacon
    {
      const g = new THREE.Group();
      const bodyGeo = this.trackGeo(
        mergeNormalizedGeometries([
          { geometry: new THREE.ConeGeometry(1.05, 4.0, 6), matrix: makeM(0, 0, 0, -Math.PI / 2, 0, 0) },
          { geometry: new THREE.BoxGeometry(1.9, 0.65, 2.6), matrix: makeM(0, 0, 0.7) },
          { geometry: new THREE.BoxGeometry(4.8, 0.16, 1.35), matrix: makeM(0, -0.05, 0.65) },
          { geometry: new THREE.BoxGeometry(0.32, 0.85, 1.05), matrix: makeM(-2.35, 0.35, 0.85, 0, 0, 0.25) },
          { geometry: new THREE.BoxGeometry(0.32, 0.85, 1.05), matrix: makeM(2.35, 0.35, 0.85, 0, 0, -0.25) },
          { geometry: new THREE.CylinderGeometry(0.45, 0.55, 1.8, 8), matrix: makeM(0.95, -0.22, 1.1, Math.PI / 2, 0, 0) },
          { geometry: new THREE.CylinderGeometry(0.45, 0.55, 1.8, 8), matrix: makeM(-0.95, -0.22, 1.1, Math.PI / 2, 0, 0) },
          { geometry: new THREE.CylinderGeometry(0.48, 0.12, 0.25, 10), matrix: makeM(0, 0.62, 0.35, 0.35, 0, 0) },
        ])
      );
      const bodyMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xe0f2fe,
          emissive: 0x0ea5e9,
          emissiveIntensity: 0.9,
          roughness: 0.28,
          metalness: 0.58,
        })
      );
      const canopyMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x67e8f9 }));
      const canopy = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.75, 0.36, 1.15)), canopyMat);
      canopy.position.set(0, 0.38, -0.35);
      const auraGeo = this.trackGeo(new THREE.TorusGeometry(3.35, 0.1, 8, 32));
      const auraMat = this.trackMat(
        new THREE.MeshBasicMaterial({ color: 0x2dd4bf, transparent: true, opacity: 0.85 })
      );
      const aura = new THREE.Mesh(auraGeo, auraMat);
      g.add(new THREE.Mesh(bodyGeo, bodyMat), canopy, aura);
      g.visible = false;
      this.group.add(g);
      this.rescueItem = this.makeItem('rescue', g, 3.6, aura);
    }

    // 9. Bonus Ring Run — cyber-racing gate with segmented armor collar & 4 emitter fins
    const ringArmorGeo = this.trackGeo(
      mergeNormalizedGeometries([
        { geometry: new THREE.TorusGeometry(3.15, 0.24, 8, 28) },
        { geometry: new THREE.BoxGeometry(0.55, 1.1, 0.55), matrix: makeM(0, 3.35, 0) },
        { geometry: new THREE.BoxGeometry(0.55, 1.1, 0.55), matrix: makeM(0, -3.35, 0) },
        { geometry: new THREE.BoxGeometry(1.1, 0.55, 0.55), matrix: makeM(3.35, 0, 0) },
        { geometry: new THREE.BoxGeometry(1.1, 0.55, 0.55), matrix: makeM(-3.35, 0, 0) },
      ])
    );
    const ringArmorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0xd97706,
        emissiveIntensity: 0.55,
        metalness: 0.82,
        roughness: 0.32,
      })
    );
    const ringInnerGeo = this.trackGeo(new THREE.TorusGeometry(2.65, 0.14, 8, 28));
    const ringInnerMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.94 })
    );
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(ringArmorGeo, ringArmorMat), new THREE.Mesh(ringInnerGeo, ringInnerMat));
      g.visible = false;
      this.group.add(g);
      this.ringPool.push(this.makeItem('ring', g, 3.25));
    }

    // 10. Power-Up Orbs — faceted crystal core inside dual gyroscopic containment rings
    const puCoreGeo = this.trackGeo(new THREE.OctahedronGeometry(0.76, 0));
    const puRingGeo = this.trackGeo(
      mergeNormalizedGeometries([
        { geometry: new THREE.TorusGeometry(1.18, 0.075, 6, 20) },
        { geometry: new THREE.TorusGeometry(1.02, 0.06, 6, 20), matrix: makeM(0, 0, 0, Math.PI / 2, 0, 0) },
      ])
    );
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      const coreMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0x38bdf8,
          emissiveIntensity: 1.55,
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

    // 11. Pre-allocated shattering wall debris chunk pool (zero allocations on wall break!)
    const chunkGeo = this.trackGeo(new THREE.BoxGeometry(0.85, 0.55, 0.65));
    const chunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4b6a8a,
        map: wallTex.map,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.45,
        metalness: 0.72,
        roughness: 0.35,
      })
    );
    for (let i = 0; i < 32; i++) {
      const m = new THREE.Mesh(chunkGeo, chunkMat);
      m.visible = false;
      this.group.add(m);
      this.debrisPool.push({
        active: false,
        mesh: m,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        life: 0,
        maxLife: 1.0,
        baseScale: 1,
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
    for (const d of this.debrisPool) {
      d.active = false;
      d.mesh.visible = false;
    }
    for (const gate of this.gatePool) {
      gate.leftBroken = false;
      gate.rightBroken = false;
      if (gate.leftGate) gate.leftGate.visible = true;
      if (gate.rightGate) gate.rightGate.visible = true;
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
    this.updateDebris(realDt);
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
        slot.leftBroken = false;
        slot.rightBroken = false;
        if (slot.leftGate) slot.leftGate.visible = true;
        if (slot.rightGate) slot.rightGate.visible = true;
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

  private spawnWallBreakDebris(x: number, y: number, z: number, dirSign: number): void {
    let spawned = 0;
    for (const d of this.debrisPool) {
      if (d.active) continue;
      d.active = true;
      d.x = x + (Math.random() - 0.5) * 3.8;
      d.y = y + (Math.random() - 0.5) * 4.2;
      d.z = z + (Math.random() - 0.5) * 1.1;
      d.vx = dirSign * (4 + Math.random() * 12) + (Math.random() - 0.5) * 8;
      d.vy = -2 + Math.random() * 11;
      d.vz = 14 + Math.random() * 24;
      d.rx = (Math.random() - 0.5) * 11;
      d.ry = (Math.random() - 0.5) * 11;
      d.rz = (Math.random() - 0.5) * 11;
      d.maxLife = 0.75 + Math.random() * 0.55;
      d.life = d.maxLife;
      d.baseScale = 0.65 + Math.random() * 1.15;
      d.mesh.position.set(d.x, d.y, d.z);
      d.mesh.scale.setScalar(d.baseScale);
      d.mesh.visible = true;
      spawned++;
      if (spawned >= 15) break;
    }
  }

  private updateDebris(dt: number): void {
    for (const d of this.debrisPool) {
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      d.vy -= 14 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.mesh.position.set(d.x, d.y, d.z);
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
      d.mesh.rotation.z += d.rz * dt;
      const frac = Math.max(0.01, d.life / d.maxLife);
      d.mesh.scale.setScalar(d.baseScale * frac);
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
        g.leftGate.visible = !g.leftBroken;
        g.rightGate.visible = !g.rightBroken;
      }

      if (Math.abs(g.z - pz) < 2.35) {
        const hitLeft = !g.leftBroken && px < g.gapX - (currentHalfGap - 0.55);
        const hitRight = !g.rightBroken && px > g.gapX + (currentHalfGap - 0.55);
        if (hitLeft || hitRight) {
          if (hitLeft) {
            g.leftBroken = true;
            if (g.leftGate) g.leftGate.visible = false;
            this.spawnWallBreakDebris(px, py, g.z, -1);
          } else {
            g.rightBroken = true;
            if (g.rightGate) g.rightGate.visible = false;
            this.spawnWallBreakDebris(px, py, g.z, 1);
          }
          g.hitPlayer = true;
          if (this.activeEvent) this.activeEvent.tookHit = true;
          this.cb.onPlayExplosion(px, py, g.z, 0x38bdf8, 1.35);
          this.cb.onPlayExplosion(px, py, g.z, 0xfbbf24, 1.0);
          if (!invincible) {
            // Shattering a closing blast wall reduces shield AND guarantees direct hull/life damage!
            this.cb.onPlayerHit(28, hitLeft ? px - 2.5 : px + 2.5, py, true, 18);
            this.cb.onPickupText('WALL CRASH · -18 HULL');
          } else {
            this.cb.onPickupText('WALL BREACHED');
          }
        } else if (!g.hitPlayer && !g.nearMissed && Math.abs(px - g.gapX) > currentHalfGap - 2.2) {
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
          brokenMask:
            h.kind === 'closing_gates'
              ? (h.leftBroken ? 1 : 0) | (h.rightBroken ? 2 : 0)
              : undefined,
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
        if (h.kind === 'closing_gates') {
          slot.leftBroken = Boolean((h.brokenMask ?? 0) & 1);
          slot.rightBroken = Boolean((h.brokenMask ?? 0) & 2);
          if (slot.leftGate) slot.leftGate.visible = !slot.leftBroken;
          if (slot.rightGate) slot.rightGate.visible = !slot.rightBroken;
        }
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
