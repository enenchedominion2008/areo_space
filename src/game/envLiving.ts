import * as THREE from 'three';
import type { GraphicsQuality } from './graphics';
import type { ArenaThemeId } from './types';

interface CargoDrone {
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  speed: number;
  bobPhase: number;
  navBeacon: THREE.MeshBasicMaterial;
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

interface TrafficRunner {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  speed: number;
  dir: number;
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

interface TurbineEntry {
  mesh: THREE.Object3D;
  baseZ: number;
  speed: number;
  axis: 'x' | 'z';
}

interface ScrollingProp {
  obj: THREE.Object3D;
  z: number;
  span: number;
  wrapLimit: number;
}

interface BeaconEntry {
  mat: THREE.MeshBasicMaterial;
  phase: number;
  freq: number;
  maxOpacity: number;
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

  // Subtle diagonal tech stripes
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

  // Border frame
  ctx.strokeStyle = p.accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, w - 12, h - 12);

  // Left geometric emblem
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

  // Subtle CRT scanlines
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
 * Modular living environment details for individual arenas.
 * Currently upgraded: Emerald Trench, Neon Megacity, Cobalt Tunnel.
 * All foreground/weather elements keep the central flight lane (|x| < 12) clear.
 */
export class LivingEnvironmentSet {
  public readonly group = new THREE.Group();
  private quality: GraphicsQuality = 'high';
  private elapsed = 0;

  private arenaGroups: Partial<Record<ArenaThemeId, THREE.Group>> = {};
  private arenaAlphas: Partial<Record<ArenaThemeId, number>> = {};

  // Textures to dispose cleanly
  private textures: THREE.Texture[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  // Emerald Trench state (steam vents, cargo drones, beacons)
  private emeraldDrones: CargoDrone[] = [];
  private emeraldSteam: SteamWisp[] = [];
  private emeraldSteamMesh!: THREE.InstancedMesh;
  private emeraldSteamMat!: THREE.MeshBasicMaterial;
  private emeraldBeacons: BeaconEntry[] = [];

  // Neon Megacity state (dense far towers, billboards, flying traffic, light rain)
  private cityTraffic: TrafficRunner[] = [];
  private cityBillboards: ScrollingProp[] = [];
  private cityFarTowers: ScrollingProp[] = [];
  private cityBeacons: BeaconEntry[] = [];
  private rainLines!: THREE.LineSegments;
  private rainPositions!: Float32Array;
  private rainMat!: THREE.LineBasicMaterial;
  private readonly maxRain = 240;

  // Cobalt Tunnel state (rotating turbines & reactor rings, electric sparks, coolant mist, beacons)
  private cobaltTurbines: TurbineEntry[] = [];
  private cobaltSparks: ElectricSpark[] = [];
  private cobaltSparkMesh!: THREE.InstancedMesh;
  private cobaltSparkMat!: THREE.MeshBasicMaterial;
  private cobaltSparkTimer = 0;
  private cobaltSparkFlash!: THREE.PointLight;
  private cobaltSparkFlashVal = 0;
  private cobaltBeacons: BeaconEntry[] = [];
  private cobaltMist: SteamWisp[] = [];
  private cobaltMistMesh!: THREE.InstancedMesh;
  private cobaltMistMat!: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene) {
    this.buildEmeraldTrench();
    this.buildNeonMegacity();
    this.buildCobaltTunnel();

    // Start hidden except Emerald Trench
    (Object.keys(this.arenaGroups) as ArenaThemeId[]).forEach((id) => {
      const g = this.arenaGroups[id]!;
      const isInit = id === 'emerald_trench';
      this.arenaAlphas[id] = isInit ? 1 : 0;
      g.visible = isInit;
      this.group.add(g);
    });
    scene.add(this.group);
  }

  public setQuality(q: GraphicsQuality): void {
    this.quality = q;
    if (q !== 'high' && this.cobaltSparkFlash) {
      this.cobaltSparkFlash.intensity = 0;
      this.cobaltSparkFlash.visible = false;
    } else if (this.cobaltSparkFlash) {
      this.cobaltSparkFlash.visible = true;
    }
  }

