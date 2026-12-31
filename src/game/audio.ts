import type { FragmentKind, JetId } from './types';

export type SoundKey =
  | 'menu_music'
  | 'game_music'
  | 'boss_music'
  | 'laser'
  | 'missile'
  | 'explosion'
  | 'hit';

export type MusicTrack = 'none' | 'menu' | 'game' | 'boss';

const SOUND_URLS: Record<SoundKey, string> = {
  menu_music: '/assets/aistudio/menu_music_b8e2ae9d.mp3',
  game_music: '/assets/aistudio/game_music_f99d7bf5.mp3',
  boss_music: '/assets/aistudio/boss_music_b1658ba5.mp3',
  laser: '/assets/aistudio/laser_f4ebfc60.mp3',
  missile: '/assets/aistudio/missile_02358b67.mp3',
  explosion: '/assets/aistudio/explosion_9882f4ba.mp3',
  hit: '/assets/aistudio/hit_b2717f51.mp3',
};

const STORAGE_MUSIC_VOL = 'vanguard_music_vol';
const STORAGE_SFX_VOL = 'vanguard_sfx_vol';
const STORAGE_MUTED = 'vanguard_muted';

const MUSIC_BASE_GAIN = 0.52;
const SFX_BASE_GAIN = 0.72;
const PAUSE_DUCK_FACTOR = 0.3;

interface ActiveMusicVoice {
  track: Exclude<MusicTrack, 'none'>;
  source: AudioBufferSourceNode;
  gain: GainNode;
  stopTimer: number | null;
}

interface LoopBounds {
  start: number;
  end: number;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.max(0, Math.min(1, v));
}

function loadStoredNumber(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clamp01(parsed) : fallback;
  } catch {
    return fallback;
  }
}

function loadStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === '1' || raw === 'true';
  } catch {
    return fallback;
  }
}

function saveStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private mode failures
  }
}

/**
 * Scan near the start/end of decoded MP3 music buffers to trim encoder padding
 * silence so Web Audio sample-accurate loops wrap seamlessly with no gap or click.
 */
function detectLoopBounds(buffer: AudioBuffer): LoopBounds {
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const len = buffer.length;
  const sr = buffer.sampleRate;
  const threshold = 0.0025;
  const maxTrimSamples = Math.min(Math.floor(sr * 0.25), Math.floor(len * 0.05));

  let startSample = 0;
  for (let i = 0; i < maxTrimSamples; i++) {
    const amp = ch1 ? Math.max(Math.abs(ch0[i]), Math.abs(ch1[i])) : Math.abs(ch0[i]);
    if (amp > threshold) {
      startSample = i;
      break;
    }
  }

  let endSample = len;
  for (let i = len - 1; i > len - maxTrimSamples; i--) {
    const amp = ch1 ? Math.max(Math.abs(ch0[i]), Math.abs(ch1[i])) : Math.abs(ch0[i]);
    if (amp > threshold) {
      endSample = Math.min(len, i + 1);
      break;
    }
  }

  if (endSample - startSample < sr * 0.5) {
    return { start: 0, end: buffer.duration };
  }
  return { start: startSample / sr, end: endSample / sr };
}

