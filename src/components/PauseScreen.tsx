import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Save,
  FolderOpen,
  BookOpen,
  SlidersHorizontal,
  Home,
  Crosshair,
  Shield,
  Heart,
  ChevronRight,
  AlertTriangle,
} from 'lucide-react';
import { formatGraphicsQualityLabel, type GraphicsQuality } from '../game/graphics';
import { ARENA_THEMES, JETS, LEVELS, type HudSnapshot, type WeaponPattern } from '../game/types';
import { AudioMixerButton } from './AudioControls';

const WEAPON_LABELS: Record<WeaponPattern, string> = {
  twin: 'TWIN LASER',
  spread: 'SPREAD CANNON',
  stream: 'PULSE STREAM',
  plasma: 'PLASMA BOLT',
  seeker: 'SEEKER ARRAY',
};

const EXIT_DURATION_MS = 260;

export interface PauseScreenProps {
  hud: HudSnapshot;
  busy: boolean;
  graphicsQuality: GraphicsQuality;
  muted: boolean;
  musicVolume: number;
  sfxVolume: number;
  onToggleMute: () => void;
  onMusicVolumeChange: (v: number) => void;
  onSfxVolumeChange: (v: number) => void;
  onResumeGame: () => void;
  onSaveToSlot: (slotId: string) => void;
  onOpenSaveSlots: () => void;
  onOpenTutorials: () => void;
  onToggleGraphicsQuality: () => void;
  onReturnToTitle: () => void;
  onStartNewGame: (startLevel?: number) => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const PauseScreen: React.FC<PauseScreenProps> = ({
  hud,
  busy,
  graphicsQuality,
  muted,
  musicVolume,
  sfxVolume,
  onToggleMute,
  onMusicVolumeChange,
  onSfxVolumeChange,
  onResumeGame,
  onSaveToSlot,
  onOpenSaveSlots,
  onOpenTutorials,
  onToggleGraphicsQuality,
  onReturnToTitle,
  onStartNewGame,
}) => {
  const isCoopMatch = Boolean(hud.coop?.active);
  const [motionState, setMotionState] = useState<'entering' | 'open' | 'closing'>(() =>
    prefersReducedMotion() ? 'open' : 'entering'
  );
  const [confirmAbort, setConfirmAbort] = useState(false);

  const closingRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const resumeBtnRef = useRef<HTMLButtonElement | null>(null);
  const cancelAbortRef = useRef<HTMLButtonElement | null>(null);
  const abortBtnRef = useRef<HTMLButtonElement | null>(null);

  const levelChoices = useMemo(() => LEVELS.filter((_, i) => i % 2 === 0), []);
  const displayScore = isCoopMatch ? hud.coop?.teamScore ?? hud.score : hud.score;
  const maxHealth = Math.max(1, hud.maxHealth || 1);
  const maxShield = Math.max(1, hud.maxShield || 1);
  const healthPct = Math.max(0, Math.min(100, Math.round((hud.health / maxHealth) * 100)));
  const shieldPct = Math.max(0, Math.min(100, Math.round((hud.shield / maxShield) * 100)));
  const weaponLabel = WEAPON_LABELS[hud.weaponPattern] ?? 'TWIN LASER';
  const jetName = JETS[hud.jetId]?.name ?? 'VANGUARD';
  const envName = hud.arenaName || ARENA_THEMES[hud.sectorMode]?.name || 'UNKNOWN SECTOR';

  const qualityAccent =
    graphicsQuality === 'high'
      ? { text: 'text-emerald-300', border: 'border-emerald-400/50', bg: 'bg-emerald-500/12' }
      : graphicsQuality === 'auto'
      ? { text: 'text-sky-300', border: 'border-sky-400/50', bg: 'bg-sky-500/12' }
      : graphicsQuality === 'medium'
      ? { text: 'text-amber-300', border: 'border-amber-400/50', bg: 'bg-amber-500/12' }
      : { text: 'text-slate-300', border: 'border-slate-500/60', bg: 'bg-slate-500/10' };

  const hullBarClass =
    healthPct <= 30 ? 'bg-rose-500' : healthPct <= 60 ? 'bg-amber-400' : 'bg-emerald-400';
  const hullTextClass =
    healthPct <= 30 ? 'text-rose-300' : healthPct <= 60 ? 'text-amber-200' : 'text-emerald-200';

  const triggerResume = useCallback(() => {
    if (closingRef.current) return;
    if (prefersReducedMotion()) {
      onResumeGame();
      return;
    }
    closingRef.current = true;
    setConfirmAbort(false);
    setMotionState('closing');
    exitTimerRef.current = window.setTimeout(() => {
      onResumeGame();
    }, EXIT_DURATION_MS);
  }, [onResumeGame]);

  // Enter animation on next frame so initial off-screen transform paints first.
  useEffect(() => {
    if (prefersReducedMotion()) {
      setMotionState('open');
      return;
    }
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => {
        if (!closingRef.current) setMotionState('open');
      });
    });
    return () => {
      window.cancelAnimationFrame(outer);
      if (inner) window.cancelAnimationFrame(inner);
    };
  }, []);

  // Auto-focus Resume button on mount (without scrolling viewport).
  useEffect(() => {
    const id = window.setTimeout(() => {
      resumeBtnRef.current?.focus({ preventScroll: true });
    }, 20);
    return () => window.clearTimeout(id);
  }, []);

  // Cleanup exit timer if unmounted mid-close.
  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  // Focus cancel button when abort confirmation opens.
  useEffect(() => {
    if (confirmAbort) {
      cancelAbortRef.current?.focus({ preventScroll: true });
    }
  }, [confirmAbort]);

  // Intercept Esc/P in capture phase so resume plays the reverse animation,
  // and support ArrowUp/ArrowDown keyboard navigation across pause buttons.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (target instanceof HTMLSelectElement) {
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          target.blur();
          triggerResume();
        }
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === 'Escape' && confirmAbort) {
          setConfirmAbort(false);
          window.setTimeout(() => abortBtnRef.current?.focus({ preventScroll: true }), 10);
          return;
        }
        triggerResume();
        return;
      }

      if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
        const container = panelRef.current;
        if (!container) return;
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), select:not([disabled])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;

        e.preventDefault();
        const activeIdx = focusables.indexOf(document.activeElement as HTMLElement);
        const dir = e.code === 'ArrowDown' ? 1 : -1;
        const nextIdx =
          activeIdx === -1
            ? dir > 0
              ? 0
              : focusables.length - 1
            : (activeIdx + dir + focusables.length) % focusables.length;
        focusables[nextIdx].focus({ preventScroll: true });
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [confirmAbort, triggerResume]);

  const handleCancelAbort = () => {
    setConfirmAbort(false);
    window.setTimeout(() => abortBtnRef.current?.focus({ preventScroll: true }), 10);
  };

  // Button stagger counts (all entering within 300ms, reversing on exit)
  const itemIndices = isCoopMatch
    ? { resume: 0, tutorials: 1, graphics: 2, abort: 3 }
    : { resume: 0, save: 1, slots: 2, tutorials: 3, graphics: 4, testing: 5, abort: 6 };
  const totalItems = isCoopMatch ? 4 : 7;

  const staggerStyle = (index: number): React.CSSProperties =>
    ({
      '--enter-delay': `${index * 20}ms`,
      '--exit-delay': `${(totalItems - 1 - index) * 12}ms`,
    }) as React.CSSProperties;

  return (
    <div
      className="pause-console-root fixed inset-0 z-20 font-mono select-none"
      data-state={motionState}
      role="dialog"
      aria-modal="true"
      aria-label="Pause Menu"
    >
      {/* Dimmed + blurred backdrop (only opacity animates) */}
      <div
        className="pause-console-backdrop fixed inset-0 bg-[#02060d]/68 backdrop-blur-md"
        aria-hidden="true"
        onClick={triggerResume}
      />

      {/* Responsive layout shell: single column on portrait phone, two columns on md+ and phone landscape */}
      <div className="pause-console-shell pause-scroll relative z-10 h-[100dvh] w-full flex flex-col md:flex-row md:items-stretch justify-between overflow-y-auto md:overflow-hidden">
        {/* LEFT: Slide-in console action rail */}
        <aside
          ref={panelRef}
          className="pause-console-panel pause-scroll relative order-2 md:order-1 w-full md:w-[370px] lg:w-[410px] shrink-0 flex-1 md:flex-none bg-[#040c16]/90 border-t md:border-t-0 md:border-r border-emerald-400/25 flex flex-col md:h-full md:overflow-y-auto"
        >
          {/* Accent edge bar */}
          <div
            className="pause-accent-bar hidden md:block absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-emerald-400 via-emerald-400/60 to-transparent pointer-events-none"
            aria-hidden="true"
          />

          {/* Header */}
          <div className="pause-console-item pause-header mb-2.5 md:mb-6" style={staggerStyle(0)}>
            <div className="pause-header-row flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-[3px] shrink-0" aria-hidden="true">
                  <span className="w-[3px] h-3.5 bg-emerald-400 rounded-[1px]" />
                  <span className="w-[3px] h-3.5 bg-emerald-400/65 rounded-[1px]" />
                </span>
                <span className="text-[10px] md:text-[11px] font-bold tracking-[0.24em] md:tracking-[0.28em] text-emerald-300 uppercase">
                  {isCoopMatch ? `2P Live · ${hud.coop?.roomCode}` : 'Paused'}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <AudioMixerButton
                  variant="pause"
                  muted={muted}
                  musicVolume={musicVolume}
                  sfxVolume={sfxVolume}
                  onToggleMute={onToggleMute}
                  onMusicVolumeChange={onMusicVolumeChange}
                  onSfxVolumeChange={onSfxVolumeChange}
                />
                <span className="pause-esc-hint hidden md:inline-flex items-center px-1.5 py-0.5 border border-slate-600/80 bg-slate-900/70 text-[9px] font-bold tracking-[0.14em] text-slate-300 rounded-[2px]">
                  ESC
                </span>
              </div>
            </div>

            <h2 className="pause-title mt-1 md:mt-1.5 text-xl md:text-[30px] font-extrabold tracking-[0.06em] text-white uppercase leading-none">
              {isCoopMatch ? 'Control Hold' : 'Flight Hold'}
            </h2>
            {isCoopMatch && (
              <p className="mt-1 text-[10px] md:text-[11px] text-sky-300/90 leading-snug">
                Arena stays live while your wingmate continues flying.
              </p>
            )}
          </div>

          {/* Primary Menu Buttons */}
          <nav className="pause-nav flex flex-col gap-1.5 md:gap-2.5" aria-label="Pause Menu Actions">
            {/* Resume — always full width, large highlighted top button */}
            <button
              ref={resumeBtnRef}
              type="button"
              onClick={triggerResume}
              style={{
                ...staggerStyle(itemIndices.resume),
                clipPath: 'polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%)',
              }}
              className="pause-console-item pause-btn-primary group w-full min-h-[46px] md:min-h-[58px] px-4 md:px-5 bg-emerald-400 hover:bg-emerald-300 active:bg-emerald-500 text-[#02100a] font-extrabold text-sm md:text-[15px] tracking-[0.18em] md:tracking-[0.2em] uppercase flex items-center justify-between transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#040c16]"
            >
              <span className="flex items-center gap-2.5 md:gap-3">
                <Play className="w-4 h-4 md:w-5 md:h-5 fill-current shrink-0" />
                <span>{isCoopMatch ? 'Resume Controls' : 'Resume'}</span>
              </span>
              <ChevronRight className="w-4 h-4 md:w-5 md:h-5 opacity-75 group-hover:translate-x-1 transition-transform shrink-0" />
            </button>

            {/* Secondary buttons — single column on portrait & desktop, 2-col grid on phone landscape */}
            <div className="pause-secondary-grid flex flex-col gap-1.5 md:gap-2.5">
              {/* Save Checkpoint */}
              {!isCoopMatch && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSaveToSlot('autosave')}
                  style={staggerStyle(itemIndices.save!)}
                  className="pause-console-item pause-btn-rail group w-full min-h-[44px] md:min-h-[46px] px-3.5 md:px-4 bg-white/[0.04] hover:bg-emerald-400/12 active:bg-emerald-400/20 border border-slate-700/75 hover:border-emerald-400/60 text-slate-100 hover:text-white font-bold text-xs tracking-[0.14em] md:tracking-[0.18em] uppercase rounded-[2px] flex items-center justify-between gap-2 disabled:opacity-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:border-emerald-400 focus-visible:bg-emerald-400/15"
                >
                  <span className="flex items-center gap-2 md:gap-3 min-w-0">
                    <Save className="w-4 h-4 text-emerald-300/90 shrink-0" />
                    <span className="leading-tight text-left">{busy ? 'Saving...' : 'Save Checkpoint'}</span>
                  </span>
                  <ChevronRight className="pause-btn-chevron w-3.5 h-3.5 text-slate-500 group-hover:text-emerald-300 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              )}

              {/* Save Slots */}
              {!isCoopMatch && (
                <button
                  type="button"
                  onClick={onOpenSaveSlots}
                  style={staggerStyle(itemIndices.slots!)}
                  className="pause-console-item pause-btn-rail group w-full min-h-[44px] md:min-h-[46px] px-3.5 md:px-4 bg-white/[0.04] hover:bg-emerald-400/12 active:bg-emerald-400/20 border border-slate-700/75 hover:border-emerald-400/60 text-slate-100 hover:text-white font-bold text-xs tracking-[0.14em] md:tracking-[0.18em] uppercase rounded-[2px] flex items-center justify-between gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:border-emerald-400 focus-visible:bg-emerald-400/15"
                >
                  <span className="flex items-center gap-2 md:gap-3 min-w-0">
                    <FolderOpen className="w-4 h-4 text-sky-300/90 shrink-0" />
                    <span className="leading-tight text-left">Save Slots</span>
                  </span>
                  <ChevronRight className="pause-btn-chevron w-3.5 h-3.5 text-slate-500 group-hover:text-emerald-300 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              )}

              {/* Tutorials */}
              <button
                type="button"
                onClick={onOpenTutorials}
                style={staggerStyle(itemIndices.tutorials)}
                className="pause-console-item pause-btn-rail group w-full min-h-[44px] md:min-h-[46px] px-3.5 md:px-4 bg-white/[0.04] hover:bg-sky-400/12 active:bg-sky-400/20 border border-slate-700/75 hover:border-sky-400/60 text-slate-100 hover:text-white font-bold text-xs tracking-[0.14em] md:tracking-[0.18em] uppercase rounded-[2px] flex items-center justify-between gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:border-sky-400 focus-visible:bg-sky-400/15"
              >
                <span className="flex items-center gap-2 md:gap-3 min-w-0">
                  <BookOpen className="w-4 h-4 text-sky-300/90 shrink-0" />
                  <span className="leading-tight text-left">Tutorials</span>
                </span>
                <ChevronRight className="pause-btn-chevron w-3.5 h-3.5 text-slate-500 group-hover:text-sky-300 group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>

              {/* Graphics */}
              <button
                type="button"
                onClick={onToggleGraphicsQuality}
                style={staggerStyle(itemIndices.graphics)}
                className="pause-console-item pause-btn-rail group w-full min-h-[44px] md:min-h-[46px] px-3.5 md:px-4 bg-white/[0.04] hover:bg-white/[0.08] active:bg-white/[0.12] border border-slate-700/75 hover:border-slate-500 text-slate-100 font-bold text-xs tracking-[0.14em] md:tracking-[0.18em] uppercase rounded-[2px] flex items-center justify-between gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:border-emerald-400 focus-visible:bg-white/[0.08]"
              >
                <span className="flex items-center gap-2 md:gap-3 min-w-0">
                  <SlidersHorizontal className={`w-4 h-4 shrink-0 ${qualityAccent.text}`} />
                  <span className="leading-tight text-left">Graphics</span>
                </span>
                <span
                  className={`pause-gfx-badge px-1.5 md:px-2 py-0.5 text-[9px] md:text-[10px] font-extrabold tracking-[0.1em] md:tracking-[0.14em] border rounded-[2px] shrink-0 ${qualityAccent.text} ${qualityAccent.border} ${qualityAccent.bg}`}
                >
                  {formatGraphicsQualityLabel(graphicsQuality)}
                </span>
              </button>
            </div>
          </nav>

          {/* Spacer pushes Testing & Abort to bottom when extra height is available */}
          <div className="pause-spacer flex-1 min-h-[6px] md:min-h-[12px]" />

          {/* Small section marked for testing (temporary level selector) */}
          {!isCoopMatch && (
            <div
              className="pause-console-item pause-testing-box mt-2 md:mt-3 mb-2 md:mb-3 px-2.5 py-1.5 md:px-3 md:py-2 bg-amber-500/[0.05] border border-dashed border-amber-400/35 rounded-[2px] flex items-center md:flex-col md:items-stretch gap-2 md:gap-1.5"
              style={staggerStyle(itemIndices.testing!)}
            >
              <span className="text-[9px] font-bold tracking-[0.18em] md:tracking-[0.22em] text-amber-300/85 uppercase shrink-0 whitespace-nowrap">
                <span className="pause-testing-short md:hidden">Testing</span>
                <span className="pause-testing-long hidden md:inline">Testing · Temp Level Select</span>
              </span>
              <select
                aria-label="Temporary level selector for testing"
                value={hud.wave % 2 === 0 ? hud.wave - 1 : hud.wave}
                onChange={(e) => {
                  const lvl = Number(e.target.value);
                  if (lvl >= 1 && lvl <= LEVELS.length) onStartNewGame(lvl);
                }}
                className="w-full min-w-0 min-h-[44px] md:min-h-[34px] bg-[#06101b] text-amber-100 text-[11px] font-semibold uppercase px-2 py-1 border border-amber-400/35 rounded-[2px] focus:outline-none focus:border-amber-300 cursor-pointer"
              >
                {levelChoices.map((cfg) => (
                  <option key={cfg.level} value={cfg.level} className="bg-[#06101b] text-slate-100">
                    L{cfg.level} · {ARENA_THEMES[cfg.arena].name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Separated bottom Abort section with inline confirmation */}
          <div
            className="pause-console-item pause-abort-wrap pt-2 md:pt-3 border-t border-slate-800/90"
            style={staggerStyle(itemIndices.abort)}
          >
            {confirmAbort ? (
              <div className="pause-confirm-box p-2.5 md:p-3 bg-rose-950/45 border border-rose-400/60 rounded-[2px] space-y-2">
                <div className="flex items-start gap-2 text-rose-100">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div className="text-[11px] leading-snug">
                    <div className="font-extrabold uppercase tracking-[0.14em] text-rose-200">
                      {isCoopMatch ? 'Leave 2P Match?' : 'Abort to Title?'}
                    </div>
                    <div className="text-rose-200/80 mt-0.5">
                      {isCoopMatch
                        ? 'You will disconnect from the active co-op room.'
                        : 'Unsaved progress from this run will be lost.'}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    ref={cancelAbortRef}
                    type="button"
                    onClick={handleCancelAbort}
                    className="min-h-[44px] px-3 bg-slate-900/90 hover:bg-slate-800 border border-slate-600 text-slate-100 font-bold text-[11px] tracking-[0.16em] uppercase rounded-[2px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:border-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={onReturnToTitle}
                    className="min-h-[44px] px-3 bg-rose-500 hover:bg-rose-400 active:bg-rose-600 text-[#120306] font-extrabold text-[11px] tracking-[0.16em] uppercase rounded-[2px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {isCoopMatch ? 'Leave' : 'Abort'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                ref={abortBtnRef}
                type="button"
                onClick={() => setConfirmAbort(true)}
                className="pause-btn-abort w-full min-h-[44px] px-4 bg-transparent hover:bg-rose-500/12 active:bg-rose-500/20 border border-slate-700/80 hover:border-rose-400/70 text-slate-300 hover:text-rose-200 font-bold text-xs tracking-[0.16em] md:tracking-[0.18em] uppercase rounded-[2px] flex items-center justify-center gap-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:border-rose-400 focus-visible:text-rose-100"
              >
                <Home className="w-4 h-4 shrink-0" />
                <span>{isCoopMatch ? 'Leave 2P Match' : 'Abort to Title'}</span>
              </button>
            )}
          </div>
        </aside>

        {/* RIGHT: Mission status card (TOP compact full-width on portrait phone) */}
        <section
          aria-label="Mission Status"
          className="pause-console-card-wrap order-1 md:order-2 shrink-0 md:flex-1 md:min-w-0 flex items-start md:items-center justify-center md:justify-end pointer-events-none"
        >
          <div
            className="pause-console-card w-full md:w-[340px] lg:w-[385px] bg-[#040c16]/80 border border-slate-600/55 p-3 sm:p-4 md:p-6 pointer-events-auto relative"
            style={{
              clipPath: 'polygon(0 0, 100% 0, 100% calc(100% - 16px), calc(100% - 16px) 100%, 0 100%)',
            }}
          >
            {/* Top corner accent */}
            <div
              className="absolute top-0 right-0 w-16 h-[2px] bg-emerald-400/80 pointer-events-none"
              aria-hidden="true"
            />
            <div
              className="absolute top-0 left-0 w-[2px] h-10 bg-emerald-400/70 pointer-events-none"
              aria-hidden="true"
            />

            {/* Header: Mission + wrapped Environment Name + Level */}
            <div className="pause-card-head flex items-start justify-between gap-3 pb-2 md:pb-3.5 border-b border-slate-700/70">
              <div className="min-w-0 flex-1">
                <div className="text-[9px] md:text-[10px] font-bold tracking-[0.24em] md:tracking-[0.26em] text-emerald-300/90 uppercase">
                  Mission Card
                </div>
                <div className="pause-env-name mt-0.5 text-[13px] sm:text-sm md:text-lg font-extrabold text-white uppercase tracking-[0.05em] leading-snug break-words">
                  {envName}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-[9px] tracking-[0.22em] text-slate-400 uppercase">Level</div>
                <div className="text-base md:text-xl font-extrabold text-emerald-300 tabular-nums leading-tight">
                  {String(hud.wave).padStart(2, '0')}
                  <span className="text-slate-500 text-xs font-bold">/{hud.totalLevels}</span>
                </div>
              </div>
            </div>

            {/* Score (+ compact Weapon inline on portrait phone, separate row on md+ & landscape) */}
            <div className="pause-card-score py-2 md:py-4 flex items-center justify-between gap-3 border-b border-slate-800/90">
              <div>
                <div className="text-[9px] md:text-[10px] font-bold tracking-[0.22em] text-slate-400 uppercase">
                  {isCoopMatch ? 'Team Score' : 'Score'}
                </div>
                <div className="pause-score-val text-lg sm:text-xl md:text-3xl font-extrabold text-white tabular-nums tracking-wider leading-tight">
                  {displayScore.toLocaleString()}
                </div>
              </div>

              {/* Compact Weapon readout shown inline only on portrait phone */}
              <div className="pause-weapon-inline md:hidden text-right min-w-0">
                <div className="text-[9px] font-bold tracking-[0.2em] text-slate-400 uppercase">
                  Weapon
                </div>
                <div className="flex items-center justify-end gap-1.5 mt-0.5">
                  <span className="text-[11px] font-extrabold text-amber-200 uppercase tracking-[0.06em] break-words leading-tight">
                    {weaponLabel}
                  </span>
                  <span className="inline-flex items-center px-1.5 py-0.5 bg-amber-400/12 border border-amber-400/45 text-amber-200 text-[9px] font-extrabold tracking-[0.1em] rounded-[2px] tabular-nums shrink-0">
                    LV.{hud.laserLevel}
                  </span>
                </div>
              </div>
            </div>

            {/* Hull & Shield gauges — 2-col compact on portrait phone, stacked on md+ & landscape */}
            <div className="pause-card-bars pt-2 md:pt-4 grid grid-cols-2 md:grid-cols-1 gap-3 md:gap-3.5">
              {/* Hull */}
              <div>
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.14em] md:tracking-[0.16em] mb-1">
                  <span className="flex items-center gap-1 md:gap-1.5 text-slate-300">
                    <Heart className={`w-3 h-3 md:w-3.5 md:h-3.5 shrink-0 ${hullTextClass}`} />
                    <span>Hull</span>
                  </span>
                  <span className={`tabular-nums ${hullTextClass}`}>
                    {Math.round(hud.health)}/{Math.round(maxHealth)}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-900/95 border border-slate-700/80 overflow-hidden">
                  <div className={`h-full ${hullBarClass}`} style={{ width: `${healthPct}%` }} />
                </div>
              </div>

              {/* Shield */}
              <div>
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.14em] md:tracking-[0.16em] mb-1">
                  <span className="flex items-center gap-1 md:gap-1.5 text-slate-300">
                    <Shield className="w-3 h-3 md:w-3.5 md:h-3.5 text-sky-300 shrink-0" />
                    <span>Shield</span>
                  </span>
                  <span className="tabular-nums text-sky-200">
                    {Math.round(hud.shield)}/{Math.round(maxShield)}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-900/95 border border-slate-700/80 overflow-hidden">
                  <div className="h-full bg-sky-400" style={{ width: `${shieldPct}%` }} />
                </div>
              </div>
            </div>

            {/* Current Weapon — full row on desktop, tablet & phone landscape */}
            <div className="pause-weapon-full hidden md:flex mt-3 md:mt-4 pt-2.5 md:pt-3.5 border-t border-slate-800/90 items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Crosshair className="w-4 h-4 text-amber-300 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[9px] font-bold tracking-[0.2em] text-slate-400 uppercase leading-none">
                    Weapon
                  </div>
                  <div className="mt-0.5 text-xs md:text-sm font-extrabold text-amber-200 uppercase tracking-[0.08em] break-words leading-snug">
                    {weaponLabel}
                  </div>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <span className="inline-flex items-center px-2 py-0.5 bg-amber-400/12 border border-amber-400/45 text-amber-200 text-[10px] font-extrabold tracking-[0.14em] rounded-[2px] tabular-nums">
                  LV.{hud.laserLevel}
                </span>
                <div className="mt-0.5 text-[9px] text-slate-400 tracking-[0.16em] uppercase">
                  {jetName}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