  // ─── 1. EMERALD TRENCH: Steam Vents + Cargo Drones + Blinking Beacons ───────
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
    this.materials.push(hullMat, podMat, trimMat);

    // 6 articulated industrial cargo drones flying along outer flanking lanes
    const droneBodyGeo = new THREE.BoxGeometry(1.3, 0.72, 2.8);
    const podGeo = new THREE.BoxGeometry(0.85, 0.58, 1.3);
    const wingGeo = new THREE.BoxGeometry(0.9, 0.14, 1.4);
    const thrusterGeo = new THREE.SphereGeometry(0.24, 8, 8);
    const beaconGeo = new THREE.SphereGeometry(0.14, 6, 6);
    this.geometries.push(droneBodyGeo, podGeo, wingGeo, thrusterGeo, beaconGeo);

    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const drone = new THREE.Group();
      const body = new THREE.Mesh(droneBodyGeo, hullMat);
      drone.add(body);

      const podF = new THREE.Mesh(podGeo, podMat);
      podF.position.set(0, -0.58, 0.6);
      drone.add(podF);
      const podB = new THREE.Mesh(podGeo, trimMat);
      podB.position.set(0, -0.58, -0.8);
      drone.add(podB);

      for (const s of [-1, 1]) {
        const w = new THREE.Mesh(wingGeo, trimMat);
        w.position.set(s * 0.95, 0.12, -0.2);
        drone.add(w);
      }

