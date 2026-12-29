import * as THREE from 'three';

export interface HullTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

// Shared uniform updated once per frame so all thruster shaders animate in sync.
const SHARED_TIME_UNIFORM = { value: 0 };

let cachedPlayerHull: HullTextureSet | null = null;
let cachedEnemyHull: HullTextureSet | null = null;
let cachedMetalTrim: HullTextureSet | null = null;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  tex.userData.shared = true;
  return tex;
}

function buildPlatingSet(
  seed: number,
  variant: 'player' | 'enemy' | 'trim'
): HullTextureSet {
  const size = 512;
  const rng = mulberry32(seed);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = size;
  emissiveCanvas.height = size;
  const eCtx = emissiveCanvas.getContext('2d')!;
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Base neutral fill (multiplied by material.color so skins/classes tint cleanly)
  aCtx.fillStyle = variant === 'enemy' ? '#c8cdd4' : variant === 'trim' ? '#e6ebf0' : '#d5dce4';
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Neutral-low roughness base (~0.32–0.44 scaled by material.roughness)
  rCtx.fillStyle = variant === 'enemy' ? '#aeaeae' : variant === 'trim' ? '#6c6c6c' : '#8a8a8a';
  rCtx.fillRect(0, 0, size, size);

  // 1. Directional brushed metal grain
  const brushCount = variant === 'trim' ? 950 : 780;
  for (let i = 0; i < brushCount; i++) {
    const y = rng() * size;
    const x = rng() * size;
    const len = 30 + rng() * 140;
    const bright = rng() > 0.48;
    const alpha = 0.028 + rng() * 0.048;
    aCtx.strokeStyle = bright ? `rgba(255,255,255,${alpha})` : `rgba(24,30,40,${alpha})`;
    aCtx.lineWidth = 0.6 + rng() * 0.9;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.lineTo(x + len, y + (rng() - 0.5) * 1.4);
    aCtx.stroke();

    bCtx.strokeStyle = bright ? `rgba(170,170,170,${alpha * 1.4})` : `rgba(96,96,96,${alpha * 1.4})`;
    bCtx.lineWidth = 0.8;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + len, y);
    bCtx.stroke();
  }

  // 2. Aerospace rectangular & chamfered armor panels with subtle tonal variation
  const cols = variant === 'enemy' ? 4 : variant === 'trim' ? 4 : 4;
  const rows = variant === 'enemy' ? 4 : variant === 'trim' ? 2 : 4;
  const pw = size / cols;
  const ph = size / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = c * pw;
      const py = r * ph;
      const toneShift = (rng() - 0.5) * (variant === 'enemy' ? 42 : 28);
      const base = variant === 'enemy' ? 202 : 224;
      const v = Math.round(Math.max(142, Math.min(252, base + toneShift)));
      aCtx.fillStyle = `rgba(${v},${v},${Math.min(255, v + 3)},0.34)`;
      aCtx.fillRect(px + 2, py + 2, pw - 4, ph - 4);

      const roughShift = Math.round((rng() - 0.5) * 60);
      const rv = Math.max(52, Math.min(215, (variant === 'enemy' ? 168 : 136) + roughShift));
      rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.35)`;
      rCtx.fillRect(px + 2, py + 2, pw - 4, ph - 4);

      // Subtle beveled top-left highlight
      aCtx.strokeStyle = 'rgba(255,255,255,0.22)';
      aCtx.lineWidth = 1.4;
      aCtx.strokeRect(px + 3, py + 3, pw - 6, ph - 6);

      // Recessed panel seam groove
      aCtx.strokeStyle = 'rgba(14,18,24,0.75)';
      aCtx.lineWidth = variant === 'enemy' ? 3.4 : 2.3;
      aCtx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

      // Soft grime darkening bleeding from seam
      aCtx.strokeStyle = 'rgba(20,22,28,0.24)';
      aCtx.lineWidth = variant === 'enemy' ? 11 : 6;
      aCtx.strokeRect(px + 2, py + 2, pw - 4, ph - 4);

      bCtx.strokeStyle = '#1b1b1b';
      bCtx.lineWidth = variant === 'enemy' ? 4.0 : 2.8;
      bCtx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

      // Highlight bevel edge on bump map so sun catches panel edges
      bCtx.strokeStyle = '#b4b4b4';
      bCtx.lineWidth = 1.3;
      bCtx.strokeRect(px + 3.5, py + 3.5, pw - 7, ph - 7);

      // Seam grooves are rougher & less reflective
      rCtx.strokeStyle = '#e4e4e4';
      rCtx.lineWidth = variant === 'enemy' ? 5.5 : 4;
      rCtx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

      // Subtle glowing etched border trace on selected enemy & player plates (tinted by material.emissive)
      if (variant !== 'trim' && rng() > (variant === 'enemy' ? 0.42 : 0.62)) {
        eCtx.strokeStyle = variant === 'enemy' ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.34)';
        eCtx.lineWidth = variant === 'enemy' ? 2.2 : 1.5;
        eCtx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
      }

      // Diagonal chamfered armor plate cut for sleek biomechanical sci-fi paneling
      if (variant !== 'trim' && rng() > 0.25) {
        const x1 = px + pw * (0.18 + rng() * 0.28);
        const y1 = py;
        const x2 = px + pw;
        const y2 = py + ph * (0.55 + rng() * 0.35);
        aCtx.strokeStyle = 'rgba(12,16,22,0.72)';
        aCtx.lineWidth = 2.6;
        aCtx.beginPath();
        aCtx.moveTo(x1, y1);
        aCtx.lineTo(x1 + pw * 0.14, py + ph * 0.26);
        aCtx.lineTo(x2, y2);
        aCtx.stroke();

        bCtx.strokeStyle = '#1d1d1d';
        bCtx.lineWidth = 3.2;
        bCtx.beginPath();
        bCtx.moveTo(x1, y1);
        bCtx.lineTo(x1 + pw * 0.14, py + ph * 0.26);
        bCtx.lineTo(x2, y2);
        bCtx.stroke();

        // Crisp glowing vein tucked inside the diagonal seam
        if (rng() > (variant === 'enemy' ? 0.25 : 0.52)) {
          eCtx.strokeStyle = variant === 'enemy' ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.52)';
          eCtx.lineWidth = variant === 'enemy' ? 2.0 : 1.4;
          eCtx.beginPath();
          eCtx.moveTo(x1, y1);
          eCtx.lineTo(x1 + pw * 0.14, py + ph * 0.26);
          eCtx.lineTo(x2, y2);
          eCtx.stroke();
        }
      }

      // Sub-panel hatch / inspection cover inside selected plates
      if (rng() > 0.35) {
        const marginX = 14 + rng() * 14;
        const marginY = 14 + rng() * 14;
        const hw = pw * (0.34 + rng() * 0.25);
        const hh = ph * (0.28 + rng() * 0.25);
        aCtx.strokeStyle = 'rgba(20,26,34,0.52)';
        aCtx.lineWidth = 1.6;
        aCtx.strokeRect(px + marginX, py + marginY, hw, hh);
        bCtx.strokeStyle = '#383838';
        bCtx.lineWidth = 1.8;
        bCtx.strokeRect(px + marginX, py + marginY, hw, hh);
        rCtx.strokeStyle = '#d0d0d0';
        rCtx.lineWidth = 2.6;
        rCtx.strokeRect(px + marginX, py + marginY, hw, hh);
      }

      // Recessed circular exhaust/sensor port on enemy & player hulls
      if (variant !== 'trim' && rng() > 0.62) {
        const cx = px + pw * (0.28 + rng() * 0.44);
        const cy = py + ph * (0.28 + rng() * 0.44);
        const cr = 7 + rng() * 5;
        aCtx.fillStyle = 'rgba(10,12,16,0.82)';
        aCtx.beginPath();
        aCtx.arc(cx, cy, cr, 0, Math.PI * 2);
        aCtx.fill();
        aCtx.strokeStyle = 'rgba(255,255,255,0.28)';
        aCtx.lineWidth = 1.4;
        aCtx.stroke();

        bCtx.fillStyle = '#181818';
        bCtx.beginPath();
        bCtx.arc(cx, cy, cr, 0, Math.PI * 2);
        bCtx.fill();

        if (variant === 'enemy' && rng() > 0.4) {
          const eg = eCtx.createRadialGradient(cx, cy, 0, cx, cy, cr);
          eg.addColorStop(0, 'rgba(255,255,255,0.95)');
          eg.addColorStop(0.55, 'rgba(255,255,255,0.35)');
          eg.addColorStop(1, 'rgba(0,0,0,0)');
          eCtx.fillStyle = eg;
          eCtx.beginPath();
          eCtx.arc(cx, cy, cr, 0, Math.PI * 2);
          eCtx.fill();
        }
      }

      // Rivet rows along panel borders
      const rivetSpacing = variant === 'enemy' ? 18 : 22;
      const offset = variant === 'enemy' ? 8 : 7;
      const drawRivet = (rx: number, ry: number) => {
        aCtx.fillStyle = 'rgba(18,22,28,0.52)';
        aCtx.beginPath();
        aCtx.arc(rx, ry, variant === 'enemy' ? 2.1 : 1.5, 0, Math.PI * 2);
        aCtx.fill();

        aCtx.fillStyle = 'rgba(255,255,255,0.28)';
        aCtx.beginPath();
        aCtx.arc(rx - 0.6, ry - 0.6, 0.8, 0, Math.PI * 2);
        aCtx.fill();

        bCtx.fillStyle = '#c8c8c8';
        bCtx.beginPath();
        bCtx.arc(rx, ry, variant === 'enemy' ? 2.2 : 1.6, 0, Math.PI * 2);
        bCtx.fill();
      };

      for (let rx = px + 14; rx < px + pw - 10; rx += rivetSpacing) {
        drawRivet(rx, py + offset);
        drawRivet(rx, py + ph - offset);
      }
      for (let ry = py + 18; ry < py + ph - 14; ry += rivetSpacing) {
        drawRivet(px + offset, ry);
        drawRivet(px + pw - offset, ry);
      }

      // Subtle tactical service vents / stencil markings on enemy & player hulls
      if (variant !== 'trim' && rng() > 0.65) {
        const vx = px + pw * 0.6;
        const vy = py + ph * 0.66;
        for (let lv = 0; lv < 4; lv++) {
          aCtx.fillStyle = 'rgba(15,18,24,0.68)';
          aCtx.fillRect(vx, vy + lv * 5, 22, 2.4);
          bCtx.fillStyle = '#181818';
          bCtx.fillRect(vx, vy + lv * 5, 22, 2.8);
          if (variant === 'enemy') {
            eCtx.fillStyle = 'rgba(255,255,255,0.65)';
            eCtx.fillRect(vx, vy + lv * 5, 22, 2.0);
          }
        }
      }
    }
  }

  // 2b. Fine interlocking micro-circuit / seam fissures across the hull
  if (variant !== 'trim') {
    const traceCount = variant === 'enemy' ? 26 : 14;
    for (let i = 0; i < traceCount; i++) {
      let tx = rng() * size;
      let ty = rng() * size;
      const segs = 2 + Math.floor(rng() * 3);
      eCtx.beginPath();
      eCtx.moveTo(tx, ty);
      aCtx.beginPath();
      aCtx.moveTo(tx, ty);
      bCtx.beginPath();
      bCtx.moveTo(tx, ty);
      for (let s = 0; s < segs; s++) {
        const dir = Math.floor(rng() * 4);
        const step = 18 + rng() * 52;
        if (dir === 0) tx += step;
        else if (dir === 1) ty += step;
        else if (dir === 2) {
          tx += step * 0.7;
          ty += step * 0.7;
        } else {
          tx += step * 0.7;
          ty -= step * 0.7;
        }
        eCtx.lineTo(tx, ty);
        aCtx.lineTo(tx, ty);
        bCtx.lineTo(tx, ty);
      }
      aCtx.strokeStyle = 'rgba(10,12,16,0.62)';
      aCtx.lineWidth = 1.6;
      aCtx.stroke();
      bCtx.strokeStyle = '#242424';
      bCtx.lineWidth = 2.0;
      bCtx.stroke();
      eCtx.strokeStyle = variant === 'enemy' ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.38)';
      eCtx.lineWidth = variant === 'enemy' ? 1.5 : 1.0;
      eCtx.stroke();
    }
  }

  // 3. Diagonal micro-scratches & chipped bare-metal edge wear
  const scratchCount = variant === 'enemy' ? 190 : variant === 'trim' ? 95 : 140;
  for (let i = 0; i < scratchCount; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const angle = (rng() - 0.5) * Math.PI * 0.85;
    const len = 8 + rng() * 38;
    const ex = sx + Math.cos(angle) * len;
    const ey = sy + Math.sin(angle) * len;
    const bright = rng() > 0.28;

    aCtx.strokeStyle = bright
      ? `rgba(255,255,255,${0.2 + rng() * 0.26})`
      : `rgba(20,24,30,${0.18 + rng() * 0.22})`;
    aCtx.lineWidth = 0.5 + rng() * 0.75;
    aCtx.beginPath();
    aCtx.moveTo(sx, sy);
    aCtx.lineTo(ex, ey);
    aCtx.stroke();

    bCtx.strokeStyle = bright ? 'rgba(65,65,65,0.65)' : 'rgba(55,55,55,0.5)';
    bCtx.lineWidth = 0.9;
    bCtx.beginPath();
    bCtx.moveTo(sx, sy);
    bCtx.lineTo(ex, ey);
    bCtx.stroke();

    // Scratches expose shinier bare metal (lower roughness)
    rCtx.strokeStyle = 'rgba(32,32,32,0.75)';
    rCtx.lineWidth = 1.1;
    rCtx.beginPath();
    rCtx.moveTo(sx, sy);
    rCtx.lineTo(ex, ey);
    rCtx.stroke();
  }

  // 4. Subtle heat/soot weathering patches on enemy & player hulls
  if (variant !== 'trim') {
    const blotches = variant === 'enemy' ? 22 : 12;
    for (let i = 0; i < blotches; i++) {
      const bx = rng() * size;
      const by = rng() * size;
      const br = 24 + rng() * 58;
      const grad = aCtx.createRadialGradient(bx, by, 2, bx, by, br);
      grad.addColorStop(0, `rgba(16,18,22,${variant === 'enemy' ? 0.26 : 0.14})`);
      grad.addColorStop(1, 'rgba(16,18,22,0)');
      aCtx.fillStyle = grad;
      aCtx.beginPath();
      aCtx.arc(bx, by, br, 0, Math.PI * 2);
      aCtx.fill();

      const rGrad = rCtx.createRadialGradient(bx, by, 2, bx, by, br);
      rGrad.addColorStop(0, 'rgba(225,225,225,0.3)');
      rGrad.addColorStop(1, 'rgba(225,225,225,0)');
      rCtx.fillStyle = rGrad;
      rCtx.beginPath();
      rCtx.arc(bx, by, br, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  const repeat = variant === 'trim' ? 1.5 : 1.35;
  return {
    map: finalizeTexture(albedoCanvas, repeat, repeat, true),
    bumpMap: finalizeTexture(bumpCanvas, repeat, repeat, false),
    roughnessMap: finalizeTexture(roughCanvas, repeat, repeat, false),
    emissiveMap: finalizeTexture(emissiveCanvas, repeat, repeat, true),
  };
}

export function getPlayerHullTextures(): HullTextureSet {
  if (!cachedPlayerHull) {
    cachedPlayerHull = buildPlatingSet(0x5a77c1, 'player');
  }
  return cachedPlayerHull;
}

export function getEnemyHullTextures(): HullTextureSet {
  if (!cachedEnemyHull) {
    cachedEnemyHull = buildPlatingSet(0x9e341b, 'enemy');
  }
  return cachedEnemyHull;
}

export function getTrimMetalTextures(): HullTextureSet {
  if (!cachedMetalTrim) {
    cachedMetalTrim = buildPlatingSet(0x284b6e, 'trim');
  }
  return cachedMetalTrim;
}

export function updateShipShaderTime(elapsedSeconds: number): void {
  SHARED_TIME_UNIFORM.value = elapsedSeconds;
}

/**
 * Multi-stage ionized engine exhaust shader with Mach shock diamonds,
 * white-hot core, and feathered outer plasma sheath.
 */
export function createExhaustPlumeMaterial(
  trailHex: number,
  options?: { opacity?: number; coreBoost?: number; speed?: number }
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: SHARED_TIME_UNIFORM,
      uColor: { value: new THREE.Color(trailHex) },
      uCoreColor: { value: new THREE.Color(0xf8fbff) },
      uOpacity: { value: options?.opacity ?? 0.88 },
      uCoreBoost: { value: options?.coreBoost ?? 1.25 },
      uSpeed: { value: options?.speed ?? 26.0 },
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
      uniform vec3 uCoreColor;
      uniform float uOpacity;
      uniform float uCoreBoost;
      uniform float uSpeed;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;

      void main() {
        // After ConeGeometry.rotateX(+PI/2), wide base (nozzle) is at vUv.y = 0
        // and pointed tip (far aft) is at vUv.y = 1.
        float dist = clamp(vUv.y, 0.0, 1.0);
        float lenFade = pow(1.0 - dist, 1.65);
        float nozzleHot = smoothstep(0.32, 0.0, dist);

        vec3 V = normalize(vViewPos);
        float rim = abs(dot(normalize(vNormalV), V));
        float coreMask = pow(rim, 1.35);

        // Animated supersonic Mach shock diamonds pulsing downstream
        float wave = sin(dist * 26.0 - uTime * uSpeed) * 0.5 + 0.5;
        float diamond = pow(wave, 2.2) * (1.0 - dist * 0.75);
        float flicker = 0.9 + 0.1 * sin(uTime * 54.0 + vUv.x * 12.56);

        vec3 col = mix(uColor * 1.15, uCoreColor * uCoreBoost, clamp(nozzleHot * 0.9 + diamond * 0.55 * coreMask, 0.0, 1.0));
        float alpha = uOpacity * lenFade * (0.28 + 0.72 * coreMask) * (0.85 + 0.3 * diamond) * flicker;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Translucent refractive shockwave / overdrive envelope (replaces wireframe cones).
 */
export function createEnergyConeMaterial(hex: number, initialOpacity = 0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: SHARED_TIME_UNIFORM,
      uColor: { value: new THREE.Color(hex) },
      uOpacity: { value: initialOpacity },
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
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;

      void main() {
        vec3 V = normalize(vViewPos);
        float fresnel = pow(1.0 - abs(dot(normalize(vNormalV), V)), 2.4);
        float scan = 0.65 + 0.35 * sin(vUv.y * 28.0 - uTime * 24.0);
        float tip = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float alpha = uOpacity * (0.2 + 0.8 * fresnel) * scan * (0.4 + 0.6 * tip);
        vec3 col = mix(uColor, vec3(0.95, 0.99, 1.0), fresnel * 0.45);
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}
