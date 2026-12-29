import * as THREE from 'three';

export interface EnvPbrSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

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

function finalize(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  aniso: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, aniso);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Industrial metal trench deck: dark bolted steel plates, recessed grates,
 * drainage channels, maintenance seam lines, micro-scuffs, and subtle deck lights.
 */
export function createTrenchFloorTextures(aniso: number): EnvPbrSet {
  const size = 512;
  const rng = mulberry32(0x13579bdf);

  const aC = document.createElement('canvas');
  aC.width = aC.height = size;
  const aCtx = aC.getContext('2d')!;

  const bC = document.createElement('canvas');
  bC.width = bC.height = size;
  const bCtx = bC.getContext('2d')!;

  const rC = document.createElement('canvas');
  rC.width = rC.height = size;
  const rCtx = rC.getContext('2d')!;

  const eC = document.createElement('canvas');
  eC.width = eC.height = size;
  const eCtx = eC.getContext('2d')!;

  // Dark neutral metal base (tinted subtly by arena theme)
  aCtx.fillStyle = '#4a5360';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#a0a0a0';
  rCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Subtle longitudinal brushed steel streaks
  for (let i = 0; i < 650; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 24 + rng() * 96;
    const bright = rng() > 0.5;
    aCtx.strokeStyle = bright ? 'rgba(210,224,240,0.05)' : 'rgba(18,22,28,0.08)';
    aCtx.lineWidth = 0.8 + rng() * 1.1;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.lineTo(x, y + len);
    aCtx.stroke();
  }

  // 4x4 heavy bolted deck plates
  const cols = 4;
  const rows = 4;
  const pw = size / cols;
  const ph = size / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = c * pw;
      const py = r * ph;
      const shift = Math.round((rng() - 0.5) * 24);
      const base = 76 + shift;
      aCtx.fillStyle = `rgb(${base},${base + 6},${base + 14})`;
      aCtx.fillRect(px + 3, py + 3, pw - 6, ph - 6);

      const rough = 128 + Math.round((rng() - 0.5) * 52);
      rCtx.fillStyle = `rgb(${rough},${rough},${rough})`;
      rCtx.fillRect(px + 3, py + 3, pw - 6, ph - 6);

      // Deep recessed seam channel
      aCtx.strokeStyle = '#141921';
      aCtx.lineWidth = 5;
      aCtx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
      bCtx.strokeStyle = '#1c1c1c';
      bCtx.lineWidth = 6;
      bCtx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
      rCtx.strokeStyle = '#ededed';
      rCtx.lineWidth = 6;
      rCtx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

      // Bevel catchlight edge
      aCtx.strokeStyle = 'rgba(180,200,224,0.22)';
      aCtx.lineWidth = 1.5;
      aCtx.strokeRect(px + 5, py + 5, pw - 10, ph - 10);
      bCtx.strokeStyle = '#b6b6b6';
      bCtx.lineWidth = 1.5;
      bCtx.strokeRect(px + 5, py + 5, pw - 10, ph - 10);

      // Recessed vented deck grating bays on alternating tiles
      if ((r + c) % 2 === 0) {
        const gx = px + 18;
        const gy = py + 18;
        const gw = pw - 36;
        const gh = ph - 36;
        aCtx.fillStyle = '#181e27';
        aCtx.fillRect(gx, gy, gw, gh);
        bCtx.fillStyle = '#202020';
        bCtx.fillRect(gx, gy, gw, gh);
        rCtx.fillStyle = '#d8d8d8';
        rCtx.fillRect(gx, gy, gw, gh);

        // Metal slat bars over dark trench recess
        for (let sy = gy + 4; sy < gy + gh - 2; sy += 12) {
          aCtx.fillStyle = '#535e6d';
          aCtx.fillRect(gx + 2, sy, gw - 4, 5);
          bCtx.fillStyle = '#a8a8a8';
          bCtx.fillRect(gx + 2, sy, gw - 4, 5);
          rCtx.fillStyle = '#787878';
          rCtx.fillRect(gx + 2, sy, gw - 4, 5);
        }
        // Cross rib
        aCtx.fillStyle = '#404957';
        aCtx.fillRect(px + pw * 0.5 - 3, gy, 6, gh);
        bCtx.fillStyle = '#a4a4a4';
        bCtx.fillRect(px + pw * 0.5 - 3, gy, 6, gh);
      } else {
        // Corner bolts
        for (const [bx, by] of [
          [px + 12, py + 12],
          [px + pw - 12, py + 12],
          [px + 12, py + ph - 12],
          [px + pw - 12, py + ph - 12],
        ]) {
          aCtx.fillStyle = '#202630';
          aCtx.beginPath();
          aCtx.arc(bx, by, 3, 0, Math.PI * 2);
          aCtx.fill();
          bCtx.fillStyle = '#d2d2d2';
          bCtx.beginPath();
          bCtx.arc(bx, by, 3, 0, Math.PI * 2);
          bCtx.fill();
        }
        // Subtle recessed floor vent strip
        if (rng() > 0.45) {
          aCtx.fillStyle = '#1b2029';
          aCtx.fillRect(px + 26, py + ph * 0.44, pw - 52, 14);
          bCtx.fillStyle = '#242424';
          bCtx.fillRect(px + 26, py + ph * 0.44, pw - 52, 14);
        }
      }

      // Subtle pinprick floor guidance light slit on selected outer seams (tinted via emissive color)
      if ((c === 0 || c === 3) && r % 2 === 0) {
        const lx = c === 0 ? px + 14 : px + pw - 22;
        eCtx.fillStyle = 'rgba(255,255,255,0.68)';
        eCtx.fillRect(lx, py + ph * 0.35, 8, ph * 0.3);
      }
    }
  }

  // Subtle grime & wear streaks along deck
  for (let i = 0; i < 24; i++) {
    const wx = rng() * size;
    const wy = rng() * size;
    const wr = 18 + rng() * 44;
    const g = aCtx.createRadialGradient(wx, wy, 2, wx, wy, wr);
    g.addColorStop(0, 'rgba(12,15,20,0.28)');
    g.addColorStop(1, 'rgba(12,15,20,0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(wx, wy, wr, 0, Math.PI * 2);
    aCtx.fill();
  }

  return {
    map: finalize(aC, 4, 24, aniso, true),
    bumpMap: finalize(bC, 4, 24, aniso, false),
    roughnessMap: finalize(rC, 4, 24, aniso, false),
    emissiveMap: finalize(eC, 4, 24, aniso, true),
  };
}

