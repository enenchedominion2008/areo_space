import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Heart,
  Lock,
  Palette,
  Pencil,
  Shield,
  Sparkles,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type { GraphicsQuality } from '../game/graphics';
import {
  CYBER_MODS,
  JET_SKINS,
  JETS,
  TRAIL_COLORS,
  getPilotRank,
  type CyberModId,
  type JetId,
  type JetSkinId,
  type PilotProfile,
  type TrailColorId,
} from '../game/types';
import { JetPreviewCanvas } from './JetPreviewCanvas';

type HangarTab = 'overview' | 'upgrades' | 'customise';

type ConfirmAction =
  | {
      kind: 'upgrade';
      key: 'hull_upgrade' | 'shield_upgrade' | 'laser_upgrade';
      title: string;
      subtitle: string;
      cost: number;
    }
  | {
      kind: 'skin';
      id: JetSkinId;
      title: string;
      subtitle: string;
      cost: number;
    }
  | {
      kind: 'trail';
      id: TrailColorId;
      title: string;
      subtitle: string;
      cost: number;
    }
  | {
      kind: 'mod';
      id: CyberModId;
      title: string;
      subtitle: string;
      cost: number;
    };

interface HangarScreenProps {
  profile: PilotProfile | null;
  busy: boolean;
  graphicsQuality: GraphicsQuality;
  inCoopRoom: boolean;
  onClose: () => void;
  onBackToCoop: () => void;
  onSelectJet: (jetId: JetId) => void;
  onPurchaseUpgrade: (type: 'hull_upgrade' | 'shield_upgrade' | 'laser_upgrade') => void;
  onSelectCosmetic: (kind: 'skin' | 'trail', id: JetSkinId | TrailColorId) => void;
  onManageMod: (modId: CyberModId, action: 'buy' | 'toggle') => void;
  onUpdatePilotName: (name: string) => void;
}

const JET_ORDER: JetId[] = Object.keys(JETS) as JetId[];

const JET_SILHOUETTES: Record<JetId, string> = {
  vanguard: 'M24 3 L29 18 L43 32 L29 30 L27 39 L24 36 L21 39 L19 30 L5 32 L19 18 Z',
  phantom: 'M24 4 L28 19 L44 30 L34 33 L28 29 L24 40 L20 29 L14 33 L4 30 L20 19 Z',
  valkyrie: 'M24 4 L31 14 L45 21 L42 32 L32 31 L29 40 L24 35 L19 40 L16 31 L6 32 L3 21 L17 14 Z',
  chrono: 'M24 2 L28 16 L43 24 L37 35 L29 31 L24 41 L19 31 L11 35 L5 24 L20 16 Z',
  cyber_kitsune: 'M24 3 L30 15 L45 14 L38 28 L42 37 L29 31 L24 40 L19 31 L6 37 L10 28 L3 14 L18 15 Z',
  ronin_x: 'M22 3 L29 14 L44 25 L41 34 L29 30 L26 40 L21 36 L17 30 L4 29 L14 19 L18 11 Z',
  netrunner: 'M24 4 L28 16 L43 10 L33 23 L43 36 L28 31 L24 41 L20 31 L5 36 L15 23 L5 10 L20 16 Z',
  shogun_mk9: 'M24 3 L31 12 L46 20 L44 34 L33 34 L29 41 L24 36 L19 41 L15 34 L4 34 L2 20 L17 12 Z',
};

function getUpgradeCost(level: number): number {
  return 120 * (level + 1);
}

