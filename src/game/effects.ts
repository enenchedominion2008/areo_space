import * as THREE from 'three';
import type { ResolvedGraphicsQuality } from './graphics';

const _v1 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _velDir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _white = new THREE.Color(1, 1, 1);

interface FireParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  startSize: number;
  endSize: number;
  rot: number;
  rotSpeed: number;
  hot: boolean;
  baseColor: THREE.Color;
  tint: THREE.Color;
  peakAlpha: number;
}

interface SmokeParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  startSize: number;
  endSize: number;
  rot: number;
  rotSpeed: number;
  baseGray: number;
  peakAlpha: number;
}

interface SparkParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  length: number;
  width: number;
  color: THREE.Color;
}

interface DebrisParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  life: number;
  maxLife: number;
  sx: number;
  sy: number;
  sz: number;
  color: THREE.Color;
}

interface ShockwaveRing {
  active: boolean;
  x: number;
  y: number;
  z: number;
  life: number;
  maxLife: number;
  startSize: number;
  endSize: number;
  color: THREE.Color;
}

// Deterministic hash noise for procedural puff textures
function hash2(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += smoothNoise(x * freq, y * freq, seed + i * 17.3) * amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return sum;
}

function createFirePuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const nx = (px / (size - 1)) * 2 - 1;
      const ny = (py / (size - 1)) * 2 - 1;
      const dist = Math.hypot(nx, ny);
      const n = fbm2(nx * 2.6 + 5.1, ny * 2.6 + 2.7, 11.4, 4);
      const warped = dist + (n - 0.5) * 0.42;
      const core = Math.max(0, 1 - warped / 0.88);
      const alpha = Math.pow(core, 1.55);
      // Brightness pushes hot core white while outer wisps stay rich flame gradient
      const lum = Math.min(1, Math.pow(core, 0.72) * 1.15);
      const idx = (py * size + px) * 4;
      data[idx] = Math.round(lum * 255);
      data[idx + 1] = Math.round(Math.pow(lum, 1.3) * 245);
      data[idx + 2] = Math.round(Math.pow(lum, 2.2) * 215);
      data[idx + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSmokePuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const nx = (px / (size - 1)) * 2 - 1;
      const ny = (py / (size - 1)) * 2 - 1;
      const dist = Math.hypot(nx, ny);
      const n1 = fbm2(nx * 2.4 + 3.2, ny * 2.4 + 8.1, 29.7, 4);
      const n2 = fbm2(nx * 4.8 + 1.5, ny * 4.8 + 4.9, 53.2, 3);
      const radial = Math.max(0, 1 - (dist + (n1 - 0.5) * 0.48) / 0.94);
      const alpha = Math.pow(radial, 1.6) * (0.68 + n2 * 0.38);
      // Soft top-lit billowing volume shading
      const light = Math.max(0.28, Math.min(1.0, 0.56 - ny * 0.25 + (n2 - 0.45) * 0.52));
      const v = Math.round(light * 255);
      const idx = (py * size + px) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = Math.min(255, Math.round(v * 1.03));
      data[idx + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSparkTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 16;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.35, 'rgba(255,210,130,0.45)');
  grad.addColorStop(0.78, 'rgba(255,248,225,0.95)');
  grad.addColorStop(0.92, 'rgba(255,255,255,1)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Taper vertically so spark feels like a razor-thin incandescent streak
  ctx.globalCompositeOperation = 'destination-in';
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
  vGrad.addColorStop(0.5, 'rgba(255,255,255,1)');
  vGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createShockwaveTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const nx = (px / (size - 1)) * 2 - 1;
      const ny = (py / (size - 1)) * 2 - 1;
      const dist = Math.hypot(nx, ny);
      const n1 = fbm2(nx * 3.1 + 2.4, ny * 3.1 + 6.7, 71.3, 4);
      const n2 = fbm2(nx * 6.4 + 4.1, ny * 6.4 + 1.9, 93.1, 3);
      const warp = dist + (n1 - 0.5) * 0.14;
      // Soft turbulent condensation wave instead of a crisp hard flat ring
      const outerWave = Math.exp(-Math.pow((warp - 0.72) / 0.14, 2)) * (0.55 + n2 * 0.55);
      const innerWash = Math.max(0, 1 - Math.abs(warp - 0.55) / 0.34) * (0.16 + n1 * 0.18);
      const edgeMask = Math.max(0, Math.min(1, (0.98 - dist) / 0.12));
      const alpha = Math.min(1, (outerWave + innerWash) * edgeMask);
      const idx = (py * size + px) * 4;
      data[idx] = 255;
      data[idx + 1] = Math.round(234 + n2 * 18);
      data[idx + 2] = Math.round(198 + n1 * 32);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createInstancedSpriteMaterial(
  map: THREE.Texture,
  blending: THREE.Blending
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
    },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vUv = uv;
        vColor = instanceColor;
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        float alpha = tex.a * vAlpha;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(tex.rgb * vColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending,
    toneMapped: true,
  });
}

function createDebrisGeometry(): THREE.BufferGeometry {
  const geo = new THREE.OctahedronGeometry(0.24, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Flatten and asymmetrically facet into realistic torn hull plating shard
    pos.setXYZ(i, x * 1.45 + Math.sin(y * 9) * 0.04, y * 0.34, z * 0.92 + Math.cos(x * 7) * 0.04);
  }
  geo.computeVertexNormals();
  return geo;
}

