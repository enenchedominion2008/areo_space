import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { AudioEngine } from './audio';
import { CyberTrenchEnvironment } from './environment';
import { LivingEnvironmentSet } from './envLiving';
import {
  CinematicEffectsSystem,
  createInstancedLaserSheathMaterial,
  updateEffectsShaderTime,
} from './effects';
import { HazardsAndEventsSystem } from './hazardsAndEvents';
import { SpecialPowersController } from './specials';
import { PerfOverlay } from './perfOverlay';
import {
  POWERUP_SPECS,
  SPECIAL_ENEMY_KINDS,
  generateLevelMissions,
  type ActivePowerUpHud,
  type BadgeId,
  type LevelMission,
  type PowerUpKind,
} from './packDefs';
import {
  loadGraphicsQuality,
  saveGraphicsQuality,
  type GraphicsQuality,
  type ResolvedGraphicsQuality,
} from './graphics';
import { applyPbrShadowFlags, createCinematicLightRig, createSpaceEnvironmentMap, type CinematicLightRig } from './lighting';
import { updateShipShaderTime } from './hullTextures';
import { triggerShieldRipple, updateShieldRipple } from './shieldShader';
import {
  createAreaHazardVisuals,
  createBombMesh,
  createCallsignSprite,
  createEnemyModel,
  createFragmentMesh,
  createPlayerShip,
  createWingmanEscortMesh,
  disposeObjectTree,
  setEnemyHitFlash,
  type AreaHazardVisuals,
  type EnemyRig,
  type PlayerShipRig,
} from './models';
import {
  ARENA_THEMES,
  JET_SKINS,
  JETS,
  LEVELS,
  TRAIL_COLORS,
  type ArenaThemeId,
  type BombKind,
  type CyberModId,
  type EnemyBoltPattern,
  type EnemyKind,
  type FragmentKind,
  type GameCheckpointPayload,
  type GamePhase,
  type HudSnapshot,
  type JetId,
  type JetSkinId,
  type PilotProfile,
  type RadarBlip,
  type TrailColorId,
  type WeaponPattern,
} from './types';
import type {
  CoopAreaHazardPayload,
  CoopBoltVisual,
  CoopClientToServerMessage,
  CoopEnemyBoltPayload,
  CoopMatchEndPayload,
  CoopPlayerFlightState,
  CoopServerToClientMessage,
  CoopWorldSync,
  RoomPlayerInfo,
} from './multiplayerTypes';
import type { TutorialStepId } from './tutorial';

// Reusable scratch math objects (zero per-frame allocations)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _boltColor = new THREE.Color();
const _whiteColor = new THREE.Color(0xffffff);
const _rimNormalColor = new THREE.Color(0x88c8ff);
const _rimBossColor = new THREE.Color(0xff6a45);
const _hemiNormalSky = new THREE.Color(0x88b4e8);
const _hemiEmeraldSky = new THREE.Color(0x84dbc4);
const _hemiNormalGround = new THREE.Color(0x16202e);
const _hemiEmeraldGround = new THREE.Color(0x1d5844);
const _blackoutBg = new THREE.Color(0x010206);
const _beamUpAxis = new THREE.Vector3(0, 1, 0);

const AFTERBURNER_DURATION = 5.0;
const AFTERBURNER_COOLDOWN = 14.0;
const MISSILE_COOLDOWN = 9.0;
const SHIELD_PULSE_DURATION = 1.5;
const SHIELD_PULSE_COOLDOWN = 12.0;
const BOSS_CHASE_DURATION = 11.5;
const BOSS_CHASE_ENTER_DURATION = 1.1;
const BOSS_CHASE_EXIT_DURATION = 1.0;
const FEVER_DURATION = 2.6;
const FEVER_TRIGGER_MULTIPLIER = 6; // Starts at x1, so 5 consecutive kills reach x6
const BOSS_SLOWMO_DURATION = 1.25;

interface PlayerBolt {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  sx: number;
  sy: number;
  sz: number;
  damage: number;
  homing: boolean;
  splash: boolean;
  isMissile: boolean;
  targetEnemyId: number | null;
  trailAccum: number;
  colorHex: number;
  coreColor: THREE.Color;
  sheathColor: THREE.Color;
  sheathOpacity: number;
  visualOnly?: boolean;
}

interface EnemyBolt {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  sx: number;
  sy: number;
  sz: number;
  damage: number;
  isHeavy: boolean;
  pattern: EnemyBoltPattern;
  hp: number;
  age: number;
  coreColor: THREE.Color;
  sheathColor: THREE.Color;
  sheathOpacity: number;
}

interface EnemyBomb {
  kind: BombKind;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  age: number;
  fuseTimer: number;
}

type PendingAttackKind = 'none' | 'aimed' | 'spread' | 'tracking' | 'area';

interface EnemyActor {
  id: number;
  kind: EnemyKind;
  rig: EnemyRig;
  x: number;
  y: number;
  z: number;
  targetZ: number;
  baseX: number;
  baseY: number;
  syncTargetX?: number;
  syncTargetY?: number;
  syncTargetZ?: number;
  hp: number;
  maxHp: number;
  radius: number;
  age: number;
  phaseOffset: number;
  fireTimer: number;
  bombTimer: number;
  hitFlashTimer: number;
  ramCooldown: number;
  telegraphTimer: number;
  telegraphDuration: number;
  pendingAttack: PendingAttackKind;
  burstRemaining: number;
  burstIntervalTimer: number;
  attackCycleIndex: number;
  bossPhaseNotified: number;
  scoreValue: number;
  formationLock?: boolean;
  droneSweepDir?: number;
  enemyShield?: number;
  maxEnemyShield?: number;
  chargeActive?: boolean;
  chargeVx?: number;
  chargeVy?: number;
  chargeVz?: number;
  rearAmbush?: boolean;
  isSplitMini?: boolean;
  mindHackTimer?: number;
  mindHackFireTimer?: number;
}

interface AreaHazard {
  visuals: AreaHazardVisuals;
  x: number;
  y: number;
  radius: number;
  warningTimer: number;
  warningDuration: number;
  strikeTimer: number;
  hasStruck: boolean;
  damage: number;
}

interface FragmentActor {
  id: number;
  mesh: THREE.Group;
  kind: FragmentKind;
  x: number;
  y: number;
  z: number;
  age: number;
}


