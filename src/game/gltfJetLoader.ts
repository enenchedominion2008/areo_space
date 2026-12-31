import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { JetId } from './types';

export interface GlbJetTransformConfig {
  /** Target total wingspan (X) or primary horizontal span in game units */
  targetSpan?: number;
  /** Target nose-to-tail length (Z) in game units */
  targetLength?: number;
  /** Explicit yaw offset in radians so the jet nose faces -Z */
  yawOffset?: number;
  /** Explicit pitch/roll correction if exported Z-up */
  pitchOffset?: number;
  /** Optional vertical centering tweak */
  yOffset?: number;
}

// Per-jet orientation & scale hints for user-provided GLBs in public/models/<jetId>.glb
const GLB_JET_CONFIGS: Partial<Record<JetId, GlbJetTransformConfig>> = {
  vanguard: { targetSpan: 5.1, targetLength: 4.8, yawOffset: 0, pitchOffset: 0, yOffset: 0.04 },
  phantom: { targetSpan: 6.4, targetLength: 3.4, yawOffset: 0, pitchOffset: 0, yOffset: 0.02 },
  valkyrie: { targetSpan: 5.6, targetLength: 4.8, yawOffset: 0, pitchOffset: 0, yOffset: 0.04 },
  chrono: { targetSpan: 4.4, targetLength: 4.6, yawOffset: 0, pitchOffset: 0, yOffset: 0.05 },
  cyber_kitsune: { targetSpan: 5.1, targetLength: 4.8, yawOffset: 0, pitchOffset: 0, yOffset: 0.04 },
  ronin_x: { targetSpan: 4.6, targetLength: 5.2, yawOffset: 0, pitchOffset: 0, yOffset: 0.04 },
  netrunner: { targetSpan: 5.4, targetLength: 4.8, yawOffset: 0, pitchOffset: 0, yOffset: 0.04 },
  shogun_mk9: { targetSpan: 5.9, targetLength: 5.1, yawOffset: 0, pitchOffset: 0, yOffset: 0.04 },
};

const _loader = new GLTFLoader();
const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();

// Cache resolved GLB templates (or 'missing' when no file exists) to avoid repeated network hits
const _templateCache = new Map<JetId, THREE.Group | 'missing'>();
const _inflightPromises = new Map<JetId, Promise<THREE.Group | null>>();

function getGlbUrl(jetId: JetId): string {
  return `/models/${jetId}.glb`;
}

function tuneLoadedMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) {
        // Ensure metallic GLB surfaces catch the scene environment map cleanly
        if (mat.metalness > 0.35) {
          mat.envMapIntensity = Math.max(mat.envMapIntensity ?? 1.0, 1.45);
        } else {
          mat.envMapIntensity = Math.max(mat.envMapIntensity ?? 1.0, 1.1);
        }
        mat.needsUpdate = true;
      }
    }
  });
}

function normalizeLoadedJet(rawScene: THREE.Group, jetId: JetId): THREE.Group {
  const cfg = GLB_JET_CONFIGS[jetId] ?? { targetSpan: 5.0, targetLength: 4.8, yawOffset: 0 };
  const wrapper = new THREE.Group();
  wrapper.name = `glb_jet_${jetId}`;

  // Apply explicit orientation correction first if configured
  if (cfg.pitchOffset) rawScene.rotation.x += cfg.pitchOffset;
  if (cfg.yawOffset) rawScene.rotation.y += cfg.yawOffset;

  rawScene.updateMatrixWorld(true);
  _box.setFromObject(rawScene);
  _box.getSize(_size);

  // If the exported model was sideways (wings along Z instead of X), rotate 90° so nose aligns on Z
  if (_size.z > _size.x * 1.35 && (cfg.targetSpan ?? 5.0) >= (cfg.targetLength ?? 4.6)) {
    rawScene.rotation.y += Math.PI / 2;
    rawScene.updateMatrixWorld(true);
    _box.setFromObject(rawScene);
    _box.getSize(_size);
  }

  _box.getCenter(_center);
  rawScene.position.sub(_center);

  // Uniform scale to match game jet footprint while keeping proportions accurate
  const maxSpan = Math.max(_size.x, 0.001);
  const maxLen = Math.max(_size.z, 0.001);
  const scaleBySpan = (cfg.targetSpan ?? 5.0) / maxSpan;
  const scaleByLen = (cfg.targetLength ?? 4.8) / maxLen;
  const uniformScale = Math.min(scaleBySpan, scaleByLen) * 1.06;
  rawScene.scale.multiplyScalar(uniformScale);

  rawScene.position.y += cfg.yOffset ?? 0;

  tuneLoadedMaterials(rawScene);
  wrapper.add(rawScene);
  return wrapper;
}