/**
 * Industrial metal trench bulkhead wall texture: layered steel panels,
 * ventilation louvers, rivets, structural ribs, grime, and tiny lit windows.
 */
export function createTrenchWallTextures(aniso: number): EnvPbrSet {
  const size = 512;
  const rng = mulberry32(0x2468ace1);

  const aC = document.createElement('canvas');
  aC.width = aC.height = size;
  const aCtx = aC.getContext('2d')!;

  const bC = document.createElement('canvas');
  bC.width = bC.height = size;
  const bCtx = bC.getContext('2d')!;

  const rC = document.createElement('canvas');
  rC.width = rC.height = size;
  const rCtx = rC.getContext('2d')!;

  const eC = document.createElement('canvas');
  eC.width = eC.height = size;
  const eCtx = eC.getContext('2d')!;

  aCtx.fillStyle = '#5c6674';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#989898';
  rCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 4;
  const pw = size / cols;
  const ph = size / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = c * pw;
      const py = r * ph;
      const tone = 82 + Math.round((rng() - 0.5) * 32);
      aCtx.fillStyle = `rgb(${tone},${tone + 6},${tone + 13})`;
      aCtx.fillRect(px + 2, py + 2, pw - 4, ph - 4);

      const rv = 112 + Math.round((rng() - 0.5) * 58);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(px + 2, py + 2, pw - 4, ph - 4);

      // Panel seam & bevel
      aCtx.strokeStyle = '#151a22';
      aCtx.lineWidth = 4;
      aCtx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
      bCtx.strokeStyle = '#1e1e1e';
      bCtx.lineWidth = 4.5;
      bCtx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
      rCtx.strokeStyle = '#e5e5e5';
      rCtx.lineWidth = 5;
      rCtx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

      aCtx.strokeStyle = 'rgba(205,220,236,0.22)';
      aCtx.lineWidth = 1.4;
      aCtx.strokeRect(px + 5, py + 5, pw - 10, ph - 10);
      bCtx.strokeStyle = '#b8b8b8';
      bCtx.lineWidth = 1.4;
      bCtx.strokeRect(px + 5, py + 5, pw - 10, ph - 10);

      // Vent louvers inside some panels
      const roll = rng();
      if (roll < 0.32) {
        const vx = px + 18;
        const vy = py + 24;
        const vw = pw - 36;
        aCtx.fillStyle = '#191e27';
        aCtx.fillRect(vx, vy, vw, ph - 48);
        bCtx.fillStyle = '#202020';
        bCtx.fillRect(vx, vy, vw, ph - 48);
        for (let ly = vy + 6; ly < vy + ph - 52; ly += 10) {
          aCtx.fillStyle = '#566170';
          aCtx.fillRect(vx + 3, ly, vw - 6, 4);
          bCtx.fillStyle = '#acacac';
          bCtx.fillRect(vx + 3, ly, vw - 6, 4);
        }
      } else if (roll < 0.66) {
        // Tiny realistic lit bulkhead service windows (warm amber & cool white-blue)
        const winRows = 2 + Math.floor(rng() * 2);
        const winCols = 3 + Math.floor(rng() * 3);
        const ww = (pw - 32) / winCols;
        const wh = (ph - 44) / winRows;
        for (let wr = 0; wr < winRows; wr++) {
          for (let wc = 0; wc < winCols; wc++) {
            const wx = px + 16 + wc * ww + 3;
            const wy = py + 22 + wr * wh + 4;
            const wWidth = Math.max(4, ww - 8);
            const wHeight = Math.max(3, Math.min(7, wh - 9));
            aCtx.fillStyle = '#0e131b';
            aCtx.fillRect(wx, wy, wWidth, wHeight);
            bCtx.fillStyle = '#2a2a2a';
            bCtx.fillRect(wx, wy, wWidth, wHeight);
            if (rng() > 0.38) {
              const warm = rng() > 0.42;
              const bright = 0.45 + rng() * 0.5;
              eCtx.fillStyle = warm
                ? `rgba(255,214,158,${bright})`
                : `rgba(182,226,255,${bright})`;
              eCtx.fillRect(wx + 1, wy + 1, Math.max(2, wWidth - 2), Math.max(2, wHeight - 2));
            }
          }
        }
      } else {
        // Structural inspection hatch with corner rivets
        aCtx.strokeStyle = '#202630';
        aCtx.lineWidth = 2;
        aCtx.strokeRect(px + 20, py + 20, pw - 40, ph - 40);
        bCtx.strokeStyle = '#383838';
        bCtx.lineWidth = 2.4;
        bCtx.strokeRect(px + 20, py + 20, pw - 40, ph - 40);
        for (const [rx, ry] of [
          [px + 10, py + 10],
          [px + pw - 10, py + 10],
          [px + 10, py + ph - 10],
          [px + pw - 10, py + ph - 10],
        ]) {
          bCtx.fillStyle = '#cfcfcf';
          bCtx.beginPath();
          bCtx.arc(rx, ry, 2.5, 0, Math.PI * 2);
          bCtx.fill();
        }
      }
    }
  }

  // Faint grime drip marks
  for (let i = 0; i < 28; i++) {
    const gx = rng() * size;
    const gy = rng() * size;
    const gh = 20 + rng() * 75;
    const grad = aCtx.createLinearGradient(gx, gy, gx, gy + gh);
    grad.addColorStop(0, 'rgba(12,15,20,0.26)');
    grad.addColorStop(1, 'rgba(12,15,20,0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(gx - 3, gy, 6 + rng() * 8, gh);
  }

  return {
    map: finalize(aC, 2, 1.5, aniso, true),
    bumpMap: finalize(bC, 2, 1.5, aniso, false),
    roughnessMap: finalize(rC, 2, 1.5, aniso, false),
    emissiveMap: finalize(eC, 2, 1.5, aniso, true),
  };
}

