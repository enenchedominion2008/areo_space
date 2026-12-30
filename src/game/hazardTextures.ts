import * as THREE from 'three';

export interface HazardTexSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

const cache = new Map<string, HazardTexSet>();

function rng(seed: number): () => number {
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

function makeCanvases(size = 256): [
  HTMLCanvasElement,
  CanvasRenderingContext2D,
  HTMLCanvasElement,
  CanvasRenderingContext2D,
  HTMLCanvasElement,
  CanvasRenderingContext2D,
] {
  const a = document.createElement('canvas');
  a.width = size;
  a.height = size;
  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const e = document.createElement('canvas');
  e.width = size;
  e.height = size;
  const aCtx = a.getContext('2d')!;
  const bCtx = b.getContext('2d')!;
  const eCtx = e.getContext('2d')!;
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);
  return [a, aCtx, b, bCtx, e, eCtx];
}

export function getBlastWallTextures(): HazardTexSet {
  const key = 'blast_wall';
  if (cache.has(key)) return cache.get(key)!;
  const S = 512;
  const r = rng(104729);
  const [a, aCtx, b, bCtx, e, eCtx] = makeCanvases(S);

  // Base heavy reinforced bulkhead steel
  aCtx.fillStyle = '#243447';
  aCtx.fillRect(0, 0, S, S);
  bCtx.fillStyle = '#787878';
  bCtx.fillRect(0, 0, S, S);

  // Subtle vertical brushed wear & grime streaks
  for (let i = 0; i < 650; i++) {
    const x = r() * S;
    const y = r() * S;
    const h = 24 + r() * 90;
    const light = r() > 0.5;
    const alpha = 0.03 + r() * 0.06;
    aCtx.strokeStyle = light ? `rgba(180,215,245,${alpha})` : `rgba(8,14,22,${alpha * 1.4})`;
    aCtx.lineWidth = 1 + r() * 2;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.lineTo(x, y + h);
    aCtx.stroke();
  }

  // Interlocking armored bulkhead plates (4x4 grid with beveled edges & bolts)
  const cols = 4;
  const rows = 4;
  const pw = S / cols;
  const ph = S / rows;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const px = col * pw;
      const py = row * ph;
      const shade = Math.round(30 + (r() - 0.5) * 18);
      aCtx.fillStyle = `rgb(${shade + 6}, ${shade + 22}, ${shade + 42})`;
      aCtx.fillRect(px + 4, py + 4, pw - 8, ph - 8);

      // Raised bevel inner plate
      aCtx.strokeStyle = 'rgba(130, 185, 230, 0.35)';
      aCtx.lineWidth = 2;
      aCtx.strokeRect(px + 6, py + 6, pw - 12, ph - 12);

      // Recessed dark weld seam
      aCtx.strokeStyle = '#09111a';
      aCtx.lineWidth = 5;
      aCtx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

      bCtx.fillStyle = '#9c9c9c';
      bCtx.fillRect(px + 6, py + 6, pw - 12, ph - 12);
      bCtx.strokeStyle = '#1d1d1d';
      bCtx.lineWidth = 7;
      bCtx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

      // Cross stiffening ribs inside alternating plates
      if ((row + col) % 2 === 0) {
        aCtx.strokeStyle = 'rgba(12, 20, 30, 0.65)';
        aCtx.lineWidth = 4;
        aCtx.beginPath();
        aCtx.moveTo(px + 14, py + ph * 0.5);
        aCtx.lineTo(px + pw - 14, py + ph * 0.5);
        aCtx.stroke();
        bCtx.strokeStyle = '#d4d4d4';
        bCtx.lineWidth = 6;
        bCtx.beginPath();
        bCtx.moveTo(px + 14, py + ph * 0.5);
        bCtx.lineTo(px + pw - 14, py + ph * 0.5);
        bCtx.stroke();
      } else {
        // Slotted cooling vent + faint cyan internal backlight
        for (let v = 0; v < 4; v++) {
          const vy = py + 28 + v * 20;
          aCtx.fillStyle = '#0b1622';
          aCtx.fillRect(px + 22, vy, pw - 44, 9);
          bCtx.fillStyle = '#222222';
          bCtx.fillRect(px + 22, vy, pw - 44, 9);
          eCtx.fillStyle = v === 1 || v === 2 ? '#1f8ac0' : '#0b4b70';
          eCtx.fillRect(px + 25, vy + 2, pw - 50, 5);
        }
      }

      // Corner rivets/bolts
      const bolts: Array<[number, number]> = [
        [px + 13, py + 13],
        [px + pw - 13, py + 13],
        [px + 13, py + ph - 13],
        [px + pw - 13, py + ph - 13],
        [px + pw * 0.5, py + 13],
        [px + pw * 0.5, py + ph - 13],
      ];
      for (const [bx, by] of bolts) {
        aCtx.fillStyle = '#607a94';
        aCtx.beginPath();
        aCtx.arc(bx, by, 3.6, 0, Math.PI * 2);
        aCtx.fill();
        aCtx.fillStyle = '#111b26';
        aCtx.beginPath();
        aCtx.arc(bx + 1, by + 1, 1.4, 0, Math.PI * 2);
        aCtx.fill();
        bCtx.fillStyle = '#e5e5e5';
        bCtx.beginPath();
        bCtx.arc(bx, by, 3.8, 0, Math.PI * 2);
        bCtx.fill();
      }
    }
  }

  // Horizontal heavy amber-black caution stripe band across lower-middle seam
  const bandY = S * 0.44;
  const bandH = 34;
  aCtx.save();
  aCtx.beginPath();
  aCtx.rect(0, bandY, S, bandH);
  aCtx.clip();
  aCtx.fillStyle = '#0e1318';
  aCtx.fillRect(0, bandY, S, bandH);
  aCtx.fillStyle = '#eab308';
  for (let x = -60; x < S + 60; x += 48) {
    aCtx.beginPath();
    aCtx.moveTo(x, bandY + bandH);
    aCtx.lineTo(x + 24, bandY + bandH);
    aCtx.lineTo(x + 44, bandY);
    aCtx.lineTo(x + 20, bandY);
    aCtx.closePath();
    aCtx.fill();
  }
  aCtx.restore();
  eCtx.fillStyle = '#6e4c00';
  eCtx.fillRect(0, bandY + 12, S, 10);

  // Scratched border line along hazard band
  aCtx.strokeStyle = '#090d12';
  aCtx.lineWidth = 4;
  aCtx.beginPath();
  aCtx.moveTo(0, bandY);
  aCtx.lineTo(S, bandY);
  aCtx.moveTo(0, bandY + bandH);
  aCtx.lineTo(S, bandY + bandH);
  aCtx.stroke();

  const set: HazardTexSet = {
    map: finalize(a, 1.6, 1.15, true),
    bumpMap: finalize(b, 1.6, 1.15, false),
    emissiveMap: finalize(e, 1.6, 1.15, true),
  };
  cache.set(key, set);
  return set;
}

