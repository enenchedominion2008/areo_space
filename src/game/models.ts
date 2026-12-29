import * as THREE from 'three';
import {
  JET_SKINS,
  JETS,
  TRAIL_COLORS,
  type BombKind,
  type EnemyKind,
  type FragmentKind,
  type JetId,
  type JetSkinId,
  type TrailColorId,
} from './types';
import {
  createEnergyConeMaterial,
  createExhaustPlumeMaterial,
  getEnemyHullTextures,
  getPlayerHullTextures,
  getTrimMetalTextures,
} from './hullTextures';
import { createEnergyShieldMaterial } from './shieldShader';
import { mergeNormalizedGeometries } from './geometryMerge';

export interface PlayerShipRig {
  group: THREE.Group;
  leftCannon: THREE.Group;
  rightCannon: THREE.Group;
  leftFlame: THREE.Mesh;
  rightFlame: THREE.Mesh;
  leftAfterburnerTrail: THREE.Mesh;
  rightAfterburnerTrail: THREE.Mesh;
  ramProw: THREE.Mesh;
  shieldBubble: THREE.Mesh;
  leftMuzzle: THREE.Mesh;
  rightMuzzle: THREE.Mesh;
  accentRing?: THREE.Mesh;
  secondaryRing?: THREE.Mesh;
  boostAura?: THREE.Mesh;
}

export interface EnemyRig {
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  baseMaterials: THREE.Material[];
  coreMesh: THREE.Mesh;
  telegraphHalo: THREE.Mesh;
  baseEmissives: THREE.Color[];
  baseEmissiveIntensities: number[];
  baseScale: number;
}

const ENEMY_HIT_FLASH_MAT = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  emissive: 0xffffff,
  emissiveIntensity: 1.8,
  roughness: 0.2,
  metalness: 0.1,
});
ENEMY_HIT_FLASH_MAT.userData.shared = true;

interface EnemyTemplatePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  isHitMesh: boolean;
  isCore: boolean;
  isTelegraph: boolean;
  position?: THREE.Vector3;
}

const ENEMY_TEMPLATE_CACHE = new Map<string, EnemyTemplatePart[]>();

export function setEnemyHitFlash(rig: EnemyRig, flashOn: boolean): void {
  for (let i = 0; i < rig.hitMeshes.length; i++) {
    const m = rig.hitMeshes[i];
    const target = flashOn ? ENEMY_HIT_FLASH_MAT : rig.baseMaterials[i];
    if (m.material !== target) {
      m.material = target;
    }
  }
}

/**
 * Merges static child meshes of a Group that share the exact same material instance,
 * leaving excluded dynamic/animated objects untouched.
 */
function mergeStaticChildrenByMaterial(group: THREE.Group, exclude: Set<THREE.Object3D>): void {
  group.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }>>();
  const toRemove: THREE.Mesh[] = [];

  for (const child of group.children) {
    if (exclude.has(child)) continue;
    if (!(child instanceof THREE.Mesh)) continue;
    if (child.children.length > 0) continue;
    if (Array.isArray(child.material)) continue;
    const mat = child.material;
    let list = buckets.get(mat);
    if (!list) {
      list = [];
      buckets.set(mat, list);
    }
    list.push({ geometry: child.geometry, matrix: child.matrixWorld.clone() });
    toRemove.push(child);
  }

  for (const m of toRemove) {
    group.remove(m);
  }
  for (const [mat, parts] of buckets.entries()) {
    const mergedGeo = mergeNormalizedGeometries(parts, true);
    const mergedMesh = new THREE.Mesh(mergedGeo, mat);
    group.add(mergedMesh);
  }
}

function createCyberWingShape(span: number, length: number, sweep: number, notch = 0.25): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, length * 0.58);
  shape.lineTo(span * 0.28, length * 0.2);
  shape.lineTo(span * 0.54, length * (0.04 - sweep * 0.25));
  shape.lineTo(span, -length * sweep);
  shape.lineTo(span * 0.92, -length * (sweep + 0.18));
  shape.lineTo(span * 0.62, -length * (0.44 + notch * 0.14));
  shape.lineTo(span * 0.34, -length * 0.36);
  shape.lineTo(span * 0.22, -length * 0.52);
  shape.lineTo(0, -length * 0.44);
  shape.lineTo(-span * 0.22, -length * 0.52);
  shape.lineTo(-span * 0.34, -length * 0.36);
  shape.lineTo(-span * 0.62, -length * (0.44 + notch * 0.14));
  shape.lineTo(-span * 0.92, -length * (sweep + 0.18));
  shape.lineTo(-span, -length * sweep);
  shape.lineTo(-span * 0.54, length * (0.04 - sweep * 0.25));
  shape.lineTo(-span * 0.28, length * 0.2);
  shape.closePath();
  return shape;
}

function applyBoxUvScale(geo: THREE.BufferGeometry, scale = 0.42): void {
  const uv = geo.getAttribute('uv');
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * scale, uv.getY(i) * scale);
  }
  uv.needsUpdate = true;
}