/**
 * Richer procedural planetary surface maps (albedo + bump) with seamless
 * swirling gas bands, storm eddies, craters, and continents.
 */
export function createRichPlanetTextures(
  baseHex: string,
  bandHex1: string,
  bandHex2: string,
  style: 'gas' | 'rocky' | 'ice' | 'volcanic',
  aniso: number,
  seed: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const w = 512;
  const h = 256;
  const rng = mulberry32(seed);

  const aC = document.createElement('canvas');
  aC.width = w;
  aC.height = h;
  const aCtx = aC.getContext('2d')!;

  const bC = document.createElement('canvas');
  bC.width = w;
  bC.height = h;
  const bCtx = bC.getContext('2d')!;

  aCtx.fillStyle = baseHex;
  aCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  if (style === 'gas') {
    // Multi-frequency turbulent atmospheric bands (seamlessly periodic across X)
    for (let y = 0; y < h; y += 2) {
      const lat = y / h;
      const bandA = Math.sin(lat * Math.PI * 14 + rng() * 0.25);
      const bandB = Math.sin(lat * Math.PI * 30 + 1.2);
      const t = (bandA * 0.65 + bandB * 0.35) * 0.5 + 0.5;
      aCtx.fillStyle = t > 0.5 ? bandHex1 : bandHex2;
      aCtx.globalAlpha = 0.16 + Math.abs(t - 0.5) * 0.65;
      aCtx.fillRect(0, y, w, 3);
      const bv = Math.round(115 + t * 40);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.globalAlpha = 0.3;
      bCtx.fillRect(0, y, w, 3);
    }

    // Swirling storm wisps and polar haze
    for (let i = 0; i < 95; i++) {
      const x = rng() * w;
      const y = 18 + rng() * (h - 36);
      const rx = 18 + rng() * 58;
      const ry = 2 + rng() * 8;
      aCtx.globalAlpha = 0.14 + rng() * 0.24;
      aCtx.fillStyle = i % 3 === 0 ? '#f8fafc' : i % 2 === 0 ? bandHex1 : bandHex2;
      // Draw wrapped across seam
      for (const ox of [-w, 0, w]) {
        if (x + ox + rx < 0 || x + ox - rx > w) continue;
        aCtx.beginPath();
        aCtx.ellipse(x + ox, y, rx, ry, (rng() - 0.5) * 0.08, 0, Math.PI * 2);
        aCtx.fill();
      }
    }

    // One prominent anticyclone storm eye
    const sx = w * (0.28 + rng() * 0.44);
    const sy = h * (0.36 + rng() * 0.28);
    const grad = aCtx.createRadialGradient(sx, sy, 3, sx, sy, 28);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.45, bandHex2);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.globalAlpha = 0.55;
    aCtx.fillStyle = grad;
    aCtx.beginPath();
    aCtx.ellipse(sx, sy, 30, 14, 0, 0, Math.PI * 2);
    aCtx.fill();

    // Subtle polar darkening
    const polarTop = aCtx.createLinearGradient(0, 0, 0, 44);
    polarTop.addColorStop(0, 'rgba(8,14,24,0.52)');
    polarTop.addColorStop(1, 'rgba(8,14,24,0)');
    aCtx.globalAlpha = 1;
    aCtx.fillStyle = polarTop;
    aCtx.fillRect(0, 0, w, 44);
    const polarBot = aCtx.createLinearGradient(0, h - 44, 0, h);
    polarBot.addColorStop(0, 'rgba(8,14,24,0)');
    polarBot.addColorStop(1, 'rgba(8,14,24,0.52)');
    aCtx.fillStyle = polarBot;
    aCtx.fillRect(0, h - 44, w, 44);
  } else {
    // Rocky / Ice / Volcanic plains & maria mottling
    for (let i = 0; i < 65; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const rad = 14 + rng() * 52;
      aCtx.globalAlpha = 0.2 + rng() * 0.25;
      aCtx.fillStyle = i % 2 === 0 ? bandHex1 : bandHex2;
      for (const ox of [-w, 0, w]) {
        if (x + ox + rad < 0 || x + ox - rad > w) continue;
        aCtx.beginPath();
        aCtx.ellipse(x + ox, y, rad, rad * (0.5 + rng() * 0.45), rng() * Math.PI, 0, Math.PI * 2);
        aCtx.fill();
      }
      bCtx.globalAlpha = 0.22;
      bCtx.fillStyle = i % 2 === 0 ? '#686868' : '#a8a8a8';
      for (const ox of [-w, 0, w]) {
        if (x + ox + rad < 0 || x + ox - rad > w) continue;
        bCtx.beginPath();
        bCtx.ellipse(x + ox, y, rad, rad * 0.72, 0, 0, Math.PI * 2);
        bCtx.fill();
      }
    }

    // Multi-scale impact craters with bright ejecta rims
    const craters = style === 'rocky' ? 58 : 26;
    for (let i = 0; i < craters; i++) {
      const cx = rng() * w;
      const cy = 14 + rng() * (h - 28);
      const r = 3 + rng() * 14;
      for (const ox of [-w, 0, w]) {
        if (cx + ox + r * 2 < 0 || cx + ox - r * 2 > w) continue;
        aCtx.globalAlpha = 0.34;
        aCtx.fillStyle = 'rgba(10,14,20,0.65)';
        aCtx.beginPath();
        aCtx.arc(cx + ox, cy, r, 0, Math.PI * 2);
        aCtx.fill();
        aCtx.strokeStyle = 'rgba(255,255,255,0.28)';
        aCtx.lineWidth = Math.max(0.8, r * 0.16);
        aCtx.stroke();

        bCtx.globalAlpha = 0.55;
        bCtx.fillStyle = '#383838';
        bCtx.beginPath();
        bCtx.arc(cx + ox, cy, r, 0, Math.PI * 2);
        bCtx.fill();
        bCtx.strokeStyle = '#d4d4d4';
        bCtx.lineWidth = Math.max(1, r * 0.22);
        bCtx.stroke();
      }
    }

    // Fractured rifts for ice / lava fissures for volcanic
    if (style === 'ice' || style === 'volcanic') {
      const lines = style === 'volcanic' ? 32 : 24;
      aCtx.globalAlpha = style === 'volcanic' ? 0.75 : 0.45;
      aCtx.strokeStyle = style === 'volcanic' ? '#fb923c' : '#e0f2fe';
      for (let i = 0; i < lines; i++) {
        let lx = rng() * w;
        let ly = rng() * h;
        aCtx.lineWidth = 0.8 + rng() * 1.8;
        aCtx.beginPath();
        aCtx.moveTo(lx, ly);
        for (let s = 0; s < 5; s++) {
          lx += (rng() - 0.5) * 40;
          ly += (rng() - 0.5) * 26;
          aCtx.lineTo(lx, ly);
        }
        aCtx.stroke();
      }
    }
  }

  aCtx.globalAlpha = 1;
  bCtx.globalAlpha = 1;

  const map = new THREE.CanvasTexture(aC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, aniso);

  const bumpMap = new THREE.CanvasTexture(bC);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.anisotropy = Math.min(8, aniso);

  return { map, bumpMap };
}

