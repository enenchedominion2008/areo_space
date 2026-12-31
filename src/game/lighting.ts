import * as THREE from 'three';
import type { ResolvedGraphicsQuality } from './graphics';

export interface CinematicLightRig {
  sunKeyLight: THREE.DirectionalLight;
  fillHemi: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  engineAccentLight: THREE.PointLight;
  hasEngineLight: boolean;
  applyQuality: (quality: ResolvedGraphicsQuality, isSoftwareGl: boolean) => void;
}

/**
 * Generates an offline, procedural orbital deep-space environment map for
 * physically based metallic and canopy glass reflections via PMREMGenerator.
 * Combines a dark slate-indigo void, a sharp blazing solar key disc, a cool
 * atmospheric planet-limb bounce below, and soft edge rim strips.
 */
export function createSpaceEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  const disposables: Array<THREE.BufferGeometry | THREE.Material> = [];

  const track = <T extends THREE.BufferGeometry | THREE.Material>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Subtle dark orbital sky dome gradient (keeps shadowed steel deep & readable)
  const skyGeo = track(new THREE.SphereGeometry(60, 24, 16));
  const skyMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x0b1220,
      side: THREE.BackSide,
    })
  );
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Cool upper nebula wash (soft slate-cyan zenith bounce)
  const zenithGeo = track(new THREE.CircleGeometry(38, 24));
  const zenithMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x3b6ea5,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    })
  );
  const zenith = new THREE.Mesh(zenithGeo, zenithMat);
  zenith.position.set(-4, 34, -8);
  zenith.lookAt(0, 0, 0);
  envScene.add(zenith);

  // Sharp blazing solar disc aligned with the directional sun key light
  const sunCoreGeo = track(new THREE.SphereGeometry(4.2, 20, 14));
  const sunCoreMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const sunCore = new THREE.Mesh(sunCoreGeo, sunCoreMat);
  sunCore.position.set(22, 26, 18);
  envScene.add(sunCore);

  const sunCoronaGeo = track(new THREE.SphereGeometry(11.5, 20, 14));
  const sunCoronaMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffd2a1,
      transparent: true,
      opacity: 0.52,
    })
  );
  const sunCorona = new THREE.Mesh(sunCoronaGeo, sunCoronaMat);
  sunCorona.position.set(22, 26, 18);
  envScene.add(sunCorona);

  // Cool planetary-limb bounce panel beneath & behind for underside specular separation
  const planetBounceGeo = track(new THREE.PlaneGeometry(52, 22));
  const planetBounceMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x2f5f8f,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    })
  );
  const planetBounce = new THREE.Mesh(planetBounceGeo, planetBounceMat);
  planetBounce.position.set(-8, -22, -16);
  planetBounce.lookAt(0, 0, 0);
  envScene.add(planetBounce);

  // Cool crisp rim strip matching the backlight for sharp metallic bevel highlights
  const rimStripGeo = track(new THREE.PlaneGeometry(28, 10));
  const rimStripMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x9ed0ff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    })
  );
  const rimStrip = new THREE.Mesh(rimStripGeo, rimStripMat);
  rimStrip.position.set(-24, 14, -22);
  rimStrip.lookAt(0, 0, 0);
  envScene.add(rimStrip);

  // Subtle warm opposing edge strip for cockpit glass & flank contours
  const flankGeo = track(new THREE.PlaneGeometry(24, 7));
  const flankMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffebd2,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
    })
  );
  const flank = new THREE.Mesh(flankGeo, flankMat);
  flank.position.set(28, 6, -6);
  flank.lookAt(0, 0, 0);
  envScene.add(flank);

  // Crisp metallic horizon band so tapered wings & beveled fuselage catch sweeping reflections
  const horizonBandGeo = track(new THREE.CylinderGeometry(52, 52, 5.5, 48, 1, true));
  const horizonBandMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x6ea4d8,
      transparent: true,
      opacity: 0.34,
      side: THREE.BackSide,
    })
  );
  const horizonBand = new THREE.Mesh(horizonBandGeo, horizonBandMat);
  horizonBand.position.set(0, -1.5, 0);
  envScene.add(horizonBand);

  // Overhead studio-like narrow specular bar to make beveled leading edges gleam
  const topBarGeo = track(new THREE.PlaneGeometry(42, 4.5));
  const topBarMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xe6f2ff,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
    })
  );
  const topBar = new THREE.Mesh(topBarGeo, topBarMat);
  topBar.position.set(0, 32, 6);
  topBar.lookAt(0, 0, 0);
  envScene.add(topBar);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTarget = pmrem.fromScene(envScene, 0.022);
  pmrem.dispose();

  for (const item of disposables) {
    item.dispose();
  }

  return envTarget.texture;
}

