import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { createPlayerShip, disposeObjectTree, type PlayerShipRig } from '../game/models';
import { updateShipShaderTime } from '../game/hullTextures';
import { createHangarBay, type HangarBayRig } from '../game/hangarBay';
import type { GraphicsQuality, ResolvedGraphicsQuality } from '../game/graphics';
import { JET_SKINS, JETS, TRAIL_COLORS, type JetId, type JetSkinId, type TrailColorId } from '../game/types';

let cachedHangarEnvCanvas: HTMLCanvasElement | null = null;

/**
 * Builds a fast, cached equirectangular studio reflection map so the hangar bay
 * opens instantly without stalling the main thread with RoomEnvironment + PMREM.
 */
function createFastHangarEnvTexture(): THREE.CanvasTexture {
  if (!cachedHangarEnvCanvas) {
    const w = 512;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    // Base dark hangar ambient with subtle cool ceiling and warm horizon glow
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#243a56');
    bg.addColorStop(0.28, '#14243a');
    bg.addColorStop(0.5, '#0c1624');
    bg.addColorStop(0.68, '#08101c');
    bg.addColorStop(1.0, '#040810');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Overhead softbox light strips for crisp metallic hull specular reflections
    const strips: Array<[number, number, number, number, string]> = [
      [w * 0.14, h * 0.08, w * 0.24, h * 0.07, 'rgba(235, 244, 255, 0.92)'],
      [w * 0.62, h * 0.08, w * 0.24, h * 0.07, 'rgba(255, 238, 214, 0.85)'],
      [w * 0.36, h * 0.22, w * 0.28, h * 0.045, 'rgba(186, 224, 255, 0.7)'],
      [w * 0.05, h * 0.42, w * 0.18, h * 0.035, 'rgba(56, 189, 248, 0.55)'],
      [w * 0.76, h * 0.42, w * 0.18, h * 0.035, 'rgba(251, 191, 36, 0.42)'],
    ];
    for (const [x, y, sw, sh, color] of strips) {
      const g = ctx.createRadialGradient(
        x + sw * 0.5,
        y + sh * 0.5,
        4,
        x + sw * 0.5,
        y + sh * 0.5,
        Math.max(sw, sh) * 0.65
      );
      g.addColorStop(0, color);
      g.addColorStop(0.55, color.replace(/[\d.]+\)$/, '0.28)'));
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - sw * 0.25, y - sh * 1.4, sw * 1.5, sh * 3.8);
    }

    // Horizon reflection band for aircraft canopy sheen
    const horizon = ctx.createLinearGradient(0, h * 0.46, 0, h * 0.56);
    horizon.addColorStop(0, 'rgba(120, 175, 230, 0)');
    horizon.addColorStop(0.5, 'rgba(120, 175, 230, 0.22)');
    horizon.addColorStop(1, 'rgba(120, 175, 230, 0)');
    ctx.fillStyle = horizon;
    ctx.fillRect(0, h * 0.46, w, h * 0.1);

    cachedHangarEnvCanvas = canvas;
  }

  const tex = new THREE.CanvasTexture(cachedHangarEnvCanvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function resolveHangarQuality(q: GraphicsQuality | undefined): ResolvedGraphicsQuality {
  if (q === 'low' || q === 'medium' || q === 'high') return q;
  if (typeof window === 'undefined') return 'medium';
  const cores = navigator.hardwareConcurrency || 4;
  const smallScreen = window.innerWidth <= 820 && window.innerHeight <= 520;
  if (cores <= 2) return 'low';
  if (smallScreen || cores <= 4) return 'medium';
  return 'high';
}

function getCameraGoalForJet(jetId: JetId, w: number, h: number, fullScreen: boolean) {
  if (!fullScreen) {
    return {
      camX: 0,
      camY: 2.25,
      camZ: 6.75,
      lookX: 0,
      lookY: 0.08,
      lookZ: 0,
      baseScale: w < 540 ? 0.7 : 0.8,
      jetY: 0.24,
    };
  }

  const wingBoost =
    jetId === 'valkyrie' || jetId === 'shogun_mk9'
      ? 0.45
      : jetId === 'netrunner' || jetId === 'ronin_x'
      ? 0.2
      : 0;

  const isPortrait = h >= w;
  const isCompactLandscape = !isPortrait && h <= 520;

  if (isPortrait) {
    return {
      camX: 0.08,
      camY: 2.35,
      camZ: 10.2 + wingBoost * 0.9,
      lookX: 0,
      lookY: -1.35,
      lookZ: 0,
      baseScale: 0.82,
      jetY: 0.1,
    };
  }

  if (isCompactLandscape) {
    return {
      camX: 1.82,
      camY: 1.7,
      camZ: 6.45 + wingBoost * 0.65,
      lookX: 1.75,
      lookY: -0.22,
      lookZ: 0,
      baseScale: 0.8,
      jetY: 0.04,
    };
  }

  const panelOffset = w >= 1200 ? 1.04 : 1.28;
  return {
    camX: panelOffset + 0.16,
    camY: 1.85,
    camZ: 6.15 + wingBoost * 0.7,
    lookX: panelOffset,
    lookY: -0.06,
    lookZ: 0,
    baseScale: 0.96,
    jetY: 0.06,
  };
}

interface JetPreviewCanvasProps {
  jetId: JetId;
  skinId: JetSkinId;
  trailId: TrailColorId;
  slideDirection?: 1 | -1;
  fullScreen?: boolean;
  graphicsQuality?: GraphicsQuality;
  className?: string;
  children?: React.ReactNode;
}

export const JetPreviewCanvas: React.FC<JetPreviewCanvasProps> = ({
  jetId,
  skinId,
  trailId,
  slideDirection = 1,
  fullScreen = false,
  graphicsQuality = 'auto',
  className = '',
  children,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<PlayerShipRig | null>(null);
  const outgoingRigRef = useRef<{ rig: PlayerShipRig; dir: number; x: number; scale: number } | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const hangarBayRef = useRef<HangarBayRig | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const platformRingMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const rimLightRef = useRef<THREE.DirectionalLight | null>(null);

  const jetIdRef = useRef<JetId>(jetId);
  jetIdRef.current = jetId;
  const skinIdRef = useRef<JetSkinId>(skinId);
  skinIdRef.current = skinId;
  const trailIdRef = useRef<TrailColorId>(trailId);
  trailIdRef.current = trailId;
  const fullScreenRef = useRef<boolean>(fullScreen);
  fullScreenRef.current = fullScreen;
  const prevJetIdRef = useRef<JetId | null>(null);
  const slideDirRef = useRef<number>(slideDirection);
  slideDirRef.current = slideDirection;
  const qualityRef = useRef<ResolvedGraphicsQuality>(resolveHangarQuality(graphicsQuality));

  const camKickRef = useRef<{ x: number; z: number }>({ x: 0, z: 0 });
  const viewportRef = useRef<{ w: number; h: number }>({ w: 320, h: 260 });

  const incomingAnimRef = useRef<{ x: number; scale: number; roll: number; pulse: number }>({
    x: 0,
    scale: fullScreen ? 0.96 : 0.78,
    roll: 0,
    pulse: 0,
  });
  const baseScaleRef = useRef<number>(fullScreen ? 0.96 : 0.78);
  const jetYRef = useRef<number>(fullScreen ? 0.06 : 0.24);

  const [webglLost, setWebglLost] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);

  // Sync live graphics quality changes without recreating WebGL context
  useEffect(() => {
    const resolved = resolveHangarQuality(graphicsQuality);
    qualityRef.current = resolved;
    hangarBayRef.current?.setQuality(resolved);
    const renderer = rendererRef.current;
    if (renderer) {
      const cap = resolved === 'low' ? 1 : resolved === 'medium' ? 1.5 : 2;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    }
  }, [graphicsQuality]);

  // Helper to instantiate/swap the preview jet mesh cleanly
  const mountJetRig = (nextJetId: JetId, nextSkinId: JetSkinId, nextTrailId: TrailColorId) => {
    const scene = sceneRef.current;
    if (!scene) return;

    const jetChanged = prevJetIdRef.current !== null && prevJetIdRef.current !== nextJetId;
    const prefersReducedMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (outgoingRigRef.current) {
      scene.remove(outgoingRigRef.current.rig.group);
      disposeObjectTree(outgoingRigRef.current.rig.group);
      outgoingRigRef.current = null;
    }

    if (rigRef.current) {
      if (jetChanged && !prefersReducedMotion) {
        outgoingRigRef.current = {
          rig: rigRef.current,
          dir: slideDirRef.current,
          x: rigRef.current.group.position.x,
          scale: rigRef.current.group.scale.x || baseScaleRef.current,
        };
      } else {
        scene.remove(rigRef.current.group);
        disposeObjectTree(rigRef.current.group);
      }
      rigRef.current = null;
    }

    const nextRig = createPlayerShip(nextJetId, nextSkinId, nextTrailId);
    if (jetChanged && !prefersReducedMotion) {
      const dir = slideDirRef.current;
      incomingAnimRef.current = {
        x: dir * 6.8,
        scale: 0.48,
        roll: -dir * 0.36,
        pulse: 0,
      };
      camKickRef.current.x = dir * 0.65;
      camKickRef.current.z = 0.72;
      nextRig.group.position.set(dir * 6.8, jetYRef.current, 0);
      nextRig.group.scale.setScalar(0.48);
    } else {
      const restScale = baseScaleRef.current;
      incomingAnimRef.current = {
        x: 0,
        scale: restScale,
        roll: 0,
        pulse: prevJetIdRef.current === nextJetId ? 1 : 0,
      };
      nextRig.group.position.set(0, jetYRef.current, 0);
      nextRig.group.scale.setScalar(restScale);
    }

    prevJetIdRef.current = nextJetId;
    scene.add(nextRig.group);
    rigRef.current = nextRig;

    const accentHex =
      TRAIL_COLORS[nextTrailId]?.hex ?? JET_SKINS[nextSkinId]?.accentHex ?? JETS[nextJetId].accentHex;
    if (hangarBayRef.current) {
      hangarBayRef.current.setAccentColor(accentHex);
    } else {
      platformRingMatRef.current?.color.setHex(accentHex);
      rimLightRef.current?.color.setHex(accentHex);
    }
  };

  // Staged non-blocking Three.js hangar setup so opening Hangar paints immediately
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let cancelled = false;
    let initRaf = 0;
    let shipRaf = 0;
    let cleanupFn: (() => void) | null = null;

    // Wait one animation frame so the Hangar UI shell paints cleanly before creating WebGL
    initRaf = requestAnimationFrame(() => {
      if (cancelled) return;

      const initialQuality = qualityRef.current;
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: initialQuality !== 'low',
          alpha: false,
          powerPreference: 'high-performance',
        });
      } catch {
        setWebglLost(true);
        return;
      }
      rendererRef.current = renderer;

      const dprCap = initialQuality === 'low' ? 1 : initialQuality === 'medium' ? 1.5 : 2;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = fullScreen ? 1.18 : 1.15;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
      const initW = container.clientWidth || 320;
      const initH = container.clientHeight || 260;
      viewportRef.current = { w: initW, h: initH };
      renderer.setSize(initW, initH);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.touchAction = 'none';
      renderer.domElement.style.userSelect = 'none';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(fullScreen ? 0x050b14 : 0x030812);
      if (fullScreen) {
        scene.fog = new THREE.FogExp2(0x050b14, 0.036);
      }
      sceneRef.current = scene;

      // Fast cached equirectangular reflection map (avoids RoomEnvironment + PMREM stall)
      const envTex = createFastHangarEnvTexture();
      scene.environment = envTex;

      const initialGoal = getCameraGoalForJet(jetIdRef.current, initW, initH, fullScreen);
      baseScaleRef.current = initialGoal.baseScale;
      jetYRef.current = initialGoal.jetY;

      const camera = new THREE.PerspectiveCamera(
        fullScreen ? 38 : 40,
        initW / Math.max(1, initH),
        0.1,
        80
      );
      camera.position.set(initialGoal.camX, initialGoal.camY, initialGoal.camZ);
      const currentLook = new THREE.Vector3(initialGoal.lookX, initialGoal.lookY, initialGoal.lookZ);
      camera.lookAt(currentLook);

      let legacyPadGroup: THREE.Group | null = null;
      if (fullScreen) {
        const bay = createHangarBay(initialQuality);
        scene.add(bay.group);
        hangarBayRef.current = bay;
        rimLightRef.current = bay.rimLight;
        platformRingMatRef.current = bay.accentRingMat;
      } else {
        const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.85);
        scene.add(hemi);
        const keyLight = new THREE.DirectionalLight(0xfff1e0, 2.15);
        keyLight.position.set(5, 7, 6);
        scene.add(keyLight);
        const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.35);
        rimLight.position.set(-5, 3, -5);
        scene.add(rimLight);
        rimLightRef.current = rimLight;

        const padGroup = new THREE.Group();
        padGroup.position.y = -0.88;
        padGroup.scale.setScalar(0.8);
        const padDisc = new THREE.Mesh(
          new THREE.CylinderGeometry(2.35, 2.55, 0.14, 36),
          new THREE.MeshStandardMaterial({ color: 0x0b1424, metalness: 0.78, roughness: 0.34 })
        );
        padGroup.add(padDisc);
        const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78 });
        platformRingMatRef.current = ringMat;
        const padRing = new THREE.Mesh(new THREE.TorusGeometry(2.36, 0.04, 8, 48), ringMat);
        padRing.rotation.x = Math.PI / 2;
        padRing.position.y = 0.075;
        padGroup.add(padRing);
        const innerRing = new THREE.Mesh(
          new THREE.RingGeometry(1.45, 1.5, 36),
          new THREE.MeshBasicMaterial({
            color: 0x64748b,
            transparent: true,
            opacity: 0.32,
            side: THREE.DoubleSide,
          })
        );
        innerRing.rotation.x = -Math.PI / 2;
        innerRing.position.y = 0.08;
        padGroup.add(innerRing);
        scene.add(padGroup);
        legacyPadGroup = padGroup;
      }

      // Interactive orbit drag state (responsive on both touch and mouse)
      let yaw = -0.58;
      let pitch = fullScreen ? 0.1 : 0.12;
      let yawVel = 0;
      let dragging = false;
      let activePointerId: number | null = null;
      let lastX = 0;
      let lastY = 0;
      let lastMoveTime = 0;
      let autoRotateCooldown = 0;

      const onPointerDown = (e: PointerEvent) => {
        if (dragging && activePointerId !== e.pointerId) return;
        dragging = true;
        activePointerId = e.pointerId;
        lastX = e.clientX;
        lastY = e.clientY;
        lastMoveTime = performance.now();
        yawVel = 0;
        autoRotateCooldown = 1.4;
        renderer.domElement.setPointerCapture?.(e.pointerId);
      };
      const onPointerMove = (e: PointerEvent) => {
        if (!dragging || (activePointerId !== null && e.pointerId !== activePointerId)) return;
        const now = performance.now();
        const dtMove = Math.max(0.008, (now - lastMoveTime) / 1000);
        lastMoveTime = now;
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
        const yawSens = isTouch ? 0.026 : 0.015;
        const pitchSens = isTouch ? 0.016 : 0.01;
        const deltaYaw = dx * yawSens;
        yaw += deltaYaw;
        pitch = THREE.MathUtils.clamp(pitch + dy * pitchSens, -0.5, 0.72);
        yawVel = THREE.MathUtils.clamp(deltaYaw / dtMove, -12, 12);
        autoRotateCooldown = 1.4;
      };
      const onPointerUp = (e: PointerEvent) => {
        if (activePointerId !== null && e.pointerId !== activePointerId) return;
        dragging = false;
        activePointerId = null;
        autoRotateCooldown = 1.4;
      };

      const canvas = renderer.domElement;
      canvas.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
      canvas.addEventListener('lostpointercapture', onPointerUp);

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setWebglLost(true);
      };
      const onContextRestored = () => {
        setWebglLost(false);
      };
      canvas.addEventListener('webglcontextlost', onContextLost);
      canvas.addEventListener('webglcontextrestored', onContextRestored);

      const resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const cw = Math.max(120, Math.round(entry.contentRect.width));
        const ch = Math.max(120, Math.round(entry.contentRect.height));
        viewportRef.current = { w: cw, h: ch };
        const goal = getCameraGoalForJet(jetIdRef.current, cw, ch, fullScreenRef.current);
        baseScaleRef.current = goal.baseScale;
        jetYRef.current = goal.jetY;
        camera.aspect = cw / ch;
        camera.updateProjectionMatrix();
        renderer.setSize(cw, ch, false);
      });
      resizeObserver.observe(container);

      let rafId = 0;
      let prev = performance.now();
      const startTime = prev;
      const animate = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
        prev = now;
        const elapsed = (now - startTime) * 0.001;

        if (!dragging) {
          if (Math.abs(yawVel) > 0.01) {
            yaw += yawVel * dt;
            yawVel *= Math.exp(-5.0 * dt);
          } else {
            yawVel = 0;
          }
          if (autoRotateCooldown > 0) {
            autoRotateCooldown = Math.max(0, autoRotateCooldown - dt);
          } else {
            yaw += dt * (fullScreen ? 0.34 : 0.58);
          }
        }

        const vp = viewportRef.current;
        const camGoal = getCameraGoalForJet(jetIdRef.current, vp.w, vp.h, fullScreenRef.current);
        baseScaleRef.current = camGoal.baseScale;
        jetYRef.current = camGoal.jetY;

        camKickRef.current.x = THREE.MathUtils.damp(camKickRef.current.x, 0, 5.5, dt);
        camKickRef.current.z = THREE.MathUtils.damp(camKickRef.current.z, 0, 5.0, dt);

        const breatheX = fullScreen && qualityRef.current !== 'low' ? Math.sin(elapsed * 0.38) * 0.14 : 0;
        const breatheY = fullScreen && qualityRef.current !== 'low' ? Math.sin(elapsed * 0.52) * 0.05 : 0;

        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          camGoal.camX + camKickRef.current.x + breatheX,
          5.5,
          dt
        );
        camera.position.y = THREE.MathUtils.damp(camera.position.y, camGoal.camY + breatheY, 5.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, camGoal.camZ + camKickRef.current.z, 5.0, dt);

        currentLook.x = THREE.MathUtils.damp(currentLook.x, camGoal.lookX, 6.0, dt);
        currentLook.y = THREE.MathUtils.damp(currentLook.y, camGoal.lookY, 6.0, dt);
        currentLook.z = THREE.MathUtils.damp(currentLook.z, camGoal.lookZ, 6.0, dt);
        camera.lookAt(currentLook);

        const dampFactor = 1 - Math.exp(-10 * dt);
        const anim = incomingAnimRef.current;
        anim.x = THREE.MathUtils.lerp(anim.x, 0, dampFactor);
        anim.roll = THREE.MathUtils.lerp(anim.roll, 0, dampFactor);
        anim.pulse = Math.max(0, anim.pulse - dt * 5.2);
        const targetScale = baseScaleRef.current + Math.sin(anim.pulse * Math.PI) * 0.06;
        anim.scale = THREE.MathUtils.lerp(anim.scale, targetScale, dampFactor);

        updateShipShaderTime(now * 0.001);
        const rig = rigRef.current;
        if (rig) {
          rig.group.position.set(anim.x, jetYRef.current + Math.sin(now * 0.0024) * 0.055, 0);
          rig.group.rotation.y = yaw;
          rig.group.rotation.x = pitch;
          rig.group.rotation.z = anim.roll;
          rig.group.scale.setScalar(anim.scale);

          const flicker = 0.92 + Math.sin(now * 0.04) * 0.14;
          rig.leftFlame.scale.set(1, 1, flicker);
          rig.rightFlame.scale.set(1, 1, flicker);
          if (rig.accentRing) rig.accentRing.rotation.z += dt * 2.2;
          if (rig.secondaryRing) rig.secondaryRing.rotation.z -= dt * 1.7;
        }

        const outgoing = outgoingRigRef.current;
        if (outgoing) {
          const targetOutX = -outgoing.dir * 7.2;
          outgoing.x = THREE.MathUtils.lerp(outgoing.x, targetOutX, 1 - Math.exp(-11 * dt));
          outgoing.scale = THREE.MathUtils.lerp(outgoing.scale, 0.4, 1 - Math.exp(-10 * dt));
          outgoing.rig.group.position.x = outgoing.x;
          outgoing.rig.group.rotation.y = yaw;
          outgoing.rig.group.rotation.z = outgoing.dir * 0.35;
          outgoing.rig.group.scale.setScalar(outgoing.scale);

          if (Math.abs(outgoing.x) > 5.6) {
            scene.remove(outgoing.rig.group);
            disposeObjectTree(outgoing.rig.group);
            outgoingRigRef.current = null;
          }
        }

        if (hangarBayRef.current) {
          hangarBayRef.current.update(dt, elapsed, yaw);
        } else if (legacyPadGroup) {
          legacyPadGroup.rotation.y = yaw * 0.5;
        }

        renderer.render(scene, camera);
        rafId = requestAnimationFrame(animate);
      };

      // Stage jet mesh creation onto the next frame so bay shaders compile first
      shipRaf = requestAnimationFrame(() => {
        if (cancelled) return;
        mountJetRig(jetIdRef.current, skinIdRef.current, trailIdRef.current);
        renderer.render(scene, camera);
        setSceneReady(true);
        rafId = requestAnimationFrame(animate);
      });

      cleanupFn = () => {
        cancelAnimationFrame(rafId);
        resizeObserver.disconnect();
        canvas.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        canvas.removeEventListener('lostpointercapture', onPointerUp);
        canvas.removeEventListener('webglcontextlost', onContextLost);
        canvas.removeEventListener('webglcontextrestored', onContextRestored);

        if (rigRef.current) {
          scene.remove(rigRef.current.group);
          disposeObjectTree(rigRef.current.group);
          rigRef.current = null;
        }
        if (outgoingRigRef.current) {
          scene.remove(outgoingRigRef.current.rig.group);
          disposeObjectTree(outgoingRigRef.current.rig.group);
          outgoingRigRef.current = null;
        }
        if (hangarBayRef.current) {
          scene.remove(hangarBayRef.current.group);
          hangarBayRef.current.dispose();
          hangarBayRef.current = null;
        }
        if (legacyPadGroup) {
          scene.remove(legacyPadGroup);
          disposeObjectTree(legacyPadGroup);
        }
        envTex.dispose();
        renderer.dispose();
        rendererRef.current = null;
        if (canvas.parentElement === container) {
          container.removeChild(canvas);
        }
        sceneRef.current = null;
        platformRingMatRef.current = null;
        rimLightRef.current = null;
        prevJetIdRef.current = null;
        setSceneReady(false);
      };
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(initRaf);
      cancelAnimationFrame(shipRaf);
      cleanupFn?.();
    };
  }, [fullScreen]);

  // Swap/update jet mesh cleanly whenever jet, skin, or trail changes after initial mount
  useEffect(() => {
    if (!sceneRef.current || !sceneReady) return;
    mountJetRig(jetId, skinId, trailId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jetId, skinId, trailId]);

  const jet = JETS[jetId];
  const skin = JET_SKINS[skinId];
  const trail = TRAIL_COLORS[trailId];
  const fallbackColor = trail.hex ? trail.cssColor : skin.swatchColor || jet.primaryColor;

  return (
    <div
      className={
        fullScreen
          ? `relative overflow-hidden bg-[#050b14] ${className}`
          : `relative overflow-hidden rounded-sm border border-emerald-500/40 bg-[#030812] ${className}`
      }
    >
      <div
        ref={mountRef}
        className={`h-full w-full touch-none select-none cursor-grab active:cursor-grabbing transition-opacity duration-250 ease-out ${
          sceneReady ? 'opacity-100' : 'opacity-0'
        }`}
        aria-label={`3D Hangar preview of ${jet.name}`}
      />

      {webglLost && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#050b14] p-4">
          <svg viewBox="0 0 180 120" className="w-44 h-32" aria-hidden="true">
            <polygon
              points="90,10 112,56 164,88 112,84 102,104 90,94 78,104 68,84 16,88 68,56"
              fill={fallbackColor}
              fillOpacity="0.22"
              stroke={fallbackColor}
              strokeWidth="2.5"
            />
            <circle cx="90" cy="54" r="7" fill={fallbackColor} />
          </svg>
        </div>
      )}

      {children}
    </div>
  );
};
