import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Safely merges multiple transformed BufferGeometries that share a single material.
 * Converts indexed geometries to non-indexed, ensures matching position/normal/uv
 * attributes, merges into one BufferGeometry, and disposes temporary clones.
 */
export function mergeNormalizedGeometries(
  parts: Array<{ geometry: THREE.BufferGeometry; matrix?: THREE.Matrix4 }>,
  disposeInputs = true
): THREE.BufferGeometry {
  const normalized: THREE.BufferGeometry[] = [];

  for (const part of parts) {
    let g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    if (disposeInputs) {
      part.geometry.dispose();
    }

    if (part.matrix) {
      g.applyMatrix4(part.matrix);
    }

    const posAttr = g.getAttribute('position');
    if (!posAttr) {
      g.dispose();
      continue;
    }

    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }

    if (!g.getAttribute('uv')) {
      const uv = new Float32Array(posAttr.count * 2);
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }

    // Keep only position, normal, uv so attributes always match exactly for mergeGeometries
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }

    // Clear groups so merged single-material mesh renders in 1 draw call
    g.clearGroups();
    normalized.push(g);
  }

  if (normalized.length === 0) {
    return new THREE.BufferGeometry();
  }

  if (normalized.length === 1) {
    return normalized[0];
  }

  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();

  if (!merged) {
    throw new Error('mergeNormalizedGeometries failed: incompatible geometry attributes');
  }
  return merged;
}

/**
 * Merges LineSegments geometries (e.g. EdgesGeometry) into a single position-only BufferGeometry.
 */
export function mergeLineGeometries(
  parts: Array<{ geometry: THREE.BufferGeometry; matrix?: THREE.Matrix4 }>,
  disposeInputs = true
): THREE.BufferGeometry {
  const normalized: THREE.BufferGeometry[] = [];

  for (const part of parts) {
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    if (disposeInputs) {
      part.geometry.dispose();
    }
    if (part.matrix) {
      g.applyMatrix4(part.matrix);
    }
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position') {
        g.deleteAttribute(key);
      }
    }
    g.clearGroups();
    normalized.push(g);
  }

  if (normalized.length === 0) {
    return new THREE.BufferGeometry();
  }
  if (normalized.length === 1) {
    return normalized[0];
  }
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    throw new Error('mergeLineGeometries failed: incompatible geometry attributes');
  }
  return merged;
}