export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onWaveCleared: (checkpoint: GameCheckpointPayload) => void;
  onGameOver: (summary: {
    score: number;
    wave: number;
    kills: number;
    maxMultiplier: number;
    accuracy: number;
    victory: boolean;
    unlockedBadges?: BadgeId[];
  }) => void;
  onCoopSend?: (msg: CoopClientToServerMessage) => void;
  onCoopMatchEnd?: (summary: CoopMatchEndPayload) => void;
}

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class SpaceShooterEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  public readonly audio = new AudioEngine();

  private isSoftwareGl: boolean;
  private graphicsQuality: GraphicsQuality;
  private resolvedQuality: ResolvedGraphicsQuality;
  private lastAppliedPr = 0;
  private lastAppliedSizeW = 0;
  private lastAppliedSizeH = 0;
  private lastBloomW = 0;
  private lastBloomH = 0;
  private pendingQualityResizeRaf = 0;
  private backgroundSuspended = false;
  private autoCooldownTimer = 3.0;
  private autoLowTimer = 0;
  private autoHighTimer = 0;
  private autoMaxTier: ResolvedGraphicsQuality = 'high';
  private autoSampleTime = 0;
  private autoSampleFrames = 0;
  private perfOverlay: PerfOverlay;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private scene: THREE.Scene;
  private envTexture: THREE.Texture | null = null;
  private camera: THREE.PerspectiveCamera;
  private lightRig!: CinematicLightRig;
  private rimLight!: THREE.DirectionalLight;
  private environment: CyberTrenchEnvironment;
  private livingEnv: LivingEnvironmentSet;
  private playerRig: PlayerShipRig;
  private reticleGroup: THREE.Group;
  private empRingMesh: THREE.Mesh;
  private empRingTimer = 0;
  private shieldPulseRingMesh: THREE.Mesh;
  private shieldPulseRingTimer = 0;
  private hazardsEvents: HazardsAndEventsSystem;
  private specialsController!: SpecialPowersController;
  private sniperAimBeams: THREE.Mesh[] = [];
  private sniperAimGeo: THREE.CylinderGeometry;
  private sniperAimMat: THREE.MeshBasicMaterial;

  // Pools & active actors (ALL bolts rendered in 4 InstancedMeshes total!)
  private playerBolts: PlayerBolt[] = [];
  private enemyBolts: EnemyBolt[] = [];
  private playerBoltCoreIM!: THREE.InstancedMesh;
  private playerBoltSheathIM!: THREE.InstancedMesh;
  private playerBoltOpacityAttr!: THREE.InstancedBufferAttribute;
  private enemyBoltCoreIM!: THREE.InstancedMesh;
  private enemyBoltSheathIM!: THREE.InstancedMesh;
  private enemyBoltOpacityAttr!: THREE.InstancedBufferAttribute;
  private readonly boltMat4 = new THREE.Matrix4();
  private readonly boltPos = new THREE.Vector3();
  private readonly boltDir = new THREE.Vector3();
  private readonly boltQuat = new THREE.Quaternion();
  private readonly boltScale = new THREE.Vector3();
  private readonly boltForwardZ = new THREE.Vector3(0, 0, 1);
  private readonly boltZeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private enemyBombs: EnemyBomb[] = [];
  private enemies: EnemyActor[] = [];
  private areaHazards: AreaHazard[] = [];
  private fragments: FragmentActor[] = [];
  private effects: CinematicEffectsSystem;
  private wingmanLeftMesh: THREE.Group | null = null;
  private wingmanRightMesh: THREE.Group | null = null;

  // Loop state
  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private hudEmitAccum = 0;
  private hitstopTimer = 0;

  // Game progression state (30 Levels, boss at end of every level)
  private phase: GamePhase = 'title';
  private jetId: JetId = 'vanguard';
  private skinId: JetSkinId = 'factory';
  private trailId: TrailColorId = 'jet_default';
  private equippedMods: CyberModId[] = [];
  private sectorMode: ArenaThemeId = 'emerald_trench';
  private score = 0;
  private highScore = 0;
  private multiplier = 1;
  private maxMultiplier = 1;
  private comboTimer = 0;
  private feverTimer = 0;
  private bossSlowMoTimer = 0;
  private wave = 1; // 1..30
  private waveKills = 0;
  private waveTotal = 6;
  private waveSpawnQueue: Array<EnemyKind | 'v_squad'> = [];
  private bossPending = true;
  private bossSpawned = false;
  private kills = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private spawnCooldown = 0;
  private goldenDroneTimer = 8.0;
  private goldenDroneSpawnedThisWave = false;
  private fragmentDropTimer = 7.5;
  private fragmentAmbientCount = 0;
  private nextEnemyId = 1;
  private nextFragmentId = 1;

  // 2-Player Online Co-Op Arena State
  private coopActive = false;
  private coopIsHost = false;
  private coopRoomCode = '';
  private coopLocalSlot: 1 | 2 = 1;
  private coopLocalName = 'VANGUARD-01';
  private coopPartnerInfo: RoomPlayerInfo | null = null;
  private coopPartnerRig: PlayerShipRig | null = null;
  private coopPartnerLabel: THREE.Sprite | null = null;
  private coopPartnerState: CoopPlayerFlightState | null = null;
  private coopPartnerRenderX = 3.8;
  private coopPartnerRenderY = -1.2;
  private coopPartnerRenderZ = 0;
  private coopPartnerRenderRotZ = 0;
  private coopPartnerRenderRotX = 0;
  private coopPartnerTrailAccum = 0;
  private coopPlayerSyncAccum = 0;
  private coopWorldSyncAccum = 0;
  private coopLocalDowned = false;
  private coopLocalRespawnTimer = 0;
  private coopMatchEnded = false;
  private coopPendingShotBolts: CoopBoltVisual[] = [];
  private coopPendingEnemyBolts: CoopEnemyBoltPayload[] = [];
  private coopPendingAreaHazards: CoopAreaHazardPayload[] = [];
  private coopProcessedKills = new Set<number>();

  // Player ship kinematics & combat stats
  private shipX = 0;
  private shipY = -1.2;
  private shipZ = 0;
  private shipVx = 0;
  private shipVy = 0;
  private health = 100;
  private maxHealth = 100;
  private shield = 100;
  private maxShield = 100;
  private shieldRegenDelay = 0;
  private laserLevel = 1; // 1..5
  private weaponPattern: WeaponPattern = 'twin';
  private baseDamageMult = 1;
  private fireCooldown = 0;
  private leftRecoil = 0;
  private rightRecoil = 0;
  private barrelRollTimer = 0;
  private barrelRollDir = 1;
  private barrelRollCooldown = 0;
  private specialCooldown = 0;
  private specialActiveTimer = 0;
  private specialCharge = 100; // 0..100 charge meter (fills from kills & boss damage)
  private mindHackGlobalTimer = 0;
  private afterburnerCooldown = 0;
  private afterburnerActiveTimer = 0;
  private afterburnerTrailAccum = 0;
  private missileCooldown = 0;
  private shieldPulseCooldown = 0;
  private shieldPulseActiveTimer = 0;
  private dataVirusTimer = 0;
  private shogunDroneTimer = 0;
  private kitsuneFoxfireTimer = 0;
  private podTimer = 0;
  private wingmanTimer = 0;
  private wingmanFireCooldown = 0;
  private wingmanLeftBlockCd = 0;
  private wingmanRightBlockCd = 0;
  private specialTrailAccum = 0;
  private invulnTimer = 0;
  private playerHitFlash = 0;
  private playerHitFlashMax = 0.28;
  private lastHitHull = false;
  private cameraShake = 0;
  private cameraShakeTime = 0;
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private bannerPriority: 'normal' | 'boss' = 'normal';
  private bannerSeq = 0;
  private pickupText: string | null = null;
  private pickupTimer = 0;
  private pickupSeq = 0;
  private emeraldLightBlend = 0;

  // Pack 4: temporary power-ups, optional missions & unlockable badges
  private slowMoTimer = 0;
  private magnetTimer = 0;
  private doubleScoreTimer = 0;
  private invincibleTimer = 0;
  private levelMissions: LevelMission[] = [];
  private unlockedBadges = new Set<BadgeId>();
  private specialKillsSeen = new Set<EnemyKind>();
  private nearMissTotal = 0;
  private powerUpsCollected = 0;
  private blackoutKillsThisEvent = 0;
  private allThreeMissionsAwardedThisLevel = false;

  // Boss Chase Phase & Boss Scene Transition state
  private bossSceneBlend = 0;
  private lastBossActive = false;
  private camLookX = 0;
  private camLookY = -0.3;
  private camLookZ = -24;
  private bossChasePhase: 'none' | 'entering' | 'active' | 'exiting' = 'none';
  private bossChaseTimer = 0;
  private bossChaseBlend = 0;
  private bossChaseCompleted = false;
  private chaseBarrageTimer = 0;
  private chaseTelegraphTimer = 0;
  private chaseTelegraphDuration = 0.55;
  private chaseSubWaveRemaining = 0;
  private chaseSubWaveInterval = 0;
  private chasePatternIndex = 0;
  private chaseGapCenter = 0;
  private chaseSweepSign = 1;

  // Inputs (held vs buffered + mobile virtual joystick)
  private heldKeys = new Set<string>();
  private pointerActive = false;
  private pointerTarget: { x: number; y: number } | null = null;
  private touchSteerX = 0;
  private touchSteerY = 0;
  private rollBufferTimer = 0;
  private specialBufferTimer = 0;
  private afterburnerBufferTimer = 0;
  private missileBufferTimer = 0;
  private shieldPulseBufferTimer = 0;

  private readonly boundsX = 11.8;
  private readonly minY = -5.2;
  private readonly maxY = 5.8;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, initialHighScore = 0, initialJet: JetId = 'vanguard') {
    this.container = container;
    this.callbacks = callbacks;
    this.highScore = initialHighScore;
    this.jetId = initialJet;
    this.isSoftwareGl = detectSoftwareGl();
    this.graphicsQuality = loadGraphicsQuality();
    this.resolvedQuality = this.isSoftwareGl
      ? 'low'
      : this.graphicsQuality === 'auto'
      ? 'medium'
      : this.graphicsQuality;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.autoUpdate = this.resolvedQuality === 'high' && !this.isSoftwareGl;
    this.renderer.info.autoReset = false;
    const initPr = this.getTargetPixelRatio();
    const initW = container.clientWidth || window.innerWidth;
    const initH = container.clientHeight || window.innerHeight;
    this.lastAppliedPr = initPr;
    this.lastAppliedSizeW = initW;
    this.lastAppliedSizeH = initH;
    this.renderer.setPixelRatio(initPr);
    this.renderer.setSize(initW, initH);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);
    this.perfOverlay = new PerfOverlay(container);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x030712);
    this.scene.fog = new THREE.FogExp2(0x030712, 0.0088);

    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(56, aspect, 0.1, 280);
    this.camera.position.set(0, 2.9, 11.4);
    this.camera.lookAt(0, -0.45, -24);

    this.envTexture = createSpaceEnvironmentMap(this.renderer);
    this.scene.environment = this.envTexture;

    this.lightRig = createCinematicLightRig(this.scene, this.resolvedQuality, this.isSoftwareGl);
    this.rimLight = this.lightRig.rimLight;

    this.environment = new CyberTrenchEnvironment(this.renderer, this.scene);
    this.environment.setQuality(this.resolvedQuality);
    this.scene.add(this.environment.group);
    this.livingEnv = new LivingEnvironmentSet(this.scene, this.resolvedQuality);

    // Pre-allocated pool of 3 sniper aiming laser lines (shared geometry & material)
    this.sniperAimGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 6, 1, true);
    this.sniperAimMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < 3; i++) {
      const beam = new THREE.Mesh(this.sniperAimGeo, this.sniperAimMat);
      beam.visible = false;
      this.scene.add(beam);
      this.sniperAimBeams.push(beam);
    }

    // Pooled sector hazards, random events & temporary power-ups
    this.hazardsEvents = new HazardsAndEventsSystem(this.scene, {
      onBanner: (text, duration = 1.5, priority = 'normal') => {
        this.showBanner(text, duration, priority);
      },
      onPickupText: (text) => this.showPickup(text),
      onPlayerHit: (damage, sourceX, sourceY, heavy, pierceHullDamage) => {
        if (this.invincibleTimer > 0 || this.afterburnerActiveTimer > 0) return;
        // Solid wall crashes bypass tiny brief laser invulnerability so they always feel impactful
        if (!pierceHullDamage && this.invulnTimer > 0) return;
        this.damagePlayer(damage, {
          isHeavy: heavy,
          invulnDuration: heavy ? 0.42 : 0.25,
          sourceX,
          sourceY,
          pierceHullDamage,
        });
      },
      onNearMiss: () => {
        this.nearMissTotal++;
        const bonus = Math.round(250 * this.multiplier * (this.doubleScoreTimer > 0 ? 2 : 1));
        this.score += bonus;
        if (this.score > this.highScore) this.highScore = this.score;
        this.showPickup(`NEAR MISS +${bonus}`);
        this.advanceMission('near_miss', 1);
        if (this.nearMissTotal >= 5) this.unlockBadge('dodge_master');
      },
      onScoreBonus: (points) => {
        const multPoints = Math.round(points * (this.doubleScoreTimer > 0 ? 2 : 1));
        this.score += multPoints;
        if (this.score > this.highScore) this.highScore = this.score;
      },
      onPowerUpCollected: (kind) => this.applyPowerUp(kind),
      onRescueComplete: () => {
        const bonus = Math.round(1200 * (this.doubleScoreTimer > 0 ? 2 : 1));
        this.score += bonus;
        if (this.score > this.highScore) this.highScore = this.score;
        this.shield = Math.min(this.maxShield, this.shield + 60);
        this.health = Math.min(this.maxHealth, this.health + 35);
        this.showBanner(`RESCUE COMPLETE +${bonus}`, 1.5);
        this.unlockBadge('savior');
      },
      onRingRunComplete: (ringsHit) => {
        if (ringsHit >= 4) {
          this.unlockBadge('ring_ace');
        }
        if (ringsHit > 0) {
          this.showPickup(`RING RUN ${ringsHit}/6`);
        }
      },
      onHazardEventComplete: (_kind, _tookHit) => {
        this.unlockBadge('hazard_survivor');
        this.advanceMission('event_complete', 1);
      },
      onRandomEventComplete: (kind, tookHit) => {
        this.advanceMission('event_complete', 1);
        if (kind === 'cargo_ship' && !tookHit) {
          this.unlockBadge('cargo_dodger');
        } else if (kind === 'rear_ambush') {
          this.unlockBadge('ambush_breaker');
        } else if (kind === 'blackout') {
          this.blackoutKillsThisEvent = 0;
        }
      },
      onRequestRearAmbush: () => this.spawnRearAmbushWave(),
      onPlayChime: () => this.audio.playWaveClear(),
      onPlayWarning: () => this.audio.playEnemyWarning(),
      onPlayExplosion: (x, y, z, colorHex, size) => {
        this.effects.spawnExplosion(x, y, z, size, colorHex, 12);
        this.audio.playExplosion('small');
      },
    });
    this.hazardsEvents.setBounds(this.boundsX, this.minY, this.maxY);

    this.playerRig = createPlayerShip(this.jetId);
    this.playerRig.group.position.set(0, this.shipY, 0);
    applyPbrShadowFlags(this.playerRig.group, this.resolvedQuality === 'high' && !this.isSoftwareGl, true);
    this.scene.add(this.playerRig.group);

    this.specialsController = new SpecialPowersController(this.scene, {
      getEnemies: () =>
        this.enemies.map((e) => ({
          id: e.id,
          x: e.x,
          y: e.y,
          z: e.z,
          hp: e.hp,
          maxHp: e.maxHp,
          radius: e.radius,
          isBoss: e.kind === 'dreadnought',
        })),
      damageEnemyFromSpecial: (enemyId, dmg, hx, hy, hz) => {
        const idx = this.enemies.findIndex((e) => e.id === enemyId);
        if (idx >= 0) {
          this.damageEnemy(idx, dmg, hx, hy, hz, this.coopLocalSlot, true);
        }
      },
      clearEnemyProjectilesNear: (x, y, z, radius) => {
        const r2 = radius * radius;
        for (const b of this.enemyBolts) {
          if (!b.active) continue;
          const dx = b.x - x;
          const dy = b.y - y;
          const dz = b.z - z;
          if (dx * dx + dy * dy + dz * dz <= r2) {
            b.active = false;
          }
        }
        for (let i = this.enemyBombs.length - 1; i >= 0; i--) {
          const bomb = this.enemyBombs[i];
          const dx = bomb.x - x;
          const dy = bomb.y - y;
          const dz = bomb.z - z;
          if (dx * dx + dy * dy + dz * dz <= r2) {
            this.scene.remove(bomb.mesh);
            disposeObjectTree(bomb.mesh);
            this.enemyBombs.splice(i, 1);
          }
        }
      },
      clearAllEnemyProjectiles: () => {
        for (const b of this.enemyBolts) {
          if (b.active) b.active = false;
        }
        for (const bomb of this.enemyBombs) {
          this.scene.remove(bomb.mesh);
          disposeObjectTree(bomb.mesh);
        }
        this.enemyBombs = [];
      },
      spawnBolt: (x, y, z, vx, vy, vz, damage, homing, colorHex, scaleMult, isMissile, targetEnemyId) => {
        this.spawnPlayerBolt(
          x,
          y,
          z,
          vx,
          vy,
          vz,
          damage,
          homing,
          false,
          colorHex,
          scaleMult,
          Boolean(isMissile),
          targetEnemyId ?? null,
          false,
          true
        );
      },
      spawnExplosion: (x, y, z, count, colorHex, speed) => {
        this.spawnExplosion(x, y, z, count, colorHex, speed);
      },
      spawnSmokeBurst: (x, y, z, count, speed, startSize, endSize, maxLife) => {
        this.effects.spawnSmokeBurst(x, y, z, count, speed, startSize, endSize, maxLife);
      },
      spawnEmberPuff: (x, y, z, count, colorHex, speed, maxLife) => {
        this.effects.spawnEmberPuff(x, y, z, count, colorHex, speed, maxLife);
      },
      spawnFlashBurst: (x, y, z, size, colorHex, maxLife, withShockwave) => {
        this.effects.spawnFlashBurst(x, y, z, size, colorHex, maxLife, withShockwave);
      },
      triggerDynamicLight: (x, y, z, colorHex, intensity) => {
        this.effects.triggerDynamicLight(x, y, z, colorHex, intensity);
      },
      addCameraShake: (amt) => {
        this.cameraShake = Math.min(0.95, Math.max(this.cameraShake, amt));
      },
      setPlayerVisualHidden: (hidden) => {
        this.playerRig.group.visible = !hidden;
      },
      setPlayerGhostOpacity: (ghostActive) => {
        this.playerRig.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) {
                if (ghostActive) {
                  if (m.userData.__origOpacity === undefined) {
                    m.userData.__origOpacity = m.opacity;
                    m.userData.__origTransparent = m.transparent;
                  }
                  m.transparent = true;
                  m.opacity = 0.36;
                } else if (m.userData.__origOpacity !== undefined) {
                  m.opacity = m.userData.__origOpacity;
                  m.transparent = m.userData.__origTransparent;
                }
              }
            }
          }
        });
      },
      setPlayerPositionOverride: (x, y, z) => {
        this.shipX = THREE.MathUtils.clamp(x, -this.boundsX, this.boundsX);
        this.shipY = THREE.MathUtils.clamp(y, this.minY, this.maxY);
        this.shipZ = z;
      },
      getPlayerPosition: () => ({ x: this.shipX, y: this.shipY, z: this.shipZ }),
      setEnemiesMindHacked: (duration) => {
        this.mindHackGlobalTimer = Math.max(this.mindHackGlobalTimer, duration);
        for (const e of this.enemies) {
          e.mindHackTimer = duration;
          e.mindHackFireTimer = 0.25 + Math.random() * 0.45;
        }
      },
    });

    // Expanding EMP shockwave ring for Phantom special ability
    this.empRingMesh = new THREE.Mesh(
      new THREE.TorusGeometry(1.5, 0.18, 10, 36),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.empRingMesh.visible = false;
    this.scene.add(this.empRingMesh);

    // Expanding defensive Shield Pulse shock dome
    this.shieldPulseRingMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.6, 24, 18),
      new THREE.MeshBasicMaterial({
        color: 0x2dd4bf,
        transparent: true,
        opacity: 0,
        wireframe: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.shieldPulseRingMesh.visible = false;
    this.scene.add(this.shieldPulseRingMesh);

    this.reticleGroup = this.createReticle();
    this.reticleGroup.visible = false;
    this.scene.add(this.reticleGroup);

    this.initBoltPools();

    // Cinematic multi-layer effects (fire, smoke, sparks, debris, shockwaves, flash light)
    this.effects = new CinematicEffectsSystem(this.scene, this.resolvedQuality);

    if (!this.isSoftwareGl) {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const [bw, bh] = this.getBloomResolution(w, h);
      this.composer = new EffectComposer(this.renderer);
      this.composer.setPixelRatio(this.getTargetPixelRatio());
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(bw, bh), 0.16, 0.36, 1.05);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.emitHud();
    this.scheduleNextFrame();
  }

  private createReticle(): THREE.Group {
    const g = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.18, 32), ringMat);
    g.add(ring);

    const inner = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.52, 4),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    g.add(inner);
    return g;
  }

  private initBoltPools(): void {
    const pCount = 110;
    const pBoltCoreGeo = new THREE.CylinderGeometry(0.022, 0.022, 4.3, 6);
    pBoltCoreGeo.rotateX(Math.PI / 2);
    const pBoltSheathGeo = new THREE.CylinderGeometry(0.135, 0.135, 5.1, 8);
    pBoltSheathGeo.rotateX(Math.PI / 2);
    this.playerBoltOpacityAttr = new THREE.InstancedBufferAttribute(new Float32Array(pCount), 1);
    pBoltSheathGeo.setAttribute('aOpacity', this.playerBoltOpacityAttr);

    const pCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pSheathMat = createInstancedLaserSheathMaterial(1.25);

    this.playerBoltCoreIM = new THREE.InstancedMesh(pBoltCoreGeo, pCoreMat, pCount);
    this.playerBoltSheathIM = new THREE.InstancedMesh(pBoltSheathGeo, pSheathMat, pCount);
    this.playerBoltCoreIM.frustumCulled = false;
    this.playerBoltSheathIM.frustumCulled = false;

    for (let i = 0; i < pCount; i++) {
      this.playerBoltCoreIM.setMatrixAt(i, this.boltZeroMat);
      this.playerBoltSheathIM.setMatrixAt(i, this.boltZeroMat);
      this.playerBoltCoreIM.setColorAt(i, _whiteColor);
      this.playerBoltSheathIM.setColorAt(i, _whiteColor);
      this.playerBolts.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: -100,
        sx: 1,
        sy: 1,
        sz: 1,
        damage: 1,
        homing: false,
        splash: false,
        isMissile: false,
        targetEnemyId: null,
        trailAccum: 0,
        colorHex: 0x4ade80,
        coreColor: new THREE.Color(0xdcfce7),
        sheathColor: new THREE.Color(0x4ade80),
        sheathOpacity: 0.72,
      });
    }
    this.scene.add(this.playerBoltCoreIM, this.playerBoltSheathIM);

    // Enemy bolts rendered in 2 InstancedMeshes (core + feathered sheath)
    const eCount = 96;
    const eBoltCoreGeo = new THREE.SphereGeometry(0.19, 8, 8);
    const eBoltSheathGeo = new THREE.SphereGeometry(0.36, 10, 10);
    this.enemyBoltOpacityAttr = new THREE.InstancedBufferAttribute(new Float32Array(eCount), 1);
    eBoltSheathGeo.setAttribute('aOpacity', this.enemyBoltOpacityAttr);

    const eCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const eSheathMat = createInstancedLaserSheathMaterial(0.45);

    this.enemyBoltCoreIM = new THREE.InstancedMesh(eBoltCoreGeo, eCoreMat, eCount);
    this.enemyBoltSheathIM = new THREE.InstancedMesh(eBoltSheathGeo, eSheathMat, eCount);
    this.enemyBoltCoreIM.frustumCulled = false;
    this.enemyBoltSheathIM.frustumCulled = false;

    for (let i = 0; i < eCount; i++) {
      this.enemyBoltCoreIM.setMatrixAt(i, this.boltZeroMat);
      this.enemyBoltSheathIM.setMatrixAt(i, this.boltZeroMat);
      this.enemyBoltCoreIM.setColorAt(i, _whiteColor);
      this.enemyBoltSheathIM.setColorAt(i, _whiteColor);
      this.enemyBolts.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 20,
        sx: 1,
        sy: 1,
        sz: 1,
        damage: 16,
        isHeavy: false,
        pattern: 'aimed',
        hp: 1,
        age: 0,
        coreColor: new THREE.Color(0xfff3d6),
        sheathColor: new THREE.Color(0xff7b1c),
        sheathOpacity: 0.76,
      });
    }
    this.scene.add(this.enemyBoltCoreIM, this.enemyBoltSheathIM);
  }

  private syncBoltInstances(): void {
    let anyPlayerDirty = false;
    for (let i = 0; i < this.playerBolts.length; i++) {
      const b = this.playerBolts[i];
      if (!b.active) {
        this.playerBoltCoreIM.setMatrixAt(i, this.boltZeroMat);
        this.playerBoltSheathIM.setMatrixAt(i, this.boltZeroMat);
        this.playerBoltOpacityAttr.setX(i, 0);
        continue;
      }
      anyPlayerDirty = true;
      this.boltPos.set(b.x, b.y, b.z);
      if (Math.abs(b.vx) > 0.2 || Math.abs(b.vy) > 0.2) {
        this.boltDir.set(b.vx, b.vy, b.vz).normalize();
        this.boltQuat.setFromUnitVectors(this.boltForwardZ, this.boltDir);
      } else {
        this.boltQuat.identity();
      }
      this.boltScale.set(b.sx, b.sy, b.sz);
      this.boltMat4.compose(this.boltPos, this.boltQuat, this.boltScale);
      this.playerBoltCoreIM.setMatrixAt(i, this.boltMat4);
      this.playerBoltSheathIM.setMatrixAt(i, this.boltMat4);
      this.playerBoltCoreIM.setColorAt(i, b.coreColor);
      this.playerBoltSheathIM.setColorAt(i, b.sheathColor);
      this.playerBoltOpacityAttr.setX(i, b.sheathOpacity);
    }
    this.playerBoltCoreIM.instanceMatrix.needsUpdate = true;
    this.playerBoltSheathIM.instanceMatrix.needsUpdate = true;
    this.playerBoltOpacityAttr.needsUpdate = true;
    if (anyPlayerDirty) {
      if (this.playerBoltCoreIM.instanceColor) this.playerBoltCoreIM.instanceColor.needsUpdate = true;
      if (this.playerBoltSheathIM.instanceColor) this.playerBoltSheathIM.instanceColor.needsUpdate = true;
    }

    let anyEnemyDirty = false;
    for (let i = 0; i < this.enemyBolts.length; i++) {
      const b = this.enemyBolts[i];
      if (!b.active) {
        this.enemyBoltCoreIM.setMatrixAt(i, this.boltZeroMat);
        this.enemyBoltSheathIM.setMatrixAt(i, this.boltZeroMat);
        this.enemyBoltOpacityAttr.setX(i, 0);
        continue;
      }
      anyEnemyDirty = true;
      this.boltPos.set(b.x, b.y, b.z);
      if (b.pattern !== 'tracking' && (Math.abs(b.vx) > 0.2 || Math.abs(b.vy) > 0.2)) {
        this.boltDir.set(b.vx, b.vy, b.vz).normalize();
        this.boltQuat.setFromUnitVectors(this.boltForwardZ, this.boltDir);
      } else {
        this.boltQuat.identity();
      }
      this.boltScale.set(b.sx, b.sy, b.sz);
      this.boltMat4.compose(this.boltPos, this.boltQuat, this.boltScale);
      this.enemyBoltCoreIM.setMatrixAt(i, this.boltMat4);
      this.enemyBoltSheathIM.setMatrixAt(i, this.boltMat4);
      this.enemyBoltCoreIM.setColorAt(i, b.coreColor);
      this.enemyBoltSheathIM.setColorAt(i, b.sheathColor);
      this.enemyBoltOpacityAttr.setX(i, b.sheathOpacity);
    }
    this.enemyBoltCoreIM.instanceMatrix.needsUpdate = true;
    this.enemyBoltSheathIM.instanceMatrix.needsUpdate = true;
    this.enemyBoltOpacityAttr.needsUpdate = true;
    if (anyEnemyDirty) {
      if (this.enemyBoltCoreIM.instanceColor) this.enemyBoltCoreIM.instanceColor.needsUpdate = true;
      if (this.enemyBoltSheathIM.instanceColor) this.enemyBoltSheathIM.instanceColor.needsUpdate = true;
    }
  }

  // =========================================================================
  // Input & Mobile Control API
  // =========================================================================

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const code = e.code;

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    this.audio.unlock();
    this.heldKeys.add(code);

    if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyE') {
      this.rollBufferTimer = 0.16;
    }
    if (code === 'KeyQ') {
      this.specialBufferTimer = 0.16;
    }
    if (code === 'Space' || code === 'KeyF') {
      this.afterburnerBufferTimer = 0.16;
    }
    if (code === 'KeyR') {
      this.missileBufferTimer = 0.16;
    }
    if (code === 'KeyC') {
      this.shieldPulseBufferTimer = 0.16;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.heldKeys.delete(e.code);
  };

  private onBlur = () => {
    this.heldKeys.clear();
    this.pointerActive = false;
    this.pointerTarget = null;
    this.touchSteerX = 0;
    this.touchSteerY = 0;
  };

  private onPointerDown = (e: PointerEvent) => {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    if (e.button === 2) {
      this.rollBufferTimer = 0.16;
      return;
    }
    this.pointerActive = true;
    this.updatePointerTarget(e);
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.phase !== 'playing' || !this.pointerActive) return;
    this.updatePointerTarget(e);
  };

  private onPointerUp = () => {
    this.pointerActive = false;
    this.pointerTarget = null;
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.phase === 'playing') e.preventDefault();
  };

  private updatePointerTarget(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    const steerXSign = this.bossChaseBlend > 0.5 ? -1 : 1;
    this.pointerTarget = {
      x: THREE.MathUtils.clamp(nx * steerXSign * this.boundsX, -this.boundsX, this.boundsX),
      y: THREE.MathUtils.clamp(ny * 5.2 + 0.3, this.minY, this.maxY),
    };
  }

  private getTargetPixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    const dpr = window.devicePixelRatio || 1;
    if (this.resolvedQuality === 'high') return Math.min(dpr, 1.5);
    if (this.resolvedQuality === 'medium') return Math.min(dpr, 1.25);
    return 1;
  }

  private getBloomResolution(w: number, h: number): [number, number] {
    const scale = this.resolvedQuality === 'high' ? 0.5 : 0.25;
    return [Math.max(1, Math.floor(w * scale)), Math.max(1, Math.floor(h * scale))];
  }

  public getGraphicsQuality(): GraphicsQuality {
    return this.graphicsQuality;
  }

  public setBackgroundSuspended(suspended: boolean): void {
    if (this.backgroundSuspended === suspended) return;
    this.backgroundSuspended = suspended;
    if (!suspended) {
      this.lastTime = performance.now();
    }
  }

  private applyResolvedQuality(tier: ResolvedGraphicsQuality): void {
    this.resolvedQuality = tier;
    const highGpu = tier === 'high' && !this.isSoftwareGl;

    // Keep shadowMap.enabled unchanged on non-software GPUs so switching quality
    // never forces WebGL to synchronously recompile every PBR shader.
    if (!this.isSoftwareGl) {
      this.renderer.shadowMap.autoUpdate = highGpu;
      if (highGpu) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    this.lightRig.applyQuality(tier, this.isSoftwareGl);
    this.effects.setQuality(tier);
    this.specialsController?.setQuality(tier);
    this.environment.setQuality(tier);
    this.livingEnv.setQuality(tier);
    applyPbrShadowFlags(this.playerRig.group, highGpu, true);
    if (this.coopPartnerRig) {
      applyPbrShadowFlags(this.coopPartnerRig.group, highGpu, true);
    }
    for (const e of this.enemies) {
      applyPbrShadowFlags(e.rig.group, highGpu && e.kind === 'dreadnought', highGpu);
    }

    // Stage GPU render-target / pixel-ratio reallocations onto the next animation frame
    // so the click frame itself stays responsive with zero perceptible stop/hitch.
    if (this.pendingQualityResizeRaf) {
      cancelAnimationFrame(this.pendingQualityResizeRaf);
    }
    this.pendingQualityResizeRaf = requestAnimationFrame(() => {
      this.pendingQualityResizeRaf = 0;
      if (this.disposed) return;
      const targetPr = this.getTargetPixelRatio();
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;

      if (
        targetPr !== this.lastAppliedPr ||
        w !== this.lastAppliedSizeW ||
        h !== this.lastAppliedSizeH
      ) {
        this.lastAppliedPr = targetPr;
        this.lastAppliedSizeW = w;
        this.lastAppliedSizeH = h;
        this.renderer.setPixelRatio(targetPr);
        this.renderer.setSize(w, h);
        if (this.composer) {
          this.composer.setPixelRatio(targetPr);
          this.composer.setSize(w, h);
        }
      }

      if (this.bloomPass) {
        const [bw, bh] = this.getBloomResolution(w, h);
        if (bw !== this.lastBloomW || bh !== this.lastBloomH) {
          this.lastBloomW = bw;
          this.lastBloomH = bh;
          this.bloomPass.resolution.set(bw, bh);
        }
      }
    });
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    if (this.graphicsQuality === quality) return;
    this.graphicsQuality = quality;
    saveGraphicsQuality(quality);

    this.autoLowTimer = 0;
    this.autoHighTimer = 0;
    this.autoSampleTime = 0;
    this.autoSampleFrames = 0;
    this.autoCooldownTimer = 3.0;
    if (quality === 'auto') {
      this.autoMaxTier = 'high';
      this.applyResolvedQuality(this.isSoftwareGl ? 'low' : 'medium');
    } else {
      this.applyResolvedQuality(this.isSoftwareGl ? 'low' : quality);
    }
  }

  private updateAutoQuality(rawDt: number): void {
    if (
      this.graphicsQuality !== 'auto' ||
      this.isSoftwareGl ||
      rawDt > 0.25 ||
      (this.phase !== 'playing' && this.phase !== 'title')
    ) {
      return;
    }
    if (this.autoCooldownTimer > 0) {
      this.autoCooldownTimer -= rawDt;
      this.autoSampleTime = 0;
      this.autoSampleFrames = 0;
      return;
    }
    this.autoSampleTime += rawDt;
    this.autoSampleFrames++;
    if (this.autoSampleTime < 1.0) return;

    const avgFps = this.autoSampleFrames / this.autoSampleTime;
    const winSec = this.autoSampleTime;
    this.autoSampleTime = 0;
    this.autoSampleFrames = 0;

    if (avgFps < 36) {
      this.autoLowTimer += winSec;
      this.autoHighTimer = 0;
      if (this.autoLowTimer >= 2.5) {
        this.autoLowTimer = 0;
        if (this.resolvedQuality === 'high') {
          this.autoMaxTier = 'medium';
          this.autoCooldownTimer = 14;
          this.applyResolvedQuality('medium');
        } else if (this.resolvedQuality === 'medium') {
          this.autoMaxTier = 'low';
          this.autoCooldownTimer = 14;
          this.applyResolvedQuality('low');
        }
      }
    } else if (avgFps >= 57) {
      this.autoHighTimer += winSec;
      this.autoLowTimer = 0;
      if (this.autoHighTimer >= 8.0) {
        this.autoHighTimer = 0;
        if (this.resolvedQuality === 'low' && this.autoMaxTier !== 'low') {
          this.autoCooldownTimer = 20;
          this.applyResolvedQuality('medium');
        } else if (this.resolvedQuality === 'medium' && this.autoMaxTier === 'high') {
          this.autoCooldownTimer = 20;
          this.applyResolvedQuality('high');
        }
      }
    } else {
      // Stable band (36-56 FPS): decay timers slowly so borderline frames never oscillate
      this.autoLowTimer = Math.max(0, this.autoLowTimer - winSec * 0.5);
      this.autoHighTimer = 0;
    }
  }

  private onResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const targetPr = this.getTargetPixelRatio();
    this.renderer.setPixelRatio(targetPr);
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(targetPr);
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      const [bw, bh] = this.getBloomResolution(w, h);
      this.bloomPass.resolution.set(bw, bh);
    }
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.onResize);
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  public setTouchSteer(nx: number, ny: number): void {
    this.touchSteerX = THREE.MathUtils.clamp(nx, -1, 1);
    this.touchSteerY = THREE.MathUtils.clamp(ny, -1, 1);
  }

  public triggerBarrelRoll(): void {
    this.audio.unlock();
    this.rollBufferTimer = 0.16;
  }

  public triggerSpecial(): void {
    this.audio.unlock();
    this.specialBufferTimer = 0.16;
  }

  public triggerAfterburner(): void {
    this.audio.unlock();
    this.afterburnerBufferTimer = 0.16;
  }

  public triggerMissileBarrage(): void {
    this.audio.unlock();
    this.missileBufferTimer = 0.16;
  }

  public triggerShieldPulse(): void {
    this.audio.unlock();
    this.shieldPulseBufferTimer = 0.16;
  }

  // =========================================================================
  // Public Control API
  // =========================================================================

  public setHighScore(score: number): void {
    this.highScore = Math.max(this.highScore, score);
    this.emitHud();
  }

  private hasMod(id: CyberModId): boolean {
    return this.equippedMods.includes(id);
  }

  private getAccentHex(): number {
    return JET_SKINS[this.skinId]?.accentHex ?? JETS[this.jetId].accentHex;
  }

  private getTrailHex(): number {
    return TRAIL_COLORS[this.trailId]?.hex ?? this.getAccentHex();
  }

  private getAbilityCooldownMult(): number {
    return this.hasMod('afterburner_capacitor') ? 0.75 : 1.0;
  }

  private getDurationMult(): number {
    return this.hasMod('extended_overdrive') ? 1.4 : 1.0;
  }

  public setSelectedJet(jetId: JetId): void {
    this.setLoadout(jetId, this.skinId, this.trailId, this.equippedMods);
  }

  public setLoadout(
    jetId: JetId,
    skinId: JetSkinId = 'factory',
    trailId: TrailColorId = 'jet_default',
    equippedMods: CyberModId[] = []
  ): void {
    const normalizedMods = equippedMods.slice(0, 2);
    const visualChanged =
      this.jetId !== jetId || this.skinId !== skinId || this.trailId !== trailId;
    const modsChanged =
      normalizedMods.length !== this.equippedMods.length ||
      normalizedMods.some((m, idx) => this.equippedMods[idx] !== m);

    this.jetId = jetId;
    this.skinId = skinId;
    this.trailId = trailId;
    this.equippedMods = normalizedMods;

    if (visualChanged) {
      this.rebuildPlayerShip();
      this.rebuildWingmanMeshes();
    }
    if (visualChanged || modsChanged) {
      this.emitHud();
    }
  }

  private rebuildPlayerShip(): void {
    const pos = this.playerRig.group.position.clone();
    this.scene.remove(this.playerRig.group);
    disposeObjectTree(this.playerRig.group);
    this.playerRig = createPlayerShip(this.jetId, this.skinId, this.trailId);
    this.playerRig.group.position.copy(pos);
    applyPbrShadowFlags(this.playerRig.group, this.resolvedQuality === 'high' && !this.isSoftwareGl, true);
    this.scene.add(this.playerRig.group);
  }

  private ensureWingmanMeshes(): void {
    if (this.wingmanLeftMesh && this.wingmanRightMesh) return;
    const accent = this.getAccentHex();
    const trail = this.getTrailHex();
    if (!this.wingmanLeftMesh) {
      this.wingmanLeftMesh = createWingmanEscortMesh(accent, trail);
      this.wingmanLeftMesh.visible = this.wingmanTimer > 0;
      this.scene.add(this.wingmanLeftMesh);
    }
    if (!this.wingmanRightMesh) {
      this.wingmanRightMesh = createWingmanEscortMesh(accent, trail);
      this.wingmanRightMesh.visible = this.wingmanTimer > 0;
      this.scene.add(this.wingmanRightMesh);
    }
  }

  private rebuildWingmanMeshes(): void {
    const wasVisible = this.wingmanTimer > 0;
    if (this.wingmanLeftMesh) {
      this.scene.remove(this.wingmanLeftMesh);
      disposeObjectTree(this.wingmanLeftMesh);
      this.wingmanLeftMesh = null;
    }
    if (this.wingmanRightMesh) {
      this.scene.remove(this.wingmanRightMesh);
      disposeObjectTree(this.wingmanRightMesh);
      this.wingmanRightMesh = null;
    }
    if (wasVisible) {
      this.ensureWingmanMeshes();
    }
  }

  public getPhase(): GamePhase {
    return this.phase;
  }

  public startNewGame(profile?: PilotProfile, startLevel = 1): void {
    this.clearCoopState();
    this.audio.unlock();
    this.clearEntities();

    if (profile) {
      this.setLoadout(
        profile.selected_jet || this.jetId || 'vanguard',
        profile.selected_skin || this.skinId || 'factory',
        profile.selected_trail || this.trailId || 'jet_default',
        profile.equipped_mods || this.equippedMods
      );
    }

    const jet = JETS[this.jetId];
    const hullTier = profile?.hull_upgrade ?? 0;
    const shieldTier = profile?.shield_upgrade ?? 0;
    const laserTier = profile?.laser_upgrade ?? 0;
    const platingBonus = this.hasMod('reactive_plating') ? 25 : 0;
    const platingDmgMult = this.hasMod('reactive_plating') ? 1.15 : 1.0;

    this.maxHealth = Math.max(60, 100 + hullTier * 25 + jet.hullBonus + platingBonus);
    this.health = this.maxHealth;
    this.maxShield = Math.max(60, 100 + shieldTier * 25 + jet.shieldBonus + platingBonus);
    this.shield = this.maxShield;
    this.baseDamageMult = (1 + laserTier * 0.22) * jet.damageMult * platingDmgMult;
    this.laserLevel = laserTier >= 3 ? 2 : 1;
    this.weaponPattern = 'twin';

    this.score = 0;
    this.multiplier = 1;
    this.maxMultiplier = 1;
    this.comboTimer = 0;
    this.feverTimer = 0;
    this.bossSlowMoTimer = 0;
    this.kills = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.shipX = 0;
    this.shipY = -1.2;
    this.shipZ = 0;
    this.shipVx = 0;
    this.shipVy = 0;
    this.barrelRollTimer = 0;
    this.barrelRollCooldown = 0;
    this.specialCooldown = 0;
    this.specialActiveTimer = 0;
    this.specialCharge = 100;
    this.mindHackGlobalTimer = 0;
    this.specialsController?.clear();
    this.afterburnerCooldown = 0;
    this.afterburnerActiveTimer = 0;
    this.missileCooldown = 0;
    this.shieldPulseCooldown = 0;
    this.shieldPulseActiveTimer = 0;
    this.dataVirusTimer = 0;
    this.shogunDroneTimer = 0;
    this.kitsuneFoxfireTimer = 0;
    this.podTimer = 0;
    this.wingmanTimer = 0;
    this.wingmanFireCooldown = 0;
    this.slowMoTimer = 0;
    this.magnetTimer = 0;
    this.doubleScoreTimer = 0;
    this.invincibleTimer = 0;
    this.nearMissTotal = 0;
    this.powerUpsCollected = 0;
    this.blackoutKillsThisEvent = 0;
    this.allThreeMissionsAwardedThisLevel = false;
    if (profile?.unlocked_badges) {
      for (const b of profile.unlocked_badges) {
        this.unlockedBadges.add(b);
      }
    }
    this.wingmanLeftBlockCd = 0;
    this.wingmanRightBlockCd = 0;
    this.invulnTimer = 1.2;
    this.fragmentDropTimer = 7.0;
    this.fragmentAmbientCount = 0;
    this.resetBossChaseState(true);
    this.phase = 'playing';

    this.setupLevel(THREE.MathUtils.clamp(startLevel, 1, 30));
    this.emitHud();
  }

  public startCoopGame(
    profile: PilotProfile | undefined,
    opts: {
      roomCode: string;
      localSlot: 1 | 2;
      localName: string;
      partner: RoomPlayerInfo;
      startLevel: number;
    }
  ): void {
    this.clearCoopState();
    this.audio.unlock();
    this.clearEntities();

    if (profile) {
      this.setLoadout(
        profile.selected_jet || this.jetId || 'vanguard',
        profile.selected_skin || this.skinId || 'factory',
        profile.selected_trail || this.trailId || 'jet_default',
        profile.equipped_mods || this.equippedMods
      );
    }

    this.coopActive = true;
    this.coopIsHost = opts.localSlot === 1;
    this.coopRoomCode = opts.roomCode;
    this.coopLocalSlot = opts.localSlot;
    this.coopLocalName = opts.localName;
    this.coopPartnerInfo = opts.partner;
    this.coopLocalDowned = false;
    this.coopLocalRespawnTimer = 0;
    this.coopMatchEnded = false;
    this.coopProcessedKills.clear();

    const startX = opts.localSlot === 1 ? -3.8 : 3.8;
    const partnerStartX = opts.localSlot === 1 ? 3.8 : -3.8;

    const jet = JETS[this.jetId];
    const hullTier = profile?.hull_upgrade ?? 0;
    const shieldTier = profile?.shield_upgrade ?? 0;
    const laserTier = profile?.laser_upgrade ?? 0;
    const platingBonus = this.hasMod('reactive_plating') ? 25 : 0;
    const platingDmgMult = this.hasMod('reactive_plating') ? 1.15 : 1.0;

    this.maxHealth = Math.max(60, 100 + hullTier * 25 + jet.hullBonus + platingBonus);
    this.health = this.maxHealth;
    this.maxShield = Math.max(60, 100 + shieldTier * 25 + jet.shieldBonus + platingBonus);
    this.shield = this.maxShield;
    this.baseDamageMult = (1 + laserTier * 0.22) * jet.damageMult * platingDmgMult;
    this.laserLevel = laserTier >= 3 ? 2 : 1;
    this.weaponPattern = 'twin';

    this.score = 0;
    this.multiplier = 1;
    this.maxMultiplier = 1;
    this.comboTimer = 0;
    this.feverTimer = 0;
    this.bossSlowMoTimer = 0;
    this.kills = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.shipX = startX;
    this.shipY = -1.2;
    this.shipZ = 0;
    this.shipVx = 0;
    this.shipVy = 0;
    this.barrelRollTimer = 0;
    this.barrelRollCooldown = 0;
    this.specialCooldown = 0;
    this.specialActiveTimer = 0;
    this.specialCharge = 100;
    this.mindHackGlobalTimer = 0;
    this.specialsController?.clear();
    this.afterburnerCooldown = 0;
    this.afterburnerActiveTimer = 0;
    this.missileCooldown = 0;
    this.shieldPulseCooldown = 0;
    this.shieldPulseActiveTimer = 0;
    this.dataVirusTimer = 0;
    this.shogunDroneTimer = 0;
    this.kitsuneFoxfireTimer = 0;
    this.podTimer = 0;
    this.wingmanTimer = 0;
    this.wingmanFireCooldown = 0;
    this.wingmanLeftBlockCd = 0;
    this.wingmanRightBlockCd = 0;
    this.invulnTimer = 1.6;
    this.fragmentDropTimer = 7.0;
    this.fragmentAmbientCount = 0;
    this.resetBossChaseState(true);

    // Spawn Partner 3D Jet in the same arena
    this.coopPartnerRenderX = partnerStartX;
    this.coopPartnerRenderY = -1.2;
    this.coopPartnerRenderZ = 0;
    this.coopPartnerState = {
      slot: opts.partner.slot,
      x: partnerStartX,
      y: -1.2,
      z: 0,
      rotZ: 0,
      rotX: 0,
      health: 100,
      maxHealth: 100,
      shield: 100,
      maxShield: 100,
      score: 0,
      kills: 0,
      afterburner: false,
      specialActive: false,
      shieldPulse: false,
      wingmenActive: false,
      downed: false,
      respawnTimeLeft: 0,
    };

    const partnerRig = createPlayerShip(opts.partner.jetId, opts.partner.skinId, opts.partner.trailId);
    partnerRig.group.position.set(partnerStartX, -1.2, 0);
    const label = createCallsignSprite(`P${opts.partner.slot} · ${opts.partner.pilotName}`, JETS[opts.partner.jetId]?.primaryColor || '#38bdf8');
    label.position.set(0, 1.85, 0);
    partnerRig.group.add(label);
    this.scene.add(partnerRig.group);
    applyPbrShadowFlags(partnerRig.group, this.resolvedQuality === 'high' && !this.isSoftwareGl, true);
    this.coopPartnerRig = partnerRig;
    this.coopPartnerLabel = label;

    this.phase = 'playing';
    this.setupLevel(THREE.MathUtils.clamp(opts.startLevel, 1, 30));
    this.emitHud();
  }

  public isCoopActive(): boolean {
    return this.coopActive;
  }

  public handleCoopMessage(msg: CoopServerToClientMessage): void {
    if (!this.coopActive) return;

    if (msg.type === 'coop:player_state') {
      if (msg.state.slot !== this.coopLocalSlot) {
        this.coopPartnerState = msg.state;
      }
      return;
    }

    if (msg.type === 'coop:shoot') {
      if (msg.slot === this.coopLocalSlot) return;
      for (const b of msg.bolts) {
        this.spawnPlayerBolt(
          b.x,
          b.y,
          b.z,
          b.vx,
          b.vy,
          b.vz,
          0,
          false,
          false,
          b.colorHex,
          b.scale,
          b.isMissile,
          null,
          true
        );
      }
      return;
    }

    if (msg.type === 'coop:ability') {
      if (msg.slot === this.coopLocalSlot) return;
      if (msg.kind === 'afterburner') {
        this.spawnExplosion(this.coopPartnerRenderX, this.coopPartnerRenderY, this.coopPartnerRenderZ + 1.2, 16, 0x38bdf8, 13);
      } else if (msg.kind === 'special') {
        this.spawnExplosion(this.coopPartnerRenderX, this.coopPartnerRenderY, this.coopPartnerRenderZ, 14, 0xe879f9, 12);
      } else if (msg.kind === 'shield_pulse') {
        this.spawnExplosion(this.coopPartnerRenderX, this.coopPartnerRenderY, this.coopPartnerRenderZ, 14, 0x2dd4bf, 12);
      }
      return;
    }

    if (msg.type === 'coop:revive_partner') {
      if (msg.targetSlot === this.coopLocalSlot && this.coopLocalDowned) {
        this.reviveLocalCoopPilot();
      }
      return;
    }

    if (msg.type === 'coop:partner_left') {
      if (this.coopPartnerRig) {
        this.scene.remove(this.coopPartnerRig.group);
        disposeObjectTree(this.coopPartnerRig.group);
        this.coopPartnerRig = null;
        this.coopPartnerLabel = null;
      }
      this.coopPartnerState = null;
      this.coopActive = false;
      this.coopIsHost = false;
      this.emitHud();
      return;
    }

    if (msg.type === 'coop:match_end') {
      this.coopMatchEnded = true;
      this.phase = msg.summary.victory ? 'victory' : 'gameover';
      this.emitHud();
      this.callbacks.onCoopMatchEnd?.(msg.summary);
      return;
    }

    // Host receives damage & fragment claim events from Guest
    if (this.coopIsHost) {
      if (msg.type === 'coop:damage_enemy') {
        const idx = this.enemies.findIndex((e) => e.id === msg.enemyId);
        if (idx >= 0) {
          this.damageEnemy(idx, msg.damage, msg.hitX, msg.hitY, msg.hitZ, msg.shooterSlot);
        }
      } else if (msg.type === 'coop:claim_fragment') {
        const fIdx = this.fragments.findIndex((f) => f.id === msg.fragmentId);
        if (fIdx >= 0) {
          const frag = this.fragments[fIdx];
          this.scene.remove(frag.mesh);
          disposeObjectTree(frag.mesh);
          this.fragments.splice(fIdx, 1);
        }
      }
      return;
    }

    // Guest receives world state & enemy fire from Host
    if (msg.type === 'coop:world_sync') {
      this.applyCoopWorldSync(msg.world);
    } else if (msg.type === 'coop:enemy_hit_confirm') {
      if (msg.killed && !this.coopProcessedKills.has(msg.enemyId)) {
        this.coopProcessedKills.add(msg.enemyId);
        const isBoss = msg.kind === 'dreadnought';
        const isHeavy = msg.kind === 'gunship' || msg.kind === 'bomber';
        const isGolden = msg.kind === 'golden_drone';
        this.spawnExplosion(
          msg.x,
          msg.y,
          msg.z,
          isBoss ? 52 : isGolden ? 32 : isHeavy ? 24 : 15,
          isGolden ? 0xfacc15 : 0xff7b1c,
          isBoss ? 24 : 13
        );
        this.spawnExplosion(msg.x, msg.y, msg.z, isBoss ? 26 : 8, 0xfef08a, 10);
        if (isGolden) {
          this.audio.playGoldenDroneDrop();
        } else {
          this.audio.playExplosion(isBoss ? 'boss' : isHeavy ? 'medium' : 'small');
        }
        if (isBoss) {
          this.bossSlowMoTimer = BOSS_SLOWMO_DURATION;
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.08);
          this.empRingMesh.position.set(msg.x, msg.y, msg.z);
          this.empRingMesh.scale.setScalar(1.2);
          (this.empRingMesh.material as THREE.MeshBasicMaterial).color.setHex(0xfbbf24);
          this.empRingMesh.visible = true;
          this.empRingTimer = 0.75;
        }
        const idx = this.enemies.findIndex((e) => e.id === msg.enemyId);
        if (idx >= 0) {
          const e = this.enemies[idx];
          this.scene.remove(e.rig.group);
          disposeObjectTree(e.rig.group);
          this.enemies.splice(idx, 1);
        }
        if (msg.killerSlot === this.coopLocalSlot) {
          this.registerKillCombo(isGolden);
          const bonus = (this.hasMod('fragment_magnet') ? 1.25 : 1.0) * (this.feverTimer > 0 ? 1.25 : 1.0);
          this.score += Math.round(msg.scoreAward * bonus);
          if (this.score > this.highScore) this.highScore = this.score;
          if (this.hasMod('shield_siphon')) {
            this.shield = Math.min(this.maxShield, this.shield + (isBoss ? 12 : 3));
          }
        }
      }
    } else if (msg.type === 'coop:enemy_fire') {
      for (const eb of msg.bolts) {
        this.spawnEnemyBolt(eb.x, eb.y, eb.z, eb.vx, eb.vy, eb.vz, eb.damage, eb.pattern, eb.scale, eb.isHeavy, true);
      }
    } else if (msg.type === 'coop:bomb_spawn') {
      const b = msg.bomb;
      const mesh = createBombMesh(b.kind);
      mesh.position.set(b.x, b.y, b.z);
      this.scene.add(mesh);
      this.enemyBombs.push({
        kind: b.kind,
        mesh,
        x: b.x,
        y: b.y,
        z: b.z,
        vx: b.vx,
        vy: b.vy,
        vz: b.vz,
        hp: b.hp,
        age: 0,
        fuseTimer: b.fuseTimer,
      });
    } else if (msg.type === 'coop:area_hazard') {
      for (const ah of msg.hazards) {
        const visuals = createAreaHazardVisuals(ah.radius);
        visuals.group.position.set(ah.x, ah.y, 0);
        this.scene.add(visuals.group);
        this.areaHazards.push({
          visuals,
          x: ah.x,
          y: ah.y,
          radius: ah.radius,
          warningTimer: ah.warningDuration,
          warningDuration: ah.warningDuration,
          strikeTimer: 0.42,
          hasStruck: false,
          damage: ah.damage,
        });
      }
      this.audio.playEnemyWarning();
    }
  }

  private clearCoopState(): void {
    this.coopActive = false;
    this.coopIsHost = false;
    this.coopRoomCode = '';
    this.coopPartnerInfo = null;
    this.coopPartnerState = null;
    this.coopLocalDowned = false;
    this.coopLocalRespawnTimer = 0;
    this.coopMatchEnded = false;
    this.coopPendingShotBolts = [];
    this.coopPendingEnemyBolts = [];
    this.coopPendingAreaHazards = [];
    this.coopProcessedKills.clear();
    if (this.coopPartnerRig) {
      this.scene.remove(this.coopPartnerRig.group);
      disposeObjectTree(this.coopPartnerRig.group);
      this.coopPartnerRig = null;
      this.coopPartnerLabel = null;
    }
    this.playerRig.group.visible = true;
  }

  private reviveLocalCoopPilot(): void {
    this.coopLocalDowned = false;
    this.coopLocalRespawnTimer = 0;
    this.health = Math.max(25, Math.round(this.maxHealth * 0.65));
    this.shield = this.maxShield;
    this.invulnTimer = 2.6;
    this.playerRig.group.visible = true;
    this.spawnExplosion(this.shipX, this.shipY, this.shipZ, 18, 0x38bdf8, 12);
  }

  public restoreCheckpoint(checkpoint: GameCheckpointPayload, profile?: PilotProfile): void {
    this.clearCoopState();
    this.audio.unlock();
    this.clearEntities();

    const chosenJet = checkpoint.jetId || profile?.selected_jet || 'vanguard';
    const chosenSkin = checkpoint.skinId || profile?.selected_skin || this.skinId;
    const chosenTrail = checkpoint.trailId || profile?.selected_trail || this.trailId;
    const chosenMods = checkpoint.equippedMods || profile?.equipped_mods || this.equippedMods;
    this.setLoadout(chosenJet, chosenSkin, chosenTrail, chosenMods);

    const jet = JETS[this.jetId];
    const laserTier = profile?.laser_upgrade ?? 0;
    const platingDmgMult = this.hasMod('reactive_plating') ? 1.15 : 1.0;
    this.baseDamageMult = (1 + laserTier * 0.22) * jet.damageMult * platingDmgMult;

    this.wave = THREE.MathUtils.clamp(checkpoint.wave, 1, 30);
    this.score = checkpoint.score;
    this.multiplier = checkpoint.multiplier;
    this.maxMultiplier = checkpoint.maxMultiplier;
    this.kills = checkpoint.kills;
    this.shotsFired = checkpoint.shotsFired;
    this.shotsHit = checkpoint.shotsHit;
    this.maxHealth = checkpoint.maxHealth;
    this.health = Math.max(20, checkpoint.health);
    this.maxShield = checkpoint.maxShield;
    this.shield = checkpoint.shield;
    this.laserLevel = THREE.MathUtils.clamp(checkpoint.laserLevel || 1, 1, 5);
    this.weaponPattern = checkpoint.weaponPattern || 'twin';
    this.sectorMode = checkpoint.sectorMode || LEVELS[this.wave - 1].arena;
    this.shipX = checkpoint.shipX;
    this.shipY = checkpoint.shipY;
    this.shipZ = 0;
    this.shipVx = 0;
    this.shipVy = 0;
    this.specialCooldown = 0;
    this.specialActiveTimer = 0;
    this.specialCharge = 100;
    this.mindHackGlobalTimer = 0;
    this.specialsController?.clear();
    this.afterburnerCooldown = 0;
    this.afterburnerActiveTimer = 0;
    this.missileCooldown = 0;
    this.shieldPulseCooldown = 0;
    this.shieldPulseActiveTimer = 0;
    this.dataVirusTimer = 0;
    this.shogunDroneTimer = 0;
    this.kitsuneFoxfireTimer = 0;
    this.podTimer = 0;
    this.wingmanTimer = 0;
    this.wingmanFireCooldown = 0;
    this.wingmanLeftBlockCd = 0;
    this.wingmanRightBlockCd = 0;
    this.feverTimer = 0;
    this.bossSlowMoTimer = 0;
    this.invulnTimer = 1.5;
    this.slowMoTimer = 0;
    this.magnetTimer = 0;
    this.doubleScoreTimer = 0;
    this.invincibleTimer = 0;
    if (checkpoint.unlockedBadges) {
      for (const b of checkpoint.unlockedBadges) this.unlockedBadges.add(b);
    }
    if (checkpoint.specialKillsSeen) {
      for (const k of checkpoint.specialKillsSeen) this.specialKillsSeen.add(k);
    }
    this.resetBossChaseState(true);
    this.phase = 'playing';

    this.setupLevel(this.wave);
    this.emitHud();
  }

  public exportCheckpoint(): GameCheckpointPayload {
    return {
      wave: this.wave,
      jetId: this.jetId,
      skinId: this.skinId,
      trailId: this.trailId,
      equippedMods: [...this.equippedMods],
      score: this.score,
      multiplier: this.multiplier,
      maxMultiplier: this.maxMultiplier,
      kills: this.kills,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      health: Math.round(this.health),
      maxHealth: this.maxHealth,
      shield: Math.round(this.shield),
      maxShield: this.maxShield,
      laserLevel: this.laserLevel,
      weaponPattern: this.weaponPattern,
      sectorMode: this.sectorMode,
      shipX: Number(this.shipX.toFixed(2)),
      shipY: Number(this.shipY.toFixed(2)),
      waveProgress: this.waveKills,
      waveTotal: this.waveTotal,
      unlockedBadges: Array.from(this.unlockedBadges),
      specialKillsSeen: Array.from(this.specialKillsSeen),
    };
  }

  public setPaused(paused: boolean, preserveHeldKeys = false): void {
    if (this.phase !== 'playing' && this.phase !== 'paused') return;
    this.phase = paused ? 'paused' : 'playing';
    if (!preserveHeldKeys) {
      this.heldKeys.clear();
    }
    if (paused) {
      this.pointerActive = false;
      this.touchSteerX = 0;
      this.touchSteerY = 0;
    }
    this.lastTime = performance.now();
    this.emitHud();
  }

  public prepareTutorialStep(step: TutorialStepId): void {
    if (step === 'roll') {
      this.barrelRollCooldown = 0;
      this.barrelRollTimer = 0;
    } else if (step === 'afterburner') {
      this.afterburnerCooldown = 0;
      this.afterburnerActiveTimer = 0;
    } else if (step === 'missile') {
      this.missileCooldown = 0;
    } else if (step === 'shield_pulse') {
      this.shieldPulseCooldown = 0;
    } else if (step === 'special') {
      this.specialCooldown = 0;
    }
    this.emitHud();
  }

  public spawnTutorialFragment(): void {
    const kind: FragmentKind = this.weaponPattern === 'spread' ? 'seeker' : 'spread';
    this.spawnFragment(THREE.MathUtils.clamp(this.shipX, -6.5, 6.5), this.shipY, -44, kind);
  }

  public returnToTitle(): void {
    this.clearCoopState();
    this.clearEntities();
    this.resetBossChaseState(true);
    this.phase = 'title';
    this.lastBossActive = false;
    this.sectorMode = 'emerald_trench';
    this.environment.setTheme('emerald_trench');
    this.shipX = 0;
    this.shipY = -1.2;
    this.shipZ = 0;
    this.bannerText = null;
    this.bannerTimer = 0;
    this.bannerPriority = 'normal';
    this.pickupText = null;
    this.pickupTimer = 0;
    this.emitHud();
  }

  public togglePerfOverlay(): boolean {
    return this.perfOverlay.toggle();
  }

  public reviveCurrentLevel(): void {
    this.audio.unlock();
    // Clear incoming enemy projectiles, bombs & area hazards cleanly, restore hull & shield on current level
    for (const b of this.enemyBolts) {
      b.active = false;
    }
    for (const bomb of this.enemyBombs) {
      this.scene.remove(bomb.mesh);
      disposeObjectTree(bomb.mesh);
    }
    this.enemyBombs = [];
    for (const h of this.areaHazards) {
      this.scene.remove(h.visuals.group);
      disposeObjectTree(h.visuals.group);
    }
    this.areaHazards = [];
    this.wingmanTimer = 0;
    if (this.wingmanLeftMesh) this.wingmanLeftMesh.visible = false;
    if (this.wingmanRightMesh) this.wingmanRightMesh.visible = false;

    if (this.bossChasePhase !== 'none') {
      this.resetBossChaseState(false);
      for (const e of this.enemies) {
        if (e.kind === 'dreadnought') {
          e.z = e.targetZ;
          e.x = e.baseX;
          e.y = e.baseY;
          e.rig.group.rotation.y = 0;
          e.rig.telegraphHalo.visible = false;
          e.pendingAttack = 'none';
          e.fireTimer = 1.2;
          e.bombTimer = 2.6;
        }
      }
    }

    this.health = this.maxHealth;
    this.shield = this.maxShield;
    this.invulnTimer = 2.8;
    this.playerHitFlash = 0;
    this.specialCooldown = 0;
    this.specialActiveTimer = 0;
    this.specialCharge = 100;
    this.mindHackGlobalTimer = 0;
    this.specialsController?.clear();
    this.afterburnerCooldown = 0;
    this.afterburnerActiveTimer = 0;
    this.missileCooldown = 0;
    this.shieldPulseCooldown = 0;
    this.shieldPulseActiveTimer = 0;
    this.dataVirusTimer = 0;
    this.shogunDroneTimer = 0;
    this.kitsuneFoxfireTimer = 0;
    this.feverTimer = 0;
    this.bossSlowMoTimer = 0;
    this.shipZ = 0;
    this.phase = 'playing';
    this.lastTime = performance.now();
    this.emitHud();
  }

  private clearEntities(): void {
    for (const b of this.playerBolts) {
      b.active = false;
    }
    for (const b of this.enemyBolts) {
      b.active = false;
    }
    for (const bomb of this.enemyBombs) {
      this.scene.remove(bomb.mesh);
      disposeObjectTree(bomb.mesh);
    }
    this.enemyBombs = [];
    for (const h of this.areaHazards) {
      this.scene.remove(h.visuals.group);
      disposeObjectTree(h.visuals.group);
    }
    this.areaHazards = [];
    for (const e of this.enemies) {
      this.scene.remove(e.rig.group);
      disposeObjectTree(e.rig.group);
    }
    this.enemies = [];
    for (const f of this.fragments) {
      this.scene.remove(f.mesh);
      disposeObjectTree(f.mesh);
    }
    this.fragments = [];
    this.wingmanTimer = 0;
    if (this.wingmanLeftMesh) this.wingmanLeftMesh.visible = false;
    if (this.wingmanRightMesh) this.wingmanRightMesh.visible = false;
    this.reticleGroup.visible = false;
    this.empRingMesh.visible = false;
    this.empRingTimer = 0;
    this.shieldPulseRingMesh.visible = false;
    this.shieldPulseRingTimer = 0;
    this.hideSniperAimBeams();
    this.hazardsEvents.clearAll();
    this.specialsController?.clear();
    this.mindHackGlobalTimer = 0;
    this.resetBossChaseState(true);
  }

  private resetBossChaseState(resetCompleted = false): void {
    this.bossChasePhase = 'none';
    this.bossChaseTimer = 0;
    this.bossChaseBlend = 0;
    this.chaseBarrageTimer = 0;
    this.chaseTelegraphTimer = 0;
    this.chaseSubWaveRemaining = 0;
    this.chaseSubWaveInterval = 0;
    this.chasePatternIndex = 0;
    this.chaseGapCenter = 0;
    this.chaseSweepSign = 1;
    if (resetCompleted) {
      this.bossChaseCompleted = false;
    }
  }

  // =========================================================================
  // 30-Level Progression + End-of-Level Boss Fights
  // =========================================================================

  private setupLevel(levelNum: number): void {
    const cfg = LEVELS[THREE.MathUtils.clamp(levelNum, 1, 30) - 1];
    this.wave = cfg.level;
    this.sectorMode = cfg.arena;
    this.environment.setTheme(cfg.arena);
    this.waveKills = 0;
    this.waveSpawnQueue = [];
    this.bossPending = true;
    this.bossSpawned = false;
    this.bossSceneBlend = 0;
    this.lastBossActive = false;
    this.goldenDroneSpawnedThisWave = false;
    this.goldenDroneTimer = THREE.MathUtils.randFloat(6.0, 10.5);
    this.resetBossChaseState(true);
    this.hazardsEvents.resetLevel();
    this.hazardsEvents.setBounds(this.boundsX, this.minY, this.maxY);
    this.blackoutKillsThisEvent = 0;
    this.allThreeMissionsAwardedThisLevel = false;
    this.levelMissions = generateLevelMissions(cfg.level, cfg.arena);
    if (cfg.level >= 10) {
      this.unlockBadge('sector_veteran');
    }

    const squadSize = cfg.level >= 6 ? 5 : 3;
    let totalQueuedEnemies = 0;
    // Progressive introduction of 5 new special enemy types (one new type every 2 levels)
    const unlockedSpecials: EnemyKind[] = [];
    if (cfg.level >= 2) unlockedSpecials.push('kamikaze');
    if (cfg.level >= 4) unlockedSpecials.push('shielded');
    if (cfg.level >= 6) unlockedSpecials.push('sniper');
    if (cfg.level >= 8) unlockedSpecials.push('mine_layer');
    if (cfg.level >= 10) unlockedSpecials.push('splitter');
    const debutSpecial: EnemyKind | null =
      cfg.level === 2
        ? 'kamikaze'
        : cfg.level === 4
        ? 'shielded'
        : cfg.level === 6
        ? 'sniper'
        : cfg.level === 8
        ? 'mine_layer'
        : cfg.level === 10
        ? 'splitter'
        : null;

    for (let i = 0; i < cfg.squadCount; i++) {
      if (i === 2 || (cfg.level >= 5 && i === 7) || (cfg.level >= 10 && i === 12)) {
        this.waveSpawnQueue.push('v_squad');
        totalQueuedEnemies += squadSize;
      } else if (debutSpecial && (i === 1 || i === 3 || i === cfg.squadCount - 2)) {
        this.waveSpawnQueue.push(debutSpecial);
        totalQueuedEnemies += 1;
      } else if (unlockedSpecials.length > 0 && i % 4 === 1) {
        const pick = unlockedSpecials[(i + cfg.level) % unlockedSpecials.length];
        this.waveSpawnQueue.push(pick);
        totalQueuedEnemies += 1;
      } else if (cfg.level >= 3 && i % 5 === 4) {
        this.waveSpawnQueue.push('bomber');
        totalQueuedEnemies += 1;
      } else if (cfg.level >= 2 && i % 3 === 2) {
        this.waveSpawnQueue.push('gunship');
        totalQueuedEnemies += 1;
      } else {
        this.waveSpawnQueue.push('scout');
        totalQueuedEnemies += 1;
      }
    }

    this.waveTotal = totalQueuedEnemies + 1; // squad + end-of-level boss
    this.spawnCooldown = 0.65;

    const arenaName = ARENA_THEMES[cfg.arena].name;
    this.showBanner(`LEVEL ${cfg.level}/30 · ${arenaName}`, 1.5);
  }

  private spawnFormationSquad(count: 3 | 5): void {
    const centerX = THREE.MathUtils.randFloat(-this.boundsX * 0.42, this.boundsX * 0.42);
    const centerY = THREE.MathUtils.randFloat(-1.4, 3.2);
    const phase = Math.random() * Math.PI * 2;
    const offsets: Array<[number, number, number]> = [
      [0, 0, 0],
      [-2.5, 0.45, -2.2],
      [2.5, 0.45, -2.2],
      [-5.0, 0.9, -4.4],
      [5.0, 0.9, -4.4],
    ];
    for (let i = 0; i < count; i++) {
      const [ox, oy, oz] = offsets[i];
      this.spawnEnemy('scout', {
        baseX: THREE.MathUtils.clamp(centerX + ox, -this.boundsX * 0.9, this.boundsX * 0.9),
        baseY: THREE.MathUtils.clamp(centerY + oy, -2.5, 4.4),
        targetZ: -27 + oz,
        phaseOffset: phase,
        formationLock: true,
      });
    }
    this.audio.playEnemyWarning();
  }

  private spawnEnemy(
    kind: EnemyKind,
    overrides?: {
      baseX?: number;
      baseY?: number;
      targetZ?: number;
      phaseOffset?: number;
      formationLock?: boolean;
      spawnZ?: number;
      rearAmbush?: boolean;
      isSplitMini?: boolean;
    }
  ): void {
    const cfg = LEVELS[this.wave - 1];
    const rig = createEnemyModel(kind, this.wave);
    const waveScale = 1 + (this.wave - 1) * 0.14;
    const droneSweepDir = Math.random() < 0.5 ? 1 : -1;

    const baseX =
      overrides?.baseX ??
      (kind === 'dreadnought'
        ? 0
        : kind === 'golden_drone'
        ? -droneSweepDir * (this.boundsX * 0.96)
        : THREE.MathUtils.randFloat(-this.boundsX * 0.85, this.boundsX * 0.85));
    const baseY =
      overrides?.baseY ??
      (kind === 'dreadnought'
        ? 1.35
        : THREE.MathUtils.randFloat(-2.4, 4.3));
    const targetZ =
      overrides?.targetZ ??
      (kind === 'dreadnought'
        ? -38
        : kind === 'golden_drone'
        ? -25
        : kind === 'sniper'
        ? THREE.MathUtils.randFloat(-46, -34)
        : kind === 'mine_layer'
        ? THREE.MathUtils.randFloat(-34, -24)
        : kind === 'splitter'
        ? THREE.MathUtils.randFloat(-36, -24)
        : kind === 'shielded'
        ? THREE.MathUtils.randFloat(-32, -22)
        : kind === 'kamikaze'
        ? -24
        : kind === 'split_mini'
        ? THREE.MathUtils.randFloat(-26, -18)
        : kind === 'bomber'
        ? -36
        : kind === 'gunship'
        ? THREE.MathUtils.randFloat(-40, -28)
        : THREE.MathUtils.randFloat(-34, -20));

    const coopHpMult = this.coopActive ? (kind === 'dreadnought' ? 1.55 : 1.35) : 1.0;
    const hp = Math.round(
      (kind === 'dreadnought'
        ? cfg.bossHp
        : kind === 'golden_drone'
        ? Math.round(4 + this.wave * 0.85)
        : kind === 'splitter'
        ? Math.round(10 * waveScale)
        : kind === 'mine_layer'
        ? Math.round(9 * waveScale)
        : kind === 'shielded'
        ? Math.round(6.5 * waveScale)
        : kind === 'sniper'
        ? Math.round(5.5 * waveScale)
        : kind === 'kamikaze'
        ? Math.round(2.6 * waveScale)
        : kind === 'split_mini'
        ? Math.round(2.8 * waveScale)
        : kind === 'bomber'
        ? Math.round(12 * waveScale)
        : kind === 'gunship'
        ? Math.round(8 * waveScale)
        : Math.round(3 * waveScale)) * coopHpMult
    );

    const enemyShield = kind === 'shielded' ? Math.round(7.5 * waveScale * coopHpMult) : 0;

    const radius =
      kind === 'dreadnought'
        ? 5.0
        : kind === 'golden_drone'
        ? 2.05
        : kind === 'splitter'
        ? 2.45
        : kind === 'mine_layer'
        ? 2.4
        : kind === 'shielded'
        ? 2.35
        : kind === 'sniper'
        ? 2.05
        : kind === 'kamikaze'
        ? 1.55
        : kind === 'split_mini'
        ? 1.3
        : kind === 'bomber'
        ? 2.65
        : kind === 'gunship'
        ? 2.45
        : 1.65;

    const scoreValue =
      kind === 'dreadnought'
        ? 2500 + this.wave * 250
        : kind === 'golden_drone'
        ? 1200 + this.wave * 150
        : kind === 'splitter'
        ? 460
        : kind === 'mine_layer'
        ? 420
        : kind === 'shielded'
        ? 390
        : kind === 'sniper'
        ? 380
        : kind === 'kamikaze'
        ? 240
        : kind === 'split_mini'
        ? 170
        : kind === 'bomber'
        ? 480
        : kind === 'gunship'
        ? 350
        : 130;

    const startZ = overrides?.spawnZ ?? -125;
    const startY = overrides?.spawnZ !== undefined ? baseY : baseY + 3;
    rig.group.position.set(baseX, startY, startZ);
    applyPbrShadowFlags(
      rig.group,
      this.resolvedQuality === 'high' && !this.isSoftwareGl && kind === 'dreadnought',
      this.resolvedQuality === 'high' && !this.isSoftwareGl
    );
    this.scene.add(rig.group);

    this.enemies.push({
      id: this.nextEnemyId++,
      kind,
      rig,
      x: baseX,
      y: startY,
      z: startZ,
      targetZ,
      baseX,
      baseY,
      hp,
      maxHp: hp,
      radius,
      age: 0,
      phaseOffset: overrides?.phaseOffset ?? Math.random() * Math.PI * 2,
      fireTimer:
        kind === 'golden_drone' || kind === 'kamikaze'
          ? 999
          : kind === 'dreadnought'
          ? 1.4
          : kind === 'sniper'
          ? THREE.MathUtils.randFloat(1.3, 2.2)
          : THREE.MathUtils.randFloat(0.9, 2.0),
      bombTimer:
        kind === 'golden_drone' || kind === 'kamikaze'
          ? 999
          : kind === 'mine_layer'
          ? 1.8
          : kind === 'dreadnought'
          ? 3.2
          : kind === 'bomber'
          ? 2.4
          : 4.6,
      hitFlashTimer: 0,
      ramCooldown: 0,
      telegraphTimer: 0,
      telegraphDuration: 0.45,
      pendingAttack: 'none',
      burstRemaining: 0,
      burstIntervalTimer: 0,
      attackCycleIndex: 0,
      bossPhaseNotified: 1,
      scoreValue,
      formationLock: overrides?.formationLock,
      droneSweepDir: kind === 'golden_drone' ? droneSweepDir : undefined,
      enemyShield: enemyShield > 0 ? enemyShield : undefined,
      maxEnemyShield: enemyShield > 0 ? enemyShield : undefined,
      rearAmbush: overrides?.rearAmbush,
      isSplitMini: overrides?.isSplitMini,
    });
  }

  private registerKillCombo(isGoldenDrone = false): void {
    this.kills++;
    this.comboTimer = 4.6;
    const prevMult = this.multiplier;
    this.multiplier = Math.min(10, this.multiplier + (isGoldenDrone ? 2 : 1));
    this.maxMultiplier = Math.max(this.maxMultiplier, this.multiplier);
    if (this.multiplier >= FEVER_TRIGGER_MULTIPLIER) {
      if (this.feverTimer <= 0 || prevMult < FEVER_TRIGGER_MULTIPLIER) {
        this.feverTimer = FEVER_DURATION;
        this.audio.playFeverStart();
        this.spawnExplosion(this.shipX, this.shipY, this.shipZ, 18, 0xfacc15, 14);
      } else {
        this.feverTimer = Math.min(FEVER_DURATION, this.feverTimer + 0.15);
      }
    }
  }

  private showBanner(text: string, duration = 1.5, priority: 'normal' | 'boss' = 'normal'): void {
    if (this.bannerTimer > 0 && this.bannerPriority === 'boss' && priority !== 'boss') {
      return;
    }
    const clamped = Math.min(1.6, Math.max(1.0, duration));
    this.bannerText = text;
    this.bannerTimer = clamped;
    this.bannerPriority = priority;
    this.bannerSeq++;
  }

  private showPickup(text: string, duration = 1.45): void {
    this.pickupText = text;
    this.pickupTimer = duration;
    this.pickupSeq++;
  }

  private unlockBadge(id: BadgeId): void {
    if (this.unlockedBadges.has(id)) return;
    this.unlockedBadges.add(id);
    this.showPickup(`BADGE UNLOCKED`);
    this.audio.playWaveClear();
  }

  private advanceMission(metric: LevelMission['metric'], amount = 1): void {
    let newlyDone = false;
    for (const m of this.levelMissions) {
      if (m.completed || m.metric !== metric) continue;
      m.progress = Math.min(m.target, m.progress + amount);
      if (m.progress >= m.target) {
        m.completed = true;
        const pts = Math.round(m.rewardScore * (this.doubleScoreTimer > 0 ? 2 : 1));
        this.score += pts;
        if (this.score > this.highScore) this.highScore = this.score;
        this.showPickup(`MISSION DONE +${pts}`);
        newlyDone = true;
      }
    }
    if (
      newlyDone &&
      !this.allThreeMissionsAwardedThisLevel &&
      this.levelMissions.length === 3 &&
      this.levelMissions.every((m) => m.completed)
    ) {
      this.allThreeMissionsAwardedThisLevel = true;
      this.unlockBadge('mission_triple');
    }
  }

  private applyPowerUp(kind: PowerUpKind): void {
    const spec = POWERUP_SPECS[kind];
    if (kind === 'slow_mo') {
      this.slowMoTimer = spec.duration;
    } else if (kind === 'magnet') {
      this.magnetTimer = spec.duration;
    } else if (kind === 'double_score') {
      this.doubleScoreTimer = spec.duration;
    } else if (kind === 'invincible') {
      this.invincibleTimer = spec.duration;
    }
    this.powerUpsCollected++;
    this.advanceMission('powerups', 1);
    this.showPickup(`${spec.label} (${Math.round(spec.duration)}s)`);
    this.audio.playPowerUp('wingman');
    if (this.powerUpsCollected >= 5) {
      this.unlockBadge('power_collector');
    }
  }

  private spawnRearAmbushWave(): void {
    // Spawns flankers behind camera that sweep past the sides onto the playfield
    const lanes = [-this.boundsX * 0.72, this.boundsX * 0.72, 0];
    for (let i = 0; i < lanes.length; i++) {
      const lx = lanes[i];
      const ly = i === 2 ? 3.2 : 0.4 + i * 0.6;
      this.spawnEnemy('scout', {
        baseX: lx,
        baseY: ly,
        targetZ: -25 - i * 2.5,
        spawnZ: 15.5 + i * 2.0,
        rearAmbush: true,
        isSplitMini: true, // keep waveKills/waveTotal cleanly synchronized
      });
    }
    this.audio.playEnemyWarning();
  }

  private hideSniperAimBeams(): void {
    for (const beam of this.sniperAimBeams) {
      beam.visible = false;
    }
  }

  private updateSniperAimBeam(
    index: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number
  ): void {
    const beam = this.sniperAimBeams[index];
    if (!beam) return;
    _v1.set(x2 - x1, y2 - y1, z2 - z1);
    const len = _v1.length();
    if (len < 0.2) {
      beam.visible = false;
      return;
    }
    beam.position.set((x1 + x2) * 0.5, (y1 + y2) * 0.5, (z1 + z2) * 0.5);
    beam.scale.set(1, len, 1);
    _v1.divideScalar(len);
    beam.quaternion.setFromUnitVectors(_beamUpAxis, _v1);
    beam.visible = true;
  }

  private updateEmeraldFillLight(dt: number, active: boolean): void {
    this.emeraldLightBlend = THREE.MathUtils.damp(this.emeraldLightBlend, active ? 1 : 0, 2.2, dt);
    if (this.emeraldLightBlend < 0.002 && !active) {
      this.emeraldLightBlend = 0;
    }
    const blackout = this.hazardsEvents ? this.hazardsEvents.getBlackoutFactor() : 0;
    this.lightRig.fillHemi.color.copy(_hemiNormalSky).lerp(_hemiEmeraldSky, this.emeraldLightBlend * 0.65);
    this.lightRig.fillHemi.groundColor
      .copy(_hemiNormalGround)
      .lerp(_hemiEmeraldGround, this.emeraldLightBlend);
    this.lightRig.fillHemi.intensity = (0.56 + this.emeraldLightBlend * 0.34) * (1 - blackout * 0.86);
    this.lightRig.sunKeyLight.intensity = 3.35 * (1 - blackout * 0.88);
    this.lightRig.rimLight.intensity = 1.45 * (1 - blackout * 0.65);
    if (blackout > 0.01 && this.scene.background instanceof THREE.Color) {
      this.scene.background.lerp(_blackoutBg, Math.min(1, dt * 4.5));
    }
  }

  // =========================================================================
  // Core 60fps Loop (GPU rAF / Software-WebGL afterDraw)
  // =========================================================================

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    if (this.phase === 'title') {
      this.updateTitleScene(dt, now * 0.001);
      this.audio.updateMusicState('menu', false);
    } else if (this.phase === 'playing' || (this.phase === 'paused' && this.coopActive)) {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        this.updateGameplay(dt);
      }
      // Keep boss_music playing smoothly across hazard events and into any boss that immediately follows
      const wantsBossMusic = this.lastBossActive || this.hazardsEvents.isHazardEventActive();
      this.audio.updateMusicState(wantsBossMusic ? 'boss' : 'game', this.phase === 'paused');
    } else if (this.phase === 'paused') {
      const wantsBossMusic = this.lastBossActive || this.hazardsEvents.isHazardEventActive();
      this.audio.updateMusicState(wantsBossMusic ? 'boss' : 'game', true);
    } else {
      this.audio.updateMusicState('menu', false);
    }

    const particleSlowFactor =
      this.bossSlowMoTimer > 0
        ? 0.22 + 0.78 * (1 - this.bossSlowMoTimer / BOSS_SLOWMO_DURATION)
        : 1.0;
    this.updateParticles(dt * particleSlowFactor);

    const nowSec = performance.now() * 0.001;
    updateShipShaderTime(nowSec);
    updateEffectsShaderTime(nowSec);

    this.updateAutoQuality(rawDt);

    if (this.backgroundSuspended) {
      this.scheduleNextFrame();
      return;
    }

    this.syncBoltInstances();
    this.renderer.info.reset();
    if (this.composer && this.resolvedQuality !== 'low' && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    const perfLabel =
      this.graphicsQuality === 'auto'
        ? `AUTO:${this.resolvedQuality}`
        : this.resolvedQuality;
    this.perfOverlay.sample(
      rawDt,
      this.renderer.info.render.calls,
      this.renderer.info.render.triangles,
      perfLabel
    );

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  };

  private updateTitleScene(dt: number, elapsed: number): void {
    this.environment.update(dt, 32, 'emerald_trench');
    this.livingEnv.update(dt, 32, 'emerald_trench', this.camera);
    this.updateEmeraldFillLight(dt, true);

    this.shipX = Math.sin(elapsed * 0.7) * 3.2;
    this.shipY = -1.0 + Math.sin(elapsed * 1.3) * 0.55;
    this.playerRig.group.position.set(this.shipX, this.shipY, 0);
    this.playerRig.group.rotation.z = -Math.cos(elapsed * 0.7) * 0.24;
    this.playerRig.group.rotation.x = Math.cos(elapsed * 1.3) * 0.06;
    if (this.playerRig.accentRing) {
      this.playerRig.accentRing.rotation.z += dt * 2.4;
    }
    if (this.playerRig.secondaryRing) {
      this.playerRig.secondaryRing.rotation.z -= dt * 1.9;
    }
    if (this.playerRig.boostAura) {
      this.playerRig.boostAura.visible = false;
    }

    const flicker = 0.88 + Math.sin(elapsed * 42) * 0.14;
    this.playerRig.leftFlame.scale.set(1, 1, flicker);
    this.playerRig.rightFlame.scale.set(1, 1, flicker);

    if (this.lightRig.hasEngineLight) {
      this.lightRig.engineAccentLight.position.set(this.shipX, this.shipY + 0.15, 2.5);
      this.lightRig.engineAccentLight.color.setHex(this.getTrailHex());
      this.lightRig.engineAccentLight.intensity = 1.65 + Math.sin(elapsed * 20) * 0.2;
    }

    if (Math.abs(this.camera.fov - 56) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 56, 6, dt);
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.x = Math.sin(elapsed * 0.28) * 2.4;
    this.camera.position.y = 2.7 + Math.cos(elapsed * 0.4) * 0.48;
    this.camera.position.z = 10.6;
    this.camera.lookAt(this.shipX * 0.35, -0.35, -24);
  }

  private updateGameplay(dt: number): void {
    const levelCfg = LEVELS[this.wave - 1];
    const jet = JETS[this.jetId];
    if (this.dataVirusTimer > 0) this.dataVirusTimer = Math.max(0, this.dataVirusTimer - dt);
    if (this.bossSlowMoTimer > 0) this.bossSlowMoTimer = Math.max(0, this.bossSlowMoTimer - dt);
    if (this.feverTimer > 0) this.feverTimer = Math.max(0, this.feverTimer - dt);
    if (this.slowMoTimer > 0) this.slowMoTimer = Math.max(0, this.slowMoTimer - dt);
    if (this.magnetTimer > 0) this.magnetTimer = Math.max(0, this.magnetTimer - dt);
    if (this.doubleScoreTimer > 0) this.doubleScoreTimer = Math.max(0, this.doubleScoreTimer - dt);
    if (this.invincibleTimer > 0) this.invincibleTimer = Math.max(0, this.invincibleTimer - dt);
    const bossSlowFactor =
      this.bossSlowMoTimer > 0
        ? 0.22 + 0.78 * (1 - this.bossSlowMoTimer / BOSS_SLOWMO_DURATION)
        : 1.0;
    const timeSlow =
      this.specialsController?.isTimeStopped()
        ? 0.0
        : this.dataVirusTimer > 0
        ? 0.05
        : this.slowMoTimer > 0
        ? 0.45
        : 1.0;
    const enemyDt = dt * timeSlow * bossSlowFactor;

    const bossActive = this.enemies.some((e) => e.kind === 'dreadnought');
    this.lastBossActive = bossActive;
    this.bossSceneBlend = THREE.MathUtils.damp(this.bossSceneBlend, bossActive ? 1 : 0, 1.85, dt);
    if (this.bossSceneBlend < 0.002 && !bossActive) this.bossSceneBlend = 0;
    this.rimLight.color.copy(_rimNormalColor).lerp(_rimBossColor, this.bossSceneBlend);

    const afterburnerActive = this.afterburnerActiveTimer > 0;
    const specialBoostActive = this.specialActiveTimer > 0;
    const scrollSpeed =
      (levelCfg.scrollSpeed +
        (afterburnerActive ? 56 : 0) +
        (specialBoostActive ? 20 : 0) +
        (this.feverTimer > 0 ? 12 : 0) +
        (this.barrelRollTimer > 0 ? 18 : 0)) *
      bossSlowFactor;
    this.environment.update(dt, scrollSpeed, this.sectorMode, bossActive, this.bossChaseBlend > 0.12);
    this.livingEnv.update(dt, scrollSpeed, this.sectorMode, this.camera);
    this.updateEmeraldFillLight(dt, this.sectorMode === 'emerald_trench');

    // Timers
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.bannerText = null;
        this.bannerPriority = 'normal';
      }
    }
    if (this.pickupTimer > 0) {
      this.pickupTimer -= dt;
      if (this.pickupTimer <= 0) {
        this.pickupText = null;
      }
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.multiplier = 1;
    }
    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    if (this.playerHitFlash > 0) this.playerHitFlash -= dt;
    if (this.barrelRollCooldown > 0) this.barrelRollCooldown = Math.max(0, this.barrelRollCooldown - dt);
    if (this.specialCooldown > 0) this.specialCooldown = Math.max(0, this.specialCooldown - dt);
    if (this.specialActiveTimer > 0) this.specialActiveTimer = Math.max(0, this.specialActiveTimer - dt);
    if (this.mindHackGlobalTimer > 0) this.mindHackGlobalTimer = Math.max(0, this.mindHackGlobalTimer - dt);
    // Slow trickle charge during boss fights so specials are earnable even with no adds
    if (bossActive && !this.specialsController?.isActive() && this.specialCharge < 100) {
      this.specialCharge = Math.min(100, this.specialCharge + dt * 2.2);
    }
    this.specialsController?.update(dt, this.baseDamageMult, this.boundsX);
    if (this.afterburnerCooldown > 0) this.afterburnerCooldown = Math.max(0, this.afterburnerCooldown - dt);
    if (this.afterburnerActiveTimer > 0) this.afterburnerActiveTimer = Math.max(0, this.afterburnerActiveTimer - dt);
    if (this.missileCooldown > 0) this.missileCooldown = Math.max(0, this.missileCooldown - dt);
    if (this.shieldPulseCooldown > 0) this.shieldPulseCooldown = Math.max(0, this.shieldPulseCooldown - dt);
    if (this.shieldPulseActiveTimer > 0) this.shieldPulseActiveTimer = Math.max(0, this.shieldPulseActiveTimer - dt);
    if (this.rollBufferTimer > 0) this.rollBufferTimer -= dt;
    if (this.specialBufferTimer > 0) this.specialBufferTimer -= dt;
    if (this.afterburnerBufferTimer > 0) this.afterburnerBufferTimer -= dt;
    if (this.missileBufferTimer > 0) this.missileBufferTimer -= dt;
    if (this.shieldPulseBufferTimer > 0) this.shieldPulseBufferTimer -= dt;

    const chaseActive = this.bossChasePhase !== 'none';

    if (this.wingmanTimer > 0) this.wingmanTimer = Math.max(0, this.wingmanTimer - dt);
    if (this.wingmanLeftBlockCd > 0) this.wingmanLeftBlockCd = Math.max(0, this.wingmanLeftBlockCd - dt);
    if (this.wingmanRightBlockCd > 0) this.wingmanRightBlockCd = Math.max(0, this.wingmanRightBlockCd - dt);

    // Mind-hacked enemies attack each other instead of the player
    if (this.mindHackGlobalTimer > 0 && this.enemies.length >= 2) {
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const attacker = this.enemies[i];
        if (!attacker || (attacker.mindHackTimer ?? 0) <= 0) continue;
        attacker.mindHackTimer = Math.max(0, (attacker.mindHackTimer ?? 0) - dt);
        attacker.mindHackFireTimer = (attacker.mindHackFireTimer ?? 0.5) - dt;
        if (attacker.mindHackFireTimer <= 0) {
          attacker.mindHackFireTimer = 0.55 + Math.random() * 0.35;
          const victimIdx = (i + 1 + Math.floor(Math.random() * (this.enemies.length - 1))) % this.enemies.length;
          const victim = this.enemies[victimIdx];
          if (victim && victim.id !== attacker.id) {
            this.spawnExplosion(victim.x, victim.y, victim.z, 8, 0xe879f9, 10);
            const hackDmg = victim.kind === 'dreadnought' ? victim.maxHp * 0.015 : 14;
            this.specialsController.applyCappedDamage(
              {
                id: victim.id,
                x: victim.x,
                y: victim.y,
                z: victim.z,
                hp: victim.hp,
                maxHp: victim.maxHp,
                radius: victim.radius,
                isBoss: victim.kind === 'dreadnought',
              },
              hackDmg,
              victim.x,
              victim.y,
              victim.z
            );
          }
        }
      }
    }

    // Twin Homing Pods Cyber-Mod passive fire
    if (this.hasMod('twin_homing_pods') && !chaseActive && this.enemies.length > 0) {
      this.podTimer -= dt;
      if (this.podTimer <= 0) {
        this.podTimer = 1.35;
        const tA = this.enemies[0];
        const tB = this.enemies[1] ?? tA;
        this.spawnPlayerBolt(
          this.shipX - 1.25,
          this.shipY + 0.35,
          this.shipZ - 0.8,
          -10,
          2,
          -112,
          2.1 * this.baseDamageMult,
          true,
          false,
          0xfbbf24,
          0.95,
          false,
          tA.id
        );
        this.spawnPlayerBolt(
          this.shipX + 1.25,
          this.shipY + 0.35,
          this.shipZ - 0.8,
          10,
          2,
          -112,
          2.1 * this.baseDamageMult,
          true,
          false,
          0xfbbf24,
          0.95,
          false,
          tB.id
        );
      }
    }

    if (this.shieldRegenDelay > 0) {
      this.shieldRegenDelay -= dt;
    } else if (this.shield < this.maxShield) {
      this.shield = Math.min(this.maxShield, this.shield + dt * 7.5);
    }

    // EMP Ring Visual Expansion
    if (this.empRingTimer > 0) {
      this.empRingTimer -= dt;
      const progress = 1 - Math.max(0, this.empRingTimer) / 0.55;
      this.empRingMesh.visible = this.empRingTimer > 0;
      this.empRingMesh.scale.setScalar(1 + progress * 24);
      (this.empRingMesh.material as THREE.MeshBasicMaterial).opacity = (1 - progress) * 0.9;
    }

    // Shield Pulse Dome Visual Expansion
    if (this.shieldPulseRingTimer > 0) {
      this.shieldPulseRingTimer -= dt;
      const progress = 1 - Math.max(0, this.shieldPulseRingTimer) / 0.6;
      this.shieldPulseRingMesh.visible = this.shieldPulseRingTimer > 0;
      this.shieldPulseRingMesh.position.set(this.shipX, this.shipY, this.shipZ);
      this.shieldPulseRingMesh.scale.setScalar(1 + progress * 16);
      this.shieldPulseRingMesh.rotation.y += dt * 4.5;
      (this.shieldPulseRingMesh.material as THREE.MeshBasicMaterial).opacity = (1 - progress) * 0.78;
    }

    // Handle Co-Op Downed / Reboot countdown
    if (this.coopActive && this.coopLocalDowned) {
      this.coopLocalRespawnTimer -= dt;
      this.playerRig.group.visible = Math.floor(performance.now() * 0.012) % 2 === 0;
      if (this.coopLocalRespawnTimer <= 0) {
        this.reviveLocalCoopPilot();
      }
    } else {
      this.playerRig.group.visible = true;
    }

    const controlsLocked = this.coopActive && (this.phase === 'paused' || this.coopLocalDowned);

    // 1. Player Movement (Keyboard + Touch Joystick + Optional Pointer Drag)
    // Invert horizontal steer when front-facing camera is active so Left/Right stay screen-consistent.
    const steerXSign = this.bossChaseBlend > 0.5 ? -1 : 1;
    let moveX = controlsLocked ? 0 : this.touchSteerX * steerXSign;
    let moveY = controlsLocked ? 0 : this.touchSteerY;
    if (!controlsLocked) {
      if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) moveX -= steerXSign;
      if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) moveX += steerXSign;
      if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) moveY += 1;
      if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) moveY -= 1;
    }

    moveX = THREE.MathUtils.clamp(moveX, -1, 1);
    moveY = THREE.MathUtils.clamp(moveY, -1, 1);

    if (!controlsLocked && this.pointerTarget && Math.abs(moveX) < 0.05 && Math.abs(moveY) < 0.05) {
      const dx = this.pointerTarget.x - this.shipX;
      const dy = this.pointerTarget.y - this.shipY;
      moveX = THREE.MathUtils.clamp(dx * 0.38, -1, 1);
      moveY = THREE.MathUtils.clamp(dy * 0.38, -1, 1);
    }

    // Trigger Abilities (Q Special, Space/F Afterburner, R Missiles, C Shield Pulse, Shift/E Roll)
    if (!controlsLocked) {
      if (this.specialBufferTimer > 0 && this.specialCharge >= 100 && !this.specialsController.isActive()) {
        this.specialBufferTimer = 0;
        this.activateSpecialAbility();
        if (this.coopActive) this.callbacks.onCoopSend?.({ type: 'coop:ability', kind: 'special' });
      }
      if (this.afterburnerBufferTimer > 0 && this.afterburnerCooldown <= 0 && this.afterburnerActiveTimer <= 0) {
        this.afterburnerBufferTimer = 0;
        this.activateAfterburner();
        if (this.coopActive) this.callbacks.onCoopSend?.({ type: 'coop:ability', kind: 'afterburner' });
      }
      if (this.missileBufferTimer > 0 && this.missileCooldown <= 0) {
        this.missileBufferTimer = 0;
        this.activateMissileBarrage();
        if (this.coopActive) this.callbacks.onCoopSend?.({ type: 'coop:ability', kind: 'missile' });
      }
      if (this.shieldPulseBufferTimer > 0 && this.shieldPulseCooldown <= 0) {
        this.shieldPulseBufferTimer = 0;
        this.activateShieldPulse();
        if (this.coopActive) {
          this.callbacks.onCoopSend?.({ type: 'coop:ability', kind: 'shield_pulse' });
          if (this.coopPartnerState?.downed && Math.hypot(this.coopPartnerState.x - this.shipX, this.coopPartnerState.y - this.shipY) <= 10) {
            this.callbacks.onCoopSend?.({ type: 'coop:revive_partner', targetSlot: this.coopPartnerState.slot });
          }
        }
      }

      // Trigger Buffered Barrel Roll Dodge
      if (this.rollBufferTimer > 0 && this.barrelRollCooldown <= 0 && this.barrelRollTimer <= 0) {
        this.rollBufferTimer = 0;
        this.barrelRollTimer = 0.42;
        this.barrelRollCooldown = 1.15;
        this.invulnTimer = Math.max(this.invulnTimer, 0.46);
        this.barrelRollDir = moveX < -0.1 ? 1 : moveX > 0.1 ? -1 : this.shipX > 0 ? 1 : -1;
        this.shipVx += -this.barrelRollDir * 16;
        this.audio.playBarrelRoll();
        if (this.coopActive) this.callbacks.onCoopSend?.({ type: 'coop:ability', kind: 'roll' });
      }
    }

    const specialSpeedMult =
      this.specialActiveTimer > 0
        ? this.jetId === 'phantom'
          ? 1.35
          : this.jetId === 'vanguard' || this.jetId === 'ronin_x' || this.jetId === 'cyber_kitsune'
          ? 1.25
          : 1.15
        : 1.0;
    const boostMult = (this.afterburnerActiveTimer > 0 ? 1.75 : 1.0) * specialSpeedMult;
    const speedX = 24 * jet.speedMult * boostMult;
    const speedY = 17 * jet.speedMult * boostMult;
    const dampRate = this.afterburnerActiveTimer > 0 ? 14 : 11;
    this.shipVx = THREE.MathUtils.damp(this.shipVx, moveX * speedX, dampRate, dt);
    this.shipVy = THREE.MathUtils.damp(this.shipVy, moveY * speedY, dampRate, dt);

    this.shipX = THREE.MathUtils.clamp(this.shipX + this.shipVx * dt, -this.boundsX, this.boundsX);
    this.shipY = THREE.MathUtils.clamp(this.shipY + this.shipVy * dt, this.minY, this.maxY);

    const targetShipZ = this.afterburnerActiveTimer > 0 && !chaseActive ? -13.5 : 0;
    this.shipZ = THREE.MathUtils.damp(this.shipZ, targetShipZ, this.afterburnerActiveTimer > 0 ? 6.5 : 5.0, dt);

    this.playerRig.group.position.set(this.shipX, this.shipY, this.shipZ);
    let targetRoll = -this.shipVx * 0.028;
    if (this.barrelRollTimer > 0) {
      this.barrelRollTimer -= dt;
      const progress = 1 - Math.max(0, this.barrelRollTimer) / 0.42;
      targetRoll = this.barrelRollDir * progress * Math.PI * 2;
      this.playerRig.group.rotation.z = targetRoll;
    } else {
      this.playerRig.group.rotation.z = THREE.MathUtils.damp(this.playerRig.group.rotation.z, targetRoll, 12, dt);
    }
    this.playerRig.group.rotation.x = THREE.MathUtils.damp(
      this.playerRig.group.rotation.x,
      this.shipVy * 0.022,
      10,
      dt
    );
    const isSpecialNow = this.specialActiveTimer > 0;
    const isAfterburnerNow = this.afterburnerActiveTimer > 0;
    if (this.playerRig.accentRing) {
      this.playerRig.accentRing.rotation.z += dt * (isAfterburnerNow ? 9.5 : isSpecialNow ? 7.2 : 3.5);
    }
    if (this.playerRig.secondaryRing) {
      this.playerRig.secondaryRing.rotation.z -= dt * (isAfterburnerNow ? 7.8 : isSpecialNow ? 6.0 : 2.2);
    }
    const accentHex = this.getAccentHex();
    const trailHex = this.getTrailHex();

    if (this.playerRig.boostAura) {
      const auraMat = this.playerRig.boostAura.material as THREE.ShaderMaterial;
      if (isSpecialNow) {
        this.playerRig.boostAura.visible = true;
        this.playerRig.boostAura.rotation.z += dt * 3.8;
        this.playerRig.boostAura.scale.setScalar(1.0 + Math.sin(performance.now() * 0.022) * 0.06);
        auraMat.uniforms.uColor.value.setHex(accentHex);
        auraMat.uniforms.uOpacity.value = THREE.MathUtils.damp(
          auraMat.uniforms.uOpacity.value,
          0.34 + Math.sin(performance.now() * 0.03) * 0.08,
          14,
          dt
        );
      } else {
        auraMat.uniforms.uOpacity.value = THREE.MathUtils.damp(auraMat.uniforms.uOpacity.value, 0, 12, dt);
        if (auraMat.uniforms.uOpacity.value < 0.015) {
          this.playerRig.boostAura.visible = false;
        }
      }
    }

    const aegisActive = (this.jetId === 'chrono' || this.jetId === 'phantom' || this.jetId === 'cyber_kitsune') && isSpecialNow;
    const shieldPulseActive = this.shieldPulseActiveTimer > 0;
    // Nearly invisible at idle; crisp faint shell during Shield Pulse / Aegis / Barrel Roll; ripples only when hit
    const shieldTargetOpacity = shieldPulseActive
      ? 0.42
      : aegisActive
      ? 0.34
      : this.barrelRollTimer > 0
      ? 0.22
      : 0;
    const shieldTint = shieldPulseActive
      ? 0x2dd4bf
      : this.playerHitFlash > 0 && this.shield <= 0
      ? 0xff453a
      : accentHex;
    updateShieldRipple(this.playerRig.shieldBubble, dt, shieldTargetOpacity, shieldTint);
    this.playerRig.shieldBubble.rotation.y += dt * (shieldPulseActive ? 2.6 : 0.8);

    const isOverdrive = this.jetId === 'vanguard' && isSpecialNow;
    const flamePulse =
      (isAfterburnerNow ? 2.25 : isSpecialNow ? 1.68 : 1.0) + Math.sin(performance.now() * 0.05) * 0.22;
    this.playerRig.leftFlame.scale.set(
      isAfterburnerNow ? 1.35 : isSpecialNow ? 1.18 : 1,
      isAfterburnerNow ? 1.35 : isSpecialNow ? 1.18 : 1,
      flamePulse
    );
    this.playerRig.rightFlame.scale.set(
      isAfterburnerNow ? 1.35 : isSpecialNow ? 1.18 : 1,
      isAfterburnerNow ? 1.35 : isSpecialNow ? 1.18 : 1,
      flamePulse
    );

    if (isSpecialNow && !isAfterburnerNow) {
      this.specialTrailAccum += dt;
      if (this.specialTrailAccum >= 0.045) {
        this.specialTrailAccum = 0;
        this.spawnTrailParticle(this.shipX - 0.45, this.shipY + 0.08, this.shipZ + 1.9, 0, 0, 20, trailHex, 0.72);
        this.spawnTrailParticle(this.shipX + 0.45, this.shipY + 0.08, this.shipZ + 1.9, 0, 0, 20, trailHex, 0.72);
      }
    }

    // Afterburner bright Mach-diamond trails + refractive shockwave prow + speed streak particles
    const lTrailMat = this.playerRig.leftAfterburnerTrail.material as THREE.ShaderMaterial;
    const rTrailMat = this.playerRig.rightAfterburnerTrail.material as THREE.ShaderMaterial;
    const ramMat = this.playerRig.ramProw.material as THREE.ShaderMaterial;
    if (isAfterburnerNow) {
      this.playerRig.leftAfterburnerTrail.visible = true;
      this.playerRig.rightAfterburnerTrail.visible = true;
      this.playerRig.ramProw.visible = true;
      const flicker = 0.92 + Math.sin(performance.now() * 0.06) * 0.18;
      this.playerRig.leftAfterburnerTrail.scale.set(1, 1, flicker);
      this.playerRig.rightAfterburnerTrail.scale.set(1, 1, flicker);
      this.playerRig.ramProw.rotation.z += dt * 4.5;
      lTrailMat.uniforms.uOpacity.value = 0.85;
      rTrailMat.uniforms.uOpacity.value = 0.85;
      ramMat.uniforms.uOpacity.value = 0.52 + Math.sin(performance.now() * 0.04) * 0.12;

      this.afterburnerTrailAccum += dt;
      if (this.afterburnerTrailAccum >= 0.03) {
        this.afterburnerTrailAccum = 0;
        this.spawnTrailParticle(this.shipX - 0.42, this.shipY + 0.08, this.shipZ + 2.1, 0, 0, 26, trailHex, 0.95);
        this.spawnTrailParticle(this.shipX + 0.42, this.shipY + 0.08, this.shipZ + 2.1, 0, 0, 26, trailHex, 0.95);
        this.spawnTrailParticle(
          this.shipX + (Math.random() - 0.5) * 3.8,
          this.shipY + (Math.random() - 0.5) * 1.4,
          this.shipZ + 1.4,
          0,
          0,
          34,
          trailHex,
          0.6
        );
      }
    } else {
      lTrailMat.uniforms.uOpacity.value = THREE.MathUtils.damp(lTrailMat.uniforms.uOpacity.value, 0, 14, dt);
      rTrailMat.uniforms.uOpacity.value = THREE.MathUtils.damp(rTrailMat.uniforms.uOpacity.value, 0, 14, dt);
      ramMat.uniforms.uOpacity.value = THREE.MathUtils.damp(ramMat.uniforms.uOpacity.value, 0, 14, dt);
      if (lTrailMat.uniforms.uOpacity.value < 0.02) {
        this.playerRig.leftAfterburnerTrail.visible = false;
        this.playerRig.rightAfterburnerTrail.visible = false;
        this.playerRig.ramProw.visible = false;
      }
    }

    // Holographic Wingman Escorts positioning & synchronized twin fire
    if (this.wingmanTimer > 0) {
      this.ensureWingmanMeshes();
      const hover = Math.sin(performance.now() * 0.008) * 0.18;
      const wingRoll = this.playerRig.group.rotation.z * 0.85;
      if (this.wingmanLeftMesh) {
        this.wingmanLeftMesh.visible = true;
        this.wingmanLeftMesh.position.set(this.shipX - 3.2, this.shipY + 0.28 + hover, this.shipZ + 0.45);
        this.wingmanLeftMesh.rotation.z = wingRoll;
      }
      if (this.wingmanRightMesh) {
        this.wingmanRightMesh.visible = true;
        this.wingmanRightMesh.position.set(this.shipX + 3.2, this.shipY + 0.28 - hover, this.shipZ + 0.45);
        this.wingmanRightMesh.rotation.z = wingRoll;
      }
      if (!chaseActive) {
        this.wingmanFireCooldown -= dt;
        if (this.wingmanFireCooldown <= 0) {
          this.wingmanFireCooldown = 0.26;
          this.spawnPlayerBolt(
            this.shipX - 3.2,
            this.shipY + 0.28 + hover,
            this.shipZ - 0.8,
            0,
            0,
            -128,
            1.45 * this.baseDamageMult,
            false,
            false,
            trailHex,
            0.95
          );
          this.spawnPlayerBolt(
            this.shipX + 3.2,
            this.shipY + 0.28 - hover,
            this.shipZ - 0.8,
            0,
            0,
            -128,
            1.45 * this.baseDamageMult,
            false,
            false,
            trailHex,
            0.95
          );
        }
      }
    } else {
      if (this.wingmanLeftMesh) this.wingmanLeftMesh.visible = false;
      if (this.wingmanRightMesh) this.wingmanRightMesh.visible = false;
    }

    // 2. ALWAYS AUTO-SHOOT Weapons (disabled during cinematic boss chase phase or when downed)
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (!chaseActive && !this.coopLocalDowned && this.fireCooldown <= 0) {
      this.firePlayerWeapons();
    }

    this.leftRecoil = THREE.MathUtils.damp(this.leftRecoil, 0, 18, dt);
    this.rightRecoil = THREE.MathUtils.damp(this.rightRecoil, 0, 18, dt);
    this.playerRig.leftCannon.position.z = -0.25 + this.leftRecoil;
    this.playerRig.rightCannon.position.z = -0.25 + this.rightRecoil;
    const lMuzzle = this.playerRig.leftMuzzle.material as THREE.MeshBasicMaterial;
    const rMuzzle = this.playerRig.rightMuzzle.material as THREE.MeshBasicMaterial;
    lMuzzle.opacity = THREE.MathUtils.damp(lMuzzle.opacity, 0, 24, dt);
    rMuzzle.opacity = THREE.MathUtils.damp(rMuzzle.opacity, 0, 24, dt);

    // 3. Level Wave Spawning + End-of-Level Boss Fight (Authoritative on Solo or Co-Op Host)
    const isAuthoritative = !this.coopActive || this.coopIsHost;
    if (isAuthoritative) {
      if (!this.goldenDroneSpawnedThisWave && !this.bossSpawned && (this.waveSpawnQueue.length > 0 || this.enemies.length > 0)) {
        this.goldenDroneTimer -= dt;
        if (this.goldenDroneTimer <= 0) {
          this.goldenDroneSpawnedThisWave = true;
          this.spawnEnemy('golden_drone');
          this.audio.playGoldenDroneAlert();
          this.showBanner('RARE GOLDEN DRONE DETECTED', 1.5);
        }
      }

      if (this.waveSpawnQueue.length > 0) {
        this.spawnCooldown -= enemyDt;
        const maxConcurrent = this.wave >= 6 ? 7 : 5;
        if (this.spawnCooldown <= 0 && this.enemies.length < maxConcurrent) {
          const nextToken = this.waveSpawnQueue.shift()!;
          if (nextToken === 'v_squad') {
            this.spawnFormationSquad(this.wave >= 6 ? 5 : 3);
            this.spawnCooldown = 1.65;
          } else {
            this.spawnEnemy(nextToken);
            this.spawnCooldown = Math.max(0.5, 1.25 - this.wave * 0.035);
          }
        }
      } else if (this.bossPending && !this.bossSpawned && this.enemies.length === 0) {
        // Spawn the End-of-Level Boss!
        this.bossPending = false;
        this.bossSpawned = true;
        this.spawnEnemy('dreadnought');
        this.showBanner(`BOSS ALERT · ${levelCfg.bossTitle}`, 1.6, 'boss');
      } else if (this.bossSpawned && this.enemies.length === 0 && this.bossSlowMoTimer <= 0) {
        // Level Cleared!
        this.audio.playWaveClear();
        this.shield = Math.min(this.maxShield, this.shield + 35);
        if (this.coopActive && this.coopLocalDowned) {
          this.reviveLocalCoopPilot();
        }
        if (this.coopActive && this.coopPartnerState?.downed) {
          this.callbacks.onCoopSend?.({ type: 'coop:revive_partner', targetSlot: this.coopPartnerState.slot });
        }

        if (this.wave >= 30) {
          // Completed all 30 levels!
          this.phase = 'victory';
          const accuracy = this.shotsFired > 0 ? Math.round((this.shotsHit / this.shotsFired) * 100) : 0;
          if (this.coopActive) {
            this.finishCoopMatch(true);
          } else {
            this.emitHud();
            this.callbacks.onGameOver({
              score: this.score,
              wave: 30,
              kills: this.kills,
              maxMultiplier: this.maxMultiplier,
              accuracy,
              victory: true,
              unlockedBadges: Array.from(this.unlockedBadges),
            });
          }
          return;
        }

        const nextLevel = this.wave + 1;
        this.setupLevel(nextLevel);
        if (!this.coopActive) {
          this.callbacks.onWaveCleared(this.exportCheckpoint());
        }
      }

      // Periodic ambient Weapon / Wingman Fragment spawn
      this.fragmentDropTimer -= dt;
      if (this.fragmentDropTimer <= 0) {
        this.fragmentDropTimer = 8.5;
        this.fragmentAmbientCount++;
        const weaponKinds: FragmentKind[] = ['spread', 'stream', 'plasma', 'seeker'];
        const picked: FragmentKind =
          this.fragmentAmbientCount % 3 === 0 || Math.random() < 0.14
            ? 'wingman'
            : weaponKinds[Math.floor(Math.random() * weaponKinds.length)];
        this.spawnFragment(
          THREE.MathUtils.randFloat(-this.boundsX * 0.75, this.boundsX * 0.75),
          THREE.MathUtils.randFloat(-2.5, 3.2),
          -75,
          picked
        );
      }

      // Check simultaneous Co-Op wipe
      if (this.coopActive && !this.coopMatchEnded && this.coopLocalDowned && this.coopPartnerState?.downed) {
        this.finishCoopMatch(false);
        return;
      }
    }

    // 4. Advance Boss Chase Phase & Update Enemies, Bombs, Projectiles, Area Hazards & Fragments
    if (isAuthoritative) {
      this.updateBossChasePhase(dt);
      this.updateEnemies(enemyDt, dt);
    } else {
      this.updateCoopGuestVisuals(dt);
    }
    this.updateEnemyBombs(enemyDt);
    this.updateAreaHazards(enemyDt);
    this.updatePlayerBolts(dt);
    this.updateEnemyBolts(enemyDt);
    this.hazardsEvents.update(
      enemyDt,
      dt,
      this.sectorMode,
      bossActive,
      isAuthoritative,
      this.shipX,
      this.shipY,
      this.shipZ,
      this.magnetTimer > 0 ? 11.5 : 3.2,
      this.invincibleTimer > 0 ||
        this.afterburnerActiveTimer > 0 ||
        this.specialsController.isPlayerUntouchable()
    );
    this.updateFragments(dt);

    if (this.coopActive) {
      this.updateRemotePartner(dt);
      this.flushCoopSync(dt, levelCfg.bossTitle, bossActive);
    }

    // 5. Smooth Chase / Boss Encounter / Orbital Front-Facing Camera
    this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 8.8, dt);
    this.cameraShakeTime += dt;
    const shakeEnv = this.cameraShake * this.cameraShake;
    const shakeAmt = this.cameraShake * 0.44 + shakeEnv * 0.24;
    const sT = this.cameraShakeTime;
    const shakeX = (Math.sin(sT * 54.0) * 0.68 + (Math.random() - 0.5) * 0.32) * shakeAmt;
    const shakeY = (Math.cos(sT * 46.0) * 0.68 + (Math.random() - 0.5) * 0.32) * shakeAmt;
    const shakeRoll = Math.sin(sT * 37.0) * shakeAmt * 0.042;

    if (this.lightRig.hasEngineLight) {
      this.lightRig.engineAccentLight.position.set(this.shipX, this.shipY + 0.1, this.shipZ + 2.4);
      this.lightRig.engineAccentLight.color.setHex(isAfterburnerNow ? 0xfbbf24 : this.getTrailHex());
      this.lightRig.engineAccentLight.intensity = isAfterburnerNow ? 3.2 : isOverdrive ? 2.5 : 1.75;
    }

    const rawB = this.bossChaseBlend;
    const b = rawB * rawB * (3 - 2 * rawB);
    const bossFrame = this.bossSceneBlend * (1 - b);
    const targetFov = Math.max(
      isAfterburnerNow ? 68 : this.barrelRollTimer > 0 ? 63 : isOverdrive ? 60 : 56 + bossFrame * 2.8,
      56 + b * 6
    );
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6.5, dt);
      this.camera.updateProjectionMatrix();
    }

    const theta = b * Math.PI;
    const orbitZ = THREE.MathUtils.lerp(11.4 + bossFrame * 1.3, 14.8, b);
    const targetCamX = this.shipX * THREE.MathUtils.lerp(0.62, 0.48, b) + Math.sin(theta) * 13.5;
    const targetCamY = this.shipY * 0.45 + THREE.MathUtils.lerp(3.15 + bossFrame * 0.35, 2.55, b) + Math.sin(theta) * 1.5;
    const targetCamZ = this.shipZ + Math.cos(theta) * orbitZ;
    const lookX = this.shipX * THREE.MathUtils.lerp(0.42, 0.55, b);
    const lookY = this.shipY * 0.35 + THREE.MathUtils.lerp(-0.28 + bossFrame * 0.45, 0.25, b);
    const lookZ = this.shipZ - Math.cos(theta) * 24;

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, targetCamX, 6.5, dt) + shakeX;
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetCamY, 6.5, dt) + shakeY;
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, targetCamZ, 8.5, dt);
    this.camLookX = THREE.MathUtils.damp(this.camLookX, lookX, 8.5, dt);
    this.camLookY = THREE.MathUtils.damp(this.camLookY, lookY, 8.5, dt);
    this.camLookZ = THREE.MathUtils.damp(this.camLookZ, lookZ, 8.5, dt);
    this.camera.lookAt(this.camLookX, this.camLookY, this.camLookZ);
    if (shakeAmt > 0.002) {
      this.camera.rotation.z += shakeRoll;
    }
  }

  private activateAfterburner(): void {
    this.afterburnerCooldown = AFTERBURNER_COOLDOWN * this.getAbilityCooldownMult();
    this.afterburnerActiveTimer = AFTERBURNER_DURATION;
    this.invulnTimer = Math.max(this.invulnTimer, 0.45);
    this.audio.playAfterburner();
    this.spawnExplosion(this.shipX, this.shipY, this.shipZ + 1.4, 20, this.getTrailHex(), 16);
    this.spawnExplosion(this.shipX, this.shipY, this.shipZ + 1.4, 12, 0xfbbf24, 13);
    this.cameraShake = Math.max(this.cameraShake, 0.28);
  }

  private activateMissileBarrage(): void {
    this.missileCooldown = MISSILE_COOLDOWN * this.getAbilityCooldownMult();
    this.audio.playMissileBarrage();

    const missileCount = 8;
    const targets = this.enemies;
    for (let k = 0; k < missileCount; k++) {
      const frac = (k - (missileCount - 1) / 2) / ((missileCount - 1) / 2);
      const target = targets.length > 0 ? targets[k % targets.length] : null;
      this.spawnPlayerBolt(
        this.shipX + frac * 1.8,
        this.shipY + 0.25 + (k % 2 === 0 ? 0.3 : -0.2),
        this.shipZ - 1.3,
        frac * 28,
        (k % 2 === 0 ? 1 : -1) * 9,
        -95,
        3.8 * this.baseDamageMult,
        true,
        true,
        k % 2 === 0 ? 0xf97316 : 0x38bdf8,
        1.9,
        true,
        target ? target.id : null
      );
    }
    this.spawnExplosion(this.shipX, this.shipY, this.shipZ - 1.2, 10, 0xf97316, 10);
  }

  private activateShieldPulse(): void {
    this.shieldPulseCooldown = SHIELD_PULSE_COOLDOWN * this.getAbilityCooldownMult();
    this.shieldPulseActiveTimer = SHIELD_PULSE_DURATION;
    this.invulnTimer = Math.max(this.invulnTimer, SHIELD_PULSE_DURATION);
    this.shield = Math.min(this.maxShield, this.shield + 30);

    this.shieldPulseRingMesh.position.set(this.shipX, this.shipY, this.shipZ);
    this.shieldPulseRingMesh.scale.setScalar(1);
    this.shieldPulseRingMesh.visible = true;
    this.shieldPulseRingTimer = 0.6;

    this.audio.playShieldPulse();

    // Clear nearby enemy bolts
    for (const b of this.enemyBolts) {
      if (!b.active) continue;
      const dSq = (b.x - this.shipX) ** 2 + (b.y - this.shipY) ** 2 + (b.z - this.shipZ) ** 2;
      if (dSq <= 34 * 34) {
        b.active = false;
      }
    }

    // Vaporize nearby enemy bombs
    for (let j = this.enemyBombs.length - 1; j >= 0; j--) {
      const bomb = this.enemyBombs[j];
      const dSq = (bomb.x - this.shipX) ** 2 + (bomb.y - this.shipY) ** 2 + (bomb.z - this.shipZ) ** 2;
      if (dSq <= 36 * 36) {
        this.score += 120 * this.multiplier;
        this.spawnExplosion(bomb.x, bomb.y, bomb.z, 10, 0x2dd4bf, 12);
        this.scene.remove(bomb.mesh);
        disposeObjectTree(bomb.mesh);
        this.enemyBombs.splice(j, 1);
      }
    }

    // Clear overlapping area hazard telegraphs near player
    for (let h = this.areaHazards.length - 1; h >= 0; h--) {
      const hazard = this.areaHazards[h];
      const dSq = (hazard.x - this.shipX) ** 2 + (hazard.y - this.shipY) ** 2;
      if (dSq <= (hazard.radius + 10) ** 2) {
        this.scene.remove(hazard.visuals.group);
        disposeObjectTree(hazard.visuals.group);
        this.areaHazards.splice(h, 1);
      }
    }

    // Damage and knock back nearby threats
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const dist = Math.hypot(e.x - this.shipX, e.y - this.shipY, e.z - this.shipZ);
      if (dist <= 52) {
        if (e.kind !== 'dreadnought') {
          e.z = Math.max(-74, e.z - 10);
        }
        this.damageEnemy(i, 10 * this.baseDamageMult, e.x, e.y, e.z);
      }
    }

    this.cameraShake = Math.max(this.cameraShake, 0.25);
  }

  private activateSpecialAbility(): void {
    const jet = JETS[this.jetId];
    const durMult = this.getDurationMult();
    const specialDur = jet.specialDuration * durMult;
    this.specialCharge = 0;
    this.specialCooldown = jet.specialCooldown;
    this.specialActiveTimer = specialDur;
    this.audio.playSpecialAbility(this.jetId);
    this.showBanner(`${jet.specialName}!`, 1.45, 'normal');

    if (this.specialsController.isPlayerUntouchable() || this.jetId === 'phantom' || this.jetId === 'chrono' || this.jetId === 'cyber_kitsune' || this.jetId === 'shogun_mk9') {
      this.invulnTimer = Math.max(this.invulnTimer, specialDur);
    }
    if (this.jetId === 'shogun_mk9') {
      this.shield = Math.min(this.maxShield, this.shield + 45);
    }

    this.empRingMesh.position.set(this.shipX, this.shipY, this.shipZ - 1);
    this.empRingMesh.scale.setScalar(1.2);
    (this.empRingMesh.material as THREE.MeshBasicMaterial).color.setHex(jet.accentHex);
    this.empRingMesh.visible = true;
    this.empRingTimer = 0.65;

    this.specialsController.activate(this.jetId, specialDur, this.baseDamageMult);
  }

  private spawnPlayerBolt(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    damage: number,
    homing: boolean,
    splash: boolean,
    colorHex: number,
    scaleMult = 1,
    isMissile = false,
    targetEnemyId: number | null = null,
    visualOnly = false,
    fromSpecial = false
  ): void {
    const bolt = this.playerBolts.find((b) => !b.active);
    if (!bolt) return;
    bolt.active = true;
    bolt.x = x;
    bolt.y = y;
    bolt.z = z;
    bolt.vx = vx;
    bolt.vy = vy;
    bolt.vz = vz;
    bolt.damage = damage;
    bolt.homing = homing;
    bolt.splash = splash;
    bolt.isMissile = isMissile;
    bolt.targetEnemyId = targetEnemyId;
    bolt.trailAccum = 0;
    bolt.colorHex = colorHex;
    bolt.visualOnly = visualOnly;
    (bolt as PlayerBolt & { fromSpecial?: boolean }).fromSpecial = fromSpecial;
    if (splash) {
      bolt.sx = scaleMult * 1.35;
      bolt.sy = scaleMult * 1.35;
      bolt.sz = scaleMult * 0.42;
    } else {
      bolt.sx = scaleMult;
      bolt.sy = scaleMult;
      bolt.sz = scaleMult;
    }
    _boltColor.setHex(colorHex);
    bolt.coreColor.copy(_boltColor).lerp(_whiteColor, 0.62).multiplyScalar(1.38);
    bolt.sheathColor.copy(_boltColor);
    bolt.sheathOpacity = splash ? 0.88 : 0.72;
    if (!visualOnly) {
      this.shotsFired++;
      if (this.coopActive) {
        this.coopPendingShotBolts.push({
          x,
          y,
          z,
          vx,
          vy,
          vz,
          colorHex,
          scale: scaleMult,
          isMissile,
        });
      }
    }
  }

  private firePlayerWeapons(): void {
    const isVanguardOverdrive = this.jetId === 'vanguard' && this.specialActiveTimer > 0;
    const isRoninOverload = this.jetId === 'ronin_x' && this.specialActiveTimer > 0;
    const isValkyrieSiege = this.jetId === 'valkyrie' && this.specialActiveTimer > 0;
    const isChronoBoost = this.jetId === 'chrono' && this.specialActiveTimer > 0;
    const isFever = this.feverTimer > 0;
    const tier = Math.min(5, this.laserLevel + (isVanguardOverdrive || isRoninOverload || isValkyrieSiege ? 1 : 0));
    const dmg =
      this.baseDamageMult *
      (isRoninOverload ? 2.6 : isValkyrieSiege ? 1.4 : isVanguardOverdrive ? 1.35 : 1.0) *
      (isFever ? 1.25 : 1.0);

    let cooldown = 0.135;
    if (this.weaponPattern === 'stream') cooldown = 0.085;
    else if (this.weaponPattern === 'plasma') cooldown = 0.17;
    if (isVanguardOverdrive) cooldown *= 0.56;
    else if (isChronoBoost) cooldown *= 0.74;
    else if (isRoninOverload) cooldown *= 0.76;
    if (isFever) cooldown *= 0.68;

    this.fireCooldown = cooldown;

    const boltSpeed = this.weaponPattern === 'stream' ? -145 : -128;
    const zOrigin = this.shipZ - 1.6;
    const fScale = isFever ? 1.18 : 1.0;
    const fColor = (base: number) => (isFever ? 0xfacc15 : base);

    if (this.weaponPattern === 'spread') {
      // Fan spread: 3 to 7 bolts depending on tier
      const count = 2 + tier;
      for (let i = 0; i < count; i++) {
        const frac = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
        this.spawnPlayerBolt(
          this.shipX + frac * 1.1,
          this.shipY + 0.34,
          zOrigin,
          frac * 24,
          0,
          boltSpeed,
          dmg * 0.9,
          false,
          false,
          fColor(0xfbbf24),
          1.05 * fScale
        );
      }
    } else if (this.weaponPattern === 'stream') {
      // Parallel rapid barrage: 2 to 6 parallel laser streams
      const count = 1 + tier;
      const spacing = 0.45;
      const startX = -((count - 1) * spacing) / 2;
      for (let i = 0; i < count; i++) {
        this.spawnPlayerBolt(
          this.shipX + startX + i * spacing,
          this.shipY + 0.34,
          zOrigin,
          0,
          0,
          boltSpeed,
          dmg * 0.85,
          false,
          false,
          fColor(0x4ade80),
          0.95 * fScale
        );
      }
    } else if (this.weaponPattern === 'plasma') {
      // Heavy explosive plasma orbs (1 to 3 big splash bolts)
      const count = tier >= 4 ? 3 : tier >= 2 ? 2 : 1;
      const offsets = count === 1 ? [0] : count === 2 ? [-0.68, 0.68] : [-0.95, 0, 0.95];
      for (const ox of offsets) {
        this.spawnPlayerBolt(
          this.shipX + ox,
          this.shipY + 0.34,
          zOrigin,
          0,
          0,
          -112,
          dmg * 2.1,
          false,
          true,
          fColor(0xe879f9),
          1.75 * fScale
        );
      }
    } else if (this.weaponPattern === 'seeker') {
      // Main twin cannons + homing cyan seekers
      this.spawnPlayerBolt(this.shipX - 0.62, this.shipY + 0.36, zOrigin, 0, 0, boltSpeed, dmg, false, false, fColor(0x4ade80), fScale);
      this.spawnPlayerBolt(this.shipX + 0.62, this.shipY + 0.36, zOrigin, 0, 0, boltSpeed, dmg, false, false, fColor(0x4ade80), fScale);
      const seekers = Math.min(4, tier);
      for (let i = 0; i < seekers; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        this.spawnPlayerBolt(
          this.shipX + side * (1.2 + i * 0.25),
          this.shipY + 0.2,
          zOrigin + 0.1,
          side * 12,
          0,
          -105,
          dmg * 0.85,
          true,
          false,
          isFever ? 0x38bdf8 : 0x38bdf8,
          1.15 * fScale
        );
      }
    } else {
      // Twin base pattern: scales 2 -> 5 bolts as bullet level rises
      this.spawnPlayerBolt(this.shipX - 0.62, this.shipY + 0.36, zOrigin, 0, 0, boltSpeed, dmg, false, false, fColor(0x4ade80), fScale);
      this.spawnPlayerBolt(this.shipX + 0.62, this.shipY + 0.36, zOrigin, 0, 0, boltSpeed, dmg, false, false, fColor(0x4ade80), fScale);
      if (tier >= 2) {
        this.spawnPlayerBolt(this.shipX, this.shipY + 0.44, zOrigin - 0.2, 0, 0, boltSpeed, dmg * 0.9, false, false, fColor(0x86efac), 1.1 * fScale);
      }
      if (tier >= 4) {
        this.spawnPlayerBolt(this.shipX - 1.45, this.shipY + 0.1, zOrigin + 0.2, -5, 0, boltSpeed, dmg * 0.8, false, false, fColor(0xe879f9), fScale);
        this.spawnPlayerBolt(this.shipX + 1.45, this.shipY + 0.1, zOrigin + 0.2, 5, 0, boltSpeed, dmg * 0.8, false, false, fColor(0xe879f9), fScale);
      }
    }

    if (isVanguardOverdrive) {
      this.spawnPlayerBolt(this.shipX - 1.75, this.shipY + 0.12, zOrigin + 0.15, -10, 0, boltSpeed, dmg * 0.72, false, false, 0xd946ef, 1.2);
      this.spawnPlayerBolt(this.shipX + 1.75, this.shipY + 0.12, zOrigin + 0.15, 10, 0, boltSpeed, dmg * 0.72, false, false, 0xd946ef, 1.2);
    } else if (isRoninOverload) {
      this.spawnPlayerBolt(this.shipX - 1.55, this.shipY + 0.18, zOrigin, 0, 0, -160, dmg * 0.75, false, false, 0xa3e635, 1.35);
      this.spawnPlayerBolt(this.shipX + 1.55, this.shipY + 0.18, zOrigin, 0, 0, -160, dmg * 0.75, false, false, 0xa3e635, 1.35);
    }

    this.leftRecoil = 0.22;
    this.rightRecoil = 0.22;
    (this.playerRig.leftMuzzle.material as THREE.MeshBasicMaterial).opacity = 0.92;
    (this.playerRig.rightMuzzle.material as THREE.MeshBasicMaterial).opacity = 0.92;
    this.audio.playLaser(isVanguardOverdrive || isRoninOverload || isFever || tier >= 4);
  }

  private updateEnemies(dt: number, realDt: number): void {
    this.hideSniperAimBeams();
    let sniperBeamIdx = 0;
    let lockedEnemy: EnemyActor | null = null;
    let bestLockDist = Infinity;
    const afterburnerActive = this.afterburnerActiveTimer > 0;
    const blackoutActive = this.hazardsEvents.getBlackoutFactor() > 0.25;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.age += dt;
      if (e.ramCooldown > 0) e.ramCooldown = Math.max(0, e.ramCooldown - realDt);

      if (e.kind === 'dreadnought' && this.bossChasePhase !== 'none') {
        // Smooth orbital flyby boss chase choreography & barrage scheduler (zero teleport snaps)
        if (this.bossChasePhase === 'entering') {
          const progress = 1 - Math.max(0, this.bossChaseTimer) / BOSS_CHASE_ENTER_DURATION;
          const smoothP = progress * progress * (3 - 2 * progress);
          const arcX = -Math.sin(progress * Math.PI) * 14.5;
          const arcY = THREE.MathUtils.lerp(1.35, 1.15, smoothP) + Math.sin(progress * Math.PI) * 4.4;
          const arcZ = THREE.MathUtils.lerp(e.targetZ, this.shipZ + 30.5, smoothP);
          e.x = THREE.MathUtils.damp(e.x, arcX, 8.0, realDt);
          e.y = THREE.MathUtils.damp(e.y, arcY, 8.0, realDt);
          e.z = THREE.MathUtils.damp(e.z, arcZ, 8.0, realDt);
          e.rig.group.rotation.y = smoothP * Math.PI;
          e.rig.group.rotation.z = Math.sin(progress * Math.PI) * 0.28;
          e.rig.telegraphHalo.visible = false;
        } else if (this.bossChasePhase === 'active') {
          const targetX = THREE.MathUtils.clamp(Math.sin(e.age * 1.15) * 4.8, -this.boundsX * 0.65, this.boundsX * 0.65);
          const targetY = THREE.MathUtils.clamp(1.1 + Math.cos(e.age * 0.9) * 1.15, -2.5, 4.5);
          const prevX = e.x;
          e.x = THREE.MathUtils.damp(e.x, targetX, 3.8, dt);
          e.y = THREE.MathUtils.damp(e.y, targetY, 3.8, dt);
          e.z = THREE.MathUtils.damp(e.z, this.shipZ + 30.5, 6.0, realDt);
          e.rig.group.rotation.y = THREE.MathUtils.damp(e.rig.group.rotation.y, Math.PI, 8, realDt);
          e.rig.group.rotation.z = THREE.MathUtils.clamp((prevX - e.x) * 0.25, -0.35, 0.35);
          this.updateBossChaseBarrage(e, dt);
        } else {
          // 'exiting': smooth starboard orbital flyby back to frontal battle station
          const progress = 1 - Math.max(0, this.bossChaseTimer) / BOSS_CHASE_EXIT_DURATION;
          const smoothP = progress * progress * (3 - 2 * progress);
          const arcX = THREE.MathUtils.lerp(0, e.baseX, smoothP) + Math.sin(progress * Math.PI) * 15.0;
          const arcY = THREE.MathUtils.lerp(1.15, e.baseY, smoothP) + Math.sin(progress * Math.PI) * 4.8;
          const arcZ = THREE.MathUtils.lerp(this.shipZ + 30.5, e.targetZ, smoothP);
          e.x = THREE.MathUtils.damp(e.x, arcX, 8.0, realDt);
          e.y = THREE.MathUtils.damp(e.y, arcY, 8.0, realDt);
          e.z = THREE.MathUtils.damp(e.z, arcZ, 8.0, realDt);
          e.rig.group.rotation.y = Math.PI * (1 + smoothP);
          e.rig.group.rotation.z = -Math.sin(progress * Math.PI) * 0.28;
          e.rig.telegraphHalo.visible = false;
        }

        e.rig.group.position.set(e.x, e.y, e.z);
        if (e.hitFlashTimer > 0) {
          e.hitFlashTimer -= realDt;
          setEnemyHitFlash(e.rig, e.hitFlashTimer > 0);
        }
        continue;
      }

      if (e.kind === 'golden_drone') {
        e.z = THREE.MathUtils.damp(e.z, e.targetZ, 3.6, dt);
        const dir = e.droneSweepDir ?? 1;
        const progress = Math.min(1, e.age / 8.8);
        const sweepX = THREE.MathUtils.lerp(-dir * this.boundsX * 0.95, dir * this.boundsX * 0.95, progress);
        const targetY = THREE.MathUtils.clamp(e.baseY + Math.sin(e.age * 4.4) * 1.9, -2.8, 4.6);
        e.x = THREE.MathUtils.damp(e.x, sweepX, 4.5, dt);
        e.y = THREE.MathUtils.damp(e.y, targetY, 4.5, dt);
        e.rig.group.position.set(e.x, e.y, e.z);
        e.rig.group.rotation.y += realDt * 3.2;
        e.rig.group.rotation.z = Math.sin(e.age * 4.0) * 0.25;
        if (Math.random() < 0.35) {
          this.spawnTrailParticle(e.x, e.y, e.z, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, 6, 0xfacc15, 0.75);
        }
        if (e.hitFlashTimer > 0) {
          e.hitFlashTimer -= realDt;
          setEnemyHitFlash(e.rig, e.hitFlashTimer > 0);
        }
        if (afterburnerActive) {
          const dx = e.x - this.shipX;
          const dy = e.y - this.shipY;
          const dz = Math.abs(e.z - this.shipZ);
          const ramHitRadius = e.radius + 2.35;
          if (dz <= e.radius + 3.2 && dx * dx + dy * dy <= ramHitRadius * ramHitRadius) {
            this.spawnExplosion(e.x, e.y, e.z, 24, 0xfacc15, 16);
            this.damageEnemy(i, e.hp + 999, e.x, e.y, e.z);
            this.cameraShake = Math.min(0.75, this.cameraShake + 0.22);
            continue;
          }
        }
        if (e.age >= 8.8) {
          this.spawnExplosion(e.x, e.y, e.z, 12, 0xfacc15, 10);
          this.scene.remove(e.rig.group);
          disposeObjectTree(e.rig.group);
          this.enemies.splice(i, 1);
          continue;
        }
        const dxL = e.x - this.shipX;
        const dyL = e.y - this.shipY;
        const aimDistL = Math.hypot(dxL, dyL);
        if (aimDistL < bestLockDist) {
          bestLockDist = aimDistL;
          lockedEnemy = e;
        }
        continue;
      }

      if (e.kind === 'kamikaze') {
        if (!e.chargeActive && e.age > 1.35 && e.z > -46) {
          e.chargeActive = true;
          _v1.set(this.shipX - e.x, this.shipY - e.y, this.shipZ + 8 - e.z).normalize();
          const spd = 33;
          e.chargeVx = _v1.x * spd;
          e.chargeVy = _v1.y * spd;
          e.chargeVz = _v1.z * spd;
          this.audio.playEnemyWarning();
        }
        if (e.chargeActive) {
          e.x += (e.chargeVx ?? 0) * dt;
          e.y += (e.chargeVy ?? 0) * dt;
          e.z += (e.chargeVz ?? 28) * dt;
          e.rig.group.position.set(e.x, e.y, e.z);
          e.rig.group.rotation.z += realDt * 9.5;
          if (Math.abs(e.z - this.shipZ) < 2.3) {
            const dxK = e.x - this.shipX;
            const dyK = e.y - this.shipY;
            if (dxK * dxK + dyK * dyK <= (e.radius + 1.4) ** 2) {
              this.spawnExplosion(e.x, e.y, e.z, 22, 0xf97316, 15);
              this.audio.playExplosion('small');
              this.scene.remove(e.rig.group);
              disposeObjectTree(e.rig.group);
              this.enemies.splice(i, 1);
              this.waveKills++;
              if (this.afterburnerActiveTimer <= 0 && this.invulnTimer <= 0 && this.invincibleTimer <= 0) {
                this.damagePlayer(32, { isHeavy: true, sourceX: e.x, sourceY: e.y });
              }
              continue;
            }
          }
          if (e.z > this.shipZ + 12) {
            this.scene.remove(e.rig.group);
            disposeObjectTree(e.rig.group);
            this.enemies.splice(i, 1);
            this.waveKills++;
            continue;
          }
        }
      }

      if (e.kind === 'shielded' && e.rig.shieldBubble) {
        e.rig.shieldBubble.visible = (e.enemyShield ?? 0) > 0;
        e.rig.shieldBubble.rotation.y += realDt * 1.4;
      }

      if (afterburnerActive) {
        // Sweep enemies rapidly through the player's super-speed corridor for exciting ramming passes
        const passSpeed = e.kind === 'dreadnought' ? 20 : 31;
        e.z += passSpeed * realDt;
        if (e.z > this.shipZ + 6) {
          e.z = -68;
        }
      } else if (!e.chargeActive) {
        const approachRate = e.rearAmbush ? 3.2 : e.kind === 'dreadnought' ? 1.6 : 2.6;
        e.z = THREE.MathUtils.damp(e.z, e.targetZ, approachRate, dt);
        if (e.rearAmbush && e.z < -8) {
          e.rearAmbush = false;
        }
      }

      if (!e.chargeActive) {
        const swayAmp = e.formationLock
          ? 2.5
          : e.kind === 'dreadnought'
          ? 4.8
          : e.kind === 'bomber'
          ? 3.5
          : e.kind === 'gunship'
          ? 3.8
          : e.kind === 'split_mini'
          ? 4.4
          : 3.4;
        const swayFreq = e.formationLock
          ? 1.05
          : e.kind === 'dreadnought'
          ? 0.6
          : e.kind === 'bomber'
          ? 0.75
          : e.kind === 'gunship'
          ? 0.9
          : e.kind === 'split_mini'
          ? 2.2
          : 1.45;
        const targetX = THREE.MathUtils.clamp(
          e.baseX + Math.sin(e.age * swayFreq + e.phaseOffset) * swayAmp,
          -this.boundsX,
          this.boundsX
        );
        const targetY = THREE.MathUtils.clamp(
          e.baseY + Math.cos(e.age * swayFreq * 0.8 + e.phaseOffset) * (e.formationLock ? 0.85 : 1.4),
          -3.5,
          5.0
        );
        const prevX = e.x;
        e.x = THREE.MathUtils.damp(e.x, targetX, 3.8, dt);
        e.y = THREE.MathUtils.damp(e.y, targetY, 3.8, dt);

        e.rig.group.position.set(e.x, e.y, e.z);
        const distBoost = 1 + THREE.MathUtils.clamp((Math.abs(e.z - this.shipZ) - 14) / 68, 0, 0.44);
        e.rig.group.scale.setScalar(e.rig.baseScale * distBoost);
        e.rig.group.rotation.y = THREE.MathUtils.damp(e.rig.group.rotation.y, 0, 8, realDt);
        e.rig.group.rotation.z = THREE.MathUtils.clamp((prevX - e.x) * 0.38, -0.45, 0.45);
      }

      if (blackoutActive && e.pendingAttack === 'none') {
        const coreMat = e.rig.coreMesh.material as THREE.MeshStandardMaterial;
        coreMat.emissiveIntensity = 2.6;
      }

      if (e.hitFlashTimer > 0) {
        e.hitFlashTimer -= realDt;
        setEnemyHitFlash(e.rig, e.hitFlashTimer > 0);
      }

      // Afterburner Ram Collision: obliterates standard enemies & slams heavy damage into bosses!
      if (afterburnerActive) {
        const dx = e.x - this.shipX;
        const dy = e.y - this.shipY;
        const dz = Math.abs(e.z - this.shipZ);
        const ramHitRadius = e.radius + 2.35;
        if (dz <= e.radius + 3.2 && dx * dx + dy * dy <= ramHitRadius * ramHitRadius) {
          if (e.kind !== 'dreadnought') {
            this.spawnExplosion(e.x, e.y, e.z, 22, 0x38bdf8, 16);
            this.damageEnemy(i, e.hp + 999, e.x, e.y, e.z);
            this.cameraShake = Math.min(0.75, this.cameraShake + 0.22);
            continue;
          } else if (e.ramCooldown <= 0) {
            e.ramCooldown = 0.7;
            e.z = -40;
            this.spawnExplosion(e.x, e.y, this.shipZ - 1.5, 24, 0x38bdf8, 18);
            this.cameraShake = Math.min(0.8, this.cameraShake + 0.35);
            this.damageEnemy(i, 22 * this.baseDamageMult, e.x, e.y, e.z);
            if (!this.enemies[i]) continue;
          }
        }
      }

      // Boss HP phase transition notifications & periodic chase phase trigger (Sector Finales: levels 4, 8, 12, 16, 20)
      if (e.kind === 'dreadnought') {
        const hpRatio = e.hp / Math.max(1, e.maxHp);
        if (
          this.canTriggerBossChase() &&
          !this.bossChaseCompleted &&
          this.bossChasePhase === 'none' &&
          e.hp > 0 &&
          hpRatio <= 0.5
        ) {
          this.beginBossChase(e);
          continue;
        }
        if (hpRatio <= 0.3 && e.bossPhaseNotified < 3) {
          e.bossPhaseNotified = 3;
        } else if (hpRatio <= 0.6 && e.bossPhaseNotified < 2) {
          e.bossPhaseNotified = 2;
        }
      }

      if (e.z > -72 && !afterburnerActive) {
        // Multi-round aimed burst continuation
        if (e.burstRemaining > 0) {
          e.burstIntervalTimer -= dt;
          if (e.burstIntervalTimer <= 0) {
            e.burstRemaining--;
            e.burstIntervalTimer = 0.16;
            this.fireAimedShot(e);
          }
        }

        // Telegraph Charge-Up Cue -> Fire Pattern
        if (e.pendingAttack !== 'none') {
          e.telegraphTimer -= dt;
          const progress = 1 - Math.max(0, e.telegraphTimer) / Math.max(0.01, e.telegraphDuration);
          const halo = e.rig.telegraphHalo;
          const haloMat = halo.material as THREE.MeshBasicMaterial;
          halo.visible = true;
          const color =
            e.pendingAttack === 'spread'
              ? 0xff3355
              : e.pendingAttack === 'tracking'
              ? 0xd946ef
              : e.pendingAttack === 'area'
              ? 0xff3b30
              : 0xffaa22;
          haloMat.color.setHex(color);
          haloMat.opacity = 0.35 + progress * 0.65;
          halo.scale.setScalar(1.65 - progress * 0.9);
          halo.rotation.z += dt * 7;

          const coreMat = e.rig.coreMesh.material as THREE.MeshStandardMaterial;
          coreMat.emissiveIntensity = 2.0 + Math.sin(e.age * 36) * 0.6;

          if (e.kind === 'sniper' && e.pendingAttack === 'aimed' && sniperBeamIdx < 3) {
            this.updateSniperAimBeam(
              sniperBeamIdx++,
              e.x,
              e.y,
              e.z + 1.2,
              this.shipX,
              this.shipY,
              this.shipZ
            );
          }

          if (e.telegraphTimer <= 0) {
            const chosen = e.pendingAttack;
            e.pendingAttack = 'none';
            halo.visible = false;
            coreMat.emissiveIntensity = 1.05;
            this.executeEnemyAttack(e, chosen);
          }
        } else if ((e.mindHackTimer ?? 0) <= 0) {
          e.rig.telegraphHalo.visible = false;
          e.fireTimer -= dt;
          if (e.fireTimer <= 0) {
            this.beginEnemyTelegraph(e);
          }
        } else {
          // Mind-hacked enemy flashes magenta halo while fighting other hostiles
          e.rig.telegraphHalo.visible = true;
          e.rig.telegraphHalo.scale.setScalar(1.3 + Math.sin(e.age * 16) * 0.25);
        }

        // Special Bombs from Bombers, Mine Layers, Gunships, and every Boss
        if (
          e.kind === 'dreadnought' ||
          e.kind === 'bomber' ||
          e.kind === 'mine_layer' ||
          (e.kind === 'gunship' && this.wave >= 2)
        ) {
          e.bombTimer -= dt;
          if (e.bombTimer <= 0) {
            this.launchSpecialBomb(e);
            e.bombTimer =
              e.kind === 'dreadnought'
                ? 3.5
                : e.kind === 'mine_layer'
                ? 2.8
                : e.kind === 'bomber'
                ? 3.8
                : 5.6;
          }
        }
      } else {
        e.rig.telegraphHalo.visible = false;
      }

      const dx = e.x - this.shipX;
      const dy = e.y - this.shipY;
      const aimDist = Math.hypot(dx, dy);
      if (aimDist < bestLockDist && e.z < -8) {
        bestLockDist = aimDist;
        lockedEnemy = e;
      }
    }

    if (lockedEnemy) {
      this.reticleGroup.visible = true;
      _v1.set(lockedEnemy.x, lockedEnemy.y, lockedEnemy.z + lockedEnemy.radius * 0.8);
      this.reticleGroup.position.lerp(_v1, Math.min(1, dt * 16));
      const s = lockedEnemy.kind === 'dreadnought' ? 3.0 : lockedEnemy.kind === 'gunship' ? 1.65 : 1.2;
      this.reticleGroup.scale.setScalar(s);
      this.reticleGroup.rotation.z += dt * 1.8;
    } else {
      this.reticleGroup.visible = false;
    }
  }

  private canTriggerBossChase(): boolean {
    return this.wave % 4 === 0 || this.wave === 30;
  }

  private beginBossChase(boss: EnemyActor): void {
    this.bossChaseCompleted = true;
    this.bossChasePhase = 'entering';
    this.bossChaseTimer = BOSS_CHASE_ENTER_DURATION;
    this.chaseBarrageTimer = 0.55;
    this.chaseTelegraphTimer = 0;
    this.chaseSubWaveRemaining = 0;
    this.chaseSubWaveInterval = 0;
    this.chasePatternIndex = 0;
    this.chaseGapCenter = 0;
    this.chaseSweepSign = 1;

    boss.pendingAttack = 'none';
    boss.telegraphTimer = 0;
    boss.burstRemaining = 0;
    boss.rig.telegraphHalo.visible = false;

    for (const b of this.enemyBolts) {
      if (b.active) {
        b.active = false;
      }
    }
    for (const bomb of this.enemyBombs) {
      this.scene.remove(bomb.mesh);
      disposeObjectTree(bomb.mesh);
    }
    this.enemyBombs = [];
    for (const h of this.areaHazards) {
      this.scene.remove(h.visuals.group);
      disposeObjectTree(h.visuals.group);
    }
    this.areaHazards = [];
    for (const pb of this.playerBolts) {
      if (pb.active && pb.homing) {
        pb.homing = false;
        pb.targetEnemyId = null;
      }
    }

    this.invulnTimer = Math.max(this.invulnTimer, BOSS_CHASE_ENTER_DURATION + 0.5);
    this.cameraShake = Math.max(this.cameraShake, 0.35);
    this.audio.playEnemyWarning();
  }

  private updateBossChasePhase(dt: number): void {
    const activeBoss = this.enemies.find((e) => e.kind === 'dreadnought') ?? null;
    if (this.bossChasePhase !== 'none' && !activeBoss) {
      this.resetBossChaseState(false);
    }

    if (this.bossChasePhase === 'entering') {
      this.bossChaseTimer -= dt;
      if (this.bossChaseTimer <= 0) {
        this.bossChasePhase = 'active';
        this.bossChaseTimer = BOSS_CHASE_DURATION;
        this.chaseBarrageTimer = 0.55;
        this.chaseTelegraphTimer = 0;
        this.chaseSubWaveRemaining = 0;
      }
    } else if (this.bossChasePhase === 'active') {
      this.bossChaseTimer -= dt;
      if (this.bossChaseTimer <= 0) {
        for (const b of this.enemyBolts) {
          if (b.active) {
            b.active = false;
          }
        }
        if (activeBoss) {
          activeBoss.rig.telegraphHalo.visible = false;
          activeBoss.pendingAttack = 'none';
          activeBoss.burstRemaining = 0;
          activeBoss.fireTimer = 1.4;
          activeBoss.bombTimer = 2.6;
        }
        this.invulnTimer = Math.max(this.invulnTimer, 1.35);
        this.bossChasePhase = 'exiting';
        this.bossChaseTimer = BOSS_CHASE_EXIT_DURATION;
      }
    } else if (this.bossChasePhase === 'exiting') {
      this.bossChaseTimer -= dt;
      if (this.bossChaseTimer <= 0) {
        this.bossChasePhase = 'none';
        this.bossChaseTimer = 0;
        this.fireCooldown = 0.08;
      }
    }

    const targetBlend =
      this.bossChasePhase === 'entering' || this.bossChasePhase === 'active' ? 1 : 0;
    this.bossChaseBlend = THREE.MathUtils.damp(this.bossChaseBlend, targetBlend, 4.4, dt);
    if (this.bossChasePhase === 'none' && this.bossChaseBlend < 0.002) {
      this.bossChaseBlend = 0;
    }
  }

  private updateBossChaseBarrage(boss: EnemyActor, dt: number): void {
    const coreMat = boss.rig.coreMesh.material as THREE.MeshStandardMaterial;

    if (this.chaseSubWaveRemaining > 0) {
      boss.rig.telegraphHalo.visible = false;
      coreMat.emissiveIntensity = 1.6;
      this.chaseSubWaveInterval -= dt;
      if (this.chaseSubWaveInterval <= 0) {
        this.fireBossChaseSalvo(boss);
        this.chaseSubWaveRemaining--;
        this.chaseSubWaveInterval = this.chasePatternIndex % 3 === 1 ? 0.34 : 0.45;
        if (this.chaseSubWaveRemaining <= 0) {
          this.chasePatternIndex++;
          this.chaseSweepSign *= -1;
          this.chaseBarrageTimer = 1.15;
        }
      }
      return;
    }

    if (this.chaseTelegraphTimer > 0) {
      this.chaseTelegraphTimer -= dt;
      const progress = 1 - Math.max(0, this.chaseTelegraphTimer) / Math.max(0.01, this.chaseTelegraphDuration);
      const halo = boss.rig.telegraphHalo;
      const haloMat = halo.material as THREE.MeshBasicMaterial;
      halo.visible = true;
      haloMat.color.setHex(0xff3b30);
      haloMat.opacity = 0.45 + progress * 0.55;
      halo.scale.setScalar(1.8 - progress * 1.0);
      halo.rotation.z += dt * 9;
      coreMat.emissiveIntensity = 2.2 + Math.sin(boss.age * 40) * 0.6;

      if (this.chaseTelegraphTimer <= 0) {
        halo.visible = false;
        coreMat.emissiveIntensity = 1.4;
        const pattern = this.chasePatternIndex % 3;
        this.chaseSubWaveRemaining = pattern === 1 ? 3 : 2;
        this.chaseSubWaveInterval = 0;
      }
      return;
    }

    boss.rig.telegraphHalo.visible = false;
    coreMat.emissiveIntensity = 1.05;
    this.chaseBarrageTimer -= dt;
    if (this.chaseBarrageTimer <= 0) {
      const gapChoices = [-6.5, 0, 6.5];
      this.chaseGapCenter = gapChoices[this.chasePatternIndex % gapChoices.length];
      this.chaseTelegraphDuration = 0.7;
      this.chaseTelegraphTimer = this.chaseTelegraphDuration;
      this.audio.playEnemyWarning();
    }
  }

  private fireBossChaseSalvo(boss: EnemyActor): void {
    const pattern = this.chasePatternIndex % 3;
    const waveDmg = Math.floor((this.wave - 1) * 0.85);
    const damage = 30 + waveDmg;
    const boltSpeed = 30 + this.wave * 0.35;
    const spawnZ = boss.z - 2.6; // Behind player (~+27.9), traveling -Z toward player

    if (pattern === 0) {
      // Widely spaced curtain with a generous open dodge lane centered at chaseGapCenter
      const volleyIdx = 2 - this.chaseSubWaveRemaining;
      const rowY = THREE.MathUtils.clamp(
        this.shipY + (volleyIdx === 1 ? 1.5 : 0),
        this.minY + 0.8,
        this.maxY - 0.8
      );
      for (let tx = -10.2; tx <= 10.3; tx += 3.4) {
        if (Math.abs(tx - this.chaseGapCenter) < 3.5) continue;
        _v1.set(tx - boss.x, rowY - boss.y, this.shipZ - spawnZ).normalize();
        this.spawnEnemyBolt(
          boss.x,
          boss.y,
          spawnZ,
          _v1.x * boltSpeed,
          _v1.y * boltSpeed,
          _v1.z * boltSpeed,
          damage,
          'spread',
          1.35,
          true
        );
      }
    } else if (pattern === 1) {
      // Sweeper pair moving across the trench in 3 readable steps, leaving most of the arena open
      const stepIdx = 3 - this.chaseSubWaveRemaining;
      const frac = stepIdx / 2;
      const sweepX = this.chaseSweepSign * (-8.5 + frac * 17.0);
      for (let r = 0; r <= 1; r++) {
        const ty = THREE.MathUtils.clamp(this.shipY + (r === 0 ? -1.4 : 1.4), this.minY + 0.5, this.maxY - 0.5);
        _v1.set(sweepX - boss.x, ty - boss.y, this.shipZ - spawnZ).normalize();
        this.spawnEnemyBolt(
          boss.x,
          boss.y,
          spawnZ,
          _v1.x * boltSpeed,
          _v1.y * boltSpeed,
          _v1.z * boltSpeed,
          damage,
          'aimed',
          1.35,
          true
        );
      }
    } else {
      // Wide diamond ring leaving a large central and outer dodge space
      const volleyIdx = 2 - this.chaseSubWaveRemaining;
      const ringRadius = volleyIdx % 2 === 0 ? 5.4 : 7.0;
      const count = 4;
      const angleOffset = volleyIdx * (Math.PI / 4);
      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2 + angleOffset;
        const tx = THREE.MathUtils.clamp(this.shipX + Math.cos(a) * ringRadius, -this.boundsX, this.boundsX);
        const ty = THREE.MathUtils.clamp(this.shipY + Math.sin(a) * (ringRadius * 0.65), this.minY, this.maxY);
        _v1.set(tx - boss.x, ty - boss.y, this.shipZ - spawnZ).normalize();
        this.spawnEnemyBolt(
          boss.x,
          boss.y,
          spawnZ,
          _v1.x * boltSpeed,
          _v1.y * boltSpeed,
          _v1.z * boltSpeed,
          damage,
          k % 2 === 0 ? 'spread' : 'aimed',
          1.35,
          true
        );
      }
    }
  }

  private beginEnemyTelegraph(e: EnemyActor): void {
    const rateBoost = Math.max(0.55, 1 - this.wave * 0.02);
    let attack: PendingAttackKind = 'aimed';
    let telegraphDur = 0.42;
    let nextCd = 2.5 * rateBoost;

    if (e.kind === 'scout' || e.kind === 'split_mini') {
      attack = 'aimed';
      telegraphDur = 0.38;
      nextCd = (e.kind === 'split_mini' ? 2.0 : 2.4) * rateBoost;
    } else if (e.kind === 'sniper') {
      attack = 'aimed';
      telegraphDur = 0.85; // Clear aiming line telegraph before firing fast round
      nextCd = 2.8 * rateBoost;
    } else if (e.kind === 'shielded' || e.kind === 'mine_layer' || e.kind === 'splitter') {
      attack = e.kind === 'splitter' ? 'spread' : 'aimed';
      telegraphDur = 0.48;
      nextCd = 2.4 * rateBoost;
    } else if (e.kind === 'gunship') {
      const cycle: PendingAttackKind[] = ['spread', 'aimed'];
      attack = cycle[e.attackCycleIndex % cycle.length];
      e.attackCycleIndex++;
      telegraphDur = attack === 'spread' ? 0.55 : 0.44;
      nextCd = 2.25 * rateBoost;
    } else if (e.kind === 'bomber') {
      const cycle: PendingAttackKind[] =
        this.wave >= 3 ? ['tracking', 'aimed', 'area'] : ['tracking', 'aimed'];
      attack = cycle[e.attackCycleIndex % cycle.length];
      e.attackCycleIndex++;
      telegraphDur = attack === 'area' ? 0.65 : 0.58;
      nextCd = 2.85 * rateBoost;
    } else {
      // Dreadnought Boss readable 3-phase attack cadence
      const hpRatio = e.hp / Math.max(1, e.maxHp);
      const phaseCycle: PendingAttackKind[] =
        hpRatio <= 0.3
          ? ['spread', 'area', 'tracking', 'aimed', 'area']
          : hpRatio <= 0.6
          ? ['spread', 'area', 'aimed', 'tracking']
          : ['aimed', 'spread', 'aimed', 'tracking'];
      attack = phaseCycle[e.attackCycleIndex % phaseCycle.length];
      e.attackCycleIndex++;
      telegraphDur = attack === 'area' ? 0.65 : attack === 'spread' ? 0.55 : 0.48;
      nextCd = (hpRatio <= 0.3 ? 1.35 : hpRatio <= 0.6 ? 1.55 : 1.8) * Math.max(0.7, rateBoost);
    }

    e.pendingAttack = attack;
    e.telegraphDuration = telegraphDur;
    e.telegraphTimer = telegraphDur;
    e.fireTimer = nextCd;
    if (attack === 'area' || attack === 'spread') {
      this.audio.playEnemyWarning();
    }
  }

  private executeEnemyAttack(e: EnemyActor, attack: PendingAttackKind): void {
    if (attack === 'aimed') {
      e.burstRemaining = e.kind === 'dreadnought' ? 2 : e.kind === 'gunship' ? 1 : 1;
      e.burstIntervalTimer = 0.16;
      this.fireAimedShot(e);
      return;
    }

    if (attack === 'spread') {
      this.fireSpreadFan(e);
      return;
    }

    if (attack === 'tracking') {
      this.fireTrackingOrbs(e);
      return;
    }

    if (attack === 'area') {
      this.spawnTelegraphedAreaAttack(e);
    }
  }

  private spawnEnemyBolt(
    sx: number,
    sy: number,
    sz: number,
    vx: number,
    vy: number,
    vz: number,
    damage: number,
    pattern: EnemyBoltPattern,
    scale: number,
    isHeavy = false,
    fromNetwork = false
  ): void {
    const bolt = this.enemyBolts.find((b) => !b.active);
    if (!bolt) return;
    bolt.active = true;
    bolt.x = sx;
    bolt.y = sy;
    bolt.z = sz;
    bolt.vx = vx;
    bolt.vy = vy;
    bolt.vz = vz;
    bolt.damage = damage;
    bolt.isHeavy = isHeavy;
    bolt.pattern = pattern;
    bolt.hp = pattern === 'tracking' ? 2 : 1;
    bolt.age = 0;

    if (pattern === 'spread') {
      _boltColor.setHex(0xff3355);
      bolt.coreColor.copy(_boltColor).lerp(_whiteColor, 0.58).multiplyScalar(1.28);
      bolt.sheathColor.copy(_boltColor);
      bolt.sheathOpacity = 0.8;
      bolt.sx = scale * 0.62;
      bolt.sy = scale * 0.62;
      bolt.sz = scale * 3.2;
    } else if (pattern === 'tracking') {
      _boltColor.setHex(0xd946ef);
      bolt.coreColor.copy(_boltColor).lerp(_whiteColor, 0.52).multiplyScalar(1.25);
      bolt.sheathColor.copy(_boltColor);
      bolt.sheathOpacity = 0.82;
      bolt.sx = scale * 1.25;
      bolt.sy = scale * 1.25;
      bolt.sz = scale * 1.25;
    } else {
      _boltColor.setHex(0xff9c24);
      bolt.coreColor.copy(_boltColor).lerp(_whiteColor, 0.62).multiplyScalar(1.32);
      bolt.sheathColor.copy(_boltColor);
      bolt.sheathOpacity = 0.76;
      bolt.sx = scale * 0.48;
      bolt.sy = scale * 0.48;
      bolt.sz = scale * 3.9;
    }

    if (this.coopActive && this.coopIsHost && !fromNetwork) {
      this.coopPendingEnemyBolts.push({
        x: sx,
        y: sy,
        z: sz,
        vx,
        vy,
        vz,
        damage,
        pattern,
        scale,
        isHeavy,
      });
    }
  }

  private getCoopTargetPos(): { x: number; y: number; z: number } {
    if (!this.coopActive || !this.coopPartnerState || this.coopPartnerState.downed) {
      return { x: this.shipX, y: this.shipY, z: this.shipZ };
    }
    if (this.coopLocalDowned) {
      return { x: this.coopPartnerState.x, y: this.coopPartnerState.y, z: this.coopPartnerState.z };
    }
    return Math.random() < 0.5
      ? { x: this.shipX, y: this.shipY, z: this.shipZ }
      : { x: this.coopPartnerState.x, y: this.coopPartnerState.y, z: this.coopPartnerState.z };
  }

  private fireAimedShot(e: EnemyActor): void {
    const speed = 34 + this.wave * 0.95;
    const waveDmg = Math.floor((this.wave - 1) * 0.75);
    const isBoss = e.kind === 'dreadnought';
    const isGunship = e.kind === 'gunship';
    const damage = (isBoss ? 28 : isGunship ? 22 : 17) + waveDmg;
    const target = this.getCoopTargetPos();

    const shootFrom = (ox: number, oy: number, offsetTargetX = 0) => {
      const sx = e.x + ox;
      const sy = e.y + oy;
      const sz = e.z + 1.6;
      _v1.set(target.x + offsetTargetX - sx, target.y - sy, target.z - sz).normalize();
      this.spawnEnemyBolt(
        sx,
        sy,
        sz,
        _v1.x * speed,
        _v1.y * speed,
        _v1.z * speed,
        damage,
        'aimed',
        isBoss ? 1.35 : 1.05,
        isBoss
      );
    };

    if (e.kind === 'dreadnought') {
      shootFrom(-4.2, -0.1, -1.6);
      shootFrom(4.2, -0.1, 1.6);
    } else if (e.kind === 'gunship') {
      shootFrom(-1.75, 0, -0.6);
      shootFrom(1.75, 0, 0.6);
    } else {
      shootFrom(0, 0, 0);
    }
  }

  private fireSpreadFan(e: EnemyActor): void {
    const speed = 28.5 + this.wave * 0.85;
    const waveDmg = Math.floor((this.wave - 1) * 0.75);
    const isBoss = e.kind === 'dreadnought';
    const hpRatio = e.hp / Math.max(1, e.maxHp);
    const count = isBoss ? (hpRatio <= 0.3 ? 7 : 5) : 3;
    const sx = e.x;
    const sy = e.y;
    const sz = e.z + 1.8;

    _v1.set(this.shipX - sx, this.shipY - sy, this.shipZ - sz).normalize();
    const baseAngle = Math.atan2(_v1.x, _v1.z);
    const maxSpread = isBoss ? 0.56 : 0.36;

    for (let i = 0; i < count; i++) {
      const frac = (i / (count - 1)) * 2 - 1;
      const angle = baseAngle + frac * maxSpread;
      this.spawnEnemyBolt(
        sx,
        sy,
        sz,
        Math.sin(angle) * speed,
        _v1.y * speed,
        Math.cos(angle) * speed,
        (isBoss ? 26 : 19) + waveDmg,
        'spread',
        isBoss ? 1.3 : 1.1,
        isBoss
      );
    }
  }

  private fireTrackingOrbs(e: EnemyActor): void {
    const speed = 18.0;
    const waveDmg = Math.floor((this.wave - 1) * 0.85);
    const isBoss = e.kind === 'dreadnought';
    const count = isBoss ? 2 : 1;
    for (let k = 0; k < count; k++) {
      const ox = count === 2 ? (k === 0 ? -3.4 : 3.4) : 0;
      const sx = e.x + ox;
      const sy = e.y - 0.2;
      const sz = e.z + 2.0;
      _v1.set(this.shipX - sx, this.shipY - sy, this.shipZ - sz).normalize();
      this.spawnEnemyBolt(
        sx,
        sy,
        sz,
        _v1.x * speed,
        _v1.y * speed,
        _v1.z * speed,
        (isBoss ? 40 : 32) + waveDmg,
        'tracking',
        1.25,
        true
      );
    }
  }

  private spawnTelegraphedAreaAttack(e: EnemyActor): void {
    const isBoss = e.kind === 'dreadnought';
    const waveDmg = Math.floor((this.wave - 1) * 0.9);
    const hpRatio = e.hp / Math.max(1, e.maxHp);
    const laneCount = isBoss && hpRatio <= 0.3 ? 2 : 1;
    const radius = isBoss ? 3.25 : 2.65;
    const target = this.getCoopTargetPos();

    for (let i = 0; i < laneCount; i++) {
      const offsetX = laneCount === 2 ? (i === 0 ? -3.2 : 3.2) : 0;
      const targetX = THREE.MathUtils.clamp(target.x + offsetX, -this.boundsX + 1.5, this.boundsX - 1.5);
      const targetY = THREE.MathUtils.clamp(target.y, this.minY + 1.0, this.maxY - 1.0);
      const visuals = createAreaHazardVisuals(radius);
      visuals.group.position.set(targetX, targetY, 0);
      this.scene.add(visuals.group);

      const dmg = (isBoss ? 48 : 36) + waveDmg;
      this.areaHazards.push({
        visuals,
        x: targetX,
        y: targetY,
        radius,
        warningTimer: 1.25,
        warningDuration: 1.25,
        strikeTimer: 0.42,
        hasStruck: false,
        damage: dmg,
      });

      if (this.coopActive && this.coopIsHost) {
        this.coopPendingAreaHazards.push({
          x: targetX,
          y: targetY,
          radius,
          warningDuration: 1.25,
          damage: dmg,
        });
      }
    }
    this.audio.playEnemyWarning();
  }

  private updateAreaHazards(dt: number): void {
    for (let i = this.areaHazards.length - 1; i >= 0; i--) {
      const h = this.areaHazards[i];
      const ringMat = h.visuals.ringMesh.material as THREE.MeshBasicMaterial;
      const innerMat = h.visuals.innerRingMesh.material as THREE.MeshBasicMaterial;
      const beamMat = h.visuals.beamMesh.material as THREE.MeshBasicMaterial;

      if (h.warningTimer > 0) {
        h.warningTimer -= dt;
        const progress = 1 - Math.max(0, h.warningTimer) / h.warningDuration;
        const pulse = 0.55 + Math.abs(Math.sin(progress * Math.PI * 6)) * 0.45;
        ringMat.opacity = pulse;
        innerMat.opacity = 0.85;
        h.visuals.innerRingMesh.scale.setScalar(1.9 - progress * 0.9);
        beamMat.opacity = 0.12 + progress * 0.22;
      } else {
        if (!h.hasStruck) {
          h.hasStruck = true;
          this.audio.playAreaBeam();
          ringMat.color.setHex(0xffffff);
          beamMat.color.setHex(0xffedd5);
          h.visuals.beamMesh.scale.set(2.4, 2.4, 1);
          beamMat.opacity = 0.92;
          this.spawnExplosion(h.x, h.y, this.shipZ, 24, 0xff3b30, 16);

          if (
            this.invulnTimer <= 0 &&
            this.afterburnerActiveTimer <= 0 &&
            this.shieldPulseActiveTimer <= 0
          ) {
            const dx = this.shipX - h.x;
            const dy = this.shipY - h.y;
            if (dx * dx + dy * dy <= h.radius * h.radius) {
              this.damagePlayer(h.damage, {
                isHeavy: true,
                invulnDuration: 0.44,
                sourceX: h.x,
                sourceY: h.y,
              });
            }
          }
        }

        h.strikeTimer -= dt;
        const fade = Math.max(0, h.strikeTimer / 0.42);
        ringMat.opacity = fade;
        innerMat.opacity = fade;
        beamMat.opacity = fade * 0.9;

        if (h.strikeTimer <= 0) {
          this.scene.remove(h.visuals.group);
          disposeObjectTree(h.visuals.group);
          this.areaHazards.splice(i, 1);
        }
      }
    }
  }

  private launchSpecialBomb(e: EnemyActor): void {
    const kinds: BombKind[] =
      e.kind === 'dreadnought'
        ? ['cluster', 'mine', 'torpedo']
        : e.kind === 'mine_layer'
        ? ['mine']
        : e.kind === 'bomber'
        ? ['cluster', 'mine']
        : ['torpedo'];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const mesh = createBombMesh(kind);
    const sx = e.x;
    const sy = e.y - 0.5;
    const sz = e.z + 2.0;
    mesh.position.set(sx, sy, sz);
    this.scene.add(mesh);

    const target = this.getCoopTargetPos();
    _v1.set(target.x - sx, target.y - sy, target.z - sz).normalize();
    const speed = kind === 'torpedo' ? 26 : kind === 'cluster' ? 20 : 14.5;
    const vx = _v1.x * speed;
    const vy = _v1.y * speed;
    const vz = _v1.z * speed;
    const hp = kind === 'torpedo' ? 2 : 3;
    const fuseTimer = kind === 'cluster' ? 1.45 : kind === 'mine' ? 4.5 : 8.0;

    this.enemyBombs.push({
      kind,
      mesh,
      x: sx,
      y: sy,
      z: sz,
      vx,
      vy,
      vz,
      hp,
      age: 0,
      fuseTimer,
    });

    if (this.coopActive && this.coopIsHost) {
      this.callbacks.onCoopSend?.({
        type: 'coop:bomb_spawn',
        bomb: { kind, x: sx, y: sy, z: sz, vx, vy, vz, hp, fuseTimer },
      });
    }
  }

  private updateEnemyBombs(dt: number): void {
    const waveDmg = Math.floor((this.wave - 1) * 0.85);
    for (let i = this.enemyBombs.length - 1; i >= 0; i--) {
      const bomb = this.enemyBombs[i];
      bomb.age += dt;
      bomb.fuseTimer -= dt;

      if (bomb.kind === 'torpedo') {
        // Gentle homing guidance toward player
        _v1.set(this.shipX - bomb.x, this.shipY - bomb.y, this.shipZ - bomb.z).normalize();
        bomb.vx = THREE.MathUtils.damp(bomb.vx, _v1.x * 27, 2.35, dt);
        bomb.vy = THREE.MathUtils.damp(bomb.vy, _v1.y * 27, 2.35, dt);
        bomb.vz = THREE.MathUtils.damp(bomb.vz, _v1.z * 27, 2.35, dt);
      } else if (bomb.kind === 'mine') {
        // Slow down as it nears playfield plane
        if (bomb.z > -18) {
          bomb.vx *= 0.96;
          bomb.vy *= 0.96;
          bomb.vz = Math.max(4, bomb.vz * 0.97);
        }
      }

      bomb.x += bomb.vx * dt;
      bomb.y += bomb.vy * dt;
      bomb.z += bomb.vz * dt;
      bomb.mesh.position.set(bomb.x, bomb.y, bomb.z);
      bomb.mesh.rotation.y += dt * 3.2;
      bomb.mesh.rotation.x += dt * 2.1;

      if (bomb.kind === 'cluster' && bomb.fuseTimer <= 0) {
        // Cluster bomb splits mid-air into 6 radial shrapnel bolts!
        this.spawnExplosion(bomb.x, bomb.y, bomb.z, 16, 0xff5500, 13);
        this.audio.playExplosion('small');
        for (let k = 0; k < 6; k++) {
          const angle = (k / 6) * Math.PI * 2;
          this.spawnEnemyBolt(
            bomb.x,
            bomb.y,
            bomb.z,
            Math.cos(angle) * 14,
            Math.sin(angle) * 10,
            27,
            18 + waveDmg,
            'spread',
            1.15,
            false
          );
        }
        this.scene.remove(bomb.mesh);
        disposeObjectTree(bomb.mesh);
        this.enemyBombs.splice(i, 1);
        continue;
      }

      if (bomb.z > this.shipZ + 10 || (bomb.kind === 'mine' && bomb.fuseTimer <= 0)) {
        this.scene.remove(bomb.mesh);
        disposeObjectTree(bomb.mesh);
        this.enemyBombs.splice(i, 1);
        continue;
      }

      // Wingman Escort intercept check against stray bombs
      if (this.wingmanTimer > 0 && Math.abs(bomb.z - (this.shipZ + 0.45)) < 3.0) {
        let intercepted = false;
        if (this.wingmanLeftBlockCd <= 0) {
          const lx = this.shipX - 3.2;
          const ly = this.shipY + 0.28;
          if ((bomb.x - lx) ** 2 + (bomb.y - ly) ** 2 <= 3.5 * 3.5) {
            this.wingmanLeftBlockCd = 2.5;
            intercepted = true;
          }
        }
        if (!intercepted && this.wingmanRightBlockCd <= 0) {
          const rx = this.shipX + 3.2;
          const ry = this.shipY + 0.28;
          if ((bomb.x - rx) ** 2 + (bomb.y - ry) ** 2 <= 3.5 * 3.5) {
            this.wingmanRightBlockCd = 2.5;
            intercepted = true;
          }
        }
        if (intercepted) {
          this.score += 180 * this.multiplier;
          this.spawnExplosion(bomb.x, bomb.y, bomb.z, 14, 0x38bdf8, 12);
          this.audio.playExplosion('small');
          this.scene.remove(bomb.mesh);
          disposeObjectTree(bomb.mesh);
          this.enemyBombs.splice(i, 1);
          continue;
        }
      }

      if (Math.abs(bomb.z - this.shipZ) < 2.45) {
        const dx = bomb.x - this.shipX;
        const dy = bomb.y - this.shipY;
        if (dx * dx + dy * dy <= 2.55 * 2.55) {
          this.spawnExplosion(bomb.x, bomb.y, bomb.z, 24, 0xff3b1c, 16);
          this.scene.remove(bomb.mesh);
          disposeObjectTree(bomb.mesh);
          this.enemyBombs.splice(i, 1);
          if (this.afterburnerActiveTimer > 0) {
            this.score += 150 * this.multiplier;
            this.audio.playExplosion('small');
          } else if (this.invulnTimer <= 0) {
            const bombDmg =
              (bomb.kind === 'torpedo' ? 42 : bomb.kind === 'mine' ? 40 : 36) + waveDmg;
            this.damagePlayer(bombDmg, {
              isHeavy: true,
              invulnDuration: 0.42,
              sourceX: bomb.x,
              sourceY: bomb.y,
            });
          }
        }
      }
    }
  }

  private updatePlayerBolts(dt: number): void {
    for (const b of this.playerBolts) {
      if (!b.active) continue;

      if (b.homing && this.enemies.length > 0) {
        let target: EnemyActor | null = null;
        if (b.targetEnemyId !== null) {
          const candidate = this.enemies.find((e) => e.id === b.targetEnemyId) ?? null;
          if (candidate && !(this.bossChasePhase !== 'none' && candidate.kind === 'dreadnought')) {
            target = candidate;
          }
        }
        if (!target) {
          let bestD = Infinity;
          for (const e of this.enemies) {
            if (this.bossChasePhase !== 'none' && e.kind === 'dreadnought') continue;
            const d = (e.x - b.x) ** 2 + (e.y - b.y) ** 2 + (e.z - b.z) ** 2;
            if (d < bestD && e.z < b.z + 6) {
              bestD = d;
              target = e;
            }
          }
        }
        if (target) {
          _v1.set(target.x - b.x, target.y - b.y, target.z - b.z).normalize().multiplyScalar(118);
          b.vx = THREE.MathUtils.damp(b.vx, _v1.x, b.isMissile ? 9.5 : 7.5, dt);
          b.vy = THREE.MathUtils.damp(b.vy, _v1.y, b.isMissile ? 9.5 : 7.5, dt);
          b.vz = THREE.MathUtils.damp(b.vz, _v1.z, b.isMissile ? 9.5 : 7.5, dt);
        }
      }

      if (b.isMissile) {
        b.trailAccum += dt;
        if (b.trailAccum >= 0.028) {
          b.trailAccum = 0;
          // Bright rocket motor flame right behind the nozzle
          this.spawnTrailParticle(b.x, b.y, b.z + 0.42, 0, 0, 14, 0xffb347, 0.78);
          // Billowing exhaust smoke trail trailing farther aft
          this.effects.spawnSmokeTrailPuff(
            b.x,
            b.y,
            b.z + 0.85,
            (Math.random() - 0.5) * 1.2,
            (Math.random() - 0.5) * 1.2,
            8,
            0.9,
            0.34
          );
        }
      }

      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;

      if (b.z < -135) {
        b.active = false;
        continue;
      }

      // Check collision against shootable Enemy Special Bombs
      let hitSomething = false;
      for (let j = this.enemyBombs.length - 1; j >= 0; j--) {
        const bomb = this.enemyBombs[j];
        const dx = b.x - bomb.x;
        const dy = b.y - bomb.y;
        const dz = b.z - bomb.z;
        if (dx * dx + dy * dy + dz * dz <= 1.4 * 1.4) {
          b.active = false;
          this.shotsHit++;
          bomb.hp -= b.damage;
          this.effects.spawnLaserImpact(bomb.x, bomb.y, bomb.z, 0xfbbf24, b.isMissile);
          if (bomb.hp <= 0) {
            this.score += 180 * this.multiplier;
            this.spawnExplosion(bomb.x, bomb.y, bomb.z, 14, 0xff7b1c, 12);
            this.audio.playExplosion('small');
            this.scene.remove(bomb.mesh);
            disposeObjectTree(bomb.mesh);
            this.enemyBombs.splice(j, 1);
          } else {
            this.audio.playHitConfirm();
          }
          hitSomething = true;
          break;
        }
      }
      if (hitSomething) continue;

      // Check collision against shootable slow tracking enemy orbs
      for (const eb of this.enemyBolts) {
        if (!eb.active || eb.pattern !== 'tracking') continue;
        const dx = b.x - eb.x;
        const dy = b.y - eb.y;
        const dz = b.z - eb.z;
        if (dx * dx + dy * dy + dz * dz <= 1.25 * 1.25) {
          b.active = false;
          this.shotsHit++;
          eb.hp -= b.damage;
          if (eb.hp <= 0) {
            eb.active = false;
            this.score += 75 * this.multiplier;
            this.spawnExplosion(eb.x, eb.y, eb.z, 8, 0xd946ef, 9);
            this.audio.playHitConfirm();
          }
          hitSomething = true;
          break;
        }
      }
      if (hitSomething) continue;

      // Check collision against active enemies
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        const dx = b.x - e.x;
        const dy = b.y - e.y;
        const dz = b.z - e.z;
        const hitR = e.radius + 0.65;
        if (dx * dx + dy * dy + dz * dz <= hitR * hitR) {
          b.active = false;
          if (b.visualOnly) {
            this.effects.spawnLaserImpact(b.x, b.y, b.z, b.colorHex, b.isMissile);
            break;
          }
          this.shotsHit++;
          if (b.splash) {
            this.spawnExplosion(b.x, b.y, b.z, 10, b.colorHex, 11);
          }
          if (this.coopActive && !this.coopIsHost) {
            e.hitFlashTimer = 0.075;
            this.effects.spawnLaserImpact(b.x, b.y, b.z, b.colorHex, b.isMissile);
            this.audio.playHitConfirm();
            this.callbacks.onCoopSend?.({
              type: 'coop:damage_enemy',
              enemyId: e.id,
              damage: b.damage,
              hitX: b.x,
              hitY: b.y,
              hitZ: b.z,
            });
          } else if ((b as PlayerBolt & { fromSpecial?: boolean }).fromSpecial) {
            this.specialsController.applyCappedDamage(
              {
                id: e.id,
                x: e.x,
                y: e.y,
                z: e.z,
                hp: e.hp,
                maxHp: e.maxHp,
                radius: e.radius,
                isBoss: e.kind === 'dreadnought',
              },
              b.damage,
              b.x,
              b.y,
              b.z
            );
          } else {
            this.damageEnemy(i, b.damage, b.x, b.y, b.z, this.coopLocalSlot, false);
          }
          break;
        }
      }
    }
  }

  private damageEnemy(
    index: number,
    damage: number,
    hitX: number,
    hitY: number,
    hitZ: number,
    attackerSlot: 1 | 2 = this.coopLocalSlot,
    fromSpecial = false
  ): void {
    const e = this.enemies[index];
    if (!e) return;
    if (this.bossChasePhase !== 'none' && e.kind === 'dreadnought') {
      this.effects.spawnLaserImpact(hitX, hitY, hitZ, 0x38bdf8, false);
      return;
    }
    const isBossHit = e.kind === 'dreadnought';
    // Shielded enemy barrier absorbs damage before hull HP
    if (e.enemyShield && e.enemyShield > 0) {
      const absorbed = Math.min(e.enemyShield, damage);
      e.enemyShield -= absorbed;
      const overflow = damage - absorbed;
      e.hitFlashTimer = 0.07;
      this.effects.spawnLaserImpact(hitX, hitY, hitZ, 0x38bdf8, false);
      if (e.enemyShield <= 0 && e.rig.shieldBubble) {
        e.rig.shieldBubble.visible = false;
        this.spawnExplosion(e.x, e.y, e.z, 12, 0x67e8f9, 12);
      }
      if (overflow <= 0) {
        this.audio.playHitConfirm();
        return;
      }
      e.hp -= overflow;
    } else {
      e.hp -= damage;
      e.hitFlashTimer = 0.075;
      this.effects.spawnLaserImpact(hitX, hitY, hitZ, 0x4ade80, false);
    }

    // Charge special meter from boss damage (never from special-origin damage)
    if (!fromSpecial && isBossHit && !this.specialsController?.isActive()) {
      this.specialCharge = Math.min(100, this.specialCharge + Math.min(3.5, damage * 0.85));
    }

    if (e.hp > 0) {
      this.audio.playHitConfirm();
      return;
    }

    if (e.kind === 'dreadnought') {
      this.resetBossChaseState(false);
    }

    this.scene.remove(e.rig.group);
    disposeObjectTree(e.rig.group);
    this.enemies.splice(index, 1);

    const isBoss = e.kind === 'dreadnought';
    const isHeavy = e.kind === 'gunship' || e.kind === 'bomber' || e.kind === 'splitter' || e.kind === 'mine_layer';
    const isGoldenDrone = e.kind === 'golden_drone';

    if (!isGoldenDrone && !e.isSplitMini) {
      this.waveKills++;
    }
    const creditedToLocal = !this.coopActive || attackerSlot === this.coopLocalSlot;
    if (creditedToLocal) {
      this.registerKillCombo(isGoldenDrone);

      const scoreBonus =
        (this.hasMod('fragment_magnet') ? 1.25 : 1.0) *
        (this.feverTimer > 0 ? 1.25 : 1.0) *
        (this.doubleScoreTimer > 0 ? 2.0 : 1.0);
      const points = Math.round(e.scoreValue * this.multiplier * scoreBonus);
      this.score += points;
      if (this.score > this.highScore) this.highScore = this.score;

      if (this.hasMod('shield_siphon')) {
        this.shield = Math.min(this.maxShield, this.shield + (isBoss ? 12 : 3));
      }

      // Fill special charge meter from kills (cannot refill while a special is active)
      if (!fromSpecial && !this.specialsController?.isActive()) {
        const gain = isGoldenDrone
          ? 25
          : SPECIAL_ENEMY_KINDS.includes(e.kind)
          ? 14
          : e.isSplitMini
          ? 5
          : 10;
        this.specialCharge = Math.min(100, this.specialCharge + gain);
      }

      // Pack 4: mission & badge progress
      this.advanceMission('kills', 1);
      if (SPECIAL_ENEMY_KINDS.includes(e.kind)) {
        this.specialKillsSeen.add(e.kind);
        this.advanceMission('special_kills', 1);
        if (SPECIAL_ENEMY_KINDS.every((k) => this.specialKillsSeen.has(k))) {
          this.unlockBadge('enemy_scholar');
        }
      }
      if (this.hazardsEvents.getBlackoutFactor() > 0.25) {
        this.blackoutKillsThisEvent++;
        if (this.blackoutKillsThisEvent >= 3) {
          this.unlockBadge('blackout_hunter');
        }
      }
      if (isBoss) {
        this.unlockBadge('first_clear');
        if (this.health / Math.max(1, this.maxHealth) >= 0.6) {
          this.advanceMission('high_hull', 1);
        }
      }
    }

    // Splitter splits into two agile mini fighters on destruction (without inflating waveTotal)
    if (e.kind === 'splitter' && (!this.coopActive || this.coopIsHost)) {
      this.spawnEnemy('split_mini', {
        baseX: THREE.MathUtils.clamp(e.x - 1.9, -this.boundsX, this.boundsX),
        baseY: e.y + 0.5,
        targetZ: Math.max(-28, e.z + 2),
        spawnZ: e.z,
        isSplitMini: true,
      });
      this.spawnEnemy('split_mini', {
        baseX: THREE.MathUtils.clamp(e.x + 1.9, -this.boundsX, this.boundsX),
        baseY: e.y - 0.5,
        targetZ: Math.max(-28, e.z + 2),
        spawnZ: e.z,
        isSplitMini: true,
      });
    }

    this.effects.spawnShipExplosion(
      e.x,
      e.y,
      e.z,
      isBoss ? 1.55 : isGoldenDrone ? 1.15 : isHeavy ? 1.25 : 0.88,
      isGoldenDrone ? 0xfacc15 : 0xff7b1c,
      isBoss
    );
    if (isGoldenDrone) {
      this.audio.playGoldenDroneDrop();
      this.showBanner('GOLDEN DRONE DESTROYED · WINGMAN + UPGRADE', 1.5);
    } else {
      this.audio.playExplosion(isBoss ? 'boss' : isHeavy ? 'medium' : 'small');
    }

    this.cameraShake = Math.min(0.85, this.cameraShake + (isBoss ? 0.65 : isGoldenDrone ? 0.32 : isHeavy ? 0.28 : 0.14));
    if (isBoss || isHeavy) {
      this.hitstopTimer = isBoss ? 0.08 : 0.03;
    }

    if (isBoss) {
      this.bossSlowMoTimer = BOSS_SLOWMO_DURATION;
      this.empRingMesh.position.set(e.x, e.y, e.z);
      this.empRingMesh.scale.setScalar(1.2);
      (this.empRingMesh.material as THREE.MeshBasicMaterial).color.setHex(0xfbbf24);
      this.empRingMesh.visible = true;
      this.empRingTimer = 0.75;
      // Clear lingering enemy bolts/bombs cleanly during celebratory boss takedown slow-mo
      for (const eb of this.enemyBolts) {
        if (eb.active) {
          eb.active = false;
        }
      }
      for (const bomb of this.enemyBombs) {
        this.spawnExplosion(bomb.x, bomb.y, bomb.z, 8, 0xfbbf24, 9);
        this.scene.remove(bomb.mesh);
        disposeObjectTree(bomb.mesh);
      }
      this.enemyBombs = [];
    }

    if (this.coopActive && this.coopIsHost) {
      this.callbacks.onCoopSend?.({
        type: 'coop:enemy_hit_confirm',
        enemyId: e.id,
        killed: true,
        killerSlot: attackerSlot,
        scoreAward: e.scoreValue * 2,
        x: e.x,
        y: e.y,
        z: e.z,
        kind: e.kind,
      });
    }

    // Drop Crystal Weapon / Support / Wingman Fragment
    if (isGoldenDrone) {
      const weaponPool: FragmentKind[] = ['spread', 'stream', 'plasma', 'seeker'];
      const weaponDrop = weaponPool[Math.floor(Math.random() * weaponPool.length)];
      this.spawnFragment(e.x - 1.2, e.y, e.z, 'wingman');
      this.spawnFragment(e.x + 1.2, e.y, e.z, weaponDrop);
    } else {
      const dropRoll = Math.random();
      if (isBoss || dropRoll < (isHeavy ? 0.52 : 0.24)) {
        const wingmanChance = isBoss ? 0.28 : 0.14;
        const pool: FragmentKind[] = ['spread', 'stream', 'plasma', 'seeker', 'shield', 'hull'];
        const kind: FragmentKind =
          Math.random() < wingmanChance ? 'wingman' : pool[Math.floor(Math.random() * pool.length)];
        this.spawnFragment(e.x, e.y, e.z, kind);
      }
    }
    // Drop temporary power-up orb
    if (!this.coopActive || this.coopIsHost) {
      if (isBoss || isGoldenDrone || Math.random() < 0.18) {
        this.hazardsEvents.spawnPowerUp(e.x, e.y, e.z);
      }
    }
  }

  private spawnFragment(x: number, y: number, z: number, kind: FragmentKind, forcedId?: number): void {
    const id = forcedId ?? this.nextFragmentId++;
    const mesh = createFragmentMesh(kind);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.fragments.push({ id, mesh, kind, x, y, z, age: 0 });
  }

  private updateEnemyBolts(dt: number): void {
    for (const b of this.enemyBolts) {
      if (!b.active) continue;
      b.age += dt;

      if (b.pattern === 'tracking' && b.z < this.shipZ - 7) {
        // Slow tracking orbs gently curve toward player until z = shipZ - 7 so they stay dodgeable!
        _v1.set(this.shipX - b.x, this.shipY - b.y, this.shipZ - b.z).normalize().multiplyScalar(17.5);
        b.vx = THREE.MathUtils.damp(b.vx, _v1.x, 1.45, dt);
        b.vy = THREE.MathUtils.damp(b.vy, _v1.y, 1.45, dt);
        b.vz = THREE.MathUtils.damp(b.vz, _v1.z, 1.45, dt);
        const pulse = 1.18 + Math.sin(b.age * 14) * 0.16;
        b.sx = pulse;
        b.sy = pulse;
        b.sz = pulse;
      }

      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;

      const outOfBoundsZ =
        b.vz < 0 ? b.z < this.shipZ - 20 : b.z > this.shipZ + 12;
      if (outOfBoundsZ || Math.abs(b.x) > 22 || Math.abs(b.y) > 16) {
        b.active = false;
        continue;
      }

      if (b.age >= 0.14 && Math.abs(b.z - this.shipZ) < 1.8) {
        const dx = b.x - this.shipX;
        const dy = b.y - this.shipY;
        const hitRadius = b.pattern === 'tracking' ? 2.05 : 1.85;
        if (dx * dx + dy * dy <= hitRadius * hitRadius) {
          b.active = false;
          if (this.afterburnerActiveTimer > 0) {
            this.spawnExplosion(b.x, b.y, b.z, 5, 0x38bdf8, 7);
          } else if (this.invulnTimer <= 0) {
            this.damagePlayer(b.damage, {
              isHeavy: b.isHeavy,
              invulnDuration: b.isHeavy ? 0.38 : 0.22,
              sourceX: b.x,
              sourceY: b.y,
            });
          }
        }
      }
    }
  }

  private damagePlayer(
    amount: number,
    opts?: {
      isHeavy?: boolean;
      invulnDuration?: number;
      sourceX?: number;
      sourceY?: number;
      pierceHullDamage?: number;
    }
  ): void {
    if (this.invincibleTimer > 0 || this.specialsController?.isPlayerUntouchable()) return;
    const isHeavy = opts?.isHeavy ?? false;

    this.shieldRegenDelay = isHeavy ? 4.4 : 3.2;
    this.invulnTimer = opts?.invulnDuration ?? (isHeavy ? 0.42 : 0.22);
    this.cameraShake = Math.min(1.0, this.cameraShake + (isHeavy ? 0.65 : 0.36));

    // Apply physical knockback jolt away from incoming hit
    if (opts?.sourceX !== undefined && opts?.sourceY !== undefined) {
      const kx = this.shipX - opts.sourceX;
      const ky = this.shipY - opts.sourceY;
      const kLen = Math.hypot(kx, ky);
      const impulse = isHeavy ? 15 : 6.5;
      if (kLen > 0.05) {
        this.shipVx += (kx / kLen) * impulse;
        this.shipVy += (ky / kLen) * impulse * 0.7;
      } else {
        this.shipVx += (Math.random() < 0.5 ? -1 : 1) * impulse;
      }
    }

    // Shields absorb enemy attacks completely until depleted; solid wall crashes also deal guaranteed hull/life damage
    const hadShield = this.shield > 0;
    let hullDamaged = false;

    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, amount);
      this.shield -= absorbed;
      const overflow = amount - absorbed;
      if (overflow > 0) {
        this.health = Math.max(0, this.health - overflow);
        hullDamaged = true;
      }
    } else {
      this.health = Math.max(0, this.health - amount);
      hullDamaged = true;
    }

    if (opts?.pierceHullDamage && opts.pierceHullDamage > 0) {
      this.health = Math.max(0, this.health - opts.pierceHullDamage);
      hullDamaged = true;
    }

    if (hullDamaged) {
      this.multiplier = Math.max(1, this.multiplier - 2);
      if (this.feverTimer > 0) {
        this.feverTimer = 0;
      }
    } else {
      this.multiplier = Math.max(1, this.multiplier - 1);
    }

    this.lastHitHull = hullDamaged;
    this.playerHitFlashMax = hullDamaged ? (isHeavy ? 0.5 : 0.32) : isHeavy ? 0.26 : 0.16;
    this.playerHitFlash = this.playerHitFlashMax;

    // Trigger directional energy ripple on shield bubble from incoming hit side
    const rippleDir = new THREE.Vector3(
      opts?.sourceX !== undefined ? opts.sourceX - this.shipX : (Math.random() - 0.5) * 0.9,
      opts?.sourceY !== undefined ? opts.sourceY - this.shipY : 0.2,
      -1.2
    );
    triggerShieldRipple(
      this.playerRig.shieldBubble,
      rippleDir,
      isHeavy ? 1.25 : 0.95,
      hullDamaged ? 0xff453a : 0x7dd3fc
    );

    // Audio & particle feedback reflecting shield absorption vs hull damage
    this.audio.playPlayerHit(!hullDamaged);
    if (isHeavy) {
      this.audio.playExplosion('medium');
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.032);
    }

    if (hadShield) {
      this.effects.spawnExplosion(this.shipX, this.shipY, this.shipZ, isHeavy ? 12 : 7, 0x38bdf8, 10);
    }
    if (hullDamaged) {
      if (isHeavy) {
        this.effects.spawnShipExplosion(this.shipX, this.shipY, this.shipZ, 1.0, 0xef4444, false);
      } else {
        this.effects.spawnExplosion(this.shipX, this.shipY, this.shipZ, 12, 0xff5a2a, 11);
      }
    }

    if (this.health <= 0) {
      this.health = 0;
      if (this.coopActive) {
        if (this.coopLocalDowned) return;
        this.coopLocalDowned = true;
        this.coopLocalRespawnTimer = 8.0;
        this.audio.playExplosion('boss');
        this.spawnExplosion(this.shipX, this.shipY, this.shipZ, 32, 0xd946ef, 16);
        return;
      }

      this.phase = 'gameover';
      this.audio.playExplosion('boss');
      this.spawnExplosion(this.shipX, this.shipY, this.shipZ, 42, 0xd946ef, 18);
      const accuracy = this.shotsFired > 0 ? Math.round((this.shotsHit / this.shotsFired) * 100) : 0;
      this.emitHud();
      this.callbacks.onGameOver({
        score: this.score,
        wave: this.wave,
        kills: this.kills,
        maxMultiplier: this.maxMultiplier,
        accuracy,
        victory: false,
        unlockedBadges: Array.from(this.unlockedBadges),
      });
    }
  }

  private updateFragments(dt: number): void {
    const hasMagnet = this.hasMod('fragment_magnet') || this.magnetTimer > 0;
    const magnetDistSq = this.magnetTimer > 0 ? 280 : hasMagnet ? 120 : 36;
    const magnetZRange = this.magnetTimer > 0 ? 58 : hasMagnet ? 36 : 22;
    const magnetPull = this.magnetTimer > 0 ? 7.4 : hasMagnet ? 4.2 : 2.4;

    for (let i = this.fragments.length - 1; i >= 0; i--) {
      const f = this.fragments[i];
      f.age += dt;
      f.z += 21 * dt;

      // Magnetic pull when near the player's ship
      const dx = this.shipX - f.x;
      const dy = this.shipY - f.y;
      const distSq = dx * dx + dy * dy;
      if (!this.coopLocalDowned && distSq < magnetDistSq && f.z > this.shipZ - magnetZRange) {
        f.x += dx * dt * magnetPull;
        f.y += dy * dt * magnetPull;
      }

      f.mesh.position.set(f.x, f.y + Math.sin(f.age * 4) * 0.25, f.z);
      f.mesh.rotation.y += dt * 2.8;
      f.mesh.rotation.x += dt * 1.6;

      if (f.z > this.shipZ + 8) {
        this.scene.remove(f.mesh);
        disposeObjectTree(f.mesh);
        this.fragments.splice(i, 1);
        continue;
      }

      if (!this.coopLocalDowned && Math.abs(f.z - this.shipZ) < 2.4 && distSq <= 2.7 * 2.7) {
        this.scene.remove(f.mesh);
        disposeObjectTree(f.mesh);
        this.fragments.splice(i, 1);
        if (this.coopActive && !this.coopIsHost) {
          this.callbacks.onCoopSend?.({ type: 'coop:claim_fragment', fragmentId: f.id });
        }
        this.applyFragment(f.kind);
      }
    }
  }

  private applyFragment(kind: FragmentKind): void {
    this.audio.playPowerUp(kind);
    this.advanceMission('pickups', 1);
    const bonus = (this.hasMod('fragment_magnet') ? 1.25 : 1.0) * (this.doubleScoreTimer > 0 ? 2.0 : 1.0);
    this.score += Math.round(150 * this.multiplier * bonus);

    if (kind === 'wingman') {
      this.wingmanTimer = 10.0 * this.getDurationMult();
      this.wingmanFireCooldown = 0;
      this.wingmanLeftBlockCd = 0;
      this.wingmanRightBlockCd = 0;
      this.ensureWingmanMeshes();
      this.showBanner(`WINGMEN DEPLOYED (${Math.round(this.wingmanTimer)}s)`, 1.5);
      return;
    }

    if (kind === 'shield') {
      this.shield = Math.min(this.maxShield, this.shield + 45);
      this.showPickup('SHIELD +45');
      return;
    }
    if (kind === 'hull') {
      this.health = Math.min(this.maxHealth, this.health + 35);
      this.showPickup('HULL +35');
      return;
    }

    // Weapon Fragment: changes bullet pattern & increases bullet count (tier up to 5)
    this.laserLevel = Math.min(5, this.laserLevel + 1);
    this.weaponPattern = kind;
    const labelMap: Record<WeaponPattern, string> = {
      twin: 'TWIN LASER',
      spread: 'SPREAD FAN',
      stream: 'MULTI-STREAM',
      plasma: 'PLASMA ORB',
      seeker: 'HOMING SEEKER',
    };
    this.showPickup(`${labelMap[kind]} · LV ${this.laserLevel}`);
  }

  private spawnTrailParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    hexColor: number,
    size = 0.7
  ): void {
    this.effects.spawnTrailPuff(x, y, z, vx, vy, vz, hexColor, size);
  }

  private spawnExplosion(x: number, y: number, z: number, count: number, hexColor: number, speed: number): void {
    this.effects.spawnExplosion(x, y, z, count, hexColor, speed);
  }

  private updateParticles(dt: number): void {
    this.effects.update(dt, this.camera);
  }

  private updateCoopGuestVisuals(dt: number): void {
    let lockedEnemy: EnemyActor | null = null;
    let bestLockDist = Infinity;

    for (const e of this.enemies) {
      e.age += dt;
      if (e.syncTargetX !== undefined && e.syncTargetY !== undefined && e.syncTargetZ !== undefined) {
        const prevX = e.x;
        e.x = THREE.MathUtils.damp(e.x, e.syncTargetX, 12, dt);
        e.y = THREE.MathUtils.damp(e.y, e.syncTargetY, 12, dt);
        e.z = THREE.MathUtils.damp(e.z, e.syncTargetZ, 12, dt);
        e.rig.group.position.set(e.x, e.y, e.z);
        const distBoost = 1 + THREE.MathUtils.clamp((Math.abs(e.z - this.shipZ) - 14) / 68, 0, 0.44);
        e.rig.group.scale.setScalar(e.rig.baseScale * distBoost);
        e.rig.group.rotation.z = THREE.MathUtils.clamp((prevX - e.x) * 0.45, -0.45, 0.45);
      }
      if (e.kind === 'dreadnought') {
        const targetRotY = this.bossChasePhase === 'active' || this.bossChasePhase === 'entering' ? Math.PI : 0;
        e.rig.group.rotation.y = THREE.MathUtils.damp(e.rig.group.rotation.y, targetRotY, 8, dt);
      }

      if (e.hitFlashTimer > 0) {
        e.hitFlashTimer -= dt;
        setEnemyHitFlash(e.rig, e.hitFlashTimer > 0);
      }

      const halo = e.rig.telegraphHalo;
      if (e.pendingAttack !== 'none') {
        const haloMat = halo.material as THREE.MeshBasicMaterial;
        halo.visible = true;
        haloMat.color.setHex(
          e.pendingAttack === 'spread'
            ? 0xff3355
            : e.pendingAttack === 'tracking'
            ? 0xd946ef
            : e.pendingAttack === 'area'
            ? 0xff3b30
            : 0xffaa22
        );
        haloMat.opacity = 0.72;
        halo.rotation.z += dt * 7;
      } else {
        halo.visible = false;
      }

      const dx = e.x - this.shipX;
      const dy = e.y - this.shipY;
      const aimDist = Math.hypot(dx, dy);
      if (aimDist < bestLockDist && e.z < -8) {
        bestLockDist = aimDist;
        lockedEnemy = e;
      }
    }

    if (lockedEnemy) {
      this.reticleGroup.visible = true;
      _v1.set(lockedEnemy.x, lockedEnemy.y, lockedEnemy.z + lockedEnemy.radius * 0.8);
      this.reticleGroup.position.lerp(_v1, Math.min(1, dt * 16));
      const s = lockedEnemy.kind === 'dreadnought' ? 3.0 : lockedEnemy.kind === 'gunship' ? 1.65 : 1.2;
      this.reticleGroup.scale.setScalar(s);
      this.reticleGroup.rotation.z += dt * 1.8;
    } else {
      this.reticleGroup.visible = false;
    }

    const targetBlend = this.bossChasePhase === 'entering' || this.bossChasePhase === 'active' ? 1 : 0;
    this.bossChaseBlend = THREE.MathUtils.damp(this.bossChaseBlend, targetBlend, 4.4, dt);
    if (this.bossChasePhase === 'none' && this.bossChaseBlend < 0.002) {
      this.bossChaseBlend = 0;
    }
  }

  private applyCoopWorldSync(world: CoopWorldSync): void {
    if (world.wave !== this.wave) {
      this.wave = THREE.MathUtils.clamp(world.wave, 1, 30);
      this.sectorMode = world.sectorMode;
      this.environment.setTheme(world.sectorMode);
      const arenaName = ARENA_THEMES[world.sectorMode].name;
      this.showBanner(`LEVEL ${this.wave}/30 · ${arenaName}`, 1.5);
      this.audio.playWaveClear();
      this.shield = Math.min(this.maxShield, this.shield + 35);
      if (this.coopLocalDowned) {
        this.reviveLocalCoopPilot();
      }
    }

    this.waveKills = world.waveKills;
    this.waveTotal = world.waveTotal;
    this.bossChasePhase = world.bossChasePhase;
    this.bossChaseTimer = world.bossChaseTimer;
    if (world.activeEvent !== undefined || world.hazards !== undefined || world.powerUps !== undefined) {
      this.hazardsEvents.applySync(world.activeEvent, world.hazards, world.powerUps);
    }

    const incomingIds = new Set(world.enemies.map((e) => e.id));
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (!incomingIds.has(this.enemies[i].id)) {
        const gone = this.enemies[i];
        this.scene.remove(gone.rig.group);
        disposeObjectTree(gone.rig.group);
        this.enemies.splice(i, 1);
      }
    }

    for (const se of world.enemies) {
      const existing = this.enemies.find((e) => e.id === se.id);
      if (existing) {
        existing.syncTargetX = se.x;
        existing.syncTargetY = se.y;
        existing.syncTargetZ = se.z;
        existing.hp = se.hp;
        existing.maxHp = se.maxHp;
        existing.pendingAttack = se.pendingAttack;
        existing.telegraphTimer = se.telegraphTimer;
      } else {
        const rig = createEnemyModel(se.kind, world.wave);
        rig.group.position.set(se.x, se.y, se.z);
        applyPbrShadowFlags(
          rig.group,
          this.resolvedQuality === 'high' && !this.isSoftwareGl && se.kind === 'dreadnought',
          this.resolvedQuality === 'high' && !this.isSoftwareGl
        );
        this.scene.add(rig.group);
        this.enemies.push({
          id: se.id,
          kind: se.kind,
          rig,
          x: se.x,
          y: se.y,
          z: se.z,
          targetZ: se.z,
          baseX: se.x,
          baseY: se.y,
          syncTargetX: se.x,
          syncTargetY: se.y,
          syncTargetZ: se.z,
          hp: se.hp,
          maxHp: se.maxHp,
          radius:
            se.kind === 'dreadnought'
              ? 5.0
              : se.kind === 'golden_drone'
              ? 2.05
              : se.kind === 'bomber'
              ? 2.65
              : se.kind === 'gunship'
              ? 2.45
              : 1.65,
          age: 0,
          phaseOffset: 0,
          fireTimer: 99,
          bombTimer: 99,
          hitFlashTimer: 0,
          ramCooldown: 0,
          telegraphTimer: se.telegraphTimer,
          telegraphDuration: 0.45,
          pendingAttack: se.pendingAttack,
          burstRemaining: 0,
          burstIntervalTimer: 0,
          attackCycleIndex: 0,
          bossPhaseNotified: 1,
          scoreValue: 130,
        });
      }
    }

    // Reconcile fragments
    const fragIds = new Set(world.fragments.map((f) => f.id));
    for (let i = this.fragments.length - 1; i >= 0; i--) {
      if (!fragIds.has(this.fragments[i].id)) {
        this.scene.remove(this.fragments[i].mesh);
        disposeObjectTree(this.fragments[i].mesh);
        this.fragments.splice(i, 1);
      }
    }
    for (const sf of world.fragments) {
      const existingFrag = this.fragments.find((f) => f.id === sf.id);
      if (!existingFrag) {
        this.spawnFragment(sf.x, sf.y, sf.z, sf.kind, sf.id);
      }
    }
  }

  private updateRemotePartner(dt: number): void {
    if (!this.coopPartnerRig || !this.coopPartnerState || !this.coopPartnerInfo) return;
    const ps = this.coopPartnerState;

    this.coopPartnerRenderX = THREE.MathUtils.damp(this.coopPartnerRenderX, ps.x, 14, dt);
    this.coopPartnerRenderY = THREE.MathUtils.damp(this.coopPartnerRenderY, ps.y, 14, dt);
    this.coopPartnerRenderZ = THREE.MathUtils.damp(this.coopPartnerRenderZ, ps.z, 14, dt);
    this.coopPartnerRenderRotZ = THREE.MathUtils.damp(this.coopPartnerRenderRotZ, ps.rotZ, 14, dt);
    this.coopPartnerRenderRotX = THREE.MathUtils.damp(this.coopPartnerRenderRotX, ps.rotX, 14, dt);

    const rig = this.coopPartnerRig;
    rig.group.visible = ps.downed ? Math.floor(performance.now() * 0.012) % 2 === 0 : true;
    rig.group.position.set(this.coopPartnerRenderX, this.coopPartnerRenderY, this.coopPartnerRenderZ);
    rig.group.rotation.z = this.coopPartnerRenderRotZ;
    rig.group.rotation.x = this.coopPartnerRenderRotX;

    if (rig.accentRing) rig.accentRing.rotation.z += dt * (ps.afterburner ? 9.5 : 3.5);
    if (rig.secondaryRing) rig.secondaryRing.rotation.z -= dt * (ps.afterburner ? 7.8 : 2.2);

    const flamePulse = (ps.afterburner ? 2.2 : ps.specialActive ? 1.65 : 1.0) + Math.sin(performance.now() * 0.05) * 0.2;
    rig.leftFlame.scale.set(ps.afterburner ? 1.3 : 1, ps.afterburner ? 1.3 : 1, flamePulse);
    rig.rightFlame.scale.set(ps.afterburner ? 1.3 : 1, ps.afterburner ? 1.3 : 1, flamePulse);

    rig.leftAfterburnerTrail.visible = ps.afterburner;
    rig.rightAfterburnerTrail.visible = ps.afterburner;
    rig.ramProw.visible = ps.afterburner;
    if (ps.afterburner) {
      (rig.leftAfterburnerTrail.material as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.82;
      (rig.rightAfterburnerTrail.material as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.82;
      (rig.ramProw.material as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.52;
    }

    const partnerAccent = JETS[this.coopPartnerInfo.jetId]?.accentHex ?? 0x38bdf8;
    updateShieldRipple(
      rig.shieldBubble,
      dt,
      ps.shieldPulse ? 0.42 : ps.specialActive ? 0.26 : 0,
      ps.shieldPulse ? 0x2dd4bf : partnerAccent
    );

    if ((ps.afterburner || ps.specialActive) && !ps.downed) {
      this.coopPartnerTrailAccum += dt;
      if (this.coopPartnerTrailAccum >= 0.045) {
        this.coopPartnerTrailAccum = 0;
        const trailHex =
          TRAIL_COLORS[this.coopPartnerInfo.trailId]?.hex ??
          JETS[this.coopPartnerInfo.jetId]?.accentHex ??
          0x38bdf8;
        this.spawnTrailParticle(
          this.coopPartnerRenderX - 0.45,
          this.coopPartnerRenderY + 0.08,
          this.coopPartnerRenderZ + 1.9,
          0,
          0,
          22,
          trailHex,
          0.75
        );
        this.spawnTrailParticle(
          this.coopPartnerRenderX + 0.45,
          this.coopPartnerRenderY + 0.08,
          this.coopPartnerRenderZ + 1.9,
          0,
          0,
          22,
          trailHex,
          0.75
        );
      }
    }
  }

  private flushCoopSync(dt: number, bossTitle: string, bossActive: boolean): void {
    const send = this.callbacks.onCoopSend;
    if (!send) return;

    if (this.coopPendingShotBolts.length > 0) {
      send({ type: 'coop:shoot', bolts: this.coopPendingShotBolts.splice(0, 16) });
    }

    if (this.coopIsHost && this.coopPendingEnemyBolts.length > 0) {
      send({ type: 'coop:enemy_fire', bolts: this.coopPendingEnemyBolts.splice(0, 32) });
    }

    if (this.coopIsHost && this.coopPendingAreaHazards.length > 0) {
      send({ type: 'coop:area_hazard', hazards: this.coopPendingAreaHazards.splice(0, 8) });
    }

    this.coopPlayerSyncAccum += dt;
    if (this.coopPlayerSyncAccum >= 0.05) {
      this.coopPlayerSyncAccum = 0;
      send({
        type: 'coop:player_state',
        state: {
          slot: this.coopLocalSlot,
          x: Number(this.shipX.toFixed(2)),
          y: Number(this.shipY.toFixed(2)),
          z: Number(this.shipZ.toFixed(2)),
          rotZ: Number(this.playerRig.group.rotation.z.toFixed(3)),
          rotX: Number(this.playerRig.group.rotation.x.toFixed(3)),
          health: Math.ceil(this.health),
          maxHealth: this.maxHealth,
          shield: Math.ceil(this.shield),
          maxShield: this.maxShield,
          score: this.score,
          kills: this.kills,
          afterburner: this.afterburnerActiveTimer > 0,
          specialActive: this.specialActiveTimer > 0,
          shieldPulse: this.shieldPulseActiveTimer > 0,
          wingmenActive: this.wingmanTimer > 0,
          downed: this.coopLocalDowned,
          respawnTimeLeft: Number(Math.max(0, this.coopLocalRespawnTimer).toFixed(1)),
        },
      });
    }

    if (this.coopIsHost) {
      this.coopWorldSyncAccum += dt;
      if (this.coopWorldSyncAccum >= 0.066) {
        this.coopWorldSyncAccum = 0;
        const boss = bossActive ? this.enemies.find((e) => e.kind === 'dreadnought') : null;
        send({
          type: 'coop:world_sync',
          world: {
            wave: this.wave,
            sectorMode: this.sectorMode,
            waveKills: this.waveKills,
            waveTotal: this.waveTotal,
            bossName: boss ? bossTitle : null,
            bossHpRatio: boss ? Math.max(0, boss.hp / boss.maxHp) : 0,
            bossChasePhase: this.bossChasePhase,
            bossChaseTimer: Number(this.bossChaseTimer.toFixed(2)),
            enemies: this.enemies.map((e) => ({
              id: e.id,
              kind: e.kind,
              x: Number(e.x.toFixed(2)),
              y: Number(e.y.toFixed(2)),
              z: Number(e.z.toFixed(2)),
              hp: Number(e.hp.toFixed(2)),
              maxHp: e.maxHp,
              pendingAttack: e.pendingAttack,
              telegraphTimer: Number(e.telegraphTimer.toFixed(2)),
              hitFlash: e.hitFlashTimer > 0,
            })),
            fragments: this.fragments.map((f) => ({
              id: f.id,
              kind: f.kind,
              x: Number(f.x.toFixed(2)),
              y: Number(f.y.toFixed(2)),
              z: Number(f.z.toFixed(2)),
            })),
            ...this.hazardsEvents.exportSync(),
          },
        });
      }
    }
  }

  private finishCoopMatch(victory: boolean): void {
    if (this.coopMatchEnded) return;
    this.coopMatchEnded = true;
    this.phase = victory ? 'victory' : 'gameover';
    const p1Score = this.coopLocalSlot === 1 ? this.score : (this.coopPartnerState?.score ?? 0);
    const p2Score = this.coopLocalSlot === 2 ? this.score : (this.coopPartnerState?.score ?? 0);
    const p1Kills = this.coopLocalSlot === 1 ? this.kills : (this.coopPartnerState?.kills ?? 0);
    const p2Kills = this.coopLocalSlot === 2 ? this.kills : (this.coopPartnerState?.kills ?? 0);
    const p1Name = this.coopLocalSlot === 1 ? this.coopLocalName : (this.coopPartnerInfo?.pilotName || 'PILOT 1');
    const p2Name = this.coopLocalSlot === 2 ? this.coopLocalName : (this.coopPartnerInfo?.pilotName || 'PILOT 2');

    const summary: CoopMatchEndPayload = {
      victory,
      wave: this.wave,
      teamScore: p1Score + p2Score,
      p1Score,
      p2Score,
      p1Kills,
      p2Kills,
      p1Name,
      p2Name,
    };

    this.callbacks.onCoopSend?.({ type: 'coop:match_end', summary });
    this.emitHud();
    this.callbacks.onCoopMatchEnd?.(summary);
  }

  private emitHud(): void {
    const levelCfg = LEVELS[THREE.MathUtils.clamp(this.wave, 1, 30) - 1];
    const jet = JETS[this.jetId];
    let bossName: string | null = null;
    let bossHpRatio = 0;
    const radarBlips: RadarBlip[] = [];

    for (const e of this.enemies) {
      if (e.kind === 'dreadnought') {
        bossName = levelCfg.bossTitle;
        bossHpRatio = Math.max(0, e.hp / e.maxHp);
      }
      radarBlips.push({
        nx: THREE.MathUtils.clamp((e.x - this.shipX) / 18, -1, 1),
        nz: THREE.MathUtils.clamp(-e.z / 75, 0, 1),
        kind: e.kind,
      });
    }

    for (const b of this.enemyBombs) {
      radarBlips.push({
        nx: THREE.MathUtils.clamp((b.x - this.shipX) / 18, -1, 1),
        nz: THREE.MathUtils.clamp(-b.z / 75, 0, 1),
        kind: 'bomb',
      });
    }

    if (this.coopActive && this.coopPartnerState) {
      radarBlips.push({
        nx: THREE.MathUtils.clamp((this.coopPartnerRenderX - this.shipX) / 18, -1, 1),
        nz: THREE.MathUtils.clamp(-this.coopPartnerRenderZ / 75, 0, 1),
        kind: 'partner',
      });
    }

    const cdMult = this.getAbilityCooldownMult();
    this.callbacks.onHudUpdate({
      phase: this.phase,
      jetId: this.jetId,
      score: this.score,
      highScore: this.highScore,
      multiplier: this.multiplier,
      maxMultiplier: this.maxMultiplier,
      comboTimer: Math.max(0, this.comboTimer / 4.6),
      feverActive: this.feverTimer > 0,
      feverMeter:
        this.feverTimer > 0
          ? Math.min(1, this.feverTimer / FEVER_DURATION)
          : Math.min(1, Math.max(0, (this.multiplier - 1) / (FEVER_TRIGGER_MULTIPLIER - 1))),
      feverTimeLeft: this.feverTimer,
      bossSlowMoActive: this.bossSlowMoTimer > 0,
      wave: this.wave,
      totalLevels: 30,
      waveProgress: this.waveKills,
      waveTotal: this.waveTotal,
      kills: this.kills,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      health: Math.ceil(this.health),
      maxHealth: this.maxHealth,
      shield: Math.ceil(this.shield),
      maxShield: this.maxShield,
      laserLevel: this.laserLevel,
      weaponPattern: this.weaponPattern,
      specialName: jet.specialName,
      specialCooldown: this.specialCooldown,
      specialMaxCooldown: jet.specialCooldown,
      specialActiveTimer: this.specialActiveTimer,
      specialCharge: Math.round(this.specialCharge),
      specialScreenFx: this.specialsController?.getActiveJet() ?? null,
      specialFxStrength: this.specialsController?.getFxStrength() ?? 0,
      afterburnerCooldown: this.afterburnerCooldown,
      afterburnerMaxCooldown: AFTERBURNER_COOLDOWN * cdMult,
      afterburnerActiveTimer: this.afterburnerActiveTimer,
      missileCooldown: this.missileCooldown,
      missileMaxCooldown: MISSILE_COOLDOWN * cdMult,
      shieldPulseCooldown: this.shieldPulseCooldown,
      shieldPulseMaxCooldown: SHIELD_PULSE_COOLDOWN * cdMult,
      shieldPulseActiveTimer: this.shieldPulseActiveTimer,
      barrelRollCooldown: this.barrelRollCooldown,
      sectorMode: this.sectorMode,
      arenaName: ARENA_THEMES[this.sectorMode].name,
      dangerAlert: this.health / this.maxHealth <= 0.3,
      hitFlash:
        this.playerHitFlash > 0
          ? Math.min(1, (this.playerHitFlash / Math.max(0.01, this.playerHitFlashMax)) * (this.lastHitHull ? 1.0 : 0.42))
          : 0,
      bannerText: this.bannerText,
      bannerPriority: this.bannerPriority,
      bannerSeq: this.bannerSeq,
      pickupText: this.pickupText,
      pickupSeq: this.pickupSeq,
      bossName,
      bossHpRatio,
      bossChaseActive: this.bossChasePhase === 'entering' || this.bossChasePhase === 'active',
      bossChaseTimeLeft:
        this.bossChasePhase === 'active'
          ? Math.max(0, this.bossChaseTimer)
          : this.bossChasePhase === 'entering'
          ? BOSS_CHASE_DURATION
          : 0,
      bossChaseDuration: BOSS_CHASE_DURATION,
      wingmanTimeLeft: this.wingmanTimer,
      equippedMods: [...this.equippedMods],
      radarBlips,
      activeEvent: this.hazardsEvents.getActiveEventHud(),
      activePowerUps: (
        [
          { kind: 'slow_mo' as const, timeLeft: this.slowMoTimer, maxDuration: POWERUP_SPECS.slow_mo.duration },
          { kind: 'magnet' as const, timeLeft: this.magnetTimer, maxDuration: POWERUP_SPECS.magnet.duration },
          {
            kind: 'double_score' as const,
            timeLeft: this.doubleScoreTimer,
            maxDuration: POWERUP_SPECS.double_score.duration,
          },
          {
            kind: 'invincible' as const,
            timeLeft: this.invincibleTimer,
            maxDuration: POWERUP_SPECS.invincible.duration,
          },
        ] as ActivePowerUpHud[]
      ).filter((p) => p.timeLeft > 0),
      levelMissions: this.levelMissions.map((m) => ({ ...m })),
      unlockedBadges: Array.from(this.unlockedBadges),
      blackoutActive: this.hazardsEvents.getBlackoutFactor() > 0.2,
      coop: this.coopActive
        ? {
            active: true,
            roomCode: this.coopRoomCode,
            localSlot: this.coopLocalSlot,
            localDowned: this.coopLocalDowned,
            localRespawnTimeLeft: Math.max(0, this.coopLocalRespawnTimer),
            teamScore: this.score + (this.coopPartnerState?.score ?? 0),
            partner: this.coopPartnerInfo
              ? {
                  slot: this.coopPartnerInfo.slot,
                  pilotName: this.coopPartnerInfo.pilotName,
                  jetId: this.coopPartnerInfo.jetId,
                  health: this.coopPartnerState?.health ?? 100,
                  maxHealth: this.coopPartnerState?.maxHealth ?? 100,
                  shield: this.coopPartnerState?.shield ?? 100,
                  maxShield: this.coopPartnerState?.maxShield ?? 100,
                  score: this.coopPartnerState?.score ?? 0,
                  kills: this.coopPartnerState?.kills ?? 0,
                  downed: this.coopPartnerState?.downed ?? false,
                  respawnTimeLeft: this.coopPartnerState?.respawnTimeLeft ?? 0,
                  connected: true,
                }
              : null,
          }
        : null,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    cancelAnimationFrame(this.pendingQualityResizeRaf);
    this.pendingQualityResizeRaf = 0;
    clearTimeout(this.frameId);

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('contextmenu', this.onContextMenu);

    this.clearCoopState();
    this.clearEntities();
    if (this.wingmanLeftMesh) {
      this.scene.remove(this.wingmanLeftMesh);
      disposeObjectTree(this.wingmanLeftMesh);
      this.wingmanLeftMesh = null;
    }
    if (this.wingmanRightMesh) {
      this.scene.remove(this.wingmanRightMesh);
      disposeObjectTree(this.wingmanRightMesh);
      this.wingmanRightMesh = null;
    }
    this.scene.remove(this.playerRig.group);
    disposeObjectTree(this.playerRig.group);

    this.audio.dispose();
    this.specialsController?.dispose();
    this.hazardsEvents.dispose();
    for (const beam of this.sniperAimBeams) {
      this.scene.remove(beam);
    }
    this.sniperAimBeams = [];
    this.sniperAimGeo.dispose();
    this.sniperAimMat.dispose();
    this.effects.dispose();
    this.livingEnv.dispose();
    this.environment.dispose();
    this.perfOverlay.dispose();
    this.envTexture?.dispose();
    this.envTexture = null;
    this.composer?.dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
