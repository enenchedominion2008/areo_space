import * as THREE from 'three';
import { createExtendedLivingArenas, type ExtendedLivingArena } from './envLivingExtended';
import { mergeNormalizedGeometries } from './geometryMerge';
import type { ResolvedGraphicsQuality } from './graphics';
import type { ArenaThemeId } from './types';

interface CargoDroneState {
  x: number;
  y: number;
  z: number;
  speed: number;
  bobPhase: number;
  scale: number;
  movingToward: boolean;
  navHex: number;
}

interface SteamWisp {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseSize: number;
  ventX: number;
  ventY: number;
  ventZ: number;
  side: number;
}

interface TrafficRunnerState {
  x: number;
  y: number;
  z: number;
  speed: number;
  dir: number;
  scaleZ: number;
  hex: number;
}

interface ElectricSpark {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface WallTurbineState {
  side: number;
  y: number;
  z: number;
  angle: number;
  speed: number;
}

interface FarTowerState {
  x: number;
  h: number;
  w: number;
  d: number;
  z: number;
  span: number;
  wrapLimit: number;
  phase: number;
  freq: number;
}

interface BillboardState {
  texIdx: number;
  instIdx: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  span: number;
  wrapLimit: number;
}

interface BeaconState {
  x: number;
  y: number;
  z: number;
  phase: number;
  freq: number;
  hex: number;
}

const _m4 = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _col = new THREE.Color();

function createSoftVaporTexture(tintHex: string): THREE.CanvasTexture {
  const size = 96;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, tintHex);
  g.addColorStop(0.42, 'rgba(180,210,205,0.45)');
  g.addColorStop(0.75, 'rgba(120,160,155,0.14)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBillboardTexture(variant: number): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const palettes = [
    { bg: '#090616', accent: '#22d3ee', sub: '#ff2e93', title: 'KINETIX', code: 'SEC-04 // LABS' },
    { bg: '#130414', accent: '#ff2e93', sub: '#fbbf24', title: 'NOVA-IX', code: 'SYNTH TRANSIT' },
    { bg: '#06111c', accent: '#38bdf8', sub: '#34d399', title: 'ORBITAL', code: 'CARGO HUB 09' },
    { bg: '#160b05', accent: '#f59e0b', sub: '#ff3b5c', title: 'HELIX CO', code: 'NEURO-LINK V8' },
  ];
  const p = palettes[variant % palettes.length];

  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = p.accent;
  ctx.globalAlpha = 0.08;
  for (let x = -h; x < w + h; x += 22) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 10, 0);
    ctx.lineTo(x + 10 - h * 0.45, h);
    ctx.lineTo(x - h * 0.45, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.strokeStyle = p.accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, w - 12, h - 12);

  ctx.strokeStyle = p.sub;
  ctx.lineWidth = 4;
  ctx.beginPath();
  if (variant % 2 === 0) {
    ctx.moveTo(32, 84);
    ctx.lineTo(54, 42);
    ctx.lineTo(76, 84);
    ctx.closePath();
  } else {
    ctx.arc(54, 64, 22, 0, Math.PI * 2);
  }
  ctx.stroke();

  ctx.fillStyle = p.sub;
  ctx.fillRect(92, 34, 134, 5);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px monospace';
  ctx.fillText(p.title, 92, 74);

  ctx.fillStyle = p.accent;
  ctx.font = 'bold 14px monospace';
  ctx.fillText(p.code, 92, 98);

  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Instanced living environment details for all 15 arenas.
 * Background clutter is strictly High-only so Low and Medium shed both draw calls
 * and visual noise while keeping enemies crisp and readable.
 */
export class LivingEnvironmentSet {
  public readonly group = new THREE.Group();
  private scene: THREE.Scene;
  private quality: ResolvedGraphicsQuality = 'medium';
  private elapsed = 0;

  private arenaGroups: Partial<Record<ArenaThemeId, THREE.Group>> = {};
  private arenaAlphas: Partial<Record<ArenaThemeId, number>> = {};

