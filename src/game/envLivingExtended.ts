import * as THREE from 'three';
import { mergeNormalizedGeometries } from './geometryMerge';
import type { ResolvedGraphicsQuality } from './graphics';
import type { ArenaThemeId } from './types';

export interface ExtendedLivingArena {
  id: ArenaThemeId;
  group: THREE.Group;
  setQuality(q: ResolvedGraphicsQuality): void;
  update(dt: number, scrollSpeed: number, alpha: number, elapsed: number, camQ: THREE.Quaternion): void;
  dispose(): void;
}

const _m4 = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _col = new THREE.Color();

function createSoftGlowTex(inner: string, mid: string): THREE.CanvasTexture {
  const size = 96;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, inner);
  g.addColorStop(0.45, mid);
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLavaRiverTex(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#240502';
  ctx.fillRect(0, 0, w, h);

  // Flowing incandescent magma veins
  for (let i = 0; i < 6; i++) {
    ctx.strokeStyle = i % 2 === 0 ? '#ff5500' : '#ffaa22';
    ctx.lineWidth = 10 + (i % 3) * 8;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    const baseX = 36 + i * 36;
    for (let y = 0; y <= h; y += 16) {
      const wave = Math.sin((y / h) * Math.PI * 2 * (1 + (i % 2)) + i * 1.4) * 20;
      if (y === 0) ctx.moveTo(baseX + wave, y);
      else ctx.lineTo(baseX + wave, y);
    }
    ctx.stroke();
  }
  // White-hot narrow molten core threads
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = '#fff0a0';
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    const baseX = 48 + i * 54;
    for (let y = 0; y <= h; y += 16) {
      const wave = Math.sin((y / h) * Math.PI * 4 + i * 2.1) * 14;
      if (y === 0) ctx.moveTo(baseX + wave, y);
      else ctx.lineTo(baseX + wave, y);
    }
    ctx.stroke();
  }
  // Cooled basalt crust islands
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = '#180604';
  for (let k = 0; k < 28; k++) {
    const rx = ((k * 73) % w);
    const ry = ((k * 139) % h);
    ctx.beginPath();
    ctx.ellipse(rx, ry, 10 + (k % 14), 16 + (k % 22), (k % 5) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

class BaseArena {
  public readonly group = new THREE.Group();
  protected quality: ResolvedGraphicsQuality = 'medium';
  protected geos: THREE.BufferGeometry[] = [];
  protected mats: THREE.Material[] = [];
  protected texs: THREE.Texture[] = [];

  public dispose(): void {
    this.geos.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
    this.texs.forEach((t) => t.dispose());
  }
}

// ─── 1. CRYO PRISM: Ice cliffs, crystal spires, aurora arcs, falling snow ───
class CryoPrismArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'cryo_prism';
  private spireIM: THREE.InstancedMesh;
  private spireData: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rz: number }> = [];
  private snowIM: THREE.InstancedMesh;
  private snowMat: THREE.MeshBasicMaterial;
  private snowData: Array<{ x: number; y: number; z: number; vx: number; vy: number; sz: number; phase: number }> = [];
  private mistIM: THREE.InstancedMesh;
  private mistMat: THREE.MeshBasicMaterial;
  private mistData: Array<{ x: number; y: number; z: number; sz: number; phase: number }> = [];
  private auroraMat: THREE.MeshBasicMaterial;
  private auroraMesh: THREE.Mesh;

  constructor() {
    super();
    const crystalGeo = mergeNormalizedGeometries([
      {
        geometry: new THREE.ConeGeometry(1.1, 7.2, 6),
        matrix: new THREE.Matrix4().makeTranslation(0, 3.6, 0),
      },
      {
        geometry: new THREE.ConeGeometry(0.65, 4.4, 5),
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(0.85, 2.0, 0.4),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0.18, 0.4, -0.36)),
          new THREE.Vector3(1, 1, 1)
        ),
      },
      {
        geometry: new THREE.ConeGeometry(0.55, 3.5, 5),
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(-0.7, 1.5, -0.5),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.22, -0.3, 0.34)),
          new THREE.Vector3(1, 1, 1)
        ),
      },
    ]);
    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc,
      emissive: 0x0e4d6c,
      emissiveIntensity: 0.45,
      metalness: 0.15,
      roughness: 0.18,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.88,
    });
    this.geos.push(crystalGeo);
    this.mats.push(crystalMat);

    const spireCount = 26;
    this.spireIM = new THREE.InstancedMesh(crystalGeo, crystalMat, spireCount);
    this.spireIM.frustumCulled = false;
    for (let i = 0; i < spireCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const d = {
        x: side * (16.2 + (i % 4) * 2.8),
        y: -7.8 + (i % 3) * 0.6,
        z: 58 - Math.floor(i / 2) * 16.5,
        sx: 0.9 + (i % 3) * 0.35,
        sy: 1.0 + (i % 4) * 0.42,
        sz: 0.9 + (i % 3) * 0.35,
        rz: -side * (0.08 + (i % 3) * 0.08),
      };
      this.spireData.push(d);
      _col.setHex(i % 3 === 0 ? 0xe0f2fe : i % 3 === 1 ? 0x67e8f9 : 0x38bdf8);
      this.spireIM.setColorAt(i, _col);
    }
    if (this.spireIM.instanceColor) this.spireIM.instanceColor.needsUpdate = true;
    this.group.add(this.spireIM);

    // Falling snow particles
    const snowTex = createSoftGlowTex('rgba(240,250,255,0.95)', 'rgba(186,230,253,0.45)');
    const snowGeo = new THREE.PlaneGeometry(1, 1);
    this.snowMat = new THREE.MeshBasicMaterial({
      map: snowTex,
      color: 0xe0f7ff,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.texs.push(snowTex);
    this.geos.push(snowGeo);
    this.mats.push(this.snowMat);

    const snowCount = 220;
    this.snowIM = new THREE.InstancedMesh(snowGeo, this.snowMat, snowCount);
    this.snowIM.frustumCulled = false;
    this.snowIM.renderOrder = 8;
    for (let i = 0; i < snowCount; i++) {
      this.snowData.push({
        x: (Math.random() - 0.5) * 58,
        y: -8 + Math.random() * 32,
        z: -110 + Math.random() * 145,
        vx: -1.6 + (Math.random() - 0.5) * 2.4,
        vy: -(4.2 + Math.random() * 5.2),
        sz: 0.24 + Math.random() * 0.42,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.group.add(this.snowIM);

    // Low frost mist wisps
    const mistTex = createSoftGlowTex('rgba(200,242,255,0.55)', 'rgba(120,200,235,0.22)');
    this.mistMat = new THREE.MeshBasicMaterial({
      map: mistTex,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.texs.push(mistTex);
    this.mats.push(this.mistMat);
    const mistCount = 24;
    this.mistIM = new THREE.InstancedMesh(snowGeo, this.mistMat, mistCount);
    this.mistIM.frustumCulled = false;
    for (let i = 0; i < mistCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.mistData.push({
        x: side * (13.5 + Math.random() * 6),
        y: -6.2 + Math.random() * 2.5,
        z: -120 + i * 7.5,
        sz: 5.5 + Math.random() * 3.5,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.group.add(this.mistIM);

    // Overhead shimmering polar aurora ribbon
    const auroraGeo = new THREE.TorusGeometry(36, 4.2, 6, 40, Math.PI * 0.8);
    this.auroraMat = new THREE.MeshBasicMaterial({
      color: 0x38f2c8,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.geos.push(auroraGeo);
    this.mats.push(this.auroraMat);
    this.auroraMesh = new THREE.Mesh(auroraGeo, this.auroraMat);
    this.auroraMesh.position.set(0, 6, -108);
    this.auroraMesh.rotation.z = Math.PI * 0.1;
    this.auroraMesh.scale.set(1.2, 0.72, 2.2);
    this.group.add(this.auroraMesh);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    const isLow = q === 'low';
    this.spireIM.visible = !isLow;
    this.snowIM.visible = !isLow;
    this.auroraMesh.visible = !isLow;
    this.mistIM.visible = q === 'high';
  }

  public update(dt: number, scrollSpeed: number, alpha: number, elapsed: number, camQ: THREE.Quaternion): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';

    const spCount = isHigh ? this.spireData.length : 14;
    for (let i = 0; i < this.spireData.length; i++) {
      if (i >= spCount) {
        _m4.makeScale(0, 0, 0);
        this.spireIM.setMatrixAt(i, _m4);
        continue;
      }
      const d = this.spireData[i];
      d.z += scrollSpeed * dt;
      if (d.z > 65) d.z -= 214;
      _e.set(0, 0, d.rz);
      _q.setFromEuler(_e);
      _m4.compose(_v.set(d.x, d.y, d.z), _q, _s.set(d.sx, d.sy, d.sz));
      this.spireIM.setMatrixAt(i, _m4);
    }
    this.spireIM.instanceMatrix.needsUpdate = true;

    this.snowMat.opacity = 0.8 * alpha;
    const snCount = isHigh ? this.snowData.length : 90;
    for (let i = 0; i < this.snowData.length; i++) {
      if (i >= snCount) {
        _m4.makeScale(0, 0, 0);
        this.snowIM.setMatrixAt(i, _m4);
        continue;
      }
      const p = this.snowData[i];
      p.x += (p.vx + Math.sin(elapsed * 1.4 + p.phase) * 1.2) * dt;
      p.y += p.vy * dt;
      p.z += scrollSpeed * 0.55 * dt;
      if (p.y < -8 || p.z > 32) {
        p.x = (Math.random() - 0.5) * 58;
        p.y = 20 + Math.random() * 6;
        p.z = -110 + Math.random() * 120;
      }
      _m4.compose(_v.set(p.x, p.y, p.z), camQ, _s.set(p.sz, p.sz, 1));
      this.snowIM.setMatrixAt(i, _m4);
    }
    this.snowIM.instanceMatrix.needsUpdate = true;

    if (isHigh) {
      this.mistMat.opacity = 0.2 * alpha;
      for (let i = 0; i < this.mistData.length; i++) {
        const m = this.mistData[i];
        m.z += scrollSpeed * 0.85 * dt;
        if (m.z > 55) m.z -= 180;
        const bob = Math.sin(elapsed * 0.9 + m.phase) * 0.5;
        _m4.compose(_v.set(m.x, m.y + bob, m.z), camQ, _s.set(m.sz, m.sz * 0.72, 1));
        this.mistIM.setMatrixAt(i, _m4);
      }
      this.mistIM.instanceMatrix.needsUpdate = true;
    }

    this.auroraMat.opacity = alpha * (0.1 + 0.06 * Math.sin(elapsed * 0.85));
    this.auroraMesh.rotation.y = Math.sin(elapsed * 0.35) * 0.14;
  }
}

// ─── 2. BIOLUM ABYSS: Glowing alien flora, floating jellyfish, drifting spores ───
class BiolumAbyssArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'biolum_abyss';
  private stalkIM: THREE.InstancedMesh;
  private capIM: THREE.InstancedMesh;
  private floraData: Array<{ x: number; y: number; z: number; h: number; lean: number; phase: number; hex: number }> = [];
  private jellyIM: THREE.InstancedMesh;
  private jellyData: Array<{ x: number; y: number; z: number; phase: number; vy: number; scale: number; hex: number }> = [];
  private sporeIM: THREE.InstancedMesh;
  private sporeMat: THREE.MeshBasicMaterial;
  private sporeData: Array<{ x: number; y: number; z: number; vy: number; sz: number; phase: number; hex: number }> = [];

  constructor() {
    super();
    const stalkGeo = new THREE.CylinderGeometry(0.18, 0.45, 1, 7);
    stalkGeo.translate(0, 0.5, 0);
    const stalkMat = new THREE.MeshStandardMaterial({
      color: 0x0a2534,
      emissive: 0x0b3a4a,
      emissiveIntensity: 0.3,
      roughness: 0.68,
    });
    const capGeo = new THREE.SphereGeometry(1.15, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65);
    const capMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.geos.push(stalkGeo, capGeo);
    this.mats.push(stalkMat, capMat);

    const floraCount = 24;
    this.stalkIM = new THREE.InstancedMesh(stalkGeo, stalkMat, floraCount);
    this.capIM = new THREE.InstancedMesh(capGeo, capMat, floraCount);
    this.stalkIM.frustumCulled = false;
    this.capIM.frustumCulled = false;
    for (let i = 0; i < floraCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const hex = i % 3 === 0 ? 0x2dd4bf : i % 3 === 1 ? 0x38bdf8 : 0xa855f7;
      this.floraData.push({
        x: side * (15.8 + (i % 4) * 2.2),
        y: -7.5,
        z: 56 - Math.floor(i / 2) * 18,
        h: 5.5 + (i % 4) * 2.4,
        lean: -side * (0.14 + (i % 3) * 0.08),
        phase: i * 0.9,
        hex,
      });
      _col.setHex(hex);
      this.capIM.setColorAt(i, _col);
    }
    if (this.capIM.instanceColor) this.capIM.instanceColor.needsUpdate = true;
    this.group.add(this.stalkIM, this.capIM);

    // Floating bioluminescent jellyfish creatures (bell + 4 trailing tentacles merged)
    const jellyParts: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [
      {
        geometry: new THREE.SphereGeometry(0.95, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.62),
        matrix: new THREE.Matrix4(),
      },
    ];
    for (let t = 0; t < 4; t++) {
      const a = (t / 4) * Math.PI * 2;
      jellyParts.push({
        geometry: new THREE.CylinderGeometry(0.06, 0.015, 2.3, 4),
        matrix: new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.36, -1.15, Math.sin(a) * 0.36),
      });
    }
    const jellyGeo = mergeNormalizedGeometries(jellyParts);
    const jellyMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.geos.push(jellyGeo);
    this.mats.push(jellyMat);

    const jellyCount = 14;
    this.jellyIM = new THREE.InstancedMesh(jellyGeo, jellyMat, jellyCount);
    this.jellyIM.frustumCulled = false;
    for (let i = 0; i < jellyCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const hex = i % 3 === 0 ? 0x5eead4 : i % 3 === 1 ? 0x67e8f9 : 0xc084fc;
      this.jellyData.push({
        x: side * (14.2 + Math.random() * 10),
        y: -4 + Math.random() * 16,
        z: -125 + Math.random() * 155,
        phase: Math.random() * Math.PI * 2,
        vy: 0.7 + Math.random() * 0.8,
        scale: 0.75 + Math.random() * 0.85,
        hex,
      });
      _col.setHex(hex);
      this.jellyIM.setColorAt(i, _col);
    }
    if (this.jellyIM.instanceColor) this.jellyIM.instanceColor.needsUpdate = true;
    this.group.add(this.jellyIM);

    // Rising glowing spores
    const sporeTex = createSoftGlowTex('rgba(200,255,248,0.95)', 'rgba(45,212,191,0.38)');
    const sporeGeo = new THREE.PlaneGeometry(1, 1);
    this.sporeMat = new THREE.MeshBasicMaterial({
      map: sporeTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.texs.push(sporeTex);
    this.geos.push(sporeGeo);
    this.mats.push(this.sporeMat);

    const sporeCount = 140;
    this.sporeIM = new THREE.InstancedMesh(sporeGeo, this.sporeMat, sporeCount);
    this.sporeIM.frustumCulled = false;
    for (let i = 0; i < sporeCount; i++) {
      const hex = i % 3 === 0 ? 0x5eead4 : i % 3 === 1 ? 0x38bdf8 : 0xd8b4fe;
      this.sporeData.push({
        x: (Math.random() - 0.5) * 52,
        y: -7 + Math.random() * 24,
        z: -120 + Math.random() * 150,
        vy: 0.9 + Math.random() * 1.8,
        sz: 0.25 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
        hex,
      });
      _col.setHex(hex);
      this.sporeIM.setColorAt(i, _col);
    }
    if (this.sporeIM.instanceColor) this.sporeIM.instanceColor.needsUpdate = true;
    this.group.add(this.sporeIM);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    const isLow = q === 'low';
    this.stalkIM.visible = q === 'high';
    this.capIM.visible = q === 'high';
    this.jellyIM.visible = !isLow;
    this.sporeIM.visible = !isLow;
  }

  public update(dt: number, scrollSpeed: number, alpha: number, elapsed: number, camQ: THREE.Quaternion): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';

    if (isHigh) {
      for (let i = 0; i < this.floraData.length; i++) {
        const f = this.floraData[i];
        f.z += scrollSpeed * dt;
        if (f.z > 64) f.z -= 216;
        const sway = f.lean + Math.sin(elapsed * 1.1 + f.phase) * 0.05;
        _e.set(0, 0, sway);
        _q.setFromEuler(_e);
        _m4.compose(_v.set(f.x, f.y, f.z), _q, _s.set(1, f.h, 1));
        this.stalkIM.setMatrixAt(i, _m4);

        const tipX = f.x - Math.sin(sway) * f.h;
        const tipY = f.y + Math.cos(sway) * f.h;
        const pulse = 0.85 + 0.22 * Math.sin(elapsed * 2.2 + f.phase);
        _m4.compose(_v.set(tipX, tipY, f.z), _q, _s.set(1.15 * pulse, 0.72 * pulse, 1.15 * pulse));
        this.capIM.setMatrixAt(i, _m4);
        _col.setHex(f.hex).multiplyScalar(alpha * (0.55 + 0.45 * pulse));
        this.capIM.setColorAt(i, _col);
      }
      this.stalkIM.instanceMatrix.needsUpdate = true;
      this.capIM.instanceMatrix.needsUpdate = true;
      if (this.capIM.instanceColor) this.capIM.instanceColor.needsUpdate = true;
    }

    const jCount = isHigh ? this.jellyData.length : 6;
    for (let i = 0; i < this.jellyData.length; i++) {
      if (i >= jCount) {
        _m4.makeScale(0, 0, 0);
        this.jellyIM.setMatrixAt(i, _m4);
        continue;
      }
      const j = this.jellyData[i];
      j.y += j.vy * dt;
      j.z += scrollSpeed * 0.52 * dt;
      if (j.y > 16) j.y = -6;
      if (j.z > 44) j.z = -128;
      const pulse = Math.sin(elapsed * 2.8 + j.phase);
      const sx = j.scale * (1 + 0.16 * pulse);
      const sy = j.scale * (1 - 0.12 * pulse);
      _m4.compose(_v.set(j.x + Math.sin(elapsed * 0.7 + j.phase) * 0.8, j.y, j.z), _q.identity(), _s.set(sx, sy, sx));
      this.jellyIM.setMatrixAt(i, _m4);
      _col.setHex(j.hex).multiplyScalar(alpha * 0.75);
      this.jellyIM.setColorAt(i, _col);
    }
    this.jellyIM.instanceMatrix.needsUpdate = true;
    if (this.jellyIM.instanceColor) this.jellyIM.instanceColor.needsUpdate = true;

    this.sporeMat.opacity = 0.78 * alpha;
    const spCount = isHigh ? this.sporeData.length : 55;
    for (let i = 0; i < this.sporeData.length; i++) {
      if (i >= spCount) {
        _m4.makeScale(0, 0, 0);
        this.sporeIM.setMatrixAt(i, _m4);
        continue;
      }
      const p = this.sporeData[i];
      p.y += p.vy * dt;
      p.x += Math.sin(elapsed * 1.2 + p.phase) * 0.9 * dt;
      p.z += scrollSpeed * 0.45 * dt;
      if (p.y > 18 || p.z > 34) {
        p.y = -7;
        p.z = -115 + Math.random() * 120;
      }
      _m4.compose(_v.set(p.x, p.y, p.z), camQ, _s.set(p.sz, p.sz, 1));
      this.sporeIM.setMatrixAt(i, _m4);
    }
    this.sporeIM.instanceMatrix.needsUpdate = true;
  }
}

// ─── 3. CRIMSON MAGMA: Lava rivers, erupting volcanoes, falling rocks, embers ───
class CrimsonMagmaArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'crimson_magma';
  private riverTex: THREE.CanvasTexture;
  private riverMeshes: THREE.Mesh[] = [];
  private riverMat: THREE.MeshBasicMaterial;
  private craterIM: THREE.InstancedMesh;
  private craterData: Array<{ x: number; y: number; z: number; scale: number; phase: number; nextErupt: number; eruptTimer: number }> = [];
  private plumeIM: THREE.InstancedMesh;
  private plumeMat: THREE.MeshBasicMaterial;
  private plumeData: Array<{ active: boolean; x: number; y: number; z: number; vx: number; vy: number; life: number; maxLife: number; sz: number }> = [];
  private rockIM: THREE.InstancedMesh;
  private rockData: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; sz: number; active: boolean }> = [];
  private emberIM: THREE.InstancedMesh;
  private emberMat: THREE.MeshBasicMaterial;
  private emberData: Array<{ x: number; y: number; z: number; vy: number; sz: number; phase: number }> = [];

  constructor() {
    super();
    // 1. Scrolling glowing lava river ribbons along canyon floor flanks
    this.riverTex = createLavaRiverTex();
    this.riverMat = new THREE.MeshBasicMaterial({
      map: this.riverTex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const riverGeo = new THREE.PlaneGeometry(7.2, 185);
    riverGeo.rotateX(-Math.PI / 2);
    this.texs.push(this.riverTex);
    this.geos.push(riverGeo);
    this.mats.push(this.riverMat);
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(riverGeo, this.riverMat);
      m.position.set(side * 16.5, -7.25, -45);
      this.riverMeshes.push(m);
      this.group.add(m);
    }

    // 2. Volcanic craters flanking the corridor
    const craterGeo = new THREE.CylinderGeometry(2.0, 5.2, 6.2, 9, 1, false);
    const craterMat = new THREE.MeshStandardMaterial({
      color: 0x24100d,
      emissive: 0x5c1406,
      emissiveIntensity: 0.55,
      roughness: 0.88,
      metalness: 0.12,
    });
    this.geos.push(craterGeo);
    this.mats.push(craterMat);
    const craterCount = 8;
    this.craterIM = new THREE.InstancedMesh(craterGeo, craterMat, craterCount);
    this.craterIM.frustumCulled = false;
    for (let i = 0; i < craterCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.craterData.push({
        x: side * (22.5 + (i % 3) * 3.8),
        y: -5.2,
        z: 40 - Math.floor(i / 2) * 48,
        scale: 0.9 + (i % 3) * 0.25,
        phase: i * 1.4,
        nextErupt: 0.6 + i * 0.45,
        eruptTimer: 0,
      });
    }
    this.group.add(this.craterIM);

    // 3. Erupting lava fire & pyroclastic smoke plumes
    const plumeTex = createSoftGlowTex('rgba(255,225,110,0.92)', 'rgba(255,70,12,0.58)');
    const plumeGeo = new THREE.PlaneGeometry(1, 1);
    this.plumeMat = new THREE.MeshBasicMaterial({
      map: plumeTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.texs.push(plumeTex);
    this.geos.push(plumeGeo);
    this.mats.push(this.plumeMat);
    const plumeCount = 56;
    this.plumeIM = new THREE.InstancedMesh(plumeGeo, this.plumeMat, plumeCount);
    this.plumeIM.frustumCulled = false;
    this.plumeIM.renderOrder = 7;
    _m4.makeScale(0, 0, 0);
    _col.setHex(0xff7722);
    for (let i = 0; i < plumeCount; i++) {
      this.plumeData.push({ active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, life: 0, maxLife: 1, sz: 1 });
      this.plumeIM.setMatrixAt(i, _m4);
      this.plumeIM.setColorAt(i, _col);
    }
    this.plumeIM.instanceMatrix.needsUpdate = true;
    if (this.plumeIM.instanceColor) this.plumeIM.instanceColor.needsUpdate = true;
    this.group.add(this.plumeIM);

    // 4. Falling / ballistic glowing volcanic boulders
    const rockGeo = new THREE.DodecahedronGeometry(0.68, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x3b1812,
      emissive: 0xff4a08,
      emissiveIntensity: 0.95,
      roughness: 0.8,
    });
    this.geos.push(rockGeo);
    this.mats.push(rockMat);
    const rockCount = 28;
    this.rockIM = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    this.rockIM.frustumCulled = false;
    _m4.makeScale(0, 0, 0);
    for (let i = 0; i < rockCount; i++) {
      this.rockData.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: Math.random() * 6,
        ry: Math.random() * 6,
        sz: 0.65 + Math.random() * 1.15,
      });
      this.rockIM.setMatrixAt(i, _m4);
    }
    this.rockIM.instanceMatrix.needsUpdate = true;
    this.group.add(this.rockIM);

    // 5. Rising fiery embers
    const emberTex = createSoftGlowTex('rgba(255,245,170,0.95)', 'rgba(255,95,18,0.62)');
    this.emberMat = new THREE.MeshBasicMaterial({
      map: emberTex,
      color: 0xffa638,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.texs.push(emberTex);
    this.mats.push(this.emberMat);
    const emberCount = 160;
    this.emberIM = new THREE.InstancedMesh(plumeGeo, this.emberMat, emberCount);
    this.emberIM.frustumCulled = false;
    this.emberIM.renderOrder = 8;
    for (let i = 0; i < emberCount; i++) {
      this.emberData.push({
        x: (Math.random() - 0.5) * 56,
        y: -8 + Math.random() * 28,
        z: -120 + Math.random() * 155,
        vy: 5.5 + Math.random() * 8.5,
        sz: 0.2 + Math.random() * 0.42,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.group.add(this.emberIM);
  }

  private triggerEruption(c: { x: number; y: number; z: number; scale: number }): void {
    // Spawn fiery plume burst
    let spawnedPlume = 0;
    for (const p of this.plumeData) {
      if (p.active) continue;
      p.active = true;
      p.x = c.x + (Math.random() - 0.5) * 1.8;
      p.y = c.y + 3.0 * c.scale;
      p.z = c.z + (Math.random() - 0.5) * 1.8;
      p.vx = (Math.random() - 0.5) * 3.5;
      p.vy = 11 + Math.random() * 9.5;
      p.maxLife = 1.2 + Math.random() * 0.9;
      p.life = p.maxLife;
      p.sz = (2.6 + Math.random() * 2.4) * c.scale;
      spawnedPlume++;
      if (spawnedPlume >= 5) break;
    }
    // Spawn arcing volcanic rocks flying outward (away from flight center!)
    let spawnedRocks = 0;
    const outDir = Math.sign(c.x) || 1;
    for (const r of this.rockData) {
      if (r.active) continue;
      r.active = true;
      r.x = c.x + (Math.random() - 0.5) * 1.4;
      r.y = c.y + 3.2 * c.scale;
      r.z = c.z + (Math.random() - 0.5) * 1.4;
      r.vx = outDir * (2 + Math.random() * 5.5) - (Math.random() * 2.2) * outDir;
      r.vy = 13 + Math.random() * 9;
      r.vz = (Math.random() - 0.5) * 6;
      r.sz = 0.55 + Math.random() * 0.95;
      spawnedRocks++;
      if (spawnedRocks >= 3) break;
    }
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    const isLow = q === 'low';
    for (const rm of this.riverMeshes) rm.visible = !isLow;
    this.craterIM.visible = !isLow;
    this.plumeIM.visible = !isLow;
    this.rockIM.visible = q === 'high';
    this.emberIM.visible = !isLow;
  }

  public update(dt: number, scrollSpeed: number, alpha: number, elapsed: number, camQ: THREE.Quaternion): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';

    // Flowing lava rivers
    this.riverTex.offset.y -= dt * (0.28 + scrollSpeed * 0.004);
    this.riverMat.opacity = alpha * (0.72 + 0.16 * Math.sin(elapsed * 2.6));

    // Craters & periodic volcanic eruptions
    for (let i = 0; i < this.craterData.length; i++) {
      const c = this.craterData[i];
      c.z += scrollSpeed * dt;
      if (c.z > 65) c.z -= 192;
      c.nextErupt -= dt;
      if (c.nextErupt <= 0 && c.z < 12 && c.z > -125) {
        this.triggerEruption(c);
        c.nextErupt = isHigh ? 1.0 + Math.random() * 1.4 : 1.9 + Math.random() * 1.8;
      }
      _m4.compose(_v.set(c.x, c.y, c.z), _q.identity(), _s.setScalar(c.scale));
      this.craterIM.setMatrixAt(i, _m4);
    }
    this.craterIM.instanceMatrix.needsUpdate = true;

    // Eruption plumes
    this.plumeMat.opacity = 0.72 * alpha;
    for (let i = 0; i < this.plumeData.length; i++) {
      const p = this.plumeData[i];
      if (!p.active) {
        _m4.makeScale(0, 0, 0);
        this.plumeIM.setMatrixAt(i, _m4);
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _m4.makeScale(0, 0, 0);
        this.plumeIM.setMatrixAt(i, _m4);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy *= 1 - 0.55 * dt;
      p.z += scrollSpeed * dt;
      const t = 1 - p.life / p.maxLife;
      const sz = p.sz * (0.55 + t * 1.75) * Math.sin(t * Math.PI);
      _m4.compose(_v.set(p.x, p.y, p.z), camQ, _s.set(sz, sz * 1.35, 1));
      this.plumeIM.setMatrixAt(i, _m4);
      _col.setHex(t < 0.35 ? 0xffe066 : t < 0.7 ? 0xff5a14 : 0x7c1c0c);
      this.plumeIM.setColorAt(i, _col);
    }
    this.plumeIM.instanceMatrix.needsUpdate = true;
    if (this.plumeIM.instanceColor) this.plumeIM.instanceColor.needsUpdate = true;

    // Falling / arcing lava rocks (High)
    if (isHigh) {
      for (let i = 0; i < this.rockData.length; i++) {
        const r = this.rockData[i];
        if (!r.active) {
          _m4.makeScale(0, 0, 0);
          this.rockIM.setMatrixAt(i, _m4);
          continue;
        }
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.z += (r.vz + scrollSpeed) * dt;
        r.vy -= 18 * dt;
        r.rx += dt * 3.1;
        r.ry += dt * 2.4;
        if (r.y < -10 || r.z > 55) {
          r.active = false;
          _m4.makeScale(0, 0, 0);
          this.rockIM.setMatrixAt(i, _m4);
          continue;
        }
        _e.set(r.rx, r.ry, 0);
        _q.setFromEuler(_e);
        _m4.compose(_v.set(r.x, r.y, r.z), _q, _s.setScalar(r.sz));
        this.rockIM.setMatrixAt(i, _m4);
      }
      this.rockIM.instanceMatrix.needsUpdate = true;
    }

    // Rising embers
    this.emberMat.opacity = 0.88 * alpha;
    const emCount = isHigh ? this.emberData.length : 65;
    for (let i = 0; i < this.emberData.length; i++) {
      if (i >= emCount) {
        _m4.makeScale(0, 0, 0);
        this.emberIM.setMatrixAt(i, _m4);
        continue;
      }
      const p = this.emberData[i];
      p.y += p.vy * dt;
      p.x += Math.sin(elapsed * 2.8 + p.phase) * 2.2 * dt;
      p.z += scrollSpeed * 0.55 * dt;
      if (p.y > 20 || p.z > 32) {
        p.x = (Math.random() - 0.5) * 56;
        p.y = -7.5;
        p.z = -120 + Math.random() * 125;
      }
      _m4.compose(_v.set(p.x, p.y, p.z), camQ, _s.set(p.sz, p.sz * 1.4, 1));
      this.emberIM.setMatrixAt(i, _m4);
    }
    this.emberIM.instanceMatrix.needsUpdate = true;
  }
}

// ─── 4. HYPERION FOUNDRY: Furnaces, swinging cranes, molten pours, sparks ───
class HyperionFoundryArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'hyperion_foundry';
  private furnaceIM: THREE.InstancedMesh;
  private moltenIM: THREE.InstancedMesh;
  private craneGroups: THREE.Group[] = [];
  private furnaceData: Array<{ x: number; z: number; side: number; phase: number }> = [];
  private sparkIM: THREE.InstancedMesh;
  private sparkMat: THREE.MeshBasicMaterial;
  private sparkData: Array<{ x: number; y: number; z: number; vy: number; sz: number; phase: number }> = [];

  constructor() {
    super();
    const furnGeo = new THREE.BoxGeometry(5.6, 12.0, 7.2);
    const furnMat = new THREE.MeshStandardMaterial({
      color: 0x2c2019,
      metalness: 0.8,
      roughness: 0.56,
    });
    const moltenGeo = new THREE.BoxGeometry(0.85, 11.2, 2.2);
    const moltenMat = new THREE.MeshBasicMaterial({
      color: 0xff8a18,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.geos.push(furnGeo, moltenGeo);
    this.mats.push(furnMat, moltenMat);

    const count = 10;
    this.furnaceIM = new THREE.InstancedMesh(furnGeo, furnMat, count);
    this.moltenIM = new THREE.InstancedMesh(moltenGeo, moltenMat, count);
    this.furnaceIM.frustumCulled = false;
    this.moltenIM.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.furnaceData.push({
        x: side * 20.5,
        z: 48 - Math.floor(i / 2) * 38,
        side,
        phase: i * 1.1,
      });
    }
    this.group.add(this.furnaceIM, this.moltenIM);

    // 3 swinging overhead industrial gantry cranes
    const armMat = new THREE.MeshStandardMaterial({ color: 0x3f2e21, metalness: 0.82, roughness: 0.48 });
    const warnMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    this.mats.push(armMat, warnMat);
    const gantryGeo = mergeNormalizedGeometries([
      { geometry: new THREE.BoxGeometry(36, 1.3, 1.8) },
      { geometry: new THREE.BoxGeometry(1.4, 4.2, 1.4), matrix: new THREE.Matrix4().makeTranslation(-16.5, -2.5, 0) },
      { geometry: new THREE.BoxGeometry(1.4, 4.2, 1.4), matrix: new THREE.Matrix4().makeTranslation(16.5, -2.5, 0) },
    ]);
    const trolleyGeo = mergeNormalizedGeometries([
      { geometry: new THREE.BoxGeometry(2.8, 1.2, 2.2) },
      { geometry: new THREE.BoxGeometry(0.4, 3.8, 0.4), matrix: new THREE.Matrix4().makeTranslation(0, -2.4, 0) },
      { geometry: new THREE.BoxGeometry(2.4, 1.4, 1.6), matrix: new THREE.Matrix4().makeTranslation(0, -4.6, 0) },
    ]);
    this.geos.push(gantryGeo, trolleyGeo);

    for (let i = 0; i < 3; i++) {
      const grp = new THREE.Group();
      const beam = new THREE.Mesh(gantryGeo, armMat);
      const trolley = new THREE.Mesh(trolleyGeo, warnMat);
      trolley.position.set(0, -0.8, 0);
      grp.add(beam, trolley);
      grp.userData.trolley = trolley;
      grp.userData.phase = i * 2.1;
      grp.position.set(0, 14.5, -18 - i * 48);
      this.craneGroups.push(grp);
      this.group.add(grp);
    }

    // Welding sparks & rising hot ash
    const sparkGeo = new THREE.BoxGeometry(0.14, 0.45, 0.14);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffc857,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.geos.push(sparkGeo);
    this.mats.push(this.sparkMat);
    const sparkCount = 90;
    this.sparkIM = new THREE.InstancedMesh(sparkGeo, this.sparkMat, sparkCount);
    this.sparkIM.frustumCulled = false;
    for (let i = 0; i < sparkCount; i++) {
      this.sparkData.push({
        x: (i % 2 === 0 ? -1 : 1) * (13 + Math.random() * 7),
        y: -7 + Math.random() * 20,
        z: -120 + Math.random() * 155,
        vy: 3.5 + Math.random() * 6.5,
        sz: 0.6 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.group.add(this.sparkIM);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    const isLow = q === 'low';
    this.furnaceIM.visible = q === 'high';
    this.moltenIM.visible = !isLow;
    this.sparkIM.visible = !isLow;
    for (const cg of this.craneGroups) cg.visible = q === 'high';
  }

  public update(dt: number, scrollSpeed: number, alpha: number, elapsed: number): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';

    for (let i = 0; i < this.furnaceData.length; i++) {
      const f = this.furnaceData[i];
      f.z += scrollSpeed * dt;
      if (f.z > 65) f.z -= 190;
      if (isHigh) {
        _m4.compose(_v.set(f.x, -1.5, f.z), _q.identity(), _s.setScalar(1));
        this.furnaceIM.setMatrixAt(i, _m4);
      }
      const glow = 0.8 + 0.25 * Math.sin(elapsed * 4.2 + f.phase);
      _m4.compose(_v.set(f.x - f.side * 3.0, -2.0, f.z), _q.identity(), _s.set(glow, 1, glow));
      this.moltenIM.setMatrixAt(i, _m4);
    }
    if (isHigh) this.furnaceIM.instanceMatrix.needsUpdate = true;
    this.moltenIM.instanceMatrix.needsUpdate = true;

    if (isHigh) {
      for (const cg of this.craneGroups) {
        cg.position.z += scrollSpeed * dt;
        if (cg.position.z > 60) cg.position.z -= 144;
        const trolley = cg.userData.trolley as THREE.Mesh;
        trolley.position.x = Math.sin(elapsed * 0.9 + cg.userData.phase) * 10.5;
      }
    }

    this.sparkMat.opacity = 0.9 * alpha;
    const spCount = isHigh ? this.sparkData.length : 40;
    for (let i = 0; i < this.sparkData.length; i++) {
      if (i >= spCount) {
        _m4.makeScale(0, 0, 0);
        this.sparkIM.setMatrixAt(i, _m4);
        continue;
      }
      const p = this.sparkData[i];
      p.y += p.vy * dt;
      p.z += scrollSpeed * 0.6 * dt;
      if (p.y > 14 || p.z > 35) {
        p.y = -7;
        p.z = -120 + Math.random() * 125;
      }
      _m4.compose(_v.set(p.x, p.y, p.z), _q.identity(), _s.setScalar(p.sz));
      this.sparkIM.setMatrixAt(i, _m4);
    }
    this.sparkIM.instanceMatrix.needsUpdate = true;
  }
}

// ─── 5. QUANTUM GRID: Floating machines & racing data light pulses ───
class QuantumGridArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'quantum_grid';
  private nodeIM: THREE.InstancedMesh;
  private nodeData: Array<{ x: number; y: number; z: number; phase: number; speed: number; scale: number }> = [];
  private pulseIM: THREE.InstancedMesh;
  private pulseData: Array<{ x: number; y: number; z: number; speed: number; dir: number; hex: number }> = [];

  constructor() {
    super();
    const nodeGeo = mergeNormalizedGeometries([
      { geometry: new THREE.OctahedronGeometry(1.3, 0) },
      { geometry: new THREE.TorusGeometry(2.0, 0.14, 6, 4) },
    ]);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0x0f2e3a,
      emissive: 0x14b8a6,
      emissiveIntensity: 0.72,
      metalness: 0.88,
      roughness: 0.25,
    });
    const pulseGeo = new THREE.BoxGeometry(0.28, 0.28, 9.5);
    const pulseMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.geos.push(nodeGeo, pulseGeo);
    this.mats.push(nodeMat, pulseMat);

    const nodeCount = 14;
    this.nodeIM = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount);
    this.nodeIM.frustumCulled = false;
    for (let i = 0; i < nodeCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.nodeData.push({
        x: side * (17.5 + (i % 3) * 3.0),
        y: -1.5 + (i % 4) * 3.2,
        z: 48 - Math.floor(i / 2) * 28,
        phase: i * 1.15,
        speed: (side > 0 ? 1 : -1) * (1.2 + (i % 3) * 0.4),
        scale: 0.85 + (i % 3) * 0.25,
      });
    }
    this.group.add(this.nodeIM);

    const pulseCount = 42;
    this.pulseIM = new THREE.InstancedMesh(pulseGeo, pulseMat, pulseCount);
    this.pulseIM.frustumCulled = false;
    for (let i = 0; i < pulseCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const hex = i % 2 === 0 ? 0x2dd4bf : 0xa3e635;
      this.pulseData.push({
        x: side * (14.4 + (i % 4) * 2.2),
        y: -5.5 + (i % 5) * 3.5,
        z: -145 + (i * 4.8),
        speed: 45 + (i % 4) * 18,
        dir: i % 3 === 0 ? -1 : 1,
        hex,
      });
      _col.setHex(hex);
      this.pulseIM.setColorAt(i, _col);
    }
    if (this.pulseIM.instanceColor) this.pulseIM.instanceColor.needsUpdate = true;
    this.group.add(this.pulseIM);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    this.nodeIM.visible = q === 'high';
    this.pulseIM.visible = q !== 'low';
  }

  public update(dt: number, scrollSpeed: number, alpha: number, elapsed: number): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';
    if (isHigh) {
      for (let i = 0; i < this.nodeData.length; i++) {
        const n = this.nodeData[i];
        n.z += scrollSpeed * dt;
        if (n.z > 62) n.z -= 196;
        _e.set(elapsed * n.speed * 0.6, elapsed * n.speed, 0);
        _q.setFromEuler(_e);
        _m4.compose(_v.set(n.x, n.y + Math.sin(elapsed * 1.5 + n.phase) * 0.9, n.z), _q, _s.setScalar(n.scale));
        this.nodeIM.setMatrixAt(i, _m4);
      }
      this.nodeIM.instanceMatrix.needsUpdate = true;
    }

    const pCount = isHigh ? this.pulseData.length : 18;
    for (let i = 0; i < this.pulseData.length; i++) {
      if (i >= pCount) {
        _m4.makeScale(0, 0, 0);
        this.pulseIM.setMatrixAt(i, _m4);
        continue;
      }
      const p = this.pulseData[i];
      p.z += (scrollSpeed * 0.4 + p.speed * p.dir) * dt;
      if (p.z > 65) p.z -= 215;
      else if (p.z < -155) p.z += 215;
      _m4.compose(_v.set(p.x, p.y, p.z), _q.identity(), _s.setScalar(1));
      this.pulseIM.setMatrixAt(i, _m4);
      _col.setHex(p.hex).multiplyScalar(alpha);
      this.pulseIM.setColorAt(i, _col);
    }
    this.pulseIM.instanceMatrix.needsUpdate = true;
    if (this.pulseIM.instanceColor) this.pulseIM.instanceColor.needsUpdate = true;
  }
}

// ─── 6. SYNTHWAVE HORIZON: Sunset mountain ridges, city towers, warm haze ───
class SynthwaveHorizonArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'synthwave_horizon';
  private peakIM: THREE.InstancedMesh;
  private peakData: Array<{ x: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];
  private towerIM: THREE.InstancedMesh;
  private towerData: Array<{ x: number; z: number; h: number }> = [];
  private hazeIM: THREE.InstancedMesh;
  private hazeMat: THREE.MeshBasicMaterial;
  private hazeData: Array<{ x: number; y: number; z: number; sz: number }> = [];

  constructor() {
    super();
    const peakGeo = new THREE.ConeGeometry(1, 1, 5);
    peakGeo.translate(0, 0.5, 0);
    const peakMat = new THREE.MeshStandardMaterial({
      color: 0x240b38,
      emissive: 0x6b185c,
      emissiveIntensity: 0.35,
      metalness: 0.45,
      roughness: 0.72,
      flatShading: true,
    });
    const towerGeo = new THREE.BoxGeometry(3.2, 1, 3.2);
    towerGeo.translate(0, 0.5, 0);
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x160726,
      emissive: 0xf43f8e,
      emissiveIntensity: 0.42,
      metalness: 0.75,
      roughness: 0.4,
    });
    this.geos.push(peakGeo, towerGeo);
    this.mats.push(peakMat, towerMat);

    const peakCount = 24;
    this.peakIM = new THREE.InstancedMesh(peakGeo, peakMat, peakCount);
    this.peakIM.frustumCulled = false;
    for (let i = 0; i < peakCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.peakData.push({
        x: side * (25 + (i % 4) * 5.2),
        z: 58 - Math.floor(i / 2) * 18,
        sx: 8 + (i % 3) * 4,
        sy: 10 + (i % 5) * 4.5,
        sz: 9 + (i % 3) * 3.5,
        ry: i * 0.7,
      });
    }
    this.group.add(this.peakIM);

    const towerCount = 16;
    this.towerIM = new THREE.InstancedMesh(towerGeo, towerMat, towerCount);
    this.towerIM.frustumCulled = false;
    for (let i = 0; i < towerCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.towerData.push({
        x: side * (17.5 + (i % 2) * 3.5),
        z: 52 - Math.floor(i / 2) * 26,
        h: 7 + (i % 4) * 3.8,
      });
    }
    this.group.add(this.towerIM);

    const hazeTex = createSoftGlowTex('rgba(255,140,210,0.48)', 'rgba(130,60,210,0.22)');
    const hazeGeo = new THREE.PlaneGeometry(1, 1);
    this.hazeMat = new THREE.MeshBasicMaterial({
      map: hazeTex,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.texs.push(hazeTex);
    this.geos.push(hazeGeo);
    this.mats.push(this.hazeMat);
    const hazeCount = 20;
    this.hazeIM = new THREE.InstancedMesh(hazeGeo, this.hazeMat, hazeCount);
    this.hazeIM.frustumCulled = false;
    for (let i = 0; i < hazeCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.hazeData.push({
        x: side * (16 + Math.random() * 14),
        y: -5 + Math.random() * 7,
        z: -135 + i * 9.5,
        sz: 10 + Math.random() * 6,
      });
    }
    this.group.add(this.hazeIM);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    this.peakIM.visible = q !== 'low';
    this.towerIM.visible = q === 'high';
    this.hazeIM.visible = q !== 'low';
  }

  public update(dt: number, scrollSpeed: number, alpha: number, _elapsed: number, camQ: THREE.Quaternion): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';

    for (let i = 0; i < this.peakData.length; i++) {
      const p = this.peakData[i];
      p.z += scrollSpeed * 0.72 * dt;
      if (p.z > 65) p.z -= 216;
      _e.set(0, p.ry, 0);
      _q.setFromEuler(_e);
      _m4.compose(_v.set(p.x, -8, p.z), _q, _s.set(p.sx, p.sy, p.sz));
      this.peakIM.setMatrixAt(i, _m4);
    }
    this.peakIM.instanceMatrix.needsUpdate = true;

    if (isHigh) {
      for (let i = 0; i < this.towerData.length; i++) {
        const t = this.towerData[i];
        t.z += scrollSpeed * dt;
        if (t.z > 65) t.z -= 208;
        _m4.compose(_v.set(t.x, -8, t.z), _q.identity(), _s.set(1, t.h, 1));
        this.towerIM.setMatrixAt(i, _m4);
      }
      this.towerIM.instanceMatrix.needsUpdate = true;
    }

    this.hazeMat.opacity = 0.22 * alpha;
    const hzCount = isHigh ? this.hazeData.length : 8;
    for (let i = 0; i < this.hazeData.length; i++) {
      if (i >= hzCount) {
        _m4.makeScale(0, 0, 0);
        this.hazeIM.setMatrixAt(i, _m4);
        continue;
      }
      const h = this.hazeData[i];
      h.z += scrollSpeed * 0.5 * dt;
      if (h.z > 55) h.z -= 190;
      _m4.compose(_v.set(h.x, h.y, h.z), camQ, _s.set(h.sz * 1.6, h.sz * 0.65, 1));
      this.hazeIM.setMatrixAt(i, _m4);
    }
    this.hazeIM.instanceMatrix.needsUpdate = true;
  }
}

// ─── 7. VIOLET VOID: Asteroids, ancient wreckage, purple nebula dust ───
class VioletVoidArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'violet_void';
  private rockIM: THREE.InstancedMesh;
  private rockData: Array<{ x: number; y: number; z: number; rx: number; ry: number; spin: number; sz: number }> = [];
  private wreckIM: THREE.InstancedMesh;
  private wreckData: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number; sz: number }> = [];
  private nebulaIM: THREE.InstancedMesh;
  private nebulaMat: THREE.MeshBasicMaterial;
  private nebulaData: Array<{ x: number; y: number; z: number; sz: number }> = [];

  constructor() {
    super();
    const rockGeo = new THREE.DodecahedronGeometry(1.4, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x3b2c4e,
      emissive: 0x260c3d,
      emissiveIntensity: 0.35,
      roughness: 0.86,
      metalness: 0.22,
    });
    const wreckGeo = mergeNormalizedGeometries([
      { geometry: new THREE.TorusGeometry(4.2, 0.48, 6, 18, Math.PI * 1.15) },
      { geometry: new THREE.BoxGeometry(1.4, 5.2, 1.2), matrix: new THREE.Matrix4().makeTranslation(-2.8, 0, 0) },
      { geometry: new THREE.BoxGeometry(3.8, 0.6, 1.8), matrix: new THREE.Matrix4().makeTranslation(0.6, 2.2, 0.4) },
    ]);
    const wreckMat = new THREE.MeshStandardMaterial({
      color: 0x281e36,
      emissive: 0x581c87,
      emissiveIntensity: 0.32,
      metalness: 0.78,
      roughness: 0.56,
    });
    this.geos.push(rockGeo, wreckGeo);
    this.mats.push(rockMat, wreckMat);

    const rockCount = 26;
    this.rockIM = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    this.rockIM.frustumCulled = false;
    for (let i = 0; i < rockCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.rockData.push({
        x: side * (16.5 + (i % 5) * 4.2),
        y: -8 + ((i * 5.7) % 24),
        z: -140 + i * 7.8,
        rx: i * 0.6,
        ry: i * 1.1,
        spin: 0.25 + (i % 4) * 0.16,
        sz: 0.7 + (i % 4) * 0.55,
      });
    }
    this.group.add(this.rockIM);

    const wreckCount = 5;
    this.wreckIM = new THREE.InstancedMesh(wreckGeo, wreckMat, wreckCount);
    this.wreckIM.frustumCulled = false;
    for (let i = 0; i < wreckCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.wreckData.push({
        x: side * (22 + (i % 2) * 5.5),
        y: -2 + (i % 3) * 4.5,
        z: -20 - i * 38,
        rx: 0.3 + i * 0.4,
        ry: side * 0.65,
        rz: i * 0.55,
        sz: 0.9 + (i % 2) * 0.4,
      });
    }
    this.group.add(this.wreckIM);

    const nebTex = createSoftGlowTex('rgba(216,120,255,0.42)', 'rgba(88,28,135,0.2)');
    const nebGeo = new THREE.PlaneGeometry(1, 1);
    this.nebulaMat = new THREE.MeshBasicMaterial({
      map: nebTex,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.texs.push(nebTex);
    this.geos.push(nebGeo);
    this.mats.push(this.nebulaMat);
    const nebCount = 18;
    this.nebulaIM = new THREE.InstancedMesh(nebGeo, this.nebulaMat, nebCount);
    this.nebulaIM.frustumCulled = false;
    for (let i = 0; i < nebCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.nebulaData.push({
        x: side * (16 + Math.random() * 18),
        y: -6 + Math.random() * 22,
        z: -135 + i * 10.5,
        sz: 12 + Math.random() * 8,
      });
    }
    this.group.add(this.nebulaIM);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    this.rockIM.visible = q !== 'low';
    this.wreckIM.visible = q === 'high';
    this.nebulaIM.visible = q !== 'low';
  }

  public update(dt: number, scrollSpeed: number, alpha: number, _elapsed: number, camQ: THREE.Quaternion): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';

    const rCount = isHigh ? this.rockData.length : 12;
    for (let i = 0; i < this.rockData.length; i++) {
      if (i >= rCount) {
        _m4.makeScale(0, 0, 0);
        this.rockIM.setMatrixAt(i, _m4);
        continue;
      }
      const r = this.rockData[i];
      r.z += scrollSpeed * 0.78 * dt;
      if (r.z > 62) r.z -= 202;
      r.rx += r.spin * dt;
      r.ry += r.spin * 0.7 * dt;
      _e.set(r.rx, r.ry, 0);
      _q.setFromEuler(_e);
      _m4.compose(_v.set(r.x, r.y, r.z), _q, _s.setScalar(r.sz));
      this.rockIM.setMatrixAt(i, _m4);
    }
    this.rockIM.instanceMatrix.needsUpdate = true;

    if (isHigh) {
      for (let i = 0; i < this.wreckData.length; i++) {
        const w = this.wreckData[i];
        w.z += scrollSpeed * 0.58 * dt;
        if (w.z > 62) w.z -= 195;
        w.rz += dt * 0.08;
        _e.set(w.rx, w.ry, w.rz);
        _q.setFromEuler(_e);
        _m4.compose(_v.set(w.x, w.y, w.z), _q, _s.setScalar(w.sz));
        this.wreckIM.setMatrixAt(i, _m4);
      }
      this.wreckIM.instanceMatrix.needsUpdate = true;
    }

    this.nebulaMat.opacity = 0.24 * alpha;
    for (let i = 0; i < this.nebulaData.length; i++) {
      const n = this.nebulaData[i];
      n.z += scrollSpeed * 0.35 * dt;
      if (n.z > 55) n.z -= 190;
      _m4.compose(_v.set(n.x, n.y, n.z), camQ, _s.set(n.sz, n.sz * 0.8, 1));
      this.nebulaIM.setMatrixAt(i, _m4);
    }
    this.nebulaIM.instanceMatrix.needsUpdate = true;
  }
}

// ─── 8. ASTRAL HELIX: Twisting double-helix space structures & stardust ───
class AstralHelixArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'astral_helix';
  private nodeIM: THREE.InstancedMesh;
  private trussIM: THREE.InstancedMesh;
  private dustIM: THREE.InstancedMesh;
  private dustMat: THREE.MeshBasicMaterial;
  private nodeCount = 36;
  private dustData: Array<{ angle: number; radius: number; z: number; sz: number; speed: number }> = [];

  constructor() {
    super();
    const nodeGeo = new THREE.BoxGeometry(2.6, 1.8, 4.2);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0x263268,
      emissive: 0x6366f1,
      emissiveIntensity: 0.45,
      metalness: 0.88,
      roughness: 0.32,
    });
    const trussGeo = new THREE.BoxGeometry(0.65, 0.65, 7.2);
    const trussMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.geos.push(nodeGeo, trussGeo);
    this.mats.push(nodeMat, trussMat);

    this.nodeIM = new THREE.InstancedMesh(nodeGeo, nodeMat, this.nodeCount);
    this.trussIM = new THREE.InstancedMesh(trussGeo, trussMat, this.nodeCount);
    this.nodeIM.frustumCulled = false;
    this.trussIM.frustumCulled = false;
    this.group.add(this.nodeIM, this.trussIM);

    const dustTex = createSoftGlowTex('rgba(255,235,175,0.95)', 'rgba(129,140,248,0.45)');
    const dustGeo = new THREE.PlaneGeometry(1, 1);
    this.dustMat = new THREE.MeshBasicMaterial({
      map: dustTex,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.texs.push(dustTex);
    this.geos.push(dustGeo);
    this.mats.push(this.dustMat);
    const dustCount = 140;
    this.dustIM = new THREE.InstancedMesh(dustGeo, this.dustMat, dustCount);
    this.dustIM.frustumCulled = false;
    for (let i = 0; i < dustCount; i++) {
      this.dustData.push({
        angle: Math.random() * Math.PI * 2,
        radius: 13 + Math.random() * 14,
        z: -135 + Math.random() * 175,
        sz: 0.25 + Math.random() * 0.45,
        speed: 0.4 + Math.random() * 0.6,
      });
    }
    this.group.add(this.dustIM);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    const isLow = q === 'low';
    this.nodeIM.visible = q === 'high';
    this.trussIM.visible = !isLow;
    this.dustIM.visible = !isLow;
  }

  public update(dt: number, scrollSpeed: number, alpha: number, elapsed: number, camQ: THREE.Quaternion): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';
    const scrollOffset = elapsed * scrollSpeed * 0.015;

    for (let i = 0; i < this.nodeCount; i++) {
      const strand = i % 2 === 0 ? 0 : Math.PI;
      const idx = Math.floor(i / 2);
      const z = 54 - idx * 11.2;
      const angle = idx * 0.42 + strand + scrollOffset * 0.65;
      const r = 21.5;
      const x = Math.cos(angle) * r;
      const y = 2.0 + Math.sin(angle) * (r * 0.72);
      _e.set(0, 0, angle);
      _q.setFromEuler(_e);
      if (isHigh) {
        _m4.compose(_v.set(x, y, z), _q, _s.setScalar(1));
        this.nodeIM.setMatrixAt(i, _m4);
      }
      _m4.compose(_v.set(x * 0.96, y * 0.96, z), _q, _s.setScalar(1));
      this.trussIM.setMatrixAt(i, _m4);
    }
    if (isHigh) this.nodeIM.instanceMatrix.needsUpdate = true;
    this.trussIM.instanceMatrix.needsUpdate = true;

    this.dustMat.opacity = 0.78 * alpha;
    const dCount = isHigh ? this.dustData.length : 55;
    for (let i = 0; i < this.dustData.length; i++) {
      if (i >= dCount) {
        _m4.makeScale(0, 0, 0);
        this.dustIM.setMatrixAt(i, _m4);
        continue;
      }
      const d = this.dustData[i];
      d.angle += d.speed * dt;
      d.z += scrollSpeed * 0.62 * dt;
      if (d.z > 42) d.z = -135;
      const x = Math.cos(d.angle) * d.radius;
      const y = 1.5 + Math.sin(d.angle) * d.radius * 0.75;
      _m4.compose(_v.set(x, y, d.z), camQ, _s.set(d.sz, d.sz, 1));
      this.dustIM.setMatrixAt(i, _m4);
    }
    this.dustIM.instanceMatrix.needsUpdate = true;
  }
}

// ─── 9. SOLAR CORONA: Blazing solar flare arches, ejecta, heat haze ───
class SolarCoronaArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'solar_corona';
  private flares: THREE.Mesh[] = [];
  private flareMat: THREE.MeshBasicMaterial;
  private sparkIM: THREE.InstancedMesh;
  private sparkMat: THREE.MeshBasicMaterial;
  private sparkData: Array<{ x: number; y: number; z: number; vy: number; sz: number; phase: number }> = [];

  constructor() {
    super();
    this.flareMat = new THREE.MeshBasicMaterial({
      color: 0xff9f1c,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mats.push(this.flareMat);

    // 4 blazing curved solar prominence loops over horizon
    for (let i = 0; i < 4; i++) {
      const geo = new THREE.TorusGeometry(14 + i * 5.5, 0.9 + (i % 2) * 0.5, 6, 36, Math.PI);
      this.geos.push(geo);
      const m = new THREE.Mesh(geo, this.flareMat);
      m.position.set(-14 + (i - 1.5) * 9, 10 - i * 1.5, -138 - i * 4);
      m.rotation.z = (i - 1.5) * 0.28;
      this.flares.push(m);
      this.group.add(m);
    }

    // Heat-haze sparks & blazing plasma ejecta streaks
    const spTex = createSoftGlowTex('rgba(255,250,200,0.95)', 'rgba(255,140,20,0.5)');
    const spGeo = new THREE.PlaneGeometry(1, 1);
    this.sparkMat = new THREE.MeshBasicMaterial({
      map: spTex,
      color: 0xfde047,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.texs.push(spTex);
    this.geos.push(spGeo);
    this.mats.push(this.sparkMat);

    const spCount = 130;
    this.sparkIM = new THREE.InstancedMesh(spGeo, this.sparkMat, spCount);
    this.sparkIM.frustumCulled = false;
    for (let i = 0; i < spCount; i++) {
      this.sparkData.push({
        x: (Math.random() - 0.5) * 60,
        y: -7 + Math.random() * 28,
        z: -130 + Math.random() * 165,
        vy: 1.5 + Math.random() * 4.5,
        sz: 0.28 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.group.add(this.sparkIM);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    const isLow = q === 'low';
    for (const f of this.flares) f.visible = !isLow;
    this.sparkIM.visible = !isLow;
  }

  public update(dt: number, scrollSpeed: number, alpha: number, elapsed: number, camQ: THREE.Quaternion): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';
    this.flareMat.opacity = alpha * (0.2 + 0.1 * Math.sin(elapsed * 2.1));
    for (let i = 0; i < this.flares.length; i++) {
      const f = this.flares[i];
      const pulse = 1 + 0.08 * Math.sin(elapsed * (1.2 + i * 0.3) + i);
      f.scale.set(pulse, pulse * 1.15, 1);
    }

    this.sparkMat.opacity = 0.72 * alpha;
    const spCount = isHigh ? this.sparkData.length : 55;
    for (let i = 0; i < this.sparkData.length; i++) {
      if (i >= spCount) {
        _m4.makeScale(0, 0, 0);
        this.sparkIM.setMatrixAt(i, _m4);
        continue;
      }
      const p = this.sparkData[i];
      p.y += p.vy * dt;
      p.x += Math.sin(elapsed * 2.0 + p.phase) * 1.6 * dt;
      p.z += scrollSpeed * 0.75 * dt;
      if (p.y > 22 || p.z > 36) {
        p.y = -7;
        p.x = (Math.random() - 0.5) * 60;
        p.z = -125 + Math.random() * 120;
      }
      _m4.compose(_v.set(p.x, p.y, p.z), camQ, _s.set(p.sz, p.sz * 1.5, 1));
      this.sparkIM.setMatrixAt(i, _m4);
    }
    this.sparkIM.instanceMatrix.needsUpdate = true;
  }
}

// ─── 10. SINGULARITY HORIZON: Relativistic accretion arcs & inward debris ───
class SingularityHorizonArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'singularity_horizon';
  private ringMeshes: THREE.Mesh[] = [];
  private ringMat: THREE.MeshBasicMaterial;
  private debrisIM: THREE.InstancedMesh;
  private debrisData: Array<{ angle: number; radius: number; yOff: number; spin: number; sz: number; hex: number }> = [];

  constructor() {
    super();
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xfb7185,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mats.push(this.ringMat);
    for (let i = 0; i < 2; i++) {
      const geo = new THREE.TorusGeometry(19 + i * 7.5, i === 0 ? 1.4 : 0.75, 6, 48);
      this.geos.push(geo);
      const m = new THREE.Mesh(geo, this.ringMat);
      m.position.set(0, 24, -146);
      m.rotation.x = Math.PI * (i === 0 ? 0.42 : 0.12);
      m.rotation.y = i * 0.35;
      this.ringMeshes.push(m);
      this.group.add(m);
    }

    // Spiraling debris chunks pulled toward the black hole horizon
    const debGeo = new THREE.OctahedronGeometry(0.9, 0);
    const debMat = new THREE.MeshStandardMaterial({
      color: 0x2c1622,
      emissive: 0xf43f5e,
      emissiveIntensity: 0.55,
      roughness: 0.7,
    });
    this.geos.push(debGeo);
    this.mats.push(debMat);
    const dCount = 42;
    this.debrisIM = new THREE.InstancedMesh(debGeo, debMat, dCount);
    this.debrisIM.frustumCulled = false;
    for (let i = 0; i < dCount; i++) {
      const hex = i % 3 === 0 ? 0xfda4af : i % 3 === 1 ? 0xfb7185 : 0xfb923c;
      this.debrisData.push({
        angle: Math.random() * Math.PI * 2,
        radius: 14 + Math.random() * 28,
        yOff: (Math.random() - 0.5) * 14,
        spin: 0.6 + Math.random() * 1.4,
        sz: 0.5 + Math.random() * 0.9,
        hex,
      });
      _col.setHex(hex);
      this.debrisIM.setColorAt(i, _col);
    }
    if (this.debrisIM.instanceColor) this.debrisIM.instanceColor.needsUpdate = true;
    this.group.add(this.debrisIM);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    const isLow = q === 'low';
    for (const r of this.ringMeshes) r.visible = !isLow;
    this.debrisIM.visible = !isLow;
  }

  public update(dt: number, _scrollSpeed: number, alpha: number, elapsed: number): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';
    this.ringMat.opacity = alpha * (0.34 + 0.1 * Math.sin(elapsed * 1.8));
    for (let i = 0; i < this.ringMeshes.length; i++) {
      this.ringMeshes[i].rotation.z += dt * (i === 0 ? 0.55 : -0.35);
    }

    const dCount = isHigh ? this.debrisData.length : 18;
    for (let i = 0; i < this.debrisData.length; i++) {
      if (i >= dCount) {
        _m4.makeScale(0, 0, 0);
        this.debrisIM.setMatrixAt(i, _m4);
        continue;
      }
      const d = this.debrisData[i];
      d.radius -= dt * (4.5 + (42 - d.radius) * 0.15);
      d.angle += dt * (0.45 + 14 / Math.max(6, d.radius));
      if (d.radius < 7) {
        d.radius = 38 + Math.random() * 12;
      }
      const x = Math.cos(d.angle) * d.radius;
      const y = 18 + Math.sin(d.angle) * d.radius * 0.35 + d.yOff * (d.radius / 42);
      const z = -125 + Math.sin(d.angle) * 28;
      _e.set(elapsed * d.spin, elapsed * d.spin * 0.8, 0);
      _q.setFromEuler(_e);
      _m4.compose(_v.set(x, y, z), _q, _s.setScalar(d.sz * Math.min(1, d.radius / 14)));
      this.debrisIM.setMatrixAt(i, _m4);
    }
    this.debrisIM.instanceMatrix.needsUpdate = true;
  }
}

// ─── 11. OBSIDIAN CITADEL: Fortress towers, sweeping golden searchlights ───
class ObsidianCitadelArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'obsidian_citadel';
  private towerIM: THREE.InstancedMesh;
  private beaconIM: THREE.InstancedMesh;
  private beamIM: THREE.InstancedMesh;
  private beamMat: THREE.MeshBasicMaterial;
  private towerData: Array<{ x: number; z: number; h: number; phase: number; side: number }> = [];

  constructor() {
    super();
    const towerGeo = mergeNormalizedGeometries([
      { geometry: new THREE.BoxGeometry(5.2, 1, 5.2), matrix: new THREE.Matrix4().makeTranslation(0, 0.5, 0) },
      { geometry: new THREE.BoxGeometry(3.2, 0.25, 3.2), matrix: new THREE.Matrix4().makeTranslation(0, 1.12, 0) },
    ]);
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x161410,
      emissive: 0x3b2a08,
      emissiveIntensity: 0.35,
      metalness: 0.82,
      roughness: 0.45,
    });
    const beaconGeo = new THREE.SphereGeometry(0.42, 6, 6);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beamGeo = new THREE.ConeGeometry(4.2, 42, 12, 1, true);
    beamGeo.translate(0, 21, 0);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.geos.push(towerGeo, beaconGeo, beamGeo);
    this.mats.push(towerMat, beaconMat, this.beamMat);

    const count = 12;
    this.towerIM = new THREE.InstancedMesh(towerGeo, towerMat, count);
    this.beaconIM = new THREE.InstancedMesh(beaconGeo, beaconMat, count);
    this.beamIM = new THREE.InstancedMesh(beamGeo, this.beamMat, count);
    this.towerIM.frustumCulled = false;
    this.beaconIM.frustumCulled = false;
    this.beamIM.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.towerData.push({
        x: side * (20 + (i % 3) * 3.8),
        z: 52 - Math.floor(i / 2) * 34,
        h: 12 + (i % 3) * 5.5,
        phase: i * 1.15,
        side,
      });
    }
    this.group.add(this.towerIM, this.beaconIM, this.beamIM);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    const isLow = q === 'low';
    this.towerIM.visible = q === 'high';
    this.beaconIM.visible = !isLow;
    this.beamIM.visible = !isLow;
  }

  public update(dt: number, scrollSpeed: number, alpha: number, elapsed: number): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';
    this.beamMat.opacity = 0.14 * alpha;

    for (let i = 0; i < this.towerData.length; i++) {
      const t = this.towerData[i];
      t.z += scrollSpeed * dt;
      if (t.z > 65) t.z -= 204;
      if (isHigh) {
        _m4.compose(_v.set(t.x, -8, t.z), _q.identity(), _s.set(1, t.h, 1));
        this.towerIM.setMatrixAt(i, _m4);
      }
      const topY = -8 + t.h * 1.15;
      _m4.compose(_v.set(t.x, topY + 0.5, t.z), _q.identity(), _s.setScalar(1));
      this.beaconIM.setMatrixAt(i, _m4);

      if (isHigh || i % 2 === 0) {
        const sweepZ = t.side * (0.45 + 0.35 * Math.sin(elapsed * 0.65 + t.phase));
        const sweepX = 0.25 * Math.cos(elapsed * 0.48 + t.phase);
        _e.set(sweepX, 0, sweepZ);
        _q.setFromEuler(_e);
        _m4.compose(_v.set(t.x, topY, t.z), _q, _s.setScalar(1));
      } else {
        _m4.makeScale(0, 0, 0);
      }
      this.beamIM.setMatrixAt(i, _m4);
    }
    if (isHigh) this.towerIM.instanceMatrix.needsUpdate = true;
    this.beaconIM.instanceMatrix.needsUpdate = true;
    this.beamIM.instanceMatrix.needsUpdate = true;
  }
}