export function createPlayerShip(
  jetId: JetId = 'vanguard',
  skinId: JetSkinId = 'factory',
  trailId: TrailColorId = 'jet_default'
): PlayerShipRig {
  const group = new THREE.Group();
  const spec = JETS[jetId];
  const skin = JET_SKINS[skinId] ?? JET_SKINS.factory;
  const trail = TRAIL_COLORS[trailId] ?? TRAIL_COLORS.jet_default;

  const hullTex = getPlayerHullTextures();
  const trimTex = getTrimMetalTextures();

  // Grounded cinematic aerospace metal palettes (keeping each jet distinct)
  const hullColorMap: Record<JetId, number> = {
    vanguard: 0x3b485e,
    phantom: 0x26384a,
    valkyrie: 0x4f2731,
    chrono: 0x99b8cf,
    cyber_kitsune: 0x382849,
    ronin_x: 0x324034,
    netrunner: 0x273a4e,
    shogun_mk9: 0x3a3128,
  };

  const secondaryColorMap: Record<JetId, number> = {
    vanguard: 0x56647a,
    phantom: 0x324a62,
    valkyrie: 0x733240,
    chrono: 0x5f8cb0,
    cyber_kitsune: 0x56396d,
    ronin_x: 0x4c5d49,
    netrunner: 0x375470,
    shogun_mk9: 0x5b4a38,
  };

  const effectiveHullHex = skin.hullHex ?? hullColorMap[jetId];
  const effectiveSecondaryHex = skin.secondaryHex ?? secondaryColorMap[jetId];
  const effectiveTrimHex =
    skin.trimHex ?? (jetId === 'valkyrie' || jetId === 'shogun_mk9' ? 0xc79a4b : 0xa5b1bf);
  const effectiveAccentHex = skin.accentHex ?? spec.accentHex;
  const effectiveTrailHex = trail.hex ?? effectiveAccentHex;

  // Textured brushed-anodized titanium hull with panel grooves, rivets & scratches
  const hullMat = new THREE.MeshPhysicalMaterial({
    color: effectiveHullHex,
    map: hullTex.map,
    bumpMap: hullTex.bumpMap,
    bumpScale: 0.042,
    roughnessMap: hullTex.roughnessMap,
    metalness: skin.metalness ?? (jetId === 'chrono' ? 0.72 : 0.86),
    roughness: skin.roughness ?? (jetId === 'chrono' ? 0.56 : 0.58),
    clearcoat: skin.clearcoat ?? 0.42,
    clearcoatRoughness: 0.14,
    iridescence: skin.iridescence ?? 0,
    iridescenceIOR: 1.45,
    envMapIntensity: 1.45,
    emissive: effectiveAccentHex,
    emissiveIntensity: (skin.emissiveGlow ?? 0) * 0.45,
  });

  const secondaryArmorMat = new THREE.MeshPhysicalMaterial({
    color: effectiveSecondaryHex,
    map: hullTex.map,
    bumpMap: hullTex.bumpMap,
    bumpScale: 0.036,
    roughnessMap: hullTex.roughnessMap,
    metalness: Math.min(0.95, (skin.metalness ?? 0.76) + 0.08),
    roughness: Math.max(0.32, (skin.roughness ?? 0.52) - 0.06),
    clearcoat: skin.clearcoat ?? 0.34,
    clearcoatRoughness: 0.16,
    iridescence: (skin.iridescence ?? 0) * 0.6,
    envMapIntensity: 1.38,
    emissive: effectiveAccentHex,
    emissiveIntensity: (skin.emissiveGlow ?? 0) * 0.35,
  });

  const darkFrameMat = new THREE.MeshStandardMaterial({
    color: 0x161b24,
    map: trimTex.map,
    bumpMap: trimTex.bumpMap,
    bumpScale: 0.028,
    roughnessMap: trimTex.roughnessMap,
    metalness: 0.68,
    roughness: 0.68,
    envMapIntensity: 0.95,
  });

  const trimSteelMat = new THREE.MeshStandardMaterial({
    color: effectiveTrimHex,
    map: trimTex.map,
    bumpMap: trimTex.bumpMap,
    bumpScale: 0.024,
    roughnessMap: trimTex.roughnessMap,
    metalness: 0.94,
    roughness: 0.38,
    envMapIntensity: 1.65,
  });

  const nozzleMetalMat = new THREE.MeshStandardMaterial({
    color: 0x262a32,
    bumpMap: trimTex.bumpMap,
    bumpScale: 0.025,
    metalness: 0.88,
    roughness: 0.34,
    envMapIntensity: 1.25,
  });

  const nozzleInnerGlowMat = new THREE.MeshStandardMaterial({
    color: effectiveTrailHex,
    emissive: effectiveTrailHex,
    emissiveIntensity: 1.55,
    roughness: 0.2,
    metalness: 0.1,
  });

  // Reflective armored tinted cockpit glass revealing dark pilot tub inside
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1626,
    metalness: 0.15,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 0.95,
    envMapIntensity: 2.35,
    transparent: true,
    opacity: 0.78,
    emissive: effectiveAccentHex,
    emissiveIntensity: 0.06,
  });

  const cockpitInteriorMat = new THREE.MeshStandardMaterial({
    color: 0x0d121a,
    metalness: 0.35,
    roughness: 0.78,
  });

  const cockpitHudMat = new THREE.MeshStandardMaterial({
    color: effectiveAccentHex,
    emissive: effectiveAccentHex,
    emissiveIntensity: 0.95,
    transparent: true,
    opacity: 0.7,
    roughness: 0.15,
  });

  // Refined tactical light slits (crisp, never flat neon wash)
  const neonAccentMat = new THREE.MeshStandardMaterial({
    color: effectiveAccentHex,
    emissive: effectiveAccentHex,
    emissiveIntensity: skin.aeroKit ? 1.05 : 0.82,
    roughness: 0.18,
    metalness: 0.18,
  });

  const cyberCyanMat = new THREE.MeshStandardMaterial({
    color: effectiveTrailHex,
    emissive: effectiveTrailHex,
    emissiveIntensity: 0.92,
    roughness: 0.2,
    metalness: 0.15,
  });

  const greenLaserAccentMat = new THREE.MeshStandardMaterial({
    color: 0x4ade80,
    emissive: 0x22ff66,
    emissiveIntensity: 0.78,
    roughness: 0.22,
    metalness: 0.15,
  });

  const navPortMat = new THREE.MeshStandardMaterial({
    color: 0xff4d4d,
    emissive: 0xff3b30,
    emissiveIntensity: 1.35,
    roughness: 0.18,
  });
  const navStbdMat = new THREE.MeshStandardMaterial({
    color: 0x4ade80,
    emissive: 0x22c55e,
    emissiveIntensity: 1.35,
    roughness: 0.18,
  });

  // 1. Sculpted Multi-Plate Aerospace Wing Chassis
  const wingSpan =
    jetId === 'phantom'
      ? 2.75
      : jetId === 'cyber_kitsune'
      ? 2.6
      : jetId === 'shogun_mk9'
      ? 2.85
      : jetId === 'valkyrie'
      ? 2.55
      : 2.45;
  const wingSweep =
    jetId === 'phantom' || jetId === 'cyber_kitsune'
      ? -0.25
      : jetId === 'valkyrie' || jetId === 'shogun_mk9'
      ? 0.46
      : 0.34;

  if (jetId === 'netrunner') {
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.12, 0.86), hullMat);
        blade.position.set(sx * 1.18, sy * 0.44, 0.22);
        blade.rotation.z = sx * sy * 0.38;
        blade.rotation.y = sx * 0.24;
        group.add(blade);

        const armorCap = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.15, 0.48), secondaryArmorMat);
        armorCap.position.set(sx * 0.92, sy * 0.42, 0.26);
        armorCap.rotation.z = sx * sy * 0.38;
        armorCap.rotation.y = sx * 0.24;
        group.add(armorCap);

        const spar = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.06, 0.12), trimSteelMat);
        spar.position.set(sx * 1.05, sy * 0.49, 0.12);
        spar.rotation.z = sx * sy * 0.38;
        spar.rotation.y = sx * 0.24;
        group.add(spar);

        const edgeStrip = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.035, 0.055), neonAccentMat);
        edgeStrip.position.set(sx * 1.18, sy * 0.48, -0.2);
        edgeStrip.rotation.z = sx * sy * 0.38;
        edgeStrip.rotation.y = sx * 0.24;
        group.add(edgeStrip);

        const tipNode = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), cyberCyanMat);
        tipNode.position.set(sx * 2.15, sy * 0.86, 0.45);
        group.add(tipNode);
      }
    }
  } else {
    const wingShape = createCyberWingShape(wingSpan, 3.1, wingSweep, jetId === 'vanguard' ? 0.45 : 0.22);
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: jetId === 'valkyrie' || jetId === 'shogun_mk9' ? 0.26 : 0.19,
      bevelEnabled: true,
      bevelThickness: 0.065,
      bevelSize: 0.055,
      bevelSegments: 2,
    });
    wingGeo.rotateX(Math.PI / 2);
    wingGeo.center();
    applyBoxUvScale(wingGeo, 0.38);
    const wingMesh = new THREE.Mesh(wingGeo, hullMat);
    wingMesh.position.set(0, 0, 0.16);
    group.add(wingMesh);

    // Layered beveled upper armor plating
    const plateShape = createCyberWingShape(wingSpan * 0.68, 1.92, wingSweep * 0.8, 0.15);
    const plateGeo = new THREE.ExtrudeGeometry(plateShape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.035,
      bevelSegments: 2,
    });
    plateGeo.rotateX(Math.PI / 2);
    plateGeo.center();
    applyBoxUvScale(plateGeo, 0.46);
    const plateMesh = new THREE.Mesh(plateGeo, secondaryArmorMat);
    plateMesh.position.set(0, 0.14, 0.18);
    group.add(plateMesh);

    // Underbelly armor keel for solid 3D weight from low camera angles
    const bellyGeo = new THREE.BoxGeometry(1.18, 0.2, 2.2);
    const belly = new THREE.Mesh(bellyGeo, darkFrameMat);
    belly.position.set(0, -0.16, 0.15);
    group.add(belly);
  }

  // Forward Canards, Sculpted Recessed Air Intakes & Turbine Compressor Vanes
  for (const side of [-1, 1]) {
    const canard = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.06, 0.36), secondaryArmorMat);
    canard.position.set(side * 0.68, 0.08, -1.25);
    canard.rotation.y = side * -0.45;
    canard.rotation.z = side * 0.12;
    group.add(canard);

    const canardTrim = new THREE.Mesh(new THREE.BoxGeometry(0.77, 0.03, 0.06), trimSteelMat);
    canardTrim.position.set(side * 0.68, 0.095, -1.4);
    canardTrim.rotation.y = side * -0.45;
    canardTrim.rotation.z = side * 0.12;
    group.add(canardTrim);

    // Recessed intake cowl (top/bottom/outer walls framing a dark tunnel)
    const intakeHousing = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 1.32), secondaryArmorMat);
    intakeHousing.position.set(side * 0.56, 0.06, -0.32);
    group.add(intakeHousing);

    const intakeTunnel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.12), cockpitInteriorMat);
    intakeTunnel.position.set(side * 0.56, 0.06, -0.95);
    group.add(intakeTunnel);

    // Compressor vanes inside intake
    for (let v = -1; v <= 1; v++) {
      const vane = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.08), trimSteelMat);
      vane.position.set(side * 0.56, 0.06 + v * 0.06, -0.99);
      group.add(vane);
    }

    const intakeGlow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.04), neonAccentMat);
    intakeGlow.position.set(side * 0.56, 0.17, -0.99);
    group.add(intakeGlow);

    // Wing-root trailing flap hinge fairings
    for (const fx of [0.95, 1.5]) {
      const fairing = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.04, 0.52, 8), darkFrameMat);
      fairing.rotation.x = Math.PI / 2;
      fairing.position.set(side * fx, -0.1, 0.65);
      group.add(fairing);
    }
  }

  // 2. Stepped Central Fuselage Spine, Radiator Louvers & Machined Conduit
  const spineWidth = jetId === 'valkyrie' || jetId === 'shogun_mk9' ? 1.18 : 0.84;
  const spineMesh = new THREE.Mesh(new THREE.BoxGeometry(spineWidth, 0.4, 3.12), hullMat);
  spineMesh.position.set(0, 0.12, -0.1);
  group.add(spineMesh);

  // Side fuselage chamfered shoulders
  for (const side of [-1, 1]) {
    const chine = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 2.75), trimSteelMat);
    chine.position.set(side * (spineWidth * 0.5 + 0.04), 0.12, -0.05);
    chine.rotation.z = side * -0.45;
    group.add(chine);
  }

  const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(spineWidth * 0.68, 0.18, 2.38), darkFrameMat);
  upperDeck.position.set(0, 0.34, 0.08);
  group.add(upperDeck);

  // Dorsal heat-sink cooling louvers along rear reactor deck
  for (let lv = 0; lv < 5; lv++) {
    const louver = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.065, 0.11), trimSteelMat);
    louver.position.set(0, 0.44, 0.42 + lv * 0.21);
    louver.rotation.x = -0.32;
    group.add(louver);
  }

  // Subtle recessed reactor conduit slit
  const coreConduit = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 1.55), neonAccentMat);
  coreConduit.position.set(0, 0.45, 0.66);
  group.add(coreConduit);

  // 3. Sculpted Nose Cone & Pitot/Sensor Array
  if (jetId === 'phantom' || jetId === 'cyber_kitsune') {
    for (const side of [-1, 1]) {
      const spear = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.78, 6), hullMat);
      spear.rotation.x = -Math.PI / 2;
      spear.position.set(side * 0.35, 0.06, -2.24);
      group.add(spear);

      const bladeTrim = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1.55), trimSteelMat);
      bladeTrim.position.set(side * 0.35, 0.18, -2.05);
      group.add(bladeTrim);

      const bladeGlow = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.035, 1.3), neonAccentMat);
      bladeGlow.position.set(side * 0.35, 0.205, -2.0);
      group.add(bladeGlow);
    }
    const centerProbe = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.085, 0.96, 8), trimSteelMat);
    centerProbe.rotation.x = -Math.PI / 2;
    centerProbe.position.set(0, 0.1, -1.92);
    group.add(centerProbe);
  } else {
    const noseGeo = new THREE.ConeGeometry(0.41, 1.52, 8);
    noseGeo.rotateX(-Math.PI / 2);
    const noseMesh = new THREE.Mesh(noseGeo, hullMat);
    noseMesh.position.set(0, 0.08, -2.1);
    group.add(noseMesh);

    // Metallic pitot probe tip + anti-glare black nose strip
    const tipCap = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.38, 8), darkFrameMat);
    tipCap.rotation.x = -Math.PI / 2;
    tipCap.position.set(0, 0.08, -2.86);
    group.add(tipCap);

    const pitot = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.42, 6), trimSteelMat);
    pitot.rotation.x = -Math.PI / 2;
    pitot.position.set(0, 0.08, -3.14);
    group.add(pitot);

    const noseStrip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.035, 1.05), neonAccentMat);
    noseStrip.position.set(0, 0.24, -1.95);
    noseStrip.rotation.x = 0.24;
    group.add(noseStrip);

    for (const side of [-1, 1]) {
      const whisker = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.72), trimSteelMat);
      whisker.position.set(side * 0.26, 0.06, -2.22);
      group.add(whisker);
    }
  }

  // 4. Recessed Cockpit Interior + Reflective Armored Glass Canopy + Frame Ribs
  const cockpitTub = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 1.28), cockpitInteriorMat);
  cockpitTub.position.set(0, 0.31, -0.52);
  group.add(cockpitTub);

  // Pilot headrest & seat silhouette visible faintly through canopy glass
  const pilotSeat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.22), darkFrameMat);
  pilotSeat.position.set(0, 0.42, -0.26);
  pilotSeat.rotation.x = -0.22;
  group.add(pilotSeat);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 10), trimSteelMat);
  helmet.position.set(0, 0.52, -0.34);
  group.add(helmet);

  const hudGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.14), cockpitHudMat);
  hudGlass.position.set(0, 0.48, -0.78);
  hudGlass.rotation.x = -0.52;
  group.add(hudGlass);

  const canopyGeo = new THREE.SphereGeometry(0.42, 24, 16);
  canopyGeo.scale(0.86, 0.66, 2.15);
  const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
  canopyMesh.position.set(0, 0.39, -0.52);
  group.add(canopyMesh);

  // Machined metallic canopy arch ribs & spine rail
  const visorArch = new THREE.Mesh(
    new THREE.TorusGeometry(0.395, 0.032, 8, 18, Math.PI),
    trimSteelMat
  );
  visorArch.position.set(0, 0.37, -0.66);
  visorArch.rotation.x = -0.32;
  group.add(visorArch);

  const rearArch = new THREE.Mesh(
    new THREE.TorusGeometry(0.375, 0.028, 8, 18, Math.PI),
    darkFrameMat
  );
  rearArch.position.set(0, 0.37, -0.08);
  rearArch.rotation.x = 0.25;
  group.add(rearArch);

  const canopySpine = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.06, 1.38), darkFrameMat);
  canopySpine.position.set(0, 0.585, -0.45);
  group.add(canopySpine);

  const canopyCoaming = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 1.56), darkFrameMat);
  canopyCoaming.position.set(0, 0.32, -0.5);
  group.add(canopyCoaming);

  // 5. Jet-Specific Structures & Precision Rings
  let accentRing: THREE.Mesh | undefined;
  let secondaryRing: THREE.Mesh | undefined;

  if (jetId === 'vanguard') {
    accentRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.042, 8, 28), neonAccentMat);
    accentRing.position.set(0, 0.14, 0.65);
    group.add(accentRing);

    for (const side of [-1, 1]) {
      const vane = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.44, 1.18), secondaryArmorMat);
      vane.position.set(side * 1.42, 0.24, -0.15);
      vane.rotation.z = side * -0.4;
      group.add(vane);
    }
  } else if (jetId === 'chrono' || jetId === 'netrunner' || jetId === 'cyber_kitsune') {
    const ringGeo =
      jetId === 'netrunner'
        ? new THREE.TorusGeometry(1.52, 0.05, 6, 4)
        : new THREE.TorusGeometry(1.22, 0.05, 10, 32);
    accentRing = new THREE.Mesh(ringGeo, neonAccentMat);
    accentRing.position.set(0, 0.1, 0.55);
    group.add(accentRing);

    secondaryRing = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.032, 8, 24), cyberCyanMat);
    secondaryRing.position.set(0, 0.12, 0.42);
    group.add(secondaryRing);
  } else if (jetId === 'phantom') {
    accentRing = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.036, 6, 6), neonAccentMat);
    accentRing.position.set(0, 0.1, 0.45);
    group.add(accentRing);
  }

  if (jetId === 'ronin_x') {
    const railPod = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.36, 3.78), darkFrameMat);
    railPod.position.set(1.38, 0.14, -0.62);
    group.add(railPod);
    const railStrip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 3.82), neonAccentMat);
    railStrip.position.set(1.38, 0.34, -0.62);
    group.add(railStrip);
    for (let c = 0; c < 4; c++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.038, 8, 16), trimSteelMat);
      coil.position.set(1.38, 0.14, -2.1 + c * 0.55);
      group.add(coil);
    }
    accentRing = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.036, 6, 20), neonAccentMat);
    accentRing.position.set(0, 0.1, 0.72);
    group.add(accentRing);
  }

  if (jetId === 'shogun_mk9') {
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.28, 4), trimSteelMat);
      horn.position.set(side * 0.46, 0.78, -0.35);
      horn.rotation.z = side * -0.45;
      horn.rotation.x = -0.35;
      group.add(horn);

      const hornEdge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.9, 0.05), neonAccentMat);
      hornEdge.position.set(side * 0.46, 0.8, -0.44);
      hornEdge.rotation.z = side * -0.45;
      hornEdge.rotation.x = -0.35;
      group.add(hornEdge);

      const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.36, 1.58), secondaryArmorMat);
      pauldron.position.set(side * 1.5, 0.26, 0.1);
      pauldron.rotation.z = side * -0.18;
      group.add(pauldron);

      const pauldronTrim = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.06, 0.1), neonAccentMat);
      pauldronTrim.position.set(side * 1.5, 0.45, -0.55);
      pauldronTrim.rotation.z = side * -0.18;
      group.add(pauldronTrim);
    }
    accentRing = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.048, 8, 28), neonAccentMat);
    accentRing.position.set(0, 0.25, 0.75);
    group.add(accentRing);
  }

  // Wingtip Pylons, Tail Stabilizers, Aerospace Nav Lights & Ionized Micro-Thrusters
  for (const side of [-1, 1]) {
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(0.88, -0.35);
    finShape.lineTo(jetId === 'cyber_kitsune' ? 1.32 : 0.98, jetId === 'cyber_kitsune' ? 1.02 : 0.56);
    finShape.lineTo(0.25, 0.65);
    finShape.closePath();

    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.065,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.022,
      bevelSegments: 2,
    });
    finGeo.rotateY(Math.PI / 2);
    applyBoxUvScale(finGeo, 0.65);
    const fin = new THREE.Mesh(finGeo, secondaryArmorMat);
    fin.position.set(side * (wingSpan * 0.9), 0.05, 0.58);
    fin.rotation.z = side * (jetId === 'cyber_kitsune' ? -0.38 : -0.24);
    group.add(fin);

    // Fin edge beacon slit
    const finGlow = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.42, 0.05), neonAccentMat);
    finGlow.position.set(side * (wingSpan * 0.98), 0.58, 0.85);
    finGlow.rotation.z = side * -0.24;
    group.add(finGlow);

    // Wingtip pod housing + authentic port(red) / starboard(green) nav strobe
    const wingPod = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.115, 1.18, 12), darkFrameMat);
    wingPod.rotation.x = Math.PI / 2;
    wingPod.position.set(side * (wingSpan * 0.96), 0.02, 0.25);
    group.add(wingPod);

    const podCollar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 6, 14), trimSteelMat);
    podCollar.position.set(side * (wingSpan * 0.96), 0.02, -0.18);
    group.add(podCollar);

    const wingTipLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.068, 10, 10),
      side < 0 ? navPortMat : navStbdMat
    );
    wingTipLed.position.set(side * (wingSpan * 0.96), 0.02, -0.36);
    group.add(wingTipLed);

    const wingThrusterRing = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.022, 8, 14), nozzleMetalMat);
    wingThrusterRing.position.set(side * (wingSpan * 0.96), 0.02, 0.84);
    group.add(wingThrusterRing);

    const wingThrusterCore = new THREE.Mesh(
      new THREE.CircleGeometry(0.08, 12),
      nozzleInnerGlowMat
    );
    wingThrusterCore.position.set(side * (wingSpan * 0.96), 0.02, 0.845);
    group.add(wingThrusterCore);

    const wingThrusterConeGeo = new THREE.ConeGeometry(0.095, 0.92, 12, 1, true);
    wingThrusterConeGeo.rotateX(Math.PI / 2);
    wingThrusterConeGeo.translate(0, 0, 0.46);
    const wingThrusterPlume = new THREE.Mesh(
      wingThrusterConeGeo,
      createExhaustPlumeMaterial(effectiveTrailHex, { opacity: 0.72, coreBoost: 1.15, speed: 32.0 })
    );
    wingThrusterPlume.position.set(side * (wingSpan * 0.96), 0.02, 0.85);
    group.add(wingThrusterPlume);

    if (skin.aeroKit) {
      const aeroBlade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 1.38), trimSteelMat);
      aeroBlade.position.set(side * 0.52, 0.42, 0.72);
      aeroBlade.rotation.z = side * -0.36;
      aeroBlade.rotation.x = -0.18;
      group.add(aeroBlade);

      const aeroBladeEdge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, 1.4), neonAccentMat);
      aeroBladeEdge.position.set(side * 0.58, 0.56, 0.72);
      aeroBladeEdge.rotation.z = side * -0.36;
      aeroBladeEdge.rotation.x = -0.18;
      group.add(aeroBladeEdge);

      const fwdSplitter = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.22), trimSteelMat);
      fwdSplitter.position.set(side * 0.42, -0.02, -1.65);
      fwdSplitter.rotation.y = side * -0.52;
      group.add(fwdSplitter);

      const wingConduit = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.04, 0.06), cyberCyanMat);
      wingConduit.position.set(side * 1.42, 0.15, 0.55);
      wingConduit.rotation.y = side * -0.3;
      group.add(wingConduit);
    }

    if (jetId === 'valkyrie') {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.38, 1.48), secondaryArmorMat);
      pod.position.set(side * 1.48, -0.1, 0.14);
      group.add(pod);
      const podTip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.08), neonAccentMat);
      podTip.position.set(side * 1.48, -0.1, -0.62);
      group.add(podTip);
    }

    // Subtle recessed tactical wing stripe (replaces thick neon bars)
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 1.75), neonAccentMat);
    strip.position.set(side * 1.18, 0.205, 0.25);
    strip.rotation.y = side * (jetId === 'phantom' || jetId === 'cyber_kitsune' ? -0.35 : 0.44);
    group.add(strip);

    const spineTrim = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 1.55), neonAccentMat);
    spineTrim.position.set(side * 0.34, 0.37, 0.35);
    group.add(spineTrim);
  }

  // 6. Twin Dorsal Machined Rail Cannons
  const buildCannon = (xPos: number): { cannon: THREE.Group; muzzle: THREE.Mesh } => {
    const cannon = new THREE.Group();
    cannon.position.set(xPos, 0.36, -0.25);

    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.8), darkFrameMat);
    cannon.add(mount);

    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.115, 0.56, 10), secondaryArmorMat);
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(0, 0.03, -0.44);
    cannon.add(shroud);

    const coilRing = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.02, 8, 14), neonAccentMat);
    coilRing.position.set(0, 0.03, -0.68);
    cannon.add(coilRing);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.068, 1.14, 12), trimSteelMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, -0.7);
    cannon.add(barrel);

    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.18, 12), greenLaserAccentMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0.03, -1.24);
    cannon.add(tip);

    const muzzleGeo = new THREE.SphereGeometry(0.22, 10, 10);
    const muzzleMat = new THREE.MeshBasicMaterial({
      color: 0x86efac,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const muzzle = new THREE.Mesh(muzzleGeo, muzzleMat);
    muzzle.position.set(0, 0.03, -1.34);
    cannon.add(muzzle);

    group.add(cannon);
    return { cannon, muzzle };
  };

  const leftC = buildCannon(-0.62);
  const rightC = buildCannon(0.62);

  // 7. Twin Aft Vectoring Engine Bells, Recessed Glowing Turbine Cores & Mach-Diamond Exhaust
  const nozzlePts = [
    new THREE.Vector2(0.22, 0),
    new THREE.Vector2(0.35, 0.16),
    new THREE.Vector2(0.31, 0.56),
    new THREE.Vector2(0.21, 0.72),
  ];
  const nozzleGeo = new THREE.LatheGeometry(nozzlePts, 18);
  nozzleGeo.rotateX(Math.PI / 2);

  const flameGeo = new THREE.ConeGeometry(0.25, 2.05, 16, 1, true);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 1.02);

  const innerCoreGeo = new THREE.ConeGeometry(0.14, 1.15, 12, 1, true);
  innerCoreGeo.rotateX(Math.PI / 2);
  innerCoreGeo.translate(0, 0, 0.56);

  const buildThruster = (xPos: number): THREE.Mesh => {
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.37, 0.78, 16), secondaryArmorMat);
    housing.rotation.x = Math.PI / 2;
    housing.position.set(xPos, 0.08, 1.02);
    group.add(housing);

    const clampRing = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.025, 8, 18), trimSteelMat);
    clampRing.position.set(xPos, 0.08, 1.38);
    group.add(clampRing);

    const nozzle = new THREE.Mesh(nozzleGeo, nozzleMetalMat);
    nozzle.position.set(xPos, 0.08, 1.36);
    group.add(nozzle);

    // Segmented vectoring nozzle petals around rim
    for (let p = 0; p < 8; p++) {
      const a = (p / 8) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.032, 0.24), trimSteelMat);
      petal.position.set(xPos + Math.cos(a) * 0.26, 0.08 + Math.sin(a) * 0.26, 1.98);
      petal.rotation.z = a + Math.PI / 2;
      petal.rotation.x = 0.14;
      group.add(petal);
    }

    // Recessed glowing afterburner turbine disc inside nozzle bell
    const coreDisc = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), nozzleInnerGlowMat);
    coreDisc.position.set(xPos, 0.08, 1.72);
    group.add(coreDisc);

    // Glowing plasma ring lip
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.022, 8, 20), cyberCyanMat);
    ring.position.set(xPos, 0.08, 1.94);
    group.add(ring);

    // Outer Mach-diamond exhaust plume
    const flame = new THREE.Mesh(
      flameGeo,
      createExhaustPlumeMaterial(effectiveTrailHex, { opacity: 0.9, coreBoost: 1.35, speed: 28.0 })
    );
    flame.position.set(xPos, 0.08, 1.88);

    // White-hot supersonic inner core nested inside outer plume
    const coreFlame = new THREE.Mesh(
      innerCoreGeo,
      createExhaustPlumeMaterial(0xffffff, { opacity: 0.92, coreBoost: 1.6, speed: 38.0 })
    );
    flame.add(coreFlame);

    group.add(flame);
    return flame;
  };

  const buildAfterburnerTrail = (xPos: number): THREE.Mesh => {
    const trailGeo = new THREE.ConeGeometry(0.39, 5.4, 16, 1, true);
    trailGeo.rotateX(Math.PI / 2);
    trailGeo.translate(0, 0, 2.7);
    const trail = new THREE.Mesh(
      trailGeo,
      createExhaustPlumeMaterial(effectiveTrailHex, { opacity: 0, coreBoost: 1.55, speed: 44.0 })
    );
    trail.position.set(xPos, 0.08, 1.86);
    trail.visible = false;
    group.add(trail);
    return trail;
  };

  const leftFlame = buildThruster(-0.44);
  const rightFlame = buildThruster(0.44);
  const leftAfterburnerTrail = buildAfterburnerTrail(-0.44);
  const rightAfterburnerTrail = buildAfterburnerTrail(0.44);

  // Translucent shockwave ram prow cone (no wireframe!)
  const ramGeo = new THREE.ConeGeometry(2.15, 4.6, 24, 1, true);
  ramGeo.rotateX(-Math.PI / 2);
  const ramProw = new THREE.Mesh(ramGeo, createEnergyConeMaterial(effectiveTrailHex, 0));
  ramProw.position.set(0, 0.08, -1.2);
  ramProw.visible = false;
  group.add(ramProw);

  // Translucent overdrive energy envelope (no wireframe!)
  const boostGeo = new THREE.ConeGeometry(2.4, 4.4, 24, 1, true);
  boostGeo.rotateX(-Math.PI / 2);
  const boostAura = new THREE.Mesh(boostGeo, createEnergyConeMaterial(effectiveAccentHex, 0));
  boostAura.position.set(0, 0.12, -0.35);
  boostAura.visible = false;
  group.add(boostAura);

  // 8. Nearly Invisible Ripple Energy Shield Bubble (only visible on hit ripple or pulse!)
  const shieldGeo = new THREE.SphereGeometry(2.55, 32, 24);
  shieldGeo.scale(1.12, 0.58, 1.28);
  const shieldBubble = new THREE.Mesh(shieldGeo, createEnergyShieldMaterial(effectiveAccentHex));
  shieldBubble.visible = false;
  group.add(shieldBubble);

  // Merge all static player hull/trim/cockpit/fin meshes sharing a material
  // (keeps animated cannons, flames, trails, rings, boostAura, and shield separate).
  const dynamicPlayerParts = new Set<THREE.Object3D>([
    leftC.cannon,
    rightC.cannon,
    leftFlame,
    rightFlame,
    leftAfterburnerTrail,
    rightAfterburnerTrail,
    ramProw,
    shieldBubble,
    boostAura,
  ]);
  if (accentRing) dynamicPlayerParts.add(accentRing);
  if (secondaryRing) dynamicPlayerParts.add(secondaryRing);
  mergeStaticChildrenByMaterial(group, dynamicPlayerParts);

  return {
    group,
    leftCannon: leftC.cannon,
    rightCannon: rightC.cannon,
    leftFlame,
    rightFlame,
    leftAfterburnerTrail,
    rightAfterburnerTrail,
    ramProw,
    shieldBubble,
    leftMuzzle: leftC.muzzle,
    rightMuzzle: rightC.muzzle,
    accentRing,
    secondaryRing,
    boostAura,
  };
}

