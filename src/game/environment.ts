import * as THREE from 'three';
import { ARENA_THEMES, type ArenaThemeId } from './types';
import {
  applyRadialRingUvs,
  createAtmosphereMaterial,
  createDeepStarTexture,
  createNebulaSkyMaterial,
  createPlanetaryRingTexture,
  createRichPlanetTextures,
  createTrenchFloorTextures,
  createTrenchWallTextures,
  type EnvPbrSet,
} from './envTextures';
import { mergeLineGeometries, mergeNormalizedGeometries } from './geometryMerge';
import type { ResolvedGraphicsQuality } from './graphics';

interface InstancedRingEntry {
  variant: 0 | 1;
  index: number;
  z: number;
  y?: number;
}

interface CelestialMaterialEntry {
  mat: THREE.Material & { opacity: number; transparent: boolean };
  baseOpacity: number;
}

const _tmpMat4 = new THREE.Matrix4();
const _tmpScale = new THREE.Vector3(1, 1, 1);

const _c1 = new THREE.Color();
const _c2 = new THREE.Color();
const _c3 = new THREE.Color();
const _bossBgTint = new THREE.Color(0x1f040b);
const _bossWireTint = new THREE.Color(0xff4d6d);
const _bossStripTint = new THREE.Color(0xfbbf24);

/**
 * 15-Arena 3D Cinematic Sci-Fi Environment with 4 dynamic terrain/side-block modes
 * ('structure' | 'city' | 'waves' | 'void'), detailed metal trench plating with pipes/vents/windows,
 * textured planets with atmosphere halos & soft rings, deep starfield, and faint nebula sky dome.
 */
export class CyberTrenchEnvironment {
  public readonly group = new THREE.Group();
  private scene: THREE.Scene;
  private maxAniso: number;
  private floorPbr: EnvPbrSet;
  private wallPbr: EnvPbrSet;
  private cityFacadeTexture: THREE.CanvasTexture;
  private starTexture: THREE.CanvasTexture;

  // Floor & trench rails (merged to 2 draw calls)
  private floorBaseMesh: THREE.Mesh;
  private floorGridMesh: THREE.Mesh;
  private floorRailMeshes: THREE.Mesh[] = [];
  private floorBaseMat: THREE.MeshStandardMaterial;
  private floorGridMat: THREE.MeshBasicMaterial;
  private railMat: THREE.MeshStandardMaterial;
  private floorConduitMat: THREE.MeshBasicMaterial;
  private floorAlpha = 1;

  // Mode 1: Detailed Industrial Metal Trench Structures (merged + instanced by material/variant)
  private structureGroup = new THREE.Group();
  private structureSolidMat: THREE.MeshStandardMaterial;
  private structurePipeMat: THREE.MeshStandardMaterial;
  private structureTrimMat: THREE.MeshStandardMaterial;
  private structureWireMat: THREE.LineBasicMaterial;
  private structureNeonMat: THREE.MeshBasicMaterial;
  private structureCoreMeshes: THREE.InstancedMesh[] = [];
  private structureDetailMeshes: THREE.InstancedMesh[] = []; // pipes, collars, vent grilles (Med + High)
  private structureSpireMeshes: THREE.InstancedMesh[] = []; // outer towers, braces, masts (High only)
  private canyonEntries: InstancedRingEntry[] = [];
  private structureAlpha = 1;

  // Mode 2: Towering Cyberpunk Megacity Skyscrapers (merged + instanced by material/variant)
  private cityGroup = new THREE.Group();
  private cityBuildingMat: THREE.MeshStandardMaterial;
  private cityWireMat: THREE.LineBasicMaterial;
  private cityNeonMat: THREE.MeshBasicMaterial;
  private cityFgMeshes: THREE.InstancedMesh[] = [];
  private cityBgMeshes: THREE.InstancedMesh[] = []; // secondary deep skyline towers (High only)
  private cityEdgeLines: Array<{ line: THREE.LineSegments; z: number }> = []; // wireframe rims (High only)
  private cityEntries: InstancedRingEntry[] = [];
  private cityAlpha = 0;

  // Mode 3: Animated 3D Cyber-Waves floor + instanced flanking wave-crest ridges
  private waveGroup = new THREE.Group();
  private waveGeo: THREE.PlaneGeometry;
  private waveSurfaceMat: THREE.MeshStandardMaterial;
  private waveWireMat: THREE.MeshBasicMaterial;
  private waveCrestSolidMat: THREE.MeshStandardMaterial;
  private waveCrestWireMat: THREE.LineBasicMaterial;
  private waveCrestNeonMat: THREE.MeshBasicMaterial;
  private waveCrestMeshes: THREE.InstancedMesh[] = [];
  private waveEdgeLines: Array<{ line: THREE.LineSegments; z: number }> = [];
  private waveEntries: InstancedRingEntry[] = [];
  private waveAlpha = 0;
  private wavePhase = 0;
  private waveNormalTick = 0;

  private tunnelArchMesh!: THREE.InstancedMesh;
  private tunnelArchZs: number[] = [];
  private tunnelArchMat: THREE.MeshStandardMaterial;
  private stars: THREE.Points;
  private farStars: THREE.Points;
  private readonly nearStarTotal = 1400;
  private readonly farStarTotal = 950;
  private nebulaMat: THREE.ShaderMaterial;
  private tunnelOpacity = 0;
  private bossBlend = 0;
  private chaseDim = 0;
  private emeraldFillBlend = 0;
  private targetThemeId: ArenaThemeId = 'emerald_trench';
  private quality: ResolvedGraphicsQuality = 'medium';

  // Celestial Skyscape Groups per Arena with smooth alpha + horizon transitions
  private celestialGroups: Record<ArenaThemeId, THREE.Group>;
  private celestialMaterials: Record<ArenaThemeId, CelestialMaterialEntry[]>;
  private celestialAlphas: Record<ArenaThemeId, number>;
  private animatedBodies: Array<{ obj: THREE.Object3D; speedX?: number; speedY: number; speedZ?: number }> = [];

  private readonly blockSpacing = 18;
  private readonly blockPairs = 15;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    this.scene = scene;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    const initialTheme = ARENA_THEMES[this.targetThemeId];

    // ─── Cached Offline Procedural PBR Maps ──────────────────────────────────────
    this.floorPbr = createTrenchFloorTextures(this.maxAniso);
    this.wallPbr = createTrenchWallTextures(this.maxAniso);
    this.starTexture = createDeepStarTexture();

    this.cityFacadeTexture = this.createCityFacadeTexture();
    this.cityFacadeTexture.repeat.set(2, 4);
    this.cityFacadeTexture.anisotropy = Math.min(4, this.maxAniso);

    // ─── Deep-Space Faint Nebula Sky Dome ────────────────────────────────────────
    this.nebulaMat = createNebulaSkyMaterial(initialTheme.wireHex, initialTheme.cliffEmissiveHex);
    const nebulaDome = new THREE.Mesh(new THREE.SphereGeometry(285, 32, 20), this.nebulaMat);
    nebulaDome.position.set(0, 0, -40);
    this.group.add(nebulaDome);

    // ─── Under-ship Metal Trench Deck & Coolant Rails ────────────────────────────
    const floorGeo = new THREE.PlaneGeometry(54, 320);
    this.floorBaseMat = new THREE.MeshStandardMaterial({
      map: this.floorPbr.map,
      bumpMap: this.floorPbr.bumpMap,
      bumpScale: 0.14,
      roughnessMap: this.floorPbr.roughnessMap,
      emissiveMap: this.floorPbr.emissiveMap,
      emissive: new THREE.Color(initialTheme.gridColor),
      emissiveIntensity: 0.38,
      color: new THREE.Color(0x94a3b8),
      metalness: 0.78,
      roughness: 0.68,
      envMapIntensity: 1.25,
      transparent: true,
      opacity: 1,
    });
    this.floorBaseMesh = new THREE.Mesh(floorGeo, this.floorBaseMat);
    this.floorBaseMesh.rotation.x = -Math.PI / 2;
    this.floorBaseMesh.position.set(0, -7.84, -65);
    this.floorBaseMesh.receiveShadow = true;
    this.group.add(this.floorBaseMesh);

    // Subtle thin recessed guidance seam strip (replaces bright green additive grid demo)
    const centerStripGeo = new THREE.PlaneGeometry(0.45, 320);
    this.floorGridMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(initialTheme.gridColor),
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.floorGridMesh = new THREE.Mesh(centerStripGeo, this.floorGridMat);
    this.floorGridMesh.rotation.x = -Math.PI / 2;
    this.floorGridMesh.position.set(0, -7.8, -65);
    this.group.add(this.floorGridMesh);