export function getHazardStripeTexture(): HazardTexSet {
  const key = 'hazard_stripe';
  if (cache.has(key)) return cache.get(key)!;
  const S = 256;
  const [a, aCtx, b, bCtx, e, eCtx] = makeCanvases(S);

  aCtx.fillStyle = '#12151a';
  aCtx.fillRect(0, 0, S, S);
  aCtx.fillStyle = '#f59e0b';
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, S, S);
  for (let i = -S; i < S * 2; i += 64) {
    aCtx.beginPath();
    aCtx.moveTo(i, S);
    aCtx.lineTo(i + 32, S);
    aCtx.lineTo(i + 32 + S, 0);
    aCtx.lineTo(i + S, 0);
    aCtx.closePath();
    aCtx.fill();

    eCtx.fillStyle = '#b45309';
    eCtx.beginPath();
    eCtx.moveTo(i + 6, S);
    eCtx.lineTo(i + 26, S);
    eCtx.lineTo(i + 26 + S, 0);
    eCtx.lineTo(i + 6 + S, 0);
    eCtx.closePath();
    eCtx.fill();
  }
  const set: HazardTexSet = {
    map: finalize(a, 1, 3, true),
    bumpMap: finalize(b, 1, 3, false),
    emissiveMap: finalize(e, 1, 3, true),
  };
  cache.set(key, set);
  return set;
}