function instantiateEnemyFromTemplate(
  parts: EnemyTemplatePart[],
  baseScale: number
): EnemyRig {
  const group = new THREE.Group();
  const hitMeshes: THREE.Mesh[] = [];
  const baseMaterials: THREE.Material[] = [];
  const baseEmissives: THREE.Color[] = [];
  const baseEmissiveIntensities: number[] = [];
  let coreMesh!: THREE.Mesh;
  let telegraphHalo!: THREE.Mesh;

  for (const part of parts) {
    // Telegraph halo needs per-enemy opacity mutation, so clone only its tiny material
    const mat = part.isTelegraph ? part.material.clone() : part.material;
    const mesh = new THREE.Mesh(part.geometry, mat);
    if (part.position) mesh.position.copy(part.position);
    if (part.isTelegraph) {
      mesh.visible = false;
      telegraphHalo = mesh;
    }
    if (part.isCore) {
      coreMesh = mesh;
    }
    if (part.isHitMesh) {
      hitMeshes.push(mesh);
      baseMaterials.push(mat);
      const std = mat as THREE.MeshStandardMaterial;
      baseEmissives.push(std.emissive ? std.emissive.clone() : new THREE.Color(0));
      baseEmissiveIntensities.push(typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : 0);
    }
    group.add(mesh);
  }

  group.scale.setScalar(baseScale);
  return {
    group,
    hitMeshes,
    baseMaterials,
    coreMesh,
    telegraphHalo,
    baseEmissives,
    baseEmissiveIntensities,
    baseScale,
  };
}