  private textures: THREE.Texture[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  // 1. Emerald Trench (merged+instanced drones, steam wisps, beacons)
  private emeraldDroneStates: CargoDroneState[] = [];
  private emeraldDroneHullIM!: THREE.InstancedMesh;
  private emeraldDronePodIM!: THREE.InstancedMesh;
  private emeraldDroneTrimIM!: THREE.InstancedMesh;
  private emeraldDroneThrustIM!: THREE.InstancedMesh;
  private emeraldDroneNavIM!: THREE.InstancedMesh;
  private emeraldSteam: SteamWisp[] = [];
  private emeraldSteamMesh!: THREE.InstancedMesh;
  private emeraldSteamMat!: THREE.MeshBasicMaterial;
  private emeraldBeaconStates: BeaconState[] = [];
  private emeraldBeaconIM!: THREE.InstancedMesh;
  private emeraldBeaconMat!: THREE.MeshBasicMaterial;

  // 2. Neon Megacity (instanced far towers, billboards, traffic streaks, light rain)
  private cityFarTowerStates: FarTowerState[] = [];
  private cityFarTowerIM!: THREE.InstancedMesh;
  private cityFarBeaconIM!: THREE.InstancedMesh;
  private cityBillboardStates: BillboardState[] = [];
  private cityBillboardFrameIM!: THREE.InstancedMesh;
  private cityBillboardScreenIMs: THREE.InstancedMesh[] = [];
  private cityTrafficStates: TrafficRunnerState[] = [];
  private cityTrafficIM!: THREE.InstancedMesh;
  private cityTrafficMat!: THREE.MeshBasicMaterial;
  private rainLines!: THREE.LineSegments;
  private rainPositions!: Float32Array;
  private rainMat!: THREE.LineBasicMaterial;
  private readonly maxRain = 240;

  // 3. Cobalt Tunnel (merged+instanced wall turbines, reactor rings, sparks, mist, beacons)
  private cobaltTurbineStates: WallTurbineState[] = [];
  private cobaltTurbineSteelIM!: THREE.InstancedMesh;
  private cobaltTurbineDarkIM!: THREE.InstancedMesh;
  private cobaltTurbineGlowIM!: THREE.InstancedMesh;
  private cobaltReactorGroups: THREE.Group[] = [];
  private cobaltReactorSpeeds: number[] = [];
  private cobaltSparks: ElectricSpark[] = [];
  private cobaltSparkMesh!: THREE.InstancedMesh;
  private cobaltSparkMat!: THREE.MeshBasicMaterial;
  private cobaltSparkTimer = 0;
  private cobaltSparkFlash!: THREE.PointLight;
  private cobaltSparkFlashVal = 0;
  private cobaltBeaconStates: BeaconState[] = [];
  private cobaltBeaconIM!: THREE.InstancedMesh;
  private cobaltBeaconMat!: THREE.MeshBasicMaterial;
  private cobaltMist: SteamWisp[] = [];
  private cobaltMistMesh!: THREE.InstancedMesh;
  private cobaltMistMat!: THREE.MeshBasicMaterial;

  private extendedArenas: ExtendedLivingArena[] = [];

  constructor(scene: THREE.Scene, initialQuality: ResolvedGraphicsQuality = 'medium') {
    this.scene = scene;
    this.quality = initialQuality;
    this.buildEmeraldTrench();
    this.buildNeonMegacity();
    this.buildCobaltTunnel();

    this.extendedArenas = createExtendedLivingArenas();
    for (const arena of this.extendedArenas) {
      this.arenaGroups[arena.id] = arena.group;
    }

    (Object.keys(this.arenaGroups) as ArenaThemeId[]).forEach((id) => {
      const g = this.arenaGroups[id]!;
      const isInit = id === 'emerald_trench';
      this.arenaAlphas[id] = isInit ? 1 : 0;
      g.visible = isInit;
      this.group.add(g);
    });
    scene.add(this.group);
    this.setQuality(initialQuality);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    const isHigh = q === 'high';
    const isLow = q === 'low';

    // Emerald Trench: cargo drones High-only; steam & beacons Med+High
    if (this.emeraldDroneHullIM) {
      for (const im of [
        this.emeraldDroneHullIM,
        this.emeraldDronePodIM,
        this.emeraldDroneTrimIM,
        this.emeraldDroneThrustIM,
        this.emeraldDroneNavIM,
      ]) {
        im.visible = isHigh;
      }
      this.emeraldSteamMesh.visible = !isLow;
      this.emeraldBeaconIM.visible = !isLow;
    }

    // Neon Megacity: far towers, billboards & flying traffic High-only; rain Med+High
    if (this.cityFarTowerIM) {
      this.cityFarTowerIM.visible = isHigh;
      this.cityFarBeaconIM.visible = isHigh;
      this.cityBillboardFrameIM.visible = isHigh;
      for (const im of this.cityBillboardScreenIMs) im.visible = isHigh;
      this.cityTrafficIM.visible = isHigh;
      this.rainLines.visible = !isLow;
    }

    // Cobalt Tunnel: wall turbines High-only; reactor rings, sparks, mist & beacons Med+High
    if (this.cobaltTurbineSteelIM) {
      this.cobaltTurbineSteelIM.visible = isHigh;
      this.cobaltTurbineDarkIM.visible = isHigh;
      this.cobaltTurbineGlowIM.visible = isHigh;
      for (const rg of this.cobaltReactorGroups) rg.visible = !isLow;
      this.cobaltSparkMesh.visible = !isLow;
      this.cobaltMistMesh.visible = !isLow;
      this.cobaltBeaconIM.visible = !isLow;
    }

    for (const arena of this.extendedArenas) {
      arena.setQuality(q);
    }

    // Fixed active light count: cobaltSparkFlash attached ONLY on High
    if (!this.cobaltSparkFlash) return;
    if (isHigh) {
      if (!this.cobaltSparkFlash.parent) this.scene.add(this.cobaltSparkFlash);
    } else {
      this.cobaltSparkFlashVal = 0;
      this.cobaltSparkFlash.intensity = 0;
      if (this.cobaltSparkFlash.parent) this.scene.remove(this.cobaltSparkFlash);
    }
  }

  // ─── 1. EMERALD TRENCH: 5 Drone IMs + 1 Steam IM + 1 Beacon IM = 7 draw calls ─
  private buildEmeraldTrench(): void {
    const g = new THREE.Group();
    this.arenaGroups.emerald_trench = g;

    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x3b4856,
      metalness: 0.78,
      roughness: 0.48,
      envMapIntensity: 1.25,
    });
    const podMat = new THREE.MeshStandardMaterial({
      color: 0x9a6b2b,
      metalness: 0.55,
      roughness: 0.62,
      envMapIntensity: 1.0,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x1d252e,
      metalness: 0.82,
      roughness: 0.4,
    });
    const thrustMat = new THREE.MeshBasicMaterial({
      color: 0xff9238,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const navMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
    });
    this.materials.push(hullMat, podMat, trimMat, thrustMat, navMat);