export function getAsteroidRockTextures(): HazardTexSet {
  const key = 'asteroid_rock';
  if (cache.has(key)) return cache.get(key)!;
  const S = 256;
  const r = rng(49281);
  const [a, aCtx, b, bCtx, e, eCtx] = makeCanvases(S);

  aCtx.fillStyle = '#3b2e4c';
  aCtx.fillRect(0, 0, S, S);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, S, S);

  // Rocky mottling patches
  for (let i = 0; i < 180; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 6 + r() * 24;
    const v = Math.round(42 + r() * 44);
    aCtx.fillStyle = `rgba(${v + 12}, ${v}, ${v + 28}, 0.35)`;
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();
    const bv = Math.round(90 + r() * 90);
    bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.45)`;
    bCtx.beginPath();
    bCtx.arc(x, y, rad * 0.9, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Impact craters with bright rim & shadowed pit
  for (let i = 0; i < 22; i++) {
    const cx = r() * S;
    const cy = r() * S;
    const rad = 6 + r() * 18;
    aCtx.fillStyle = 'rgba(20, 12, 28, 0.72)';
    aCtx.beginPath();
    aCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    aCtx.fill();
    aCtx.strokeStyle = 'rgba(130, 102, 162, 0.55)';
    aCtx.lineWidth = 2;
    aCtx.stroke();

    bCtx.fillStyle = '#252525';
    bCtx.beginPath();
    bCtx.arc(cx, cy, rad * 0.85, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.strokeStyle = '#ececec';
    bCtx.lineWidth = 3;
    bCtx.stroke();
  }

  // Glowing violet ore veins
  for (let i = 0; i < 9; i++) {
    let x = r() * S;
    let y = r() * S;
    eCtx.strokeStyle = i % 2 === 0 ? '#c084fc' : '#a855f7';
    eCtx.lineWidth = 2.2;
    eCtx.beginPath();
    eCtx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (r() - 0.5) * 38;
      y += (r() - 0.5) * 38;
      eCtx.lineTo(x, y);
    }
    eCtx.stroke();
  }

  const set: HazardTexSet = {
    map: finalize(a, 1.5, 1.5, true),
    bumpMap: finalize(b, 1.5, 1.5, false),
    emissiveMap: finalize(e, 1.5, 1.5, true),
  };
  cache.set(key, set);
  return set;
}

export function getMagmaTextures(): HazardTexSet {
  const key = 'magma';
  if (cache.has(key)) return cache.get(key)!;
  const S = 256;
  const r = rng(77411);
  const [a, aCtx, b, bCtx, e, eCtx] = makeCanvases(S);

  aCtx.fillStyle = '#24100d';
  aCtx.fillRect(0, 0, S, S);
  bCtx.fillStyle = '#bcbcbc';
  bCtx.fillRect(0, 0, S, S);
  eCtx.fillStyle = '#3d0800';
  eCtx.fillRect(0, 0, S, S);

  // Cracked volcanic basalt rivers of molten lava
  for (let i = 0; i < 18; i++) {
    let x = r() * S;
    let y = r() * S;
    const width = 4 + r() * 8;
    aCtx.strokeStyle = '#ff6b1a';
    aCtx.lineWidth = width;
    bCtx.strokeStyle = '#141414';
    bCtx.lineWidth = width + 2;
    eCtx.strokeStyle = i % 3 === 0 ? '#fde047' : '#ff4500';
    eCtx.lineWidth = width;

    aCtx.beginPath();
    bCtx.beginPath();
    eCtx.beginPath();
    aCtx.moveTo(x, y);
    bCtx.moveTo(x, y);
    eCtx.moveTo(x, y);
    for (let s = 0; s < 6; s++) {
      x += (r() - 0.5) * 48;
      y += 28 + r() * 24;
      aCtx.lineTo(x, y);
      bCtx.lineTo(x, y);
      eCtx.lineTo(x, y);
    }
    aCtx.stroke();
    bCtx.stroke();
    eCtx.stroke();
  }

  const set: HazardTexSet = {
    map: finalize(a, 1.5, 2.0, true),
    bumpMap: finalize(b, 1.5, 2.0, false),
    emissiveMap: finalize(e, 1.5, 2.0, true),
  };
  cache.set(key, set);
  return set;
}

export function getIceCrystalTextures(): HazardTexSet {
  const key = 'ice_crystal';
  if (cache.has(key)) return cache.get(key)!;
  const S = 256;
  const r = rng(31853);
  const [a, aCtx, b, bCtx, e, eCtx] = makeCanvases(S);

  aCtx.fillStyle = '#9fe9ff';
  aCtx.fillRect(0, 0, S, S);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, S, S);

  for (let i = 0; i < 42; i++) {
    const x1 = r() * S;
    const y1 = r() * S;
    const x2 = x1 + (r() - 0.5) * 90;
    const y2 = y1 + (r() - 0.5) * 90;
    const x3 = x1 + (r() - 0.5) * 90;
    const y3 = y1 + (r() - 0.5) * 90;
    const bright = r() > 0.4;
    aCtx.fillStyle = bright ? 'rgba(235,252,255,0.45)' : 'rgba(14,165,233,0.28)';
    aCtx.beginPath();
    aCtx.moveTo(x1, y1);
    aCtx.lineTo(x2, y2);
    aCtx.lineTo(x3, y3);
    aCtx.closePath();
    aCtx.fill();

    aCtx.strokeStyle = 'rgba(255,255,255,0.55)';
    aCtx.lineWidth = 1.2;
    aCtx.stroke();

    bCtx.fillStyle = bright ? '#d8d8d8' : '#4a4a4a';
    bCtx.beginPath();
    bCtx.moveTo(x1, y1);
    bCtx.lineTo(x2, y2);
    bCtx.lineTo(x3, y3);
    bCtx.closePath();
    bCtx.fill();
  }
  eCtx.fillStyle = '#084c73';
  eCtx.fillRect(0, 0, S, S);

  const set: HazardTexSet = {
    map: finalize(a, 1, 1.8, true),
    bumpMap: finalize(b, 1, 1.8, false),
    emissiveMap: finalize(e, 1, 1.8, true),
  };
  cache.set(key, set);
  return set;
}

export function getCargoContainerTexture(): HazardTexSet {
  const key = 'cargo_container';
  if (cache.has(key)) return cache.get(key)!;
  const S = 256;
  const [a, aCtx, b, bCtx] = makeCanvases(S);

  aCtx.fillStyle = '#d4d4d8';
  aCtx.fillRect(0, 0, S, S);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, S, S);

  // Corrugated steel ribs
  for (let x = 12; x < S - 12; x += 16) {
    aCtx.fillStyle = 'rgba(0,0,0,0.22)';
    aCtx.fillRect(x, 10, 6, S - 20);
    aCtx.fillStyle = 'rgba(255,255,255,0.28)';
    aCtx.fillRect(x + 6, 10, 4, S - 20);

    bCtx.fillStyle = '#252525';
    bCtx.fillRect(x, 10, 7, S - 20);
    bCtx.fillStyle = '#e5e5e5';
    bCtx.fillRect(x + 7, 10, 7, S - 20);
  }
  // Structural steel outer frame
  aCtx.strokeStyle = '#334155';
  aCtx.lineWidth = 14;
  aCtx.strokeRect(4, 4, S - 8, S - 8);
  bCtx.strokeStyle = '#f0f0f0';
  bCtx.lineWidth = 14;
  bCtx.strokeRect(4, 4, S - 8, S - 8);

  const set: HazardTexSet = {
    map: finalize(a, 1, 1, true),
    bumpMap: finalize(b, 1, 1, false),
  };
  cache.set(key, set);
  return set;
}