/**
 * Configures the cinematic 3-point solar space lighting rig:
 * - Strong warm-white directional sunlight (casts soft shadows on High quality)
 * - Soft cool orbital hemisphere fill so dark sides retain sculpt and detail
 * - Crisp atmospheric rim backlight to separate ship silhouettes from the trench
 * - Subtle local engine accent point light (High quality only)
 */
export function createCinematicLightRig(
  scene: THREE.Scene,
  initialQuality: ResolvedGraphicsQuality,
  isSoftwareGl: boolean
): CinematicLightRig {
  const fillHemi = new THREE.HemisphereLight(0x88b4e8, 0x16202e, 0.56);
  scene.add(fillHemi);

  const sunKeyLight = new THREE.DirectionalLight(0xfff2dc, 3.35);
  sunKeyLight.position.set(18, 22, 16);
  sunKeyLight.shadow.mapSize.set(1024, 1024);
  sunKeyLight.shadow.camera.near = 2;
  sunKeyLight.shadow.camera.far = 68;
  sunKeyLight.shadow.camera.left = -20;
  sunKeyLight.shadow.camera.right = 20;
  sunKeyLight.shadow.camera.top = 18;
  sunKeyLight.shadow.camera.bottom = -18;
  sunKeyLight.shadow.bias = -0.0005;
  sunKeyLight.shadow.normalBias = 0.025;
  scene.add(sunKeyLight);
  scene.add(sunKeyLight.target);

  const rimLight = new THREE.DirectionalLight(0x88c8ff, 1.45);
  rimLight.position.set(-16, 10, -18);
  scene.add(rimLight);

  const engineAccentLight = new THREE.PointLight(0x7cc4ff, 0, 16, 2);
  engineAccentLight.position.set(0, -1.0, 2.2);
  engineAccentLight.visible = true;
  if (!isSoftwareGl) {
    scene.add(engineAccentLight);
    sunKeyLight.castShadow = true;
  }

  const rig: CinematicLightRig = {
    sunKeyLight,
    fillHemi,
    rimLight,
    engineAccentLight,
    hasEngineLight: false,
    applyQuality: (quality: ResolvedGraphicsQuality, softwareGl: boolean) => {
      const highGpu = quality === 'high' && !softwareGl;
      const wantsEngineLight = quality !== 'low' && !softwareGl;
      // Modulate shadow intensity & point-light intensity instead of toggling
      // castShadow / scene.add/remove, which would trigger full PBR shader recompiles.
      if (!softwareGl) {
        sunKeyLight.shadow.intensity = highGpu ? 1.0 : 0.0;
        engineAccentLight.intensity = wantsEngineLight ? 1.9 : 0;
      }
      rig.hasEngineLight = wantsEngineLight;
    },
  };

  rig.applyQuality(initialQuality, isSoftwareGl);

  return rig;
}

/**
 * Enables shadow casting/receiving on opaque PBR hull meshes only, skipping
 * transparent FX bubbles, additive flames, and wireframe overlays.
 */
export function applyPbrShadowFlags(root: THREE.Object3D, cast: boolean, receive: boolean): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!mat) return;
    const isPbr = mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial;
    if (!isPbr || mat.transparent || mat.wireframe) {
      obj.castShadow = false;
      obj.receiveShadow = false;
      return;
    }
    obj.castShadow = cast;
    obj.receiveShadow = receive;
  });
}