    // Merged drone parts by material -> 5 InstancedMeshes for all 6 drones (down from 42 draw calls!)
    const hullGeo = mergeNormalizedGeometries([{ geometry: new THREE.BoxGeometry(1.3, 0.72, 2.8) }]);
    const podGeo = mergeNormalizedGeometries([
      { geometry: new THREE.BoxGeometry(0.85, 0.58, 1.3), matrix: new THREE.Matrix4().makeTranslation(0, -0.58, 0.6) },
    ]);
    const trimGeo = mergeNormalizedGeometries([
      { geometry: new THREE.BoxGeometry(0.85, 0.58, 1.3), matrix: new THREE.Matrix4().makeTranslation(0, -0.58, -0.8) },
      { geometry: new THREE.BoxGeometry(0.9, 0.14, 1.4), matrix: new THREE.Matrix4().makeTranslation(-0.95, 0.12, -0.2) },
      { geometry: new THREE.BoxGeometry(0.9, 0.14, 1.4), matrix: new THREE.Matrix4().makeTranslation(0.95, 0.12, -0.2) },
    ]);
    const thrustGeo = mergeNormalizedGeometries([
      { geometry: new THREE.SphereGeometry(0.24, 8, 8), matrix: new THREE.Matrix4().makeTranslation(0, 0, -1.55) },
    ]);
    const navGeo = mergeNormalizedGeometries([
      { geometry: new THREE.SphereGeometry(0.14, 6, 6), matrix: new THREE.Matrix4().makeTranslation(0, 0.56, 0.5) },
    ]);
    this.geometries.push(hullGeo, podGeo, trimGeo, thrustGeo, navGeo);

    const droneCount = 6;
    this.emeraldDroneHullIM = new THREE.InstancedMesh(hullGeo, hullMat, droneCount);
    this.emeraldDronePodIM = new THREE.InstancedMesh(podGeo, podMat, droneCount);
    this.emeraldDroneTrimIM = new THREE.InstancedMesh(trimGeo, trimMat, droneCount);
    this.emeraldDroneThrustIM = new THREE.InstancedMesh(thrustGeo, thrustMat, droneCount);
    this.emeraldDroneNavIM = new THREE.InstancedMesh(navGeo, navMat, droneCount);
    for (const im of [
      this.emeraldDroneHullIM,
      this.emeraldDronePodIM,
      this.emeraldDroneTrimIM,
      this.emeraldDroneThrustIM,
      this.emeraldDroneNavIM,
    ]) {
      im.frustumCulled = false;
      g.add(im);
    }

    for (let i = 0; i < droneCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const movingToward = i % 3 !== 0;
      const navHex = side > 0 ? 0x34d399 : 0xfbbf24;
      _col.setHex(navHex);
      this.emeraldDroneNavIM.setColorAt(i, _col);
      this.emeraldDroneStates.push({
        x: side * (14.6 + (i % 3) * 3.1),
        y: 1.6 + (i % 3) * 3.2,
        z: -15 - i * 24,
        speed: movingToward ? 18 + (i % 3) * 6 : -(14 + (i % 2) * 5),
        bobPhase: i * 1.37,
        scale: 0.85 + (i % 3) * 0.22,
        movingToward,
        navHex,
      });
    }
    if (this.emeraldDroneNavIM.instanceColor) this.emeraldDroneNavIM.instanceColor.needsUpdate = true;