/**
 * Radial dust-and-ice planetary ring texture with Cassini-style gaps and feathered edges.
 */
export function createPlanetaryRingTexture(hexColor: string, seed = 42): THREE.CanvasTexture {
  const w = 512;
  const h = 16;
  const rng = mulberry32(seed);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const col = new THREE.Color(hexColor);

  for (let x = 0; x < w; x++) {
    const t = x / (w - 1);
    const edgeFade = Math.sin(t * Math.PI);
    const innerSoft = THREE.MathUtils.smoothstep(t, 0.0, 0.14);
    const outerSoft = 1 - THREE.MathUtils.smoothstep(t, 0.84, 1.0);
    // Realistic Cassini-style orbital gaps
    const gap1 = t > 0.58 && t < 0.64 ? 0.14 : 1.0;
    const gap2 = t > 0.28 && t < 0.31 ? 0.32 : 1.0;
    const fineBand =
      0.55 +
      0.28 * Math.sin(t * 95) +
      0.17 * Math.sin(t * 230 + rng() * 0.4);
    const alpha = Math.max(0, Math.min(0.92, edgeFade * innerSoft * outerSoft * gap1 * gap2 * fineBand * 0.95));
    const bright = 0.82 + 0.3 * Math.sin(t * 48);
    const r = Math.min(255, Math.round(col.r * 255 * bright));
    const g = Math.min(255, Math.round(col.g * 255 * bright));
    const b = Math.min(255, Math.round(col.b * 255 * bright));
    ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
    ctx.fillRect(x, 0, 1, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Remaps RingGeometry UVs radially (u=0 inner radius, u=1 outer radius)
 * so createPlanetaryRingTexture draws crisp concentric ringlets & gaps.
 */
export function applyRadialRingUvs(geo: THREE.RingGeometry, innerR: number, outerR: number): void {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const span = Math.max(0.001, outerR - innerR);
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i));
    const u = Math.max(0, Math.min(1, (r - innerR) / span));
    uv.setXY(i, u, 0.5);
  }
  uv.needsUpdate = true;
}