function buildEnemyTemplate(raw: EnemyRig, cacheKey: string): EnemyTemplatePart[] {
  raw.group.scale.setScalar(1);
  raw.group.updateMatrixWorld(true);
  const hitSet = new Set<THREE.Mesh>(raw.hitMeshes);
  const buckets = new Map<
    string,
    { material: THREE.Material; isHitMesh: boolean; parts: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> }
  >();
  const matIds = new Map<THREE.Material, number>();
  let nextMatId = 1;
  const getMatId = (m: THREE.Material) => {
    let id = matIds.get(m);
    if (!id) {
      id = nextMatId++;
      matIds.set(m, id);
    }
    return id;
  };

  const parts: EnemyTemplatePart[] = [];
  raw.group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj === raw.telegraphHalo) {
      const geo = obj.geometry.clone();
      geo.userData.shared = true;
      obj.material.userData.shared = true;
      parts.push({
        geometry: geo,
        material: obj.material,
        isHitMesh: false,
        isCore: false,
        isTelegraph: true,
        position: obj.position.clone(),
      });
      return;
    }
    if (obj === raw.coreMesh) {
      const geo = obj.geometry.clone();
      geo.userData.shared = true;
      obj.material.userData.shared = true;
      parts.push({
        geometry: geo,
        material: obj.material,
        isHitMesh: hitSet.has(obj),
        isCore: true,
        isTelegraph: false,
        position: obj.position.clone(),
      });
      return;
    }
    const mat = obj.material as THREE.Material;
    const isHitMesh = hitSet.has(obj);
    const bKey = `${getMatId(mat)}_${isHitMesh ? 1 : 0}`;
    let bucket = buckets.get(bKey);
    if (!bucket) {
      mat.userData.shared = true;
      bucket = { material: mat, isHitMesh, parts: [] };
      buckets.set(bKey, bucket);
    }
    bucket.parts.push({ geometry: obj.geometry, matrix: obj.matrixWorld.clone() });
  });

  for (const bucket of buckets.values()) {
    const mergedGeo = mergeNormalizedGeometries(bucket.parts, true);
    mergedGeo.userData.shared = true;
    parts.push({
      geometry: mergedGeo,
      material: bucket.material,
      isHitMesh: bucket.isHitMesh,
      isCore: false,
      isTelegraph: false,
    });
  }

  ENEMY_TEMPLATE_CACHE.set(cacheKey, parts);
  return parts;
}