export const HangarScreen: React.FC<HangarScreenProps> = ({
  profile,
  busy,
  graphicsQuality,
  inCoopRoom,
  onClose,
  onBackToCoop,
  onSelectJet,
  onPurchaseUpgrade,
  onSelectCosmetic,
  onManageMod,
  onUpdatePilotName,
}) => {
  const equippedJetId: JetId = profile?.selected_jet ?? 'vanguard';
  const equippedSkinId: JetSkinId = profile?.selected_skin ?? 'factory';
  const equippedTrailId: TrailColorId = profile?.selected_trail ?? 'jet_default';
  const unlockedSkins = profile?.unlocked_skins ?? ['factory', 'cyber_cobalt', 'emerald_matrix'];
  const unlockedTrails = profile?.unlocked_trails ?? ['jet_default', 'hyper_aqua'];
  const unlockedMods = profile?.unlocked_mods ?? [];
  const equippedMods = profile?.equipped_mods ?? [];
  const credits = profile?.credits ?? 0;

  const [tab, setTab] = useState<HangarTab>('overview');
  const [previewJetId, setPreviewJetId] = useState<JetId>(equippedJetId);
  const [previewSkinId, setPreviewSkinId] = useState<JetSkinId>(equippedSkinId);
  const [previewTrailId, setPreviewTrailId] = useState<TrailColorId>(equippedTrailId);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(profile?.pilot_name ?? 'VANGUARD');
  const [entered, setEntered] = useState(false);

  const thumbRefs = useRef<Partial<Record<JetId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // Sync draft when profile name updates externally
  useEffect(() => {
    if (profile?.pilot_name && !editingName) {
      setNameDraft(profile.pilot_name);
    }
  }, [profile?.pilot_name, editingName]);

  // Keep preview skin/trail in sync after a purchase completes
  useEffect(() => {
    setPreviewSkinId(equippedSkinId);
  }, [equippedSkinId]);

  useEffect(() => {
    setPreviewTrailId(equippedTrailId);
  }, [equippedTrailId]);

  // Auto-scroll active thumbnail into view
  useEffect(() => {
    const el = thumbRefs.current[previewJetId];
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }, [previewJetId]);

  const currentJetIdx = Math.max(0, JET_ORDER.indexOf(previewJetId));
  const activeJet = JETS[previewJetId];
  const careerRank = useMemo(() => getPilotRank(profile), [profile]);

  const selectPreviewJet = (nextId: JetId) => {
    if (nextId === previewJetId) return;
    const nextIdx = JET_ORDER.indexOf(nextId);
    setSlideDir(nextIdx >= currentJetIdx ? 1 : -1);
    setPreviewJetId(nextId);
  };

  const stepJet = (dir: 1 | -1) => {
    setSlideDir(dir);
    const nextIdx = (currentJetIdx + dir + JET_ORDER.length) % JET_ORDER.length;
    setPreviewJetId(JET_ORDER[nextIdx]);
  };

  // Keyboard navigation: Left/Right arrows cycle jets, Esc backs out layer-by-layer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA';

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (confirmAction) {
          setConfirmAction(null);
        } else if (editingName) {
          setNameDraft(profile?.pilot_name ?? 'VANGUARD');
          setEditingName(false);
        } else {
          onClose();
        }
        return;
      }

      if (isTyping || confirmAction) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepJet(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepJet(1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Determine preview cosmetic ownership vs equipped
  const previewSkin = JET_SKINS[previewSkinId];
  const previewSkinUnlocked = previewSkin.cost === 0 || unlockedSkins.includes(previewSkinId);
  const previewSkinChanged = previewSkinId !== equippedSkinId;

  const previewTrail = TRAIL_COLORS[previewTrailId];
  const previewTrailUnlocked = previewTrail.cost === 0 || unlockedTrails.includes(previewTrailId);
  const previewTrailChanged = previewTrailId !== equippedTrailId;

  const isJetEquipped = previewJetId === equippedJetId;

  // Context-aware always-visible primary CTA button
  const primaryAction = useMemo(() => {
    if (tab === 'customise') {
      if (previewSkinChanged && !previewSkinUnlocked) {
        const canAfford = credits >= previewSkin.cost;
        return {
          label: canAfford ? `Buy ${previewSkin.name} · ${previewSkin.cost} CR` : `Need ${previewSkin.cost} CR`,
          tone: 'buy' as const,
          disabled: busy || !canAfford,
          onClick: () =>
            setConfirmAction({
              kind: 'skin',
              id: previewSkinId,
              title: previewSkin.name,
              subtitle: 'Livery Colour',
              cost: previewSkin.cost,
            }),
        };
      }
      if (previewTrailChanged && !previewTrailUnlocked) {
        const canAfford = credits >= previewTrail.cost;
        return {
          label: canAfford ? `Buy ${previewTrail.name} · ${previewTrail.cost} CR` : `Need ${previewTrail.cost} CR`,
          tone: 'buy' as const,
          disabled: busy || !canAfford,
          onClick: () =>
            setConfirmAction({
              kind: 'trail',
              id: previewTrailId,
              title: previewTrail.name,
              subtitle: 'Thruster Glow',
              cost: previewTrail.cost,
            }),
        };
      }
      if (previewSkinChanged && previewSkinUnlocked) {
        return {
          label: `Equip ${previewSkin.name}`,
          tone: 'equip' as const,
          disabled: busy,
          onClick: () => onSelectCosmetic('skin', previewSkinId),
        };
      }
      if (previewTrailChanged && previewTrailUnlocked) {
        return {
          label: `Equip ${previewTrail.name}`,
          tone: 'equip' as const,
          disabled: busy,
          onClick: () => onSelectCosmetic('trail', previewTrailId),
        };
      }
    }

    if (isJetEquipped) {
      return {
        label: 'Equipped',
        tone: 'equipped' as const,
        disabled: true,
        onClick: () => {},
      };
    }

    return {
      label: `Equip ${activeJet.name}`,
      tone: 'equip' as const,
      disabled: busy,
      onClick: () => onSelectJet(previewJetId),
    };
  }, [
    activeJet.name,
    busy,
    credits,
    isJetEquipped,
    onSelectCosmetic,
    onSelectJet,
    previewJetId,
    previewSkin.cost,
    previewSkin.name,
    previewSkinChanged,
    previewSkinId,
    previewSkinUnlocked,
    previewTrail.cost,
    previewTrail.name,
    previewTrailChanged,
    previewTrailId,
    previewTrailUnlocked,
    tab,
  ]);

  const handleConfirmPurchase = () => {
    if (!confirmAction) return;
    const act = confirmAction;
    setConfirmAction(null);
    if (act.kind === 'upgrade') {
      onPurchaseUpgrade(act.key);
    } else if (act.kind === 'skin') {
      onSelectCosmetic('skin', act.id);
    } else if (act.kind === 'trail') {
      onSelectCosmetic('trail', act.id);
    } else if (act.kind === 'mod') {
      onManageMod(act.id, 'buy');
    }
  };

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameDraft.trim().slice(0, 20);
    if (trimmed) {
      onUpdatePilotName(trimmed);
    }
    setEditingName(false);
  };

  // Normalized stat bars for Overview (visual clarity against max jet stats)
  const statBars = [
    {
      label: 'Speed',
      value: `${Math.round(activeJet.speedMult * 100)}%`,
      ratio: Math.min(1, Math.max(0.15, (activeJet.speedMult - 0.72) / 0.6)),
      color: '#38bdf8',
    },
    {
      label: 'Firepower',
      value: `${Math.round(activeJet.damageMult * 100)}%`,
      ratio: Math.min(1, Math.max(0.15, (activeJet.damageMult - 0.78) / 0.56)),
      color: '#fbbf24',
    },
    {
      label: 'Hull',
      value: `${100 + activeJet.hullBonus + (profile?.hull_upgrade ?? 0) * 25}`,
      ratio: Math.min(1, Math.max(0.18, (100 + activeJet.hullBonus) / 150)),
      color: '#34d399',
    },
    {
      label: 'Shield',
      value: `${100 + activeJet.shieldBonus + (profile?.shield_upgrade ?? 0) * 25}`,
      ratio: Math.min(1, Math.max(0.18, (100 + activeJet.shieldBonus) / 150)),
      color: '#a78bfa',
    },
  ];

  const hasUnsavedCosmeticPreview = previewSkinChanged || previewTrailChanged;

  return (
    <div
      className={`hangar-root fixed inset-0 z-30 h-[100dvh] w-full overflow-hidden bg-[#050b14] font-mono text-slate-100 select-none transition-opacity duration-200 ease-out ${
        entered ? 'opacity-100' : 'opacity-0'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Hangar Bay"
    >
      {/* Full-Screen 3D Hangar Bay Canvas (drag anywhere in the open viewport) */}
      <div className="absolute inset-0 z-0">
        <JetPreviewCanvas
          jetId={previewJetId}
          skinId={previewSkinId}
          trailId={previewTrailId}
          slideDirection={slideDir}
          fullScreen
          graphicsQuality={graphicsQuality}
          className="h-full w-full"
        />
      </div>

      {/* Subtle directional vignette scrims so text stays readable without boxing the bay */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-24 bg-gradient-to-b from-[#03070e]/90 via-[#03070e]/45 to-transparent"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-28 bg-gradient-to-t from-[#03070e]/92 via-[#03070e]/50 to-transparent"
        aria-hidden="true"
      />

      {/* Foreground Console Shell (pointer-events-none so middle canvas stays draggable!) */}
      <div className="hangar-shell pointer-events-none relative z-10 flex h-full w-full flex-col">
        {/* TOP BAR */}
        <header className="hangar-topbar pointer-events-auto flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={inCoopRoom ? onBackToCoop : onClose}
              className="min-h-[44px] px-3 flex items-center gap-1.5 rounded-sm border border-slate-500/45 bg-[#060f1c]/82 hover:bg-[#0d1c32] hover:border-emerald-400/70 text-slate-100 text-xs font-bold uppercase tracking-wider transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{inCoopRoom ? '2P Room' : 'Back'}</span>
            </button>

            <div className="flex items-center gap-1.5 min-w-0 pl-1">
              <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-white truncate max-w-[120px] sm:max-w-[200px]">
                {profile?.pilot_name || 'VANGUARD'}
              </span>
              <button
                type="button"
                aria-label="Edit callsign"
                onClick={() => {
                  setNameDraft(profile?.pilot_name ?? 'VANGUARD');
                  setEditingName(true);
                }}
                className="min-h-[44px] min-w-[44px] -ml-1 flex items-center justify-center rounded-sm text-slate-400 hover:text-emerald-300 transition-colors shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <div
              className="hidden sm:flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider"
              style={{ color: careerRank.color }}
              title={careerRank.title}
            >
              <Award className="w-3.5 h-3.5 shrink-0" />
              <span>{careerRank.title}</span>
            </div>
            <div
              className="flex sm:hidden items-center gap-1 text-[10px] font-bold uppercase tracking-wider"
              style={{ color: careerRank.color }}
              title={careerRank.title}
            >
              <Award className="w-3 h-3 shrink-0" />
              <span>{careerRank.shortTag}</span>
            </div>

            <div className="flex items-baseline gap-1 text-right tabular-nums">
              <span className="text-sm sm:text-base font-black text-amber-300">
                {credits.toLocaleString()}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-200/75">
                CR
              </span>
            </div>
          </div>
        </header>

        {/* MIDDLE REGION: open jet bay + tabbed side panel */}
        <div className="hangar-body flex-1 min-h-0 flex flex-col">
          {/* Open 3D Jet Stage (transparent, draggable!) */}
          <div className="hangar-stage pointer-events-none relative flex-1 min-h-0">
            {/* Selected Jet Name & Class */}
            <div className="hangar-jet-title pointer-events-none">
              <div className="flex items-center gap-2 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.14em] text-slate-300/90 tabular-nums">
                <span>
                  {String(currentJetIdx + 1).padStart(2, '0')} / {String(JET_ORDER.length).padStart(2, '0')}
                </span>
                <span aria-hidden="true" className="text-slate-500">
                  ·
                </span>
                <span className="truncate">{activeJet.role}</span>
              </div>
              <h1
                className="text-xl sm:text-3xl font-black uppercase tracking-tight leading-none mt-1"
                style={{
                  color: activeJet.primaryColor,
                  textShadow: `0 2px 18px ${activeJet.primaryColor}45`,
                }}
              >
                {activeJet.name}
              </h1>
              {hasUnsavedCosmeticPreview && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewSkinId(equippedSkinId);
                    setPreviewTrailId(equippedTrailId);
                  }}
                  className="pointer-events-auto mt-1.5 min-h-[32px] text-[10px] font-bold uppercase tracking-wider text-sky-300 hover:text-white underline underline-offset-4"
                >
                  Previewing · Reset
                </button>
              )}
            </div>

            {/* Subtle Prev / Next arrow controls on open viewport edge */}
            <div className="hangar-stage-arrows pointer-events-none">
              <button
                type="button"
                aria-label="Previous jet"
                onClick={() => stepJet(-1)}
                className="pointer-events-auto min-h-[44px] min-w-[44px] flex items-center justify-center rounded-sm bg-[#060f1c]/70 hover:bg-[#0e1f36] border border-slate-500/40 text-slate-200 hover:text-white transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Next jet"
                onClick={() => stepJet(1)}
                className="pointer-events-auto min-h-[44px] min-w-[44px] flex items-center justify-center rounded-sm bg-[#060f1c]/70 hover:bg-[#0e1f36] border border-slate-500/40 text-slate-200 hover:text-white transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Swipeable 8-Jet Thumbnail Strip (sits between jet & panel on Portrait, bottom on Desktop/Landscape) */}
          <nav
            className="hangar-thumbs pointer-events-auto shrink-0"
            aria-label="Jet hangar lineup"
          >
            <div className="hangar-thumbs-track pause-scroll flex items-stretch gap-2 overflow-x-auto snap-x snap-mandatory">
              {JET_ORDER.map((id) => {
                const jet = JETS[id];
                const selected = id === previewJetId;
                const equipped = id === equippedJetId;
                const owned = true;
                return (
                  <button
                    key={id}
                    ref={(el) => {
                      thumbRefs.current[id] = el;
                    }}
                    type="button"
                    onClick={() => selectPreviewJet(id)}
                    aria-pressed={selected}
                    className={`hangar-thumb snap-center relative flex flex-col items-center justify-between shrink-0 rounded-sm border transition-colors ${
                      selected
                        ? 'bg-[#0c1d33]/92 border-white text-white shadow-[0_0_16px_rgba(255,255,255,0.14)]'
                        : equipped
                        ? 'bg-[#071424]/86 border-emerald-400/75 text-slate-100 hover:border-emerald-300'
                        : owned
                        ? 'bg-[#050e1a]/82 border-slate-600/55 text-slate-300 hover:border-slate-300/70'
                        : 'bg-[#040810]/82 border-slate-800 text-slate-500'
                    }`}
                  >
                    <svg
                      viewBox="0 0 48 44"
                      className="hangar-thumb-svg shrink-0"
                      aria-hidden="true"
                    >
                      <path
                        d={JET_SILHOUETTES[id]}
                        fill={selected || equipped ? jet.primaryColor : '#64748b'}
                        fillOpacity={selected ? 0.34 : 0.18}
                        stroke={selected || equipped ? jet.primaryColor : '#94a3b8'}
                        strokeWidth={selected ? '2' : '1.4'}
                        strokeLinejoin="round"
                      />
                    </svg>
                    <div className="hangar-thumb-meta flex flex-col items-center min-w-0 w-full">
                      <span className="hangar-thumb-name font-bold uppercase tracking-wider truncate w-full text-center">
                        {jet.name.replace(/^[A-Z0-9-]+\s+/, '')}
                      </span>
                      <span
                        className={`hangar-thumb-state flex items-center gap-0.5 font-extrabold uppercase tracking-[0.08em] ${
                          equipped ? 'text-emerald-300' : owned ? 'text-slate-400' : 'text-amber-300'
                        }`}
                      >
                        {!owned && <Lock className="w-2.5 h-2.5" />}
                        {equipped ? 'Equipped' : owned ? 'Owned' : 'Locked'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* RIGHT / BOTTOM TABBED SIDE PANEL */}
          <aside className="hangar-panel pointer-events-auto flex flex-col min-h-0 bg-[#050d19]/88 border-slate-500/35">
            {/* 3 Tabs */}
            <div className="grid grid-cols-3 border-b border-slate-600/35 shrink-0" role="tablist">
              {(
                [
                  { id: 'overview', label: 'Overview' },
                  { id: 'upgrades', label: 'Upgrades' },
                  { id: 'customise', label: 'Customise' },
                ] as const
              ).map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(item.id)}
                    className={`min-h-[44px] text-[11px] font-extrabold uppercase tracking-[0.1em] border-b-2 transition-colors whitespace-nowrap ${
                      active
                        ? 'border-emerald-400 text-white bg-emerald-500/10'
                        : 'border-transparent text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* Scrollable Panel Contents ONLY */}
            <div className="hangar-panel-scroll pause-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain">
              {tab === 'overview' && (
                <div className="space-y-4">
                  {/* Stat Bars */}
                  <div className="space-y-2.5">
                    {statBars.map((stat) => (
                      <div key={stat.label} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider">
                          <span className="text-slate-300">{stat.label}</span>
                          <span className="text-white tabular-nums">{stat.value}</span>
                        </div>
                        <div className="h-2 w-full bg-slate-800/90 overflow-hidden">
                          <div
                            className="h-full transition-all duration-300"
                            style={{
                              width: `${Math.round(stat.ratio * 100)}%`,
                              backgroundColor: stat.color,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Special Power */}
                  <div className="border-t border-slate-700/60 pt-3 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                      Special Power
                    </div>
                    <div
                      className="text-sm font-black uppercase tracking-wider"
                      style={{ color: activeJet.primaryColor }}
                    >
                      {activeJet.specialName}
                    </div>
                    <p className="text-xs text-slate-200/90 leading-relaxed">
                      {activeJet.specialDesc}
                    </p>
                  </div>

                  {/* Compact equipped loadout summary */}
                  <div className="border-t border-slate-700/60 pt-3 grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">Livery</div>
                      <div className="font-bold text-white truncate flex items-center gap-1.5 mt-0.5">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/30"
                          style={{ backgroundColor: JET_SKINS[equippedSkinId].swatchColor }}
                        />
                        <span className="truncate">{JET_SKINS[equippedSkinId].name}</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">Mods</div>
                      <div className="font-bold text-cyan-200 tabular-nums mt-0.5">
                        {equippedMods.length} / 2 active
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'upgrades' && profile && (
                <div className="space-y-2.5">
                  {[
                    {
                      key: 'hull_upgrade' as const,
                      label: 'Reinforced Hull',
                      desc: '+25 Max Hull Armor per tier',
                      level: profile.hull_upgrade,
                      icon: Heart,
                      accent: '#34d399',
                    },
                    {
                      key: 'shield_upgrade' as const,
                      label: 'Deflector Matrix',
                      desc: '+25 Max Shield per tier',
                      level: profile.shield_upgrade,
                      icon: Shield,
                      accent: '#38bdf8',
                    },
                    {
                      key: 'laser_upgrade' as const,
                      label: 'Laser Overclock',
                      desc: '+22% Weapon Output per tier',
                      level: profile.laser_upgrade,
                      icon: Zap,
                      accent: '#fbbf24',
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    const maxed = item.level >= 5;
                    const cost = getUpgradeCost(item.level);
                    const canAfford = credits >= cost;
                    return (
                      <div
                        key={item.key}
                        className="p-3 border border-slate-700/70 bg-[#071324]/75 rounded-sm space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                            <Icon className="w-4 h-4 shrink-0" style={{ color: item.accent }} />
                            <span>{item.label}</span>
                          </span>
                          <span
                            className="text-[11px] font-bold tabular-nums"
                            style={{ color: item.accent }}
                          >
                            LVL {item.level}/5
                          </span>
                        </div>
                        <div className="flex gap-1" aria-hidden="true">
                          {[0, 1, 2, 3, 4].map((pip) => (
                            <span
                              key={pip}
                              className="h-1.5 flex-1"
                              style={{
                                backgroundColor: pip < item.level ? item.accent : '#1e293b',
                              }}
                            />
                          ))}
                        </div>
                        <p className="text-[11px] text-slate-400">{item.desc}</p>
                        <button
                          type="button"
                          disabled={busy || maxed || !canAfford}
                          onClick={() =>
                            setConfirmAction({
                              kind: 'upgrade',
                              key: item.key,
                              title: `${item.label} (LVL ${item.level + 1})`,
                              subtitle: item.desc,
                              cost,
                            })
                          }
                          className="w-full min-h-[44px] flex items-center justify-center gap-1.5 text-xs font-extrabold uppercase tracking-wider rounded-sm border transition-colors disabled:opacity-45 bg-emerald-500/20 hover:bg-emerald-500/35 border-emerald-400/65 text-emerald-100"
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          <span>{maxed ? 'Maxed' : `Upgrade · ${cost.toLocaleString()} CR`}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {tab === 'customise' && (
                <div className="space-y-4">
                  {/* Colours / Liveries */}
                  <section className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-sky-300">
                      <Palette className="w-3.5 h-3.5" />
                      <span>Colours</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(Object.keys(JET_SKINS) as JetSkinId[]).map((skinKey) => {
                        const skin = JET_SKINS[skinKey];
                        const unlocked = skin.cost === 0 || unlockedSkins.includes(skin.id);
                        const equipped = equippedSkinId === skin.id;
                        const previewing = previewSkinId === skin.id;
                        return (
                          <button
                            key={skin.id}
                            type="button"
                            onClick={() => setPreviewSkinId(skin.id)}
                            className={`min-h-[44px] px-2 py-1.5 flex items-center gap-2 rounded-sm border text-left transition-colors ${
                              previewing
                                ? 'bg-sky-500/25 border-sky-300 text-white'
                                : equipped
                                ? 'bg-[#081a2c] border-emerald-400/60 text-white'
                                : 'bg-[#06111f]/80 border-slate-700/75 text-slate-300 hover:border-slate-400'
                            }`}
                          >
                            <span
                              className="w-4 h-4 rounded-sm border border-white/40 shrink-0"
                              style={{ backgroundColor: skin.swatchColor }}
                            />
                            <div className="min-w-0 leading-tight">
                              <div className="text-[11px] font-bold truncate">{skin.name}</div>
                              <div className="text-[10px] text-slate-400 tabular-nums">
                                {equipped
                                  ? 'Equipped'
                                  : unlocked
                                  ? skin.cost === 0
                                    ? 'Owned'
                                    : 'Owned'
                                  : `${skin.cost} CR`}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* Thrusters / Trail Glows */}
                  <section className="space-y-2 border-t border-slate-700/50 pt-3">
                    <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-fuchsia-300">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Thrusters</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(Object.keys(TRAIL_COLORS) as TrailColorId[]).map((trailKey) => {
                        const trail = TRAIL_COLORS[trailKey];
                        const unlocked = trail.cost === 0 || unlockedTrails.includes(trail.id);
                        const equipped = equippedTrailId === trail.id;
                        const previewing = previewTrailId === trail.id;
                        return (
                          <button
                            key={trail.id}
                            type="button"
                            onClick={() => setPreviewTrailId(trail.id)}
                            className={`min-h-[44px] px-2 py-1.5 flex items-center gap-2 rounded-sm border text-left transition-colors ${
                              previewing
                                ? 'bg-fuchsia-500/25 border-fuchsia-300 text-white'
                                : equipped
                                ? 'bg-[#081a2c] border-emerald-400/60 text-white'
                                : 'bg-[#06111f]/80 border-slate-700/75 text-slate-300 hover:border-slate-400'
                            }`}
                          >
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-white/40 shrink-0"
                              style={{ backgroundColor: trail.cssColor }}
                            />
                            <div className="min-w-0 leading-tight">
                              <div className="text-[11px] font-bold truncate">{trail.name}</div>
                              <div className="text-[10px] text-slate-400 tabular-nums">
                                {equipped ? 'Equipped' : unlocked ? 'Owned' : `${trail.cost} CR`}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* Cyber-Mods */}
                  <section className="space-y-2 border-t border-slate-700/50 pt-3">
                    <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-[0.14em] text-cyan-300">
                      <span className="flex items-center gap-1.5">
                        <Cpu className="w-3.5 h-3.5" />
                        <span>Mods</span>
                      </span>
                      <span className="tabular-nums text-slate-300">{equippedMods.length}/2 Active</span>
                    </div>
                    <div className="space-y-2">
                      {(Object.keys(CYBER_MODS) as CyberModId[]).map((modKey) => {
                        const mod = CYBER_MODS[modKey];
                        const unlocked = unlockedMods.includes(mod.id);
                        const equipped = equippedMods.includes(mod.id);
                        const canAfford = credits >= mod.cost;
                        return (
                          <div
                            key={mod.id}
                            className={`p-2.5 rounded-sm border space-y-2 ${
                              equipped
                                ? 'bg-cyan-950/40 border-cyan-400/80'
                                : 'bg-[#06111f]/80 border-slate-700/75'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="text-xs font-bold"
                                  style={{ color: mod.accentColor }}
                                >
                                  {mod.name}
                                </span>
                                <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                                  {equipped ? 'Active' : unlocked ? 'Owned' : `${mod.cost} CR`}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
                                {mod.desc}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={busy || (!unlocked && !canAfford)}
                              onClick={() => {
                                if (unlocked) {
                                  onManageMod(mod.id, 'toggle');
                                } else {
                                  setConfirmAction({
                                    kind: 'mod',
                                    id: mod.id,
                                    title: mod.name,
                                    subtitle: mod.desc,
                                    cost: mod.cost,
                                  });
                                }
                              }}
                              className={`w-full min-h-[44px] rounded-sm border text-[11px] font-extrabold uppercase tracking-wider transition-colors disabled:opacity-45 ${
                                equipped
                                  ? 'bg-cyan-500/25 hover:bg-cyan-500/40 border-cyan-300 text-cyan-100'
                                  : unlocked
                                  ? 'bg-emerald-500/20 hover:bg-emerald-500/35 border-emerald-400/60 text-emerald-100'
                                  : 'bg-amber-500/20 hover:bg-amber-500/35 border-amber-400/70 text-amber-100'
                              }`}
                            >
                              {equipped
                                ? 'Unequip'
                                : unlocked
                                ? equippedMods.length >= 2
                                  ? 'Swap In'
                                  : 'Equip'
                                : `Buy · ${mod.cost} CR`}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>
              )}
            </div>

            {/* Always-Visible Primary Buy / Equip Button */}
            <div className="hangar-cta border-t border-slate-600/35 shrink-0 bg-[#040a14]/95">
              <button
                type="button"
                disabled={primaryAction.disabled}
                onClick={primaryAction.onClick}
                className={`w-full min-h-[48px] px-4 rounded-sm border flex items-center justify-center gap-2 text-xs sm:text-sm font-black uppercase tracking-[0.12em] transition-colors disabled:opacity-65 ${
                  primaryAction.tone === 'buy'
                    ? 'bg-amber-500/90 hover:bg-amber-400 border-amber-200 text-[#05080f]'
                    : primaryAction.tone === 'equip'
                    ? 'bg-emerald-500 hover:bg-emerald-400 border-emerald-200 text-[#03100a]'
                    : 'bg-slate-800/80 border-slate-600 text-emerald-300'
                }`}
              >
                {primaryAction.tone === 'equipped' && <Check className="w-4 h-4 shrink-0" />}
                <span className="truncate">{primaryAction.label}</span>
              </button>
            </div>
          </aside>
        </div>
      </div>

      {/* Inline Callsign Edit Popover */}
      {editingName && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#02060d]/78 p-4"
          onClick={() => setEditingName(false)}
        >
          <form
            onSubmit={handleSaveName}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs bg-[#081221] border border-emerald-400/60 rounded-sm p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-black uppercase tracking-[0.14em] text-emerald-300">
                Edit Callsign
              </h2>
              <button
                type="button"
                aria-label="Cancel edit"
                onClick={() => setEditingName(false)}
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              maxLength={20}
              autoFocus
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              className="w-full min-h-[44px] px-3 bg-[#040a14] border border-slate-600 focus:border-emerald-400 rounded-sm text-sm font-bold uppercase tracking-wider text-white focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEditingName(false)}
                className="min-h-[44px] rounded-sm border border-slate-600 bg-slate-800/70 hover:bg-slate-700 text-xs font-bold uppercase tracking-wider text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !nameDraft.trim()}
                className="min-h-[44px] rounded-sm border border-emerald-300 bg-emerald-500 hover:bg-emerald-400 text-xs font-black uppercase tracking-wider text-[#03100a] disabled:opacity-50"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirmation Dialog Before Spending Credits */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#02060d]/82 p-4"
          onClick={() => setConfirmAction(null)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="hangar-confirm-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#081221] border border-amber-400/70 rounded-sm p-5 space-y-4 shadow-[0_0_40px_rgba(0,0,0,0.65)]"
          >
            <div className="space-y-1">
              <div className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-amber-300">
                Confirm Purchase
              </div>
              <h2 id="hangar-confirm-title" className="text-base font-black text-white uppercase">
                {confirmAction.title}
              </h2>
              <p className="text-xs text-slate-300 leading-snug">{confirmAction.subtitle}</p>
            </div>

            <div className="border-y border-slate-700/80 py-2.5 space-y-1 text-xs tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-400">Price</span>
                <span className="font-bold text-amber-300">
                  {confirmAction.cost.toLocaleString()} CR
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Balance after</span>
                <span className="font-bold text-white">
                  {Math.max(0, credits - confirmAction.cost).toLocaleString()} CR
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="min-h-[44px] rounded-sm border border-slate-600 bg-slate-800/80 hover:bg-slate-700 text-xs font-bold uppercase tracking-wider text-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || credits < confirmAction.cost}
                onClick={handleConfirmPurchase}
                className="min-h-[44px] rounded-sm border border-amber-200 bg-amber-500 hover:bg-amber-400 text-xs font-black uppercase tracking-wider text-[#05080f] disabled:opacity-45"
              >
                Confirm · {confirmAction.cost.toLocaleString()} CR
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