/**
 * Hybrid Web Audio engine:
 * - Sample-accurate looping MP3 music with smooth crossfades and pause ducking.
 * - Cached MP3 SFX for laser, missile, explosion, and player hit with overlap limits
 *   and pitch variation (automatic synth fallback if any file fails to load).
 * - Preserves procedural Web Audio SFX for engine/boost, pickups, warnings, abilities, etc.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBusGain: GainNode | null = null;
  private sfxBusGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = loadStoredBool(STORAGE_MUTED, false);
  private musicVolume = loadStoredNumber(STORAGE_MUSIC_VOL, 0.65);
  private sfxVolume = loadStoredNumber(STORAGE_SFX_VOL, 0.85);
  private musicPaused = false;

  private desiredTrack: MusicTrack = 'menu';
  private activeMusic: ActiveMusicVoice | null = null;
  private fadingMusic: ActiveMusicVoice | null = null;
  private musicSwitchSeq = 0;

  private buffers = new Map<SoundKey, AudioBuffer>();
  private loopBounds = new Map<SoundKey, LoopBounds>();
  private loading = new Map<SoundKey, Promise<AudioBuffer | null>>();
  private failed = new Set<SoundKey>();
  private preloadStarted = false;

  // Voice overlap caps & minimum spacing per sample-based SFX
  private activeSfxCounts = new Map<'laser' | 'missile' | 'explosion' | 'hit', number>();
  private lastLaserTime = 0;
  private lastMissileTime = 0;
  private lastExplosionTime = 0;
  private lastHitTime = 0;
  private lastWarningTime = 0;
  private unlockedOnce = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public getMusicVolume(): number {
    return this.musicVolume;
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public getFailedSounds(): SoundKey[] {
    return Array.from(this.failed);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    saveStored(STORAGE_MUTED, muted ? '1' : '0');
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1.0, this.ctx.currentTime, 0.025);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setMusicVolume(volume: number): void {
    this.musicVolume = clamp01(volume);
    saveStored(STORAGE_MUSIC_VOL, this.musicVolume.toFixed(2));
    this.applyMusicBusGain(0.03);
  }

  public setSfxVolume(volume: number): void {
    this.sfxVolume = clamp01(volume);
    saveStored(STORAGE_SFX_VOL, this.sfxVolume.toFixed(2));
    if (this.sfxBusGain && this.ctx) {
      this.sfxBusGain.gain.setTargetAtTime(this.sfxVolume * SFX_BASE_GAIN, this.ctx.currentTime, 0.03);
    }
  }

  private applyMusicBusGain(timeConstant = 0.08): void {
    if (!this.musicBusGain || !this.ctx) return;
    const target = this.musicVolume * MUSIC_BASE_GAIN * (this.musicPaused ? PAUSE_DUCK_FACTOR : 1.0);
    this.musicBusGain.gain.setTargetAtTime(target, this.ctx.currentTime, timeConstant);
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 1.0;
      this.masterGain.connect(this.ctx.destination);

      this.musicBusGain = this.ctx.createGain();
      this.musicBusGain.gain.value =
        this.musicVolume * MUSIC_BASE_GAIN * (this.musicPaused ? PAUSE_DUCK_FACTOR : 1.0);
      this.musicBusGain.connect(this.masterGain);

      this.sfxBusGain = this.ctx.createGain();
      this.sfxBusGain.gain.value = this.sfxVolume * SFX_BASE_GAIN;
      this.sfxBusGain.connect(this.masterGain);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    // Play a 1-sample silent buffer once so iOS Safari fully unlocks Web Audio output
    if (!this.unlockedOnce && this.ctx) {
      this.unlockedOnce = true;
      try {
        const silent = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch {
        // Non-fatal
      }
    }

    if (!this.preloadStarted) {
      this.preloadStarted = true;
      // Load small SFX and active music first, then remaining music tracks
      const order: SoundKey[] = [
        'laser',
        'hit',
        'missile',
        'explosion',
        this.trackToKey(this.desiredTrack) ?? 'menu_music',
        'menu_music',
        'game_music',
        'boss_music',
      ];
      const seen = new Set<SoundKey>();
      for (const k of order) {
        if (seen.has(k)) continue;
        seen.add(k);
        void this.loadSound(k);
      }
    }

    // Ensure desired music track starts if nothing is playing yet
    if (this.desiredTrack !== 'none' && (!this.activeMusic || this.activeMusic.track !== this.desiredTrack)) {
      this.transitionToMusic(this.desiredTrack, 0.45);
    }
  }

  private trackToKey(track: MusicTrack): SoundKey | null {
    if (track === 'menu') return 'menu_music';
    if (track === 'game') return 'game_music';
    if (track === 'boss') return 'boss_music';
    return null;
  }

  private loadSound(key: SoundKey): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(key);
    if (cached) return Promise.resolve(cached);
    if (this.failed.has(key)) return Promise.resolve(null);
    const existing = this.loading.get(key);
    if (existing) return existing;
    if (!this.ctx) return Promise.resolve(null);

    const url = SOUND_URLS[key];
    const ctx = this.ctx;
    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(url, { cache: 'force-cache' });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const arrayBuf = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrayBuf);
        if (this.ctx !== ctx) return null;
        this.buffers.set(key, decoded);
        if (key === 'menu_music' || key === 'game_music' || key === 'boss_music') {
          this.loopBounds.set(key, detectLoopBounds(decoded));
        }
        return decoded;
      } catch (err) {
        this.failed.add(key);
        console.warn(`[AudioEngine] Failed to load "${key}" (${url}):`, err);
        return null;
      } finally {
        this.loading.delete(key);
      }
    })();

    this.loading.set(key, promise);
    return promise;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private stopVoiceImmediately(voice: ActiveMusicVoice | null): void {
    if (!voice) return;
    if (voice.stopTimer !== null) {
      window.clearTimeout(voice.stopTimer);
      voice.stopTimer = null;
    }
    try {
      voice.source.stop();
    } catch {
      // Already stopped
    }
    try {
      voice.source.disconnect();
      voice.gain.disconnect();
    } catch {
      // Ignore
    }
  }

  /**
   * Single authority for music state called from the game loop.
   * Safe to call every frame: early-returns immediately when nothing changed.
   */
  public updateMusicState(track: MusicTrack, paused: boolean): void {
    if (this.musicPaused !== paused) {
      this.musicPaused = paused;
      this.applyMusicBusGain(paused ? 0.1 : 0.14);
    }

    if (this.desiredTrack === track) return;
    const prev = this.desiredTrack;
    this.desiredTrack = track;

    if (!this.ctx) return;
    const isBossSwap = (prev === 'game' && track === 'boss') || (prev === 'boss' && track === 'game');
    const fadeSec = isBossSwap ? 1.25 : 0.7;
    this.transitionToMusic(track, fadeSec);
  }

  private transitionToMusic(track: MusicTrack, fadeSec: number): void {
    const seq = ++this.musicSwitchSeq;

    if (track === 'none') {
      if (this.fadingMusic) {
        this.stopVoiceImmediately(this.fadingMusic);
        this.fadingMusic = null;
      }
      if (this.activeMusic) {
        this.fadeOutAndRetire(this.activeMusic, Math.min(0.4, fadeSec));
        this.activeMusic = null;
      }
      return;
    }

    if (this.activeMusic?.track === track) return;

    const key = this.trackToKey(track);
    if (!key || !this.ctx || !this.musicBusGain) return;

    const startWithBuffer = (buffer: AudioBuffer | null) => {
      if (seq !== this.musicSwitchSeq || !this.ctx || !this.musicBusGain) return;
      if (!buffer) return;
      if (this.activeMusic?.track === track) return;

      // Guarantee at most one outgoing crossfade voice at any time
      if (this.fadingMusic) {
        this.stopVoiceImmediately(this.fadingMusic);
        this.fadingMusic = null;
      }

      const outgoing = this.activeMusic;
      if (outgoing) {
        this.fadeOutAndRetire(outgoing, fadeSec);
      }

      const now = this.ctx.currentTime;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const bounds = this.loopBounds.get(key);
      if (bounds) {
        source.loopStart = bounds.start;
        source.loopEnd = bounds.end;
      }

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(1.0, now + fadeSec);

      source.connect(gain);
      gain.connect(this.musicBusGain);
      source.start(now, bounds ? bounds.start : 0);

      this.activeMusic = {
        track,
        source,
        gain,
        stopTimer: null,
      };
    };

    const cached = this.buffers.get(key);
    if (cached) {
      startWithBuffer(cached);
    } else {
      void this.loadSound(key).then(startWithBuffer);
    }
  }

  private fadeOutAndRetire(voice: ActiveMusicVoice, fadeSec: number): void {
    if (!this.ctx) {
      this.stopVoiceImmediately(voice);
      return;
    }
    if (voice.stopTimer !== null) {
      window.clearTimeout(voice.stopTimer);
      voice.stopTimer = null;
    }

    const now = this.ctx.currentTime;
    try {
      voice.gain.gain.cancelScheduledValues(now);
      const currentVal = Math.max(0.0001, voice.gain.gain.value);
      voice.gain.gain.setValueAtTime(currentVal, now);
      voice.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
    } catch {
      // Ignore scheduling errors
    }

    this.fadingMusic = voice;
    voice.stopTimer = window.setTimeout(() => {
      if (this.fadingMusic === voice) {
        this.fadingMusic = null;
      }
      this.stopVoiceImmediately(voice);
    }, Math.ceil(fadeSec * 1000) + 80);
  }

  private playBufferedSfx(
    key: 'laser' | 'missile' | 'explosion' | 'hit',
    gainVal: number,
    playbackRate: number,
    maxConcurrent: number,
    bypassCap = false
  ): boolean {
    if (!this.ctx || !this.sfxBusGain) return false;
    const buffer = this.buffers.get(key);
    if (!buffer) return false;

    const current = this.activeSfxCounts.get(key) ?? 0;
    if (!bypassCap && current >= maxConcurrent) return true; // Intentionally capped

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = playbackRate;

    const g = this.ctx.createGain();
    g.gain.value = gainVal;

    src.connect(g);
    g.connect(this.sfxBusGain);

    this.activeSfxCounts.set(key, current + 1);
    src.onended = () => {
      const next = Math.max(0, (this.activeSfxCounts.get(key) ?? 1) - 1);
      this.activeSfxCounts.set(key, next);
      try {
        src.disconnect();
        g.disconnect();
      } catch {
        // Ignore
      }
    };

    try {
      src.start(this.ctx.currentTime);
    } catch {
      this.activeSfxCounts.set(key, current);
      return false;
    }
    return true;
  }

  public playLaser(overdrive: boolean): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastLaserTime < 0.075) return;
    this.lastLaserTime = now;

    const pitch = 0.92 + Math.random() * 0.16;
    const gain = overdrive ? 0.2 : 0.15;
    if (this.playBufferedSfx('laser', gain, pitch, 3)) return;

    // Fallback synth if laser.mp3 is still loading or failed
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = overdrive ? 'sawtooth' : 'triangle';
    const startFreq = (overdrive ? 920 : 720) * pitch;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.08);
    g.gain.setValueAtTime(overdrive ? 0.14 : 0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g);
    g.connect(this.sfxBusGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playMissileBarrage(): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastMissileTime < 0.12) return;
    this.lastMissileTime = now;

    const pitch = 0.95 + Math.random() * 0.1;
    if (this.playBufferedSfx('missile', 0.56, pitch, 2)) return;

    for (let i = 0; i < 4; i++) {
      const t = now + i * 0.045;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520 + i * 70, t);
      osc.frequency.exponentialRampToValueAtTime(1280, t + 0.14);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.sfxBusGain);
      osc.start(t);
      osc.stop(t + 0.17);
    }
  }

  public playExplosion(weight: 'small' | 'medium' | 'boss'): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    if (weight !== 'boss' && now - this.lastExplosionTime < 0.055) return;
    this.lastExplosionTime = now;

    const gain = weight === 'boss' ? 0.85 : weight === 'medium' ? 0.56 : 0.36;
    const pitch =
      weight === 'boss'
        ? 0.78 + Math.random() * 0.08
        : weight === 'medium'
        ? 0.94 + Math.random() * 0.12
        : 1.12 + Math.random() * 0.14;
    if (this.playBufferedSfx('explosion', gain, pitch, 3, weight === 'boss')) return;

    if (!this.noiseBuffer) return;
    const duration = weight === 'boss' ? 0.85 : weight === 'medium' ? 0.45 : 0.28;
    const volume = weight === 'boss' ? 0.5 : weight === 'medium' ? 0.32 : 0.2;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(weight === 'boss' ? 950 : 1400, now);
    filter.frequency.exponentialRampToValueAtTime(95, now + duration);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxBusGain);
    src.start(now);
    src.stop(now + duration);

    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(weight === 'boss' ? 110 : 145, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + duration * 0.85);
    subGain.gain.setValueAtTime(volume * 0.8, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + duration * 0.85);
    sub.connect(subGain);
    subGain.connect(this.sfxBusGain);
    sub.start(now);
    sub.stop(now + duration);
  }

  public playPlayerHit(shielded: boolean): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHitTime < 0.09) return;
    this.lastHitTime = now;

    const gain = shielded ? 0.42 : 0.64;
    const pitch = shielded ? 1.12 + Math.random() * 0.08 : 0.86 + Math.random() * 0.09;
    if (this.playBufferedSfx('hit', gain, pitch, 2)) return;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = shielded ? 'sawtooth' : 'square';
    osc.frequency.setValueAtTime(shielded ? 420 : 180, now);
    osc.frequency.exponentialRampToValueAtTime(shielded ? 130 : 52, now + 0.22);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.sfxBusGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  // ─── Preserved procedural SFX (routed through sfxBusGain) ──────────────────

  public playSpecialAbility(jetId: JetId): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const ctx = this.ctx;
    const bus = this.sfxBusGain;
    const now = ctx.currentTime;

    const addTone = (
      type: OscillatorType,
      fStart: number,
      fEnd: number,
      delay: number,
      dur: number,
      vol: number
    ) => {
      const t = now + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(30, fStart), t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, fEnd), t + dur);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    };

    const addNoiseSweep = (fStart: number, fEnd: number, delay: number, dur: number, vol: number) => {
      if (!this.noiseBuffer) return;
      const t = now + delay;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.Q.setValueAtTime(2.0, t);
      flt.frequency.setValueAtTime(fStart, t);
      flt.frequency.exponentialRampToValueAtTime(Math.max(80, fEnd), t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(bus);
      src.start(t);
      src.stop(t + dur + 0.02);
    };

    switch (jetId) {
      case 'vanguard': // SUPERNOVA: blazing harmonic swell + 6 laser sweep crackle
        addTone('sawtooth', 110, 660, 0, 0.55, 0.2);
        addTone('triangle', 220, 1320, 0.06, 0.65, 0.16);
        addTone('sine', 880, 1760, 0.12, 0.7, 0.14);
        addNoiseSweep(2400, 380, 0.08, 0.9, 0.18);
        break;
      case 'phantom': // SHADOW ARMY: ghostly shimmering phase split + eerie low drop
        addTone('sine', 960, 190, 0, 0.6, 0.2);
        addTone('triangle', 1280, 320, 0.07, 0.55, 0.14);
        addTone('triangle', 1520, 420, 0.14, 0.5, 0.12);
        addTone('sine', 180, 65, 0, 0.7, 0.22);
        addNoiseSweep(3200, 600, 0, 0.45, 0.12);
        break;
      case 'valkyrie': // ORBITAL STRIKE: siren lock + sky cannon booms
        addTone('sawtooth', 440, 880, 0, 0.18, 0.14);
        addTone('sawtooth', 440, 880, 0.18, 0.18, 0.14);
        addTone('sine', 160, 38, 0.3, 0.55, 0.28);
        addTone('sine', 140, 36, 0.52, 0.55, 0.24);
        addNoiseSweep(900, 140, 0.3, 0.9, 0.26);
        break;
      case 'chrono': // TIME STOP: iconic downward clock-warp bass drop + frozen chime
        addTone('sawtooth', 1080, 55, 0, 0.75, 0.22);
        addTone('sine', 540, 36, 0.05, 0.95, 0.3);
        addTone('triangle', 1568, 1550, 0.28, 0.5, 0.1);
        addTone('triangle', 1175, 1160, 0.42, 0.55, 0.08);
        addNoiseSweep(4000, 120, 0, 0.65, 0.16);
        break;
      case 'cyber_kitsune': // NINE-TAIL FURY: crisp ascending foxfire slashes
        addTone('sawtooth', 520, 1880, 0, 0.22, 0.16);
        addTone('sawtooth', 780, 2240, 0.12, 0.22, 0.15);
        addTone('sawtooth', 1040, 2600, 0.24, 0.24, 0.14);
        addTone('triangle', 330, 660, 0, 0.45, 0.16);
        addNoiseSweep(1600, 3800, 0.05, 0.4, 0.16);
        break;
      case 'ronin_x': // PLANET BREAKER: turbine charge -> deafening railgun roar
        addTone('sine', 95, 620, 0, 0.36, 0.2);
        addTone('sawtooth', 190, 980, 0.04, 0.32, 0.16);
        addTone('square', 110, 42, 0.36, 0.85, 0.24);
        addTone('sine', 85, 32, 0.36, 0.95, 0.32);
        addNoiseSweep(3400, 260, 0.36, 0.95, 0.28);
        break;
      case 'netrunner': // MIND HACK: rapid digital glitch arpeggio + sub pulse
        [680, 1120, 520, 1340, 880, 1560].forEach((f, idx) => {
          addTone('square', f, f * 0.72, idx * 0.055, 0.1, 0.11);
        });
        addTone('sine', 240, 90, 0.15, 0.55, 0.2);
        addNoiseSweep(2800, 900, 0, 0.45, 0.1);
        break;
      case 'shogun_mk9': // DRAGON WRATH: deep taiko drum + majestic dragon roar chord
        addTone('sine', 135, 42, 0, 0.55, 0.32);
        addTone('triangle', 220, 330, 0.08, 0.75, 0.18);
        addTone('sawtooth', 330, 440, 0.12, 0.8, 0.14);
        addTone('sine', 660, 990, 0.18, 0.85, 0.12);
        addNoiseSweep(650, 2800, 0.08, 0.65, 0.18);
        break;
    }
  }

  public playHitConfirm(): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.045);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.sfxBusGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playBarrelRoll(): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(1600, now + 0.16);
    filter.frequency.exponentialRampToValueAtTime(360, now + 0.36);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.26, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBusGain);
    src.start(now);
    src.stop(now + 0.4);
  }

  public playPowerUp(kind: FragmentKind): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    const notes =
      kind === 'spread' || kind === 'stream' || kind === 'plasma' || kind === 'seeker'
        ? [523.25, 659.25, 783.99, 1046.5]
        : [440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxBusGain) return;
      const t = now + idx * 0.05;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.sfxBusGain);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  public playWaveClear(): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    const notes = [392.0, 493.88, 587.33, 783.99];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.sfxBusGain) return;
      const t = now + i * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2200;

      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxBusGain);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  public playAfterburner(): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.38);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.72);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(600, now);
    filter.frequency.exponentialRampToValueAtTime(2800, now + 0.35);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBusGain);
    osc.start(now);
    osc.stop(now + 0.78);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(450, now);
      bp.frequency.exponentialRampToValueAtTime(2200, now + 0.45);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.24, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      src.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.sfxBusGain);
      src.start(now);
      src.stop(now + 0.68);
    }
  }

  public playShieldPulse(): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    [330, 495, 660, 990].forEach((freq, i) => {
      if (!this.ctx || !this.sfxBusGain) return;
      const t = now + i * 0.03;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.45, t + 0.3);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain);
      gain.connect(this.sfxBusGain);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playEnemyWarning(): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastWarningTime < 0.35) return;
    this.lastWarningTime = now;

    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(i === 0 ? 880 : 1175, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.connect(gain);
      gain.connect(this.sfxBusGain);
      osc.start(t);
      osc.stop(t + 0.09);
    }
  }

  public playAreaBeam(): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.38);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(gain);
    gain.connect(this.sfxBusGain);
    osc.start(now);
    osc.stop(now + 0.42);
  }

  public playFeverStart(): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880, 1108.73];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.sfxBusGain) return;
      const t = now + i * 0.04;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.18, t + 0.19);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 3200;
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxBusGain);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  public playGoldenDroneAlert(): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    [987.77, 1318.51, 1760].forEach((freq, i) => {
      if (!this.ctx || !this.sfxBusGain) return;
      const t = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.sfxBusGain);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  public playGoldenDroneDrop(): void {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || !this.sfxBusGain) return;
    const now = this.ctx.currentTime;
    [659.25, 880, 1174.66, 1567.98].forEach((freq, i) => {
      if (!this.ctx || !this.sfxBusGain) return;
      const t = now + i * 0.05;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(this.sfxBusGain);
      osc.start(t);
      osc.stop(t + 0.25);
    });
  }

  public dispose(): void {
    this.musicSwitchSeq++;
    this.stopVoiceImmediately(this.activeMusic);
    this.stopVoiceImmediately(this.fadingMusic);
    this.activeMusic = null;
    this.fadingMusic = null;
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.musicBusGain = null;
    this.sfxBusGain = null;
  }
}
