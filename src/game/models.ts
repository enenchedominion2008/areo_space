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
import { attachGlbHullIfAvailable } from './gltfJetLoader';

export interface PlayerShipRig {
  group: THREE.Group;
  hullGroup?: THREE.Group;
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
  shieldBubble?: THREE.Mesh;
  baseEmissives: THREE.Color[];
  baseEmissiveIntensities: number[];
  baseScale: number;
}

let SHARED_ENEMY_SHIELD_GEO: THREE.SphereGeometry | null = null;
let SHARED_ENEMY_SHIELD_MAT: THREE.MeshBasicMaterial | null = null;
function getEnemyShieldBubble(): THREE.Mesh {
  if (!SHARED_ENEMY_SHIELD_GEO) {
    SHARED_ENEMY_SHIELD_GEO = new THREE.SphereGeometry(2.15, 16, 12);
    SHARED_ENEMY_SHIELD_GEO.userData.shared = true;
  }
  if (!SHARED_ENEMY_SHIELD_MAT) {
    SHARED_ENEMY_SHIELD_MAT = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      wireframe: false,
      depthWrite: false,
    });
    SHARED_ENEMY_SHIELD_MAT.userData.shared = true;
  }
  const mesh = new THREE.Mesh(SHARED_ENEMY_SHIELD_GEO, SHARED_ENEMY_SHIELD_MAT);
  mesh.name = 'enemy_shield_bubble';
  return mesh;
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

interface HullStation {
  z: number;
  x?: number;
  y?: number;
  rx: number;
  ry: number;
  topPinch?: number;
  bottomFlat?: number;
  bevelPow?: number;
  dorsalNotch?: number;
  ventralNotch?: number;
}

/**
 * Builds a smooth, sculpted, multi-station lofted spacecraft hull (carapace, cowl,
 * tapered tail boom, mandible prow, or bulbous nacelle) with outward-facing normals
 * and clean cylindrical/longitudinal UVs for procedural armor seams.
 */
function createLoftedHullGeometry(
  rawStations: HullStation[],
  radialSegments = 12,
  uvScaleZ = 0.45,
  uvScaleU = 1.0
): THREE.BufferGeometry {
  const stations =
    rawStations.length >= 2 && rawStations[rawStations.length - 1].z < rawStations[0].z
      ? [...rawStations].reverse()
      : rawStations;

  const ringCount = stations.length;
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const zMin = stations[0].z;
  const zSpan = Math.max(0.001, stations[ringCount - 1].z - zMin);

  for (let i = 0; i < ringCount; i++) {
    const s = stations[i];
    const cx = s.x ?? 0;
    const cy = s.y ?? 0;
    const rx = Math.max(0.012, s.rx);
    const ry = Math.max(0.012, s.ry);
    const topPinch = s.topPinch ?? 0;
    const bottomFlat = s.bottomFlat ?? 0;
    const p = s.bevelPow ?? 1.0;
    const dorsalNotch = s.dorsalNotch ?? 0;
    const ventralNotch = s.ventralNotch ?? 0;
    const vCoord = ((s.z - zMin) / zSpan) * (zSpan * uvScaleZ);

    for (let j = 0; j < cols; j++) {
      const u = j / radialSegments;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      let sx = Math.sign(ca) * Math.pow(Math.abs(ca), p);
      let sy = Math.sign(sa) * Math.pow(Math.abs(sa), p);

      if (sy > 0) {
        if (topPinch > 0) sx *= 1 - topPinch * sy * 0.68;
        if (dorsalNotch > 0) sy -= dorsalNotch * Math.pow(1 - Math.abs(sx), 2.8) * sy;
      } else if (sy < 0) {
        if (bottomFlat > 0) sy *= 1 - bottomFlat * Math.abs(sy) * 0.56;
        if (ventralNotch > 0) sy += ventralNotch * Math.pow(1 - Math.abs(sx), 2.8) * Math.abs(sy);
      }

      positions.push(cx + sx * rx, cy + sy * ry, s.z);
      uvs.push(u * uvScaleU, vCoord);
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = (i + 1) * cols + j + 1;
      const d = (i + 1) * cols + j;
      indices.push(a, b, c, a, c, d);
    }
  }

  // Front & aft caps so closed silhouettes catch rim light cleanly
  const first = stations[0];
  const startCenterIdx = positions.length / 3;
  positions.push(first.x ?? 0, first.y ?? 0, first.z);
  uvs.push(0.5, 0.5);
  for (let j = 0; j < radialSegments; j++) {
    indices.push(startCenterIdx, j + 1, j);
  }

  const lastIdx = ringCount - 1;
  const last = stations[lastIdx];
  const endCenterIdx = positions.length / 3;
  positions.push(last.x ?? 0, last.y ?? 0, last.z);
  uvs.push(0.5, 0.5);
  const ringStart = lastIdx * cols;
  for (let j = 0; j < radialSegments; j++) {
    indices.push(endCenterIdx, ringStart + j, ringStart + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

type CurveStep = [number, number] | [number, number, number, number];

/**
 * Extrudes a smooth Bezier-curved beveled armor blade, scythe wing, or shoulder cowl.
 */
function createCurvedBladeGeometry(
  start: [number, number],
  steps: CurveStep[],
  depth: number,
  bevel = 0.032,
  uvScale = 0.48
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(start[0], start[1]);
  for (const st of steps) {
    if (st.length === 2) {
      shape.lineTo(st[0], st[1]);
    } else {
      shape.quadraticCurveTo(st[0], st[1], st[2], st[3]);
    }
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -depth * 0.5);
  applyBoxUvScale(geo, uvScale);
  return geo;
}

/**
 * Adds a pair of curved armored mandible cowl halves framing a dark recessed throat
 * with an exposed glowing reactor seam — directly echoing armored biomechanical starships.
 */
function addSplitMandibleProw(
  group: THREE.Group,
  opts: {
    forwardDir: 1 | -1;
    zStart: number;
    length: number;
    spread: number;
    width: number;
    height: number;
    yOffset?: number;
    armorMat: THREE.Material;
    innerMat: THREE.Material;
    glowMat: THREE.Material;
    registerHit?: (m: THREE.Mesh) => void;
  }
): void {
  const { forwardDir, zStart, length, spread, width, height, armorMat, innerMat, glowMat, registerHit } = opts;
  const y0 = opts.yOffset ?? 0;

  for (const side of [-1, 1]) {
    const stations: HullStation[] = [
      { z: zStart, x: side * spread * 0.92, y: y0, rx: width * 0.95, ry: height * 0.95, bevelPow: 0.72, topPinch: 0.35, bottomFlat: 0.35 },
      { z: zStart + forwardDir * length * 0.38, x: side * spread * 1.04, y: y0 - height * 0.06, rx: width * 0.82, ry: height * 0.78, bevelPow: 0.78, topPinch: 0.42 },
      { z: zStart + forwardDir * length * 0.78, x: side * spread * 0.72, y: y0 - height * 0.14, rx: width * 0.52, ry: height * 0.48, bevelPow: 0.82, topPinch: 0.48 },
      { z: zStart + forwardDir * length, x: side * spread * 0.34, y: y0 - height * 0.18, rx: width * 0.16, ry: height * 0.18, bevelPow: 0.9 },
    ];
    const mandibleGeo = createLoftedHullGeometry(stations, 10, 0.55);
    const mandible = new THREE.Mesh(mandibleGeo, armorMat);
    if (registerHit) registerHit(mandible);
    group.add(mandible);

    // Inner glowing energy vein hugging the split gap
    const glowStrip = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.18, height * 0.22, length * 0.72),
      glowMat
    );
    glowStrip.position.set(side * (spread * 0.56), y0 - height * 0.06, zStart + forwardDir * length * 0.42);
    glowStrip.rotation.y = side * forwardDir * -0.18;
    group.add(glowStrip);
  }

  // Dark recessed throat framing the glowing split prow channel
  const throat = new THREE.Mesh(
    new THREE.BoxGeometry(spread * 1.05, height * 0.9, length * 0.45),
    innerMat
  );
  throat.position.set(0, y0 - height * 0.06, zStart + forwardDir * length * 0.16);
  group.add(throat);
}

/**
 * Adds recessed circular dorsal vent ports (rim + dark cavity + optional subtle glow).
 */
function addDorsalVentPorts(
  group: THREE.Group,
  positions: Array<{ x: number; y: number; z: number; r: number; tiltX?: number }>,
  rimMat: THREE.Material,
  cavityMat: THREE.Material,
  glowMat?: THREE.Material
): void {
  for (const p of positions) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(p.r, p.r * 0.24, 6, 12), rimMat);
    rim.rotation.x = Math.PI / 2 + (p.tiltX ?? 0);
    rim.position.set(p.x, p.y, p.z);
    group.add(rim);

    const cavity = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 0.85, p.r * 0.85, p.r * 0.35, 10), cavityMat);
    cavity.rotation.x = p.tiltX ?? 0;
    cavity.position.set(p.x, p.y - p.r * 0.12, p.z);
    group.add(cavity);

    if (glowMat) {
      const core = new THREE.Mesh(new THREE.CircleGeometry(p.r * 0.56, 10), glowMat);
      core.rotation.x = -Math.PI / 2 + (p.tiltX ?? 0);
      core.position.set(p.x, p.y + 0.015, p.z);
      group.add(core);
    }
  }
}

/**
 * Builds a realistic cambered, airfoil-tapered, swept curved aircraft wing
 * (one side: side = -1 for port, +1 for starboard) with clean chordwise UVs
 * so brushed titanium panel seams flow naturally from root to tip.
 */