export function createEnemyModel(kind: EnemyKind, levelSeed = 1): EnemyRig {
  const baseScale =
    kind === 'golden_drone'
      ? 1.18
      : kind === 'scout'
      ? 1.28
      : kind === 'bomber'
      ? 1.24
      : kind === 'gunship'
      ? 1.22
      : 1.12 + Math.min(0.32, (levelSeed - 1) * 0.016);

  const cacheKey =
    kind === 'dreadnought' ? (levelSeed >= 13 ? 'dreadnought_elite' : 'dreadnought') : kind;
  const cached = ENEMY_TEMPLATE_CACHE.get(cacheKey);
  if (cached) {
    return instantiateEnemyFromTemplate(cached, baseScale);
  }

  const raw = buildRawEnemyModel(kind, levelSeed);
  const template = buildEnemyTemplate(raw, cacheKey);
  return instantiateEnemyFromTemplate(template, baseScale);
}

function buildRawEnemyModel(kind: EnemyKind, levelSeed = 1): EnemyRig {
  const group = new THREE.Group();
  const hitMeshes: THREE.Mesh[] = [];
  const baseEmissives: THREE.Color[] = [];
  const baseEmissiveIntensities: number[] = [];

  const enemyTex = getEnemyHullTextures();
  const trimTex = getTrimMetalTextures();

  const registerHit = (mesh: THREE.Mesh) => {
    const mat = mesh.material as THREE.MeshStandardMaterial;
    hitMeshes.push(mesh);
    baseEmissives.push(mat.emissive.clone());
    baseEmissiveIntensities.push(mat.emissiveIntensity);
  };

  // Bright view-dependent Fresnel rim light injected onto PBR enemy hull materials
  // so every hostile ship cuts sharply against dark backgrounds without brightening the scene.
  const rimHex =
    kind === 'golden_drone'
      ? 0xfde047
      : kind === 'bomber'
      ? 0xff405a
      : kind === 'dreadnought'
      ? 0xff7838
      : 0xff6b2b;
  const rimStrength = kind === 'dreadnought' ? 1.5 : 1.75;
  const rimColorVec = new THREE.Color(rimHex);

  const attachEnemyRim = (mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial, power = 2.25) => {
    mat.customProgramCacheKey = () => `enemy-rim-${rimHex.toString(16)}-${power}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = { value: rimColorVec };
      shader.uniforms.uRimPower = { value: power };
      shader.uniforms.uRimStrength = { value: rimStrength };
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform vec3 uRimColor;
uniform float uRimPower;
uniform float uRimStrength;`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
float _rimNdv = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
float _rimFactor = pow(1.0 - _rimNdv, uRimPower) * uRimStrength;
totalEmissiveRadiance += uRimColor * _rimFactor;`
        );
    };
    return mat;
  };

  // Realistic weathered combat alloy palettes with slightly lifted midtones for dark-space readability
  const armorHex =
    kind === 'bomber'
      ? 0xb83846
      : kind === 'gunship'
      ? 0xc86428
      : kind === 'dreadnought' && levelSeed >= 13
      ? 0xa87836
      : kind === 'dreadnought'
      ? 0x5c6675
      : 0xd06e28;

  const armorEmissiveHex =
    kind === 'bomber' ? 0x450e1c : kind === 'gunship' ? 0x3d1907 : kind === 'dreadnought' ? 0x221c18 : 0x3f1b06;

  // Shared single material instances per role so merge+cache combines all parts into ~6-8 draw calls!
  const sharedPrimaryArmorMat = attachEnemyRim(
    new THREE.MeshStandardMaterial({
      color: armorHex,
      map: enemyTex.map,
      bumpMap: enemyTex.bumpMap,
      bumpScale: 0.055,
      roughnessMap: enemyTex.roughnessMap,
      metalness: 0.68,
      roughness: 0.58,
      envMapIntensity: 1.4,
      emissive: armorEmissiveHex,
      emissiveIntensity: 0.22,
    }),
    2.15
  );
  const sharedContrastSteelMat = attachEnemyRim(
    new THREE.MeshStandardMaterial({
      color: 0x8996a6,
      map: trimTex.map,
      bumpMap: trimTex.bumpMap,
      bumpScale: 0.036,
      roughnessMap: trimTex.roughnessMap,
      metalness: 0.84,
      roughness: 0.44,
      envMapIntensity: 1.5,
      emissive: 0x161c26,
      emissiveIntensity: 0.16,
    }),
    2.35
  );
  const sharedDarkGunmetalMat = attachEnemyRim(
    new THREE.MeshStandardMaterial({
      color: 0x2a313c,
      bumpMap: trimTex.bumpMap,
      bumpScale: 0.03,
      metalness: 0.8,
      roughness: 0.42,
      envMapIntensity: 1.25,
      emissive: 0x120a08,
      emissiveIntensity: 0.08,
    }),
    2.6
  );
  const sharedEnemyCanopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x120c0c,
    metalness: 0.22,
    roughness: 0.07,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 2.1,
    emissive: kind === 'bomber' ? 0xff2e55 : 0xff5a1a,
    emissiveIntensity: 0.52,
  });

  const edgeAccentHex =
    kind === 'bomber'
      ? 0xff425c
      : kind === 'gunship'
      ? 0xff621a
      : kind === 'dreadnought'
      ? 0xff6a1a
      : 0xff681a;

  const sharedEdgeNeonMat = new THREE.MeshStandardMaterial({
    color: 0xffd7ba,
    emissive: edgeAccentHex,
    emissiveIntensity: 1.45,
    roughness: 0.18,
    metalness: 0.15,
  });

  const primaryArmorMat = () => sharedPrimaryArmorMat;
  const contrastSteelMat = () => sharedContrastSteelMat;
  const darkGunmetalMat = () => sharedDarkGunmetalMat;
  const enemyCanopyMat = () => sharedEnemyCanopyMat;
  const edgeNeonMat = () => sharedEdgeNeonMat;

  const coreGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff3e0,
    emissive: kind === 'bomber' ? 0xff2a44 : 0xff4a12,
    emissiveIntensity: 1.85,
    roughness: 0.12,
    metalness: 0.08,
  });

  // Share thruster core, plume, and port glow materials within the enemy template
  const sharedThrusterCoreMat = new THREE.MeshBasicMaterial({ color: 0xffcf99, side: THREE.DoubleSide });
  const sharedPortGlowMat = new THREE.MeshBasicMaterial({
    color: kind === 'golden_drone' ? 0x38bdf8 : 0xff4518,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sharedPlumeMat = createExhaustPlumeMaterial(kind === 'golden_drone' ? 0x38bdf8 : 0xff4216, {
    opacity: 0.94,
    coreBoost: 1.65,
    speed: 30.0,
  });

  const addPortGlow = (x: number, y: number, z: number, radius: number, _hex = 0xff4818, _opacity = 0.72) => {
    const glow = new THREE.Mesh(new THREE.SphereGeometry(radius, 8, 8), sharedPortGlowMat);
    glow.position.set(x, y, z);
    group.add(glow);
    return glow;
  };

  const addEnemyThruster = (x: number, y: number, z: number, radius: number, length: number, _hex: number) => {
    const bell = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.88, radius * 1.18, radius * 1.45, 10),
      sharedDarkGunmetalMat
    );
    bell.rotation.x = Math.PI / 2;
    bell.position.set(x, y, z);
    group.add(bell);

    const core = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.8, 10), sharedThrusterCoreMat);
    core.position.set(x, y, z - radius * 0.74);
    group.add(core);

    const plumeGeo = new THREE.ConeGeometry(radius * 0.92, length * 1.28, 10, 1, true);
    plumeGeo.rotateX(-Math.PI / 2);
    plumeGeo.translate(0, 0, -length * 0.64);
    const plume = new THREE.Mesh(plumeGeo, sharedPlumeMat);
    plume.position.set(x, y, z - radius * 0.7);
    group.add(plume);

    // Subtle red-orange halo around engine housing so engines read even when angled toward player
    addPortGlow(x, y, z - radius * 0.28, radius * 1.45, 0xff4216, 0.56);
  };

  const makeTelegraphHalo = (radius: number, zPos: number): THREE.Mesh => {
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.72, radius, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    halo.position.set(0, 0, zPos);
    halo.visible = false;
    group.add(halo);
    return halo;
  };

  if (kind === 'golden_drone') {
    const goldHullMat = new THREE.MeshPhysicalMaterial({
      color: 0xd9a72e,
      map: trimTex.map,
      bumpMap: trimTex.bumpMap,
      bumpScale: 0.03,
      roughnessMap: trimTex.roughnessMap,
      metalness: 0.96,
      roughness: 0.28,
      clearcoat: 0.55,
      envMapIntensity: 1.75,
      emissive: 0x784b06,
      emissiveIntensity: 0.28,
    });
    const whiteTrimMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.1,
      roughness: 0.2,
      metalness: 0.45,
    });
    const cyanCoreMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.65,
      roughness: 0.12,
      metalness: 0.15,
    });

    const coreBody = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 1), goldHullMat);
    coreBody.scale.set(1.22, 0.68, 1.42);
    registerHit(coreBody);
    group.add(coreBody);

    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.09, 10, 32), contrastSteelMat());
    haloRing.rotation.x = Math.PI / 2;
    registerHit(haloRing);
    group.add(haloRing);

    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.038, 8, 32), whiteTrimMat);
    glowRing.rotation.x = Math.PI / 2;
    glowRing.position.y = 0.05;
    group.add(glowRing);

    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.16, 0.86), goldHullMat);
      wing.position.set(side * 1.4, 0, -0.15);
      wing.rotation.z = side * 0.28;
      registerHit(wing);
      group.add(wing);

      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.82, 12), contrastSteelMat());
      pod.rotation.x = Math.PI / 2;
      pod.position.set(side * 2.02, 0.12, -0.12);
      registerHit(pod);
      group.add(pod);

      addEnemyThruster(side * 0.9, 0, -1.05, 0.16, 0.95, 0x38bdf8);
    }

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), cyanCoreMat);
    core.position.set(0, 0.08, 1.25);
    registerHit(core);
    group.add(core);

    const telegraphHalo = makeTelegraphHalo(1.65, 1.25);
    const baseScale = 1.18;
    group.scale.setScalar(baseScale);
    return { group, hitMeshes, baseMaterials: [], coreMesh: core, telegraphHalo, baseEmissives, baseEmissiveIntensities, baseScale };
  }

  if (kind === 'scout') {
    const wingShape = createCyberWingShape(1.65, 1.88, -0.25);
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.17,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.045,
      bevelSegments: 2,
    });
    wingGeo.rotateX(Math.PI / 2);
    wingGeo.center();
    applyBoxUvScale(wingGeo, 0.5);
    const wings = new THREE.Mesh(wingGeo, primaryArmorMat());
    registerHit(wings);
    group.add(wings);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.44, 2.08), contrastSteelMat());
    body.position.set(0, 0.08, 0);
    registerHit(body);
    group.add(body);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.85, 6), primaryArmorMat());
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0.05, 1.38);
    registerHit(nose);
    group.add(nose);

    // Armored reflective interceptor visor
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), enemyCanopyMat());
    visor.scale.set(1.0, 0.62, 1.65);
    visor.position.set(0, 0.28, 0.55);
    group.add(visor);

    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.35, 10), darkGunmetalMat());
      pod.rotation.x = Math.PI / 2;
      pod.position.set(side * 1.0, -0.02, 0.15);
      registerHit(pod);
      group.add(pod);

      const tipFin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 1.08), contrastSteelMat());
      tipFin.position.set(side * 1.58, 0.16, -0.15);
      tipFin.rotation.z = side * -0.18;
      registerHit(tipFin);
      group.add(tipFin);

      const finLight = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.72), edgeNeonMat());
      finLight.position.set(side * 1.58, 0.34, -0.12);
      group.add(finLight);

      addEnemyThruster(side * 0.42, 0.04, -1.06, 0.16, 1.05, 0xff4518);
      // Glowing red-orange wingtip weapon ports facing player
      addPortGlow(side * 1.0, -0.02, 0.86, 0.18, 0xff4818, 0.78);
    }

    const core = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 12), coreGlowMat);
    core.position.set(0, 0.06, 1.02);
    registerHit(core);
    group.add(core);
    addPortGlow(0, 0.06, 1.06, 0.46, 0xff4518, 0.48);

    const telegraphHalo = makeTelegraphHalo(1.35, 1.1);
    const baseScale = 1.28;
    group.scale.setScalar(baseScale);
    return { group, hitMeshes, baseMaterials: [], coreMesh: core, telegraphHalo, baseEmissives, baseEmissiveIntensities, baseScale };
  }

  if (kind === 'bomber') {
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.38, 2.45, 8), primaryArmorMat());
    hull.rotation.x = Math.PI / 2;
    registerHit(hull);
    group.add(hull);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(4.55, 0.3, 1.48), contrastSteelMat());
    wing.position.set(0, 0.15, 0);
    registerHit(wing);
    group.add(wing);

    // Armored dorsal bridge hump & twin stabilizer fins
    const dorsalPlate = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.42, 1.8), darkGunmetalMat());
    dorsalPlate.position.set(0, 0.92, -0.1);
    registerHit(dorsalPlate);
    group.add(dorsalPlate);

    const dorsalLight = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 1.85), edgeNeonMat());
    dorsalLight.position.set(0, 1.14, -0.05);
    registerHit(dorsalLight);
    group.add(dorsalLight);

    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.34, 0.65), enemyCanopyMat());
    cockpit.position.set(0, 0.65, 1.0);
    group.add(cockpit);

    for (const side of [-1, 1]) {
      const bay = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 1.75, 10), primaryArmorMat());
      bay.rotation.x = Math.PI / 2;
      bay.position.set(side * 1.62, -0.24, 0.18);
      registerHit(bay);
      group.add(bay);

      const bayCap = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), darkGunmetalMat());
      bayCap.position.set(side * 1.62, -0.24, 1.02);
      registerHit(bayCap);
      group.add(bayCap);

      const wingFin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.52, 1.48), primaryArmorMat());
      wingFin.position.set(side * 2.26, 0.18, 0);
      registerHit(wingFin);
      group.add(wingFin);

      const wingBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 1.1), edgeNeonMat());
      wingBeacon.position.set(side * 2.34, 0.34, 0);
      group.add(wingBeacon);

      addEnemyThruster(side * 1.25, 0.08, -1.25, 0.28, 1.45, 0xff3b18);
      // Glowing red-orange torpedo bay ports
      addPortGlow(side * 1.62, -0.24, 1.46, 0.34, 0xff4218, 0.72);
    }

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.56, 0), coreGlowMat);
    core.position.set(0, -0.24, 1.28);
    registerHit(core);
    group.add(core);
    addPortGlow(0, -0.24, 1.32, 0.85, 0xff3d18, 0.46);

    const telegraphHalo = makeTelegraphHalo(1.85, 1.45);
    const baseScale = 1.24;
    group.scale.setScalar(baseScale);
    return { group, hitMeshes, baseMaterials: [], coreMesh: core, telegraphHalo, baseEmissives, baseEmissiveIntensities, baseScale };
  }

  if (kind === 'gunship') {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.7, 2.42), primaryArmorMat());
    registerHit(chassis);
    group.add(chassis);

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.52, 1.32), contrastSteelMat());
    bridge.position.set(0, 0.52, -0.22);
    registerHit(bridge);
    group.add(bridge);

    const bridgeGlass = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.18, 0.28), enemyCanopyMat());
    bridgeGlass.position.set(0, 0.56, 0.38);
    group.add(bridgeGlass);

    const wingBeam = new THREE.Mesh(new THREE.BoxGeometry(4.05, 0.28, 1.08), primaryArmorMat());
    wingBeam.position.set(0, 0, -0.1);
    registerHit(wingBeam);
    group.add(wingBeam);

    const crest = new THREE.Mesh(new THREE.BoxGeometry(3.75, 0.06, 0.12), edgeNeonMat());
    crest.position.set(0, 0.17, 0.38);
    registerHit(crest);
    group.add(crest);

    // Dorsal radar antenna mast
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.65, 6), darkGunmetalMat());
    mast.position.set(-0.28, 1.05, -0.5);
    group.add(mast);

    for (const side of [-1, 1]) {
      const sponson = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.62, 2.68), contrastSteelMat());
      sponson.position.set(side * 1.85, 0, 0.2);
      registerHit(sponson);
      group.add(sponson);

      // Heavy machined twin cannon barrels
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 1.05, 10), darkGunmetalMat());
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(side * 1.85, 0, 1.65);
      registerHit(barrel);
      group.add(barrel);

      const cannonTip = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), coreGlowMat);
      cannonTip.position.set(side * 1.85, 0, 2.15);
      registerHit(cannonTip);
      group.add(cannonTip);
      addPortGlow(side * 1.85, 0, 2.18, 0.44, 0xff4518, 0.72);

      addEnemyThruster(side * 0.95, 0, -1.35, 0.28, 1.5, 0xff4518);
    }

    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.38, 16), coreGlowMat);
    core.rotation.x = Math.PI / 2;
    core.position.set(0, 0.08, 1.26);
    registerHit(core);
    group.add(core);
    addPortGlow(0, 0.08, 1.38, 0.78, 0xff4518, 0.48);

    const telegraphHalo = makeTelegraphHalo(1.75, 1.5);
    const baseScale = 1.22;
    group.scale.setScalar(baseScale);
    return { group, hitMeshes, baseMaterials: [], coreMesh: core, telegraphHalo, baseEmissives, baseEmissiveIntensities, baseScale };
  }

  // Dreadnought Boss: heavy battleship-class riveted metal hull with superstructure decks, turrets & quad bells
  const scaleFactor = 1.12 + Math.min(0.32, (levelSeed - 1) * 0.016);
  const mainHull = new THREE.Mesh(new THREE.BoxGeometry(3.58, 1.44, 5.4), primaryArmorMat());
  registerHit(mainHull);
  group.add(mainHull);

  // Armored sloped bow prow
  const bow = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.05, 1.2), contrastSteelMat());
  bow.position.set(0, -0.04, 2.8);
  registerHit(bow);
  group.add(bow);

  const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.02, 3.38), contrastSteelMat());
  upperDeck.position.set(0, 1.04, -0.5);
  registerHit(upperDeck);
  group.add(upperDeck);

  // Command tower with lit slit windows & sensor arrays
  const commandBridge = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.82, 1.48), primaryArmorMat());
  commandBridge.position.set(0, 1.82, -1.1);
  registerHit(commandBridge);
  group.add(commandBridge);

  const bridgeGlass = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.24, 0.3), enemyCanopyMat());
  bridgeGlass.position.set(0, 1.84, -0.34);
  group.add(bridgeGlass);

  const bridgeGlow = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.09, 0.08), edgeNeonMat());
  bridgeGlow.position.set(0, 1.66, -0.33);
  registerHit(bridgeGlow);
  group.add(bridgeGlow);

  // Dorsal cooling stacks & turret barbettes
  for (let i = 0; i < 2; i++) {
    const zOff = -0.2 + i * 1.15;
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.32, 10), darkGunmetalMat());
    turret.position.set(0, 1.68, zOff);
    registerHit(turret);
    group.add(turret);
  }

  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(3.28, 0.5, 2.75), primaryArmorMat());
    wing.position.set(side * 3.15, 0.05, 0.1);
    wing.rotation.z = side * -0.1;
    registerHit(wing);
    group.add(wing);

    const wingArmorPlate = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 1.9), contrastSteelMat());
    wingArmorPlate.position.set(side * 3.0, 0.32, 0.0);
    wingArmorPlate.rotation.z = side * -0.1;
    registerHit(wingArmorPlate);
    group.add(wingArmorPlate);

    const wingTrim = new THREE.Mesh(new THREE.BoxGeometry(3.12, 0.08, 0.14), edgeNeonMat());
    wingTrim.position.set(side * 3.15, 0.26, 1.44);
    wingTrim.rotation.z = side * -0.1;
    registerHit(wingTrim);
    group.add(wingTrim);

    const battery = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 3.05, 12), darkGunmetalMat());
    battery.rotation.x = Math.PI / 2;
    battery.position.set(side * 4.45, -0.1, 0.55);
    registerHit(battery);
    group.add(battery);

    const emitter = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 12), coreGlowMat);
    emitter.position.set(side * 4.45, -0.1, 2.12);
    registerHit(emitter);
    group.add(emitter);
    addPortGlow(side * 4.45, -0.1, 2.18, 0.78, 0xff4518, 0.72);

    // Side dreadnought comms mast
    const towerMast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 1.2, 6), darkGunmetalMat());
    towerMast.position.set(side * 0.52, 2.55, -1.25);
    group.add(towerMast);

    // Heavy aft drive thruster bells
    addEnemyThruster(side * 1.15, 0.1, -2.75, 0.44, 2.2, 0xff4218);
    addEnemyThruster(side * 2.85, 0.0, -1.55, 0.34, 1.75, 0xff3b18);
  }

  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.96, 1), coreGlowMat);
  core.position.set(0, 0.05, 3.12);
  registerHit(core);
  group.add(core);
  addPortGlow(0, 0.05, 3.18, 1.55, 0xff4518, 0.55);

  const telegraphHalo = makeTelegraphHalo(3.2, 3.3);
  group.scale.setScalar(scaleFactor);
  return { group, hitMeshes, baseMaterials: [], coreMesh: core, telegraphHalo, baseEmissives, baseEmissiveIntensities, baseScale: scaleFactor };
}

export function createBombMesh(kind: BombKind): THREE.Group {
  const group = new THREE.Group();
  if (kind === 'cluster') {
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.62, 0),
      new THREE.MeshStandardMaterial({
        color: 0xff2200,
        emissive: 0xff4500,
        emissiveIntensity: 2.2,
        roughness: 0.25,
        metalness: 0.5,
      })
    );
    group.add(core);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.85, 0.06, 8, 20),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.85 })
    );
    group.add(halo);
    return group;
  }

  if (kind === 'mine') {
    const body = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.75, 0),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 2.0,
        roughness: 0.3,
        metalness: 0.6,
      })
    );
    group.add(body);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.12, 18),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
      })
    );
    group.add(ring);
    return group;
  }

  const body = new THREE.Mesh(
    new THREE.ConeGeometry(0.35, 1.7, 8),
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xff5500,
      emissiveIntensity: 2.1,
      roughness: 0.25,
      metalness: 0.7,
    })
  );
  body.rotation.x = Math.PI / 2;
  group.add(body);

  const fins = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.1, 0.45),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
  );
  fins.position.set(0, 0, -0.45);
  group.add(fins);
  return group;
}

export function createFragmentMesh(kind: FragmentKind): THREE.Group {
  const group = new THREE.Group();
  const color =
    kind === 'spread'
      ? 0xfbbf24
      : kind === 'stream'
      ? 0x4ade80
      : kind === 'plasma'
      ? 0xe879f9
      : kind === 'seeker'
      ? 0x38bdf8
      : kind === 'shield'
      ? 0x06b6d4
      : kind === 'wingman'
      ? 0xf59e0b
      : 0x22c55e;

  const shardMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 1.45,
    roughness: 0.2,
    metalness: 0.35,
  });

  if (kind === 'wingman') {
    // Distinct miniature dual-chevron holographic escort core + twin rings
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.25, 4), shardMat);
    core.rotation.x = -Math.PI / 2;
    group.add(core);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.09, 0.45), shardMat);
    wing.position.set(0, 0, 0.15);
    group.add(wing);

    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(1.05, 0.06, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 })
    );
    group.add(ring1);

    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.05, 6, 20),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 })
    );
    ring2.rotation.y = Math.PI / 2;
    group.add(ring2);
    return group;
  }

  const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), shardMat);
  shard.scale.set(0.85, 1.35, 0.85);
  group.add(shard);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.98, 0.065, 6, 20),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })
  );
  group.add(ring);

  return group;
}

export function createWingmanEscortMesh(accentHex: number, trailHex: number): THREE.Group {
  const group = new THREE.Group();

  const holoHullMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    emissive: accentHex,
    emissiveIntensity: 0.55,
    roughness: 0.28,
    metalness: 0.65,
    transparent: true,
    opacity: 0.86,
  });

  const wingShape = createCyberWingShape(1.15, 1.45, 0.34, 0.25);
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 1,
  });
  wingGeo.rotateX(Math.PI / 2);
  wingGeo.center();
  const wings = new THREE.Mesh(wingGeo, holoHullMat);
  group.add(wings);

  const wireEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(wingGeo),
    new THREE.LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.88 })
  );
  group.add(wireEdges);

  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.2, 1.15, 6),
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: accentHex,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.9,
    })
  );
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 0.06, -0.32);
  group.add(nose);

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.14, 0.9, 8, 1, true),
    new THREE.MeshBasicMaterial({
      color: trailHex,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  flame.rotation.x = Math.PI / 2;
  flame.position.set(0, 0.02, 0.9);
  group.add(flame);

  // Protective mini holo-barrier ring (signals bomb interception capability)
  const guardRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.035, 6, 20),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  guardRing.rotation.x = Math.PI / 2;
  group.add(guardRing);

  return group;
}

export interface AreaHazardVisuals {
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  innerRingMesh: THREE.Mesh;
  beamMesh: THREE.Mesh;
}

export function createAreaHazardVisuals(radius: number): AreaHazardVisuals {
  const group = new THREE.Group();

  // Target warning ring in the player's plane (z = 0)
  const ringMesh = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.86, radius, 32),
    new THREE.MeshBasicMaterial({
      color: 0xff3b30,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  group.add(ringMesh);

  // Expanding/shrinking inner lock ring showing time-to-impact
  const innerRingMesh = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.45, radius * 0.56, 24),
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  group.add(innerRingMesh);

  // Corridor warning / strike beam stretching down Z
  const beamGeo = new THREE.CylinderGeometry(radius * 0.35, radius * 0.35, 48, 14, 1, true);
  beamGeo.rotateX(Math.PI / 2);
  beamGeo.translate(0, 0, -22);
  const beamMesh = new THREE.Mesh(
    beamGeo,
    new THREE.MeshBasicMaterial({
      color: 0xff4500,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  group.add(beamMesh);

  return { group, ringMesh, innerRingMesh, beamMesh };
}

export function createCallsignSprite(label: string, color = '#38bdf8'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(4, 12, 22, 0.78)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(12, 10, 232, 44, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label.slice(0, 18), 128, 33);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.4, 0.85, 1);
  return sprite;
}

export function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Sprite) {
      if (!obj.material.userData?.shared) {
        obj.material.map?.dispose();
        obj.material.dispose();
      }
    } else if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (obj.geometry && !obj.geometry.userData?.shared) {
        obj.geometry.dispose();
      }
      const mat = obj.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => {
          if (m && !m.userData?.shared) m.dispose();
        });
      } else if (mat && !mat.userData?.shared) {
        mat.dispose();
      }
    }
  });
}
