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
      if (part.matrix.determinant() < 0) {
        const pos = g.getAttribute('position');
        const nrm = g.getAttribute('normal');
        const uv = g.getAttribute('uv');
        if (pos) {
          for (let i = 0; i + 2 < pos.count; i += 3) {
            const x1 = pos.getX(i + 1), y1 = pos.getY(i + 1), z1 = pos.getZ(i + 1);
            pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
            pos.setXYZ(i + 2, x1, y1, z1);
            if (nrm) {
              const nx1 = nrm.getX(i + 1), ny1 = nrm.getY(i + 1), nz1 = nrm.getZ(i + 1);
              nrm.setXYZ(i + 1, nrm.getX(i + 2), nrm.getY(i + 2), nrm.getZ(i + 2));
              nrm.setXYZ(i + 2, nx1, ny1, nz1);
            }
            if (uv) {
              const u1 = uv.getX(i + 1), v1 = uv.getY(i + 1);
              uv.setXY(i + 1, uv.getX(i + 2), uv.getY(i + 2));
              uv.setXY(i + 2, u1, v1);
            }
          }
          pos.needsUpdate = true;
          if (nrm) nrm.needsUpdate = true;
          if (uv) uv.needsUpdate = true;
        }
      }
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
