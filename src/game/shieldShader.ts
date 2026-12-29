import * as THREE from 'three';

export interface ShieldShaderState {
  color: THREE.Color;
  impactDir: THREE.Vector3;
  rippleAge: number;
  rippleStrength: number;
  idleOpacity: number;
  time: number;
}

const DEFAULT_IMPACT_DIR = new THREE.Vector3(0, 0, -1);

/**
 * Nearly invisible energy shield bubble with crisp Fresnel edge whisper
 * and an expanding hexagonal shock ripple triggered only when hit or pulsed.
 */
export function createEnergyShieldMaterial(accentHex: number): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(accentHex) },
      uRippleColor: { value: new THREE.Color(0x9be7ff) },
      uImpactDir: { value: DEFAULT_IMPACT_DIR.clone() },
      uRippleProgress: { value: 1.5 }, // > 1.2 means inactive
      uRippleStrength: { value: 0.0 },
      uIdleOpacity: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vLocalDir;

      void main() {
        vLocalDir = normalize(position);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uRippleColor;
      uniform vec3 uImpactDir;
      uniform float uRippleProgress;
      uniform float uRippleStrength;
      uniform float uIdleOpacity;
      uniform float uTime;

      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vLocalDir;

      // Lightweight procedural hexagonal lattice line factor
      float hexGrid(vec3 dir, float scale) {
        vec2 p = vec2(atan(dir.x, dir.z) * 0.95, asin(clamp(dir.y, -1.0, 1.0)) * 1.45) * scale;
        vec2 r = vec2(1.0, 1.7320508);
        vec2 h = r * 0.5;
        vec2 a = mod(p, r) - h;
        vec2 b = mod(p - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float dist = max(abs(gv.x), dot(abs(gv), normalize(r)));
        return smoothstep(0.41, 0.49, dist);
      }

      void main() {
        vec3 N = normalize(vNormalV);
        vec3 V = normalize(vViewPos);
        float ndv = abs(dot(N, V));
        float fresnel = pow(1.0 - ndv, 3.1);

        // Angular distance from impact direction (0 at hit spot, PI opposite)
        float hitDot = clamp(dot(normalize(vLocalDir), normalize(uImpactDir)), -1.0, 1.0);
        float angularDist = acos(hitDot) / 3.14159265;

        // Expanding ripple ring + secondary trailing ring
        float waveRadius = uRippleProgress * 1.15;
        float ring1 = exp(-pow((angularDist - waveRadius) * 11.5, 2.0));
        float ring2 = exp(-pow((angularDist - (waveRadius - 0.16)) * 16.0, 2.0)) * 0.48;
        float rippleFade = smoothstep(1.25, 0.0, uRippleProgress);
        float ripple = (ring1 + ring2) * rippleFade * uRippleStrength;

        // Flash bright core right at the impact point during early wave
        float impactSpot = exp(-angularDist * angularDist * 28.0) * smoothstep(0.45, 0.0, uRippleProgress) * uRippleStrength;

        float hex = hexGrid(vLocalDir, 7.2);
        float shimmer = 0.88 + 0.12 * sin(uTime * 11.0 + vLocalDir.z * 9.0);

        // Nearly invisible at idle — only faint rim + hex pattern inside ripple or active pulse
        float idleAlpha = fresnel * (uIdleOpacity * 0.85 + 0.015 * uIdleOpacity) + hex * fresnel * uIdleOpacity * 0.55;
        float rippleAlpha = ripple * (0.36 + 0.64 * hex) * shimmer + impactSpot * 0.72 + fresnel * rippleFade * uRippleStrength * 0.35;

        float alpha = clamp(idleAlpha + rippleAlpha, 0.0, 0.88);
        if (alpha < 0.008) discard;

        vec3 baseTint = mix(uColor, uRippleColor, clamp(ripple * 0.75 + impactSpot, 0.0, 1.0));
        vec3 col = baseTint * (0.95 + impactSpot * 1.65 + hex * ripple * 0.9);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });

  mat.userData.shieldState = {
    color: new THREE.Color(accentHex),
    impactDir: DEFAULT_IMPACT_DIR.clone(),
    rippleAge: 2.0,
    rippleStrength: 0.0,
    idleOpacity: 0.0,
    time: 0.0,
  } satisfies ShieldShaderState;

  return mat;
}

export function triggerShieldRipple(
  shieldMesh: THREE.Mesh,
  localDir: THREE.Vector3,
  strength = 1.0,
  colorHex?: number
): void {
  const mat = shieldMesh.material;
  if (!(mat instanceof THREE.ShaderMaterial)) return;
  const state = mat.userData.shieldState as ShieldShaderState | undefined;
  if (!state) return;

  if (localDir.lengthSq() > 0.0001) {
    state.impactDir.copy(localDir).normalize();
  } else {
    state.impactDir.set(0, 0.15, -1).normalize();
  }
  state.rippleAge = 0;
  state.rippleStrength = Math.max(state.rippleStrength, Math.min(1.35, strength));
  if (colorHex !== undefined) {
    mat.uniforms.uColor.value.setHex(colorHex);
    mat.uniforms.uRippleColor.value.setHex(colorHex).lerp(new THREE.Color(0xffffff), 0.55);
  }
  mat.uniforms.uImpactDir.value.copy(state.impactDir);
  mat.uniforms.uRippleProgress.value = 0;
  mat.uniforms.uRippleStrength.value = state.rippleStrength;
  shieldMesh.visible = true;
}

export function updateShieldRipple(
  shieldMesh: THREE.Mesh,
  dt: number,
  targetIdleOpacity: number,
  colorHex: number
): void {
  const mat = shieldMesh.material;
  if (!(mat instanceof THREE.ShaderMaterial)) return;
  const state = mat.userData.shieldState as ShieldShaderState | undefined;
  if (!state) return;

  state.time += dt;
  state.idleOpacity = THREE.MathUtils.damp(state.idleOpacity, targetIdleOpacity, 10, dt);

  if (state.rippleAge < 1.35) {
    state.rippleAge += dt * 1.95;
  } else {
    state.rippleStrength = 0;
  }

  // Smoothly blend base shield tint toward requested color
  const targetColor = state.color.setHex(colorHex);
  mat.uniforms.uColor.value.lerp(targetColor, Math.min(1, dt * 12));
  mat.uniforms.uRippleColor.value.copy(mat.uniforms.uColor.value).lerp(new THREE.Color(0xffffff), 0.55);
  mat.uniforms.uRippleProgress.value = state.rippleAge;
  mat.uniforms.uRippleStrength.value = state.rippleStrength;
  mat.uniforms.uIdleOpacity.value = state.idleOpacity;
  mat.uniforms.uTime.value = state.time;

  shieldMesh.visible = state.idleOpacity > 0.008 || state.rippleAge < 1.3;
}