/**
 * Soft Fresnel atmospheric halo around planets/moons (sun-lit rim glow).
 */
export function createAtmosphereMaterial(hexColor: number, intensity = 0.72): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(hexColor) },
      uIntensity: { value: intensity },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uOpacity;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vec3 N = normalize(vNormalV);
        vec3 V = normalize(vViewPos);
        // BackSide shell: outer edge has dot(N,V)=0 (alpha 0); hugging the planet limb glows softly
        float rim = max(0.0, -dot(N, V));
        float fresnel = pow(rim, 3.0);
        float alpha = clamp(fresnel * uIntensity * uOpacity * 1.45, 0.0, 0.85);
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(uColor * (1.0 + fresnel * 0.65), alpha);
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
}

/**
 * Soft circular pinpoint star sprite (replaces chunky square Points pixels).
 */
export function createDeepStarTexture(): THREE.CanvasTexture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.24, 'rgba(240,248,255,0.85)');
  grad.addColorStop(0.55, 'rgba(180,210,255,0.2)');
  grad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Deep-space nebula & faint galactic dust sky dome shader (100% procedural, zero network).
 */
export function createNebulaSkyMaterial(colorA: number, colorB: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
      uDeep: { value: new THREE.Color(0x030711) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform vec3 uDeep;
      varying vec3 vDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.52;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        // Subtle tilted galactic plane band crossing the forward vista
        float plane = exp(-pow((d.y * 0.85 - d.x * 0.36 + 0.05) * 3.1, 2.0));
        float n1 = fbm(d * 3.6 + vec3(1.2, 0.4, -0.7));
        float n2 = fbm(d * 7.2 - vec3(0.5, 2.1, 1.4));
        float cloud = smoothstep(0.36, 0.86, n1 * 0.72 + n2 * 0.28);

        float nebulaA = cloud * plane * 0.58;
        float nebulaB = smoothstep(0.45, 0.9, n2) * (0.35 + plane * 0.65) * 0.36;

        // Subtle forward horizon atmospheric wash
        float horizon = exp(-abs(d.y) * 5.2) * smoothstep(0.2, -0.8, d.z) * 0.16;

        vec3 col = uDeep;
        col += uColorA * (nebulaA + horizon * 0.6);
        col += uColorB * nebulaB;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}