async function fetchGlbTemplate(jetId: JetId): Promise<THREE.Group | null> {
  const cached = _templateCache.get(jetId);
  if (cached === 'missing') return null;
  if (cached) return cached;

  const inflight = _inflightPromises.get(jetId);
  if (inflight) return inflight;

  const promise = (async (): Promise<THREE.Group | null> => {
    const url = getGlbUrl(jetId);
    try {
      // Check headers first so Vite SPA fallback (index.html with 200 OK) is cleanly ignored
      const headRes = await fetch(url, { method: 'HEAD' });
      const ct = (headRes.headers.get('content-type') || '').toLowerCase();
      if (!headRes.ok || ct.includes('text/html') || ct.includes('text/plain')) {
        _templateCache.set(jetId, 'missing');
        return null;
      }

      const res = await fetch(url);
      const bodyCt = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || bodyCt.includes('text/html')) {
        _templateCache.set(jetId, 'missing');
        return null;
      }

      const buffer = await res.arrayBuffer();
      if (buffer.byteLength < 12) {
        _templateCache.set(jetId, 'missing');
        return null;
      }
      // Verify GLB magic bytes "glTF" (0x46546C67 LE)
      const magic = new DataView(buffer).getUint32(0, true);
      if (magic !== 0x46546c67) {
        _templateCache.set(jetId, 'missing');
        return null;
      }

      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        _loader.parse(buffer, '', (parsed) => resolve(parsed), reject);
      });

      const normalized = normalizeLoadedJet(gltf.scene, jetId);
      _templateCache.set(jetId, normalized);
      return normalized;
    } catch {
      _templateCache.set(jetId, 'missing');
      return null;
    } finally {
      _inflightPromises.delete(jetId);
    }
  })();

  _inflightPromises.set(jetId, promise);
  return promise;
}

/**
 * Checks public/models/<jetId>.glb asynchronously and, if present & valid, swaps
 * the procedural airframe inside `hullContainer` while leaving engine nozzles,
 * plumes, weapons, muzzle flashes, and shield effects untouched.
 */
export function attachGlbHullIfAvailable(
  rootGroup: THREE.Group,
  hullContainer: THREE.Group,
  jetId: JetId,
  disposeFallback: (obj: THREE.Object3D) => void,
  onAttached?: () => void
): void {
  void fetchGlbTemplate(jetId).then((template) => {
    if (!template || rootGroup.userData.__disposed) return;

    const clone = template.clone(true);
    // Clear procedural fallback children inside hullContainer cleanly
    while (hullContainer.children.length > 0) {
      const child = hullContainer.children[0];
      hullContainer.remove(child);
      disposeFallback(child);
    }
    hullContainer.add(clone);
    rootGroup.userData.__glbLoaded = true;
    onAttached?.();
  });
}

/**
 * Returns whether a jet's GLB model is already known to be loaded or missing.
 */
export function getGlbJetStatus(jetId: JetId): 'loaded' | 'missing' | 'unknown' {
  const cached = _templateCache.get(jetId);
  if (!cached) return 'unknown';
  return cached === 'missing' ? 'missing' : 'loaded';
}