    // Heavy Machined Side Deck Guide Rails & Pressurized Coolant Pipes
    this.railMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.86,
      roughness: 0.36,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 1,
    });
    this.floorConduitMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(initialTheme.gridColor),
      transparent: true,
      opacity: 0.42,
    });
    // Merged rails/pipes/conduits -> 2 draw calls total instead of 6
    const railParts: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const conduitParts: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    for (const xPos of [-13.5, 13.5]) {
      const sign = Math.sign(xPos);
      const mRail = new THREE.Matrix4().makeTranslation(xPos, -7.67, -65);
      railParts.push({ geometry: new THREE.BoxGeometry(0.55, 0.34, 320), matrix: mRail });

      const mPipe = new THREE.Matrix4().compose(
        new THREE.Vector3(xPos + sign * 1.15, -7.45, -65),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
        new THREE.Vector3(1, 1, 1)
      );
      railParts.push({ geometry: new THREE.CylinderGeometry(0.28, 0.28, 320, 10), matrix: mPipe });

      const mCond = new THREE.Matrix4().makeTranslation(xPos - sign * 0.28, -7.48, -65);
      conduitParts.push({ geometry: new THREE.BoxGeometry(0.08, 0.08, 320), matrix: mCond });
    }
    const mergedRailMesh = new THREE.Mesh(mergeNormalizedGeometries(railParts), this.railMat);
    const mergedConduitMesh = new THREE.Mesh(mergeNormalizedGeometries(conduitParts), this.floorConduitMat);
    this.group.add(mergedRailMesh, mergedConduitMesh);
    this.floorRailMeshes.push(mergedRailMesh, mergedConduitMesh);

    // ─── Mode 1: Detailed Industrial Metal Trench Structures ─────────────────────
    this.structureSolidMat = new THREE.MeshStandardMaterial({
      map: this.wallPbr.map,
      bumpMap: this.wallPbr.bumpMap,
      bumpScale: 0.16,
      roughnessMap: this.wallPbr.roughnessMap,
      emissiveMap: this.wallPbr.emissiveMap,
      color: 0xaab4c0,
      emissive: new THREE.Color(0xfff1d6),
      emissiveIntensity: 0.62,
      roughness: 0.62,
      metalness: 0.74,
      envMapIntensity: 1.25,
      transparent: true,
      opacity: 1,
    });
    this.structurePipeMat = new THREE.MeshStandardMaterial({
      color: 0x3b4452,
      metalness: 0.88,
      roughness: 0.34,
      envMapIntensity: 1.4,
      transparent: true,
      opacity: 1,
    });
    this.structureTrimMat = new THREE.MeshStandardMaterial({
      color: 0x202731,
      metalness: 0.78,
      roughness: 0.48,
      envMapIntensity: 1.1,
      transparent: true,
      opacity: 1,
    });
    this.structureWireMat = new THREE.LineBasicMaterial({
      color: initialTheme.wireHex,
      transparent: true,
      opacity: 0.12,
    });
    this.structureNeonMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(initialTheme.gridColor),
      transparent: true,
      opacity: 0.56,
    });

    // Build 2 merged variants (even/odd) split into core wall (all tiers),
    // inner pipes/vents (Med+High), and outer superstructure spires (High only).
    const variantCounts: [number, number] = [0, 0];
    for (let i = 0; i < this.blockPairs; i++) {
      const variant = (i % 2) as 0 | 1;
      const idx = variantCounts[variant]++;
      this.canyonEntries.push({ variant, index: idx, z: 66 - i * this.blockSpacing });
    }
    for (const variant of [0, 1] as const) {
      const count = variantCounts[variant];
      const parts = this.buildCanyonVariantGeometries(variant);
      const coreSolidIM = new THREE.InstancedMesh(parts.coreSolid, this.structureSolidMat, count);
      const coreTrimIM = new THREE.InstancedMesh(parts.coreTrim, this.structureTrimMat, count);
      const coreMarkerIM = new THREE.InstancedMesh(parts.coreMarker, this.structureNeonMat, count);
      const detailPipeIM = new THREE.InstancedMesh(parts.detailPipe, this.structurePipeMat, count);
      const detailTrimIM = new THREE.InstancedMesh(parts.detailTrim, this.structureTrimMat, count);
      const spireSolidIM = new THREE.InstancedMesh(parts.spireSolid, this.structureSolidMat, count);
      const spireTrimIM = new THREE.InstancedMesh(parts.spireTrim, this.structureTrimMat, count);
      const spirePipeIM = new THREE.InstancedMesh(parts.spirePipe, this.structurePipeMat, count);
      const spireMarkerIM = new THREE.InstancedMesh(parts.spireMarker, this.structureNeonMat, count);

      for (const im of [
        coreSolidIM,
        coreTrimIM,
        coreMarkerIM,
        detailPipeIM,
        detailTrimIM,
        spireSolidIM,
        spireTrimIM,
        spirePipeIM,
        spireMarkerIM,
      ]) {
        im.frustumCulled = false;
        this.structureGroup.add(im);
      }
      this.structureCoreMeshes.push(coreSolidIM, coreTrimIM, coreMarkerIM);
      this.structureDetailMeshes.push(detailPipeIM, detailTrimIM);
      this.structureSpireMeshes.push(spireSolidIM, spireTrimIM, spirePipeIM, spireMarkerIM);
    }
    this.syncCanyonInstances();
    this.group.add(this.structureGroup);

    // ─── Mode 2: Towering Cyberpunk Megacity Skyscrapers ─────────────────────────
    this.cityBuildingMat = new THREE.MeshStandardMaterial({
      map: this.cityFacadeTexture,
      emissiveMap: this.cityFacadeTexture,
      color: initialTheme.cliffColorHex,
      emissive: new THREE.Color(initialTheme.gridColor),
      emissiveIntensity: 0.42,
      roughness: 0.34,
      metalness: 0.78,
      envMapIntensity: 0.85,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.cityWireMat = new THREE.LineBasicMaterial({
      color: initialTheme.wireHex,
      transparent: true,
      opacity: 0,
    });
    this.cityNeonMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(initialTheme.gridColor),
      transparent: true,
      opacity: 0,
    });

    // Build 2 merged city variants split into foreground towers (all tiers),
    // background skyline towers (High only), and merged wireframe rims (High only).
    const cityCounts: [number, number] = [0, 0];
    for (let i = 0; i < this.blockPairs; i++) {
      const variant = (i % 2) as 0 | 1;
      const idx = cityCounts[variant]++;
      this.cityEntries.push({ variant, index: idx, z: 66 - i * this.blockSpacing });
    }
    const cityEdgeGeos: THREE.BufferGeometry[] = [];
    for (const variant of [0, 1] as const) {
      const count = cityCounts[variant];
      const parts = this.buildCityVariantGeometries(variant);
      cityEdgeGeos.push(parts.edges);
      const fgBldIM = new THREE.InstancedMesh(parts.fgBuilding, this.cityBuildingMat, count);
      const fgNeonIM = new THREE.InstancedMesh(parts.fgNeon, this.cityNeonMat, count);
      const bgBldIM = new THREE.InstancedMesh(parts.bgBuilding, this.cityBuildingMat, count);
      const bgNeonIM = new THREE.InstancedMesh(parts.bgNeon, this.cityNeonMat, count);
      for (const im of [fgBldIM, fgNeonIM, bgBldIM, bgNeonIM]) {
        im.frustumCulled = false;
        this.cityGroup.add(im);
      }
      this.cityFgMeshes.push(fgBldIM, fgNeonIM);
      this.cityBgMeshes.push(bgBldIM, bgNeonIM);
    }
    for (let i = 0; i < this.blockPairs; i++) {
      const z = 66 - i * this.blockSpacing;
      const line = new THREE.LineSegments(cityEdgeGeos[i % 2], this.cityWireMat);
      line.position.z = z;
      this.cityGroup.add(line);
      this.cityEdgeLines.push({ line, z });
    }
    this.syncCityInstances();
    this.cityGroup.visible = false;
    this.group.add(this.cityGroup);

    // ─── Mode 3: Animated 3D Cyber-Waves & Flanking Crest Ridges ─────────────────
    this.waveGeo = new THREE.PlaneGeometry(76, 290, 34, 48);
    this.waveSurfaceMat = new THREE.MeshStandardMaterial({
      color: initialTheme.cliffColorHex,
      emissive: initialTheme.cliffEmissiveHex,
      emissiveIntensity: 0.34,
      roughness: 0.42,
      metalness: 0.68,
      envMapIntensity: 1.15,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const waveSurfaceMesh = new THREE.Mesh(this.waveGeo, this.waveSurfaceMat);
    waveSurfaceMesh.rotation.x = -Math.PI / 2;
    waveSurfaceMesh.position.set(0, -8.35, -62);
    this.waveGroup.add(waveSurfaceMesh);

    this.waveWireMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(initialTheme.gridColor),
      wireframe: true,
      transparent: true,
      opacity: 0,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    const waveWireMesh = new THREE.Mesh(this.waveGeo, this.waveWireMat);
    waveWireMesh.rotation.x = -Math.PI / 2;
    waveWireMesh.position.set(0, -8.28, -62);
    this.waveGroup.add(waveWireMesh);

    this.waveCrestSolidMat = new THREE.MeshStandardMaterial({
      color: initialTheme.cliffColorHex,
      emissive: initialTheme.cliffEmissiveHex,
      emissiveIntensity: 0.32,
      roughness: 0.42,
      metalness: 0.66,
      envMapIntensity: 1.15,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.waveCrestWireMat = new THREE.LineBasicMaterial({
      color: initialTheme.wireHex,
      transparent: true,
      opacity: 0,
    });
    this.waveCrestNeonMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(initialTheme.gridColor),
      transparent: true,
      opacity: 0,
    });

    const waveCounts: [number, number] = [0, 0];
    for (let i = 0; i < this.blockPairs; i++) {
      const variant = (i % 2) as 0 | 1;
      const idx = waveCounts[variant]++;
      this.waveEntries.push({ variant, index: idx, z: 66 - i * this.blockSpacing, y: 0 });
    }
    const waveEdgeGeos: THREE.BufferGeometry[] = [];
    for (const variant of [0, 1] as const) {
      const count = waveCounts[variant];
      const parts = this.buildWaveVariantGeometries(variant);
      waveEdgeGeos.push(parts.edges);
      const solidIM = new THREE.InstancedMesh(parts.solid, this.waveCrestSolidMat, count);
      const neonIM = new THREE.InstancedMesh(parts.neon, this.waveCrestNeonMat, count);
      solidIM.frustumCulled = false;
      neonIM.frustumCulled = false;
      this.waveGroup.add(solidIM, neonIM);
      this.waveCrestMeshes.push(solidIM, neonIM);
    }
    for (let i = 0; i < this.blockPairs; i++) {
      const z = 66 - i * this.blockSpacing;
      const line = new THREE.LineSegments(waveEdgeGeos[i % 2], this.waveCrestWireMat);
      line.position.z = z;
      this.waveGroup.add(line);
      this.waveEdgeLines.push({ line, z });
    }
    this.syncWaveInstances();
    this.waveGroup.visible = false;
    this.group.add(this.waveGroup);

    // ─── Machined Industrial Steel Tunnel Rib Arches (1 InstancedMesh = 1 draw call!) ─
    this.tunnelArchMat = new THREE.MeshStandardMaterial({
      color: 0x3b4554,
      metalness: 0.85,
      roughness: 0.4,
      envMapIntensity: 1.25,
      transparent: true,
      opacity: 0,
    });
    const archGeo = new THREE.TorusGeometry(16.8, 0.42, 6, 26, Math.PI);
    this.tunnelArchMesh = new THREE.InstancedMesh(archGeo, this.tunnelArchMat, this.blockPairs);
    this.tunnelArchMesh.frustumCulled = false;
    for (let i = 0; i < this.blockPairs; i++) {
      const az = 64 - i * this.blockSpacing;
      this.tunnelArchZs.push(az);
      _tmpMat4.makeTranslation(0, -1.5, az);
      this.tunnelArchMesh.setMatrixAt(i, _tmpMat4);
    }
    this.tunnelArchMesh.instanceMatrix.needsUpdate = true;
    this.tunnelArchMesh.visible = false;
    this.group.add(this.tunnelArchMesh);

    // Build all 15 Celestial Skyscapes
    this.celestialGroups = {
      emerald_trench: this.buildEmeraldCelestials(),
      neon_megacity: this.buildNeonMegacityCelestials(),
      cobalt_tunnel: this.buildCobaltCelestials(),
      cryo_prism: this.buildCryoPrismCelestials(),
      biolum_abyss: this.buildBiolumAbyssCelestials(),
      crimson_magma: this.buildCrimsonCelestials(),
      hyperion_foundry: this.buildHyperionFoundryCelestials(),
      quantum_grid: this.buildQuantumGridCelestials(),
      synthwave_horizon: this.buildSynthwaveHorizonCelestials(),
      violet_void: this.buildVioletGalaxyCelestials(),
      astral_helix: this.buildAstralHelixCelestials(),
      solar_corona: this.buildSolarCoronaCelestials(),
      singularity_horizon: this.buildSingularityCelestials(),
      obsidian_citadel: this.buildObsidianBinaryCelestials(),
      zenith_omega: this.buildZenithOmegaCelestials(),
    };

    this.celestialMaterials = {} as Record<ArenaThemeId, CelestialMaterialEntry[]>;
    this.celestialAlphas = {} as Record<ArenaThemeId, number>;

    (Object.keys(this.celestialGroups) as ArenaThemeId[]).forEach((key) => {
      const g = this.celestialGroups[key];
      const entries: CelestialMaterialEntry[] = [];
      g.traverse((obj) => {
        const mat = (obj as THREE.Mesh).material as
          | (THREE.Material & { opacity: number; transparent: boolean })
          | undefined;
        if (!mat) return;
        if (mat instanceof THREE.ShaderMaterial && mat.uniforms?.uOpacity) {
          mat.transparent = true;
          entries.push({ mat, baseOpacity: mat.uniforms.uOpacity.value as number });
        } else if (typeof mat.opacity === 'number') {
          const baseOpacity = mat.opacity;
          mat.transparent = true;
          entries.push({ mat, baseOpacity });
        }
      });
      this.celestialMaterials[key] = entries;
      const isInitial = key === this.targetThemeId;
      this.celestialAlphas[key] = isInitial ? 1 : 0;
      g.visible = isInitial;
      if (!isInitial) {
        for (const e of entries) {
          if (e.mat instanceof THREE.ShaderMaterial && e.mat.uniforms?.uOpacity) {
            e.mat.uniforms.uOpacity.value = 0;
          } else {
            e.mat.opacity = 0;
          }
        }
      }
      this.group.add(g);
    });

    // ─── Dual-Layer Deep-Space Soft Pinpoint Starfield ───────────────────────────
    const buildStarLayer = (
      count: number,
      minR: number,
      maxR: number,
      size: number,
      opacity: number,
      includeAbyss: boolean
    ): THREE.Points => {
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const c = new THREE.Color();

      for (let i = 0; i < count; i++) {
        if (!includeAbyss || i < Math.floor(count * 0.78)) {
          const angle = Math.random() * Math.PI * 2;
          const radius = minR + Math.random() * (maxR - minR);
          pos[i * 3] = Math.cos(angle) * radius;
          pos[i * 3 + 1] = Math.sin(angle) * radius * 0.8 + 4;
        } else {
          pos[i * 3] = (Math.random() - 0.5) * 150;
          pos[i * 3 + 1] = -11 - Math.random() * 58;
        }
        pos[i * 3 + 2] = -Math.random() * 270 + 80;

        // Authentic stellar color temperatures (cool blue-white, pure white, soft warm gold)
        const tint = Math.random();
        if (tint < 0.45) c.setHex(0xeef6ff);
        else if (tint < 0.72) c.setHex(0xbfdbfe);
        else if (tint < 0.88) c.setHex(0xfef3c7);
        else c.setHex(0xfed7aa);

        const lum = 0.55 + Math.random() * 0.45;
        col[i * 3] = c.r * lum;
        col[i * 3 + 1] = c.g * lum;
        col[i * 3 + 2] = c.b * lum;
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({
        map: this.starTexture,
        size,
        vertexColors: true,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
        fog: false,
      });
      return new THREE.Points(geo, mat);
    };

    this.stars = buildStarLayer(1400, 22, 108, 0.78, 0.92, true);
    this.group.add(this.stars);

    this.farStars = buildStarLayer(950, 95, 220, 1.05, 0.65, false);
    this.group.add(this.farStars);
  }

  private createRichPlanetMesh(
    radius: number,
    baseHex: string,
    bandHex1: string,
    bandHex2: string,
    style: 'gas' | 'rocky' | 'ice' | 'volcanic',
    atmoHex: number,
    seed: number,
    options?: { atmoIntensity?: number; emissiveHex?: number; emissiveIntensity?: number; roughness?: number }
  ): THREE.Group {
    const wrapper = new THREE.Group();
    const { map, bumpMap } = createRichPlanetTextures(baseHex, bandHex1, bandHex2, style, this.maxAniso, seed);
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 36, 26),
      new THREE.MeshStandardMaterial({
        map,
        bumpMap,
        bumpScale: style === 'gas' ? 0.14 : 0.42,
        roughness: options?.roughness ?? (style === 'ice' ? 0.44 : 0.82),
        metalness: style === 'ice' ? 0.15 : 0.04,
        emissive: options?.emissiveHex ?? 0x000000,
        emissiveIntensity: options?.emissiveIntensity ?? 0.0,
        fog: false,
      })
    );
    wrapper.add(body);

    const atmo = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.18, 28, 20),
      createAtmosphereMaterial(atmoHex, options?.atmoIntensity ?? 0.78)
    );
    wrapper.add(atmo);
    return wrapper;
  }

  private createSoftRingMesh(innerR: number, outerR: number, hexColor: string, opacity: number, seed = 42): THREE.Mesh {
    const geo = new THREE.RingGeometry(innerR, outerR, 72, 1);
    applyRadialRingUvs(geo, innerR, outerR);
    const tex = createPlanetaryRingTexture(hexColor, seed);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    });
    return new THREE.Mesh(geo, mat);
  }

  private createPlanetTexture(baseHex: string, bandHex1: string, bandHex2: string): THREE.CanvasTexture {
    return createRichPlanetTextures(baseHex, bandHex1, bandHex2, 'gas', this.maxAniso, 101).map;
  }

  private createGlowSprite(hexColor: string, size: number, opacity = 0.75): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.28, hexColor);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(size, size, 1);
    return sprite;
  }

  private buildEmeraldCelestials(): THREE.Group {
    const g = new THREE.Group();

    const planet = this.createRichPlanetMesh(
      24,
      '#0b3b34',
      '#1e7a69',
      '#68c7a9',
      'gas',
      0x4ade80,
      101,
      { atmoIntensity: 0.72, emissiveHex: 0x052820, emissiveIntensity: 0.25 }
    );
    planet.position.set(-28, 24, -145);
    g.add(planet);
    this.animatedBodies.push({ obj: planet, speedY: 0.04 });

    const ring = this.createSoftRingMesh(30, 46, '#9ce7ce', 0.62, 102);
    ring.position.copy(planet.position);
    ring.rotation.x = Math.PI * 0.42;
    ring.rotation.y = 0.25;
    g.add(ring);

    const moon = this.createRichPlanetMesh(
      7.5,
      '#475569',
      '#64748b',
      '#cbd5e1',
      'rocky',
      0x94a3b8,
      103,
      { atmoIntensity: 0.28, roughness: 0.9 }
    );
    moon.position.set(34, 29, -128);
    g.add(moon);
    this.animatedBodies.push({ obj: moon, speedY: 0.08 });

    return g;
  }

  private buildNeonMegacityCelestials(): THREE.Group {
    const g = new THREE.Group();

    // Giant Orbital Halo Megastation
    const orbitalHalo = new THREE.Mesh(
      new THREE.TorusGeometry(42, 1.35, 8, 64),
      new THREE.MeshBasicMaterial({ color: 0xff2e93, transparent: true, opacity: 0.72, fog: false })
    );
    orbitalHalo.position.set(0, 26, -150);
    orbitalHalo.rotation.x = 1.25;
    orbitalHalo.rotation.y = 0.22;
    g.add(orbitalHalo);
    this.animatedBodies.push({ obj: orbitalHalo, speedY: 0.06, speedZ: 0.14 });

    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(28, 0.75, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.8, fog: false })
    );
    innerRing.position.copy(orbitalHalo.position);
    innerRing.rotation.x = 0.85;
    g.add(innerRing);
    this.animatedBodies.push({ obj: innerRing, speedY: -0.1, speedZ: 0.08 });

    // Distant Holographic Cyber-Skyline Silhouettes (merged to 3 draw calls instead of 22!)
    const towerMat = new THREE.MeshBasicMaterial({ color: 0x16092e, transparent: true, opacity: 0.92, fog: false });
    const beaconPink = new THREE.MeshBasicMaterial({ color: 0xff2e93, transparent: true, opacity: 0.85, fog: false });
    const beaconCyan = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85, fog: false });
    const towerParts: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const pinkParts: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const cyanParts: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];

    for (let i = -5; i <= 5; i++) {
      const h = 24 + ((Math.abs(i) * 11 + 7) % 28);
      const tx = i * 11;
      const ty = -8 + h * 0.5;
      const tz = -138 - (Math.abs(i) % 2) * 14;
      towerParts.push({
        geometry: new THREE.BoxGeometry(6.5, h, 6.5),
        matrix: new THREE.Matrix4().makeTranslation(tx, ty, tz),
      });
      const capPart = {
        geometry: new THREE.BoxGeometry(6.8, 0.7, 6.8),
        matrix: new THREE.Matrix4().makeTranslation(tx, ty + h * 0.5, tz),
      };
      if (i % 2 === 0) pinkParts.push(capPart);
      else cyanParts.push(capPart);
    }
    g.add(new THREE.Mesh(mergeNormalizedGeometries(towerParts), towerMat));
    g.add(new THREE.Mesh(mergeNormalizedGeometries(pinkParts), beaconPink));
    g.add(new THREE.Mesh(mergeNormalizedGeometries(cyanParts), beaconCyan));

    const skyGlow = this.createGlowSprite('#ff2e93', 105, 0.55);
    skyGlow.position.set(0, 22, -155);
    g.add(skyGlow);

    return g;
  }

  private buildCobaltCelestials(): THREE.Group {
    const g = new THREE.Group();

    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(20, 28, 24),
      new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 1, fog: false })
    );
    sun.position.set(0, 26, -152);
    g.add(sun);

    const corona = this.createGlowSprite('#38bdf8', 95, 0.85);
    corona.position.copy(sun.position);
    g.add(corona);

    const icePlanet = this.createRichPlanetMesh(
      12.5,
      '#0c3e5e',
      '#1e6fa3',
      '#9ed5f5',
      'ice',
      0x60a5fa,
      201,
      { atmoIntensity: 0.65, emissiveHex: 0x063858, emissiveIntensity: 0.2 }
    );
    icePlanet.position.set(-40, 18, -125);
    g.add(icePlanet);
    this.animatedBodies.push({ obj: icePlanet, speedY: 0.06 });

    return g;
  }

  private buildCryoPrismCelestials(): THREE.Group {
    const g = new THREE.Group();

    // Pale Cyan Frozen Planet + Atmospheric Halo & Soft Ice Ring
    const cryoPlanet = this.createRichPlanetMesh(
      21,
      '#0e3a4d',
      '#1d7a94',
      '#d4f4ff',
      'ice',
      0x67e8f9,
      301,
      { atmoIntensity: 0.78, emissiveHex: 0x083a4d, emissiveIntensity: 0.24 }
    );
    cryoPlanet.position.set(28, 25, -142);
    g.add(cryoPlanet);
    this.animatedBodies.push({ obj: cryoPlanet, speedY: 0.05 });

    const cryoRing = this.createSoftRingMesh(26, 38, '#bae6fd', 0.52, 302);
    cryoRing.position.copy(cryoPlanet.position);
    cryoRing.rotation.x = Math.PI * 0.44;
    cryoRing.rotation.y = -0.22;
    g.add(cryoRing);

    // Floating Crystalline Ice Octahedron Monoliths
    const prismMat = new THREE.MeshBasicMaterial({
      color: 0xa5f3fc,
      wireframe: true,
      transparent: true,
      opacity: 0.72,
      fog: false,
    });
    const monolithPositions: [number, number, number, number][] = [
      [-36, 22, -118, 6.5],
      [-16, 33, -135, 4.2],
      [44, 14, -112, 5.2],
    ];
    for (const [px, py, pz, r] of monolithPositions) {
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(r, 0), prismMat);
      crystal.scale.set(0.75, 1.85, 0.75);
      crystal.position.set(px, py, pz);
      g.add(crystal);
      this.animatedBodies.push({ obj: crystal, speedY: 0.22, speedZ: 0.06 });
    }

    const aurora = this.createGlowSprite('#67e8f9', 105, 0.65);
    aurora.position.set(-14, 30, -155);
    g.add(aurora);

    return g;
  }

  private buildCrimsonCelestials(): THREE.Group {
    const g = new THREE.Group();

    const redSun = new THREE.Mesh(
      new THREE.SphereGeometry(28, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0xff5522, transparent: true, opacity: 1, fog: false })
    );
    redSun.position.set(16, 20, -155);
    g.add(redSun);

    const sunGlow = this.createGlowSprite('#ff3b00', 110, 0.85);
    sunGlow.position.copy(redSun.position);
    g.add(sunGlow);

    const darkMoon = this.createRichPlanetMesh(
      17,
      '#1f0c0a',
      '#5c1d13',
      '#ea580c',
      'volcanic',
      0xf97316,
      401,
      { atmoIntensity: 0.74, emissiveHex: 0x5c1f0a, emissiveIntensity: 0.34, roughness: 0.85 }
    );
    darkMoon.position.set(8, 22, -130);
    g.add(darkMoon);
    this.animatedBodies.push({ obj: darkMoon, speedY: 0.05 });

    return g;
  }

  private buildQuantumGridCelestials(): THREE.Group {
    const g = new THREE.Group();

    // Giant Nested Rotating Cyber-Tesseract Cube
    const outerCube = new THREE.Mesh(
      new THREE.BoxGeometry(28, 28, 28),
      new THREE.MeshBasicMaterial({
        color: 0x2dd4bf,
        wireframe: true,
        transparent: true,
        opacity: 0.62,
        fog: false,
      })
    );
    outerCube.position.set(0, 24, -140);
    g.add(outerCube);
    this.animatedBodies.push({ obj: outerCube, speedX: 0.12, speedY: 0.18, speedZ: 0.08 });

    const innerCube = new THREE.Mesh(
      new THREE.BoxGeometry(16, 16, 16),
      new THREE.MeshBasicMaterial({
        color: 0xa3e635,
        wireframe: true,
        transparent: true,
        opacity: 0.82,
        fog: false,
      })
    );
    innerCube.position.copy(outerCube.position);
    g.add(innerCube);
    this.animatedBodies.push({ obj: innerCube, speedX: -0.18, speedY: -0.22, speedZ: 0.14 });

    const pulsarGlow = this.createGlowSprite('#2dd4bf', 85, 0.78);
    pulsarGlow.position.copy(outerCube.position);
    g.add(pulsarGlow);

    return g;
  }

  private buildVioletGalaxyCelestials(): THREE.Group {
    const g = new THREE.Group();

    const count = 1800;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const cCore = new THREE.Color(0xfdf4ff);
    const cArm1 = new THREE.Color(0xe879f9);
    const cArm2 = new THREE.Color(0x6366f1);

    for (let i = 0; i < count; i++) {
      const r = Math.pow(Math.random(), 0.75) * 62;
      const arm = i % 3;
      const angle = (arm * Math.PI * 2) / 3 + r * 0.14 + (Math.random() - 0.5) * 0.6;
      pos[i * 3] = Math.cos(angle) * r;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 4.5 * (1 - r / 70);
      pos[i * 3 + 2] = Math.sin(angle) * r;

      const mix = r / 62;
      const chosen = mix < 0.2 ? cCore : arm % 2 === 0 ? cArm1 : cArm2;
      col[i * 3] = chosen.r;
      col[i * 3 + 1] = chosen.g;
      col[i * 3 + 2] = chosen.b;
    }

    const galGeo = new THREE.BufferGeometry();
    galGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    galGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const galaxy = new THREE.Points(
      galGeo,
      new THREE.PointsMaterial({
        size: 0.85,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    galaxy.position.set(0, 28, -148);
    galaxy.rotation.x = 0.65;
    galaxy.rotation.z = -0.22;
    g.add(galaxy);
    this.animatedBodies.push({ obj: galaxy, speedY: 0.08 });

    const coreGlow = this.createGlowSprite('#d946ef', 55, 0.72);
    coreGlow.position.copy(galaxy.position);
    g.add(coreGlow);

    const moon1 = this.createRichPlanetMesh(
      9.5,
      '#2e104d',
      '#6b21a8',
      '#d8b4fe',
      'gas',
      0xc084fc,
      501,
      { atmoIntensity: 0.62, emissiveHex: 0x3b0764, emissiveIntensity: 0.24 }
    );
    moon1.position.set(-42, 16, -120);
    g.add(moon1);
    this.animatedBodies.push({ obj: moon1, speedY: 0.09 });

    return g;
  }

  private buildSolarCoronaCelestials(): THREE.Group {
    const g = new THREE.Group();

    const flareStar = new THREE.Mesh(
      new THREE.SphereGeometry(24, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0xfef9c3, transparent: true, opacity: 1, fog: false })
    );
    flareStar.position.set(-14, 24, -152);
    g.add(flareStar);

    const glow = this.createGlowSprite('#fb923c', 125, 0.88);
    glow.position.copy(flareStar.position);
    g.add(glow);

    // Dual Orbiting Dyson Collector Rings around the star
    const cRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(34, 0.65, 6, 48),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.78, fog: false })
    );
    cRing1.position.copy(flareStar.position);
    cRing1.rotation.x = 1.1;
    g.add(cRing1);
    this.animatedBodies.push({ obj: cRing1, speedY: 0.12, speedZ: 0.1 });

    const cRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(40, 0.45, 6, 48),
      new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.65, fog: false })
    );
    cRing2.position.copy(flareStar.position);
    cRing2.rotation.y = 0.75;
    g.add(cRing2);
    this.animatedBodies.push({ obj: cRing2, speedY: -0.14, speedZ: 0.08 });

    return g;
  }

  private buildSingularityCelestials(): THREE.Group {
    const g = new THREE.Group();

    // Supermassive Black Hole Core + Swirling Accretion Disk
    const eventHorizon = new THREE.Mesh(
      new THREE.SphereGeometry(16, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0x020104, transparent: true, opacity: 1, fog: false })
    );
    eventHorizon.position.set(0, 24, -146);
    g.add(eventHorizon);

    const photonRing = new THREE.Mesh(
      new THREE.TorusGeometry(17.5, 0.85, 10, 64),
      new THREE.MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.92, fog: false })
    );
    photonRing.position.copy(eventHorizon.position);
    g.add(photonRing);

    const accretionDisk = this.createSoftRingMesh(21, 48, '#fb7185', 0.68, 601);
    accretionDisk.position.copy(eventHorizon.position);
    accretionDisk.rotation.x = Math.PI * 0.44;
    accretionDisk.rotation.y = 0.18;
    g.add(accretionDisk);
    this.animatedBodies.push({ obj: accretionDisk, speedY: 0.04, speedZ: 0.25 });

    const outerLensing = this.createGlowSprite('#f43f5e', 110, 0.72);
    outerLensing.position.copy(eventHorizon.position);
    g.add(outerLensing);

    return g;
  }

  private buildObsidianBinaryCelestials(): THREE.Group {
    const g = new THREE.Group();

    for (const [sx, sy, rad] of [
      [-26, 30, 14],
      [28, 22, 10],
    ]) {
      const sun = new THREE.Mesh(
        new THREE.SphereGeometry(rad, 24, 20),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 1, fog: false })
      );
      sun.position.set(sx, sy, -155);
      g.add(sun);

      const glow = this.createGlowSprite('#fbbf24', rad * 4.2, 0.82);
      glow.position.copy(sun.position);
      g.add(glow);
    }

    const dyson = this.createRichPlanetMesh(
      19,
      '#241d17',
      '#6b4423',
      '#d97706',
      'rocky',
      0xf59e0b,
      701,
      { atmoIntensity: 0.52, roughness: 0.52 }
    );
    dyson.position.set(0, 21, -135);
    g.add(dyson);
    this.animatedBodies.push({ obj: dyson, speedY: 0.05 });

    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(26, 0.55, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.92, fog: false })
    );
    ring1.position.copy(dyson.position);
    ring1.rotation.x = 1.1;
    g.add(ring1);
    this.animatedBodies.push({ obj: ring1, speedY: 0.14, speedZ: 0.08 });

    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(29, 0.4, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.75, fog: false })
    );
    ring2.position.copy(dyson.position);
    ring2.rotation.y = 0.8;
    g.add(ring2);
    this.animatedBodies.push({ obj: ring2, speedY: -0.1, speedZ: 0.12 });

    return g;
  }

  private buildBiolumAbyssCelestials(): THREE.Group {
    const g = new THREE.Group();

    const abyssOrb = this.createRichPlanetMesh(
      22,
      '#063233',
      '#147d78',
      '#7eeae0',
      'gas',
      0x2dd4bf,
      801,
      { atmoIntensity: 0.72, emissiveHex: 0x0a4a47, emissiveIntensity: 0.25 }
    );
    abyssOrb.position.set(-24, 24, -148);
    g.add(abyssOrb);
    this.animatedBodies.push({ obj: abyssOrb, speedY: 0.05 });

    // Bioluminescent Jellyfish-like Orbital Energy Rings
    for (let r = 0; r < 3; r++) {
      const bioRing = new THREE.Mesh(
        new THREE.TorusGeometry(26 + r * 5.5, 0.38, 8, 48),
        new THREE.MeshBasicMaterial({
          color: r % 2 === 0 ? 0x2dd4bf : 0x38bdf8,
          transparent: true,
          opacity: 0.65 - r * 0.12,
          fog: false,
        })
      );
      bioRing.position.copy(abyssOrb.position);
      bioRing.rotation.x = 1.2 + r * 0.28;
      bioRing.rotation.y = r * 0.4;
      g.add(bioRing);
      this.animatedBodies.push({ obj: bioRing, speedY: (r % 2 === 0 ? 1 : -1) * 0.12, speedZ: 0.08 });
    }

    const sporeGlow = this.createGlowSprite('#2dd4bf', 100, 0.65);
    sporeGlow.position.set(18, 20, -140);
    g.add(sporeGlow);

    return g;
  }

  private buildHyperionFoundryCelestials(): THREE.Group {
    const g = new THREE.Group();

    const forgeCore = new THREE.Mesh(
      new THREE.SphereGeometry(19, 28, 22),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.96, fog: false })
    );
    forgeCore.position.set(0, 24, -150);
    g.add(forgeCore);

    const forgeGlow = this.createGlowSprite('#f59e0b', 110, 0.8);
    forgeGlow.position.copy(forgeCore.position);
    g.add(forgeGlow);

    // Massive Industrial Orbital Gantry Rings
    const gantry1 = new THREE.Mesh(
      new THREE.TorusGeometry(32, 1.4, 6, 36),
      new THREE.MeshBasicMaterial({ color: 0x451a03, transparent: true, opacity: 0.9, fog: false })
    );
    gantry1.position.copy(forgeCore.position);
    gantry1.rotation.x = 1.05;
    g.add(gantry1);
    this.animatedBodies.push({ obj: gantry1, speedY: 0.08, speedZ: 0.07 });

    const gantryTrim = new THREE.Mesh(
      new THREE.TorusGeometry(33.5, 0.35, 6, 36),
      new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.85, fog: false })
    );
    gantryTrim.position.copy(forgeCore.position);
    gantryTrim.rotation.x = 1.05;
    g.add(gantryTrim);
    this.animatedBodies.push({ obj: gantryTrim, speedY: 0.08, speedZ: 0.07 });

    const gantry2 = new THREE.Mesh(
      new THREE.TorusGeometry(25, 0.8, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, wireframe: true, transparent: true, opacity: 0.6, fog: false })
    );
    gantry2.position.copy(forgeCore.position);
    gantry2.rotation.y = 0.75;
    g.add(gantry2);
    this.animatedBodies.push({ obj: gantry2, speedX: 0.06, speedY: -0.14 });

    return g;
  }

  private buildSynthwaveHorizonCelestials(): THREE.Group {
    const g = new THREE.Group();

    // Classic Retro Synthwave Horizon Sun + Horizontal Scan Bands
    const synthSun = new THREE.Mesh(
      new THREE.CircleGeometry(30, 48),
      new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.92, fog: false })
    );
    synthSun.position.set(0, 18, -158);
    g.add(synthSun);

    const innerSun = new THREE.Mesh(
      new THREE.CircleGeometry(22, 48),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.88, fog: false })
    );
    innerSun.position.set(0, 20, -157);
    g.add(innerSun);

    // Horizon Scan Cutout Bars merged into 1 draw call
    const barMat = new THREE.MeshBasicMaterial({ color: 0x130318, transparent: true, opacity: 0.96, fog: false });
    const barParts: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    for (let b = 0; b < 5; b++) {
      barParts.push({
        geometry: new THREE.BoxGeometry(64, 1.2 + b * 0.35, 0.5),
        matrix: new THREE.Matrix4().makeTranslation(0, 4 + b * 3.8, -156),
      });
    }
    g.add(new THREE.Mesh(mergeNormalizedGeometries(barParts), barMat));

    // Floating Neon Synthwave Pyramid Monoliths
    const pyMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.7,
      fog: false,
    });
    for (const [px, py, pz, s] of [
      [-38, 12, -125, 8],
      [38, 14, -128, 9],
    ]) {
      const pyMesh = new THREE.Mesh(new THREE.ConeGeometry(s, s * 1.4, 4), pyMat);
      pyMesh.position.set(px, py, pz);
      g.add(pyMesh);
      this.animatedBodies.push({ obj: pyMesh, speedY: 0.16 });
    }

    const synthGlow = this.createGlowSprite('#f472b6', 120, 0.72);
    synthGlow.position.set(0, 20, -160);
    g.add(synthGlow);

    return g;
  }

  private buildAstralHelixCelestials(): THREE.Group {
    const g = new THREE.Group();

    const pulsar = new THREE.Mesh(
      new THREE.OctahedronGeometry(12, 1),
      new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.96, fog: false })
    );
    pulsar.position.set(0, 26, -150);
    g.add(pulsar);
    this.animatedBodies.push({ obj: pulsar, speedY: 0.25, speedZ: 0.14 });

    // Cosmic Helix Energy Rings spiraling outward
    for (let i = 0; i < 6; i++) {
      const helixRing = new THREE.Mesh(
        new THREE.TorusGeometry(16 + i * 3.5, 0.32, 6, 36),
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0x818cf8 : 0xfbbf24,
          transparent: true,
          opacity: 0.75 - i * 0.08,
          fog: false,
        })
      );
      helixRing.position.set(Math.sin(i * 0.9) * 8, 25 + Math.cos(i * 0.9) * 5, -148 + i * 4);
      helixRing.rotation.x = 0.7 + i * 0.22;
      helixRing.rotation.y = i * 0.35;
      g.add(helixRing);
      this.animatedBodies.push({ obj: helixRing, speedX: 0.05, speedY: (i % 2 === 0 ? 1 : -1) * 0.18 });
    }

    const helixGlow = this.createGlowSprite('#818cf8', 110, 0.78);
    helixGlow.position.copy(pulsar.position);
    g.add(helixGlow);

    return g;
  }

  private buildZenithOmegaCelestials(): THREE.Group {
    const g = new THREE.Group();

    // Final Sector White-Dwarf Nexus Core & Concentric Warp Stargates
    const whiteStar = new THREE.Mesh(
      new THREE.SphereGeometry(20, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 1, fog: false })
    );
    whiteStar.position.set(0, 25, -155);
    g.add(whiteStar);

    const starGlow = this.createGlowSprite('#67e8f9', 135, 0.9);
    starGlow.position.copy(whiteStar.position);
    g.add(starGlow);

    const gateConfigs: [number, number, number, number][] = [
      [30, 0.65, 0x67e8f9, 0.18],
      [38, 0.5, 0xe2e8f0, -0.14],
      [46, 0.45, 0xfbbf24, 0.1],
    ];
    for (let i = 0; i < gateConfigs.length; i++) {
      const [radius, tube, color, spd] = gateConfigs[i];
      const gate = new THREE.Mesh(
        new THREE.TorusGeometry(radius, tube, 8, 64),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, fog: false })
      );
      gate.position.copy(whiteStar.position);
      gate.rotation.x = 0.95 + i * 0.35;
      gate.rotation.y = i * 0.5;
      g.add(gate);
      this.animatedBodies.push({ obj: gate, speedX: spd * 0.5, speedY: spd, speedZ: -spd * 0.6 });
    }

    return g;
  }

  public setTheme(themeId: ArenaThemeId): void {
    this.targetThemeId = themeId;
  }

  public setQuality(q: ResolvedGraphicsQuality): void {
    this.quality = q;
    const isHigh = q === 'high';
    const isLow = q === 'low';

    // Structure detail tiers: Low = clean core walls, Med = + pipes/vents, High = + outer spires
    for (const im of this.structureDetailMeshes) im.visible = !isLow;
    for (const im of this.structureSpireMeshes) im.visible = isHigh;

    // City detail tiers: Low/Med = foreground skyline only, High = + secondary deep towers & wireframe rims
    for (const im of this.cityBgMeshes) im.visible = isHigh;
    for (const e of this.cityEdgeLines) e.line.visible = isHigh;

    // Wave detail tiers: hide crisp wireframe edges on Low/Med
    for (const e of this.waveEdgeLines) e.line.visible = isHigh;

    // Starfield draw counts
    this.stars.geometry.setDrawRange(0, isHigh ? this.nearStarTotal : isLow ? 460 : 780);
    this.farStars.visible = !isLow;
    if (!isLow) {
      this.farStars.geometry.setDrawRange(0, isHigh ? this.farStarTotal : 450);
    }
  }

  private syncCanyonInstances(): void {
    for (const e of this.canyonEntries) {
      _tmpMat4.makeTranslation(0, 0, e.z);
      const base3 = e.variant * 3;
      const base2 = e.variant * 2;
      const base4 = e.variant * 4;
      this.structureCoreMeshes[base3].setMatrixAt(e.index, _tmpMat4);
      this.structureCoreMeshes[base3 + 1].setMatrixAt(e.index, _tmpMat4);
      this.structureCoreMeshes[base3 + 2].setMatrixAt(e.index, _tmpMat4);
      this.structureDetailMeshes[base2].setMatrixAt(e.index, _tmpMat4);
      this.structureDetailMeshes[base2 + 1].setMatrixAt(e.index, _tmpMat4);
      this.structureSpireMeshes[base4].setMatrixAt(e.index, _tmpMat4);
      this.structureSpireMeshes[base4 + 1].setMatrixAt(e.index, _tmpMat4);
      this.structureSpireMeshes[base4 + 2].setMatrixAt(e.index, _tmpMat4);
      this.structureSpireMeshes[base4 + 3].setMatrixAt(e.index, _tmpMat4);
    }
    for (const im of this.structureCoreMeshes) im.instanceMatrix.needsUpdate = true;
    for (const im of this.structureDetailMeshes) im.instanceMatrix.needsUpdate = true;
    for (const im of this.structureSpireMeshes) im.instanceMatrix.needsUpdate = true;
  }

  private syncCityInstances(): void {
    for (const e of this.cityEntries) {
      _tmpMat4.makeTranslation(0, 0, e.z);
      const b = e.variant * 2;
      this.cityFgMeshes[b].setMatrixAt(e.index, _tmpMat4);
      this.cityFgMeshes[b + 1].setMatrixAt(e.index, _tmpMat4);
      this.cityBgMeshes[b].setMatrixAt(e.index, _tmpMat4);
      this.cityBgMeshes[b + 1].setMatrixAt(e.index, _tmpMat4);
    }
    for (const im of this.cityFgMeshes) im.instanceMatrix.needsUpdate = true;
    for (const im of this.cityBgMeshes) im.instanceMatrix.needsUpdate = true;
  }

  private syncWaveInstances(): void {
    for (const e of this.waveEntries) {
      _tmpMat4.makeTranslation(0, e.y ?? 0, e.z);
      const b = e.variant * 2;
      this.waveCrestMeshes[b].setMatrixAt(e.index, _tmpMat4);
      this.waveCrestMeshes[b + 1].setMatrixAt(e.index, _tmpMat4);
    }
    for (const im of this.waveCrestMeshes) im.instanceMatrix.needsUpdate = true;
  }

  private createGridMaskTexture(
    lineWidth: number,
    subDiv: number,
    transparentBg: boolean
  ): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    if (transparentBg) {
      ctx.clearRect(0, 0, size, size);
    } else {
      ctx.fillStyle = '#0c111a';
      ctx.fillRect(0, 0, size, size);
    }

    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = transparentBg ? 0.28 : 0.2;
    ctx.lineWidth = 1.5;
    const step = size / subDiv;
    for (let i = 1; i < subDiv; i++) {
      const p = i * step;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    // Cyber circuit node dots at grid intersections
    if (transparentBg) {
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.55;
      ctx.fillRect(0, 0, 7, 7);
    }

    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = lineWidth;
    ctx.strokeRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private createCityFacadeTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#050811';
    ctx.fillRect(0, 0, size, size);

    // Subtle structural panel seams
    ctx.strokeStyle = '#182235';
    ctx.lineWidth = 2;
    for (let y = 0; y < size; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }

    // Lit cyberpunk skyscraper window grids (white/grayscale so emissive tint colors them cleanly)
    const cols = 8;
    const rows = 16;
    const cellW = size / cols;
    const cellH = size / rows;
    for (let r = 0; r < rows; r++) {
      // Occasional bright full-floor neon skyband
      const isBand = r === 4 || r === 11;
      for (let c = 0; c < cols; c++) {
        const hash = (r * 37 + c * 17 + 13) % 11;
        if (!isBand && hash < 4) continue;
        const brightness = isBand ? 0.95 : hash > 8 ? 0.9 : 0.48 + (hash % 4) * 0.12;
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = brightness;
        ctx.fillRect(c * cellW + 5, r * cellH + 4, cellW - 10, cellH - 8);
      }
    }

    ctx.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private buildCanyonVariantGeometries(seed: number) {
    const bayLen = this.blockSpacing - 0.5;
    const coreSolid: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const coreTrim: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const coreMarker: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const detailPipe: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const detailTrim: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const spireSolid: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const spireTrim: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const spirePipe: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const spireMarker: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];

    const mRotX90 = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));

    for (const side of [-1, 1]) {
      const h1 = 6.5 + ((seed * 7 + (side > 0 ? 3 : 1)) % 7);
      const w1 = 8.4 + ((seed * 3) % 4);
      const innerFaceX = side * 16.5;
      const wallX = side * (16.5 + w1 * 0.5);

      coreSolid.push({
        geometry: new THREE.BoxGeometry(w1, h1, bayLen),
        matrix: new THREE.Matrix4().makeTranslation(wallX, -7.8 + h1 * 0.5, 0),
      });
      coreTrim.push({
        geometry: new THREE.BoxGeometry(w1 + 0.5, 0.55, bayLen),
        matrix: new THREE.Matrix4().makeTranslation(wallX - side * 0.15, -7.8 + h1 + 0.2, 0),
      });
      for (const rz of [-bayLen * 0.42, 0, bayLen * 0.42]) {
        coreTrim.push({
          geometry: new THREE.BoxGeometry(0.9, h1 + 0.3, 0.85),
          matrix: new THREE.Matrix4().makeTranslation(innerFaceX - side * 0.22, -7.8 + h1 * 0.5, rz),
        });
      }
      for (const mz of [-4.5, 4.5]) {
        coreMarker.push({
          geometry: new THREE.BoxGeometry(0.14, 0.12, 1.35),
          matrix: new THREE.Matrix4().makeTranslation(innerFaceX - side * 0.34, -7.8 + h1 + 0.02, mz),
        });
      }

      // Secondary inner details (pipes, collars, exhaust vent grilles -> Med + High)
      for (const [py, pr] of [
        [-5.6, 0.34],
        [-4.25, 0.22],
      ]) {
        detailPipe.push({
          geometry: new THREE.CylinderGeometry(pr, pr, bayLen + 0.3, 10),
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(innerFaceX - side * 0.62, py, 0),
            mRotX90,
            _tmpScale
          ),
        });
        for (const cz of [-5.2, 5.2]) {
          detailTrim.push({
            geometry: new THREE.TorusGeometry(pr + 0.06, 0.06, 6, 10),
            matrix: new THREE.Matrix4().makeTranslation(innerFaceX - side * 0.62, py, cz),
          });
        }
      }

      if ((seed + (side > 0 ? 1 : 0)) % 2 === 1) {
        detailTrim.push({
          geometry: new THREE.BoxGeometry(0.45, 2.2, 4.4),
          matrix: new THREE.Matrix4().makeTranslation(innerFaceX - side * 0.08, -7.8 + h1 * 0.68, 0),
        });
        const qSlat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, side * 0.35));
        for (let lv = -2; lv <= 2; lv++) {
          detailPipe.push({
            geometry: new THREE.BoxGeometry(0.55, 0.14, 3.9),
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(innerFaceX - side * 0.16, -7.8 + h1 * 0.68 + lv * 0.38, 0),
              qSlat,
              _tmpScale
            ),
          });
        }
      }

      // Outer industrial superstructure spires (High only)
      if ((seed + (side > 0 ? 1 : 0)) % 2 === 0) {
        const h2 = 13 + ((seed * 5) % 9);
        const sx = side * 25.5;
        spireSolid.push({
          geometry: new THREE.BoxGeometry(6.8, h2, 8.8),
          matrix: new THREE.Matrix4().makeTranslation(sx, -7.8 + h2 * 0.5, -2),
        });
        spireTrim.push({
          geometry: new THREE.BoxGeometry(4.4, 2.1, 5.2),
          matrix: new THREE.Matrix4().makeTranslation(sx, -7.8 + h2 + 1.0, -2),
        });
        for (const bz of [-4.3, 4.3]) {
          spireTrim.push({
            geometry: new THREE.BoxGeometry(0.65, h2, 0.65),
            matrix: new THREE.Matrix4().makeTranslation(sx - side * 3.25, -7.8 + h2 * 0.5, -2 + bz),
          });
        }
        spirePipe.push({
          geometry: new THREE.CylinderGeometry(0.08, 0.16, 4.8, 8),
          matrix: new THREE.Matrix4().makeTranslation(sx, -7.8 + h2 + 4.2, -2),
        });
        spireMarker.push({
          geometry: new THREE.SphereGeometry(0.26, 8, 8),
          matrix: new THREE.Matrix4().makeTranslation(sx, -7.8 + h2 + 6.7, -2),
        });
      }
    }

    return {
      coreSolid: mergeNormalizedGeometries(coreSolid),
      coreTrim: mergeNormalizedGeometries(coreTrim),
      coreMarker: mergeNormalizedGeometries(coreMarker),
      detailPipe: mergeNormalizedGeometries(detailPipe),
      detailTrim: mergeNormalizedGeometries(detailTrim),
      spireSolid: mergeNormalizedGeometries(spireSolid),
      spireTrim: mergeNormalizedGeometries(spireTrim),
      spirePipe: mergeNormalizedGeometries(spirePipe),
      spireMarker: mergeNormalizedGeometries(spireMarker),
    };
  }

  private buildCityVariantGeometries(seed: number) {
    const fgBuilding: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const fgNeon: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const bgBuilding: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const bgNeon: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const edges: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];

    for (const side of [-1, 1]) {
      const sideBias = side > 0 ? 5 : 2;
      fgBuilding.push({
        geometry: new THREE.BoxGeometry(4.2, 1.4, this.blockSpacing - 0.6),
        matrix: new THREE.Matrix4().makeTranslation(side * 16.2, -7.1, 0),
      });
      fgNeon.push({
        geometry: new THREE.BoxGeometry(0.22, 0.24, this.blockSpacing - 1.2),
        matrix: new THREE.Matrix4().makeTranslation(side * 14.15, -6.25, 0),
      });

      const w1 = 5.4 + ((seed * 3 + sideBias) % 3) * 0.9;
      const d1 = 7.6 + ((seed * 5 + sideBias) % 4) * 1.1;
      const h1 = 14 + ((seed * 7 + sideBias * 3) % 13);
      const x1 = side * (17.2 + w1 * 0.5);
      const z1 = ((seed % 3) - 1) * 1.6;
      const geo1 = new THREE.BoxGeometry(w1, h1, d1);
      const m1 = new THREE.Matrix4().makeTranslation(x1, -7.8 + h1 * 0.5, z1);
      fgBuilding.push({ geometry: geo1, matrix: m1 });
      edges.push({ geometry: new THREE.EdgesGeometry(geo1), matrix: m1 });

      fgNeon.push({
        geometry: new THREE.BoxGeometry(0.22, h1 - 1.2, 0.24),
        matrix: new THREE.Matrix4().makeTranslation(
          x1 - side * (w1 * 0.5 + 0.04),
          -7.8 + h1 * 0.5,
          z1 + d1 * 0.42
        ),
      });
      fgNeon.push({
        geometry: new THREE.BoxGeometry(w1 + 0.24, 0.36, d1 + 0.24),
        matrix: new THREE.Matrix4().makeTranslation(x1, -7.8 + h1 - 0.4, z1),
      });

      const hTop = 4.2 + ((seed * 3 + sideBias) % 5);
      const topGeo = new THREE.BoxGeometry(w1 * 0.66, hTop, d1 * 0.66);
      const mTop = new THREE.Matrix4().makeTranslation(x1, -7.8 + h1 + hTop * 0.5, z1);
      fgBuilding.push({ geometry: topGeo, matrix: mTop });
      edges.push({ geometry: new THREE.EdgesGeometry(topGeo), matrix: mTop });

      if ((seed + (side > 0 ? 1 : 0)) % 2 === 0) {
        fgBuilding.push({
          geometry: new THREE.CylinderGeometry(0.08, 0.18, 5.4, 6),
          matrix: new THREE.Matrix4().makeTranslation(x1, -7.8 + h1 + hTop + 2.7, z1),
        });
        fgNeon.push({
          geometry: new THREE.SphereGeometry(0.38, 8, 8),
          matrix: new THREE.Matrix4().makeTranslation(x1, -7.8 + h1 + hTop + 5.5, z1),
        });
      }

      // Secondary deep skyline megatower (High only)
      const w2 = 7.2 + ((seed + sideBias) % 3);
      const d2 = 9.5 + ((seed * 2) % 4);
      const h2 = 22 + ((seed * 11 + sideBias * 5) % 16);
      const x2 = side * (26.5 + w2 * 0.5);
      const z2 = -3.5 + (seed % 2) * 5;
      const geo2 = new THREE.BoxGeometry(w2, h2, d2);
      const m2 = new THREE.Matrix4().makeTranslation(x2, -7.8 + h2 * 0.5, z2);
      bgBuilding.push({ geometry: geo2, matrix: m2 });
      bgNeon.push({
        geometry: new THREE.BoxGeometry(w2 + 0.25, 0.45, d2 + 0.25),
        matrix: new THREE.Matrix4().makeTranslation(x2, -7.8 + h2 * 0.72, z2),
      });
    }

    return {
      fgBuilding: mergeNormalizedGeometries(fgBuilding),
      fgNeon: mergeNormalizedGeometries(fgNeon),
      bgBuilding: mergeNormalizedGeometries(bgBuilding),
      bgNeon: mergeNormalizedGeometries(bgNeon),
      edges: mergeLineGeometries(edges),
    };
  }

  private buildWaveVariantGeometries(seed: number) {
    const solid: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const neon: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    const edges: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];

    for (const side of [-1, 1]) {
      const bias = side > 0 ? 3 : 1;
      const h1 = 7.5 + ((seed * 5 + bias * 2) % 6);
      const crestGeo = new THREE.ConeGeometry(4.8, h1, 4);
      const m1 = new THREE.Matrix4().compose(
        new THREE.Vector3(side * 18.5, -6.5 + h1 * 0.35, 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI * 0.25, side * 0.36)),
        new THREE.Vector3(0.85, 1, 1.85)
      );
      solid.push({ geometry: crestGeo, matrix: m1 });
      edges.push({ geometry: new THREE.EdgesGeometry(crestGeo), matrix: m1 });

      neon.push({
        geometry: new THREE.BoxGeometry(0.24, 0.24, this.blockSpacing * 0.78),
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(side * (16.4 + (seed % 2) * 0.8), -3.8 + ((seed * 3 + bias) % 3) * 0.9, 0),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(side * 0.08, 0, 0)),
          _tmpScale
        ),
      });

      if ((seed + bias) % 2 === 0) {
        const h2 = 11 + ((seed * 7 + bias) % 7);
        const swellGeo = new THREE.ConeGeometry(6.2, h2, 4);
        const m2 = new THREE.Matrix4().compose(
          new THREE.Vector3(side * 27.5, -6.5 + h2 * 0.38, -2.5),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI * 0.25, side * 0.28)),
          new THREE.Vector3(0.95, 1, 2.0)
        );
        solid.push({ geometry: swellGeo, matrix: m2 });
        edges.push({ geometry: new THREE.EdgesGeometry(swellGeo), matrix: m2 });
      }
    }

    return {
      solid: mergeNormalizedGeometries(solid),
      neon: mergeNormalizedGeometries(neon),
      edges: mergeLineGeometries(edges),
    };
  }

  public update(
    dt: number,
    scrollSpeed: number,
    themeId: ArenaThemeId,
    bossActive = false,
    chaseCamActive = false
  ): void {
    this.setTheme(themeId);
    const theme = ARENA_THEMES[this.targetThemeId];
    const mode = theme.structureMode;
    const colorLerp = 1 - Math.exp(-2.4 * dt);

    // Smoothly ramp boss battle atmosphere & front-facing chase view dimming
    this.bossBlend = THREE.MathUtils.damp(this.bossBlend, bossActive ? 1 : 0, 1.85, dt);
    if (this.bossBlend < 0.002 && !bossActive) this.bossBlend = 0;
    this.chaseDim = THREE.MathUtils.damp(this.chaseDim, chaseCamActive ? 1 : 0, 2.8, dt);
    if (this.chaseDim < 0.002 && !chaseCamActive) this.chaseDim = 0;

    this.emeraldFillBlend = THREE.MathUtils.damp(
      this.emeraldFillBlend,
      theme.id === 'emerald_trench' ? 1 : 0,
      2.2,
      dt
    );
    if (this.emeraldFillBlend < 0.002 && theme.id !== 'emerald_trench') this.emeraldFillBlend = 0;

    // Smoothly interpolate all palette colors, fog & lighting between arenas and boss encounters
    _c1.setHex(theme.bgHex).lerp(_bossBgTint, this.bossBlend * 0.52);
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.lerp(_c1, colorLerp);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.lerp(_c1, colorLerp);
      const baseFog = Math.max(0.0085, theme.fogDensity * 1.18);
      const targetFog =
        baseFog * (1 - this.emeraldFillBlend * 0.22) * (1 + this.bossBlend * 0.25);
      this.scene.fog.density = THREE.MathUtils.damp(this.scene.fog.density, targetFog, 2.2, dt);
    }

    // Subtle nebula dome tint tracks active sector palette without washing out deep space
    _c2.setHex(theme.wireHex).lerp(_bossWireTint, this.bossBlend * 0.48);
    this.nebulaMat.uniforms.uColorA.value.lerp(_c2.clone().multiplyScalar(0.38), colorLerp);
    _c3.setHex(theme.cliffEmissiveHex).lerp(_bossBgTint, this.bossBlend * 0.55);
    this.nebulaMat.uniforms.uColorB.value.lerp(_c3.clone().multiplyScalar(0.55), colorLerp);

    // Subtle theme tint on metal deck plate reflections & pinprick edge lights (never bright green wash)
    _c1.set(0x7c8a9c).lerp(new THREE.Color(theme.floorBgColor), 0.36).lerp(_bossBgTint, this.bossBlend * 0.32);
    this.floorBaseMat.color.lerp(_c1, colorLerp);

    _c1.set(theme.gridColor).lerp(_bossStripTint, this.bossBlend * 0.32);
    this.floorBaseMat.emissive.lerp(_c1, colorLerp);
    this.floorGridMat.color.lerp(_c1, colorLerp);
    this.floorConduitMat.color.lerp(_c1, colorLerp);
    this.structureNeonMat.color.lerp(_c1, colorLerp);
    this.cityNeonMat.color.lerp(_c1, colorLerp);

    _c3.set(theme.gridColor).lerp(_bossStripTint, this.bossBlend * 0.14);
    this.waveWireMat.color.lerp(_c3, colorLerp);
    this.waveCrestNeonMat.color.lerp(_c3, colorLerp);

    _c2.setHex(theme.wireHex).lerp(_bossWireTint, this.bossBlend * 0.48);
    this.structureWireMat.color.lerp(_c2, colorLerp);
    this.cityWireMat.color.lerp(_c2, colorLerp);
    this.waveCrestWireMat.color.lerp(_c2, colorLerp);

    _c1.set(0x475569).lerp(new THREE.Color(theme.cliffColorHex), 0.25);
    if (this.emeraldFillBlend > 0) {
      _c1.lerp(_c3.set(0x3a846c), this.emeraldFillBlend * 0.48);
    }
    this.railMat.color.lerp(_c1, colorLerp);
    this.tunnelArchMat.color.lerp(_c1, colorLerp);

    _c1.set(0x8894a4).lerp(new THREE.Color(theme.cliffColorHex), 0.28);
    if (this.emeraldFillBlend > 0) {
      _c1.lerp(_c3.set(0xa4c9bc), this.emeraldFillBlend * 0.36);
    }
    this.structureSolidMat.color.lerp(_c1, colorLerp);
    _c1.set(0x3b4452);
    if (this.emeraldFillBlend > 0) {
      _c1.lerp(_c3.set(0x568274), this.emeraldFillBlend * 0.52);
    }
    this.structurePipeMat.color.lerp(_c1, colorLerp);
    _c1.set(0x202731);
    if (this.emeraldFillBlend > 0) {
      _c1.lerp(_c3.set(0x346153), this.emeraldFillBlend * 0.58);
    }
    this.structureTrimMat.color.lerp(_c1, colorLerp);
    _c1.setHex(theme.cliffColorHex);
    this.cityBuildingMat.color.lerp(_c1, colorLerp);
    this.waveSurfaceMat.color.lerp(_c1, colorLerp);
    this.waveCrestSolidMat.color.lerp(_c1, colorLerp);

    _c2.setHex(theme.cliffEmissiveHex).lerp(_bossBgTint, this.bossBlend * 0.45);
    this.waveSurfaceMat.emissive.lerp(_c2, colorLerp);
    this.waveCrestSolidMat.emissive.lerp(_c2, colorLerp);

    // City windows glow cleanly in active arena accent color
    _c3.set(theme.gridColor).lerp(_bossStripTint, this.bossBlend * 0.38);
    this.cityBuildingMat.emissive.lerp(_c3, colorLerp);

    // ─── Smooth Cross-Fades Between Structure / City / Waves / Void ──────────────
    const targetFloor = mode === 'structure' || mode === 'city' ? 1 : 0;
    const targetStructure = mode === 'structure' ? 1 : 0;
    const targetCity = mode === 'city' ? 1 : 0;
    const targetWave = mode === 'waves' ? 1 : 0;

    this.floorAlpha = THREE.MathUtils.damp(this.floorAlpha, targetFloor, 1.85, dt);
    this.structureAlpha = THREE.MathUtils.damp(this.structureAlpha, targetStructure, 1.85, dt);
    this.cityAlpha = THREE.MathUtils.damp(this.cityAlpha, targetCity, 1.85, dt);
    this.waveAlpha = THREE.MathUtils.damp(this.waveAlpha, targetWave, 1.85, dt);

    if (this.floorAlpha < 0.005) this.floorAlpha = 0;
    else if (this.floorAlpha > 0.995) this.floorAlpha = 1;
    if (this.structureAlpha < 0.005) this.structureAlpha = 0;
    else if (this.structureAlpha > 0.995) this.structureAlpha = 1;
    if (this.cityAlpha < 0.005) this.cityAlpha = 0;
    else if (this.cityAlpha > 0.995) this.cityAlpha = 1;
    if (this.waveAlpha < 0.005) this.waveAlpha = 0;
    else if (this.waveAlpha > 0.995) this.waveAlpha = 1;

    // Apply Floor & Rail Visibility / Fade
    const floorVisible = this.floorAlpha > 0.008;
    this.floorBaseMesh.visible = floorVisible;
    this.floorGridMesh.visible = floorVisible;
    for (let i = 0; i < this.floorRailMeshes.length; i++) {
      this.floorRailMeshes[i].visible = floorVisible;
    }
    const floorOpaque = this.floorAlpha >= 0.995;
    this.floorBaseMat.opacity = this.floorAlpha;
    this.floorBaseMat.transparent = !floorOpaque;
    this.floorBaseMat.depthWrite = this.floorAlpha > 0.95;
    this.floorBaseMat.emissiveIntensity =
      (0.38 + this.emeraldFillBlend * 0.26) * this.floorAlpha * (1 - this.chaseDim * 0.35);
    this.floorGridMat.opacity =
      (0.16 + this.emeraldFillBlend * 0.16) * this.floorAlpha * (1 - this.chaseDim * 0.4);
    this.railMat.opacity = this.floorAlpha;
    this.railMat.transparent = !floorOpaque;
    this.railMat.depthWrite = this.floorAlpha > 0.95;
    this.floorConduitMat.opacity =
      (0.42 + this.emeraldFillBlend * 0.44) * this.floorAlpha * (1 - this.chaseDim * 0.3);

    // Apply Mode 1: Detailed Industrial Metal Trench Walls
    this.structureGroup.visible = this.structureAlpha > 0.008;
    if (this.structureGroup.visible) {
      const structOpaque = this.structureAlpha >= 0.995;
      this.structureGroup.position.y = (1 - this.structureAlpha) * -18;
      this.structureSolidMat.opacity = this.structureAlpha;
      this.structureSolidMat.transparent = !structOpaque;
      this.structureSolidMat.depthWrite = this.structureAlpha > 0.95;
      this.structureSolidMat.emissiveIntensity = 0.62 + this.emeraldFillBlend * 0.32;
      this.structurePipeMat.opacity = this.structureAlpha;
      this.structurePipeMat.transparent = !structOpaque;
      this.structurePipeMat.depthWrite = this.structureAlpha > 0.95;
      this.structureTrimMat.opacity = this.structureAlpha;
      this.structureTrimMat.transparent = !structOpaque;
      this.structureTrimMat.depthWrite = this.structureAlpha > 0.95;
      this.structureWireMat.opacity = (0.12 + this.emeraldFillBlend * 0.14) * this.structureAlpha;
      this.structureNeonMat.opacity = (0.56 + this.emeraldFillBlend * 0.32) * this.structureAlpha;
    }

    // Apply Mode 2: Megacity Skyscrapers (restore opaque queue for early-Z culling when fully faded in)
    this.cityGroup.visible = this.cityAlpha > 0.008;
    if (this.cityGroup.visible) {
      const cityOpaque = this.cityAlpha >= 0.995;
      this.cityGroup.position.y = (1 - this.cityAlpha) * -24;
      this.cityBuildingMat.opacity = this.cityAlpha;
      this.cityBuildingMat.transparent = !cityOpaque;
      this.cityBuildingMat.depthWrite = this.cityAlpha > 0.95;
      this.cityWireMat.opacity = 0.14 * this.cityAlpha;
      this.cityNeonMat.opacity = 0.62 * this.cityAlpha;
      this.cityNeonMat.transparent = !cityOpaque;
    }

    // Apply Mode 3: Animated 3D Cyber-Waves + Crest Ridges (softened glow during boss/chase camera)
    this.waveGroup.visible = this.waveAlpha > 0.008;
    this.wavePhase += scrollSpeed * dt * 0.145;
    if (this.waveGroup.visible) {
      const waveGlowMult = (1 - this.bossBlend * 0.25) * (1 - this.chaseDim * 0.5);
      this.waveGroup.position.y = (1 - this.waveAlpha) * -14;
      this.waveSurfaceMat.opacity = 0.9 * this.waveAlpha;
      this.waveSurfaceMat.depthWrite = this.waveAlpha > 0.95;
      this.waveSurfaceMat.emissiveIntensity = 0.34 * waveGlowMult;
      this.waveWireMat.opacity = 0.22 * this.waveAlpha * waveGlowMult;
      this.waveCrestSolidMat.opacity = 0.94 * this.waveAlpha;
      this.waveCrestSolidMat.depthWrite = this.waveAlpha > 0.95;
      this.waveCrestSolidMat.emissiveIntensity = 0.32 * waveGlowMult;
      this.waveCrestWireMat.opacity = 0.18 * this.waveAlpha * waveGlowMult;
      this.waveCrestNeonMat.opacity = 0.45 * this.waveAlpha * waveGlowMult;

      // Deform wave terrain vertices smoothly (skip expensive normal recompute on Low!)
      const wavePos = this.waveGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < wavePos.count; i++) {
        const vx = wavePos.getX(i);
        const vy = wavePos.getY(i);
        const absX = Math.abs(vx);
        const flank = absX <= 8.5 ? 0 : absX >= 26.5 ? 1 : (absX - 8.5) / 18;
        const centerWave =
          0.62 * Math.sin(vx * 0.24 + this.wavePhase * 0.55) +
          0.72 * Math.cos(vy * 0.13 + this.wavePhase);
        const flankWave =
          flank *
          (2.55 * Math.sin(vy * 0.11 + this.wavePhase * 0.95 + absX * 0.09) +
            1.4 * Math.cos(vx * 0.32 - this.wavePhase * 0.7));
        wavePos.setZ(i, centerWave + flankWave + flank * 1.35);
      }
      wavePos.needsUpdate = true;
      this.waveNormalTick++;
      if (this.quality === 'high' || (this.quality === 'medium' && this.waveNormalTick % 2 === 0)) {
        this.waveGeo.computeVertexNormals();
      }
    }

    // Smooth cross-fade & horizon slide across Celestial Skyscapes
    (Object.keys(this.celestialGroups) as ArenaThemeId[]).forEach((key) => {
      const targetAlpha = key === this.targetThemeId ? 1 : 0;
      const prevAlpha = this.celestialAlphas[key];
      const nextAlpha = THREE.MathUtils.damp(prevAlpha, targetAlpha, 2.1, dt);
      const clampedAlpha = nextAlpha < 0.005 ? 0 : nextAlpha > 0.995 ? 1 : nextAlpha;
      this.celestialAlphas[key] = clampedAlpha;

      const group = this.celestialGroups[key];
      if (clampedAlpha <= 0) {
        group.visible = false;
      } else {
        group.visible = true;
        group.position.y = (1 - clampedAlpha) * -18;
        const entries = this.celestialMaterials[key];
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          if (entry.mat instanceof THREE.ShaderMaterial && entry.mat.uniforms?.uOpacity) {
            entry.mat.uniforms.uOpacity.value = entry.baseOpacity * clampedAlpha;
          } else {
            entry.mat.opacity = entry.baseOpacity * clampedAlpha;
          }
        }
      }
    });

    // Rotate planets, moons, suns, Dyson rings, tesseract & spiral galaxy (accelerates smoothly during boss fights)
    const celestialSpeedMult = 1 + this.bossBlend * 1.15;
    for (const item of this.animatedBodies) {
      if (item.speedX) item.obj.rotation.x += item.speedX * celestialSpeedMult * dt;
      item.obj.rotation.y += item.speedY * celestialSpeedMult * dt;
      if (item.speedZ) item.obj.rotation.z += item.speedZ * celestialSpeedMult * dt;
    }

    // Scroll all floor PBR deck maps in lockstep (plane length 320, repeat.y = 24 -> 0.075 UV/unit)
    const floorUvStep = scrollSpeed * dt * (24 / 320);
    this.floorPbr.map.offset.y -= floorUvStep;
    this.floorPbr.bumpMap.offset.y -= floorUvStep;
    this.floorPbr.roughnessMap.offset.y -= floorUvStep;
    if (this.floorPbr.emissiveMap) this.floorPbr.emissiveMap.offset.y -= floorUvStep;

    const wrapLimit = 76;
    const totalDepth = this.blockPairs * this.blockSpacing;
    if (this.structureGroup.visible) {
      for (const e of this.canyonEntries) {
        e.z += scrollSpeed * dt;
        if (e.z > wrapLimit) e.z -= totalDepth;
      }
      this.syncCanyonInstances();
    }

    if (this.cityGroup.visible) {
      const showEdges = this.quality === 'high';
      for (let i = 0; i < this.cityEntries.length; i++) {
        const e = this.cityEntries[i];
        e.z += scrollSpeed * dt;
        if (e.z > wrapLimit) e.z -= totalDepth;
        const edgeObj = this.cityEdgeLines[i];
        edgeObj.z = e.z;
        edgeObj.line.position.z = e.z;
        // Skip distant skyscraper wireframe draws hidden deep in fog
        edgeObj.line.visible = showEdges && e.z > -115;
      }
      this.syncCityInstances();
    }

    if (this.waveGroup.visible) {
      for (let i = 0; i < this.waveEntries.length; i++) {
        const e = this.waveEntries[i];
        e.z += scrollSpeed * dt;
        if (e.z > wrapLimit) e.z -= totalDepth;
        e.y = Math.sin(e.z * 0.09 + this.wavePhase) * 1.05;
        this.waveEdgeLines[i].z = e.z;
        this.waveEdgeLines[i].line.position.z = e.z;
        this.waveEdgeLines[i].line.position.y = e.y;
      }
      this.syncWaveInstances();
    }

    const baseTunnelOpacity = theme.hasTunnel ? 0.88 : 0.0;
    const targetTunnelOpacity = Math.min(0.95, baseTunnelOpacity + this.bossBlend * (mode === 'void' ? 0.0 : 0.1));
    this.tunnelOpacity = THREE.MathUtils.damp(this.tunnelOpacity, targetTunnelOpacity, 2.2, dt);
    this.tunnelArchMat.opacity = this.tunnelOpacity;
    this.tunnelArchMat.depthWrite = this.tunnelOpacity > 0.9;
    this.tunnelArchMesh.visible = this.tunnelOpacity > 0.02;
    if (this.tunnelArchMesh.visible) {
      for (let i = 0; i < this.tunnelArchZs.length; i++) {
        let az = this.tunnelArchZs[i] + scrollSpeed * dt;
        if (az > wrapLimit) az -= totalDepth;
        this.tunnelArchZs[i] = az;
        _tmpMat4.makeTranslation(0, -1.5, az);
        this.tunnelArchMesh.setMatrixAt(i, _tmpMat4);
      }
      this.tunnelArchMesh.instanceMatrix.needsUpdate = true;
    }

    const posAttr = this.stars.geometry.attributes.position as THREE.BufferAttribute;
    const starSpeed = scrollSpeed * (0.72 + this.bossBlend * 0.25);
    const activeNearCount = this.stars.geometry.drawRange.count;
    const nearLimit = Math.min(posAttr.count, activeNearCount > 0 ? activeNearCount : posAttr.count);
    for (let i = 0; i < nearLimit; i++) {
      let z = posAttr.getZ(i) + starSpeed * dt;
      if (z > 80) {
        z -= 270;
      }
      posAttr.setZ(i, z);
    }
    posAttr.needsUpdate = true;

    if (this.farStars.visible) {
      const farAttr = this.farStars.geometry.attributes.position as THREE.BufferAttribute;
      const farSpeed = scrollSpeed * 0.16;
      const activeFarCount = this.farStars.geometry.drawRange.count;
      const farLimit = Math.min(farAttr.count, activeFarCount > 0 ? activeFarCount : farAttr.count);
      for (let i = 0; i < farLimit; i++) {
        let z = farAttr.getZ(i) + farSpeed * dt;
        if (z > 80) {
          z -= 270;
        }
        farAttr.setZ(i, z);
      }
      farAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.floorPbr.map.dispose();
    this.floorPbr.bumpMap.dispose();
    this.floorPbr.roughnessMap.dispose();
    this.floorPbr.emissiveMap?.dispose();
    this.wallPbr.map.dispose();
    this.wallPbr.bumpMap.dispose();
    this.wallPbr.roughnessMap.dispose();
    this.wallPbr.emissiveMap?.dispose();
    this.starTexture.dispose();
    this.cityFacadeTexture.dispose();
    this.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments || (obj as THREE.Points).isPoints) {
        const renderable = obj as THREE.Mesh;
        renderable.geometry?.dispose();
        if (Array.isArray(renderable.material)) {
          renderable.material.forEach((m) => m.dispose());
        } else {
          renderable.material?.dispose();
        }
      }
    });
  }
}