function createAirfoilWingGeometry(side: -1 | 1): THREE.BufferGeometry {
  // Spanwise stations from fuselage root to swept wingtip
  const stations = [
    { x: 0.42, zLe: -1.45, zTe: 1.28, y: 0.06, thick: 0.21, camber: 0.055 }, // Root LERX blend
    { x: 0.78, zLe: -0.92, zTe: 1.32, y: 0.065, thick: 0.175, camber: 0.048 }, // Strake kink
    { x: 1.32, zLe: -0.22, zTe: 1.26, y: 0.05, thick: 0.135, camber: 0.038 }, // Mid-inboard
    { x: 1.92, zLe: 0.46, zTe: 1.22, y: 0.025, thick: 0.095, camber: 0.026 }, // Mid-outboard
    { x: 2.42, zLe: 0.96, zTe: 1.34, y: 0.0, thick: 0.062, camber: 0.016 }, // Near tip
    { x: 2.66, zLe: 1.18, zTe: 1.44, y: -0.015, thick: 0.032, camber: 0.008 }, // Tapered wingtip
  ];

  // NACA-inspired closed airfoil profile (upper trailing -> leading -> lower trailing)
  const chordSamples = 14;
  const profilePts = chordSamples * 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    const chord = s.zTe - s.zLe;
    const uSpan = i / (stations.length - 1);

    for (let j = 0; j <= profilePts; j++) {
      const k = j % profilePts;
      const isUpper = k < chordSamples;
      const frac = isUpper
        ? 1 - k / (chordSamples - 1) // 1 (TE) -> 0 (LE)
        : (k - chordSamples) / (chordSamples - 1); // 0 (LE) -> 1 (TE)
      // Cosine spacing concentrates verts smoothly along the rounded leading edge
      const t = 0.5 - 0.5 * Math.cos(frac * Math.PI);
      const yt =
        5.0 *
        s.thick *
        (0.2969 * Math.sqrt(Math.max(0.0001, t)) -
          0.126 * t -
          0.3516 * t * t +
          0.2843 * t * t * t -
          0.1036 * t * t * t * t);
      const yc = s.camber * Math.sin(t * Math.PI);
      const yOffset = isUpper ? yc + yt : yc - yt * 0.62;
      const z = s.zLe + t * chord;
      const x = side * s.x;

      positions.push(x, s.y + yOffset, z);
      uvs.push(uSpan * 1.4, t * 1.55);
    }
  }

  const stride = profilePts + 1;
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < profilePts; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j + 1;
      const d = (i + 1) * stride + j;
      if (side > 0) {
        indices.push(a, d, c, a, c, b);
      } else {
        indices.push(a, b, c, a, c, d);
      }
    }
  }

  // Cap wingtip cleanly
  const tipStart = (stations.length - 1) * stride;
  const tipCenterIdx = positions.length / 3;
  const last = stations[stations.length - 1];
  positions.push(side * last.x, last.y, (last.zLe + last.zTe) * 0.5);
  uvs.push(1.4, 0.75);
  for (let j = 0; j < profilePts; j++) {
    if (side > 0) {
      indices.push(tipCenterIdx, tipStart + j + 1, tipStart + j);
    } else {
      indices.push(tipCenterIdx, tipStart + j, tipStart + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a beveled swept trapezoidal vertical/canted aircraft tail stabilizer.
 */
function createSweptTailGeometry(
  rootLe = -0.55,
  rootTe = 0.68,
  tipLe = 0.22,
  tipTe = 0.95,
  height = 1.18,
  depth = 0.055
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(rootLe, 0); // Root leading edge
  shape.lineTo(rootTe, 0); // Root trailing edge
  shape.lineTo(tipTe, height * 0.92); // Tip trailing edge
  shape.lineTo(tipLe, height); // Tip leading edge
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.38,
    bevelSize: depth * 0.34,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.rotateY(Math.PI / 2);
  applyBoxUvScale(geo, 0.7);
  return geo;
}

interface AirfoilStation {
  x: number;
  zLe: number;
  zTe: number;
  y: number;
  thick: number;
  camber: number;
}

/**
 * Builds a cambered, tapered, swept curved airfoil blade/wing along ±X from custom stations.
 */
function createParametricAirfoilGeometry(side: -1 | 1, stations: AirfoilStation[], uvScale = 1.45): THREE.BufferGeometry {
  const chordSamples = 12;
  const profilePts = chordSamples * 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    const chord = Math.max(0.05, s.zTe - s.zLe);
    const uSpan = i / Math.max(1, stations.length - 1);

    for (let j = 0; j <= profilePts; j++) {
      const k = j % profilePts;
      const isUpper = k < chordSamples;
      const frac = isUpper
        ? 1 - k / (chordSamples - 1)
        : (k - chordSamples) / (chordSamples - 1);
      const t = 0.5 - 0.5 * Math.cos(frac * Math.PI);
      const yt =
        5.0 *
        s.thick *
        (0.2969 * Math.sqrt(Math.max(0.0001, t)) -
          0.126 * t -
          0.3516 * t * t +
          0.2843 * t * t * t -
          0.1036 * t * t * t * t);
      const yc = s.camber * Math.sin(t * Math.PI);
      const yOffset = isUpper ? yc + yt : yc - yt * 0.62;
      const z = s.zLe + t * chord;
      positions.push(side * s.x, s.y + yOffset, z);
      uvs.push(uSpan * uvScale, t * uvScale);
    }
  }

  const stride = profilePts + 1;
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < profilePts; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j + 1;
      const d = (i + 1) * stride + j;
      if (side > 0) {
        indices.push(a, d, c, a, c, b);
      } else {
        indices.push(a, b, c, a, c, d);
      }
    }
  }

  // Cap wingtip cleanly
  const tipStart = (stations.length - 1) * stride;
  const tipCenterIdx = positions.length / 3;
  const last = stations[stations.length - 1];
  positions.push(side * last.x, last.y, (last.zLe + last.zTe) * 0.5);
  uvs.push(uvScale, uvScale * 0.5);
  for (let j = 0; j < profilePts; j++) {
    if (side > 0) {
      indices.push(tipCenterIdx, tipStart + j + 1, tipStart + j);
    } else {
      indices.push(tipCenterIdx, tipStart + j, tipStart + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds a realistic matte nose radome cone, machined titanium collar, and pitot sensor probe.
 */
function addNoseRadomeAssembly(
  parent: THREE.Group,
  opts: {
    x: number;
    y: number;
    zBase: number;
    radius: number;
    length: number;
    scaleY?: number;
    pitotLen?: number;
    radomeMat: THREE.Material;
    collarMat: THREE.Material;
  }
): void {
  const sy = opts.scaleY ?? 0.68;
  const coneGeo = new THREE.ConeGeometry(opts.radius, opts.length, 16);
  coneGeo.rotateX(-Math.PI / 2);
  const radome = new THREE.Mesh(coneGeo, opts.radomeMat);
  radome.position.set(opts.x, opts.y, opts.zBase - opts.length * 0.5);
  radome.scale.set(1.0, sy, 1.0);
  parent.add(radome);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(opts.radius * 0.92, 0.017, 8, 20), opts.collarMat);
  collar.position.set(opts.x, opts.y, opts.zBase + 0.01);
  collar.scale.set(1.0, sy, 1.0);
  parent.add(collar);

  const pLen = opts.pitotLen ?? 0.38;
  if (pLen > 0) {
    const pitot = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.02, pLen, 8), opts.collarMat);
    pitot.rotation.x = Math.PI / 2;
    pitot.position.set(opts.x, opts.y, opts.zBase - opts.length - pLen * 0.45);
    parent.add(pitot);
  }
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

  const isRealisticFactory = skinId === 'factory';
  const isRealisticVanguard = jetId === 'vanguard' && skinId === 'factory';

  // Grounded cinematic aerospace metal palettes (keeping every jet unmistakably distinct)
  const hullColorMap: Record<JetId, number> = {
    vanguard: 0x7d8a9a, // Weathered tactical air-superiority titanium-gray
    phantom: 0x2b3440, // B-2 radar-absorbent low-observable slate carbon
    valkyrie: 0x5c343b, // Weathered oxide-crimson armored gunship titanium
    chrono: 0x9ab0c4, // High-altitude satin brushed aluminum-titanium
    cyber_kitsune: 0x3f334a, // Satin anodized dark obsidian-plum alloy
    ronin_x: 0x455041, // Tactical weathered olive-drab armor steel
    netrunner: 0x2e4154, // Deep gunmetal naval-slate composite
    shogun_mk9: 0x42382f, // Blackened bronze-titanium lamellar armor
  };

  const secondaryColorMap: Record<JetId, number> = {
    vanguard: 0x414d5e, // Darker gunmetal composite panels
    phantom: 0x1b222c, // Matte stealth carbon-composite sub-panels
    valkyrie: 0x393f49, // Dark armor steel booms & ordnance frames
    chrono: 0x4c6882, // Anodized aerospace slate-blue trim panels
    cyber_kitsune: 0x272030, // Carbon-graphite blade roots & ears
    ronin_x: 0x2c322c, // Heavy gunmetal railgun housing steel
    netrunner: 0x1e2a38, // Recessed EW nacelle carbon armor
    shogun_mk9: 0x2a2520, // Dark forged iron-titanium under-armor
  };

  const effectiveHullHex = skin.hullHex ?? hullColorMap[jetId];
  const effectiveSecondaryHex = skin.secondaryHex ?? secondaryColorMap[jetId];
  const effectiveTrimHex =
    skin.trimHex ??
    (jetId === 'valkyrie' || jetId === 'shogun_mk9'
      ? 0xc49c56
      : jetId === 'ronin_x'
      ? 0x9ba68f
      : isRealisticFactory
      ? 0xb4bfcc
      : 0xa5b1bf);
  const effectiveAccentHex = skin.accentHex ?? spec.accentHex;
  const effectiveTrailHex = trail.hex ?? effectiveAccentHex;

  // Textured brushed-anodized titanium hull with panel grooves, rivets, scratches & subtle seams
  const hullMat = new THREE.MeshPhysicalMaterial({
    color: effectiveHullHex,
    map: hullTex.map,
    bumpMap: hullTex.bumpMap,
    bumpScale: isRealisticFactory ? 0.062 : 0.048,
    roughnessMap: hullTex.roughnessMap,
    metalness: skin.metalness ?? (jetId === 'phantom' ? 0.62 : jetId === 'chrono' ? 0.9 : 0.86),
    roughness: skin.roughness ?? (jetId === 'phantom' ? 0.54 : jetId === 'chrono' ? 0.34 : 0.42),
    clearcoat: skin.clearcoat ?? (jetId === 'phantom' ? 0.14 : isRealisticFactory ? 0.34 : 0.52),
    clearcoatRoughness: isRealisticFactory ? 0.24 : 0.14,
    iridescence: skin.iridescence ?? 0,
    iridescenceIOR: 1.45,
    envMapIntensity: isRealisticFactory ? (jetId === 'phantom' ? 1.45 : 1.95) : 1.55,
    emissive: isRealisticFactory ? 0x0b1220 : effectiveAccentHex,
    emissiveMap: hullTex.emissiveMap,
    emissiveIntensity: isRealisticFactory ? 0.04 : 0.42 + (skin.emissiveGlow ?? 0) * 1.4,
  });

  const secondaryArmorMat = new THREE.MeshPhysicalMaterial({
    color: effectiveSecondaryHex,
    map: hullTex.map,
    bumpMap: hullTex.bumpMap,
    bumpScale: isRealisticFactory ? 0.052 : 0.04,
    roughnessMap: hullTex.roughnessMap,
    metalness: isRealisticFactory ? (jetId === 'phantom' ? 0.52 : 0.92) : Math.min(0.96, (skin.metalness ?? 0.78) + 0.08),
    roughness: isRealisticFactory ? (jetId === 'phantom' ? 0.62 : 0.48) : Math.max(0.28, (skin.roughness ?? 0.48) - 0.06),
    clearcoat: skin.clearcoat ?? (jetId === 'phantom' ? 0.1 : isRealisticFactory ? 0.22 : 0.42),
    clearcoatRoughness: isRealisticFactory ? 0.3 : 0.14,
    iridescence: (skin.iridescence ?? 0) * 0.6,
    envMapIntensity: isRealisticFactory ? (jetId === 'phantom' ? 1.25 : 1.72) : 1.45,
    emissive: isRealisticFactory ? 0x080c14 : effectiveAccentHex,
    emissiveMap: hullTex.emissiveMap,
    emissiveIntensity: isRealisticFactory ? 0.02 : 0.28 + (skin.emissiveGlow ?? 0) * 1.1,
  });

  // Matte radar-absorbent carbon composite for nose radomes, intakes & stealth leading edges
  const radomeMat = new THREE.MeshStandardMaterial({
    color: 0x1a1f27,
    bumpMap: trimTex.bumpMap,
    bumpScale: 0.015,
    metalness: 0.22,
    roughness: 0.78,
    envMapIntensity: 0.82,
  });

  // Heat-blued titanium exhaust feather material for realistic afterburner nozzles
  const heatBluedMat = new THREE.MeshStandardMaterial({
    color: 0x454e5e,
    bumpMap: trimTex.bumpMap,
    bumpScale: 0.028,
    roughnessMap: trimTex.roughnessMap,
    metalness: 0.96,
    roughness: 0.26,
    envMapIntensity: 2.0,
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

  // 1. Bespoke Radically Distinct 3D Silhouettes for Every Playable Jet
  const wingSpan =
    jetId === 'phantom'
      ? 3.25
      : jetId === 'cyber_kitsune'
      ? 2.55
      : jetId === 'shogun_mk9'
      ? 3.0
      : jetId === 'valkyrie'
      ? 2.85
      : jetId === 'netrunner'
      ? 2.75
      : jetId === 'chrono'
      ? 2.15
      : 2.55;

  let accentRing: THREE.Mesh | undefined;
  let secondaryRing: THREE.Mesh | undefined;
  let cockpitOffsetX = 0;
  let cockpitOffsetY = 0.36;
  let cockpitOffsetZ = -0.45;

  // Reflective armored tinted cockpit glass revealing dark pilot tub inside
  // (gold-iridescent stealth radar coating on realistic factory jets)
  if (isRealisticFactory) {
    canopyMat.color.setHex(jetId === 'phantom' ? 0x121922 : jetId === 'shogun_mk9' ? 0x1c1711 : 0x141d29);
    canopyMat.roughness = 0.04;
    canopyMat.metalness = 0.24;
    canopyMat.clearcoat = 1.0;
    canopyMat.clearcoatRoughness = 0.025;
    canopyMat.iridescence = 0.72;
    canopyMat.iridescenceIOR = 1.5;
    canopyMat.envMapIntensity = 2.65;
    canopyMat.emissive.setHex(0x000000);
    canopyMat.emissiveIntensity = 0;
  }

  // Dedicated hullGroup allows async GLTFLoader replacement without disturbing weapons or thrusters
  const hullGroup = new THREE.Group();
  hullGroup.name = `hull_${jetId}`;
  group.add(hullGroup);

  if (jetId === 'vanguard') {
    // ── Realistic VX-9 Vanguard Air-Superiority Starfighter (Fallback if vanguard.glb is absent) ──
    // 1. Cambered, airfoil-tapered curved swept wings with clean chordwise brushed-titanium UVs
    for (const s of [-1, 1] as const) {
      const wingGeo = createAirfoilWingGeometry(s);
      const wing = new THREE.Mesh(wingGeo, hullMat);
      hullGroup.add(wing);

      // Matte dark radar-composite leading-edge flap strip
      const leStrip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 2.38), radomeMat);
      leStrip.position.set(s * 1.56, 0.048, 0.02);
      leStrip.rotation.y = s * -0.78;
      hullGroup.add(leStrip);

      // Recessed metallic trailing-edge aileron/flaperon seam trim
      const flaperon = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.055, 0.26), secondaryArmorMat);
      flaperon.position.set(s * 1.58, 0.02, 1.24);
      flaperon.rotation.y = s * 0.06;
      hullGroup.add(flaperon);

      // Underwing tactical hardpoint pylons (adds unmistakable military aircraft read)
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.16, 0.92), darkFrameMat);
      pylon.position.set(s * 1.48, -0.09, 0.42);
      hullGroup.add(pylon);
      const railPod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.28, 10), secondaryArmorMat);
      railPod.rotation.x = Math.PI / 2;
      railPod.position.set(s * 1.48, -0.18, 0.34);
      hullGroup.add(railPod);
      const railTip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 10), trimSteelMat);
      railTip.rotation.x = -Math.PI / 2;
      railTip.position.set(s * 1.48, -0.18, -0.42);
      hullGroup.add(railTip);

      // Horizontal rear stabilators (beveled, tapered trapezoidal all-moving elevators)
      const stabGeo = new THREE.Shape();
      stabGeo.moveTo(0, -0.34);
      stabGeo.lineTo(1.12, 0.32);
      stabGeo.lineTo(0.86, 0.68);
      stabGeo.lineTo(0, 0.38);
      stabGeo.closePath();
      const stabMeshGeo = new THREE.ExtrudeGeometry(stabGeo, {
        depth: 0.048,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.015,
        bevelSegments: 2,
      });
      stabMeshGeo.rotateX(Math.PI / 2);
      if (s < 0) stabMeshGeo.scale(-1, 1, 1);
      applyBoxUvScale(stabMeshGeo, 0.65);
      const stab = new THREE.Mesh(stabMeshGeo, secondaryArmorMat);
      stab.position.set(s * 0.62, 0.06, 1.42);
      stab.rotation.z = s * -0.06;
      hullGroup.add(stab);

      // Twin angled F-22 style cheek air intakes with recessed dark turbine throats
      const intakeShell = new THREE.Mesh(
        createLoftedHullGeometry([
          { z: -1.42, x: s * 0.54, y: 0.06, rx: 0.16, ry: 0.15, bevelPow: 0.62 },
          { z: -0.78, x: s * 0.62, y: 0.08, rx: 0.22, ry: 0.2, bevelPow: 0.58 },
          { z: 0.45, x: s * 0.56, y: 0.1, rx: 0.25, ry: 0.23, bevelPow: 0.65 },
          { z: 1.32, x: s * 0.46, y: 0.08, rx: 0.28, ry: 0.24, bevelPow: 0.78 },
        ], 12),
        secondaryArmorMat
      );
      hullGroup.add(intakeShell);

      // Dark recessed intake mouth + splitter vane lip
      const intakeMouth = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.08), radomeMat);
      intakeMouth.position.set(s * 0.54, 0.06, -1.39);
      intakeMouth.rotation.y = s * -0.18;
      hullGroup.add(intakeMouth);

      const splitterLip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.24, 0.22), trimSteelMat);
      splitterLip.position.set(s * 0.41, 0.06, -1.36);
      hullGroup.add(splitterLip);

      // Beveled swept trapezoidal canted V-tails (no flat BoxGeometry!)
      const tailGeo = createSweptTailGeometry();
      const vTail = new THREE.Mesh(tailGeo, secondaryArmorMat);
      vTail.position.set(s * 0.78, 0.14, 1.02);
      vTail.rotation.z = s * -0.44;
      hullGroup.add(vTail);

      // Thin radar-dark leading-edge cap & subtle steel rudder seam accent
      const vLeCap = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.24, 0.075), radomeMat);
      vLeCap.position.set(s * 0.96, 0.68, 0.64);
      vLeCap.rotation.z = s * -0.44;
      vLeCap.rotation.x = 0.56;
      hullGroup.add(vLeCap);

      if (!isRealisticVanguard) {
        const tailTrim = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.88, 0.06), neonAccentMat);
        tailTrim.position.set(s * 1.04, 0.64, 1.56);
        tailTrim.rotation.z = s * -0.44;
        hullGroup.add(tailTrim);
      } else {
        // Subtle aircraft fin formation light strip
        const finStrobe = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.16, 0.04), neonAccentMat);
        finStrobe.position.set(s * 1.24, 1.04, 1.54);
        finStrobe.rotation.z = s * -0.44;
        hullGroup.add(finStrobe);
      }
    }

    // 2. Sculpted multi-station fuselage with sharp forward chines
    const fuselageBody = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -2.42, y: 0.06, rx: 0.24, ry: 0.16, topPinch: 0.35, bevelPow: 0.78 },
        { z: -1.72, y: 0.11, rx: 0.44, ry: 0.26, topPinch: 0.42, bottomFlat: 0.65, bevelPow: 0.68 },
        { z: -0.78, y: 0.17, rx: 0.58, ry: 0.35, topPinch: 0.34, bottomFlat: 0.62, bevelPow: 0.64 },
        { z: 0.22, y: 0.18, rx: 0.62, ry: 0.34, bottomFlat: 0.58, bevelPow: 0.66 },
        { z: 1.08, y: 0.13, rx: 0.66, ry: 0.3, bottomFlat: 0.5, bevelPow: 0.72 },
        { z: 1.58, y: 0.09, rx: 0.52, ry: 0.22, bevelPow: 0.8 },
      ], 16),
      hullMat
    );
    hullGroup.add(fuselageBody);

    // 3. Matte radar-composite nose radome cone + titanium pitot collar & sensor probe
    const radomeGeo = new THREE.ConeGeometry(0.245, 0.92, 16);
    radomeGeo.rotateX(-Math.PI / 2);
    const radome = new THREE.Mesh(radomeGeo, radomeMat);
    radome.position.set(0, 0.06, -2.84);
    radome.scale.set(1.0, 0.68, 1.0);
    hullGroup.add(radome);

    const radomeCollar = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 8, 20), trimSteelMat);
    radomeCollar.position.set(0, 0.06, -2.38);
    radomeCollar.scale.set(1.0, 0.68, 1.0);
    hullGroup.add(radomeCollar);

    const pitot = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.022, 0.42, 8), trimSteelMat);
    pitot.rotation.x = Math.PI / 2;
    pitot.position.set(0, 0.06, -3.45);
    hullGroup.add(pitot);

    // 4. Sculpted dorsal spine fairing (replaces boxy scoop) + subtle avionics cooling vents
    const spineFairing = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -0.18, y: 0.36, rx: 0.24, ry: 0.14, topPinch: 0.35, bevelPow: 0.72 },
        { z: 0.45, y: 0.34, rx: 0.26, ry: 0.15, bevelPow: 0.68 },
        { z: 1.24, y: 0.2, rx: 0.18, ry: 0.09, bevelPow: 0.8 },
      ], 10),
      secondaryArmorMat
    );
    hullGroup.add(spineFairing);

    addDorsalVentPorts(
      hullGroup,
      [
        { x: -0.26, y: 0.36, z: 0.42, r: 0.065 },
        { x: 0.26, y: 0.36, z: 0.42, r: 0.065 },
      ],
      trimSteelMat,
      radomeMat
    );

    // Belly heat-shield & arrestor keel ridge
    const ventralKeel = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 2.35), darkFrameMat);
    ventralKeel.position.set(0, -0.16, 0.05);
    hullGroup.add(ventralKeel);

    if (!isRealisticVanguard) {
      accentRing = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.04, 8, 28), neonAccentMat);
      accentRing.position.set(0, 0.15, 0.78);
      group.add(accentRing);
    }
    cockpitOffsetY = 0.34;
    cockpitOffsetZ = -0.96;
  } else if (jetId === 'phantom') {
    // ── Realistic SF-12 Phantom B-2 Stealth Flying Wing (Fallback if phantom.glb is absent) ──
    for (const s of [-1, 1] as const) {
      // Smoothly cambered curved airfoil flying-wing section with serrated stealth trailing edge
      const wingGeo = createParametricAirfoilGeometry(s, [
        { x: 0.05, zLe: -1.86, zTe: 0.65, y: 0.08, thick: 0.26, camber: 0.045 },
        { x: 0.72, zLe: -1.24, zTe: 1.08, y: 0.085, thick: 0.22, camber: 0.04 },
        { x: 1.48, zLe: -0.56, zTe: 0.62, y: 0.06, thick: 0.16, camber: 0.032 },
        { x: 2.32, zLe: -0.42, zTe: 0.88, y: 0.03, thick: 0.11, camber: 0.024 },
        { x: 2.98, zLe: -0.62, zTe: 0.64, y: 0.005, thick: 0.068, camber: 0.015 },
        { x: 3.28, zLe: -0.68, zTe: 0.18, y: -0.015, thick: 0.028, camber: 0.008 },
      ], 1.7);
      hullGroup.add(new THREE.Mesh(wingGeo, hullMat));

      // Matte RAM stealth leading-edge composite strips matching wing sweep
      const leInner = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 2.02), radomeMat);
      leInner.position.set(s * 0.82, 0.065, -1.16);
      leInner.rotation.y = s * -0.78;
      hullGroup.add(leInner);

      const leOuter = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.038, 1.85), radomeMat);
      leOuter.position.set(s * 2.36, 0.025, -0.56);
      leOuter.rotation.y = s * 1.42;
      hullGroup.add(leOuter);

      // Serrated dark-panel trailing edge elevons / split drag rudders
      const elevon = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.048, 0.28), secondaryArmorMat);
      elevon.position.set(s * 1.92, 0.04, 0.68);
      elevon.rotation.y = s * -0.32;
      hullGroup.add(elevon);

      // Recessed dorsal S-duct stealth engine intake cowl + dark turbine throat
      const ductCowl = new THREE.Mesh(
        createLoftedHullGeometry([
          { z: -0.96, x: s * 0.82, y: 0.17, rx: 0.26, ry: 0.09, bevelPow: 0.68 },
          { z: -0.25, x: s * 0.78, y: 0.22, rx: 0.34, ry: 0.14, bevelPow: 0.64 },
          { z: 0.62, x: s * 0.72, y: 0.16, rx: 0.38, ry: 0.13, bevelPow: 0.72 },
          { z: 1.04, x: s * 0.68, y: 0.1, rx: 0.35, ry: 0.075, bevelPow: 0.82 },
        ], 12),
        secondaryArmorMat
      );
      hullGroup.add(ductCowl);

      const ductThroat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.12), radomeMat);
      ductThroat.position.set(s * 0.82, 0.18, -0.93);
      hullGroup.add(ductThroat);

      // Over-wing recessed low-observable flat exhaust heat-shield deck
      const exhaustShroud = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.055, 0.48), heatBluedMat);
      exhaustShroud.position.set(s * 0.68, 0.13, 0.9);
      hullGroup.add(exhaustShroud);

      const flatExhaust = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.06, 0.14), isRealisticFactory ? nozzleInnerGlowMat : cyberCyanMat);
      flatExhaust.position.set(s * 0.68, 0.09, 1.06);
      hullGroup.add(flatExhaust);

      // Subtle low-observable dorsal panel sensor strip
      if (!isRealisticFactory) {
        const leadStrip = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.035, 0.055), neonAccentMat);
        leadStrip.position.set(s * 1.48, 0.12, -0.58);
        leadStrip.rotation.y = s * -0.45;
        hullGroup.add(leadStrip);
      } else {
        const formLight = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.024, 0.038), neonAccentMat);
        formLight.position.set(s * 2.55, 0.06, -0.46);
        formLight.rotation.y = s * 1.42;
        hullGroup.add(formLight);
      }
    }

    // Center sculpted blended-wing cockpit spine & matte radar-stealth nose edge
    const hump = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -1.84, y: 0.06, rx: 0.36, ry: 0.12, bevelPow: 0.82 },
        { z: -0.72, y: 0.17, rx: 0.78, ry: 0.27, topPinch: 0.45, bottomFlat: 0.82, bevelPow: 0.66 },
        { z: 0.42, y: 0.15, rx: 0.68, ry: 0.22, bottomFlat: 0.82, bevelPow: 0.72 },
        { z: 1.02, y: 0.06, rx: 0.34, ry: 0.1, bevelPow: 0.88 },
      ], 14),
      secondaryArmorMat
    );
    hullGroup.add(hump);

    const bellyBay = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 1.92), darkFrameMat);
    bellyBay.position.set(0, -0.09, -0.15);
    hullGroup.add(bellyBay);

    if (!isRealisticFactory) {
      accentRing = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.032, 6, 6), neonAccentMat);
      accentRing.position.set(0, 0.08, 0.45);
      accentRing.rotation.x = Math.PI / 2;
      group.add(accentRing);
    }
    cockpitOffsetY = 0.28;
    cockpitOffsetZ = -0.82;
  } else if (jetId === 'valkyrie') {
    // ── Realistic KR-7 Valkyrie Twin-Boom Heavy Strike Gunship (Fallback if valkyrie.glb is absent) ──
    for (const s of [-1, 1] as const) {
      // Sculpted lofted armored booms replacing raw boxes
      const boom = new THREE.Mesh(
        createLoftedHullGeometry([
          { z: -2.08, x: s * 1.44, y: 0.08, rx: 0.28, ry: 0.22, bevelPow: 0.68 },
          { z: -1.15, x: s * 1.44, y: 0.09, rx: 0.46, ry: 0.34, bottomFlat: 0.65, bevelPow: 0.58 },
          { z: 0.42, x: s * 1.44, y: 0.1, rx: 0.48, ry: 0.34, bottomFlat: 0.65, bevelPow: 0.58 },
          { z: 1.56, x: s * 1.44, y: 0.08, rx: 0.42, ry: 0.28, bevelPow: 0.72 },
        ], 14),
        hullMat
      );
      hullGroup.add(boom);

      // Matte nose radome + pitot probe on each boom prow
      addNoseRadomeAssembly(hullGroup, {
        x: s * 1.44,
        y: 0.08,
        zBase: -2.08,
        radius: 0.27,
        length: 0.88,
        scaleY: 0.78,
        pitotLen: 0.3,
        radomeMat,
        collarMat: trimSteelMat,
      });

      // Recessed lateral cooling intake gill plate
      const cheekIntake = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.56), radomeMat);
      cheekIntake.position.set(s * 1.88, 0.1, -0.78);
      hullGroup.add(cheekIntake);

      // Curved airfoil outboard stub wing supporting heavy missile pods
      const stubWingGeo = createParametricAirfoilGeometry(s, [
        { x: 1.66, zLe: -0.62, zTe: 0.92, y: 0.04, thick: 0.17, camber: 0.036 },
        { x: 2.38, zLe: -0.35, zTe: 0.86, y: 0.02, thick: 0.11, camber: 0.024 },
        { x: 2.86, zLe: -0.1, zTe: 0.76, y: -0.01, thick: 0.052, camber: 0.012 },
      ], 1.25);
      hullGroup.add(new THREE.Mesh(stubWingGeo, hullMat));

      // Underwing beveled ordnance pylons + cylindrical rocket pod tubes with nose cones
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.18, 1.05), darkFrameMat);
      pylon.position.set(s * 2.24, -0.08, 0.22);
      hullGroup.add(pylon);

      const podHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 1.56, 12), secondaryArmorMat);
      podHousing.rotation.x = Math.PI / 2;
      podHousing.position.set(s * 2.24, -0.22, 0.2);
      hullGroup.add(podHousing);

      const podCollar = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.02, 8, 14), trimSteelMat);
      podCollar.position.set(s * 2.24, -0.22, -0.56);
      hullGroup.add(podCollar);

      for (let m = -1; m <= 1; m++) {
        const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.22, 8), isRealisticFactory ? trimSteelMat : neonAccentMat);
        warhead.rotation.x = -Math.PI / 2;
        warhead.position.set(s * 2.24 + m * 0.1, -0.22 + (m === 0 ? 0.075 : -0.045), -0.66);
        hullGroup.add(warhead);
      }

      // Beveled swept twin vertical stabilizers (no raw boxes!)
      const tallTail = new THREE.Mesh(createSweptTailGeometry(-0.66, 0.62, 0.12, 0.88, 1.38, 0.095), secondaryArmorMat);
      tallTail.position.set(s * 1.44, 0.28, 1.05);
      hullGroup.add(tallTail);

      const tailLeCap = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.32, 0.09), radomeMat);
      tailLeCap.position.set(s * 1.44, 0.92, 0.64);
      tailLeCap.rotation.x = 0.56;
      hullGroup.add(tailLeCap);

      const tailStrobe = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.18, 0.045), neonAccentMat);
      tailStrobe.position.set(s * 1.44, 1.42, 1.72);
      hullGroup.add(tailStrobe);
    }

    // Center curved airfoil armored bridge wing connecting twin booms
    for (const s of [-1, 1] as const) {
      const bridgeWing = createParametricAirfoilGeometry(s, [
        { x: 0.01, zLe: -1.32, zTe: 0.62, y: 0.12, thick: 0.24, camber: 0.035 },
        { x: 0.72, zLe: -1.16, zTe: 0.58, y: 0.12, thick: 0.21, camber: 0.03 },
        { x: 1.32, zLe: -1.04, zTe: 0.56, y: 0.1, thick: 0.19, camber: 0.025 },
      ], 1.15);
      hullGroup.add(new THREE.Mesh(bridgeWing, secondaryArmorMat));
    }

    // Sculpted center cockpit fuselage pod
    const centerPod = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -1.78, y: 0.16, rx: 0.28, ry: 0.18, bevelPow: 0.78 },
        { z: -0.78, y: 0.24, rx: 0.52, ry: 0.29, bottomFlat: 0.68, bevelPow: 0.64 },
        { z: 0.48, y: 0.2, rx: 0.48, ry: 0.24, bottomFlat: 0.7, bevelPow: 0.68 },
        { z: 1.02, y: 0.14, rx: 0.26, ry: 0.15, bevelPow: 0.85 },
      ], 14),
      hullMat
    );
    hullGroup.add(centerPod);

    addDorsalVentPorts(
      hullGroup,
      [
        { x: -1.44, y: 0.42, z: -0.25, r: 0.075 },
        { x: 1.44, y: 0.42, z: -0.25, r: 0.075 },
      ],
      trimSteelMat,
      radomeMat
    );

    // Beveled high horizontal T-tail stabilizer bar linking the two booms
    const tTailShape = new THREE.Shape();
    tTailShape.moveTo(-1.62, -0.32);
    tTailShape.lineTo(1.62, -0.32);
    tTailShape.lineTo(1.48, 0.36);
    tTailShape.lineTo(-1.48, 0.36);
    tTailShape.closePath();
    const tTailGeo = new THREE.ExtrudeGeometry(tTailShape, {
      depth: 0.075,
      bevelEnabled: true,
      bevelThickness: 0.024,
      bevelSize: 0.022,
      bevelSegments: 2,
    });
    tTailGeo.rotateX(Math.PI / 2);
    applyBoxUvScale(tTailGeo, 0.52);
    const tailCrossbar = new THREE.Mesh(tTailGeo, hullMat);
    tailCrossbar.position.set(0, 1.56, 1.32);
    hullGroup.add(tailCrossbar);

    const crossbarLe = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.055, 0.08), radomeMat);
    crossbarLe.position.set(0, 1.52, 0.96);
    hullGroup.add(crossbarLe);

    cockpitOffsetY = 0.44;
    cockpitOffsetZ = -0.64;
  } else if (jetId === 'chrono') {
    // ── Realistic AX-0 Chrono Experimental Gyroscopic Supersonic Research Jet (Fallback if chrono.glb is absent) ──
    const lance = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -2.45, y: 0.08, rx: 0.16, ry: 0.14, bevelPow: 0.8 },
        { z: -1.45, y: 0.12, rx: 0.36, ry: 0.28, topPinch: 0.35, bottomFlat: 0.62, bevelPow: 0.68 },
        { z: -0.15, y: 0.13, rx: 0.48, ry: 0.34, bottomFlat: 0.58, bevelPow: 0.68 },
        { z: 1.25, y: 0.11, rx: 0.38, ry: 0.26, bevelPow: 0.78 },
        { z: 1.92, y: 0.09, rx: 0.22, ry: 0.18, bevelPow: 0.86 },
      ], 16),
      hullMat
    );
    hullGroup.add(lance);

    addNoseRadomeAssembly(hullGroup, {
      x: 0,
      y: 0.08,
      zBase: -2.45,
      radius: 0.16,
      length: 0.96,
      scaleY: 0.86,
      pitotLen: 0.48,
      radomeMat,
      collarMat: trimSteelMat,
    });

    // Forward beveled supersonic canards + dorsal avionics spine
    for (const s of [-1, 1] as const) {
      const canardGeo = createParametricAirfoilGeometry(s, [
        { x: 0.32, zLe: -1.55, zTe: -0.78, y: 0.09, thick: 0.1, camber: 0.015 },
        { x: 1.02, zLe: -1.12, zTe: -0.68, y: 0.06, thick: 0.05, camber: 0.01 },
      ], 1.1);
      hullGroup.add(new THREE.Mesh(canardGeo, secondaryArmorMat));
    }

    const spine = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -0.15, y: 0.38, rx: 0.18, ry: 0.12, bevelPow: 0.74 },
        { z: 0.85, y: 0.34, rx: 0.19, ry: 0.11, bevelPow: 0.74 },
        { z: 1.62, y: 0.2, rx: 0.12, ry: 0.07, bevelPow: 0.85 },
      ], 10),
      secondaryArmorMat
    );
    hullGroup.add(spine);

    // Sculpted airfoil tri-foil stabilizer fins around the gyro housing
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
      const fin = new THREE.Mesh(createSweptTailGeometry(-0.72, 0.56, 0.08, 0.74, 0.92, 0.052), trimSteelMat);
      fin.position.set(Math.cos(a) * 1.48, Math.sin(a) * 1.12 + 0.1, 0.42);
      fin.rotation.z = a - Math.PI / 2;
      hullGroup.add(fin);

      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.62), darkFrameMat);
      pylon.position.set(Math.cos(a) * 1.02, Math.sin(a) * 0.76 + 0.1, 0.35);
      pylon.rotation.z = a - Math.PI / 2;
      hullGroup.add(pylon);
    }

    // Machined metallic outer gyroscopic ring with recessed emissive stator slit (animated)
    accentRing = new THREE.Mesh(new THREE.TorusGeometry(1.74, 0.095, 10, 40), isRealisticFactory ? secondaryArmorMat : neonAccentMat);
    accentRing.position.set(0, 0.1, 0.25);
    const outerSlit = new THREE.Mesh(new THREE.TorusGeometry(1.74, 0.022, 6, 40), neonAccentMat);
    accentRing.add(outerSlit);
    group.add(accentRing);

    const armorArc = new THREE.Mesh(new THREE.TorusGeometry(1.88, 0.095, 8, 28, Math.PI * 1.42), trimSteelMat);
    armorArc.position.set(0, 0.1, 0.25);
    armorArc.rotation.z = -Math.PI * 0.2;
    hullGroup.add(armorArc);

    // Secondary orthogonal inner machined gimbal ring with subtle cyan field slit
    secondaryRing = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.055, 8, 32), isRealisticFactory ? heatBluedMat : cyberCyanMat);
    secondaryRing.position.set(0, 0.1, 0.15);
    secondaryRing.rotation.y = Math.PI / 2;
    const innerSlit = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.016, 6, 32), cyberCyanMat);
    secondaryRing.add(innerSlit);
    group.add(secondaryRing);

    cockpitOffsetY = 0.36;
    cockpitOffsetZ = -0.78;
  } else if (jetId === 'cyber_kitsune') {
    // ── Realistic KX-4 Kitsune Forward-Swept Blade Interceptor (Fallback if cyber_kitsune.glb is absent) ──
    const waist = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -2.18, y: 0.07, rx: 0.18, ry: 0.14, bevelPow: 0.8 },
        { z: -0.95, y: 0.14, rx: 0.42, ry: 0.27, topPinch: 0.4, bottomFlat: 0.65, bevelPow: 0.68 },
        { z: 0.2, y: 0.14, rx: 0.32, ry: 0.23, bottomFlat: 0.6, bevelPow: 0.72 },
        { z: 1.24, y: 0.14, rx: 0.46, ry: 0.28, bevelPow: 0.72 },
      ], 14),
      hullMat
    );
    hullGroup.add(waist);

    addNoseRadomeAssembly(hullGroup, {
      x: 0,
      y: 0.07,
      zBase: -2.18,
      radius: 0.18,
      length: 0.78,
      scaleY: 0.76,
      pitotLen: 0.34,
      radomeMat,
      collarMat: trimSteelMat,
    });

    for (const s of [-1, 1] as const) {
      // Curved forward-swept airfoil blade wings (like Su-47 Berkut stealth prototype)
      const bladeGeo = createParametricAirfoilGeometry(s, [
        { x: 0.34, zLe: -0.42, zTe: 0.74, y: 0.06, thick: 0.16, camber: 0.036 },
        { x: 0.98, zLe: -0.68, zTe: 0.16, y: 0.08, thick: 0.12, camber: 0.028 },
        { x: 1.76, zLe: -1.04, zTe: -0.42, y: 0.11, thick: 0.078, camber: 0.018 },
        { x: 2.38, zLe: -1.28, zTe: -0.84, y: 0.14, thick: 0.036, camber: 0.008 },
      ], 1.5);
      hullGroup.add(new THREE.Mesh(bladeGeo, hullMat));

      // Matte RAM forward-swept leading edge strip
      const bladeLe = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.038, 2.25), radomeMat);
      bladeLe.position.set(s * 1.32, 0.1, -0.86);
      bladeLe.rotation.y = s * 1.18;
      hullGroup.add(bladeLe);

      // Cheek intake nacelle
      const intake = new THREE.Mesh(
        createLoftedHullGeometry([
          { z: -0.95, x: s * 0.48, y: 0.08, rx: 0.13, ry: 0.12, bevelPow: 0.65 },
          { z: 0.15, x: s * 0.52, y: 0.09, rx: 0.19, ry: 0.17, bevelPow: 0.64 },
          { z: 1.15, x: s * 0.44, y: 0.09, rx: 0.22, ry: 0.18, bevelPow: 0.76 },
        ], 10),
        secondaryArmorMat
      );
      hullGroup.add(intake);
      const throat = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.08), radomeMat);
      throat.position.set(s * 0.48, 0.08, -0.94);
      hullGroup.add(throat);

      // Tall beveled swept fox-ear dorsal sensor fins
      const ear = new THREE.Mesh(createSweptTailGeometry(-0.46, 0.44, 0.18, 0.58, 1.18, 0.058), secondaryArmorMat);
      ear.position.set(s * 0.44, 0.24, 0.25);
      ear.rotation.z = s * -0.4;
      hullGroup.add(ear);

      const earStrobe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, 0.04), neonAccentMat);
      earStrobe.position.set(s * 0.76, 1.05, 0.62);
      earStrobe.rotation.z = s * -0.4;
      hullGroup.add(earStrobe);
    }

    // SIGNATURE: 9 sculpted beveled titanium/carbon fan-tail thrust-vectoring vanes
    for (let t = 0; t < 9; t++) {
      const frac = (t - 4) / 4;
      const tailLen = 1.68 - Math.abs(frac) * 0.42;
      const vane = new THREE.Mesh(
        createSweptTailGeometry(-0.18, 0.16, 0.14, 0.34, tailLen, 0.036),
        t % 2 === 0 ? secondaryArmorMat : trimSteelMat
      );
      vane.position.set(frac * 0.62, 0.22 + (1 - Math.abs(frac)) * 0.26, 0.92);
      vane.rotation.x = Math.PI * 0.46 - (1 - Math.abs(frac)) * 0.14;
      vane.rotation.z = frac * -0.48;
      hullGroup.add(vane);

      // Thin thermal-vent accent tip on alternating feathers
      if (t % 2 === 0) {
        const tipGlow = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.025, 0.28), neonAccentMat);
        tipGlow.position.set(frac * 1.18, 0.46 + (1 - Math.abs(frac)) * 0.36, 1.92 - Math.abs(frac) * 0.26);
        tipGlow.rotation.y = frac * -0.5;
        hullGroup.add(tipGlow);
      }
    }

    if (!isRealisticFactory) {
      accentRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.036, 8, 28), neonAccentMat);
      accentRing.position.set(0, 0.14, 0.72);
      group.add(accentRing);
    }
    cockpitOffsetY = 0.33;
    cockpitOffsetZ = -0.84;
  } else if (jetId === 'ronin_x') {
    // ── Realistic RN-88 Ronin Asymmetrical Heavy Railgun Gunship (Fallback if ronin_x.glb is absent) ──
    cockpitOffsetX = -0.78;
    cockpitOffsetY = 0.4;
    cockpitOffsetZ = -0.42;

    // Sculpted lofted left-shifted cockpit fuselage pod
    const leftHull = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -2.02, x: -0.78, y: 0.1, rx: 0.24, ry: 0.18, bevelPow: 0.76 },
        { z: -0.95, x: -0.78, y: 0.14, rx: 0.56, ry: 0.34, bottomFlat: 0.65, bevelPow: 0.6 },
        { z: 0.58, x: -0.78, y: 0.14, rx: 0.62, ry: 0.34, bottomFlat: 0.65, bevelPow: 0.6 },
        { z: 1.54, x: -0.78, y: 0.11, rx: 0.48, ry: 0.26, bevelPow: 0.74 },
      ], 14),
      hullMat
    );
    hullGroup.add(leftHull);

    addNoseRadomeAssembly(hullGroup, {
      x: -0.78,
      y: 0.1,
      zBase: -2.02,
      radius: 0.23,
      length: 0.92,
      scaleY: 0.74,
      pitotLen: 0.36,
      radomeMat,
      collarMat: trimSteelMat,
    });

    // Curved airfoil port counterbalance wing + beveled canted winglet + hardpoint rail
    const portWingGeo = createParametricAirfoilGeometry(-1, [
      { x: 1.12, zLe: -0.82, zTe: 1.18, y: 0.08, thick: 0.18, camber: 0.038 },
      { x: 1.98, zLe: -0.26, zTe: 1.12, y: 0.09, thick: 0.11, camber: 0.025 },
      { x: 2.54, zLe: 0.18, zTe: 1.06, y: 0.12, thick: 0.055, camber: 0.014 },
    ], 1.3);
    hullGroup.add(new THREE.Mesh(portWingGeo, hullMat));

    const portTail = new THREE.Mesh(createSweptTailGeometry(-0.48, 0.56, 0.12, 0.72, 0.96, 0.062), secondaryArmorMat);
    portTail.position.set(-2.46, 0.12, 0.68);
    portTail.rotation.z = 0.22;
    hullGroup.add(portTail);

    const portPylon = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.95), darkFrameMat);
    portPylon.position.set(-1.78, -0.06, 0.45);
    hullGroup.add(portPylon);

    // Heavy machined structural truss cross-bridge anchoring the right railgun
    const bridgeWing = createParametricAirfoilGeometry(1, [
      { x: -0.35, zLe: -0.72, zTe: 1.06, y: 0.1, thick: 0.2, camber: 0.02 },
      { x: 0.95, zLe: -0.72, zTe: 1.06, y: 0.1, thick: 0.22, camber: 0.02 },
    ], 1.1);
    hullGroup.add(new THREE.Mesh(bridgeWing, darkFrameMat));

    // COLOSSAL over-length right-side twin-rail electromagnetic Railgun (machined & heat-vented)
    const railUpper = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.2, 5.45), secondaryArmorMat);
    railUpper.position.set(1.28, 0.29, -0.78);
    hullGroup.add(railUpper);
    const railLower = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.2, 5.45), secondaryArmorMat);
    railLower.position.set(1.28, -0.09, -0.78);
    hullGroup.add(railLower);

    // Rear power capacitor pack housing
    const capPack = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: 0.25, x: 1.28, y: 0.1, rx: 0.46, ry: 0.36, bevelPow: 0.62 },
        { z: 1.52, x: 1.28, y: 0.1, rx: 0.48, ry: 0.38, bevelPow: 0.68 },
      ], 12),
      hullMat
    );
    hullGroup.add(capPack);

    // Recessed glowing rail accelerator channel (slim, high-energy core instead of chunky box)
    const railCore = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 5.15), neonAccentMat);
    railCore.position.set(1.28, 0.1, -0.72);
    hullGroup.add(railCore);

    // 6 machined induction accelerator coils + muzzle recoil clamp
    for (let c = 0; c < 6; c++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.048, 8, 16), c % 2 === 0 ? trimSteelMat : heatBluedMat);
      coil.position.set(1.28, 0.1, -3.05 + c * 0.72);
      hullGroup.add(coil);
    }
    const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.56, 0.32), heatBluedMat);
    muzzleBrake.position.set(1.28, 0.1, -3.48);
    hullGroup.add(muzzleBrake);

    if (!isRealisticFactory) {
      accentRing = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.036, 6, 20), neonAccentMat);
      accentRing.position.set(-0.78, 0.12, 0.95);
      group.add(accentRing);
    }
  } else if (jetId === 'netrunner') {
    // ── Realistic NR-0 Netrunner Quad-Foil EW Interceptor (Fallback if netrunner.glb is absent) ──
    const corePod = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -1.85, y: 0.12, rx: 0.24, ry: 0.18, bevelPow: 0.76 },
        { z: -0.78, y: 0.16, rx: 0.56, ry: 0.38, bottomFlat: 0.6, bevelPow: 0.64 },
        { z: 0.42, y: 0.16, rx: 0.58, ry: 0.38, bottomFlat: 0.6, bevelPow: 0.64 },
        { z: 1.48, y: 0.12, rx: 0.36, ry: 0.24, bevelPow: 0.8 },
      ], 14),
      hullMat
    );
    hullGroup.add(corePod);

    addNoseRadomeAssembly(hullGroup, {
      x: 0,
      y: 0.12,
      zBase: -1.85,
      radius: 0.23,
      length: 0.72,
      scaleY: 0.8,
      pitotLen: 0.32,
      radomeMat,
      collarMat: trimSteelMat,
    });

    // Armored optical targeting visor ring on prow
    const visorRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.042, 8, 12), isRealisticFactory ? trimSteelMat : neonAccentMat);
    visorRing.position.set(0, 0.13, -1.35);
    hullGroup.add(visorRing);

    // 4 sculpted beveled curved X-foil wings with EW jamming relay nacelles
    for (const sx of [-1, 1] as const) {
      for (const sy of [-1, 1] as const) {
        const xWingGeo = createParametricAirfoilGeometry(sx, [
          { x: 0.38, zLe: -0.52, zTe: 0.68, y: 0.12 + sy * 0.22, thick: 0.13, camber: 0.024 },
          { x: 1.38, zLe: -0.34, zTe: 0.54, y: 0.12 + sy * 0.68, thick: 0.088, camber: 0.018 },
          { x: 2.38, zLe: -0.18, zTe: 0.38, y: 0.12 + sy * 1.16, thick: 0.048, camber: 0.01 },
        ], 1.45);
        hullGroup.add(new THREE.Mesh(xWingGeo, sy > 0 ? hullMat : secondaryArmorMat));

        const leStrip = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.036, 0.06), radomeMat);
        leStrip.position.set(sx * 1.42, 0.13 + sy * 0.7, -0.34);
        leStrip.rotation.z = sx * sy * 0.44;
        leStrip.rotation.y = sx * -0.16;
        hullGroup.add(leStrip);

        // Machined podded electronic-warfare relay nacelle (no cartoon octahedrons!)
        const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.18, 12), secondaryArmorMat);
        pod.rotation.x = Math.PI / 2;
        pod.position.set(sx * 2.38, 0.12 + sy * 1.16, 0.04);
        hullGroup.add(pod);

        const podCollar = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.02, 8, 14), trimSteelMat);
        podCollar.position.set(sx * 2.38, 0.12 + sy * 1.16, -0.45);
        hullGroup.add(podCollar);

        const probe = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.032, 0.52, 8), trimSteelMat);
        probe.rotation.x = Math.PI / 2;
        probe.position.set(sx * 2.38, 0.12 + sy * 1.16, -0.82);
        hullGroup.add(probe);

        const emitterTip = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), cyberCyanMat);
        emitterTip.position.set(sx * 2.38, 0.12 + sy * 1.16, -1.08);
        hullGroup.add(emitterTip);
      }
    }

    // Twin machined aft gyro data rings with subtle field slit
    accentRing = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.06, 6, 8), isRealisticFactory ? secondaryArmorMat : neonAccentMat);
    accentRing.position.set(0, 0.12, 0.78);
    const dataSlit = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.016, 4, 8), neonAccentMat);
    accentRing.add(dataSlit);
    group.add(accentRing);

    secondaryRing = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.042, 6, 8), isRealisticFactory ? trimSteelMat : cyberCyanMat);
    secondaryRing.position.set(0, 0.12, 0.98);
    group.add(secondaryRing);

    cockpitOffsetY = 0.44;
    cockpitOffsetZ = -0.38;
  } else {
    // ── Realistic SG-9 Shogun Heavy Armored Samurai Catamaran (Fallback if shogun_mk9.glb is absent) ──
    for (const s of [-1, 1] as const) {
      // Sculpted lofted twin armored catamaran prows
      const prow = new THREE.Mesh(
        createLoftedHullGeometry([
          { z: -2.02, x: s * 0.98, y: 0.08, rx: 0.34, ry: 0.24, bevelPow: 0.68 },
          { z: -0.92, x: s * 0.98, y: 0.1, rx: 0.52, ry: 0.32, bottomFlat: 0.7, bevelPow: 0.58 },
          { z: 0.62, x: s * 0.98, y: 0.11, rx: 0.56, ry: 0.32, bottomFlat: 0.7, bevelPow: 0.58 },
          { z: 1.56, x: s * 0.98, y: 0.09, rx: 0.44, ry: 0.26, bevelPow: 0.74 },
        ], 14),
        hullMat
      );
      hullGroup.add(prow);

      // Matte composite ramming prow nose wedge + bronze collar
      addNoseRadomeAssembly(hullGroup, {
        x: s * 0.98,
        y: 0.08,
        zBase: -2.02,
        radius: 0.32,
        length: 0.92,
        scaleY: 0.68,
        pitotLen: 0.26,
        radomeMat,
        collarMat: trimSteelMat,
      });

      // Layered curved airfoil armored lamellar shoulder pauldrons
      const upperPauldron = createParametricAirfoilGeometry(s, [
        { x: 1.24, zLe: -0.92, zTe: 1.24, y: 0.28, thick: 0.18, camber: 0.032 },
        { x: 2.08, zLe: -0.56, zTe: 1.18, y: 0.18, thick: 0.12, camber: 0.024 },
        { x: 2.58, zLe: -0.24, zTe: 1.06, y: 0.06, thick: 0.062, camber: 0.012 },
      ], 1.35);
      hullGroup.add(new THREE.Mesh(upperPauldron, secondaryArmorMat));

      const lowerPlate = createParametricAirfoilGeometry(s, [
        { x: 1.48, zLe: -0.68, zTe: 1.16, y: 0.04, thick: 0.14, camber: 0.02 },
        { x: 2.52, zLe: -0.28, zTe: 1.08, y: -0.1, thick: 0.08, camber: 0.015 },
        { x: 2.98, zLe: 0.04, zTe: 0.96, y: -0.2, thick: 0.038, camber: 0.008 },
      ], 1.35);
      hullGroup.add(new THREE.Mesh(lowerPlate, hullMat));

      // Brushed bronze leading edge trim plates
      const pauldronTrim = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.055, 0.1), trimSteelMat);
      pauldronTrim.position.set(s * 1.98, 0.2, -0.58);
      pauldronTrim.rotation.y = s * -0.44;
      pauldronTrim.rotation.z = s * -0.14;
      hullGroup.add(pauldronTrim);

      // Towering sculpted beveled curved Kabuto crescent dorsal fins
      const horn = new THREE.Mesh(createSweptTailGeometry(-0.42, 0.36, 0.32, 0.72, 1.56, 0.068), isRealisticFactory ? trimSteelMat : neonAccentMat);
      horn.position.set(s * 0.74, 0.36, -0.18);
      horn.rotation.z = s * -0.54;
      horn.rotation.x = 0.18;
      hullGroup.add(horn);

      const hornAccent = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.32, 0.05), neonAccentMat);
      hornAccent.position.set(s * 1.36, 1.48, 0.34);
      hornAccent.rotation.z = s * -0.54;
      hullGroup.add(hornAccent);
    }

    // Center sculpted command bridge deck + cooling vents
    const centerDeck = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -1.48, y: 0.2, rx: 0.56, ry: 0.24, bottomFlat: 0.74, bevelPow: 0.64 },
        { z: -0.12, y: 0.26, rx: 0.86, ry: 0.34, bottomFlat: 0.76, bevelPow: 0.6 },
        { z: 1.18, y: 0.22, rx: 0.76, ry: 0.28, bottomFlat: 0.76, bevelPow: 0.66 },
      ], 14),
      secondaryArmorMat
    );
    hullGroup.add(centerDeck);

    addDorsalVentPorts(
      hullGroup,
      [
        { x: -0.44, y: 0.56, z: 0.62, r: 0.075 },
        { x: 0.44, y: 0.56, z: 0.62, r: 0.075 },
      ],
      trimSteelMat,
      radomeMat
    );

    // Wide rear armored dragon-gate halo with thin brushed-gold recessed slit
    accentRing = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.088, 10, 36), isRealisticFactory ? secondaryArmorMat : neonAccentMat);
    accentRing.position.set(0, 0.3, 0.92);
    const gateSlit = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.022, 6, 36), isRealisticFactory ? trimSteelMat : neonAccentMat);
    accentRing.add(gateSlit);
    group.add(accentRing);

    secondaryRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.045, 6, 8), trimSteelMat);
    secondaryRing.position.set(0, 0.3, 1.05);
    group.add(secondaryRing);

    cockpitOffsetY = 0.52;
    cockpitOffsetZ = -0.34;
  }

  // 2. Shared Reflective Cockpit Canopy (inside hullGroup so GLB swaps cleanly replace the whole airframe)
  const cockpitParent = hullGroup;
  const cockpitTub = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.2, 1.16), cockpitInteriorMat);
  cockpitTub.position.set(cockpitOffsetX, cockpitOffsetY - 0.05, cockpitOffsetZ);
  cockpitParent.add(cockpitTub);

  // Detailed ejection seat headrest + angled HUD combiner pane on all jets
  const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.12), darkFrameMat);
  headrest.position.set(cockpitOffsetX, cockpitOffsetY + 0.12, cockpitOffsetZ + 0.34);
  headrest.rotation.x = -0.18;
  cockpitParent.add(headrest);

  const hudPane = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.14), cockpitHudMat);
  hudPane.position.set(cockpitOffsetX, cockpitOffsetY + 0.15, cockpitOffsetZ - 0.26);
  hudPane.rotation.x = -0.42;
  cockpitParent.add(hudPane);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 10), trimSteelMat);
  helmet.position.set(cockpitOffsetX, cockpitOffsetY + 0.14, cockpitOffsetZ + 0.16);
  cockpitParent.add(helmet);

  const canopyGeo = new THREE.SphereGeometry(0.4, 24, 16);
  canopyGeo.scale(0.84, 0.62, jetId === 'phantom' ? 1.95 : 2.2);
  const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
  canopyMesh.position.set(cockpitOffsetX, cockpitOffsetY + 0.04, cockpitOffsetZ);
  cockpitParent.add(canopyMesh);

  const visorArch = new THREE.Mesh(
    new THREE.TorusGeometry(0.365, 0.028, 8, 16, Math.PI),
    trimSteelMat
  );
  visorArch.position.set(cockpitOffsetX, cockpitOffsetY + 0.02, cockpitOffsetZ - 0.14);
  visorArch.rotation.x = -0.32;
  cockpitParent.add(visorArch);

  const aftArch = new THREE.Mesh(
    new THREE.TorusGeometry(0.33, 0.025, 8, 16, Math.PI),
    darkFrameMat
  );
  aftArch.position.set(cockpitOffsetX, cockpitOffsetY + 0.02, cockpitOffsetZ + 0.36);
  aftArch.rotation.x = 0.28;
  cockpitParent.add(aftArch);

  const canopySpine = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.055, 1.25), darkFrameMat);
  canopySpine.position.set(cockpitOffsetX, cockpitOffsetY + 0.21, cockpitOffsetZ + 0.04);
  cockpitParent.add(canopySpine);


  // Wingtip Pylons, Tail Stabilizers, Aerospace Nav Lights & Ionized Micro-Thrusters
  // Keep clean realistic silhouettes on factory jets (no cartoonish glowing neon wing stripes)
  const hasGenericFins = false;
  const hasWingPods = !isRealisticFactory && (jetId === 'phantom' || jetId === 'cyber_kitsune' || jetId === 'shogun_mk9');
  const hasWingStripes = !isRealisticFactory && jetId === 'phantom';
  const hasSpineTrim = !isRealisticFactory && jetId === 'valkyrie';

  for (const side of [-1, 1]) {
    if (hasGenericFins) {
      const finShape = new THREE.Shape();
      finShape.moveTo(0, 0);
      finShape.lineTo(0.88, -0.35);
      finShape.lineTo(0.98, 0.56);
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
      fin.rotation.z = side * -0.24;
      group.add(fin);

      // Fin edge beacon slit
      const finGlow = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.42, 0.05), neonAccentMat);
      finGlow.position.set(side * (wingSpan * 0.98), 0.58, 0.85);
      finGlow.rotation.z = side * -0.24;
      group.add(finGlow);
    }

    if (hasWingPods) {
      const podX =
        jetId === 'phantom'
          ? side * (wingSpan * 0.92)
          : jetId === 'shogun_mk9'
          ? side * 2.05
          : side * (wingSpan * 0.96);
      const podZ = jetId === 'phantom' ? 0.55 : jetId === 'shogun_mk9' ? 0.15 : 0.25;
      const podY = jetId === 'phantom' ? -0.02 : 0.02;

      const wingPod = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.05, 12), darkFrameMat);
      wingPod.rotation.x = Math.PI / 2;
      wingPod.position.set(podX, podY, podZ);
      group.add(wingPod);

      const podCollar = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.018, 6, 14), trimSteelMat);
      podCollar.position.set(podX, podY, podZ - 0.36);
      group.add(podCollar);

      const wingTipLed = new THREE.Mesh(
        new THREE.SphereGeometry(0.068, 10, 10),
        side < 0 ? navPortMat : navStbdMat
      );
      wingTipLed.position.set(podX, podY, podZ - 0.55);
      group.add(wingTipLed);

      const wingThrusterRing = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 8, 14), nozzleMetalMat);
      wingThrusterRing.position.set(podX, podY, podZ + 0.54);
      group.add(wingThrusterRing);

      const wingThrusterCore = new THREE.Mesh(
        new THREE.CircleGeometry(0.075, 12),
        nozzleInnerGlowMat
      );
      wingThrusterCore.position.set(podX, podY, podZ + 0.545);
      group.add(wingThrusterCore);

      const wingThrusterConeGeo = new THREE.ConeGeometry(0.09, 0.85, 12, 1, true);
      wingThrusterConeGeo.rotateX(Math.PI / 2);
      wingThrusterConeGeo.translate(0, 0, 0.42);
      const wingThrusterPlume = new THREE.Mesh(
        wingThrusterConeGeo,
        createExhaustPlumeMaterial(effectiveTrailHex, { opacity: 0.72, coreBoost: 1.15, speed: 32.0 })
      );
      wingThrusterPlume.position.set(podX, podY, podZ + 0.55);
      group.add(wingThrusterPlume);
    } else {
      // Minimal aerospace nav strobe for silhouettes that supply their own wingtips/booms/ring
      const navX =
        jetId === 'vanguard'
          ? side * 2.66
          : jetId === 'chrono'
          ? side * 2.15
          : jetId === 'netrunner'
          ? side * 2.38
          : jetId === 'ronin_x'
          ? side < 0
            ? -1.45
            : 1.72
          : side * 1.98;
      const navZ =
        jetId === 'vanguard'
          ? 1.22
          : jetId === 'chrono'
          ? 0.05
          : jetId === 'netrunner'
          ? -0.35
          : jetId === 'ronin_x'
          ? side < 0
            ? 0.28
            : -0.95
          : -0.4;
      const wingTipLed = new THREE.Mesh(
        new THREE.SphereGeometry(jetId === 'vanguard' ? 0.055 : 0.075, 10, 10),
        side < 0 ? navPortMat : navStbdMat
      );
      wingTipLed.position.set(navX, jetId === 'vanguard' ? 0.0 : 0.08, navZ);
      group.add(wingTipLed);
    }

    if (skin.aeroKit && jetId !== 'chrono' && jetId !== 'netrunner') {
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

    if (hasWingStripes) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 1.65), neonAccentMat);
      strip.position.set(side * (jetId === 'phantom' ? 1.55 : 1.18), 0.19, jetId === 'phantom' ? 0.32 : 0.25);
      strip.rotation.y = side * (jetId === 'phantom' ? -0.62 : 0.44);
      group.add(strip);
    }

    if (hasSpineTrim) {
      const spineTrim = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 1.5), neonAccentMat);
      spineTrim.position.set(side * 0.34, 0.37, 0.35);
      group.add(spineTrim);
    }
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

  const leftCannonX =
    jetId === 'ronin_x'
      ? -1.16
      : jetId === 'valkyrie'
      ? -1.55
      : jetId === 'shogun_mk9'
      ? -1.18
      : jetId === 'chrono'
      ? -0.92
      : -0.62;
  const rightCannonX =
    jetId === 'ronin_x'
      ? 0.48
      : jetId === 'valkyrie'
      ? 1.55
      : jetId === 'shogun_mk9'
      ? 1.18
      : jetId === 'chrono'
      ? 0.92
      : 0.62;
  const leftC = buildCannon(leftCannonX);
  const rightC = buildCannon(rightCannonX);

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

    // Segmented vectoring nozzle petals around rim (12 overlapping heat-blued feathers on all realistic factory jets)
    const petalCount = isRealisticFactory ? 12 : 8;
    for (let p = 0; p < petalCount; p++) {
      const a = (p / petalCount) * Math.PI * 2;
      const isOuter = p % 2 === 0;
      const petalR = isRealisticFactory ? (isOuter ? 0.275 : 0.245) : 0.26;
      const petal = new THREE.Mesh(
        new THREE.BoxGeometry(isRealisticFactory ? 0.072 : 0.085, 0.028, isRealisticFactory ? 0.34 : 0.24),
        isRealisticFactory ? heatBluedMat : trimSteelMat
      );
      petal.position.set(xPos + Math.cos(a) * petalR, 0.08 + Math.sin(a) * petalR, isRealisticFactory ? 2.0 : 1.98);
      petal.rotation.z = a + Math.PI / 2;
      petal.rotation.x = isRealisticFactory ? 0.19 : 0.14;
      group.add(petal);
    }

    // Recessed glowing afterburner turbine disc + inner ceramic flame-holder ring
    const coreDisc = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), nozzleInnerGlowMat);
    coreDisc.position.set(xPos, 0.08, 1.72);
    group.add(coreDisc);

    if (isRealisticFactory) {
      const flameHolder = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.018, 6, 16), darkFrameMat);
      flameHolder.position.set(xPos, 0.08, 1.75);
      group.add(flameHolder);
    }

    // Subtle nozzle rim lip (avoid thick neon ring on realistic factory jets)
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.215, isRealisticFactory ? 0.014 : 0.022, 8, 20),
      isRealisticFactory ? heatBluedMat : cyberCyanMat
    );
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

  const thrusterOffsetX =
    jetId === 'shogun_mk9'
      ? 1.05
      : jetId === 'valkyrie'
      ? 1.52
      : jetId === 'ronin_x'
      ? 0.62
      : jetId === 'phantom'
      ? 0.58
      : 0.44;
  const leftFlame = buildThruster(jetId === 'ronin_x' ? -0.78 : -thrusterOffsetX);
  const rightFlame = buildThruster(jetId === 'ronin_x' ? 0.62 : thrusterOffsetX);
  const leftAfterburnerTrail = buildAfterburnerTrail(jetId === 'ronin_x' ? -0.78 : -thrusterOffsetX);
  const rightAfterburnerTrail = buildAfterburnerTrail(jetId === 'ronin_x' ? 0.62 : thrusterOffsetX);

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

  // Merge static procedural hull children inside hullGroup so async GLB swap stays clean
  mergeStaticChildrenByMaterial(hullGroup, new Set<THREE.Object3D>());

  const dynamicPlayerParts = new Set<THREE.Object3D>([
    hullGroup,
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

  // Asynchronously replace fallback hull with public/models/<jetId>.glb when present
  attachGlbHullIfAvailable(group, hullGroup, jetId, disposeObjectTree);

  return {
    group,
    hullGroup,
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
      : kind === 'kamikaze'
      ? 1.18
      : kind === 'split_mini'
      ? 0.92
      : kind === 'shielded'
      ? 1.22
      : kind === 'sniper'
      ? 1.2
      : kind === 'mine_layer'
      ? 1.25
      : kind === 'splitter'
      ? 1.22
      : kind === 'bomber'
      ? 1.24
      : kind === 'gunship'
      ? 1.22
      : 1.12 + Math.min(0.32, (levelSeed - 1) * 0.016);

  const cacheKey =
    kind === 'dreadnought' ? (levelSeed >= 13 ? 'dreadnought_elite' : 'dreadnought') : kind;
  let cached = ENEMY_TEMPLATE_CACHE.get(cacheKey);
  if (!cached) {
    const raw = buildRawEnemyModel(kind, levelSeed);
    cached = buildEnemyTemplate(raw, cacheKey);
  }
  const rig = instantiateEnemyFromTemplate(cached, baseScale);
  if (kind === 'shielded') {
    const bubble = getEnemyShieldBubble();
    rig.group.add(bubble);
    rig.shieldBubble = bubble;
  }
  return rig;
}

function buildSpecialEnemyModel(kind: EnemyKind, scaleFactor: number): EnemyRig {
  const group = new THREE.Group();
  const hitMeshes: THREE.Mesh[] = [];
  const baseEmissives: THREE.Color[] = [];
  const baseEmissiveIntensities: number[] = [];

  const enemyTex = getEnemyHullTextures();
  const trimTex = getTrimMetalTextures();

  const reg = (m: THREE.Mesh) => {
    const mat = m.material as THREE.MeshStandardMaterial;
    hitMeshes.push(m);
    baseEmissives.push(mat.emissive.clone());
    baseEmissiveIntensities.push(mat.emissiveIntensity);
    return m;
  };

  const rimHex =
    kind === 'kamikaze'
      ? 0xff3b30
      : kind === 'shielded'
      ? 0x38bdf8
      : kind === 'sniper'
      ? 0xfacc15
      : kind === 'mine_layer'
      ? 0xf97316
      : 0xd946ef;
  const rimVec = new THREE.Color(rimHex);

  const attachRim = (mat: THREE.MeshStandardMaterial, power = 2.15, strength = 1.6) => {
    mat.customProgramCacheKey = () => `spec-rim-${rimHex.toString(16)}-${power}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = { value: rimVec };
      shader.uniforms.uRimPower = { value: power };
      shader.uniforms.uRimStrength = { value: strength };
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
totalEmissiveRadiance += uRimColor * pow(1.0 - _rimNdv, uRimPower) * uRimStrength;`
        );
    };
    return mat;
  };

  const makeHullMat = (color: number, emissive: number, ei = 0.85) =>
    attachRim(
      new THREE.MeshStandardMaterial({
        color,
        map: enemyTex.map,
        bumpMap: enemyTex.bumpMap,
        bumpScale: 0.075,
        roughnessMap: enemyTex.roughnessMap,
        emissive,
        emissiveMap: enemyTex.emissiveMap,
        emissiveIntensity: ei,
        metalness: 0.78,
        roughness: 0.44,
        envMapIntensity: 1.5,
      })
    );

  const makeTrimMat = (color = 0x2a3340) =>
    new THREE.MeshStandardMaterial({
      color,
      map: trimTex.map,
      bumpMap: trimTex.bumpMap,
      bumpScale: 0.05,
      roughnessMap: trimTex.roughnessMap,
      metalness: 0.86,
      roughness: 0.32,
      envMapIntensity: 1.65,
    });

  const makeAccentMat = (color: number, emissive: number, ei = 1.9) =>
    new THREE.MeshStandardMaterial({
      color,
      emissive,
      emissiveIntensity: ei,
      metalness: 0.25,
      roughness: 0.16,
    });

  const addM = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = reg(new THREE.Mesh(geo, mat));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.scale.set(sx, sy, sz);
    group.add(m);
    return m;
  };

  let coreMesh: THREE.Mesh;
  let haloZ = 1.85;
  let haloRadius = 1.5;

  if (kind === 'kamikaze') {
    // Crimson Dart Interceptor: aggressive arrowhead hull, forward-swept razor blades, ramming tusks & exposed warhead
    const hull = makeHullMat(0x5b121e, 0xff2244, 1.05);
    const trim = makeTrimMat(0x28171c);
    const accent = makeAccentMat(0xffd7ba, 0xff3b30, 2.15);

    addM(new THREE.ConeGeometry(0.76, 3.6, 4), hull, 0, 0, 0.2, Math.PI / 2, Math.PI / 4, 0, 1.1, 0.62, 1);
    addM(new THREE.BoxGeometry(1.1, 0.42, 2.1), hull, 0, 0.08, -0.55);
    addM(new THREE.BoxGeometry(0.24, 0.72, 1.45), trim, 0, 0.44, -0.82, -0.24, 0, 0);
    addM(new THREE.BoxGeometry(0.55, 0.24, 1.8), trim, 0, -0.22, -0.35);

    for (const side of [-1, 1]) {
      // Swept razor main wings
      addM(new THREE.BoxGeometry(1.65, 0.12, 0.85), hull, side * 1.12, -0.02, -0.55, 0, side * 0.46, side * -0.14);
      // Forward ramming scythe tusk
      addM(new THREE.ConeGeometry(0.18, 2.3, 4), trim, side * 0.88, -0.02, 0.95, Math.PI / 2, side * -0.12, 0);
      // Leading edge plasma strip
      addM(new THREE.BoxGeometry(1.68, 0.09, 0.14), accent, side * 1.1, 0.05, -0.18, 0, side * 0.46, side * -0.14);
      // Twin recessed thruster pods
      addM(new THREE.CylinderGeometry(0.26, 0.34, 1.1, 8), trim, side * 0.46, 0, -1.55, Math.PI / 2, 0, 0);
      addM(new THREE.CylinderGeometry(0.19, 0.12, 0.3, 8), accent, side * 0.46, 0, -2.1, Math.PI / 2, 0, 0);
    }

    // Glowing exposed nose warhead core
    addM(new THREE.TorusGeometry(0.52, 0.08, 6, 16), trim, 0, 0, 1.05);
    coreMesh = addM(new THREE.OctahedronGeometry(0.46, 0), accent, 0, 0, 1.48, 0, 0, 0, 0.9, 0.9, 1.35);
    haloZ = 1.95;
    haloRadius = 1.35;
  } else if (kind === 'shielded') {
    // Aegis Shield Frigate: tiered armored saucer, 4 emitter pylons, heavy side nacelles & projector domes
    const hull = makeHullMat(0x1f3a60, 0x0ea5e9, 0.82);
    const trim = makeTrimMat(0x1f2d3f);
    const accent = makeAccentMat(0xe0f2fe, 0x38bdf8, 1.95);

    addM(new THREE.CylinderGeometry(1.38, 1.72, 0.92, 8), hull, 0, 0, 0);
    addM(new THREE.CylinderGeometry(0.95, 1.25, 0.45, 8), trim, 0, 0.62, 0);
    addM(new THREE.CylinderGeometry(1.05, 0.72, 0.35, 8), trim, 0, -0.58, 0);
    addM(new THREE.TorusGeometry(1.52, 0.12, 6, 8), accent, 0, 0, 0, Math.PI / 2, 0, 0);

    // 4 radial shield emitter pylons with glowing capacitor rings
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const px = Math.cos(ang) * 1.48;
      const pz = Math.sin(ang) * 1.48;
      addM(new THREE.BoxGeometry(0.42, 0.85, 0.42), trim, px, 0.25, pz, 0, -ang, 0);
      addM(new THREE.SphereGeometry(0.24, 8, 8), accent, px, 0.78, pz);
    }

    for (const side of [-1, 1]) {
      // Heavy armored flank nacelles
      addM(new THREE.BoxGeometry(0.72, 0.78, 2.35), hull, side * 1.88, -0.05, -0.08);
      addM(new THREE.BoxGeometry(0.32, 0.34, 2.55), trim, side * 2.15, 0.15, -0.05);
      addM(new THREE.CylinderGeometry(0.28, 0.36, 0.55, 8), accent, side * 1.88, -0.05, -1.35, Math.PI / 2, 0, 0);
    }

    coreMesh = addM(new THREE.SphereGeometry(0.54, 12, 10), accent, 0, 0.08, 1.42);
    haloZ = 1.95;
    haloRadius = 2.0;
  } else if (kind === 'sniper') {
    // Rail-Valkyrie Marksman: sleek twin-rail electromagnetic rifle ship with cooling collars & optic dome
    const hull = makeHullMat(0x313646, 0xfacc15, 0.72);
    const trim = makeTrimMat(0x1e222b);
    const accent = makeAccentMat(0xfef08a, 0xfacc15, 2.1);

    addM(new THREE.BoxGeometry(0.95, 0.58, 3.2), hull, 0, 0, -0.2);
    addM(new THREE.ConeGeometry(0.58, 1.4, 4), trim, 0, 0.05, 1.75, Math.PI / 2, Math.PI / 4, 0, 0.9, 0.65, 1);
    addM(new THREE.SphereGeometry(0.36, 10, 8), accent, 0, 0.42, 0.25); // Dorsal targeting optic
    addM(new THREE.CylinderGeometry(0.42, 0.48, 0.2, 10), trim, 0, 0.28, 0.25);

    for (const side of [-1, 1]) {
      // Long twin electromagnetic railgun barrels
      addM(new THREE.BoxGeometry(0.24, 0.28, 4.7), trim, side * 0.62, 0.02, 0.85);
      addM(new THREE.BoxGeometry(0.11, 0.14, 4.85), accent, side * 0.62, 0.02, 0.92);
      // 4 accelerator cooling collars along each rail
      for (const cz of [0.1, 1.0, 1.9, 2.75]) {
        addM(new THREE.BoxGeometry(0.38, 0.42, 0.18), trim, side * 0.62, 0.02, cz);
      }
      // X-tail stabilizer wings
      addM(new THREE.BoxGeometry(1.55, 0.12, 0.92), hull, side * 1.25, 0.22, -0.82, 0, side * -0.25, side * 0.36);
      addM(new THREE.BoxGeometry(1.05, 0.1, 0.65), trim, side * 1.02, -0.34, -0.95, 0, side * -0.2, side * -0.45);
      // Thruster exhaust
      addM(new THREE.CylinderGeometry(0.22, 0.3, 0.85, 8), trim, side * 0.34, 0, -1.95, Math.PI / 2, 0, 0);
      addM(new THREE.CylinderGeometry(0.16, 0.1, 0.26, 8), accent, side * 0.34, 0, -2.4, Math.PI / 2, 0, 0);
    }

    coreMesh = addM(new THREE.OctahedronGeometry(0.42, 0), accent, 0, 0.02, 2.45);
    haloZ = 2.75;
    haloRadius = 1.2;
  } else if (kind === 'mine_layer') {
    // Heavy Foundry Minelayer: industrial catamaran barge with bridge deck, gantry rack & 3 suspended armed mines
    const hull = makeHullMat(0x5a2d0c, 0xf59e0b, 0.78);
    const trim = makeTrimMat(0x28211b);
    const accent = makeAccentMat(0xfde68a, 0xf97316, 2.0);

    // Central armored deck & command bridge
    addM(new THREE.BoxGeometry(3.4, 0.72, 2.3), hull, 0, 0.15, 0);
    addM(new THREE.BoxGeometry(1.9, 0.62, 1.35), trim, 0, 0.72, 0.22);
    addM(new THREE.BoxGeometry(1.55, 0.22, 0.18), accent, 0, 0.76, 0.92); // bridge viewport slit
    // Rear mine release gantry arches
    addM(new THREE.BoxGeometry(3.2, 0.26, 0.32), trim, 0, -0.35, -0.95);
    // 3 visible armed spherical proximity mines suspended below deck
    for (const mx of [-0.95, 0, 0.95]) {
      addM(new THREE.SphereGeometry(0.38, 10, 8), trim, mx, -0.62, -0.25);
      addM(new THREE.SphereGeometry(0.18, 6, 6), accent, mx, -0.62, 0.08);
    }

    for (const side of [-1, 1]) {
      // Heavy ribbed twin catamaran pontoons
      addM(new THREE.CylinderGeometry(0.52, 0.56, 3.1, 8), hull, side * 1.85, -0.15, 0, Math.PI / 2, 0, 0);
      addM(new THREE.BoxGeometry(0.68, 0.55, 0.32), trim, side * 1.85, -0.15, 1.55); // bow bumper
      addM(new THREE.BoxGeometry(0.62, 0.18, 2.4), accent, side * 1.85, 0.36, 0); // safety light strip
      // Dual dorsal hazard beacons
      addM(new THREE.BoxGeometry(0.36, 0.32, 0.36), accent, side * 1.25, 0.72, -0.55);
      // Heavy aft propulsion nozzle
      addM(new THREE.CylinderGeometry(0.36, 0.44, 0.65, 8), trim, side * 1.85, -0.15, -1.75, Math.PI / 2, 0, 0);
    }

    coreMesh = addM(new THREE.SphereGeometry(0.52, 10, 10), accent, 0, -0.02, 1.28);
    haloZ = 1.68;
    haloRadius = 1.95;
  } else if (kind === 'splitter') {
    // Twin-Core Symbiote Cruiser: unmistakable dual-lobe hull connected by glowing lime energy bridge
    const hull = makeHullMat(0x4a125a, 0xd946ef, 0.95);
    const trim = makeTrimMat(0x281834);
    const lime = makeAccentMat(0xd9f99d, 0xa3e635, 2.0);

    // Central breakable energy bridge linking the two future mini-fighters
    addM(new THREE.BoxGeometry(1.15, 0.28, 0.48), lime, 0, 0, 0.15);
    addM(new THREE.BoxGeometry(1.25, 0.18, 0.24), trim, 0, 0.22, -0.35);

    for (const side of [-1, 1]) {
      // Twin sculpted fuselage pods
      addM(new THREE.OctahedronGeometry(0.92, 1), hull, side * 1.05, 0, 0, 0, 0, 0, 0.85, 0.62, 1.48);
      // Dorsal spine crest
      addM(new THREE.BoxGeometry(0.26, 0.48, 1.65), trim, side * 1.05, 0.45, -0.25);
      // Swept mantis side blades
      addM(new THREE.BoxGeometry(1.05, 0.12, 0.72), hull, side * 1.88, 0.02, -0.05, 0, side * 0.35, side * -0.18);
      addM(new THREE.BoxGeometry(1.08, 0.09, 0.14), lime, side * 1.88, 0.08, 0.32, 0, side * 0.35, side * -0.18);
      // Forward mandible fangs
      addM(new THREE.ConeGeometry(0.18, 1.15, 4), trim, side * 0.82, -0.08, 1.52, Math.PI / 2, 0, 0);
      // Independent glowing bio-core on each lobe
      addM(new THREE.SphereGeometry(0.32, 8, 8), lime, side * 1.05, 0.08, 1.18);
      // Rear thruster pod
      addM(new THREE.CylinderGeometry(0.26, 0.34, 0.8, 8), trim, side * 1.05, 0, -1.45, Math.PI / 2, 0, 0);
    }

    coreMesh = addM(new THREE.BoxGeometry(1.05, 0.32, 0.56), lime, 0, 0, 0.72);
    haloZ = 1.75;
    haloRadius = 1.75;
  } else {
    // split_mini: nimble half-size mantis shard fighter mirroring one lobe of the splitter
    const hull = makeHullMat(0x5b1670, 0xe879f9, 1.0);
    const trim = makeTrimMat(0x281834);
    const lime = makeAccentMat(0xd9f99d, 0xa3e635, 2.1);

    addM(new THREE.OctahedronGeometry(0.84, 1), hull, 0, 0, 0, 0, 0, 0, 0.85, 0.62, 1.42);
    addM(new THREE.BoxGeometry(0.22, 0.42, 1.25), trim, 0, 0.36, -0.25);
    for (const side of [-1, 1]) {
      addM(new THREE.BoxGeometry(0.88, 0.1, 0.55), hull, side * 0.78, 0, -0.08, 0, side * 0.42, side * -0.18);
      addM(new THREE.BoxGeometry(0.88, 0.08, 0.12), lime, side * 0.78, 0.06, 0.22, 0, side * 0.42, side * -0.18);
    }
    addM(new THREE.CylinderGeometry(0.22, 0.28, 0.58, 8), trim, 0, 0, -1.18, Math.PI / 2, 0, 0);
    coreMesh = addM(new THREE.OctahedronGeometry(0.36, 0), lime, 0, 0, 0.98);
    haloZ = 1.35;
    haloRadius = 1.05;
  }

  const telegraphHalo = new THREE.Mesh(
    new THREE.RingGeometry(haloRadius * 0.72, haloRadius, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffaa22,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    })
  );
  telegraphHalo.position.set(0, 0, haloZ);
  telegraphHalo.visible = false;
  group.add(telegraphHalo);

  group.scale.setScalar(scaleFactor);
  return {
    group,
    hitMeshes,
    baseMaterials: [],
    coreMesh,
    telegraphHalo,
    baseEmissives,
    baseEmissiveIntensities,
    baseScale: scaleFactor,
  };
}