      const movingToward = i % 3 !== 0;
      const thrustMat = new THREE.MeshBasicMaterial({
        color: 0xff9238,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.materials.push(thrustMat);
      const thrust = new THREE.Mesh(thrusterGeo, thrustMat);
      thrust.position.set(0, 0, movingToward ? -1.55 : 1.55);
      drone.add(thrust);

      const navMat = new THREE.MeshBasicMaterial({
        color: side > 0 ? 0x34d399 : 0xfbbf24,
        transparent: true,
        opacity: 0.9,
      });
      this.materials.push(navMat);
      const nav = new THREE.Mesh(beaconGeo, navMat);
      nav.position.set(0, 0.56, 0.5);
      drone.add(nav);

      const scale = 0.85 + (i % 3) * 0.22;
      drone.scale.setScalar(scale);
      const x = side * (14.6 + (i % 3) * 3.1);
      const y = 1.6 + (i % 3) * 3.2;
      const z = -15 - i * 24;
      drone.position.set(x, y, z);
      g.add(drone);

      this.emeraldDrones.push({
        group: drone,
        x,
        y,
        z,
        speed: movingToward ? 18 + (i % 3) * 6 : -(14 + (i % 2) * 5),
        bobPhase: i * 1.37,
        navBeacon: navMat,
      });
    }

    // Billowing steam wisps venting from industrial trench wall grates on both flanks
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

    // Subtle blinking amber & emerald safety beacons along outer trench rim
    const strobeGeo = new THREE.SphereGeometry(0.26, 8, 8);
    this.geometries.push(strobeGeo);
    for (let i = 0; i < 12; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const isAmber = i % 3 === 0;
      const mat = new THREE.MeshBasicMaterial({
        color: isAmber ? 0xfbbf24 : 0x34d399,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.materials.push(mat);
      const mesh = new THREE.Mesh(strobeGeo, mat);
      mesh.position.set(side * 16.05, 0.25 + (i % 2) * 3.2, 20 - Math.floor(i / 2) * 26);
      g.add(mesh);
      this.emeraldBeacons.push({ mat, phase: i * 0.85, freq: 2.2 + (i % 3) * 0.7, maxOpacity: 0.92 });
    }
  }

  // ─── 2. NEON MEGACITY: Dense Towers + Billboards + Flying Traffic + Rain ───
  private buildNeonMegacity(): void {
    const g = new THREE.Group();
    this.arenaGroups.neon_megacity = g;

    // Dense secondary far skyline towers outside the main city lane
    const farTowerMat = new THREE.MeshStandardMaterial({
      color: 0x110a24,
      emissive: 0x1e0b3a,
      emissiveIntensity: 0.35,
      metalness: 0.7,
      roughness: 0.55,
      transparent: true,
      opacity: 0.96,
    });
    const farTowerGeo = new THREE.BoxGeometry(1, 1, 1);
    const avBeaconGeo = new THREE.SphereGeometry(0.32, 6, 6);
    this.geometries.push(farTowerGeo, avBeaconGeo);
    this.materials.push(farTowerMat);

    const span = 240;
    const wrapLimit = 72;
    for (let i = 0; i < 16; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const w = 7 + (i % 3) * 2.8;
      const d = 8 + (i % 4) * 2.2;
      const h = 24 + ((i * 11) % 28);
      const holder = new THREE.Group();
      const mesh = new THREE.Mesh(farTowerGeo, farTowerMat);
      mesh.scale.set(w, h, d);
      mesh.position.set(0, -8 + h * 0.5, 0);
      holder.add(mesh);

      // Blinking red aviation obstruction light on tower roof
      const avMat = new THREE.MeshBasicMaterial({
        color: 0xff2e54,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.materials.push(avMat);
      const av = new THREE.Mesh(avBeaconGeo, avMat);
      av.position.set(0, -8 + h + 0.9, 0);
      holder.add(av);
      this.cityBeacons.push({ mat: avMat, phase: i * 1.1, freq: 1.8 + (i % 2) * 0.6, maxOpacity: 0.95 });

      const z = wrapLimit - (i / 16) * span;
      holder.position.set(side * (29 + (i % 3) * 7.5), 0, z);
      g.add(holder);
      this.cityFarTowers.push({ obj: holder, z, span, wrapLimit });
    }

    // Glowing holographic billboards mounted high along both flanking skylines
    const bbGeo = new THREE.PlaneGeometry(7.6, 3.8);
    const frameGeo = new THREE.BoxGeometry(7.9, 4.1, 0.35);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x161b26,
      metalness: 0.85,
      roughness: 0.38,
    });
    this.geometries.push(bbGeo, frameGeo);
    this.materials.push(frameMat);

    const bbTextures = [0, 1, 2, 3].map((v) => createBillboardTexture(v));
    bbTextures.forEach((t) => this.textures.push(t));

    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const bbGroup = new THREE.Group();
      const bbMat = new THREE.MeshBasicMaterial({
        map: bbTextures[i % bbTextures.length],
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      });
      this.materials.push(bbMat);

      const frame = new THREE.Mesh(frameGeo, frameMat);
      bbGroup.add(frame);
      const screen = new THREE.Mesh(bbGeo, bbMat);
      screen.position.z = 0.22;
      bbGroup.add(screen);
      const screenBack = new THREE.Mesh(bbGeo, bbMat);
      screenBack.position.z = -0.22;
      screenBack.rotation.y = Math.PI;
      bbGroup.add(screenBack);

      // Angle billboards slightly inward toward the player skyway
      bbGroup.rotation.y = -side * 0.52;
      const z = wrapLimit - (i / 8) * span;
      bbGroup.position.set(side * (18.8 + (i % 2) * 2.2), 6.2 + (i % 3) * 3.4, z);
      g.add(bbGroup);
      this.cityBillboards.push({ obj: bbGroup, z, span, wrapLimit });
    }

    // Sleek flying speeder traffic streaks gliding along flanking elevated lanes
    const streakGeo = new THREE.BoxGeometry(0.24, 0.16, 4.2);
    this.geometries.push(streakGeo);
    for (let i = 0; i < 34; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const dir = i % 3 === 0 ? -1 : 1; // 1 = oncoming headlights, -1 = outgoing taillights
      const hex = dir > 0 ? (i % 4 === 0 ? 0x22d3ee : 0xe0f2fe) : i % 4 === 1 ? 0xff2e93 : 0xff3b54;
      const mat = new THREE.MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.materials.push(mat);
      const m = new THREE.Mesh(streakGeo, mat);
      const x = side * (14.5 + ((i * 3.7) % 13.5));
      const y = -4.2 + ((i * 2.9) % 16.5);
      const z = -150 + ((i * 19.3) % 210);
      m.position.set(x, y, z);
      m.scale.z = 0.8 + (i % 3) * 0.55;
      g.add(m);
      this.cityTraffic.push({
        mesh: m,
        x,
        y,
        z,
        speed: 34 + (i % 5) * 9,
        dir,
      });
    }

    // Diagonal light rain streaks across the dark purple city skyway (1 draw call)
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

  // ─── 3. COBALT TUNNEL: Rotating Machinery + Electric Sparks + Coolant Mist ──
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

    const buildTurbine = (radius: number, bladeCount: number): THREE.Group => {
      const wheel = new THREE.Group();
      const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.08, 8, 28), steelMat);
      wheel.add(rim);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, radius * 0.28, 12), darkMat);
      hub.rotation.x = Math.PI / 2;
      wheel.add(hub);
      const accent = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.86, radius * 0.02, 6, 28), glowRingMat);
      wheel.add(accent);

      for (let b = 0; b < bladeCount; b++) {
        const ang = (b / bladeCount) * Math.PI * 2;
        const blade = new THREE.Mesh(
          new THREE.BoxGeometry(radius * 0.72, radius * 0.16, radius * 0.08),
          steelMat
        );
        blade.position.set(Math.cos(ang) * radius * 0.52, Math.sin(ang) * radius * 0.52, 0);
        blade.rotation.z = ang;
        blade.rotation.y = 0.35;
        wheel.add(blade);
      }
      return wheel;
    };

    // 8 wall-mounted rotating industrial turbine fans lining both flanks of the tunnel
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const holder = new THREE.Group();
      holder.rotation.y = side * (Math.PI * 0.5);
      const turbine = buildTurbine(3.4, 7);
      holder.add(turbine);
      const baseZ = 48 - Math.floor(i / 2) * 52;
      holder.position.set(side * 15.9, -0.4 + (i % 2) * 1.4, baseZ);
      g.add(holder);
      this.cobaltTurbines.push({
        mesh: turbine,
        baseZ,
        speed: (side > 0 ? 1 : -1) * (1.1 + (i % 3) * 0.45),
        axis: 'x',
      });
    }

    // 2 massive distant counter-rotating reactor rings framing the far tunnel horizon
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Group();
      const outer = new THREE.Mesh(new THREE.TorusGeometry(20.5 + i * 2.5, 0.85, 8, 48), steelMat);
      ring.add(outer);
      const light = new THREE.Mesh(new THREE.TorusGeometry(19.6 + i * 2.5, 0.14, 6, 48), glowRingMat);
      ring.add(light);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const lug = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 1.8), darkMat);
        lug.position.set(Math.cos(a) * (20.5 + i * 2.5), Math.sin(a) * (20.5 + i * 2.5), 0);
        lug.rotation.z = a;
        ring.add(lug);
      }
      ring.position.set(0, 1.2, -92 - i * 32);
      g.add(ring);
      this.cobaltTurbines.push({
        mesh: ring,
        baseZ: ring.position.z,
        speed: i === 0 ? 0.42 : -0.32,
        axis: 'z',
      });
    }

    // Electric arc spark bursts snapping intermittently off outer conduits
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
    g.add(this.cobaltSparkFlash);

    // Subtle cool blue mist drifting along lower outer rails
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

    // Staggered blue/amber tunnel service strobes sweeping past
    const strobeGeo = new THREE.SphereGeometry(0.24, 8, 8);
    this.geometries.push(strobeGeo);
    for (let i = 0; i < 12; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const isAmber = i % 4 === 0;
      const mat = new THREE.MeshBasicMaterial({
        color: isAmber ? 0xfbbf24 : 0x38bdf8,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.materials.push(mat);
      const m = new THREE.Mesh(strobeGeo, mat);
      m.position.set(side * 15.8, 3.8 + (i % 2) * 2.4, 24 - Math.floor(i / 2) * 28);
      g.add(m);
      this.cobaltBeacons.push({ mat, phase: i * 0.65, freq: 3.1, maxOpacity: 0.95 });
    }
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
    const lowMode = this.quality === 'low';

    // Smooth cross-fade visibility across upgraded arenas
    (Object.keys(this.arenaGroups) as ArenaThemeId[]).forEach((id) => {
      const target = id === activeTheme ? 1 : 0;
      const prev = this.arenaAlphas[id] ?? 0;
      const next = THREE.MathUtils.damp(prev, target, 2.2, dt);
      const a = next < 0.01 ? 0 : next > 0.99 ? 1 : next;
      this.arenaAlphas[id] = a;
      const grp = this.arenaGroups[id]!;
      grp.visible = a > 0.01;
    });

    // Update Emerald Trench
    const emAlpha = this.arenaAlphas.emerald_trench ?? 0;
    if (emAlpha > 0.01) {
      for (const d of this.emeraldDrones) {
        d.z += (scrollSpeed * 0.45 + d.speed) * dt;
        if (d.z > 55) d.z = -155;
        else if (d.z < -165) d.z = 52;
        d.group.position.set(d.x, d.y + Math.sin(this.elapsed * 1.4 + d.bobPhase) * 0.45, d.z);
        d.navBeacon.opacity = emAlpha * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.elapsed * 5.2 + d.bobPhase)));
      }

      this.emeraldSteamMat.opacity = 0.2 * emAlpha;
      const maxS = lowMode ? Math.floor(this.emeraldSteam.length * 0.5) : this.emeraldSteam.length;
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

      for (const b of this.emeraldBeacons) {
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(this.elapsed * b.freq + b.phase), 3);
        b.mat.opacity = emAlpha * b.maxOpacity * (0.15 + 0.85 * pulse);
      }
    }

    // Update Neon Megacity
    const cityAlpha = this.arenaAlphas.neon_megacity ?? 0;
    if (cityAlpha > 0.01) {
      for (const t of this.cityFarTowers) {
        t.z += scrollSpeed * 0.62 * dt;
        if (t.z > t.wrapLimit) t.z -= t.span;
        t.obj.position.z = t.z;
      }
      for (const bb of this.cityBillboards) {
        bb.z += scrollSpeed * dt;
        if (bb.z > bb.wrapLimit) bb.z -= bb.span;
        bb.obj.position.z = bb.z;
      }
      for (const tr of this.cityTraffic) {
        tr.z += (scrollSpeed * 0.25 + tr.speed * tr.dir) * dt;
        if (tr.z > 68) tr.z -= 220;
        else if (tr.z < -158) tr.z += 220;
        tr.mesh.position.z = tr.z;
        const mat = tr.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.82 * cityAlpha;
      }
      for (const b of this.cityBeacons) {
        const pulse = Math.sin(this.elapsed * b.freq + b.phase) > 0.4 ? 1 : 0.12;
        b.mat.opacity = cityAlpha * b.maxOpacity * pulse;
      }

      // Light rain streaking diagonally down past camera
      this.rainMat.opacity = 0.24 * cityAlpha;
      const rainCount = lowMode ? Math.floor(this.maxRain * 0.45) : this.maxRain;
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

    // Update Cobalt Tunnel
    const cobAlpha = this.arenaAlphas.cobalt_tunnel ?? 0;
    if (cobAlpha > 0.01) {
      for (const turb of this.cobaltTurbines) {
        turb.mesh.rotation.z += turb.speed * dt;
        if (turb.axis === 'x' && turb.mesh.parent) {
          turb.baseZ += scrollSpeed * dt;
          if (turb.baseZ > 68) turb.baseZ -= 208;
          turb.mesh.parent.position.z = turb.baseZ;
        }
      }

      this.cobaltSparkTimer -= dt;
      if (this.cobaltSparkTimer <= 0) {
        this.spawnCobaltArc();
        this.cobaltSparkTimer = lowMode ? 0.55 + Math.random() * 0.45 : 0.24 + Math.random() * 0.34;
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
      const maxM = lowMode ? Math.floor(this.cobaltMist.length * 0.5) : this.cobaltMist.length;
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

      for (const b of this.cobaltBeacons) {
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(this.elapsed * b.freq + b.phase), 2.5);
        b.mat.opacity = cobAlpha * b.maxOpacity * (0.18 + 0.82 * pulse);
      }
    }
  }

  public dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}