    // Billowing steam wisps (1 InstancedMesh)
    const steamTex = createSoftVaporTexture('rgba(205,232,226,0.72)');
    const steamGeo = new THREE.PlaneGeometry(1, 1);
    this.emeraldSteamMat = new THREE.MeshBasicMaterial({
      map: steamTex,
      color: 0xbde0d8,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.textures.push(steamTex);
    this.geometries.push(steamGeo);
    this.materials.push(this.emeraldSteamMat);

    const steamCount = 44;
    this.emeraldSteamMesh = new THREE.InstancedMesh(steamGeo, this.emeraldSteamMat, steamCount);
    this.emeraldSteamMesh.frustumCulled = false;
    this.emeraldSteamMesh.renderOrder = 6;
    g.add(this.emeraldSteamMesh);

    const ventAnchors = [-10, -34, -58, -82, -106, -130];
    for (let i = 0; i < steamCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const vz = ventAnchors[i % ventAnchors.length] + (Math.random() - 0.5) * 4;
      const vx = side * (15.4 + Math.random() * 0.8);
      const vy = -5.6 + Math.random() * 1.8;
      const maxLife = 1.6 + Math.random() * 1.4;
      this.emeraldSteam.push({
        x: vx,
        y: vy + Math.random() * 4,
        z: vz,
        vx: -side * (1.2 + Math.random() * 1.4),
        vy: 3.2 + Math.random() * 2.4,
        vz: 0,
        life: Math.random() * maxLife,
        maxLife,
        baseSize: 1.8 + Math.random() * 1.8,
        ventX: vx,
        ventY: vy,
        ventZ: vz,
        side,
      });
    }

    // 12 blinking trench safety beacons in 1 InstancedMesh (down from 12 draw calls!)
    const strobeGeo = new THREE.SphereGeometry(0.26, 8, 8);
    this.emeraldBeaconMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.geometries.push(strobeGeo);
    this.materials.push(this.emeraldBeaconMat);
    this.emeraldBeaconIM = new THREE.InstancedMesh(strobeGeo, this.emeraldBeaconMat, 12);
    this.emeraldBeaconIM.frustumCulled = false;
    for (let i = 0; i < 12; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const hex = i % 3 === 0 ? 0xfbbf24 : 0x34d399;
      this.emeraldBeaconStates.push({
        x: side * 16.05,
        y: 0.25 + (i % 2) * 3.2,
        z: 20 - Math.floor(i / 2) * 26,
        phase: i * 0.85,
        freq: 2.2 + (i % 3) * 0.7,
        hex,
      });
      _col.setHex(hex);
      this.emeraldBeaconIM.setColorAt(i, _col);
    }
    if (this.emeraldBeaconIM.instanceColor) this.emeraldBeaconIM.instanceColor.needsUpdate = true;
    g.add(this.emeraldBeaconIM);
  }

  // ─── 2. NEON MEGACITY: 2 Tower IMs + 5 Billboard IMs + 1 Traffic IM + 1 Rain = 9 ─
  private buildNeonMegacity(): void {
    const g = new THREE.Group();
    this.arenaGroups.neon_megacity = g;

    const farTowerMat = new THREE.MeshStandardMaterial({
      color: 0x110a24,
      emissive: 0x1e0b3a,
      emissiveIntensity: 0.35,
      metalness: 0.7,
      roughness: 0.55,
      transparent: false,
      depthWrite: true,
    });
    const avMat = new THREE.MeshBasicMaterial({
      color: 0xff2e54,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const farTowerGeo = new THREE.BoxGeometry(1, 1, 1);
    const avBeaconGeo = new THREE.SphereGeometry(0.32, 6, 6);
    this.geometries.push(farTowerGeo, avBeaconGeo);
    this.materials.push(farTowerMat, avMat);

    const towerCount = 16;
    this.cityFarTowerIM = new THREE.InstancedMesh(farTowerGeo, farTowerMat, towerCount);
    this.cityFarBeaconIM = new THREE.InstancedMesh(avBeaconGeo, avMat, towerCount);
    this.cityFarTowerIM.frustumCulled = false;
    this.cityFarBeaconIM.frustumCulled = false;
    g.add(this.cityFarTowerIM, this.cityFarBeaconIM);

    const span = 240;
    const wrapLimit = 72;
    for (let i = 0; i < towerCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const w = 7 + (i % 3) * 2.8;
      const d = 8 + (i % 4) * 2.2;
      const h = 24 + ((i * 11) % 28);
      const z = wrapLimit - (i / towerCount) * span;
      this.cityFarTowerStates.push({
        x: side * (29 + (i % 3) * 7.5),
        h,
        w,
        d,
        z,
        span,
        wrapLimit,
        phase: i * 1.1,
        freq: 1.8 + (i % 2) * 0.6,
      });
    }

    // Billboards: 1 frame IM + 4 texture-variant double-sided screen IMs (5 draw calls instead of 24!)
    const screenGeo = mergeNormalizedGeometries([
      { geometry: new THREE.PlaneGeometry(7.6, 3.8), matrix: new THREE.Matrix4().makeTranslation(0, 0, 0.22) },
      {
        geometry: new THREE.PlaneGeometry(7.6, 3.8),
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(0, 0, -0.22),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0)),
          new THREE.Vector3(1, 1, 1)
        ),
      },
    ]);
    const frameGeo = new THREE.BoxGeometry(7.9, 4.1, 0.35);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x161b26,
      metalness: 0.85,
      roughness: 0.38,
    });
    this.geometries.push(screenGeo, frameGeo);
    this.materials.push(frameMat);

    const bbCount = 8;
    this.cityBillboardFrameIM = new THREE.InstancedMesh(frameGeo, frameMat, bbCount);
    this.cityBillboardFrameIM.frustumCulled = false;
    g.add(this.cityBillboardFrameIM);

    for (let v = 0; v < 4; v++) {
      const tex = createBillboardTexture(v);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.9,
        side: THREE.FrontSide,
      });
      this.textures.push(tex);
      this.materials.push(mat);
      const im = new THREE.InstancedMesh(screenGeo, mat, 2);
      im.frustumCulled = false;
      g.add(im);
      this.cityBillboardScreenIMs.push(im);
    }

    for (let i = 0; i < bbCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const texIdx = i % 4;
      const instIdx = Math.floor(i / 4);
      this.cityBillboardStates.push({
        texIdx,
        instIdx,
        x: side * (18.8 + (i % 2) * 2.2),
        y: 6.2 + (i % 3) * 3.4,
        z: wrapLimit - (i / bbCount) * span,
        rotY: -side * 0.52,
        span,
        wrapLimit,
      });
    }

    // 34 flying speeder traffic streaks in 1 InstancedMesh (down from 34 draw calls!)
    const streakGeo = new THREE.BoxGeometry(0.24, 0.16, 4.2);
    this.cityTrafficMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.geometries.push(streakGeo);
    this.materials.push(this.cityTrafficMat);

    const trafficCount = 34;
    this.cityTrafficIM = new THREE.InstancedMesh(streakGeo, this.cityTrafficMat, trafficCount);
    this.cityTrafficIM.frustumCulled = false;
    g.add(this.cityTrafficIM);

    for (let i = 0; i < trafficCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const dir = i % 3 === 0 ? -1 : 1;
      const hex = dir > 0 ? (i % 4 === 0 ? 0x22d3ee : 0xe0f2fe) : i % 4 === 1 ? 0xff2e93 : 0xff3b54;
      _col.setHex(hex);
      this.cityTrafficIM.setColorAt(i, _col);
      this.cityTrafficStates.push({
        x: side * (14.5 + ((i * 3.7) % 13.5)),
        y: -4.2 + ((i * 2.9) % 16.5),
        z: -150 + ((i * 19.3) % 210),
        speed: 34 + (i % 5) * 9,
        dir,
        scaleZ: 0.8 + (i % 3) * 0.55,
        hex,
      });
    }
    if (this.cityTrafficIM.instanceColor) this.cityTrafficIM.instanceColor.needsUpdate = true;

    // Light rain streaks (1 draw call)
    this.rainPositions = new Float32Array(this.maxRain * 6);
    for (let i = 0; i < this.maxRain; i++) {
      const rx = (Math.random() - 0.5) * 56;
      const ry = -6 + Math.random() * 28;
      const rz = -95 + Math.random() * 115;
      const len = 1.6 + Math.random() * 1.4;
      this.rainPositions[i * 6] = rx;
      this.rainPositions[i * 6 + 1] = ry;
      this.rainPositions[i * 6 + 2] = rz;
      this.rainPositions[i * 6 + 3] = rx - 0.28;
      this.rainPositions[i * 6 + 4] = ry - len;
      this.rainPositions[i * 6 + 5] = rz + 0.55;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xa5d8ff,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.geometries.push(rainGeo);
    this.materials.push(this.rainMat);
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    g.add(this.rainLines);
  }

  // ─── 3. COBALT TUNNEL: 3 Turbine IMs + 6 Reactor Meshes + 1 Spark + 1 Mist + 1 Beacon = 12 ─
  private buildCobaltTunnel(): void {
    const g = new THREE.Group();
    this.arenaGroups.cobalt_tunnel = g;

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x3b4e66,
      metalness: 0.88,
      roughness: 0.34,
      envMapIntensity: 1.45,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1b2636,
      metalness: 0.84,
      roughness: 0.44,
    });
    const glowRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.materials.push(steelMat, darkMat, glowRingMat);

    // Build ONE merged turbine template split into 3 materials -> 3 InstancedMeshes for all 8 turbines!
    const radius = 3.4;
    const bladeCount = 7;
    const steelParts: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [
      { geometry: new THREE.TorusGeometry(radius, radius * 0.08, 8, 28), matrix: new THREE.Matrix4() },
    ];
    for (let b = 0; b < bladeCount; b++) {
      const ang = (b / bladeCount) * Math.PI * 2;
      steelParts.push({
        geometry: new THREE.BoxGeometry(radius * 0.72, radius * 0.16, radius * 0.08),
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(Math.cos(ang) * radius * 0.52, Math.sin(ang) * radius * 0.52, 0),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.35, ang)),
          new THREE.Vector3(1, 1, 1)
        ),
      });
    }
    const darkGeo = mergeNormalizedGeometries([
      {
        geometry: new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, radius * 0.28, 12),
        matrix: new THREE.Matrix4().makeRotationX(Math.PI / 2),
      },
    ]);
    const steelGeo = mergeNormalizedGeometries(steelParts);
    const glowGeo = mergeNormalizedGeometries([
      { geometry: new THREE.TorusGeometry(radius * 0.86, radius * 0.02, 6, 28), matrix: new THREE.Matrix4() },
    ]);
    this.geometries.push(steelGeo, darkGeo, glowGeo);

    const turbineCount = 8;
    this.cobaltTurbineSteelIM = new THREE.InstancedMesh(steelGeo, steelMat, turbineCount);
    this.cobaltTurbineDarkIM = new THREE.InstancedMesh(darkGeo, darkMat, turbineCount);
    this.cobaltTurbineGlowIM = new THREE.InstancedMesh(glowGeo, glowRingMat, turbineCount);
    for (const im of [this.cobaltTurbineSteelIM, this.cobaltTurbineDarkIM, this.cobaltTurbineGlowIM]) {
      im.frustumCulled = false;
      g.add(im);
    }

    for (let i = 0; i < turbineCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.cobaltTurbineStates.push({
        side,
        y: -0.4 + (i % 2) * 1.4,
        z: 48 - Math.floor(i / 2) * 52,
        angle: i * 0.5,
        speed: (side > 0 ? 1 : -1) * (1.1 + (i % 3) * 0.45),
      });
    }

    // 2 distant counter-rotating reactor rings merged by material (6 draw calls instead of 28!)
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Group();
      const rr = 20.5 + i * 2.5;
      const outerMesh = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.85, 8, 48), steelMat);
      const lightMesh = new THREE.Mesh(new THREE.TorusGeometry(rr - 0.9, 0.14, 6, 48), glowRingMat);
      const lugParts: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        lugParts.push({
          geometry: new THREE.BoxGeometry(1.4, 2.2, 1.8),
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr, 0),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, a)),
            new THREE.Vector3(1, 1, 1)
          ),
        });
      }
      const lugMesh = new THREE.Mesh(mergeNormalizedGeometries(lugParts), darkMat);
      this.geometries.push(outerMesh.geometry, lightMesh.geometry, lugMesh.geometry);
      ring.add(outerMesh, lightMesh, lugMesh);
      ring.position.set(0, 1.2, -92 - i * 32);
      g.add(ring);
      this.cobaltReactorGroups.push(ring);
      this.cobaltReactorSpeeds.push(i === 0 ? 0.42 : -0.32);
    }

    // Electric arc spark bursts (1 InstancedMesh)
    const sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 1.15);
    this.cobaltSparkMat = new THREE.MeshBasicMaterial({
      color: 0xe0f7ff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.geometries.push(sparkGeo);
    this.materials.push(this.cobaltSparkMat);

    const sparkCount = 60;
    this.cobaltSparkMesh = new THREE.InstancedMesh(sparkGeo, this.cobaltSparkMat, sparkCount);
    this.cobaltSparkMesh.frustumCulled = false;
    this.cobaltSparkMesh.renderOrder = 10;
    _m4.makeScale(0, 0, 0);
    for (let i = 0; i < sparkCount; i++) {
      this.cobaltSparkMesh.setMatrixAt(i, _m4);
      this.cobaltSparks.push({ active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.3 });
    }
    this.cobaltSparkMesh.instanceMatrix.needsUpdate = true;
    g.add(this.cobaltSparkMesh);

    this.cobaltSparkFlash = new THREE.PointLight(0x7dd3fc, 0, 32, 1.9);
    this.cobaltSparkFlash.castShadow = false;
    this.cobaltSparkFlash.visible = true;

    // Coolant mist (1 InstancedMesh)
    const mistTex = createSoftVaporTexture('rgba(110,195,255,0.62)');
    const mistGeo = new THREE.PlaneGeometry(1, 1);
    this.cobaltMistMat = new THREE.MeshBasicMaterial({
      map: mistTex,
      color: 0x67b8f0,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.textures.push(mistTex);
    this.geometries.push(mistGeo);
    this.materials.push(this.cobaltMistMat);

    const mistCount = 28;
    this.cobaltMistMesh = new THREE.InstancedMesh(mistGeo, this.cobaltMistMat, mistCount);
    this.cobaltMistMesh.frustumCulled = false;
    this.cobaltMistMesh.renderOrder = 5;
    g.add(this.cobaltMistMesh);
    for (let i = 0; i < mistCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const vx = side * (13.8 + Math.random() * 2.2);
      const vy = -6.5 + Math.random() * 1.4;
      const vz = -12 - Math.random() * 120;
      const maxLife = 2.4 + Math.random() * 1.6;
      this.cobaltMist.push({
        x: vx,
        y: vy,
        z: vz,
        vx: -side * (0.5 + Math.random() * 0.6),
        vy: 0.6 + Math.random() * 0.8,
        vz: 0,
        life: Math.random() * maxLife,
        maxLife,
        baseSize: 2.4 + Math.random() * 2.0,
        ventX: vx,
        ventY: vy,
        ventZ: vz,
        side,
      });
    }

    // 12 staggered blue/amber service strobes in 1 InstancedMesh (down from 12 draw calls!)
    const strobeGeo = new THREE.SphereGeometry(0.24, 8, 8);
    this.cobaltBeaconMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.geometries.push(strobeGeo);
    this.materials.push(this.cobaltBeaconMat);
    this.cobaltBeaconIM = new THREE.InstancedMesh(strobeGeo, this.cobaltBeaconMat, 12);
    this.cobaltBeaconIM.frustumCulled = false;
    for (let i = 0; i < 12; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const hex = i % 4 === 0 ? 0xfbbf24 : 0x38bdf8;
      this.cobaltBeaconStates.push({
        x: side * 15.8,
        y: 3.8 + (i % 2) * 2.4,
        z: 24 - Math.floor(i / 2) * 28,
        phase: i * 0.65,
        freq: 3.1,
        hex,
      });
      _col.setHex(hex);
      this.cobaltBeaconIM.setColorAt(i, _col);
    }
    if (this.cobaltBeaconIM.instanceColor) this.cobaltBeaconIM.instanceColor.needsUpdate = true;
    g.add(this.cobaltBeaconIM);
  }

  private spawnCobaltArc(): void {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = side * (15.4 + Math.random() * 0.6);
    const y = -2.8 + Math.random() * 6.5;
    const z = -14 - Math.random() * 72;
    let spawned = 0;
    const want = this.quality === 'high' ? 9 : 4;
    for (const s of this.cobaltSparks) {
      if (s.active) continue;
      s.active = true;
      s.x = x;
      s.y = y;
      s.z = z;
      s.vx = -side * (4 + Math.random() * 9);
      s.vy = (Math.random() - 0.5) * 11;
      s.vz = (Math.random() - 0.5) * 9;
      s.maxLife = 0.22 + Math.random() * 0.26;
      s.life = s.maxLife;
      spawned++;
      if (spawned >= want) break;
    }
    if (this.quality === 'high') {
      this.cobaltSparkFlash.position.set(x - side * 0.8, y, z);
      this.cobaltSparkFlashVal = 8.5;
    }
  }

  public update(dt: number, scrollSpeed: number, activeTheme: ArenaThemeId, camera: THREE.Camera): void {
    this.elapsed += dt;
    const camQ = camera.quaternion;
    const isHigh = this.quality === 'high';
    const isLow = this.quality === 'low';

    (Object.keys(this.arenaGroups) as ArenaThemeId[]).forEach((id) => {
      const target = id === activeTheme ? 1 : 0;
      const prev = this.arenaAlphas[id] ?? 0;
      const next = THREE.MathUtils.damp(prev, target, 2.2, dt);
      const a = next < 0.01 ? 0 : next > 0.99 ? 1 : next;
      this.arenaAlphas[id] = a;
      this.arenaGroups[id]!.visible = a > 0.01;
    });

    // ─── Update Emerald Trench ───────────────────────────────────────────────
    const emAlpha = this.arenaAlphas.emerald_trench ?? 0;
    if (emAlpha > 0.01 && !isLow) {
      if (isHigh) {
        for (let i = 0; i < this.emeraldDroneStates.length; i++) {
          const d = this.emeraldDroneStates[i];
          d.z += (scrollSpeed * 0.45 + d.speed) * dt;
          if (d.z > 55) d.z = -155;
          else if (d.z < -165) d.z = 52;
          _v.set(d.x, d.y + Math.sin(this.elapsed * 1.4 + d.bobPhase) * 0.45, d.z);
          _q.identity();
          _s.setScalar(d.scale);
          _m4.compose(_v, _q, _s);
          this.emeraldDroneHullIM.setMatrixAt(i, _m4);
          this.emeraldDronePodIM.setMatrixAt(i, _m4);
          this.emeraldDroneTrimIM.setMatrixAt(i, _m4);
          this.emeraldDroneThrustIM.setMatrixAt(i, _m4);
          this.emeraldDroneNavIM.setMatrixAt(i, _m4);
          const pulse = emAlpha * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.elapsed * 5.2 + d.bobPhase)));
          _col.setHex(d.navHex).multiplyScalar(pulse);
          this.emeraldDroneNavIM.setColorAt(i, _col);
        }
        this.emeraldDroneHullIM.instanceMatrix.needsUpdate = true;
        this.emeraldDronePodIM.instanceMatrix.needsUpdate = true;
        this.emeraldDroneTrimIM.instanceMatrix.needsUpdate = true;
        this.emeraldDroneThrustIM.instanceMatrix.needsUpdate = true;
        this.emeraldDroneNavIM.instanceMatrix.needsUpdate = true;
        if (this.emeraldDroneNavIM.instanceColor) this.emeraldDroneNavIM.instanceColor.needsUpdate = true;
      }

      this.emeraldSteamMat.opacity = 0.2 * emAlpha;
      const maxS = isHigh ? this.emeraldSteam.length : 16;
      for (let i = 0; i < this.emeraldSteam.length; i++) {
        if (i >= maxS) {
          _m4.makeScale(0, 0, 0);
          this.emeraldSteamMesh.setMatrixAt(i, _m4);
          continue;
        }
        const p = this.emeraldSteam[i];
        p.life -= dt;
        p.ventZ += scrollSpeed * dt;
        p.z += scrollSpeed * dt;
        if (p.ventZ > 64) {
          p.ventZ -= 156;
          p.z -= 156;
        }
        if (p.life <= 0) {
          p.life = p.maxLife;
          p.x = p.ventX;
          p.y = p.ventY;
          p.z = p.ventZ;
        } else {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
        }
        const t = 1 - p.life / p.maxLife;
        const size = p.baseSize * (0.55 + t * 1.65) * Math.sin(Math.min(1, t) * Math.PI);
        _v.set(p.x, p.y, p.z);
        _s.set(size, size, 1);
        _m4.compose(_v, camQ, _s);
        this.emeraldSteamMesh.setMatrixAt(i, _m4);
      }
      this.emeraldSteamMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < this.emeraldBeaconStates.length; i++) {
        const b = this.emeraldBeaconStates[i];
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(this.elapsed * b.freq + b.phase), 3);
        const s = 0.65 + 0.55 * pulse;
        _m4.compose(_v.set(b.x, b.y, b.z), _q.identity(), _s.setScalar(s));
        this.emeraldBeaconIM.setMatrixAt(i, _m4);
        _col.setHex(b.hex).multiplyScalar(emAlpha * (0.2 + 0.9 * pulse));
        this.emeraldBeaconIM.setColorAt(i, _col);
      }
      this.emeraldBeaconIM.instanceMatrix.needsUpdate = true;
      if (this.emeraldBeaconIM.instanceColor) this.emeraldBeaconIM.instanceColor.needsUpdate = true;
    }

    // ─── Update Neon Megacity ────────────────────────────────────────────────
    const cityAlpha = this.arenaAlphas.neon_megacity ?? 0;
    if (cityAlpha > 0.01 && !isLow) {
      if (isHigh) {
        for (let i = 0; i < this.cityFarTowerStates.length; i++) {
          const t = this.cityFarTowerStates[i];
          t.z += scrollSpeed * 0.62 * dt;
          if (t.z > t.wrapLimit) t.z -= t.span;
          _m4.compose(_v.set(t.x, -8 + t.h * 0.5, t.z), _q.identity(), _s.set(t.w, t.h, t.d));
          this.cityFarTowerIM.setMatrixAt(i, _m4);
          const blink = Math.sin(this.elapsed * t.freq + t.phase) > 0.4 ? 1 : 0.08;
          _m4.compose(_v.set(t.x, -8 + t.h + 0.9, t.z), _q.identity(), _s.setScalar(blink));
          this.cityFarBeaconIM.setMatrixAt(i, _m4);
        }
        this.cityFarTowerIM.instanceMatrix.needsUpdate = true;
        this.cityFarBeaconIM.instanceMatrix.needsUpdate = true;

        for (let i = 0; i < this.cityBillboardStates.length; i++) {
          const bb = this.cityBillboardStates[i];
          bb.z += scrollSpeed * dt;
          if (bb.z > bb.wrapLimit) bb.z -= bb.span;
          _e.set(0, bb.rotY, 0);
          _q.setFromEuler(_e);
          _m4.compose(_v.set(bb.x, bb.y, bb.z), _q, _s.set(1, 1, 1));
          this.cityBillboardFrameIM.setMatrixAt(i, _m4);
          this.cityBillboardScreenIMs[bb.texIdx].setMatrixAt(bb.instIdx, _m4);
        }
        this.cityBillboardFrameIM.instanceMatrix.needsUpdate = true;
        for (const im of this.cityBillboardScreenIMs) im.instanceMatrix.needsUpdate = true;

        this.cityTrafficMat.opacity = 0.85 * cityAlpha;
        for (let i = 0; i < this.cityTrafficStates.length; i++) {
          const tr = this.cityTrafficStates[i];
          tr.z += (scrollSpeed * 0.25 + tr.speed * tr.dir) * dt;
          if (tr.z > 68) tr.z -= 220;
          else if (tr.z < -158) tr.z += 220;
          _m4.compose(_v.set(tr.x, tr.y, tr.z), _q.identity(), _s.set(1, 1, tr.scaleZ));
          this.cityTrafficIM.setMatrixAt(i, _m4);
        }
        this.cityTrafficIM.instanceMatrix.needsUpdate = true;
      }

      // Rain streaks (140 High, 70 Medium, hidden Low)
      this.rainMat.opacity = 0.24 * cityAlpha;
      const rainCount = isHigh ? Math.min(this.maxRain, 140) : 70;
      this.rainLines.geometry.setDrawRange(0, rainCount * 2);
      const rPos = this.rainPositions;
      for (let i = 0; i < rainCount; i++) {
        const base = i * 6;
        let rx = rPos[base] - 4.2 * dt;
        let ry = rPos[base + 1] - 34.0 * dt;
        let rz = rPos[base + 2] + scrollSpeed * 0.7 * dt;
        const len = 1.65 + (i % 4) * 0.35;
        if (ry < -8 || rz > 20) {
          rx = (Math.random() - 0.5) * 56;
          ry = 18 + Math.random() * 10;
          rz = -95 + Math.random() * 100;
        }
        rPos[base] = rx;
        rPos[base + 1] = ry;
        rPos[base + 2] = rz;
        rPos[base + 3] = rx - 0.28;
        rPos[base + 4] = ry - len;
        rPos[base + 5] = rz + 0.55;
      }
      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // ─── Update Cobalt Tunnel ────────────────────────────────────────────────
    const cobAlpha = this.arenaAlphas.cobalt_tunnel ?? 0;
    if (cobAlpha > 0.01 && !isLow) {
      if (isHigh) {
        for (let i = 0; i < this.cobaltTurbineStates.length; i++) {
          const t = this.cobaltTurbineStates[i];
          t.angle += t.speed * dt;
          t.z += scrollSpeed * dt;
          if (t.z > 68) t.z -= 208;
          _e.set(0, t.side * Math.PI * 0.5, t.angle, 'YXZ');
          _q.setFromEuler(_e);
          _m4.compose(_v.set(t.side * 15.9, t.y, t.z), _q, _s.set(1, 1, 1));
          this.cobaltTurbineSteelIM.setMatrixAt(i, _m4);
          this.cobaltTurbineDarkIM.setMatrixAt(i, _m4);
          this.cobaltTurbineGlowIM.setMatrixAt(i, _m4);
        }
        this.cobaltTurbineSteelIM.instanceMatrix.needsUpdate = true;
        this.cobaltTurbineDarkIM.instanceMatrix.needsUpdate = true;
        this.cobaltTurbineGlowIM.instanceMatrix.needsUpdate = true;
      }

      for (let i = 0; i < this.cobaltReactorGroups.length; i++) {
        this.cobaltReactorGroups[i].rotation.z += this.cobaltReactorSpeeds[i] * dt;
      }

      this.cobaltSparkTimer -= dt;
      if (this.cobaltSparkTimer <= 0) {
        this.spawnCobaltArc();
        this.cobaltSparkTimer = isHigh ? 0.24 + Math.random() * 0.34 : 0.6 + Math.random() * 0.4;
      }

      if (this.cobaltSparkFlashVal > 0.05) {
        this.cobaltSparkFlashVal *= Math.exp(-16 * dt);
        this.cobaltSparkFlash.intensity = this.cobaltSparkFlashVal * cobAlpha;
      } else {
        this.cobaltSparkFlashVal = 0;
        this.cobaltSparkFlash.intensity = 0;
      }

      let spDirty = false;
      for (let i = 0; i < this.cobaltSparks.length; i++) {
        const s = this.cobaltSparks[i];
        if (!s.active) continue;
        spDirty = true;
        s.life -= dt;
        if (s.life <= 0) {
          s.active = false;
          _m4.makeScale(0, 0, 0);
          this.cobaltSparkMesh.setMatrixAt(i, _m4);
          continue;
        }
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += (s.vz + scrollSpeed * 0.45) * dt;
        s.vy -= 14 * dt;
        const sc = s.life / s.maxLife;
        _v.set(s.x, s.y, s.z);
        _e.set(s.life * 8, s.life * 5, 0);
        _q.setFromEuler(_e);
        _s.set(0.8 * sc, 0.8 * sc, sc * 1.4);
        _m4.compose(_v, _q, _s);
        this.cobaltSparkMesh.setMatrixAt(i, _m4);
        _col.setHex(sc > 0.5 ? 0xe0f7ff : 0x38bdf8);
        this.cobaltSparkMesh.setColorAt(i, _col);
      }
      if (spDirty) {
        this.cobaltSparkMesh.instanceMatrix.needsUpdate = true;
        if (this.cobaltSparkMesh.instanceColor) this.cobaltSparkMesh.instanceColor.needsUpdate = true;
      }

      this.cobaltMistMat.opacity = 0.14 * cobAlpha;
      const maxM = isHigh ? this.cobaltMist.length : 10;
      for (let i = 0; i < this.cobaltMist.length; i++) {
        if (i >= maxM) {
          _m4.makeScale(0, 0, 0);
          this.cobaltMistMesh.setMatrixAt(i, _m4);
          continue;
        }
        const m = this.cobaltMist[i];
        m.life -= dt;
        m.z += scrollSpeed * 0.85 * dt;
        if (m.z > 55) m.z -= 160;
        if (m.life <= 0) {
          m.life = m.maxLife;
          m.x = m.ventX;
          m.y = m.ventY;
        } else {
          m.x += m.vx * dt;
          m.y += m.vy * dt;
        }
        const t = 1 - m.life / m.maxLife;
        const sz = m.baseSize * Math.sin(t * Math.PI) * 1.3;
        _v.set(m.x, m.y, m.z);
        _s.set(sz, sz, 1);
        _m4.compose(_v, camQ, _s);
        this.cobaltMistMesh.setMatrixAt(i, _m4);
      }
      this.cobaltMistMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < this.cobaltBeaconStates.length; i++) {
        const b = this.cobaltBeaconStates[i];
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(this.elapsed * b.freq + b.phase), 2.5);
        _m4.compose(_v.set(b.x, b.y, b.z), _q.identity(), _s.setScalar(0.65 + 0.55 * pulse));
        this.cobaltBeaconIM.setMatrixAt(i, _m4);
        _col.setHex(b.hex).multiplyScalar(cobAlpha * (0.2 + 0.9 * pulse));
        this.cobaltBeaconIM.setColorAt(i, _col);
      }
      this.cobaltBeaconIM.instanceMatrix.needsUpdate = true;
      if (this.cobaltBeaconIM.instanceColor) this.cobaltBeaconIM.instanceColor.needsUpdate = true;
    } else if (this.cobaltSparkFlashVal > 0 || this.cobaltSparkFlash.intensity > 0) {
      this.cobaltSparkFlashVal = 0;
      this.cobaltSparkFlash.intensity = 0;
    }

    // ─── Update Extended Living Arenas (12 remaining themes) ─────────────────
    if (!isLow) {
      for (const arena of this.extendedArenas) {
        const a = this.arenaAlphas[arena.id] ?? 0;
        if (a > 0.01) {
          arena.update(dt, scrollSpeed, a, this.elapsed, camQ);
        }
      }
    }
  }

  public dispose(): void {
    if (this.cobaltSparkFlash?.parent) {
      this.cobaltSparkFlash.parent.remove(this.cobaltSparkFlash);
    }
    for (const arena of this.extendedArenas) {
      arena.dispose();
    }
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}
