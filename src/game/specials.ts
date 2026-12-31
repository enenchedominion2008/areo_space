import * as THREE from 'three';
import type { JetId } from './types';

export interface SpecialEnemyRef {
  id: number;
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  radius: number;
  isBoss: boolean;
}

export interface SpecialCallbacks {
  getEnemies: () => SpecialEnemyRef[];
  damageEnemyFromSpecial: (
    enemyId: number,
    damage: number,
    hitX: number,
    hitY: number,
    hitZ: number
  ) => void;
  clearEnemyProjectilesNear: (x: number, y: number, z: number, radius: number) => void;
  clearAllEnemyProjectiles: () => void;
  spawnBolt: (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    damage: number,
    homing: boolean,
    colorHex: number,
    scaleMult: number,
    isMissile?: boolean,
    targetEnemyId?: number | null
  ) => void;
  spawnExplosion: (x: number, y: number, z: number, count: number, colorHex: number, speed: number) => void;
  spawnSmokeBurst?: (x: number, y: number, z: number, count: number, speed?: number, startSize?: number, endSize?: number, maxLife?: number) => void;
  spawnEmberPuff?: (x: number, y: number, z: number, count: number, colorHex: number, speed?: number, maxLife?: number) => void;
  spawnFlashBurst?: (x: number, y: number, z: number, size: number, colorHex: number, maxLife?: number, withShockwave?: boolean) => void;
  triggerDynamicLight?: (x: number, y: number, z: number, colorHex: number, intensity: number) => void;
  addCameraShake: (amt: number) => void;
  setPlayerVisualHidden: (hidden: boolean) => void;
  setPlayerGhostOpacity: (ghostActive: boolean) => void;
  setPlayerPositionOverride: (x: number, y: number, z: number) => void;
  getPlayerPosition: () => { x: number; y: number; z: number };
  setEnemiesMindHacked: (duration: number) => void;
}

function createCoronaTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);
  // Soft multi-stop radial bloom glow
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.5);
  grad.addColorStop(0.0, 'rgba(255, 255, 250, 1.0)');
  grad.addColorStop(0.12, 'rgba(255, 232, 168, 0.92)');
  grad.addColorStop(0.32, 'rgba(255, 148, 42, 0.45)');
  grad.addColorStop(0.62, 'rgba(214, 64, 18, 0.14)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle asymmetric solar corona flare streaks
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + (i % 3) * 0.11;
    const len = size * (0.28 + (i % 2) * 0.18);
    ctx.save();
    ctx.rotate(a);
    const rg = ctx.createLinearGradient(0, 0, len, 0);
    rg.addColorStop(0, 'rgba(255, 245, 210, 0.45)');
    rg.addColorStop(0.45, 'rgba(255, 170, 68, 0.14)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.ellipse(len * 0.45, 0, len * 0.55, 5 + (i % 3) * 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSolarCoreMaterial(
  timeUniform: { value: number },
  outerHex = 0xff6b14,
  innerHex = 0xfff5d1,
  rimHex = 0xffad40
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uIntensity: { value: 1.0 },
      uOuter: { value: new THREE.Color(outerHex) },
      uInner: { value: new THREE.Color(innerHex) },
      uRim: { value: new THREE.Color(rimHex) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vObjPos;
      void main() {
        vObjPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uOuter;
      uniform vec3 uInner;
      uniform vec3 uRim;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vObjPos;

      float hash(vec3 p) {
        return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
      }
      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float n000 = hash(i);
        float n100 = hash(i + vec3(1,0,0));
        float n010 = hash(i + vec3(0,1,0));
        float n110 = hash(i + vec3(1,1,0));
        float n001 = hash(i + vec3(0,0,1));
        float n101 = hash(i + vec3(1,0,1));
        float n011 = hash(i + vec3(0,1,1));
        float n111 = hash(i + vec3(1,1,1));
        return mix(
          mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
          mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
          f.z
        );
      }

      void main() {
        vec3 n = normalize(vNormalV);
        vec3 v = normalize(vViewPos);
        float ndv = max(0.0, dot(n, v));
        float rim = pow(1.0 - ndv, 2.2);

        vec3 p = normalize(vObjPos) * 3.4 + vec3(uTime * 1.6, -uTime * 1.2, uTime * 2.1);
        float turb = noise3(p) * 0.65 + noise3(p * 2.3 - uTime * 2.4) * 0.35;
        vec3 col = mix(uOuter, uInner, clamp(ndv * 0.85 + turb * 0.5, 0.0, 1.0));
        col += uRim * rim * 1.1;
        float alpha = clamp((0.35 + ndv * 0.65) * uIntensity, 0.0, 1.0);
        gl_FragColor = vec4(col * (1.2 + uIntensity * 0.9), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function createSoftRingTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - cx) / (size * 0.5);
      const dy = (y - cy) / (size * 0.5);
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const turb =
        0.5 +
        0.24 * Math.sin(ang * 7.0 + r * 9.0) +
        0.16 * Math.cos(ang * 13.0 - r * 14.0) +
        0.1 * Math.sin(ang * 21.0 + r * 20.0);
      const ringBand = Math.exp(-Math.pow((r - 0.66) / 0.14, 2.0));
      const innerFade = Math.max(0, 1 - Math.pow(r / 0.98, 3.0));
      const a = Math.max(0, Math.min(1, ringBand * innerFade * (0.62 + turb * 0.52)));
      const idx = (y * size + x) * 4;
      d[idx] = 255;
      d[idx + 1] = 250;
      d[idx + 2] = 240;
      d[idx + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createEnergyDomeMaterial(
  timeUniform: { value: number },
  primaryHex: number,
  secondaryHex: number,
  scanSpeed = 2.6,
  gridScale = 14.0
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uColorA: { value: new THREE.Color(primaryHex) },
      uColorB: { value: new THREE.Color(secondaryHex) },
      uIntensity: { value: 1.0 },
      uScanSpeed: { value: scanSpeed },
      uGridScale: { value: gridScale },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vObjPos;
      void main() {
        vObjPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uIntensity;
      uniform float uScanSpeed;
      uniform float uGridScale;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vObjPos;

      void main() {
        vec3 n = normalize(vNormalV);
        vec3 v = normalize(vViewPos);
        float ndv = abs(dot(n, v));
        float fresnel = pow(1.0 - ndv, 2.35);

        vec3 p = normalize(vObjPos);
        float wave = 0.5 + 0.5 * sin(p.y * uGridScale - uTime * uScanSpeed * 4.5);
        float bands = smoothstep(0.62, 0.98, wave);
        float merid = smoothstep(0.76, 0.98, abs(sin(atan(p.x, p.z) * 12.0 + p.y * 6.0 + uTime * 1.4)));
        float lattice = max(bands * 0.55, merid * 0.35);

        vec3 col = mix(uColorA, uColorB, clamp(p.y * 0.5 + 0.5 + bands * 0.35, 0.0, 1.0));
        float alpha = clamp((fresnel * 0.85 + lattice * (0.28 + fresnel * 0.55)) * uIntensity, 0.0, 0.92);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * (1.0 + fresnel * 1.1 + bands * 0.45), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createSoftArcMaterial(
  timeUniform: { value: number },
  colorHex: number,
  coreHex: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uColor: { value: new THREE.Color(colorHex) },
      uCore: { value: new THREE.Color(coreHex) },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uCore;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        // Tapered crescent blade feathering smoothly on both radial & angular edges
        float r = length(vUv - vec2(0.5)) * 2.0;
        float ang = atan(vUv.y - 0.5, vUv.x - 0.5);
        float tip = smoothstep(-2.6, -0.8, ang) * smoothstep(2.6, 0.8, ang);
        float arcBand = exp(-pow((r - 0.72) / 0.16, 2.0));
        float coreBand = exp(-pow((r - 0.76) / 0.06, 2.0));
        float shimmer = 0.78 + 0.22 * sin(ang * 14.0 - uTime * 36.0);
        vec3 col = mix(uColor, uCore, coreBand * 0.9);
        float alpha = arcBand * tip * shimmer * uIntensity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * (1.2 + coreBand * 0.9), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createSupernovaBeamMaterial(
  timeUniform: { value: number },
  outerHex: number,
  seedOffset: number,
  isCore: boolean
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uColor: { value: new THREE.Color(outerHex) },
      uIntensity: { value: 0.0 },
      uSeed: { value: seedOffset },
      uIsCore: { value: isCore ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uSeed;
      uniform float uIsCore;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        // vUv.y runs 0 (far downrange) -> 1 (emitter origin) after rotateX(PI/2)
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewPos)));
        float radial = pow(ndv, mix(2.35, 3.8, uIsCore));
        float tipFade = smoothstep(0.0, 0.14, vUv.y);
        float muzzleBoost = smoothstep(0.75, 1.0, vUv.y);
        float originSoft = smoothstep(1.0, 0.985, vUv.y);

        // Turbulent scrolling plasma filaments shooting away from the ship
        vec2 flow = vec2(vUv.x * 5.0 + uSeed, vUv.y * 14.0 + uTime * 22.0);
        float n1 = vnoise(flow);
        float n2 = vnoise(flow * 2.1 + vec2(uTime * 3.5, uTime * 16.0));
        float turb = n1 * 0.62 + n2 * 0.38;
        float flicker = 0.8 + 0.2 * sin(uTime * 58.0 + uSeed * 9.0 + vUv.y * 18.0);

        vec3 hotWhite = vec3(1.0, 0.98, 0.92);
        vec3 col = mix(uColor * (0.95 + turb * 0.65), hotWhite * 1.45, clamp(radial * (0.55 + uIsCore * 0.45) + muzzleBoost * 0.65, 0.0, 1.0));
        float alpha = radial * tipFade * originSoft * (0.58 + turb * 0.58) * flicker * uIntensity;
        if (alpha < 0.008) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// Tier multiplier so higher-tier jets hit noticeably harder against non-boss enemies
// (boss damage is always strictly capped at 25% maxHp per activation regardless of tier)
const JET_SPECIAL_TIER_MULT: Record<JetId, number> = {
  vanguard: 1.0,
  phantom: 1.05,
  valkyrie: 1.2,
  chrono: 1.05,
  cyber_kitsune: 1.28,
  ronin_x: 1.32,
  netrunner: 1.18,
  shogun_mk9: 1.45,
};

interface SkyBeamState {
  mesh: THREE.Group;
  ring: THREE.Mesh;
  active: boolean;
  timer: number;
  maxTimer: number;
  x: number;
  z: number;
  struck: boolean;
}

export class SpecialPowersController {
  private readonly group = new THREE.Group();
  private activeJet: JetId | null = null;
  private timer = 0;
  private duration = 1;
  private tickAccum = 0;
  private secondaryAccum = 0;
  private foxTargetIdx = 0;
  private foxX = 0;
  private foxY = 0;
  private foxZ = 0;
  private foxSlashTimer = 0;
  private foxOrigX = 0;
  private foxOrigY = 0;
  private foxOrigZ = 0;

  // Per-activation boss damage cap tracker (strictly max 25% of boss.maxHp)
  private bossDamageDealt = new Map<number, number>();

  private quality: 'low' | 'medium' | 'high' = 'high';
  private readonly novaTimeUniform = { value: 0 };
  private novaDetonated = false;
  private novaSmokeAccum = 0;
  private railFired = false;
  private railSmokeAccum = 0;
  private fxEmberAccum = 0;
  private softRingTex!: THREE.CanvasTexture;

  // 1. SUPERNOVA (realistic turbulent solar core + corona flare + 6 sweeping plasma lances)
  private supernovaGroup = new THREE.Group();
  private supernovaBeams: THREE.Group[] = [];
  private supernovaBeamMats: THREE.ShaderMaterial[] = [];
  private supernovaCore: THREE.Mesh;
  private supernovaCoreMat!: THREE.ShaderMaterial;
  private supernovaCorona!: THREE.Sprite;
  private supernovaCoronaMat!: THREE.SpriteMaterial;
  private supernovaCoronaTex!: THREE.CanvasTexture;

  // 2. SHADOW ARMY (4 sculpted Fresnel holographic stealth clones)
  private shadowGroup = new THREE.Group();
  private shadowClones: THREE.Group[] = [];
  private shadowCloneMat!: THREE.ShaderMaterial;

  // 3. ORBITAL STRIKE (8 shader-driven plasma sky beams + soft impact shock discs)
  private orbitalGroup = new THREE.Group();
  private skyBeams: SkyBeamState[] = [];
  private skyBeamMats: THREE.ShaderMaterial[] = [];

  // 4. TIME STOP (astrolabe chrono-field disc + machined emerald clockwork halo)
  private timeGroup = new THREE.Group();
  private timeOuterRing: THREE.Mesh;
  private timeHandLong: THREE.Mesh;
  private timeHandShort: THREE.Mesh;
  private timeFieldMat!: THREE.ShaderMaterial;

  // 5. NINE-TAIL FURY (sculpted spectral spirit fox + flowing plasma tails + crescent shader slash)
  private foxGroup = new THREE.Group();
  private foxTails: THREE.Mesh[] = [];
  private foxTailMats: THREE.ShaderMaterial[] = [];
  private foxSlashArc: THREE.Mesh;
  private foxSlashMat!: THREE.ShaderMaterial;
  private foxCoreMat!: THREE.ShaderMaterial;

  // 6. PLANET BREAKER (3-phase turbulent railgun charge orb + dual plasma beam + soft shock cones)
  private railGroup = new THREE.Group();
  private railChargeOrb: THREE.Mesh;
  private railChargeMat!: THREE.ShaderMaterial;
  private railCorona!: THREE.Sprite;
  private railCoreBeam: THREE.Mesh;
  private railOuterBeam: THREE.Mesh;
  private railBeamMats: THREE.ShaderMaterial[] = [];
  private railShockRings: THREE.Mesh[] = [];

  // 7. MIND HACK (Fresnel lattice interference dome + gyro data rings)
  private hackGroup = new THREE.Group();
  private hackDome: THREE.Mesh;
  private hackDomeMat!: THREE.ShaderMaterial;
  private hackRings: THREE.Mesh[] = [];

  // 8. DRAGON WRATH (giant articulated 16-segment sculpted golden plasma dragon + aura shield)
  private dragonGroup = new THREE.Group();
  private dragonSegments: THREE.Group[] = [];
  private dragonHeadCorona!: THREE.Sprite;
  private dragonShieldRing: THREE.Mesh;
  private dragonShieldAura!: THREE.Mesh;
  private dragonShieldMat!: THREE.ShaderMaterial;
  private dragonTrailX = new Float32Array(24);
  private dragonTrailY = new Float32Array(24);
  private dragonTrailZ = new Float32Array(24);
  private dragonAge = 0;

  private disposedGeos: THREE.BufferGeometry[] = [];
  private disposedMats: THREE.Material[] = [];

  constructor(private readonly scene: THREE.Scene, private readonly cb: SpecialCallbacks) {
    this.group.visible = true;
    this.scene.add(this.group);

    // ─── 1. SUPERNOVA (realistic solar plasma core + corona + 6 turbulent plasma lances) ──
    this.supernovaCoreMat = createSolarCoreMaterial(this.novaTimeUniform);
    this.trackMat(this.supernovaCoreMat);
    this.supernovaCore = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(1.15, 22, 16)),
      this.supernovaCoreMat
    );
    this.supernovaGroup.add(this.supernovaCore);

    this.supernovaCoronaTex = createCoronaTexture();
    this.supernovaCoronaMat = new THREE.SpriteMaterial({
      map: this.supernovaCoronaTex,
      color: 0xffd58a,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.trackMat(this.supernovaCoronaMat);
    this.supernovaCorona = new THREE.Sprite(this.supernovaCoronaMat);
    this.supernovaCorona.scale.setScalar(7.5);
    this.supernovaGroup.add(this.supernovaCorona);

    // Tapered open-ended plasma lances (wider near muzzle/bloom, razor-hot core inside)
    const beamInnerGeo = this.trackGeo(new THREE.CylinderGeometry(0.14, 0.48, 94, 12, 1, true));
    beamInnerGeo.rotateX(Math.PI / 2);
    beamInnerGeo.translate(0, 0, -47);
    const beamOuterGeo = this.trackGeo(new THREE.CylinderGeometry(0.55, 1.55, 94, 14, 1, true));
    beamOuterGeo.rotateX(Math.PI / 2);
    beamOuterGeo.translate(0, 0, -47);

    // Short flared muzzle plasma cone at emitter root for grounded origin energy
    const muzzleFlareGeo = this.trackGeo(new THREE.ConeGeometry(1.1, 4.8, 12, 1, true));
    muzzleFlareGeo.rotateX(-Math.PI / 2);
    muzzleFlareGeo.translate(0, 0, -2.4);

    for (let i = 0; i < 6; i++) {
      const b = new THREE.Group();
      const tint = i % 2 === 0 ? 0xff922b : 0xffbe55;
      const coreMat = this.trackMat(createSupernovaBeamMaterial(this.novaTimeUniform, 0xffe8b0, i * 1.37, true));
      const outerMat = this.trackMat(createSupernovaBeamMaterial(this.novaTimeUniform, tint, i * 2.13 + 0.5, false));
      const flareMat = this.trackMat(createSupernovaBeamMaterial(this.novaTimeUniform, 0xffa94d, i * 0.91 + 1.4, false));
      this.supernovaBeamMats.push(coreMat, outerMat, flareMat);
      b.add(new THREE.Mesh(beamInnerGeo, coreMat));
      b.add(new THREE.Mesh(beamOuterGeo, outerMat));
      b.add(new THREE.Mesh(muzzleFlareGeo, flareMat));
      this.supernovaBeams.push(b);
      this.supernovaGroup.add(b);
    }
    this.supernovaGroup.visible = false;
    this.group.add(this.supernovaGroup);

    this.softRingTex = createSoftRingTexture();

    // ─── 2. SHADOW ARMY (4 sculpted Fresnel holographic stealth clones) ────────
    this.shadowCloneMat = this.trackMat(
      createEnergyDomeMaterial(this.novaTimeUniform, 0x38bdf8, 0xe0f2fe, 3.2, 16.0)
    );
    const ghostEdgeMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xdcf4ff,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const ghostBodyGeo = this.trackGeo(new THREE.ConeGeometry(0.45, 2.75, 6));
    ghostBodyGeo.rotateX(-Math.PI / 2);
    ghostBodyGeo.scale(1.0, 0.45, 1.0);
    const ghostWingShape = new THREE.Shape();
    ghostWingShape.moveTo(0, -1.2);
    ghostWingShape.lineTo(1.75, 0.25);
    ghostWingShape.lineTo(1.48, 0.72);
    ghostWingShape.lineTo(0.4, 0.32);
    ghostWingShape.lineTo(0, 0.75);
    ghostWingShape.lineTo(-0.4, 0.32);
    ghostWingShape.lineTo(-1.48, 0.72);
    ghostWingShape.lineTo(-1.75, 0.25);
    ghostWingShape.closePath();
    const ghostWingGeo = this.trackGeo(new THREE.ExtrudeGeometry(ghostWingShape, { depth: 0.06, bevelEnabled: false }));
    ghostWingGeo.rotateX(Math.PI / 2);
    const ghostSpineGeo = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.12, 2.2, 8));
    ghostSpineGeo.rotateX(Math.PI / 2);
    const cloneCoronaMat = this.trackMat(
      new THREE.SpriteMaterial({
        map: this.supernovaCoronaTex,
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    for (let i = 0; i < 4; i++) {
      const clone = new THREE.Group();
      clone.add(new THREE.Mesh(ghostBodyGeo, this.shadowCloneMat));
      const wing = new THREE.Mesh(ghostWingGeo, this.shadowCloneMat);
      wing.position.set(0, 0.02, 0.18);
      clone.add(wing);
      const spine = new THREE.Mesh(ghostSpineGeo, ghostEdgeMat);
      spine.position.set(0, 0.05, 0.1);
      clone.add(spine);
      const tailGlow = new THREE.Sprite(cloneCoronaMat);
      tailGlow.position.set(0, 0.02, 1.35);
      tailGlow.scale.setScalar(1.85);
      clone.add(tailGlow);
      clone.scale.setScalar(0.92);
      this.shadowClones.push(clone);
      this.shadowGroup.add(clone);
    }
    this.shadowGroup.visible = false;
    this.group.add(this.shadowGroup);

    // ─── 3. ORBITAL STRIKE (8 turbulent shader plasma sky beams + soft impact shock discs) ──
    const skyCoreGeo = this.trackGeo(new THREE.CylinderGeometry(0.75, 1.25, 62, 12, 1, true));
    const skySheathGeo = this.trackGeo(new THREE.CylinderGeometry(1.9, 3.05, 62, 14, 1, true));
    const skyImpactConeGeo = this.trackGeo(new THREE.ConeGeometry(4.2, 10.5, 14, 1, true));
    skyImpactConeGeo.translate(0, -24.5, 0);
    const skyRingGeo = this.trackGeo(new THREE.PlaneGeometry(7.2, 7.2));
    skyRingGeo.rotateX(-Math.PI / 2);

    const skyCoreMat = this.trackMat(createSupernovaBeamMaterial(this.novaTimeUniform, 0xffedd5, 0.3, true));
    const skySheathMat = this.trackMat(createSupernovaBeamMaterial(this.novaTimeUniform, 0xfb7185, 1.8, false));
    const skyFlareMat = this.trackMat(createSupernovaBeamMaterial(this.novaTimeUniform, 0xfbbf24, 3.1, false));
    skyCoreMat.uniforms.uIntensity.value = 1.0;
    skySheathMat.uniforms.uIntensity.value = 1.0;
    skyFlareMat.uniforms.uIntensity.value = 0.85;
    this.skyBeamMats.push(skyCoreMat, skySheathMat, skyFlareMat);

    const skyRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.softRingTex,
        color: 0xffbf5e,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const skyImpactSpriteMat = this.trackMat(
      new THREE.SpriteMaterial({
        map: this.supernovaCoronaTex,
        color: 0xff9b71,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Group();
      m.add(new THREE.Mesh(skyCoreGeo, skyCoreMat));
      m.add(new THREE.Mesh(skySheathGeo, skySheathMat));
      m.add(new THREE.Mesh(skyImpactConeGeo, skyFlareMat));
      const ring = new THREE.Mesh(skyRingGeo, skyRingMat);
      ring.position.set(0, -29.2, 0);
      m.add(ring);
      const flare = new THREE.Sprite(skyImpactSpriteMat);
      flare.position.set(0, -28.0, 0);
      flare.scale.setScalar(11.5);
      m.add(flare);
      m.visible = false;
      this.orbitalGroup.add(m);
      this.skyBeams.push({
        mesh: m,
        ring,
        active: false,
        timer: 0,
        maxTimer: 0.9,
        x: 0,
        z: -24,
        struck: false,
      });
    }
    this.orbitalGroup.visible = false;
    this.group.add(this.orbitalGroup);

    // ─── 4. TIME STOP (shimmering chrono-field astrolabe disc + machined hands) ──
    const timeMetalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b6e60,
        metalness: 0.92,
        roughness: 0.28,
        emissive: 0x10b981,
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.85,
      })
    );
    const timeRimMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xa7f3d0,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.timeFieldMat = this.trackMat(
      createEnergyDomeMaterial(this.novaTimeUniform, 0x10b981, 0xa7f3d0, 1.4, 20.0)
    );
    this.timeOuterRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(9.5, 0.22, 10, 48)), timeMetalMat);
    const timeGlowSlit = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(9.5, 0.06, 6, 48)), timeRimMat);
    this.timeOuterRing.add(timeGlowSlit);
    const innerClockRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(6.8, 0.14, 8, 36)), timeMetalMat);
    this.timeOuterRing.add(innerClockRing);
    const chronoFieldPlane = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(9.3, 24, 16)),
      this.timeFieldMat
    );
    chronoFieldPlane.scale.set(1.0, 1.0, 0.06);
    this.timeOuterRing.add(chronoFieldPlane);
    const tickGeo = this.trackGeo(new THREE.ConeGeometry(0.18, 1.45, 4));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const tick = new THREE.Mesh(tickGeo, i % 3 === 0 ? timeRimMat : timeMetalMat);
      tick.position.set(Math.cos(a) * 8.1, Math.sin(a) * 8.1, 0.08);
      tick.rotation.z = a - Math.PI / 2;
      this.timeOuterRing.add(tick);
    }
    const longHandGeo = this.trackGeo(new THREE.ConeGeometry(0.24, 6.4, 4));
    longHandGeo.translate(0, 3.0, 0);
    this.timeHandLong = new THREE.Mesh(longHandGeo, timeRimMat);
    this.timeHandLong.position.set(0, 0, 0.22);
    const shortHandGeo = this.trackGeo(new THREE.ConeGeometry(0.32, 4.2, 4));
    shortHandGeo.translate(0, 1.9, 0);
    this.timeHandShort = new THREE.Mesh(shortHandGeo, timeMetalMat);
    this.timeHandShort.position.set(0, 0, 0.28);
    const hubCorona = new THREE.Sprite(
      this.trackMat(
        new THREE.SpriteMaterial({
          map: this.supernovaCoronaTex,
          color: 0x6ee7b7,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    hubCorona.scale.setScalar(7.5);
    this.timeGroup.add(hubCorona);
    this.timeGroup.add(this.timeOuterRing);
    this.timeGroup.add(this.timeHandLong);
    this.timeGroup.add(this.timeHandShort);
    this.timeGroup.position.set(0, 0.5, -24);
    this.timeGroup.visible = false;
    this.group.add(this.timeGroup);

    // ─── 5. NINE-TAIL FURY (sculpted spectral spirit fox + turbulent flame tails + crescent slash) ──
    this.foxCoreMat = this.trackMat(
      createSolarCoreMaterial(this.novaTimeUniform, 0xff2e93, 0xfff1dc, 0xff8c42)
    );
    const foxEarMat = this.trackMat(
      createSupernovaBeamMaterial(this.novaTimeUniform, 0xff2e93, 0.8, false)
    );
    foxEarMat.uniforms.uIntensity.value = 0.95;

    const foxBody = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.92, 14, 12)), this.foxCoreMat);
    foxBody.scale.set(0.76, 0.62, 1.85);
    this.foxGroup.add(foxBody);
    const foxHead = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.58, 1.6, 8)), this.foxCoreMat);
    foxHead.rotation.x = -Math.PI / 2;
    foxHead.scale.set(0.92, 1.0, 0.74);
    foxHead.position.set(0, 0.16, -1.75);
    this.foxGroup.add(foxHead);
    const foxCorona = new THREE.Sprite(
      this.trackMat(
        new THREE.SpriteMaterial({
          map: this.supernovaCoronaTex,
          color: 0xff6b9e,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    foxCorona.scale.setScalar(5.8);
    this.foxGroup.add(foxCorona);

    const earGeo = this.trackGeo(new THREE.ConeGeometry(0.24, 1.38, 6));
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, foxEarMat);
      ear.position.set(sx * 0.36, 0.68, -1.25);
      ear.rotation.z = sx * -0.35;
      ear.rotation.x = -0.25;
      this.foxGroup.add(ear);
    }
    const tailGeo = this.trackGeo(new THREE.ConeGeometry(0.32, 4.15, 7, 1, true));
    tailGeo.translate(0, 2.05, 0);
    for (let t = 0; t < 9; t++) {
      const tailMat = this.trackMat(
        createSupernovaBeamMaterial(this.novaTimeUniform, t % 2 === 0 ? 0xff2e93 : 0xf97316, t * 0.91, false)
      );
      tailMat.uniforms.uIntensity.value = 0.92;
      this.foxTailMats.push(tailMat);
      const tail = new THREE.Mesh(tailGeo, tailMat);
      const frac = (t - 4) / 4; // -1 .. +1
      tail.position.set(frac * 0.35, 0.1 + (1 - Math.abs(frac)) * 0.25, 0.85);
      tail.rotation.x = Math.PI * 0.56 + (1 - Math.abs(frac)) * 0.14;
      tail.rotation.z = -frac * 0.88;
      this.foxTails.push(tail);
      this.foxGroup.add(tail);
    }
    this.foxSlashMat = this.trackMat(createSoftArcMaterial(this.novaTimeUniform, 0xff2e93, 0xfff3c4));
    this.foxSlashArc = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(7.6, 7.6)), this.foxSlashMat);
    this.foxSlashArc.visible = false;
    this.group.add(this.foxSlashArc);
    this.foxGroup.visible = false;
    this.group.add(this.foxGroup);

    // ─── 6. PLANET BREAKER (3-phase turbulent plasma railgun + soft Mach shock cones) ──
    this.railChargeMat = this.trackMat(
      createSolarCoreMaterial(this.novaTimeUniform, 0x84cc16, 0xf7fee7, 0xd9f99d)
    );
    this.railChargeOrb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(1.9, 18, 14)), this.railChargeMat);
    this.railChargeOrb.position.set(0, 0, -2.5);
    this.railGroup.add(this.railChargeOrb);

    this.railCorona = new THREE.Sprite(
      this.trackMat(
        new THREE.SpriteMaterial({
          map: this.supernovaCoronaTex,
          color: 0xd9f99d,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    this.railCorona.position.set(0, 0, -2.5);
    this.railCorona.scale.setScalar(8.5);
    this.railGroup.add(this.railCorona);

    const rCoreGeo = this.trackGeo(new THREE.CylinderGeometry(1.25, 1.55, 120, 14, 1, true));
    rCoreGeo.rotateX(Math.PI / 2);
    rCoreGeo.translate(0, 0, -62);
    const rCoreMat = this.trackMat(createSupernovaBeamMaterial(this.novaTimeUniform, 0xecfccb, 0.4, true));
    this.railCoreBeam = new THREE.Mesh(rCoreGeo, rCoreMat);
    this.railGroup.add(this.railCoreBeam);

    const rOuterGeo = this.trackGeo(new THREE.CylinderGeometry(3.2, 4.4, 120, 16, 1, true));
    rOuterGeo.rotateX(Math.PI / 2);
    rOuterGeo.translate(0, 0, -62);
    const rOuterMat = this.trackMat(createSupernovaBeamMaterial(this.novaTimeUniform, 0x84cc16, 2.2, false));
    this.railOuterBeam = new THREE.Mesh(rOuterGeo, rOuterMat);
    this.railGroup.add(this.railOuterBeam);
    this.railBeamMats.push(rCoreMat, rOuterMat);

    // Soft textured radial shock cones (no hard neon torus!)
    const rRingGeo = this.trackGeo(new THREE.PlaneGeometry(11.5, 11.5));
    const rRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.softRingTex,
        color: 0xd9f99d,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    for (let i = 0; i < 5; i++) {
      const ring = new THREE.Mesh(rRingGeo, rRingMat);
      this.railShockRings.push(ring);
      this.railGroup.add(ring);
    }
    this.railGroup.visible = false;
    this.group.add(this.railGroup);

    // ─── 7. MIND HACK (Fresnel lattice interference dome + shimmer gyro rings) ──
    this.hackDomeMat = this.trackMat(
      createEnergyDomeMaterial(this.novaTimeUniform, 0x22d3ee, 0xe879f9, 3.8, 18.0)
    );
    this.hackDome = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(1, 24, 18)),
      this.hackDomeMat
    );
    this.hackGroup.add(this.hackDome);
    const hexGeo = this.trackGeo(new THREE.PlaneGeometry(10.5, 10.5));
    const hexMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.softRingTex,
        color: 0xe879f9,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(hexGeo, hexMat);
      r.scale.setScalar(0.85 + i * 0.42);
      this.hackRings.push(r);
      this.hackGroup.add(r);
    }
    this.hackGroup.visible = false;
    this.group.add(this.hackGroup);

    // ─── 8. DRAGON WRATH (sculpted 16-segment golden plasma dragon + aura shield) ──
    const dGoldMat = this.trackMat(
      createSolarCoreMaterial(this.novaTimeUniform, 0xea580c, 0xfef08a, 0xfbbf24)
    );
    const dFinMat = this.trackMat(
      createSupernovaBeamMaterial(this.novaTimeUniform, 0xf97316, 1.15, false)
    );
    dFinMat.uniforms.uIntensity.value = 0.92;
    const dEyeMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfffbeb,
        transparent: true,
        opacity: 0.98,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const segGeo = this.trackGeo(new THREE.SphereGeometry(1.1, 12, 10));
    const finGeo = this.trackGeo(new THREE.ConeGeometry(0.45, 2.35, 6, 1, true));
    for (let i = 0; i < 16; i++) {
      const seg = new THREE.Group();
      const sScale = i === 0 ? 1.55 : Math.max(0.32, 1.18 - i * 0.055);
      if (i === 0) {
        // Sculpted horned plasma dragon head with luminous corona sprite
        const snout = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(1.05, 3.1, 8)), dGoldMat);
        snout.rotation.x = -Math.PI / 2;
        snout.position.set(0, 0, -1.05);
        seg.add(snout);
        const brow = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(1.05, 12, 10)), dGoldMat);
        brow.scale.set(1.05, 0.65, 1.15);
        seg.add(brow);
        for (const sx of [-1, 1]) {
          const horn = new THREE.Mesh(finGeo, dFinMat);
          horn.position.set(sx * 0.72, 0.92, 0.62);
          horn.rotation.x = 0.85;
          horn.rotation.z = sx * -0.4;
          seg.add(horn);
          const eye = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.22, 8, 8)), dEyeMat);
          eye.position.set(sx * 0.62, 0.25, -0.95);
          seg.add(eye);
        }
        this.dragonHeadCorona = new THREE.Sprite(
          this.trackMat(
            new THREE.SpriteMaterial({
              map: this.supernovaCoronaTex,
              color: 0xfbbf24,
              transparent: true,
              opacity: 0.85,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            })
          )
        );
        this.dragonHeadCorona.scale.setScalar(7.6);
        seg.add(this.dragonHeadCorona);
      } else {
        const body = new THREE.Mesh(segGeo, dGoldMat);
        body.scale.set(sScale * 0.95, sScale * 0.82, sScale * 1.45);
        seg.add(body);
        if (i % 2 === 1) {
          const dorsalFin = new THREE.Mesh(finGeo, dFinMat);
          dorsalFin.scale.setScalar(sScale * 0.72);
          dorsalFin.position.set(0, sScale * 0.95, 0);
          dorsalFin.rotation.x = 0.55;
          seg.add(dorsalFin);
        }
      }
      this.dragonSegments.push(seg);
      this.dragonGroup.add(seg);
    }
    this.dragonShieldRing = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(7.2, 7.2)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.softRingTex,
          color: 0xfde047,
          transparent: true,
          opacity: 0.7,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      )
    );
    this.dragonShieldMat = this.trackMat(
      createEnergyDomeMaterial(this.novaTimeUniform, 0xf59e0b, 0xfef08a, 3.0, 12.0)
    );
    this.dragonShieldAura = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(2.9, 18, 14)),
      this.dragonShieldMat
    );
    this.dragonShieldAura.scale.set(1.05, 0.72, 1.15);
    this.dragonGroup.add(this.dragonShieldRing);
    this.dragonGroup.add(this.dragonShieldAura);
    this.dragonGroup.visible = false;
    this.group.add(this.dragonGroup);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.disposedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.disposedMats.push(m);
    return m;
  }

  public isActive(): boolean {
    return this.activeJet !== null && this.timer > 0;
  }

  public getActiveJet(): JetId | null {
    return this.isActive() ? this.activeJet : null;
  }

  public getFxStrength(): number {
    if (!this.activeJet || this.timer <= 0 || this.duration <= 0) return 0;
    const elapsed = this.duration - this.timer;
    const fadeIn = Math.min(1, elapsed / 0.2);
    const fadeOut = Math.min(1, this.timer / 0.5);
    return fadeIn * fadeOut;
  }

  public isTimeStopped(): boolean {
    return this.activeJet === 'chrono' && this.timer > 0;
  }

  public isPlayerUntouchable(): boolean {
    if (!this.activeJet || this.timer <= 0) return false;
    return (
      this.activeJet === 'phantom' ||
      this.activeJet === 'chrono' ||
      this.activeJet === 'cyber_kitsune' ||
      this.activeJet === 'shogun_mk9'
    );
  }

  public clear(): void {
    if (this.activeJet === 'cyber_kitsune') {
      this.cb.setPlayerVisualHidden(false);
    }
    if (this.activeJet === 'phantom') {
      this.cb.setPlayerGhostOpacity(false);
    }
    this.activeJet = null;
    this.timer = 0;
    this.bossDamageDealt.clear();
    this.supernovaGroup.visible = false;
    this.shadowGroup.visible = false;
    this.orbitalGroup.visible = false;
    this.timeGroup.visible = false;
    this.foxGroup.visible = false;
    this.foxSlashArc.visible = false;
    this.railGroup.visible = false;
    this.hackGroup.visible = false;
    this.dragonGroup.visible = false;
    for (const b of this.skyBeams) {
      b.active = false;
      b.mesh.visible = false;
    }
  }

  /** Enforce the strict 25% boss HP cap per single special activation */
  public applyCappedDamage(enemy: SpecialEnemyRef, rawDamage: number, hx: number, hy: number, hz: number): void {
    let dmg = rawDamage;
    if (enemy.isBoss) {
      const cap = Math.max(1, enemy.maxHp * 0.25);
      const dealt = this.bossDamageDealt.get(enemy.id) ?? 0;
      const remaining = Math.max(0, cap - dealt);
      if (remaining <= 0) return;
      dmg = Math.min(rawDamage, remaining);
      this.bossDamageDealt.set(enemy.id, dealt + dmg);
    }
    this.cb.damageEnemyFromSpecial(enemy.id, dmg, hx, hy, hz);
  }

  public activate(jetId: JetId, duration: number, baseDamageMult: number): void {
    this.clear();
    this.activeJet = jetId;
    this.duration = Math.max(0.5, duration);
    this.timer = this.duration;
    this.tickAccum = 0;
    this.secondaryAccum = 0;
    this.bossDamageDealt.clear();

    const p = this.cb.getPlayerPosition();
    const tierMult = JET_SPECIAL_TIER_MULT[jetId] ?? 1.0;

    switch (jetId) {
      case 'vanguard': {
        this.supernovaGroup.visible = true;
        this.supernovaGroup.position.set(p.x, p.y, p.z - 0.6);
        this.novaDetonated = false;
        this.novaSmokeAccum = 0;
        for (const m of this.supernovaBeamMats) m.uniforms.uIntensity.value = 0.0;
        this.supernovaCore.scale.setScalar(0.28);
        this.supernovaCoreMat.uniforms.uIntensity.value = 0.65;
        this.supernovaCorona.scale.setScalar(2.4);
        this.supernovaCoronaMat.opacity = 0.5;
        this.cb.addCameraShake(0.22);
        this.cb.spawnEmberPuff?.(p.x, p.y, p.z - 0.8, 14, 0xffd27a, 8, 0.5);
        this.cb.triggerDynamicLight?.(p.x, p.y, p.z - 1.2, 0xffa838, 12);
        break;
      }
      case 'phantom': {
        this.shadowGroup.visible = true;
        this.fxEmberAccum = 0;
        this.shadowCloneMat.uniforms.uIntensity.value = 0.95;
        this.cb.setPlayerGhostOpacity(true);
        this.cb.clearAllEnemyProjectiles();
        this.cb.addCameraShake(0.32);
        this.cb.spawnFlashBurst?.(p.x, p.y, p.z, 3.6, 0x38bdf8, 0.24, true);
        this.cb.spawnSmokeBurst?.(p.x, p.y, p.z, 6, 4.5, 0.9, 3.0, 0.85);
        this.cb.spawnEmberPuff?.(p.x, p.y, p.z, 18, 0x7dd3fc, 16, 0.65);
        this.cb.triggerDynamicLight?.(p.x, p.y, p.z - 0.5, 0x38bdf8, 16);
        break;
      }
      case 'valkyrie': {
        this.orbitalGroup.visible = true;
        this.cb.addCameraShake(0.55);
        this.cb.clearAllEnemyProjectiles();
        this.cb.spawnFlashBurst?.(p.x, p.y + 4, p.z - 4, 4.5, 0xfb7185, 0.25, true);
        this.cb.triggerDynamicLight?.(p.x, p.y + 2, p.z - 2, 0xf97316, 18);
        // Immediate opening rain of 18 orbital missiles
        const enemies = this.cb.getEnemies();
        for (let k = 0; k < 18; k++) {
          const target = enemies.length > 0 ? enemies[k % enemies.length] : null;
          const ox = (k - 8.5) * 2.1;
          this.cb.spawnBolt(
            p.x + ox * 0.45,
            p.y + 8.5 + (k % 3) * 1.4,
            p.z - 2 - (k % 4) * 1.6,
            ox * 0.35,
            -8,
            -105,
            6.5 * baseDamageMult * tierMult,
            true,
            k % 2 === 0 ? 0xfb7185 : 0xfbbf24,
            1.65,
            true,
            target ? target.id : null
          );
        }
        // Schedule first sky beams immediately
        this.spawnSkyBeamWave();
        break;
      }
      case 'chrono': {
        this.timeGroup.visible = true;
        this.fxEmberAccum = 0;
        this.timeOuterRing.scale.setScalar(0.15);
        this.timeFieldMat.uniforms.uIntensity.value = 0.9;
        this.cb.addCameraShake(0.38);
        this.cb.spawnFlashBurst?.(p.x, p.y, p.z - 8, 5.2, 0x34d399, 0.28, true);
        this.cb.spawnEmberPuff?.(p.x, p.y, p.z - 8, 20, 0x6ee7b7, 18, 0.72);
        this.cb.triggerDynamicLight?.(p.x, p.y, p.z - 8, 0x34d399, 18);
        break;
      }
      case 'cyber_kitsune': {
        this.foxGroup.visible = true;
        this.fxEmberAccum = 0;
        this.foxOrigX = p.x;
        this.foxOrigY = p.y;
        this.foxOrigZ = p.z;
        this.foxX = p.x;
        this.foxY = p.y;
        this.foxZ = p.z;
        this.foxTargetIdx = 0;
        this.cb.setPlayerVisualHidden(true);
        this.cb.clearAllEnemyProjectiles();
        this.cb.addCameraShake(0.38);
        this.cb.spawnFlashBurst?.(p.x, p.y, p.z, 3.8, 0xff2e93, 0.24, true);
        this.cb.spawnSmokeBurst?.(p.x, p.y, p.z, 7, 5.0, 0.9, 3.2, 0.9);
        this.cb.spawnEmberPuff?.(p.x, p.y, p.z, 22, 0xfb923c, 18, 0.65);
        break;
      }
      case 'ronin_x': {
        this.railGroup.visible = true;
        this.railFired = false;
        this.railSmokeAccum = 0;
        this.railCoreBeam.visible = false;
        this.railOuterBeam.visible = false;
        for (const m of this.railBeamMats) m.uniforms.uIntensity.value = 0.0;
        for (const r of this.railShockRings) r.visible = false;
        this.railChargeOrb.visible = true;
        this.railChargeOrb.scale.setScalar(0.25);
        this.railCorona.scale.setScalar(3.5);
        this.cb.addCameraShake(0.35);
        this.cb.spawnEmberPuff?.(p.x, p.y, p.z - 2.5, 14, 0xd9f99d, 10, 0.48);
        this.cb.triggerDynamicLight?.(p.x, p.y, p.z - 2.5, 0xa3e635, 14);
        break;
      }
      case 'netrunner': {
        this.hackGroup.visible = true;
        this.fxEmberAccum = 0;
        this.hackDome.scale.setScalar(0.5);
        this.hackDomeMat.uniforms.uIntensity.value = 1.0;
        this.cb.clearAllEnemyProjectiles();
        this.cb.setEnemiesMindHacked(this.duration);
        this.cb.addCameraShake(0.35);
        this.cb.spawnFlashBurst?.(p.x, p.y, p.z, 4.6, 0x22d3ee, 0.24, true);
        this.cb.spawnEmberPuff?.(p.x, p.y, p.z, 22, 0xe879f9, 20, 0.68);
        this.cb.triggerDynamicLight?.(p.x, p.y, p.z, 0x22d3ee, 18);
        // Immediate hack pulse damage on all active enemies
        for (const e of this.cb.getEnemies()) {
          this.applyCappedDamage(e, (e.isBoss ? e.maxHp * 0.1 : 12) * tierMult, e.x, e.y, e.z);
        }
        break;
      }
      case 'shogun_mk9': {
        this.dragonGroup.visible = true;
        this.dragonAge = 0;
        this.fxEmberAccum = 0;
        for (let i = 0; i < this.dragonTrailX.length; i++) {
          this.dragonTrailX[i] = p.x;
          this.dragonTrailY[i] = p.y;
          this.dragonTrailZ[i] = p.z - i * 0.8;
        }
        this.cb.clearAllEnemyProjectiles();
        this.cb.addCameraShake(0.48);
        this.cb.spawnFlashBurst?.(p.x, p.y, p.z, 4.4, 0xfbbf24, 0.26, true);
        this.cb.spawnSmokeBurst?.(p.x, p.y, p.z, 8, 5.2, 1.0, 3.4, 0.95);
        this.cb.spawnEmberPuff?.(p.x, p.y, p.z, 24, 0xfde047, 22, 0.78);
        this.cb.triggerDynamicLight?.(p.x, p.y, p.z, 0xfbbf24, 20);
        break;
      }
    }
  }

  private spawnSkyBeamWave(): void {
    const enemies = this.cb.getEnemies();
    for (let i = 0; i < this.skyBeams.length; i++) {
      const b = this.skyBeams[i];
      if (b.active) continue;
      let tx: number;
      let tz: number;
      if (i < enemies.length) {
        tx = enemies[i].x;
        tz = enemies[i].z;
      } else {
        tx = (Math.random() - 0.5) * 28;
        tz = -18 - Math.random() * 44;
      }
      b.active = true;
      b.struck = false;
      b.maxTimer = 0.85;
      b.timer = b.maxTimer;
      b.x = tx;
      b.z = tz;
      b.mesh.position.set(tx, 10, tz);
      b.mesh.visible = true;
    }
  }

  public update(dt: number, baseDamageMult: number, playerBoundsX: number): void {
    if (!this.activeJet || this.timer <= 0) {
      if (this.activeJet !== null) this.clear();
      return;
    }

    this.timer = Math.max(0, this.timer - dt);
    const elapsed = this.duration - this.timer;
    const p = this.cb.getPlayerPosition();
    const tierMult = JET_SPECIAL_TIER_MULT[this.activeJet] ?? 1.0;

    switch (this.activeJet) {
      case 'vanguard': {
        this.novaTimeUniform.value = elapsed;
        this.supernovaGroup.position.set(p.x, p.y, p.z - 0.6);

        const buildupEnd = 0.55;
        const fadeStart = Math.max(buildupEnd + 0.5, this.duration - 0.72);
        const qScale = this.quality === 'high' ? 1.0 : this.quality === 'medium' ? 0.65 : 0.35;

        let beamPower = 0;
        if (elapsed < buildupEnd) {
          // Phase 1: Gathering energy build-up (core swells, corona flickers inward)
          const k = elapsed / buildupEnd;
          const easeIn = k * k;
          this.supernovaCore.scale.setScalar(0.3 + easeIn * 1.15 + Math.sin(elapsed * 42) * 0.08 * k);
          this.supernovaCoreMat.uniforms.uIntensity.value = 0.6 + easeIn * 0.75;
          this.supernovaCorona.scale.setScalar(2.0 + easeIn * 6.8 + Math.sin(elapsed * 34) * 0.5 * k);
          this.supernovaCoronaMat.opacity = 0.38 + easeIn * 0.55;
          beamPower = easeIn * 0.14;
          if (Math.random() < 0.45 * qScale) {
            this.cb.spawnEmberPuff?.(p.x, p.y, p.z - 0.8, 2, 0xffd27a, 10, 0.35);
          }
          this.cb.triggerDynamicLight?.(p.x, p.y, p.z - 1.0, 0xffaa3a, 10 + easeIn * 14);
        } else if (elapsed < fadeStart) {
          // Phase 2: Full detonation & sweeping turbulent plasma lances
          if (!this.novaDetonated) {
            this.novaDetonated = true;
            this.cb.addCameraShake(0.62);
            this.cb.spawnFlashBurst?.(p.x, p.y, p.z - 1.4, 4.4, 0xffa838, 0.24, true);
            this.cb.spawnSmokeBurst?.(p.x, p.y, p.z - 1.0, Math.max(2, Math.round(9 * qScale)), 5.8, 1.1, 3.8, 1.05);
            this.cb.spawnEmberPuff?.(p.x, p.y, p.z - 1.0, Math.max(4, Math.round(24 * qScale)), 0xffdf9e, 26, 0.78);
          }
          const igniteT = Math.min(1, (elapsed - buildupEnd) / 0.25);
          beamPower = THREE.MathUtils.lerp(0.18, 1.0, 1 - Math.pow(1 - igniteT, 3));
          this.supernovaCore.scale.setScalar(1.22 + Math.sin(elapsed * 30) * 0.18);
          this.supernovaCoreMat.uniforms.uIntensity.value = 1.15;
          this.supernovaCorona.scale.setScalar(8.6 + Math.sin(elapsed * 26) * 1.1);
          this.supernovaCoronaMat.opacity = 0.82 + Math.sin(elapsed * 38) * 0.1;
          this.cb.triggerDynamicLight?.(p.x, p.y, p.z - 2.0, 0xff9b35, 16 + Math.sin(elapsed * 32) * 3);
        } else {
          // Phase 3: Asymmetric pinch-out dissipation leaving smoke & embers
          const fadeK = Math.max(0, (this.duration - elapsed) / Math.max(0.01, this.duration - fadeStart));
          beamPower = Math.pow(fadeK, 1.65) * (0.8 + Math.sin(elapsed * 48) * 0.2);
          this.supernovaCore.scale.setScalar(0.25 + fadeK * 1.0);
          this.supernovaCoreMat.uniforms.uIntensity.value = fadeK * 1.0;
          this.supernovaCorona.scale.setScalar(2.4 + fadeK * 6.0);
          this.supernovaCoronaMat.opacity = fadeK * 0.75;
        }

        const baseSweep = elapsed * 1.45;
        for (let i = 0; i < 6; i++) {
          const beam = this.supernovaBeams[i];
          const angle = ((i - 2.5) / 2.5) * 0.95 + Math.sin(baseSweep + i * 1.05) * 0.65;
          beam.rotation.y = angle;
          beam.rotation.x = Math.sin(elapsed * 3.1 + i * 1.2) * 0.14;
          const widthPulse = (0.86 + Math.sin(elapsed * 30 + i * 1.3) * 0.18) * (0.35 + beamPower * 0.72);
          beam.scale.set(widthPulse, widthPulse, 0.35 + Math.min(1, beamPower * 1.4) * 0.65);
        }
        for (const m of this.supernovaBeamMats) {
          m.uniforms.uIntensity.value = beamPower;
        }

        // Lingering smoke & hot embers drifting from the emitter core
        this.novaSmokeAccum += dt;
        if (this.novaSmokeAccum >= (this.quality === 'low' ? 0.18 : 0.085)) {
          this.novaSmokeAccum = 0;
          this.cb.spawnSmokeBurst?.(p.x, p.y, p.z - 1.0, Math.max(1, Math.round(2 * qScale)), 3.2, 0.8, 2.7, 0.85);
          this.cb.spawnEmberPuff?.(p.x, p.y, p.z - 1.2, Math.max(1, Math.round(4 * qScale)), 0xffcb78, 16, 0.58);
        }

        // Clear projectiles swept & damage enemies every 0.12s (unchanged balance & boss cap!)
        this.tickAccum += dt;
        if (this.tickAccum >= 0.12) {
          this.tickAccum = 0;
          this.cb.clearAllEnemyProjectiles();
          const enemies = this.cb.getEnemies();
          for (const e of enemies) {
            const dmg = (e.isBoss ? e.maxHp * 0.012 : 16 * baseDamageMult) * tierMult;
            this.applyCappedDamage(e, dmg, e.x, e.y, e.z);
          }
          if (elapsed >= buildupEnd && elapsed < fadeStart) {
            this.cb.addCameraShake(0.08);
          }
        }
        break;
      }

      case 'phantom': {
        this.novaTimeUniform.value = elapsed;
        const qScale = this.quality === 'high' ? 1.0 : this.quality === 'medium' ? 0.65 : 0.35;
        const fadeOut = Math.min(1, this.timer / 0.55);
        this.shadowCloneMat.uniforms.uIntensity.value = fadeOut * (0.85 + Math.sin(elapsed * 18) * 0.15);
        this.tickAccum += dt;
        this.secondaryAccum += dt;
        this.fxEmberAccum += dt;
        // 4 sculpted holographic stealth clones orbiting in shifting V/diamond formations
        for (let i = 0; i < 4; i++) {
          const c = this.shadowClones[i];
          const side = i % 2 === 0 ? -1 : 1;
          const rank = i < 2 ? 1 : 2;
          const targetX = THREE.MathUtils.clamp(
            p.x + side * (rank * 3.2 + Math.sin(elapsed * 3.5 + i) * 1.1),
            -playerBoundsX,
            playerBoundsX
          );
          const targetY = p.y + (rank === 1 ? 0.9 : -0.6) + Math.cos(elapsed * 4.2 + i) * 0.6;
          const targetZ = p.z - (rank === 1 ? 1.5 : 3.2);
          c.position.x = THREE.MathUtils.damp(c.position.x, targetX, 10, dt);
          c.position.y = THREE.MathUtils.damp(c.position.y, targetY, 10, dt);
          c.position.z = THREE.MathUtils.damp(c.position.z, targetZ, 10, dt);
          c.rotation.z = side * Math.sin(elapsed * 4 + i) * 0.25;
        }
        if (this.fxEmberAccum >= (this.quality === 'low' ? 0.22 : 0.1)) {
          this.fxEmberAccum = 0;
          const c = this.shadowClones[Math.floor(elapsed * 10) % 4];
          this.cb.spawnEmberPuff?.(c.position.x, c.position.y, c.position.z + 1.1, Math.max(1, Math.round(2 * qScale)), 0x7dd3fc, 7, 0.45);
        }
        if (this.tickAccum >= 0.2) {
          this.tickAccum = 0;
          const enemies = this.cb.getEnemies();
          for (let i = 0; i < 4; i++) {
            const c = this.shadowClones[i];
            const tgt = enemies.length > 0 ? enemies[i % enemies.length] : null;
            this.cb.spawnBolt(
              c.position.x,
              c.position.y,
              c.position.z - 1.2,
              tgt ? (tgt.x - c.position.x) * 1.2 : 0,
              0,
              -125,
              2.6 * baseDamageMult * tierMult,
              true,
              0x38bdf8,
              1.35,
              false,
              tgt ? tgt.id : null
            );
          }
        }
        // Subtle direct ghost slash damage on bosses/enemies capped at 25%
        if (this.secondaryAccum >= 0.25) {
          this.secondaryAccum = 0;
          const enemies = this.cb.getEnemies();
          for (const e of enemies) {
            if (e.isBoss) {
              this.applyCappedDamage(e, e.maxHp * 0.012, e.x, e.y, e.z);
            }
          }
        }
        break;
      }

      case 'valkyrie': {
        this.novaTimeUniform.value = elapsed;
        const qScale = this.quality === 'high' ? 1.0 : this.quality === 'medium' ? 0.65 : 0.35;
        this.tickAccum += dt;
        this.secondaryAccum += dt;
        // Animate shader-driven plasma sky beams slamming down with flash, smoke & embers
        for (const b of this.skyBeams) {
          if (!b.active) continue;
          b.timer -= dt;
          const prog = 1 - Math.max(0, b.timer / b.maxTimer);
          const scaleXZ = prog < 0.2 ? prog / 0.2 : Math.max(0.05, 1 - (prog - 0.2) / 0.8);
          b.mesh.scale.set(scaleXZ, 1, scaleXZ);
          b.ring.scale.setScalar(0.85 + prog * 3.8);
          if (!b.struck && prog >= 0.18) {
            b.struck = true;
            this.cb.spawnFlashBurst?.(b.x, 0, b.z, 3.8, 0xfb7185, 0.22, true);
            this.cb.spawnSmokeBurst?.(b.x, 0, b.z, Math.max(1, Math.round(5 * qScale)), 5.0, 1.1, 3.6, 1.05);
            this.cb.spawnEmberPuff?.(b.x, 0, b.z, Math.max(2, Math.round(12 * qScale)), 0xffcf70, 20, 0.72);
            this.cb.triggerDynamicLight?.(b.x, 1.5, b.z, 0xf97316, 18);
            this.cb.addCameraShake(0.22);
            const enemies = this.cb.getEnemies();
            for (const e of enemies) {
              if (!e.isBoss && Math.hypot(e.x - b.x, e.z - b.z) < 11) {
                this.applyCappedDamage(e, e.maxHp + 50, e.x, e.y, e.z);
              } else if (e.isBoss) {
                this.applyCappedDamage(e, e.maxHp * 0.06, e.x, e.y, e.z);
              }
            }
          }
          if (b.timer <= 0) {
            b.active = false;
            b.mesh.visible = false;
          }
        }
        if (this.tickAccum >= 0.95) {
          this.tickAccum = 0;
          this.spawnSkyBeamWave();
        }
        if (this.secondaryAccum >= 0.35) {
          this.secondaryAccum = 0;
          const enemies = this.cb.getEnemies();
          for (let k = 0; k < 5; k++) {
            const tgt = enemies.length > 0 ? enemies[k % enemies.length] : null;
            this.cb.spawnBolt(
              (Math.random() - 0.5) * 24,
              10,
              -8 - Math.random() * 14,
              0,
              -12,
              -95,
              8 * baseDamageMult * tierMult,
              true,
              0xfbbf24,
              1.6,
              true,
              tgt ? tgt.id : null
            );
          }
          // Guarantee all normal enemies get wiped across the barrage
          if (this.timer < this.duration * 0.45) {
            for (const e of enemies) {
              if (!e.isBoss) {
                this.applyCappedDamage(e, e.maxHp + 20, e.x, e.y, e.z);
              }
            }
          }
        }
        break;
      }

      case 'chrono': {
        this.novaTimeUniform.value = elapsed;
        const qScale = this.quality === 'high' ? 1.0 : this.quality === 'medium' ? 0.65 : 0.35;
        const fadeOut = Math.min(1, this.timer / 0.55);
        const s = THREE.MathUtils.damp(this.timeOuterRing.scale.x, 1.15, 7, dt);
        this.timeOuterRing.scale.setScalar(s);
        this.timeOuterRing.rotation.z = elapsed * 0.14;
        this.timeHandLong.rotation.z = -Math.sin(elapsed * 0.5) * 0.06; // frozen ticking feel
        this.timeHandShort.rotation.z = 0.65;
        this.timeFieldMat.uniforms.uIntensity.value = fadeOut * 0.72;
        this.fxEmberAccum += dt;
        if (this.fxEmberAccum >= (this.quality === 'low' ? 0.25 : 0.12)) {
          this.fxEmberAccum = 0;
          this.cb.spawnEmberPuff?.(
            (Math.random() - 0.5) * 14,
            (Math.random() - 0.5) * 6,
            -24 + (Math.random() - 0.5) * 6,
            Math.max(1, Math.round(2 * qScale)),
            0x6ee7b7,
            3,
            0.75
          );
        }
        break;
      }

      case 'cyber_kitsune': {
        this.novaTimeUniform.value = elapsed;
        const qScale = this.quality === 'high' ? 1.0 : this.quality === 'medium' ? 0.65 : 0.35;
        const enemies = this.cb.getEnemies();
        this.tickAccum += dt;
        this.fxEmberAccum += dt;
        if (this.foxSlashTimer > 0) {
          this.foxSlashTimer -= dt;
          this.foxSlashArc.visible = true;
          const tK = Math.max(0, this.foxSlashTimer / 0.24);
          this.foxSlashArc.scale.setScalar(1.0 + (1 - tK) * 1.45);
          this.foxSlashArc.rotation.z += dt * 15;
          this.foxSlashMat.uniforms.uIntensity.value = tK * 1.15;
        } else {
          this.foxSlashArc.visible = false;
        }
        // Rapidly dash between enemies slicing them
        let tx = Math.sin(elapsed * 6.5) * 9.5;
        let ty = Math.cos(elapsed * 4.8) * 3.2;
        let tz = -22 + Math.sin(elapsed * 3.5) * 14;
        if (enemies.length > 0) {
          const target = enemies[this.foxTargetIdx % enemies.length];
          tx = target.x;
          ty = target.y;
          tz = target.z + 1.2;
          if (this.tickAccum >= 0.22) {
            this.tickAccum = 0;
            this.foxTargetIdx++;
            this.foxSlashArc.position.set(target.x, target.y, target.z);
            this.foxSlashTimer = 0.24;
            const dmg = (target.isBoss ? target.maxHp * 0.045 : 32 * baseDamageMult) * tierMult;
            this.applyCappedDamage(target, dmg, target.x, target.y, target.z);
            this.cb.spawnFlashBurst?.(target.x, target.y, target.z, 2.8, 0xff2e93, 0.18, true);
            this.cb.spawnEmberPuff?.(target.x, target.y, target.z, Math.max(2, Math.round(10 * qScale)), 0xff8c42, 18, 0.56);
            this.cb.triggerDynamicLight?.(target.x, target.y, target.z, 0xff2e93, 14);
            this.cb.addCameraShake(0.14);
          }
        }
        this.foxX = THREE.MathUtils.damp(this.foxX, tx, 18, dt);
        this.foxY = THREE.MathUtils.damp(this.foxY, ty, 18, dt);
        this.foxZ = THREE.MathUtils.damp(this.foxZ, tz, 18, dt);
        this.foxGroup.position.set(this.foxX, this.foxY, this.foxZ);
        this.foxGroup.rotation.z = THREE.MathUtils.clamp((tx - this.foxX) * -0.18, -0.75, 0.75);
        this.cb.setPlayerPositionOverride(this.foxX, this.foxY, Math.min(0, this.foxZ * 0.15));
        if (this.fxEmberAccum >= (this.quality === 'low' ? 0.14 : 0.055)) {
          this.fxEmberAccum = 0;
          this.cb.spawnEmberPuff?.(this.foxX, this.foxY, this.foxZ + 1.4, Math.max(1, Math.round(3 * qScale)), 0xf97316, 10, 0.48);
          this.cb.spawnSmokeBurst?.(this.foxX, this.foxY, this.foxZ + 1.8, 1, 2.5, 0.65, 2.1, 0.7);
        }
        for (let t = 0; t < this.foxTails.length; t++) {
          const frac = (t - 4) / 4;
          this.foxTails[t].rotation.z = -frac * 0.88 + Math.sin(elapsed * 18 + t * 0.9) * 0.24;
        }
        this.cb.clearEnemyProjectilesNear(this.foxX, this.foxY, this.foxZ, 8);
        break;
      }

      case 'ronin_x': {
        this.novaTimeUniform.value = elapsed;
        this.railGroup.position.set(p.x, p.y, p.z);
        const qScale = this.quality === 'high' ? 1.0 : this.quality === 'medium' ? 0.65 : 0.35;
        const chargeEnd = 0.38;
        const fadeStart = Math.max(chargeEnd + 0.45, this.duration - 0.62);

        if (elapsed < chargeEnd) {
          // Phase 1: Gathering railgun capacitor charge-up
          const cProg = elapsed / chargeEnd;
          this.railChargeOrb.visible = true;
          this.railChargeOrb.scale.setScalar(0.32 + cProg * cProg * 1.45);
          this.railChargeMat.uniforms.uIntensity.value = 0.65 + cProg * 0.8;
          this.railCorona.scale.setScalar(3.2 + cProg * 6.8);
          this.railCoreBeam.visible = false;
          this.railOuterBeam.visible = false;
          if (Math.random() < 0.55 * qScale) {
            this.cb.spawnEmberPuff?.(p.x, p.y, p.z - 2.5, 2, 0xd9f99d, 10, 0.35);
          }
          this.cb.triggerDynamicLight?.(p.x, p.y, p.z - 2.5, 0xa3e635, 10 + cProg * 16);
        } else {
          if (!this.railFired) {
            this.railFired = true;
            this.cb.addCameraShake(0.66);
            this.cb.spawnFlashBurst?.(p.x, p.y, p.z - 3.0, 5.2, 0xa3e635, 0.26, true);
            this.cb.spawnSmokeBurst?.(p.x, p.y, p.z - 2.6, Math.max(2, Math.round(9 * qScale)), 5.8, 1.2, 4.0, 1.05);
            this.cb.spawnEmberPuff?.(p.x, p.y, p.z - 2.6, Math.max(4, Math.round(24 * qScale)), 0xecfccb, 26, 0.72);
          }
          const power =
            elapsed < fadeStart
              ? Math.min(1.0, (elapsed - chargeEnd) / 0.18)
              : Math.max(0, (this.duration - elapsed) / Math.max(0.01, this.duration - fadeStart));
          this.railChargeOrb.scale.setScalar(0.5 + power * (1.1 + Math.sin(elapsed * 32) * 0.2));
          this.railChargeMat.uniforms.uIntensity.value = power * 1.15;
          this.railCorona.scale.setScalar(3.5 + power * 6.5);
          this.railCoreBeam.visible = power > 0.04;
          this.railOuterBeam.visible = power > 0.04;
          for (const m of this.railBeamMats) m.uniforms.uIntensity.value = power;
          const beamPulse = (0.85 + Math.sin(elapsed * 38) * 0.16) * (0.4 + power * 0.65);
          this.railCoreBeam.scale.set(beamPulse, beamPulse, 1);
          this.railOuterBeam.scale.set(beamPulse * 1.18, beamPulse * 1.18, 1);
          for (let i = 0; i < this.railShockRings.length; i++) {
            const ring = this.railShockRings[i];
            ring.visible = power > 0.1;
            const zProg = (elapsed * 2.4 + i * 0.2) % 1;
            ring.position.set(0, 0, -4 - zProg * 95);
            ring.scale.setScalar(0.65 + zProg * 1.15);
            ring.rotation.z = elapsed * 2.0 + i * 1.2;
          }
          this.railSmokeAccum += dt;
          if (this.railSmokeAccum >= (this.quality === 'low' ? 0.18 : 0.085)) {
            this.railSmokeAccum = 0;
            this.cb.spawnSmokeBurst?.(p.x, p.y, p.z - 2.6, Math.max(1, Math.round(2 * qScale)), 3.2, 0.85, 2.8, 0.85);
            this.cb.spawnEmberPuff?.(p.x, p.y, p.z - 2.8, Math.max(1, Math.round(4 * qScale)), 0xd9f99d, 18, 0.52);
          }
          this.cb.triggerDynamicLight?.(p.x, p.y, p.z - 3.0, 0xa3e635, 16 * power);

          this.tickAccum += dt;
          if (this.tickAccum >= 0.08) {
            this.tickAccum = 0;
            this.cb.clearEnemyProjectilesNear(p.x, p.y, -40, 12);
            const enemies = this.cb.getEnemies();
            for (const e of enemies) {
              // Massive beam erases anything aligned with the corridor around the ship
              if (Math.abs(e.x - p.x) <= e.radius + 6.2) {
                const dmg = (e.isBoss ? e.maxHp * 0.022 : 42 * baseDamageMult) * tierMult;
                this.applyCappedDamage(e, dmg, e.x, e.y, e.z);
                this.cb.spawnEmberPuff?.(e.x, e.y, e.z, Math.max(1, Math.round(5 * qScale)), 0xd9f99d, 18, 0.45);
              }
            }
            if (elapsed < fadeStart) {
              this.cb.addCameraShake(0.1);
            }
          }
        }
        break;
      }

      case 'netrunner': {
        this.novaTimeUniform.value = elapsed;
        this.hackGroup.position.set(p.x, p.y, p.z);
        const expand = Math.min(48, 1 + elapsed * 38);
        this.hackDome.scale.setScalar(expand);
        this.hackDome.rotation.y += dt * 1.4;
        this.hackDomeMat.uniforms.uIntensity.value = Math.max(0.08, 0.85 - elapsed * 0.16);
        for (let i = 0; i < this.hackRings.length; i++) {
          const r = this.hackRings[i];
          r.rotation.x = elapsed * (1.5 + i * 0.45);
          r.rotation.y = elapsed * (1.2 - i * 0.3);
        }
        break;
      }

      case 'shogun_mk9': {
        this.novaTimeUniform.value = elapsed;
        const qScale = this.quality === 'high' ? 1.0 : this.quality === 'medium' ? 0.65 : 0.35;
        const fadeOut = Math.min(1, this.timer / 0.6);
        this.dragonAge += dt;
        const t = this.dragonAge;
        const headX = Math.sin(t * 2.5) * 14.5;
        const headY = Math.cos(t * 3.1) * 4.2 + 0.6;
        const headZ = -26 + Math.sin(t * 1.75) * 20;
        for (let i = this.dragonTrailX.length - 1; i > 0; i--) {
          this.dragonTrailX[i] = THREE.MathUtils.lerp(this.dragonTrailX[i], this.dragonTrailX[i - 1], Math.min(1, dt * 18));
          this.dragonTrailY[i] = THREE.MathUtils.lerp(this.dragonTrailY[i], this.dragonTrailY[i - 1], Math.min(1, dt * 18));
          this.dragonTrailZ[i] = THREE.MathUtils.lerp(this.dragonTrailZ[i], this.dragonTrailZ[i - 1], Math.min(1, dt * 18));
        }
        this.dragonTrailX[0] = headX;
        this.dragonTrailY[0] = headY;
        this.dragonTrailZ[0] = headZ;
        for (let i = 0; i < this.dragonSegments.length; i++) {
          const seg = this.dragonSegments[i];
          seg.position.set(this.dragonTrailX[i], this.dragonTrailY[i], this.dragonTrailZ[i]);
          if (i > 0) {
            seg.lookAt(this.dragonTrailX[i - 1], this.dragonTrailY[i - 1], this.dragonTrailZ[i - 1]);
          } else {
            seg.rotation.y = Math.cos(t * 2.5) * 0.9;
            seg.rotation.z = Math.sin(t * 3.1) * 0.4;
          }
        }
        this.dragonShieldRing.position.set(p.x, p.y, p.z);
        this.dragonShieldRing.rotation.z += dt * 4.8;
        this.dragonShieldRing.rotation.x = Math.sin(t * 2.8) * 0.35;
        this.dragonShieldAura.position.set(p.x, p.y, p.z);
        this.dragonShieldMat.uniforms.uIntensity.value = fadeOut * 0.65;
        this.dragonHeadCorona.material.opacity = fadeOut * 0.85;

        this.fxEmberAccum += dt;
        if (this.fxEmberAccum >= (this.quality === 'low' ? 0.16 : 0.065)) {
          this.fxEmberAccum = 0;
          this.cb.spawnEmberPuff?.(headX, headY, headZ, Math.max(1, Math.round(3 * qScale)), 0xfbbf24, 14, 0.58);
          this.cb.spawnSmokeBurst?.(headX, headY, headZ + 0.8, 1, 3.0, 0.8, 2.5, 0.82);
        }

        this.tickAccum += dt;
        if (this.tickAccum >= 0.14) {
          this.tickAccum = 0;
          this.cb.clearAllEnemyProjectiles();
          const enemies = this.cb.getEnemies();
          for (const e of enemies) {
            const dHead = Math.hypot(e.x - headX, e.y - headY, e.z - headZ);
            if (dHead < 13.5 || !e.isBoss) {
              const dmg = (e.isBoss ? e.maxHp * 0.015 : 22 * baseDamageMult) * tierMult;
              this.applyCappedDamage(e, dmg, e.x, e.y, e.z);
            }
          }
        }
        break;
      }
    }

    if (this.timer <= 0) {
      if (this.activeJet === 'cyber_kitsune') {
        this.cb.setPlayerPositionOverride(this.foxOrigX, this.foxOrigY, 0);
      }
      this.clear();
    }
  }

  public setQuality(quality: 'low' | 'medium' | 'high'): void {
    this.quality = quality;
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.group);
    for (const g of this.disposedGeos) g.dispose();
    for (const m of this.disposedMats) m.dispose();
    this.supernovaCoronaTex?.dispose();
    this.softRingTex?.dispose();
  }
}
