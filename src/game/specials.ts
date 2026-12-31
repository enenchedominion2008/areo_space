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
  addCameraShake: (amt: number) => void;
  setPlayerVisualHidden: (hidden: boolean) => void;
  setPlayerGhostOpacity: (ghostActive: boolean) => void;
  setPlayerPositionOverride: (x: number, y: number, z: number) => void;
  getPlayerPosition: () => { x: number; y: number; z: number };
  setEnemiesMindHacked: (duration: number) => void;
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

  // 1. SUPERNOVA (6 giant sweeping lasers)
  private supernovaGroup = new THREE.Group();
  private supernovaBeams: THREE.Group[] = [];
  private supernovaCore: THREE.Mesh;

  // 2. SHADOW ARMY (4 ghost clone fighters)
  private shadowGroup = new THREE.Group();
  private shadowClones: THREE.Group[] = [];

  // 3. ORBITAL STRIKE (8 giant sky beams)
  private orbitalGroup = new THREE.Group();
  private skyBeams: SkyBeamState[] = [];

  // 4. TIME STOP (giant clockwork halo)
  private timeGroup = new THREE.Group();
  private timeOuterRing: THREE.Mesh;
  private timeHandLong: THREE.Mesh;
  private timeHandShort: THREE.Mesh;

  // 5. NINE-TAIL FURY (fire fox transformation + slash arc)
  private foxGroup = new THREE.Group();
  private foxTails: THREE.Mesh[] = [];
  private foxSlashArc: THREE.Mesh;

  // 6. PLANET BREAKER (colossal railgun beam + shock rings)
  private railGroup = new THREE.Group();
  private railChargeOrb: THREE.Mesh;
  private railCoreBeam: THREE.Mesh;
  private railOuterBeam: THREE.Mesh;
  private railShockRings: THREE.Mesh[] = [];

  // 7. MIND HACK (expanding cyber dome + orbiting hex rings)
  private hackGroup = new THREE.Group();
  private hackDome: THREE.Mesh;
  private hackRings: THREE.Mesh[] = [];

  // 8. DRAGON WRATH (giant articulated 16-segment golden energy dragon)
  private dragonGroup = new THREE.Group();
  private dragonSegments: THREE.Group[] = [];
  private dragonShieldRing: THREE.Mesh;
  private dragonTrailX = new Float32Array(24);
  private dragonTrailY = new Float32Array(24);
  private dragonTrailZ = new Float32Array(24);
  private dragonAge = 0;

  private disposedGeos: THREE.BufferGeometry[] = [];
  private disposedMats: THREE.Material[] = [];

  constructor(private readonly scene: THREE.Scene, private readonly cb: SpecialCallbacks) {
    this.group.visible = true;
    this.scene.add(this.group);

    // ─── 1. SUPERNOVA ──────────────────────────────────────────────────────────
    const novaCoreMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.supernovaCore = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(1.4, 14, 12)), novaCoreMat);
    this.supernovaGroup.add(this.supernovaCore);

    const beamInnerGeo = this.trackGeo(new THREE.CylinderGeometry(0.42, 0.58, 92, 10, 1, true));
    beamInnerGeo.rotateX(Math.PI / 2);
    beamInnerGeo.translate(0, 0, -46);
    const beamOuterGeo = this.trackGeo(new THREE.CylinderGeometry(0.95, 1.35, 92, 10, 1, true));
    beamOuterGeo.rotateX(Math.PI / 2);
    beamOuterGeo.translate(0, 0, -46);
    const beamInnerMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const beamOuterMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe879f9,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const beamAltMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Group();
      b.add(new THREE.Mesh(beamInnerGeo, beamInnerMat));
      b.add(new THREE.Mesh(beamOuterGeo, i % 2 === 0 ? beamOuterMat : beamAltMat));
      this.supernovaBeams.push(b);
      this.supernovaGroup.add(b);
    }
    this.supernovaGroup.visible = false;
    this.group.add(this.supernovaGroup);

    // ─── 2. SHADOW ARMY (4 holographic ghost jets) ────────────────────────────
    const ghostHullMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const ghostEdgeMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const ghostBodyGeo = this.trackGeo(new THREE.ConeGeometry(0.65, 2.8, 4));
    ghostBodyGeo.rotateX(-Math.PI / 2);
    const ghostWingGeo = this.trackGeo(new THREE.BoxGeometry(3.4, 0.08, 1.1));
    const ghostSpineGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.25, 2.6));
    for (let i = 0; i < 4; i++) {
      const clone = new THREE.Group();
      clone.add(new THREE.Mesh(ghostBodyGeo, ghostHullMat));
      const wing = new THREE.Mesh(ghostWingGeo, ghostHullMat);
      wing.position.set(0, 0, 0.35);
      clone.add(wing);
      const spine = new THREE.Mesh(ghostSpineGeo, ghostEdgeMat);
      clone.add(spine);
      clone.scale.setScalar(0.88);
      this.shadowClones.push(clone);
      this.shadowGroup.add(clone);
    }
    this.shadowGroup.visible = false;
    this.group.add(this.shadowGroup);

    // ─── 3. ORBITAL STRIKE (8 giant sky beams) ────────────────────────────────
    const skyCoreGeo = this.trackGeo(new THREE.CylinderGeometry(1.1, 1.4, 58, 12, 1, true));
    const skySheathGeo = this.trackGeo(new THREE.CylinderGeometry(2.3, 2.8, 58, 12, 1, true));
    const skyRingGeo = this.trackGeo(new THREE.RingGeometry(1.8, 2.6, 20));
    skyRingGeo.rotateX(-Math.PI / 2);
    const skyCoreMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfff7ed,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const skySheathMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfb7185,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const skyRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Group();
      m.add(new THREE.Mesh(skyCoreGeo, skyCoreMat));
      m.add(new THREE.Mesh(skySheathGeo, skySheathMat));
      const ring = new THREE.Mesh(skyRingGeo, skyRingMat);
      ring.position.set(0, -10, 0);
      m.add(ring);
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

    // ─── 4. TIME STOP (giant floating emerald clockwork halo) ─────────────────
    const timeMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const timeRimMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xa7f3d0,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.timeOuterRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(9.5, 0.22, 8, 48)), timeMat);
    const innerClockRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(6.8, 0.14, 8, 36)), timeRimMat);
    this.timeOuterRing.add(innerClockRing);
    const tickGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 1.35, 0.12));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const tick = new THREE.Mesh(tickGeo, timeRimMat);
      tick.position.set(Math.cos(a) * 8.1, Math.sin(a) * 8.1, 0);
      tick.rotation.z = a + Math.PI / 2;
      this.timeOuterRing.add(tick);
    }
    this.timeHandLong = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 6.2, 0.18)), timeRimMat);
    this.timeHandLong.position.set(0, 2.7, 0.2);
    this.timeHandShort = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 4.1, 0.18)), timeMat);
    this.timeHandShort.position.set(0, 1.7, 0.25);
    this.timeGroup.add(this.timeOuterRing);
    this.timeGroup.add(this.timeHandLong);
    this.timeGroup.add(this.timeHandShort);
    this.timeGroup.position.set(0, 0.5, -24);
    this.timeGroup.visible = false;
    this.group.add(this.timeGroup);

    // ─── 5. NINE-TAIL FURY (sculptural glowing Fire Fox + 9 flame tails) ──────
    const foxCoreMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffedd5,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const foxFlameMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff2e93,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const foxOrangeMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const foxBody = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.85, 2.7, 6)), foxCoreMat);
    foxBody.rotation.x = -Math.PI / 2;
    this.foxGroup.add(foxBody);
    const foxHead = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.75, 1.45, 5)), foxOrangeMat);
    foxHead.rotation.x = -Math.PI / 2;
    foxHead.position.set(0, 0.18, -1.6);
    this.foxGroup.add(foxHead);
    const earGeo = this.trackGeo(new THREE.ConeGeometry(0.28, 1.25, 4));
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, foxFlameMat);
      ear.position.set(sx * 0.42, 0.72, -1.15);
      ear.rotation.z = sx * -0.35;
      ear.rotation.x = -0.25;
      this.foxGroup.add(ear);
    }
    const tailGeo = this.trackGeo(new THREE.ConeGeometry(0.32, 3.8, 5));
    tailGeo.translate(0, 1.9, 0);
    for (let t = 0; t < 9; t++) {
      const tail = new THREE.Mesh(tailGeo, t % 2 === 0 ? foxFlameMat : foxOrangeMat);
      const frac = (t - 4) / 4; // -1 .. +1
      tail.position.set(frac * 0.35, 0.1 + (1 - Math.abs(frac)) * 0.25, 0.9);
      tail.rotation.x = Math.PI * 0.56 + (1 - Math.abs(frac)) * 0.14;
      tail.rotation.z = -frac * 0.88;
      this.foxTails.push(tail);
      this.foxGroup.add(tail);
    }
    const slashGeo = this.trackGeo(new THREE.RingGeometry(2.4, 3.5, 18, 1, 0, Math.PI * 1.15));
    this.foxSlashArc = new THREE.Mesh(
      slashGeo,
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff7ad9,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      )
    );
    this.foxSlashArc.visible = false;
    this.group.add(this.foxSlashArc);
    this.foxGroup.visible = false;
    this.group.add(this.foxGroup);

    // ─── 6. PLANET BREAKER (colossal railgun beam) ────────────────────────────
    const railOrbMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd9f99d,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.railChargeOrb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(2.0, 14, 12)), railOrbMat);
    this.railChargeOrb.position.set(0, 0, -2.5);
    this.railGroup.add(this.railChargeOrb);

    const rCoreGeo = this.trackGeo(new THREE.CylinderGeometry(1.55, 1.55, 120, 14, 1, true));
    rCoreGeo.rotateX(Math.PI / 2);
    rCoreGeo.translate(0, 0, -62);
    this.railCoreBeam = new THREE.Mesh(
      rCoreGeo,
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xf7fee7,
          transparent: true,
          opacity: 0.98,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      )
    );
    this.railGroup.add(this.railCoreBeam);

    const rOuterGeo = this.trackGeo(new THREE.CylinderGeometry(3.4, 3.8, 120, 14, 1, true));
    rOuterGeo.rotateX(Math.PI / 2);
    rOuterGeo.translate(0, 0, -62);
    this.railOuterBeam = new THREE.Mesh(
      rOuterGeo,
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xa3e635,
          transparent: true,
          opacity: 0.58,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      )
    );
    this.railGroup.add(this.railOuterBeam);

    const rRingGeo = this.trackGeo(new THREE.TorusGeometry(3.9, 0.25, 8, 24));
    const rRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xbef264,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    for (let i = 0; i < 5; i++) {
      const ring = new THREE.Mesh(rRingGeo, rRingMat);
      this.railShockRings.push(ring);
      this.railGroup.add(ring);
    }
    this.railGroup.visible = false;
    this.group.add(this.railGroup);

    // ─── 7. MIND HACK (expanding cyber-grid dome + hex rings) ─────────────────
    this.hackDome = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(1, 18, 14)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          wireframe: true,
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    this.hackGroup.add(this.hackDome);
    const hexGeo = this.trackGeo(new THREE.TorusGeometry(4.2, 0.14, 4, 6));
    const hexMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe879f9,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(hexGeo, hexMat);
      r.scale.setScalar(1 + i * 0.48);
      this.hackRings.push(r);
      this.hackGroup.add(r);
    }
    this.hackGroup.visible = false;
    this.group.add(this.hackGroup);

    // ─── 8. DRAGON WRATH (giant 16-segment golden energy dragon) ──────────────
    const dGoldMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const dCoreMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfef9c3,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const dRedMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.86,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const segGeo = this.trackGeo(new THREE.OctahedronGeometry(1.15, 0));
    const finGeo = this.trackGeo(new THREE.ConeGeometry(0.42, 2.2, 4));
    for (let i = 0; i < 16; i++) {
      const seg = new THREE.Group();
      const sScale = i === 0 ? 1.55 : Math.max(0.32, 1.18 - i * 0.055);
      if (i === 0) {
        // Sculpted horned dragon head
        const snout = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(1.1, 3.2, 6)), dGoldMat);
        snout.rotation.x = -Math.PI / 2;
        snout.position.set(0, 0, -0.9);
        seg.add(snout);
        const brow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.9, 0.75, 1.6)), dCoreMat);
        seg.add(brow);
        for (const sx of [-1, 1]) {
          const horn = new THREE.Mesh(finGeo, dRedMat);
          horn.position.set(sx * 0.78, 0.95, 0.55);
          horn.rotation.x = 0.85;
          horn.rotation.z = sx * -0.4;
          seg.add(horn);
          const eye = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.24, 8, 8)), dCoreMat);
          eye.position.set(sx * 0.65, 0.25, -0.95);
          seg.add(eye);
        }
      } else {
        const body = new THREE.Mesh(segGeo, i % 3 === 0 ? dCoreMat : dGoldMat);
        body.scale.set(sScale, sScale * 0.88, sScale * 1.28);
        seg.add(body);
        if (i % 2 === 1) {
          const dorsalFin = new THREE.Mesh(finGeo, dRedMat);
          dorsalFin.scale.setScalar(sScale * 0.65);
          dorsalFin.position.set(0, sScale * 0.95, 0);
          dorsalFin.rotation.x = 0.55;
          seg.add(dorsalFin);
        }
      }
      this.dragonSegments.push(seg);
      this.dragonGroup.add(seg);
    }
    this.dragonShieldRing = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(2.85, 0.16, 8, 28)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfde047,
          transparent: true,
          opacity: 0.75,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    this.dragonGroup.add(this.dragonShieldRing);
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
        this.supernovaGroup.position.set(p.x, p.y, p.z);
        this.cb.addCameraShake(0.45);
        this.cb.spawnExplosion(p.x, p.y, p.z - 1, 24, 0xfbbf24, 18);
        break;
      }
      case 'phantom': {
        this.shadowGroup.visible = true;
        this.cb.setPlayerGhostOpacity(true);
        this.cb.clearAllEnemyProjectiles();
        this.cb.addCameraShake(0.32);
        this.cb.spawnExplosion(p.x, p.y, p.z, 18, 0x38bdf8, 14);
        break;
      }
      case 'valkyrie': {
        this.orbitalGroup.visible = true;
        this.cb.addCameraShake(0.55);
        this.cb.clearAllEnemyProjectiles();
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
        this.timeOuterRing.scale.setScalar(0.15);
        this.cb.addCameraShake(0.38);
        this.cb.spawnExplosion(p.x, p.y, p.z - 8, 22, 0x34d399, 16);
        break;
      }
      case 'cyber_kitsune': {
        this.foxGroup.visible = true;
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
        break;
      }
      case 'ronin_x': {
        this.railGroup.visible = true;
        this.railCoreBeam.visible = false;
        this.railOuterBeam.visible = false;
        for (const r of this.railShockRings) r.visible = false;
        this.railChargeOrb.visible = true;
        this.railChargeOrb.scale.setScalar(0.2);
        this.cb.addCameraShake(0.45);
        break;
      }
      case 'netrunner': {
        this.hackGroup.visible = true;
        this.hackDome.scale.setScalar(0.5);
        this.cb.clearAllEnemyProjectiles();
        this.cb.setEnemiesMindHacked(this.duration);
        this.cb.addCameraShake(0.35);
        // Immediate hack pulse damage on all active enemies
        for (const e of this.cb.getEnemies()) {
          this.applyCappedDamage(e, (e.isBoss ? e.maxHp * 0.1 : 12) * tierMult, e.x, e.y, e.z);
        }
        break;
      }
      case 'shogun_mk9': {
        this.dragonGroup.visible = true;
        this.dragonAge = 0;
        for (let i = 0; i < this.dragonTrailX.length; i++) {
          this.dragonTrailX[i] = p.x;
          this.dragonTrailY[i] = p.y;
          this.dragonTrailZ[i] = p.z - i * 0.8;
        }
        this.cb.clearAllEnemyProjectiles();
        this.cb.addCameraShake(0.48);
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
        this.supernovaGroup.position.set(p.x, p.y, p.z);
        this.supernovaCore.scale.setScalar(1.25 + Math.sin(elapsed * 26) * 0.25);
        this.tickAccum += dt;
        const baseSweep = elapsed * 1.45;
        for (let i = 0; i < 6; i++) {
          const beam = this.supernovaBeams[i];
          const angle = ((i - 2.5) / 2.5) * 0.95 + Math.sin(baseSweep + i * 1.05) * 0.65;
          beam.rotation.y = angle;
          beam.rotation.x = Math.sin(elapsed * 3.1 + i * 1.2) * 0.14;
          const pulse = 0.85 + Math.sin(elapsed * 28 + i) * 0.22;
          beam.scale.set(pulse, pulse, 1);
        }
        // Clear projectiles swept & damage enemies every 0.12s
        if (this.tickAccum >= 0.12) {
          this.tickAccum = 0;
          this.cb.clearAllEnemyProjectiles();
          const enemies = this.cb.getEnemies();
          for (const e of enemies) {
            const dmg = (e.isBoss ? e.maxHp * 0.012 : 16 * baseDamageMult) * tierMult;
            this.applyCappedDamage(e, dmg, e.x, e.y, e.z);
          }
          this.cb.addCameraShake(0.08);
        }
        break;
      }

      case 'phantom': {
        this.tickAccum += dt;
        this.secondaryAccum += dt;
        // 4 holographic ghost clones orbiting in shifting aggressive V/diamond formations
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
              (tgt ? (tgt.x - c.position.x) * 1.2 : 0),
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
        this.tickAccum += dt;
        this.secondaryAccum += dt;
        // Animate sky beams slamming down
        for (const b of this.skyBeams) {
          if (!b.active) continue;
          b.timer -= dt;
          const prog = 1 - Math.max(0, b.timer / b.maxTimer);
          const scaleXZ = prog < 0.25 ? prog / 0.25 : Math.max(0.05, 1 - (prog - 0.25) / 0.75);
          b.mesh.scale.set(scaleXZ, 1, scaleXZ);
          b.ring.scale.setScalar(1 + prog * 3.6);
          if (!b.struck && prog >= 0.2) {
            b.struck = true;
            this.cb.spawnExplosion(b.x, 0, b.z, 18, 0xfb7185, 16);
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
        const s = THREE.MathUtils.damp(this.timeOuterRing.scale.x, 1.15, 7, dt);
        this.timeOuterRing.scale.setScalar(s);
        this.timeOuterRing.rotation.z = elapsed * 0.14;
        this.timeHandLong.rotation.z = -Math.sin(elapsed * 0.5) * 0.06; // frozen ticking feel
        this.timeHandShort.rotation.z = 0.65;
        break;
      }

      case 'cyber_kitsune': {
        const enemies = this.cb.getEnemies();
        this.tickAccum += dt;
        if (this.foxSlashTimer > 0) {
          this.foxSlashTimer -= dt;
          this.foxSlashArc.visible = true;
          this.foxSlashArc.scale.setScalar(1.25 + (0.22 - this.foxSlashTimer) * 6);
          this.foxSlashArc.rotation.z += dt * 16;
          (this.foxSlashArc.material as THREE.MeshBasicMaterial).opacity = Math.max(0, this.foxSlashTimer / 0.22);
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
            this.foxSlashTimer = 0.22;
            const dmg = (target.isBoss ? target.maxHp * 0.045 : 32 * baseDamageMult) * tierMult;
            this.applyCappedDamage(target, dmg, target.x, target.y, target.z);
            this.cb.spawnExplosion(target.x, target.y, target.z, 12, 0xff2e93, 14);
            this.cb.addCameraShake(0.14);
          }
        }
        this.foxX = THREE.MathUtils.damp(this.foxX, tx, 18, dt);
        this.foxY = THREE.MathUtils.damp(this.foxY, ty, 18, dt);
        this.foxZ = THREE.MathUtils.damp(this.foxZ, tz, 18, dt);
        this.foxGroup.position.set(this.foxX, this.foxY, this.foxZ);
        this.foxGroup.rotation.z = THREE.MathUtils.clamp((tx - this.foxX) * -0.18, -0.75, 0.75);
        this.cb.setPlayerPositionOverride(this.foxX, this.foxY, Math.min(0, this.foxZ * 0.15));
        for (let t = 0; t < this.foxTails.length; t++) {
          const frac = (t - 4) / 4;
          this.foxTails[t].rotation.z = -frac * 0.88 + Math.sin(elapsed * 18 + t * 0.9) * 0.24;
        }
        this.cb.clearEnemyProjectilesNear(this.foxX, this.foxY, this.foxZ, 8);
        break;
      }

      case 'ronin_x': {
        this.railGroup.position.set(p.x, p.y, p.z);
        const charging = elapsed < 0.35;
        if (charging) {
          const cProg = elapsed / 0.35;
          this.railChargeOrb.visible = true;
          this.railChargeOrb.scale.setScalar(0.35 + cProg * 1.65);
          this.railCoreBeam.visible = false;
          this.railOuterBeam.visible = false;
        } else {
          this.railChargeOrb.scale.setScalar(1.3 + Math.sin(elapsed * 32) * 0.25);
          this.railCoreBeam.visible = true;
          this.railOuterBeam.visible = true;
          const beamPulse = 0.9 + Math.sin(elapsed * 38) * 0.18;
          this.railCoreBeam.scale.set(beamPulse, beamPulse, 1);
          this.railOuterBeam.scale.set(beamPulse * 1.15, beamPulse * 1.15, 1);
          for (let i = 0; i < this.railShockRings.length; i++) {
            const ring = this.railShockRings[i];
            ring.visible = true;
            const zProg = ((elapsed * 2.4 + i * 0.2) % 1);
            ring.position.set(0, 0, -4 - zProg * 95);
            ring.scale.setScalar(0.85 + zProg * 0.8);
          }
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
                this.cb.spawnExplosion(e.x, e.y, e.z, 6, 0xa3e635, 12);
              }
            }
            this.cb.addCameraShake(0.11);
          }
        }
        break;
      }

      case 'netrunner': {
        this.hackGroup.position.set(p.x, p.y, p.z);
        const expand = Math.min(48, 1 + elapsed * 38);
        this.hackDome.scale.setScalar(expand);
        this.hackDome.rotation.y += dt * 1.4;
        const domeMat = this.hackDome.material as THREE.MeshBasicMaterial;
        domeMat.opacity = Math.max(0.08, 0.55 - elapsed * 0.14);
        for (let i = 0; i < this.hackRings.length; i++) {
          const r = this.hackRings[i];
          r.rotation.x = elapsed * (1.5 + i * 0.45);
          r.rotation.y = elapsed * (1.2 - i * 0.3);
        }
        break;
      }

      case 'shogun_mk9': {
        this.dragonAge += dt;
        const t = this.dragonAge;
        // Shift trail history cleanly every tick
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
          const sx = this.dragonTrailX[i];
          const sy = this.dragonTrailY[i];
          const sz = this.dragonTrailZ[i];
          seg.position.set(sx, sy, sz);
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

  public dispose(): void {
    this.clear();
    this.scene.remove(this.group);
    for (const g of this.disposedGeos) g.dispose();
    for (const m of this.disposedMats) m.dispose();
  }
}