function buildRawEnemyModel(kind: EnemyKind, levelSeed = 1): EnemyRig {
  if (
    kind === 'kamikaze' ||
    kind === 'shielded' ||
    kind === 'sniper' ||
    kind === 'mine_layer' ||
    kind === 'splitter' ||
    kind === 'split_mini'
  ) {
    return buildSpecialEnemyModel(kind, 1.0);
  }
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

  // Dark weathered forged gunmetal/ironclad alloy with glowing crimson-orange etched seams
  // matching the armored biomechanical starfighter reference while staying sharply readable.
  const armorHex =
    kind === 'bomber'
      ? 0x6b2832
      : kind === 'gunship'
      ? 0x564642
      : kind === 'dreadnought' && levelSeed >= 13
      ? 0x6e5430
      : kind === 'dreadnought'
      ? 0x3b414c
      : 0x4b4e57;

  const seamGlowHex =
    kind === 'bomber'
      ? 0xff2e52
      : kind === 'gunship'
      ? 0xff5a1a
      : kind === 'dreadnought'
      ? 0xff4a18
      : 0xff3b18;

  // Shared single material instances per role so merge+cache combines all parts into ~6-8 draw calls!
  const sharedPrimaryArmorMat = attachEnemyRim(
    new THREE.MeshStandardMaterial({
      color: armorHex,
      map: enemyTex.map,
      bumpMap: enemyTex.bumpMap,
      bumpScale: 0.068,
      roughnessMap: enemyTex.roughnessMap,
      metalness: 0.78,
      roughness: 0.5,
      envMapIntensity: 1.55,
      emissive: seamGlowHex,
      emissiveMap: enemyTex.emissiveMap,
      emissiveIntensity: kind === 'dreadnought' ? 1.15 : 1.38,
    }),
    2.1
  );
  const sharedContrastSteelMat = attachEnemyRim(
    new THREE.MeshStandardMaterial({
      color: 0x7a8594,
      map: trimTex.map,
      bumpMap: trimTex.bumpMap,
      bumpScale: 0.042,
      roughnessMap: trimTex.roughnessMap,
      metalness: 0.88,
      roughness: 0.38,
      envMapIntensity: 1.65,
      emissive: seamGlowHex,
      emissiveIntensity: 0.14,
    }),
    2.25
  );
  const sharedDarkGunmetalMat = attachEnemyRim(
    new THREE.MeshStandardMaterial({
      color: 0x1d2129,
      bumpMap: trimTex.bumpMap,
      bumpScale: 0.032,
      metalness: 0.76,
      roughness: 0.48,
      envMapIntensity: 1.18,
      emissive: 0x260906,
      emissiveIntensity: 0.25,
    }),
    2.55
  );
  const sharedEnemyCanopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x100808,
    metalness: 0.22,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 2.2,
    emissive: kind === 'bomber' ? 0xff2e55 : 0xff5a1a,
    emissiveIntensity: 0.62,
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
    emissiveIntensity: 1.65,
    roughness: 0.16,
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
    emissiveIntensity: 1.95,
    roughness: 0.12,
    metalness: 0.08,
  });

  // Share thruster core, plume, and port glow materials within the enemy template
  const sharedThrusterCoreMat = new THREE.MeshBasicMaterial({ color: 0xffcf99, side: THREE.DoubleSide });
  const sharedPortGlowMat = new THREE.MeshBasicMaterial({
    color: kind === 'golden_drone' ? 0x38bdf8 : 0xff4518,
    transparent: true,
    opacity: 0.64,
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
      bumpScale: 0.036,
      roughnessMap: trimTex.roughnessMap,
      metalness: 0.96,
      roughness: 0.26,
      clearcoat: 0.62,
      envMapIntensity: 1.85,
      emissive: 0x784b06,
      emissiveIntensity: 0.28,
    });
    const whiteTrimMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.2,
      roughness: 0.2,
      metalness: 0.45,
    });
    const cyanCoreMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.75,
      roughness: 0.12,
      metalness: 0.15,
    });

    // Sculpted teardrop relic carapace
    const body = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -1.35, y: 0.02, rx: 0.22, ry: 0.18, bevelPow: 0.72 },
        { z: -0.55, y: 0.08, rx: 0.72, ry: 0.44, topPinch: 0.35, bevelPow: 0.62 },
        { z: 0.35, y: 0.1, rx: 0.88, ry: 0.5, topPinch: 0.3, bevelPow: 0.58 },
        { z: 1.02, y: 0.06, rx: 0.52, ry: 0.32, bevelPow: 0.7 },
      ], 12),
      goldHullMat
    );
    registerHit(body);
    group.add(body);

    // Split forward cradle jaws framing the glowing cyan core
    addSplitMandibleProw(group, {
      forwardDir: 1,
      zStart: 0.58,
      length: 0.92,
      spread: 0.42,
      width: 0.22,
      height: 0.24,
      yOffset: 0.05,
      armorMat: goldHullMat,
      innerMat: darkGunmetalMat(),
      glowMat: cyanCoreMat,
      registerHit,
    });

    // Dual angled halo arcs
    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.085, 8, 28), contrastSteelMat());
    haloRing.rotation.x = Math.PI / 2 - 0.14;
    registerHit(haloRing);
    group.add(haloRing);

    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.036, 8, 28), whiteTrimMat);
    glowRing.rotation.x = Math.PI / 2 - 0.14;
    glowRing.position.y = 0.05;
    group.add(glowRing);

    // Curved crescent winglet blades
    const finGeo = createCurvedBladeGeometry(
      [0.45, -0.5],
      [
        [1.45, -0.35, 2.22, 0.35],
        [1.92, 0.72, 1.08, 0.35],
        [0.45, 0.22],
      ],
      0.1,
      0.03
    );
    finGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(finGeo, goldHullMat);
      wing.scale.x = side;
      wing.rotation.z = side * 0.24;
      registerHit(wing);
      group.add(wing);

      const nacelle = new THREE.Mesh(
        createLoftedHullGeometry([
          { z: -0.95, x: side * 1.98, y: 0.08, rx: 0.14, ry: 0.14, bevelPow: 0.8 },
          { z: -0.1, x: side * 2.02, y: 0.12, rx: 0.24, ry: 0.22, bevelPow: 0.68 },
          { z: 0.48, x: side * 1.92, y: 0.08, rx: 0.12, ry: 0.12, bevelPow: 0.82 },
        ], 10),
        contrastSteelMat()
      );
      registerHit(nacelle);
      group.add(nacelle);

      addEnemyThruster(side * 0.9, 0, -1.05, 0.16, 0.95, 0x38bdf8);
    }

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), cyanCoreMat);
    core.position.set(0, 0.08, 1.18);
    registerHit(core);
    group.add(core);

    const telegraphHalo = makeTelegraphHalo(1.65, 1.25);
    const baseScale = 1.18;
    group.scale.setScalar(baseScale);
    return { group, hitMeshes, baseMaterials: [], coreMesh: core, telegraphHalo, baseEmissives, baseEmissiveIntensities, baseScale };
  }

  if (kind === 'scout') {
    // Directly inspired by the reference ship: sculpted dark biomechanical carapace,
    // arched dorsal spine with circular vents, glowing red mid-hull cavity, split
    // mandible prow (+Z), swept curved shoulder cowls, and elongated tail boom (-Z)!
    const cowlGeo = createLoftedHullGeometry([
      { z: -0.58, y: 0.14, rx: 0.56, ry: 0.34, topPinch: 0.35, bottomFlat: 0.4, bevelPow: 0.64 },
      { z: -0.05, y: 0.28, rx: 0.78, ry: 0.54, topPinch: 0.42, bottomFlat: 0.48, bevelPow: 0.6 },
      { z: 0.58, y: 0.22, rx: 0.68, ry: 0.46, topPinch: 0.38, bottomFlat: 0.42, bevelPow: 0.62 },
      { z: 1.06, y: 0.1, rx: 0.36, ry: 0.24, topPinch: 0.42, bevelPow: 0.72 },
    ], 12, 0.55);
    const carapace = new THREE.Mesh(cowlGeo, primaryArmorMat());
    registerHit(carapace);
    group.add(carapace);

    // Recessed dark chassis + glowing crimson-orange reactor cavity exposed under carapace
    const coreCavity = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -0.95, y: 0.0, rx: 0.32, ry: 0.22, bevelPow: 0.85 },
        { z: 0.15, y: 0.02, rx: 0.52, ry: 0.28, bevelPow: 0.8 },
        { z: 0.92, y: 0.0, rx: 0.34, ry: 0.2, bevelPow: 0.85 },
      ], 10),
      darkGunmetalMat()
    );
    group.add(coreCavity);

    // Signature recessed circular dorsal vents along arched spine
    addDorsalVentPorts(
      group,
      [
        { x: 0, y: 0.78, z: 0.04, r: 0.15, tiltX: -0.08 },
        { x: 0, y: 0.72, z: -0.34, r: 0.12, tiltX: -0.24 },
      ],
      contrastSteelMat(),
      darkGunmetalMat(),
      edgeNeonMat()
    );

    // Elongated tapered articulated tail boom (-Z) with hollow vent slits
    const tailBoom = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -2.05, y: 0.12, rx: 0.14, ry: 0.12, bevelPow: 0.82 },
        { z: -1.42, y: 0.14, rx: 0.24, ry: 0.18, topPinch: 0.38, bevelPow: 0.72 },
        { z: -0.62, y: 0.12, rx: 0.42, ry: 0.26, topPinch: 0.35, bevelPow: 0.68 },
      ], 10, 0.55),
      primaryArmorMat()
    );
    registerHit(tailBoom);
    group.add(tailBoom);

    const tailCollar = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.042, 6, 12), contrastSteelMat());
    tailCollar.position.set(0, 0.13, -1.22);
    group.add(tailCollar);

    const tailGlow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.92), edgeNeonMat());
    tailGlow.position.set(0, 0.04, -1.22);
    group.add(tailGlow);

    // Split curved armored mandible prow pointing forward (+Z)
    addSplitMandibleProw(group, {
      forwardDir: 1,
      zStart: 0.62,
      length: 1.48,
      spread: 0.38,
      width: 0.26,
      height: 0.28,
      yOffset: 0.02,
      armorMat: primaryArmorMat(),
      innerMat: darkGunmetalMat(),
      glowMat: edgeNeonMat(),
      registerHit,
    });

    // Swept organic shoulder pauldrons & curved side fin blades
    const shoulderBladeGeo = createCurvedBladeGeometry(
      [0.32, -0.58],
      [
        [1.18, -0.35, 1.72, 0.48],
        [1.82, 0.96, 1.24, 0.85],
        [0.64, 0.45, 0.35, 0.18],
      ],
      0.12,
      0.036
    );
    shoulderBladeGeo.rotateX(Math.PI / 2);

    for (const side of [-1, 1]) {
      const shoulder = new THREE.Mesh(
        createLoftedHullGeometry([
          { z: -0.78, x: side * 0.72, y: 0.06, rx: 0.16, ry: 0.14, bevelPow: 0.8 },
          { z: -0.05, x: side * 0.92, y: 0.12, rx: 0.36, ry: 0.28, topPinch: 0.42, bevelPow: 0.64 },
          { z: 0.62, x: side * 0.8, y: 0.08, rx: 0.26, ry: 0.2, bevelPow: 0.72 },
        ], 10),
        contrastSteelMat()
      );
      registerHit(shoulder);
      group.add(shoulder);

      const blade = new THREE.Mesh(shoulderBladeGeo, primaryArmorMat());
      blade.scale.x = side;
      blade.position.set(side * 0.22, 0.02, -0.06);
      blade.rotation.z = side * -0.22;
      registerHit(blade);
      group.add(blade);

      // Glowing ventral intake/weapon slit facing player
      const finLight = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.88), edgeNeonMat());
      finLight.position.set(side * 1.18, 0.04, 0.28);
      finLight.rotation.y = side * -0.28;
      group.add(finLight);

      addEnemyThruster(side * 0.44, 0.04, -1.04, 0.16, 1.12, 0xff4518);
      addPortGlow(side * 0.94, 0.02, 0.88, 0.2, 0xff4818, 0.82);
    }

    // Glowing recessed reactor core inside split prow mouth
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 12), coreGlowMat);
    core.position.set(0, 0.02, 1.06);
    registerHit(core);
    group.add(core);
    addPortGlow(0, 0.02, 1.12, 0.52, 0xff4518, 0.52);

    const telegraphHalo = makeTelegraphHalo(1.4, 1.25);
    const baseScale = 1.28;
    group.scale.setScalar(baseScale);
    return { group, hitMeshes, baseMaterials: [], coreMesh: core, telegraphHalo, baseEmissives, baseEmissiveIntensities, baseScale };
  }

  if (kind === 'bomber') {
    // Broad sculpted Scarab/Manta heavy carrier with curved overhanging carapace,
    // slung dual torpedo blister pods, recessed dorsal vents, and forked tail.
    const hull = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -1.65, y: 0.12, rx: 0.58, ry: 0.42, topPinch: 0.35, bevelPow: 0.72 },
        { z: -0.78, y: 0.24, rx: 1.48, ry: 0.84, topPinch: 0.28, bottomFlat: 0.42, bevelPow: 0.62, dorsalNotch: 0.08 },
        { z: 0.25, y: 0.22, rx: 1.62, ry: 0.86, topPinch: 0.25, bottomFlat: 0.48, bevelPow: 0.6 },
        { z: 1.18, y: 0.08, rx: 1.08, ry: 0.56, topPinch: 0.32, bevelPow: 0.68 },
        { z: 1.72, y: -0.02, rx: 0.48, ry: 0.28, bevelPow: 0.78 },
      ], 14, 0.45),
      primaryArmorMat()
    );
    registerHit(hull);
    group.add(hull);

    // Swept manta-style curved heavy wing shells
    const mantaGeo = createCurvedBladeGeometry(
      [0.65, -0.95],
      [
        [1.92, -0.78, 2.68, -0.15],
        [2.85, 0.48, 2.15, 0.92],
        [1.22, 0.96, 0.68, 0.56],
      ],
      0.24,
      0.065,
      0.4
    );
    mantaGeo.rotateX(Math.PI / 2);

    // Recessed dorsal circular reactor vents
    addDorsalVentPorts(
      group,
      [
        { x: -0.45, y: 1.0, z: -0.25, r: 0.2, tiltX: -0.1 },
        { x: 0.45, y: 1.0, z: -0.25, r: 0.2, tiltX: -0.1 },
        { x: 0, y: 0.96, z: -0.78, r: 0.24, tiltX: -0.22 },
      ],
      contrastSteelMat(),
      darkGunmetalMat(),
      edgeNeonMat()
    );

    const cockpit = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: 0.45, y: 0.58, rx: 0.52, ry: 0.24, bevelPow: 0.7 },
        { z: 1.24, y: 0.42, rx: 0.34, ry: 0.16, bevelPow: 0.8 },
      ], 10),
      enemyCanopyMat()
    );
    group.add(cockpit);

    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(mantaGeo, contrastSteelMat());
      wing.scale.x = side;
      wing.position.set(side * 0.05, 0.12, -0.05);
      wing.rotation.z = side * -0.12;
      registerHit(wing);
      group.add(wing);

      // Slung sculpted torpedo/bomb blister pod under each wing
      const pod = new THREE.Mesh(
        createLoftedHullGeometry([
          { z: -1.18, x: side * 1.62, y: -0.32, rx: 0.26, ry: 0.26, bevelPow: 0.78 },
          { z: -0.22, x: side * 1.62, y: -0.32, rx: 0.54, ry: 0.46, bevelPow: 0.65 },
          { z: 0.85, x: side * 1.62, y: -0.3, rx: 0.48, ry: 0.42, bevelPow: 0.68 },
          { z: 1.38, x: side * 1.62, y: -0.28, rx: 0.24, ry: 0.22, bevelPow: 0.82 },
        ], 10),
        primaryArmorMat()
      );
      registerHit(pod);
      group.add(pod);

      // Curved downward wingtip guard claw
      const claw = new THREE.Mesh(
        createLoftedHullGeometry([
          { z: -0.78, x: side * 2.55, y: 0.04, rx: 0.16, ry: 0.26, bevelPow: 0.78 },
          { z: 0.18, x: side * 2.66, y: -0.12, rx: 0.2, ry: 0.34, bevelPow: 0.72 },
          { z: 0.88, x: side * 2.48, y: -0.22, rx: 0.1, ry: 0.16, bevelPow: 0.85 },
        ], 8),
        darkGunmetalMat()
      );
      registerHit(claw);
      group.add(claw);

      const wingBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 1.05), edgeNeonMat());
      wingBeacon.position.set(side * 2.62, 0.16, 0.18);
      group.add(wingBeacon);

      addEnemyThruster(side * 1.25, 0.08, -1.42, 0.3, 1.55, 0xff3b18);
      addPortGlow(side * 1.62, -0.28, 1.5, 0.36, 0xff4218, 0.76);
    }

    // Ventral glowing payload core tucked under nose arch
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.56, 0), coreGlowMat);
    core.position.set(0, -0.26, 1.38);
    registerHit(core);
    group.add(core);
    addPortGlow(0, -0.26, 1.44, 0.88, 0xff3d18, 0.5);

    const telegraphHalo = makeTelegraphHalo(1.85, 1.52);
    const baseScale = 1.24;
    group.scale.setScalar(baseScale);
    return { group, hitMeshes, baseMaterials: [], coreMesh: core, telegraphHalo, baseEmissives, baseEmissiveIntensities, baseScale };
  }

  if (kind === 'gunship') {
    // Heavy Twin-Hull Pincer / Hammerhead Corvette with twin sculpted forward booms
    // flanking a recessed glowing central siege bay & sweeping armored wing blades.
    const coreBody = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -1.65, y: 0.05, rx: 0.65, ry: 0.32, bevelPow: 0.75 },
        { z: -0.55, y: 0.14, rx: 1.08, ry: 0.48, topPinch: 0.25, bottomFlat: 0.5, bevelPow: 0.7 },
        { z: 0.65, y: 0.12, rx: 0.96, ry: 0.42, bottomFlat: 0.45, bevelPow: 0.72 },
        { z: 1.18, y: 0.06, rx: 0.58, ry: 0.28, bevelPow: 0.82 },
      ], 12),
      primaryArmorMat()
    );
    registerHit(coreBody);
    group.add(coreBody);

    // Sculpted arched bridge dome
    const bridge = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -0.95, y: 0.52, rx: 0.36, ry: 0.2, bevelPow: 0.72 },
        { z: -0.2, y: 0.62, rx: 0.54, ry: 0.3, bevelPow: 0.65 },
        { z: 0.42, y: 0.54, rx: 0.44, ry: 0.22, bevelPow: 0.72 },
      ], 10),
      contrastSteelMat()
    );
    registerHit(bridge);
    group.add(bridge);

    const bridgeGlass = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.16, 0.28), enemyCanopyMat());
    bridgeGlass.position.set(0, 0.62, 0.42);
    group.add(bridgeGlass);

    // Heavy swept angular gunship wings
    const wingGeo = createCurvedBladeGeometry(
      [0.62, -0.78],
      [
        [1.55, -0.58, 2.38, -0.2],
        [2.42, 0.55, 1.55, 0.62],
        [0.68, 0.45],
      ],
      0.22,
      0.055
    );
    wingGeo.rotateX(Math.PI / 2);

    // Massive forward twin pincer nacelles flanking central core
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(wingGeo, primaryArmorMat());
      wing.scale.x = side;
      wing.rotation.z = side * -0.08;
      registerHit(wing);
      group.add(wing);

      const boom = new THREE.Mesh(
        createLoftedHullGeometry([
          { z: -1.18, x: side * 1.58, y: -0.02, rx: 0.28, ry: 0.26, bevelPow: 0.74 },
          { z: -0.1, x: side * 1.72, y: 0.04, rx: 0.44, ry: 0.36, topPinch: 0.28, bottomFlat: 0.42, bevelPow: 0.66 },
          { z: 1.25, x: side * 1.58, y: 0.0, rx: 0.38, ry: 0.32, topPinch: 0.32, bevelPow: 0.7 },
          { z: 2.08, x: side * 1.28, y: -0.04, rx: 0.22, ry: 0.2, bevelPow: 0.8 },
        ], 10),
        contrastSteelMat()
      );
      registerHit(boom);
      group.add(boom);

      // Inner glowing energy conduit facing across central gap
      const slit = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 1.95), edgeNeonMat());
      slit.position.set(side * 1.32, 0.02, 0.78);
      slit.rotation.y = side * -0.1;
      group.add(slit);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.92, 10), darkGunmetalMat());
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(side * 1.28, -0.04, 2.25);
      registerHit(barrel);
      group.add(barrel);

      const cannonTip = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), coreGlowMat);
      cannonTip.position.set(side * 1.28, -0.04, 2.68);
      registerHit(cannonTip);
      group.add(cannonTip);
      addPortGlow(side * 1.28, -0.04, 2.72, 0.46, 0xff4518, 0.76);

      addEnemyThruster(side * 0.95, 0, -1.52, 0.3, 1.55, 0xff4518);
    }

    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.42, 16), coreGlowMat);
    core.rotation.x = Math.PI / 2;
    core.position.set(0, 0.08, 1.18);
    registerHit(core);
    group.add(core);
    addPortGlow(0, 0.08, 1.32, 0.82, 0xff4518, 0.52);

    const telegraphHalo = makeTelegraphHalo(1.78, 1.55);
    const baseScale = 1.22;
    group.scale.setScalar(baseScale);
    return { group, hitMeshes, baseMaterials: [], coreMesh: core, telegraphHalo, baseEmissives, baseEmissiveIntensities, baseScale };
  }

  // Dreadnought Boss: Monumental sculpted Leviathan capital warship with split armored
  // ram prow, stepped dorsal reactor spine with circular vents, cathedral wing pauldrons,
  // flanking sculpted broadside battery booms, and quad aft drive thrusters.
  const scaleFactor = 1.12 + Math.min(0.32, (levelSeed - 1) * 0.016);
  const mainHull = new THREE.Mesh(
    createLoftedHullGeometry([
      { z: -3.25, y: 0.1, rx: 1.05, ry: 0.56, topPinch: 0.3, bottomFlat: 0.45, bevelPow: 0.74 },
      { z: -1.65, y: 0.2, rx: 1.88, ry: 0.92, topPinch: 0.28, bottomFlat: 0.52, bevelPow: 0.66 },
      { z: 0.45, y: 0.22, rx: 2.04, ry: 0.96, topPinch: 0.25, bottomFlat: 0.5, bevelPow: 0.64, dorsalNotch: 0.08 },
      { z: 2.15, y: 0.06, rx: 1.52, ry: 0.72, topPinch: 0.32, bevelPow: 0.68 },
      { z: 2.85, y: -0.02, rx: 0.98, ry: 0.48, bevelPow: 0.76 },
    ], 14, 0.35),
    primaryArmorMat()
  );
  registerHit(mainHull);
  group.add(mainHull);

  // Monumental split-forked armored ram prow hiding the glowing siege reactor core
  addSplitMandibleProw(group, {
    forwardDir: 1,
    zStart: 1.85,
    length: 2.45,
    spread: 1.05,
    width: 0.62,
    height: 0.64,
    yOffset: 0.04,
    armorMat: contrastSteelMat(),
    innerMat: darkGunmetalMat(),
    glowMat: edgeNeonMat(),
    registerHit,
  });

  // Stepped dorsal armored spine carapace + recessed circular cooling stacks
  const upperSpine = new THREE.Mesh(
    createLoftedHullGeometry([
      { z: -2.55, y: 0.98, rx: 0.68, ry: 0.42, topPinch: 0.38, bevelPow: 0.68 },
      { z: -0.95, y: 1.24, rx: 1.12, ry: 0.62, topPinch: 0.35, bevelPow: 0.62 },
      { z: 0.85, y: 1.1, rx: 0.92, ry: 0.48, topPinch: 0.4, bevelPow: 0.68 },
      { z: 1.88, y: 0.78, rx: 0.45, ry: 0.24, bevelPow: 0.78 },
    ], 12, 0.45),
    contrastSteelMat()
  );
  registerHit(upperSpine);
  group.add(upperSpine);

  addDorsalVentPorts(
    group,
    [
      { x: 0, y: 1.72, z: -0.1, r: 0.32, tiltX: 0.08 },
      { x: 0, y: 1.56, z: 0.68, r: 0.26, tiltX: 0.16 },
      { x: -0.68, y: 1.38, z: -1.15, r: 0.22, tiltX: -0.12 },
      { x: 0.68, y: 1.38, z: -1.15, r: 0.22, tiltX: -0.12 },
    ],
    contrastSteelMat(),
    darkGunmetalMat(),
    edgeNeonMat()
  );

  // Command tower citadel
  const bridgeGlass = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.22, 0.32), enemyCanopyMat());
  bridgeGlass.position.set(0, 1.58, -0.35);
  group.add(bridgeGlass);

  const bridgeGlow = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.09, 0.08), edgeNeonMat());
  bridgeGlow.position.set(0, 1.4, -0.32);
  registerHit(bridgeGlow);
  group.add(bridgeGlow);

  // Sweeping cathedral-style curved armor wing pauldrons
  const pauldronWingGeo = createCurvedBladeGeometry(
    [1.25, -1.75],
    [
      [3.15, -1.45, 4.68, -0.35],
      [4.95, 1.25, 3.82, 1.85],
      [2.25, 1.65, 1.35, 1.15],
    ],
    0.42,
    0.1,
    0.34
  );
  pauldronWingGeo.rotateX(Math.PI / 2);

  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(pauldronWingGeo, primaryArmorMat());
    wing.scale.x = side;
    wing.position.set(side * 0.25, 0.06, -0.1);
    wing.rotation.z = side * -0.12;
    registerHit(wing);
    group.add(wing);

    // Sculpted flanking broadside battery nacelle
    const battery = new THREE.Mesh(
      createLoftedHullGeometry([
        { z: -1.95, x: side * 4.25, y: -0.05, rx: 0.34, ry: 0.3, bevelPow: 0.78 },
        { z: -0.2, x: side * 4.48, y: 0.0, rx: 0.62, ry: 0.52, topPinch: 0.28, bevelPow: 0.65 },
        { z: 1.85, x: side * 4.35, y: -0.08, rx: 0.48, ry: 0.42, bevelPow: 0.72 },
        { z: 2.55, x: side * 4.22, y: -0.1, rx: 0.3, ry: 0.26, bevelPow: 0.8 },
      ], 10),
      darkGunmetalMat()
    );
    registerHit(battery);
    group.add(battery);

    const wingTrim = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.09, 0.14), edgeNeonMat());
    wingTrim.position.set(side * 3.1, 0.28, 1.48);
    wingTrim.rotation.z = side * -0.12;
    wingTrim.rotation.y = side * -0.24;
    registerHit(wingTrim);
    group.add(wingTrim);

    const emitter = new THREE.Mesh(new THREE.SphereGeometry(0.44, 12, 12), coreGlowMat);
    emitter.position.set(side * 4.22, -0.1, 2.58);
    registerHit(emitter);
    group.add(emitter);
    addPortGlow(side * 4.22, -0.1, 2.66, 0.86, 0xff4518, 0.78);

    const towerMast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.075, 1.35, 6), darkGunmetalMat());
    towerMast.position.set(side * 0.54, 2.22, -1.25);
    group.add(towerMast);

    // Heavy aft drive thruster bells
    addEnemyThruster(side * 1.15, 0.1, -3.15, 0.46, 2.25, 0xff4218);
    addEnemyThruster(side * 2.85, 0.0, -1.75, 0.36, 1.8, 0xff3b18);
  }

  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.98, 1), coreGlowMat);
  core.position.set(0, 0.06, 3.15);
  registerHit(core);
  group.add(core);
  addPortGlow(0, 0.06, 3.25, 1.68, 0xff4518, 0.6);

  const telegraphHalo = makeTelegraphHalo(3.35, 3.55);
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
  root.userData.__disposed = true;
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
