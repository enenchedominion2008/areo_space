import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, SlidersHorizontal, Music, Zap } from 'lucide-react';

export interface AudioControlValues {
  muted: boolean;
  musicVolume: number;
  sfxVolume: number;
  onToggleMute: () => void;
  onMusicVolumeChange: (v: number) => void;
  onSfxVolumeChange: (v: number) => void;
}

interface AudioMixerButtonProps extends AudioControlValues {
  /** Render compact HUD button pair (Mute + Mixer popover) or labeled title pill */
  variant?: 'hud' | 'title' | 'pause';
}

export const AudioMixerButton: React.FC<AudioMixerButtonProps> = ({
  muted,
  musicVolume,
  sfxVolume,
  onToggleMute,
  onMusicVolumeChange,
  onSfxVolumeChange,
  variant = 'hud',
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const musicPct = Math.round(musicVolume * 100);
  const sfxPct = Math.round(sfxVolume * 100);

  return (
    <div ref={wrapRef} className="relative inline-flex items-center gap-1 font-mono">
      <button
        type="button"
        onClick={onToggleMute}
        title={muted ? 'Unmute Audio' : 'Mute Audio'}
        aria-label={muted ? 'Unmute audio' : 'Mute audio'}
        className={
          variant === 'title'
            ? 'px-2.5 py-2 bg-[#040b14]/90 border border-slate-600/70 hover:border-emerald-400 text-slate-200 rounded-sm flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer'
            : variant === 'pause'
            ? 'min-h-[36px] min-w-[36px] px-2 bg-[#040b14]/90 border border-slate-600/70 hover:border-emerald-400/70 text-slate-200 rounded-[2px] flex items-center justify-center transition-colors cursor-pointer'
            : 'p-1.5 bg-[#040b14]/80 border border-slate-600/60 hover:border-emerald-400/60 text-slate-200 rounded-sm transition-colors cursor-pointer'
        }
      >
        {muted ? (
          <VolumeX className="w-3.5 h-3.5 text-rose-400 shrink-0" />
        ) : (
          <Volume2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
        )}
        {variant === 'title' && <span className="hidden sm:inline">{muted ? 'Muted' : 'Audio'}</span>}
      </button>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Music & Effects Volume"
        aria-label="Open audio volume sliders"
        aria-expanded={open}
        className={
          variant === 'title'
            ? `px-2 py-2 bg-[#040b14]/90 border rounded-sm flex items-center transition-colors cursor-pointer ${
                open ? 'border-emerald-400 text-emerald-200' : 'border-slate-600/70 hover:border-emerald-400 text-slate-300'
              }`
            : variant === 'pause'
            ? `min-h-[36px] px-2 bg-[#040b14]/90 border rounded-[2px] flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                open ? 'border-emerald-400 text-emerald-200' : 'border-slate-600/70 hover:border-emerald-400/70 text-slate-300'
              }`
            : `p-1.5 bg-[#040b14]/80 border rounded-sm transition-colors cursor-pointer ${
                open ? 'border-emerald-400 text-emerald-200' : 'border-slate-600/60 hover:border-emerald-400/60 text-slate-300'
              }`
        }
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
        {variant === 'pause' && <span>Vol</span>}
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-2 z-50 w-56 bg-[#040c16]/95 border border-emerald-400/45 p-3 rounded-[2px] shadow-[0_12px_32px_rgba(0,0,0,0.65)] space-y-3"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-300 border-b border-slate-800 pb-1.5">
            <span>Audio Levels</span>
            <button
              type="button"
              onClick={onToggleMute}
              className={`px-1.5 py-0.5 border rounded-[2px] text-[9px] font-bold uppercase tracking-wider cursor-pointer ${
                muted
                  ? 'border-rose-400/60 text-rose-300 bg-rose-500/10'
                  : 'border-emerald-400/50 text-emerald-200 bg-emerald-500/10'
              }`}
            >
              {muted ? 'Muted' : 'On'}
            </button>
          </div>

          {/* Music volume slider */}
          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider">
              <span className="flex items-center gap-1.5 text-slate-200 font-bold">
                <Music className="w-3 h-3 text-sky-300" />
                <span>Music</span>
              </span>
              <span className="text-sky-200 tabular-nums font-bold">{musicPct}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={musicPct}
              onChange={(e) => onMusicVolumeChange(Number(e.target.value) / 100)}
              className="w-full h-1.5 bg-slate-800 rounded-sm appearance-none cursor-pointer accent-sky-400"
            />
          </label>

          {/* Effects volume slider */}
          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider">
              <span className="flex items-center gap-1.5 text-slate-200 font-bold">
                <Zap className="w-3 h-3 text-amber-300" />
                <span>Effects</span>
              </span>
              <span className="text-amber-200 tabular-nums font-bold">{sfxPct}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={sfxPct}
              onChange={(e) => onSfxVolumeChange(Number(e.target.value) / 100)}
              className="w-full h-1.5 bg-slate-800 rounded-sm appearance-none cursor-pointer accent-amber-400"
            />
          </label>
        </div>
      )}
    </div>
  );
};