function isWarmColor(hexColor: number): boolean {
  _color.setHex(hexColor);
  return _color.r >= _color.b * 1.15 && _color.r > 0.35;
}

/**
 * Create a thin, softly feathered laser sheath shader material so bolts
 * read like crisp energy beams instead of chunky flat neon cylinders.
 */
export function createLaserSheathMaterial(initialHex: number, axialPower = 1.6): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(initialHex) },
      uOpacity: { value: 0.72 },
      uAxialPower: { value: axialPower },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uAxialPower;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        float ndv = abs(dot(normalize(vNormal), normalize(vViewPos)));
        float radial = pow(ndv, 1.75);
        // Taper gracefully toward nose & tail of the laser bolt
        float axial = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
        axial = pow(max(axial, 0.0), uAxialPower);
        float a = radial * axial * uOpacity;
        if (a < 0.01) discard;
        // Hotter near the center line
        vec3 col = mix(uColor, vec3(1.0, 1.0, 1.0), radial * radial * 0.42);
        gl_FragColor = vec4(col * 1.25, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

/**
 * Instanced variant of the feathered laser sheath shader so up to hundreds of
 * player or enemy energy bolts render in a SINGLE draw call using instanceColor
 * and an instanced float attribute `aOpacity`.
 */
export function createInstancedLaserSheathMaterial(axialPower = 1.6): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAxialPower: { value: axialPower },
      uTime: SHARED_VFX_TIME_UNIFORM,
    },
    vertexShader: /* glsl */ `
      attribute float aOpacity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vColor;
      varying float vOpacity;
      varying float vSeed;
      void main() {
        vUv = uv;
        vOpacity = aOpacity;
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(1.0);
        #endif
        mat4 mMat = modelMatrix;
        #ifdef USE_INSTANCING
          mMat = mMat * instanceMatrix;
          vSeed = mMat[3].x * 0.73 + mMat[3].z * 0.31;
        #else
          vSeed = 0.0;
        #endif
        vec4 mvPos = viewMatrix * mMat * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vec3 worldN = mat3(mMat) * normal;
        vNormal = normalize(mat3(viewMatrix) * worldN);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAxialPower;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vColor;
      varying float vOpacity;
      varying float vSeed;
      void main() {
        float ndv = abs(dot(normalize(vNormal), normalize(vViewPos)));
        // Soft luminous falloff + razor hot center filament
        float halo = pow(ndv, 2.2);
        float core = pow(ndv, 6.0);
        float axial = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
        axial = pow(max(axial, 0.0), uAxialPower);
        // Subtle high-frequency energy flicker along bolt length
        float ripple = 0.86 + 0.14 * sin(vUv.y * 22.0 - uTime * 48.0 + vSeed);
        float pulse = 0.9 + 0.1 * sin(uTime * 64.0 + vSeed * 5.0);
        float a = (halo * 0.72 + core * 0.55) * axial * vOpacity * pulse;
        if (a < 0.008) discard;
        vec3 col = mix(vColor * 1.15, vec3(1.0, 0.99, 0.96), clamp(core * 0.92 + halo * 0.28, 0.0, 1.0)) * ripple;
        gl_FragColor = vec4(col * 1.25, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

const SHARED_VFX_TIME_UNIFORM = { value: 0 };

export function updateEffectsShaderTime(elapsedSeconds: number): void {
  SHARED_VFX_TIME_UNIFORM.value = elapsedSeconds;
}

export class CinematicEffectsSystem {
  private scene: THREE.Scene;
  private quality: ResolvedGraphicsQuality;

  private fireTex: THREE.CanvasTexture;
  private smokeTex: THREE.CanvasTexture;
  private sparkTex: THREE.CanvasTexture;
  private shockwaveTex: THREE.CanvasTexture;

  private fireGeo: THREE.PlaneGeometry;
  private sparkGeo: THREE.PlaneGeometry;
  private debrisGeo: THREE.BufferGeometry;

  private fireMat: THREE.ShaderMaterial;
  private smokeMat: THREE.ShaderMaterial;
  private sparkMat: THREE.ShaderMaterial;
  private shockwaveMat: THREE.ShaderMaterial;
  private debrisMat: THREE.MeshStandardMaterial;

  private fireMesh: THREE.InstancedMesh;
  private smokeMesh: THREE.InstancedMesh;
  private sparkMesh: THREE.InstancedMesh;
  private shockwaveMesh: THREE.InstancedMesh;
  private debrisMesh: THREE.InstancedMesh;

  private fireAlphaAttr: THREE.InstancedBufferAttribute;
  private smokeAlphaAttr: THREE.InstancedBufferAttribute;
  private sparkAlphaAttr: THREE.InstancedBufferAttribute;
  private shockwaveAlphaAttr: THREE.InstancedBufferAttribute;

  private firePool: FireParticle[] = [];
  private smokePool: SmokeParticle[] = [];
  private sparkPool: SparkParticle[] = [];
  private debrisPool: DebrisParticle[] = [];
  private shockwavePool: ShockwaveRing[] = [];

  private flashLight: THREE.PointLight;
  private flashIntensity = 0;
  private impactLight: THREE.PointLight;
  private impactLightIntensity = 0;

  private fireDirty = false;
  private smokeDirty = false;
  private sparkDirty = false;
  private debrisDirty = false;
  private shockwaveDirty = false;

  private readonly maxFire = 160;
  private readonly maxSmoke = 130;
  private readonly maxSparks = 220;
  private readonly maxDebris = 90;
  private readonly maxShockwaves = 12;

  constructor(scene: THREE.Scene, quality: ResolvedGraphicsQuality) {
    this.scene = scene;
    this.quality = quality;

    this.fireTex = createFirePuffTexture();
    this.smokeTex = createSmokePuffTexture();
    this.sparkTex = createSparkTexture();
    this.shockwaveTex = createShockwaveTexture();

    this.fireGeo = new THREE.PlaneGeometry(1, 1);
    this.sparkGeo = new THREE.PlaneGeometry(1, 1);
    this.debrisGeo = createDebrisGeometry();

    this.fireMat = createInstancedSpriteMaterial(this.fireTex, THREE.AdditiveBlending);
    this.smokeMat = createInstancedSpriteMaterial(this.smokeTex, THREE.NormalBlending);
    this.sparkMat = createInstancedSpriteMaterial(this.sparkTex, THREE.AdditiveBlending);
    this.shockwaveMat = createInstancedSpriteMaterial(this.shockwaveTex, THREE.AdditiveBlending);
    this.debrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.44,
      metalness: 0.86,
      envMapIntensity: 1.15,
    });

    this.fireAlphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxFire), 1);
    this.fireAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.fireGeo.setAttribute('aAlpha', this.fireAlphaAttr);

    // Clone base plane geometry for smoke, shockwave so each owns its own aAlpha buffer
    const smokeGeo = new THREE.PlaneGeometry(1, 1);
    this.smokeAlphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxSmoke), 1);
    this.smokeAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    smokeGeo.setAttribute('aAlpha', this.smokeAlphaAttr);

    const shockGeo = new THREE.PlaneGeometry(1, 1);
    this.shockwaveAlphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxShockwaves), 1);
    this.shockwaveAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    shockGeo.setAttribute('aAlpha', this.shockwaveAlphaAttr);

    this.sparkAlphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxSparks), 1);
    this.sparkAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.sparkGeo.setAttribute('aAlpha', this.sparkAlphaAttr);

    this.fireMesh = this.initInstancedPool(this.fireGeo, this.fireMat, this.maxFire, 12);
    this.smokeMesh = this.initInstancedPool(smokeGeo, this.smokeMat, this.maxSmoke, 11);
    this.sparkMesh = this.initInstancedPool(this.sparkGeo, this.sparkMat, this.maxSparks, 13);
    this.shockwaveMesh = this.initInstancedPool(shockGeo, this.shockwaveMat, this.maxShockwaves, 14);
    this.debrisMesh = this.initInstancedPool(this.debrisGeo, this.debrisMat, this.maxDebris, 10);

    for (let i = 0; i < this.maxFire; i++) {
      this.firePool.push({
        active: false,
        x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, startSize: 1, endSize: 2,
        rot: 0, rotSpeed: 0, hot: true,
        baseColor: new THREE.Color(0xff9500),
        tint: new THREE.Color(0xffffff),
        peakAlpha: 0.9,
      });
    }
    for (let i = 0; i < this.maxSmoke; i++) {
      this.smokePool.push({
        active: false,
        x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, startSize: 1, endSize: 2.5,
        rot: 0, rotSpeed: 0, baseGray: 0.16, peakAlpha: 0.55,
      });
    }
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparkPool.push({
        active: false,
        x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, length: 1, width: 0.14,
        color: new THREE.Color(0xffd27a),
      });
    }
    for (let i = 0; i < this.maxDebris; i++) {
      this.debrisPool.push({
        active: false,
        x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, vrz: 0,
        life: 0, maxLife: 1, sx: 1, sy: 1, sz: 1,
        color: new THREE.Color(0x565e6b),
      });
    }
    for (let i = 0; i < this.maxShockwaves; i++) {
      this.shockwavePool.push({
        active: false,
        x: 0, y: -999, z: 0,
        life: 0, maxLife: 0.4, startSize: 0.6, endSize: 8,
        color: new THREE.Color(0xffb86c),
      });
    }

    this.flashLight = new THREE.PointLight(0xffa44a, 0, 44, 1.8);
    this.flashLight.castShadow = false;
    this.flashLight.visible = true;
    this.impactLight = new THREE.PointLight(0xffffff, 0, 18, 2.0);
    this.impactLight.castShadow = false;
    this.impactLight.visible = true;
    if (quality === 'high') {
      this.scene.add(this.flashLight);
      this.scene.add(this.impactLight);
    } else if (quality === 'medium') {
      this.scene.add(this.impactLight);
    }
  }

  private initInstancedPool(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number,
    renderOrder: number
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    _mat4.makeScale(0, 0, 0);
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, _mat4);
      mesh.setColorAt(i, _white);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.scene.add(mesh);
    return mesh;
  }

  public setQuality(quality: ResolvedGraphicsQuality): void {
    this.quality = quality;
    if (quality === 'high') {
      if (!this.flashLight.parent) this.scene.add(this.flashLight);
      if (!this.impactLight.parent) this.scene.add(this.impactLight);
    } else if (quality === 'medium') {
      this.flashIntensity = 0;
      this.flashLight.intensity = 0;
      if (this.flashLight.parent) this.scene.remove(this.flashLight);
      if (!this.impactLight.parent) this.scene.add(this.impactLight);
    } else {
      this.flashIntensity = 0;
      this.flashLight.intensity = 0;
      this.impactLightIntensity = 0;
      this.impactLight.intensity = 0;
      if (this.flashLight.parent) this.scene.remove(this.flashLight);
      if (this.impactLight.parent) this.scene.remove(this.impactLight);
    }
  }

  private densityScale(): number {
    return this.quality === 'high' ? 1.0 : this.quality === 'medium' ? 0.68 : 0.38;
  }

  /**
   * Brief surface light & directional sparks where a laser or missile hits metal/shields.
   */
  public spawnLaserImpact(
    x: number,
    y: number,
    z: number,
    hexColor: number,
    isHeavy = false
  ): void {
    const scale = this.densityScale();
    this.spawnSparks(
      x,
      y,
      z,
      Math.max(2, Math.round((isHeavy ? 9 : 4) * scale)),
      isHeavy ? 0xffe4b5 : hexColor,
      isHeavy ? 18 : 13,
      isHeavy ? 0.34 : 0.22
    );
    this.spawnFirePuffs(
      x,
      y,
      z,
      1,
      hexColor,
      1.6,
      isHeavy ? 0.72 : 0.42,
      isHeavy ? 1.9 : 1.05,
      isHeavy ? 0.19 : 0.12,
      isHeavy,
      isHeavy ? 0.9 : 0.72
    );
    if (this.quality !== 'low') {
      this.impactLight.position.set(x, y, z + 0.35);
      this.impactLight.color.setHex(hexColor);
      this.impactLightIntensity = Math.max(this.impactLightIntensity, isHeavy ? 11 : 5.5);
      this.impactLight.intensity = this.impactLightIntensity;
    }
  }

  /**
   * Realistic billowing missile smoke trail puff (gray-white exhaust condensation).
   */
  public spawnSmokeTrailPuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size = 0.85,
    peakAlpha = 0.34
  ): void {
    if (this.quality === 'low' && Math.random() > 0.45) return;
    for (const p of this.smokePool) {
      if (p.active) continue;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.18;
      p.y = y + (Math.random() - 0.5) * 0.18;
      p.z = z + (Math.random() - 0.5) * 0.18;
      p.vx = vx + (Math.random() - 0.5) * 0.8;
      p.vy = vy + (Math.random() - 0.5) * 0.8 + 0.35;
      p.vz = vz;
      p.maxLife = 0.42 + Math.random() * 0.24;
      p.life = p.maxLife;
      p.startSize = size * 0.55;
      p.endSize = size * 1.9;
      p.rot = Math.random() * Math.PI * 2;
      p.rotSpeed = (Math.random() - 0.5) * 1.8;
      p.baseGray = 0.42 + Math.random() * 0.18;
      p.peakAlpha = peakAlpha;
      this.smokeDirty = true;
      return;
    }
  }

  /**
   * Soft luminous flash puff + optional shockwave for weapon charge-ups and detonations.
   */
  public spawnFlashBurst(
    x: number,
    y: number,
    z: number,
    size: number,
    hexColor: number,
    maxLife = 0.16,
    withShockwave = false
  ): void {
    this.spawnFirePuffs(x, y, z, 1, 0xfffdf5, 0.2, size * 0.85, size * 1.65, maxLife, true, 1.0);
    if (withShockwave) {
      this.spawnShockwave(x, y, z, size * 0.35, size * 3.8, Math.max(0.28, maxLife * 2.6), hexColor);
    }
    this.triggerFlash(x, y, z, hexColor, Math.min(28, 9 + size * 2.5));
  }

  /**
   * Drifting hot sparks / embers for lingering Supernova & detonation trails.
   */
  public spawnEmberPuff(
    x: number,
    y: number,
    z: number,
    count: number,
    hexColor: number,
    speed = 11,
    maxLife = 0.72
  ): void {
    const scale = this.densityScale();
    this.spawnSparks(x, y, z, Math.max(1, Math.round(count * scale)), hexColor, speed, maxLife);
  }

  /**
   * Public wrapper for triggering the reusable explosion/special dynamic point light.
   */
  public triggerDynamicLight(x: number, y: number, z: number, hexColor: number, intensity: number): void {
    this.triggerFlash(x, y, z, hexColor, intensity);
  }

  /**
   * Public smoke plume helper for specials & heavy burns.
   */
  public spawnSmokeBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    speed = 4.5,
    startSize = 1.0,
    endSize = 3.2,
    maxLife = 0.95
  ): void {
    const scale = this.densityScale();
    this.spawnSmokePuffs(x, y, z, Math.max(1, Math.round(count * scale)), speed, startSize, endSize, maxLife);
  }

  public spawnTrailPuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    hexColor: number,
    size = 0.7
  ): void {
    // Low-cost soft glow wisp for engine/missile trails
    for (const p of this.firePool) {
      if (p.active) continue;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = vx + (Math.random() - 0.5) * 0.6;
      p.vy = vy + (Math.random() - 0.5) * 0.6;
      p.vz = vz;
      p.maxLife = 0.16 + Math.random() * 0.08;
      p.life = p.maxLife;
      p.startSize = size * 0.68;
      p.endSize = size * 1.45;
      p.rot = Math.random() * Math.PI * 2;
      p.rotSpeed = (Math.random() - 0.5) * 2.5;
      p.hot = false;
      p.baseColor.setHex(hexColor);
      p.tint.copy(p.baseColor);
      p.peakAlpha = 0.52;
      this.fireDirty = true;
      return;
    }
  }

  /**
   * General burst compatible with existing spawnExplosion calls:
   * automatically mixes fire puffs, sparks, and (for larger warm blasts) smoke + debris.
   */
  public spawnExplosion(
    x: number,
    y: number,
    z: number,
    count: number,
    hexColor: number,
    speed: number
  ): void {
    const scale = this.densityScale();
    const warm = isWarmColor(hexColor);
    const isTiny = count <= 6;
    const isLarge = count >= 14;

    if (isTiny) {
      // Crisp impact sparks + tiny hot flash (no heavy smoke clutter on bullet hits)
      this.spawnSparks(x, y, z, Math.max(2, Math.round(count * 0.9 * scale)), hexColor, speed * 1.9, 0.2);
      this.spawnFirePuffs(x, y, z, 1, hexColor, speed * 0.25, 0.55, 1.35, 0.16, warm, 0.78);
      return;
    }

    const fireCount = Math.max(2, Math.round(count * 0.36 * scale));
    const sparkCount = Math.max(3, Math.round(count * 0.62 * scale));
    this.spawnFirePuffs(
      x, y, z,
      fireCount,
      hexColor,
      speed * 0.42,
      isLarge ? 1.2 : 0.75,
      isLarge ? 3.5 : 2.1,
      isLarge ? 0.42 : 0.28,
      warm,
      warm ? 0.95 : 0.76
    );
    this.spawnSparks(
      x, y, z,
      sparkCount,
      warm ? 0xffd27a : hexColor,
      speed * 1.65,
      isLarge ? 0.48 : 0.32
    );

    if (warm && count >= 10) {
      const smokeCount = Math.max(2, Math.round(count * 0.26 * scale));
      this.spawnSmokePuffs(
        x, y, z,
        smokeCount,
        speed * 0.34,
        isLarge ? 1.4 : 0.95,
        isLarge ? 4.4 : 2.7,
        isLarge ? 0.92 : 0.65
      );
    }

    if (isLarge) {
      const debrisCount = Math.max(2, Math.round(count * 0.24 * scale));
      this.spawnDebris(x, y, z, debrisCount, speed * 0.95, 1.0);
      this.triggerFlash(x, y, z, warm ? 0xffa44a : hexColor, count >= 24 ? 14 : 7.5);
    }
  }

  /**
   * Layered cinematic ship destruction: blinding fire core, billowing soot smoke,
   * fast incandescent sparks, tumbling metal hull fragments, shockwave ring & flash light.
   */
  public spawnShipExplosion(
    x: number,
    y: number,
    z: number,
    radiusScale: number,
    hexColor: number,
    isBoss = false
  ): void {
    const scale = this.densityScale();
    const warm = isWarmColor(hexColor);
    const r = Math.max(0.7, radiusScale);

    // 0. Blinding brief initial detonation flash
    this.spawnFirePuffs(
      x, y, z,
      isBoss ? 2 : 1,
      0xfffdf2,
      0.5,
      1.65 * r,
      (isBoss ? 6.8 : 3.2) * r,
      isBoss ? 0.19 : 0.11,
      true,
      1.0
    );

    // 1. Bright core fireball + surrounding rolling flame puffs
    this.spawnFirePuffs(
      x, y, z,
      Math.max(4, Math.round((isBoss ? 24 : 11) * scale)),
      warm ? 0xffa833 : hexColor,
      (isBoss ? 9.8 : 5.8) * r,
      1.15 * r,
      (isBoss ? 6.4 : 3.6) * r,
      isBoss ? 0.76 : 0.48,
      warm,
      1.0
    );

    // 2. Billowing dark smoke plumes for physical weight & contrast
    this.spawnSmokePuffs(
      x, y, z,
      Math.max(3, Math.round((isBoss ? 20 : 9) * scale)),
      (isBoss ? 7.2 : 4.4) * r,
      1.3 * r,
      (isBoss ? 7.8 : 4.3) * r,
      isBoss ? 1.45 : 0.98
    );

    // 3. Fast hot sparks shooting outward
    this.spawnSparks(
      x, y, z,
      Math.max(6, Math.round((isBoss ? 40 : 18) * scale)),
      warm ? 0xffdf99 : hexColor,
      (isBoss ? 34 : 22) * Math.min(1.5, r),
      isBoss ? 0.82 : 0.54
    );

    // 4. Tumbling lit metal hull fragments
    this.spawnDebris(
      x, y, z,
      Math.max(3, Math.round((isBoss ? 20 : 8) * scale)),
      (isBoss ? 20 : 14) * Math.min(1.5, r),
      isBoss ? 1.5 : 1.05
    );

    // 5. Soft turbulent expanding blast shockwave
    this.spawnShockwave(
      x, y, z,
      0.75 * r,
      (isBoss ? 17 : 6.8) * r,
      isBoss ? 0.62 : 0.38,
      warm ? 0xffd092 : hexColor
    );

    // 6. Dynamic brief light flash illuminating metal trench walls & nearby ships
    this.triggerFlash(x, y, z, warm ? 0xffa44a : hexColor, isBoss ? 26 : 13);
  }

  private triggerFlash(x: number, y: number, z: number, hexColor: number, intensity: number): void {
    if (this.quality !== 'high') return;
    this.flashLight.position.set(x, y, z);
    this.flashLight.color.setHex(hexColor);
    this.flashIntensity = Math.max(this.flashIntensity, intensity);
    this.flashLight.intensity = this.flashIntensity;
  }

  private spawnFirePuffs(
    x: number,
    y: number,
    z: number,
    count: number,
    hexColor: number,
    speed: number,
    startSize: number,
    endSize: number,
    maxLife: number,
    hot: boolean,
    peakAlpha: number
  ): void {
    let spawned = 0;
    for (const p of this.firePool) {
      if (p.active) continue;
      p.active = true;
      const ox = (Math.random() - 0.5) * startSize * 0.45;
      const oy = (Math.random() - 0.5) * startSize * 0.45;
      const oz = (Math.random() - 0.5) * startSize * 0.45;
      p.x = x + ox;
      p.y = y + oy;
      p.z = z + oz;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.25 + Math.random() * 0.9);
      p.vx = Math.sin(phi) * Math.cos(theta) * s;
      p.vy = Math.sin(phi) * Math.sin(theta) * s;
      p.vz = Math.cos(phi) * s;
      p.maxLife = maxLife * (0.72 + Math.random() * 0.55);
      p.life = p.maxLife;
      p.startSize = startSize * (0.75 + Math.random() * 0.5);
      p.endSize = endSize * (0.78 + Math.random() * 0.5);
      p.rot = Math.random() * Math.PI * 2;
      p.rotSpeed = (Math.random() - 0.5) * 3.2;
      p.hot = hot;
      p.baseColor.setHex(hexColor);
      p.tint.copy(p.baseColor);
      p.peakAlpha = peakAlpha;
      this.fireDirty = true;
      spawned++;
      if (spawned >= count) break;
    }
  }

  private spawnSmokePuffs(
    x: number,
    y: number,
    z: number,
    count: number,
    speed: number,
    startSize: number,
    endSize: number,
    maxLife: number
  ): void {
    let spawned = 0;
    for (const p of this.smokePool) {
      if (p.active) continue;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * startSize * 0.65;
      p.y = y + (Math.random() - 0.5) * startSize * 0.65;
      p.z = z + (Math.random() - 0.5) * startSize * 0.65;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.3 + Math.random() * 0.85);
      p.vx = Math.sin(phi) * Math.cos(theta) * s;
      p.vy = Math.sin(phi) * Math.sin(theta) * s + 0.8;
      p.vz = Math.cos(phi) * s;
      p.maxLife = maxLife * (0.75 + Math.random() * 0.55);
      p.life = p.maxLife;
      p.startSize = startSize * (0.75 + Math.random() * 0.5);
      p.endSize = endSize * (0.8 + Math.random() * 0.45);
      p.rot = Math.random() * Math.PI * 2;
      p.rotSpeed = (Math.random() - 0.5) * 1.4;
      p.baseGray = 0.08 + Math.random() * 0.14;
      p.peakAlpha = 0.48 + Math.random() * 0.18;
      this.smokeDirty = true;
      spawned++;
      if (spawned >= count) break;
    }
  }

  private spawnSparks(
    x: number,
    y: number,
    z: number,
    count: number,
    hexColor: number,
    speed: number,
    maxLife: number
  ): void {
    let spawned = 0;
    for (const p of this.sparkPool) {
      if (p.active) continue;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.45 + Math.random() * 0.95);
      p.vx = Math.sin(phi) * Math.cos(theta) * s;
      p.vy = Math.sin(phi) * Math.sin(theta) * s;
      p.vz = Math.cos(phi) * s;
      p.maxLife = maxLife * (0.55 + Math.random() * 0.75);
      p.life = p.maxLife;
      p.length = 0.55 + Math.random() * 1.15;
      p.width = 0.065 + Math.random() * 0.06;
      p.color.setHex(hexColor);
      this.sparkDirty = true;
      spawned++;
      if (spawned >= count) break;
    }
  }

  private spawnDebris(
    x: number,
    y: number,
    z: number,
    count: number,
    speed: number,
    sizeScale: number
  ): void {
    let spawned = 0;
    for (const p of this.debrisPool) {
      if (p.active) continue;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.6;
      p.y = y + (Math.random() - 0.5) * 0.6;
      p.z = z + (Math.random() - 0.5) * 0.6;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.4 + Math.random() * 0.95);
      p.vx = Math.sin(phi) * Math.cos(theta) * s;
      p.vy = Math.sin(phi) * Math.sin(theta) * s;
      p.vz = Math.cos(phi) * s;
      p.rx = Math.random() * Math.PI * 2;
      p.ry = Math.random() * Math.PI * 2;
      p.rz = Math.random() * Math.PI * 2;
      p.vrx = (Math.random() - 0.5) * 14;
      p.vry = (Math.random() - 0.5) * 14;
      p.vrz = (Math.random() - 0.5) * 14;
      p.maxLife = 0.72 + Math.random() * 0.65;
      p.life = p.maxLife;
      const base = (0.65 + Math.random() * 1.1) * sizeScale;
      p.sx = base * (0.7 + Math.random() * 0.8);
      p.sy = base * (0.65 + Math.random() * 0.7);
      p.sz = base * (0.7 + Math.random() * 0.8);
      const g = 0.16 + Math.random() * 0.3;
      p.color.setRGB(g, g * 1.02, g * 1.06);
      this.debrisDirty = true;
      spawned++;
      if (spawned >= count) break;
    }
  }

  private spawnShockwave(
    x: number,
    y: number,
    z: number,
    startSize: number,
    endSize: number,
    maxLife: number,
    hexColor: number
  ): void {
    for (const r of this.shockwavePool) {
      if (r.active) continue;
      r.active = true;
      r.x = x;
      r.y = y;
      r.z = z;
      r.life = maxLife;
      r.maxLife = maxLife;
      r.startSize = startSize;
      r.endSize = endSize;
      r.color.setHex(hexColor);
      this.shockwaveDirty = true;
      return;
    }
  }

  public update(dt: number, camera: THREE.Camera): void {
    // Update dynamic explosion flash point light
    if (this.flashIntensity > 0.02) {
      this.flashIntensity *= Math.exp(-12.5 * dt);
      this.flashLight.intensity = this.flashIntensity;
    } else if (this.flashLight.intensity !== 0) {
      this.flashIntensity = 0;
      this.flashLight.intensity = 0;
    }

    // Update dynamic laser impact point light (fast crisp flicker-out)
    if (this.impactLightIntensity > 0.02) {
      this.impactLightIntensity *= Math.exp(-26 * dt);
      this.impactLight.intensity = this.impactLightIntensity;
    } else if (this.impactLight.intensity !== 0) {
      this.impactLightIntensity = 0;
      this.impactLight.intensity = 0;
    }

    camera.getWorldPosition(_camPos);
    const camQuat = camera.quaternion;
    const fireAlphaArr = this.fireAlphaAttr.array as Float32Array;
    const smokeAlphaArr = this.smokeAlphaAttr.array as Float32Array;
    const sparkAlphaArr = this.sparkAlphaAttr.array as Float32Array;
    const shockAlphaArr = this.shockwaveAlphaAttr.array as Float32Array;

    // 1. Fireballs (white-hot -> golden orange -> crimson ember)
    let fDirty = this.fireDirty;
    this.fireDirty = false;
    for (let i = 0; i < this.maxFire; i++) {
      const p = this.firePool[i];
      if (!p.active) continue;
      fDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        fireAlphaArr[i] = 0;
        _mat4.makeScale(0, 0, 0);
        this.fireMesh.setMatrixAt(i, _mat4);
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const drag = Math.exp(-3.4 * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.vz *= drag;
      p.rot += p.rotSpeed * dt;

      const s = THREE.MathUtils.lerp(p.startSize, p.endSize, 1 - (1 - t) * (1 - t));
      const fadeIn = Math.min(1, t * 10);
      const fadeOut = Math.pow(1 - t, 1.35);
      fireAlphaArr[i] = fadeIn * fadeOut * p.peakAlpha;

      if (p.hot) {
        if (t < 0.22) {
          p.tint.setRGB(1.35, 1.25 - t * 1.1, 0.95 - t * 2.5);
        } else if (t < 0.62) {
          const k = (t - 0.22) / 0.4;
          p.tint.setRGB(1.25 - k * 0.25, 0.96 - k * 0.66, 0.4 - k * 0.34);
        } else {
          const k = (t - 0.62) / 0.38;
          p.tint.setRGB(1.0 - k * 0.65, 0.3 - k * 0.24, 0.06 - k * 0.04);
        }
      } else {
        p.tint.copy(p.baseColor).multiplyScalar(1.08 - t * 0.35);
      }

      _v1.set(p.x, p.y, p.z);
      _quat.copy(camQuat);
      _mat4.makeRotationZ(p.rot);
      _scale.set(s, s, 1);
      _basis.makeRotationFromQuaternion(_quat);
      _basis.multiply(_mat4);
      _basis.scale(_scale);
      _basis.setPosition(_v1);
      this.fireMesh.setMatrixAt(i, _basis);
      this.fireMesh.setColorAt(i, p.tint);
    }
    if (fDirty) {
      this.fireMesh.instanceMatrix.needsUpdate = true;
      if (this.fireMesh.instanceColor) this.fireMesh.instanceColor.needsUpdate = true;
      this.fireAlphaAttr.needsUpdate = true;
    }

    // 2. Dark billowing smoke puffs
    let sDirty = this.smokeDirty;
    this.smokeDirty = false;
    for (let i = 0; i < this.maxSmoke; i++) {
      const p = this.smokePool[i];
      if (!p.active) continue;
      sDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        smokeAlphaArr[i] = 0;
        _mat4.makeScale(0, 0, 0);
        this.smokeMesh.setMatrixAt(i, _mat4);
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const drag = Math.exp(-2.1 * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.vz *= drag;
      p.rot += p.rotSpeed * dt;

      const s = THREE.MathUtils.lerp(p.startSize, p.endSize, Math.pow(t, 0.72));
      const fadeIn = Math.min(1, t * 4.5);
      const fadeOut = Math.pow(1 - t, 1.45);
      smokeAlphaArr[i] = fadeIn * fadeOut * p.peakAlpha;

      // Early soot lit softly amber from internal explosion, cooling to charcoal smoke
      const glow = Math.max(0, 1 - t * 3.8);
      _color.setRGB(
        p.baseGray + glow * 0.42,
        p.baseGray + glow * 0.16,
        p.baseGray * 1.05 + glow * 0.03
      );

      _v1.set(p.x, p.y, p.z);
      _mat4.makeRotationZ(p.rot);
      _scale.set(s, s, 1);
      _basis.makeRotationFromQuaternion(camQuat);
      _basis.multiply(_mat4);
      _basis.scale(_scale);
      _basis.setPosition(_v1);
      this.smokeMesh.setMatrixAt(i, _basis);
      this.smokeMesh.setColorAt(i, _color);
    }
    if (sDirty) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true;
      this.smokeAlphaAttr.needsUpdate = true;
    }

    // 3. Velocity-stretched incandescent sparks
    let spDirty = this.sparkDirty;
    this.sparkDirty = false;
    for (let i = 0; i < this.maxSparks; i++) {
      const p = this.sparkPool[i];
      if (!p.active) continue;
      spDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        sparkAlphaArr[i] = 0;
        _mat4.makeScale(0, 0, 0);
        this.sparkMesh.setMatrixAt(i, _mat4);
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const drag = Math.exp(-2.6 * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.vz *= drag;

      const spd = Math.hypot(p.vx, p.vy, p.vz);
      const streakLen = p.length * (0.45 + Math.min(1.6, spd * 0.045));
      sparkAlphaArr[i] = Math.pow(1 - t, 1.15);

      _v1.set(p.x, p.y, p.z);
      _velDir.set(p.vx, p.vy, p.vz);
      if (spd > 0.001) {
        _velDir.divideScalar(spd);
      } else {
        _velDir.set(1, 0, 0);
      }
      _toCam.subVectors(_camPos, _v1).normalize();
      _right.crossVectors(_toCam, _velDir);
      if (_right.lengthSq() < 1e-4) {
        _right.set(0, 1, 0);
      } else {
        _right.normalize();
      }
      _v3.crossVectors(_velDir, _right).normalize();
      // Align quad X along velocity direction, Y perpendicular facing camera
      _basis.makeBasis(_velDir, _right, _v3);
      _scale.set(streakLen, p.width, 1);
      _basis.scale(_scale);
      _basis.setPosition(_v1);
      this.sparkMesh.setMatrixAt(i, _basis);

      _color.copy(p.color).multiplyScalar(1.3 - t * 0.55);
      this.sparkMesh.setColorAt(i, _color);
    }
    if (spDirty) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
      this.sparkAlphaAttr.needsUpdate = true;
    }

    // 4. Tumbling lit metal debris shards
    let dDirty = this.debrisDirty;
    this.debrisDirty = false;
    for (let i = 0; i < this.maxDebris; i++) {
      const p = this.debrisPool[i];
      if (!p.active) continue;
      dDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.debrisMesh.setMatrixAt(i, _mat4);
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const drag = Math.exp(-0.9 * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.vz *= drag;
      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;
      p.rz += p.vrz * dt;

      const lifeScale = t > 0.72 ? (1 - t) / 0.28 : 1.0;
      _v1.set(p.x, p.y, p.z);
      _euler.set(p.rx, p.ry, p.rz);
      _quat.setFromEuler(_euler);
      _scale.set(p.sx * lifeScale, p.sy * lifeScale, p.sz * lifeScale);
      _mat4.compose(_v1, _quat, _scale);
      this.debrisMesh.setMatrixAt(i, _mat4);
      this.debrisMesh.setColorAt(i, p.color);
    }
    if (dDirty) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
      if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
    }

    // 5. Thin expanding blast shockwave rings
    let shDirty = this.shockwaveDirty;
    this.shockwaveDirty = false;
    for (let i = 0; i < this.maxShockwaves; i++) {
      const r = this.shockwavePool[i];
      if (!r.active) continue;
      shDirty = true;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        shockAlphaArr[i] = 0;
        _mat4.makeScale(0, 0, 0);
        this.shockwaveMesh.setMatrixAt(i, _mat4);
        continue;
      }
      const t = 1 - r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - t, 3);
      const s = THREE.MathUtils.lerp(r.startSize, r.endSize, ease);
      shockAlphaArr[i] = Math.pow(1 - t, 1.8) * 0.72;
      _v1.set(r.x, r.y, r.z);
      _scale.set(s, s, 1);
      _basis.makeRotationFromQuaternion(camQuat);
      _basis.scale(_scale);
      _basis.setPosition(_v1);
      this.shockwaveMesh.setMatrixAt(i, _basis);
      this.shockwaveMesh.setColorAt(i, r.color);
    }
    if (shDirty) {
      this.shockwaveMesh.instanceMatrix.needsUpdate = true;
      if (this.shockwaveMesh.instanceColor) this.shockwaveMesh.instanceColor.needsUpdate = true;
      this.shockwaveAlphaAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.scene.remove(this.fireMesh);
    this.scene.remove(this.smokeMesh);
    this.scene.remove(this.sparkMesh);
    this.scene.remove(this.shockwaveMesh);
    this.scene.remove(this.debrisMesh);
    this.scene.remove(this.flashLight);
    this.scene.remove(this.impactLight);

    this.fireMesh.geometry.dispose();
    this.smokeMesh.geometry.dispose();
    this.sparkMesh.geometry.dispose();
    this.shockwaveMesh.geometry.dispose();
    this.debrisMesh.geometry.dispose();

    this.fireMat.dispose();
    this.smokeMat.dispose();
    this.sparkMat.dispose();
    this.shockwaveMat.dispose();
    this.debrisMat.dispose();

    this.fireTex.dispose();
    this.smokeTex.dispose();
    this.sparkTex.dispose();
    this.shockwaveTex.dispose();
  }
}