// ─── 12. ZENITH OMEGA: Grand orbital ring & live distant fleet battle ───
class ZenithOmegaArena extends BaseArena implements ExtendedLivingArena {
  public readonly id: ArenaThemeId = 'zenith_omega';
  private stationRing: THREE.Mesh;
  private shipIM: THREE.InstancedMesh;
  private shipData: Array<{ x: number; y: number; z: number; phase: number; side: number }> = [];
  private tracerIM: THREE.InstancedMesh;
  private tracerData: Array<{ active: boolean; x: number; y: number; z: number; vx: number; vy: number; life: number; hex: number }> = [];
  private flashIM: THREE.InstancedMesh;
  private flashData: Array<{ active: boolean; x: number; y: number; z: number; life: number; maxLife: number; sz: number }> = [];
  private fireTimer = 0;

  constructor() {
    super();
    const ringGeo = new THREE.TorusGeometry(48, 2.2, 8, 60);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.42,
      metalness: 0.9,
      roughness: 0.28,
    });
    this.geos.push(ringGeo);
    this.mats.push(ringMat);
    this.stationRing = new THREE.Mesh(ringGeo, ringMat);
    this.stationRing.position.set(0, 22, -138);
    this.stationRing.rotation.x = Math.PI * 0.34;
    this.group.add(this.stationRing);

    // Distant fleet silhouettes fighting in the background
    const shipGeo = mergeNormalizedGeometries([
      { geometry: new THREE.BoxGeometry(1.6, 0.7, 5.2) },
      { geometry: new THREE.BoxGeometry(4.4, 0.35, 1.8), matrix: new THREE.Matrix4().makeTranslation(0, 0, -0.8) },
    ]);
    const shipMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.35,
      metalness: 0.8,
      roughness: 0.42,
    });
    this.geos.push(shipGeo);
    this.mats.push(shipMat);
    const shipCount = 8;
    this.shipIM = new THREE.InstancedMesh(shipGeo, shipMat, shipCount);
    this.shipIM.frustumCulled = false;
    for (let i = 0; i < shipCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.shipData.push({
        x: side * (22 + (i % 4) * 6.5),
        y: 8 + (i % 3) * 8,
        z: -95 - (i % 4) * 14,
        phase: i * 1.1,
        side,
      });
    }
    this.group.add(this.shipIM);

    // Distant battle laser tracers
    const trGeo = new THREE.BoxGeometry(0.28, 0.28, 5.5);
    const trMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.geos.push(trGeo);
    this.mats.push(trMat);
    const trCount = 24;
    this.tracerIM = new THREE.InstancedMesh(trGeo, trMat, trCount);
    this.tracerIM.frustumCulled = false;
    _m4.makeScale(0, 0, 0);
    _col.setHex(0x67e8f9);
    for (let i = 0; i < trCount; i++) {
      this.tracerData.push({ active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, life: 0, hex: 0x67e8f9 });
      this.tracerIM.setMatrixAt(i, _m4);
      this.tracerIM.setColorAt(i, _col);
    }
    this.tracerIM.instanceMatrix.needsUpdate = true;
    if (this.tracerIM.instanceColor) this.tracerIM.instanceColor.needsUpdate = true;
    this.group.add(this.tracerIM);

    // Distant battle explosion flashes
    const flTex = createSoftGlowTex('rgba(255,250,220,0.95)', 'rgba(255,110,40,0.58)');
    const flGeo = new THREE.PlaneGeometry(1, 1);
    const flMat = new THREE.MeshBasicMaterial({
      map: flTex,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.texs.push(flTex);
    this.geos.push(flGeo);
    this.mats.push(flMat);
    const flCount = 12;
    this.flashIM = new THREE.InstancedMesh(flGeo, flMat, flCount);
    this.flashIM.frustumCulled = false;
    _m4.makeScale(0, 0, 0);
    for (let i = 0; i < flCount; i++) {
      this.flashData.push({ active: false, x: 0, y: -999, z: 0, life: 0, maxLife: 0.6, sz: 4 });
      this.flashIM.setMatrixAt(i, _m4);
    }
    this.flashIM.instanceMatrix.needsUpdate = true;
    this.group.add(this.flashIM);
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    const isLow = q === 'low';
    this.stationRing.visible = !isLow;
    this.shipIM.visible = q === 'high';
    this.tracerIM.visible = !isLow;
    this.flashIM.visible = !isLow;
  }

  public update(dt: number, _scrollSpeed: number, alpha: number, elapsed: number, camQ: THREE.Quaternion): void {
    if (this.quality === 'low') return;
    const isHigh = this.quality === 'high';

    this.stationRing.rotation.z += dt * 0.08;

    if (isHigh) {
      for (let i = 0; i < this.shipData.length; i++) {
        const s = this.shipData[i];
        _e.set(0, -s.side * Math.PI * 0.42, Math.sin(elapsed * 0.5 + s.phase) * 0.06);
        _q.setFromEuler(_e);
        _m4.compose(_v.set(s.x, s.y + Math.sin(elapsed * 0.7 + s.phase) * 1.1, s.z), _q, _s.setScalar(1.3));
        this.shipIM.setMatrixAt(i, _m4);
      }
      this.shipIM.instanceMatrix.needsUpdate = true;
    }

    this.fireTimer -= dt;
    if (this.fireTimer <= 0) {
      this.fireTimer = isHigh ? 0.16 : 0.34;
      const shooter = this.shipData[Math.floor(Math.random() * this.shipData.length)];
      const tr = this.tracerData.find((t) => !t.active);
      if (tr) {
        tr.active = true;
        tr.x = shooter.x;
        tr.y = shooter.y;
        tr.z = shooter.z;
        tr.vx = -shooter.side * (48 + Math.random() * 24);
        tr.vy = (Math.random() - 0.5) * 10;
        tr.life = 0.85;
        tr.hex = shooter.side < 0 ? 0x38bdf8 : 0xff4d4d;
      }
      if (Math.random() < 0.45) {
        const fl = this.flashData.find((f) => !f.active);
        if (fl) {
          fl.active = true;
          fl.x = -shooter.x * (0.6 + Math.random() * 0.5);
          fl.y = shooter.y + (Math.random() - 0.5) * 5;
          fl.z = shooter.z - 5;
          fl.maxLife = 0.45 + Math.random() * 0.35;
          fl.life = fl.maxLife;
          fl.sz = 4.5 + Math.random() * 4.5;
        }
      }
    }

    for (let i = 0; i < this.tracerData.length; i++) {
      const t = this.tracerData[i];
      if (!t.active) {
        _m4.makeScale(0, 0, 0);
        this.tracerIM.setMatrixAt(i, _m4);
        continue;
      }
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        _m4.makeScale(0, 0, 0);
        this.tracerIM.setMatrixAt(i, _m4);
        continue;
      }
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      _e.set(0, Math.PI * 0.5, 0);
      _q.setFromEuler(_e);
      _m4.compose(_v.set(t.x, t.y, t.z), _q, _s.setScalar(1));
      this.tracerIM.setMatrixAt(i, _m4);
      _col.setHex(t.hex).multiplyScalar(alpha);
      this.tracerIM.setColorAt(i, _col);
    }
    this.tracerIM.instanceMatrix.needsUpdate = true;
    if (this.tracerIM.instanceColor) this.tracerIM.instanceColor.needsUpdate = true;

    for (let i = 0; i < this.flashData.length; i++) {
      const f = this.flashData[i];
      if (!f.active) {
        _m4.makeScale(0, 0, 0);
        this.flashIM.setMatrixAt(i, _m4);
        continue;
      }
      f.life -= dt;
      if (f.life <= 0) {
        f.active = false;
        _m4.makeScale(0, 0, 0);
        this.flashIM.setMatrixAt(i, _m4);
        continue;
      }
      const p = 1 - f.life / f.maxLife;
      const sz = f.sz * Math.sin(p * Math.PI) * alpha;
      _m4.compose(_v.set(f.x, f.y, f.z), camQ, _s.set(sz, sz, 1));
      this.flashIM.setMatrixAt(i, _m4);
    }
    this.flashIM.instanceMatrix.needsUpdate = true;
  }
}

export function createExtendedLivingArenas(): ExtendedLivingArena[] {
  return [
    new CryoPrismArena(),
    new BiolumAbyssArena(),
    new CrimsonMagmaArena(),
    new HyperionFoundryArena(),
    new QuantumGridArena(),
    new SynthwaveHorizonArena(),
    new VioletVoidArena(),
    new AstralHelixArena(),
    new SolarCoronaArena(),
    new SingularityHorizonArena(),
    new ObsidianCitadelArena(),
    new ZenithOmegaArena(),
  ];
}
