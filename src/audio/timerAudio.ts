// Loud, unmistakable, music-friendly audio engine for both the Tabata
// (interval) timer and the 1h15m full practice session timer.
//
// Design goals:
// 1. Mix cleanly with other music apps (Spotify, Apple Music, YouTube Music,
//    Podcasts) — NEVER pause or hijack background audio!
//    - Uses `navigator.audioSession.type = 'ambient'` on iOS Safari (instead of
//      `'playback'`, which pauses other music apps).
//    - Uses pure Web Audio API short bursts (no HTMLAudioElement and no
//      continuous keep-alive oscillator, both of which grab exclusive OS media
//      audio focus on iOS and Android).
// 2. Loud & unmistakably distinct over music:
//    - Multi-harmonic PCM buffers in phone-speaker sweet-spot frequencies with
//      soft-clipping drive + DynamicsCompressorNode so cues cut right through
//      background music without clipping.
// 3. Consistent & drop-free across 60s silent intervals:
//    - Unlocks AudioContext synchronously inside user taps before any `await`.
//    - Automatically recovers suspended/interrupted AudioContexts on
//      visibility/focus/pageshow, via a silent state-check timer while running,
//      and right before playing every cue.

export type TimerCue =
  | 'prep'
  | 'countdown'
  | 'active'
  | 'passive'
  | 'complete'
  | 'quarter'
  | 'sessionEnd';

export type TimerSoundLevel = 'loud' | 'normal' | 'muted';

const SOUND_STORAGE_KEY = 'yogaJourney.timerSound.v1';
const SAMPLE_RATE = 44100;

interface ToneSpec {
  /** Base frequency in Hz. */
  freq: number;
  /** Start offset in seconds. */
  start: number;
  /** Duration in seconds. */
  dur: number;
  /** Relative amplitude (0..1). */
  amp: number;
  /** Harmonic multipliers and relative weights for rich, projecting timbre. */
  harmonics: [number, number][];
  /** Fast attack time in seconds. */
  attack?: number;
}

const CUE_SPECS: Record<TimerCue, ToneSpec[]> = {
  // Crisp, woody/percussive 3-2-1 pip — cuts cleanly through music/room noise.
  countdown: [
    {
      freq: 1046.5, // C6
      start: 0,
      dur: 0.12,
      amp: 0.92,
      harmonics: [
        [1, 1.0],
        [2, 0.55],
        [3, 0.25],
      ],
      attack: 0.004,
    },
  ],

  // Brisk ready chime when starting or entering Get Ready.
  prep: [
    {
      freq: 659.25, // E5
      start: 0,
      dur: 0.14,
      amp: 0.82,
      harmonics: [
        [1, 1.0],
        [2, 0.45],
        [3, 0.2],
      ],
      attack: 0.005,
    },
    {
      freq: 880, // A5
      start: 0.12,
      dur: 0.24,
      amp: 0.92,
      harmonics: [
        [1, 1.0],
        [2, 0.5],
        [3, 0.2],
      ],
      attack: 0.005,
    },
  ],

  // Unmistakable bright rising 2-tone GO / ENGAGE chime (A5 -> E6).
  active: [
    {
      freq: 880, // A5
      start: 0,
      dur: 0.17,
      amp: 0.96,
      harmonics: [
        [1, 1.0],
        [2, 0.65],
        [3, 0.32],
        [4, 0.14],
      ],
      attack: 0.004,
    },
    {
      freq: 1318.51, // E6
      start: 0.14,
      dur: 0.34,
      amp: 1.0,
      harmonics: [
        [1, 1.0],
        [2, 0.6],
        [3, 0.25],
      ],
      attack: 0.004,
    },
  ],

  // Distinct warm descending 2-tone RELEASE / REST bell (G5 -> C5).
  // Strong 2nd/3rd harmonics ensure small phone speakers project it loudly.
  passive: [
    {
      freq: 783.99, // G5
      start: 0,
      dur: 0.2,
      amp: 0.92,
      harmonics: [
        [1, 1.0],
        [2, 0.6],
        [3, 0.3],
      ],
      attack: 0.006,
    },
    {
      freq: 523.25, // C5
      start: 0.18,
      dur: 0.42,
      amp: 0.98,
      harmonics: [
        [1, 0.95],
        [2, 0.72],
        [3, 0.38],
        [4, 0.18],
      ],
      attack: 0.006,
    },
  ],

  // Celebratory 4-note ascending fanfare when a Tabata / interval workout completes.
  complete: [
    {
      freq: 523.25, // C5
      start: 0,
      dur: 0.16,
      amp: 0.88,
      harmonics: [
        [1, 1.0],
        [2, 0.55],
        [3, 0.25],
      ],
      attack: 0.005,
    },
    {
      freq: 659.25, // E5
      start: 0.13,
      dur: 0.16,
      amp: 0.9,
      harmonics: [
        [1, 1.0],
        [2, 0.55],
        [3, 0.25],
      ],
      attack: 0.005,
    },
    {
      freq: 783.99, // G5
      start: 0.26,
      dur: 0.18,
      amp: 0.94,
      harmonics: [
        [1, 1.0],
        [2, 0.55],
        [3, 0.25],
      ],
      attack: 0.005,
    },
    {
      freq: 1046.5, // C6
      start: 0.4,
      dur: 0.55,
      amp: 1.0,
      harmonics: [
        [1, 1.0],
        [2, 0.5],
        [3, 0.2],
      ],
      attack: 0.005,
    },
  ],

  // Clear resonant bell for the 15-minute full-practice milestones.
  quarter: [
    {
      freq: 659.25, // E5
      start: 0,
      dur: 0.95,
      amp: 0.78,
      harmonics: [
        [1, 1.0],
        [2, 0.45],
        [3, 0.18],
      ],
      attack: 0.012,
    },
  ],

  // Warm 3-note closing chord when the 1h15m full practice finishes.
  sessionEnd: [
    {
      freq: 783.99, // G5
      start: 0,
      dur: 0.9,
      amp: 0.85,
      harmonics: [
        [1, 1.0],
        [2, 0.45],
        [3, 0.18],
      ],
      attack: 0.012,
    },
    {
      freq: 659.25, // E5
      start: 0.38,
      dur: 0.95,
      amp: 0.88,
      harmonics: [
        [1, 1.0],
        [2, 0.45],
        [3, 0.18],
      ],
      attack: 0.012,
    },
    {
      freq: 523.25, // C5
      start: 0.76,
      dur: 1.4,
      amp: 0.92,
      harmonics: [
        [1, 1.0],
        [2, 0.5],
        [3, 0.22],
      ],
      attack: 0.015,
    },
  ],
};

const HAPTIC_PATTERNS: Partial<Record<TimerCue, number | number[]>> = {
  countdown: 35,
  prep: [60, 50, 60],
  active: [120, 60, 180],
  passive: [220, 70, 120],
  complete: [120, 60, 120, 60, 260],
  quarter: 120,
  sessionEnd: [180, 90, 260],
};

const LEVEL_GAIN: Record<TimerSoundLevel, number> = {
  loud: 1.0,
  normal: 0.55,
  muted: 0,
};

/**
 * Pure PCM synthesizer for a given timer cue. Produces peak-normalized,
 * soft-clipped mono samples in [-0.96, 0.96] for high perceived loudness
 * without harsh digital clipping.
 */
export function renderCueSamples(
  cue: TimerCue,
  sampleRate: number = SAMPLE_RATE,
): Float32Array {
  const tones = CUE_SPECS[cue];
  const totalDur =
    tones.reduce((max, t) => Math.max(max, t.start + t.dur), 0) + 0.04;
  const length = Math.max(1, Math.ceil(totalDur * sampleRate));
  const out = new Float32Array(length);

  for (const tone of tones) {
    const startIdx = Math.max(0, Math.floor(tone.start * sampleRate));
    const toneLen = Math.max(1, Math.floor(tone.dur * sampleRate));
    const attackSamples = Math.max(
      1,
      Math.floor((tone.attack ?? 0.006) * sampleRate),
    );
    const weightSum = tone.harmonics.reduce((sum, [, w]) => sum + w, 0) || 1;

    for (let i = 0; i < toneLen && startIdx + i < length; i++) {
      const t = i / sampleRate;
      const progress = i / toneLen;
      let env: number;
      if (i < attackSamples) {
        env = i / attackSamples;
      } else {
        const decayProgress =
          (i - attackSamples) / Math.max(1, toneLen - attackSamples);
        env = Math.pow(1 - decayProgress, 1.35);
      }

      let sample = 0;
      for (const [mult, weight] of tone.harmonics) {
        const harmonicFreq = tone.freq * mult;
        if (harmonicFreq >= sampleRate * 0.45) continue;
        const harmonicDecay =
          mult > 1 ? Math.pow(1 - progress, 0.35 * (mult - 1)) : 1;
        sample +=
          Math.sin(2 * Math.PI * harmonicFreq * t) * weight * harmonicDecay;
      }

      out[startIdx + i] += (sample / weightSum) * tone.amp * env;
    }
  }

  // Soft saturation + peak normalization so phone speakers stay loud & clean.
  let peak = 0;
  for (let i = 0; i < length; i++) {
    const driven = Math.tanh(out[i] * 1.45);
    out[i] = driven;
    const abs = Math.abs(driven);
    if (abs > peak) peak = abs;
  }

  if (peak > 0.0001) {
    const scale = 0.96 / peak;
    for (let i = 0; i < length; i++) {
      out[i] *= scale;
    }
  }

  return out;
}

function loadSoundLevel(): TimerSoundLevel {
  try {
    const raw = localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === 'loud' || raw === 'normal' || raw === 'muted') return raw;
  } catch {
    // ignore
  }
  return 'loud';
}

type Listener = (level: TimerSoundLevel) => void;

export class TimerAudioEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private audioBuffers = new Map<TimerCue, AudioBuffer>();
  private keepAliveHolders = new Set<string>();
  private resumeCheckInterval: number | null = null;
  private lifecycleBound = false;
  private level: TimerSoundLevel = loadSoundLevel();
  private listeners = new Set<Listener>();

  getSoundLevel(): TimerSoundLevel {
    return this.level;
  }

  setSoundLevel(next: TimerSoundLevel): void {
    if (this.level === next) return;
    this.level = next;
    try {
      localStorage.setItem(SOUND_STORAGE_KEY, next);
    } catch {
      // ignore
    }
    this.listeners.forEach((fn) => fn(next));
  }

  cycleSoundLevel(): TimerSoundLevel {
    const order: TimerSoundLevel[] = ['loud', 'normal', 'muted'];
    const idx = order.indexOf(this.level);
    const next = order[(idx + 1) % order.length];
    this.setSoundLevel(next);
    return next;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /**
   * Call synchronously inside a user tap/click handler BEFORE any `await`.
   * Configures the audio session for background-music mixing (`ambient`) and
   * unlocks Web Audio without triggering exclusive HTMLAudioElement media focus.
   */
  unlock(): void {
    if (typeof window === 'undefined') return;
    this.configureAudioSession();
    this.bindLifecycle();

    const ctx = this.ensureContext();
    if (ctx) {
      if ((ctx.state as string) !== 'running') {
        ctx.resume().catch(() => {});
      }
      try {
        // 1-sample silent buffer unlocks iOS Web Audio cleanly without grabbing
        // exclusive media focus or interrupting Spotify/Apple Music.
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        // ignore
      }
    }
  }

  /**
   * Monitors AudioContext health while at least one timer is actively running,
   * automatically resuming it if the OS suspends/interrupts it — without
   * playing a continuous silent stream that would steal music-app audio focus.
   */
  setKeepAlive(holderId: string, active: boolean): void {
    if (active) {
      this.keepAliveHolders.add(holderId);
    } else {
      this.keepAliveHolders.delete(holderId);
    }

    if (this.keepAliveHolders.size > 0) {
      this.startResumeMonitor();
    } else {
      this.stopResumeMonitor();
    }
  }

  /** Plays a distinct, loud timer cue via Web Audio so background music keeps playing. */
  play(cue: TimerCue): void {
    if (this.level === 'muted') return;
    if (typeof window === 'undefined') return;

    this.configureAudioSession();
    this.triggerHaptics(cue);
    const gainVal = LEVEL_GAIN[this.level];

    const ctx = this.ensureContext();
    if (!ctx) return;

    if ((ctx.state as string) === 'running') {
      this.playViaWebAudio(ctx, cue, gainVal);
      return;
    }

    // AudioContext was suspended or interrupted by the OS — resume first, then
    // play immediately so the cue is never silently lost on a frozen clock.
    ctx
      .resume()
      .then(() => {
        if ((ctx.state as string) === 'running') {
          this.playViaWebAudio(ctx, cue, gainVal);
        }
      })
      .catch(() => {});
  }

  private configureAudioSession(): void {
    try {
      const nav = navigator as Navigator & {
        audioSession?: { type: string };
      };
      // 'ambient' mixes concurrently with Spotify, Apple Music, Podcasts, etc.
      // without pausing them (unlike 'playback', which is exclusive on iOS).
      if (nav.audioSession && nav.audioSession.type !== 'ambient') {
        nav.audioSession.type = 'ambient';
      }
    } catch {
      // ignore unsupported browsers
    }
  }

  private ensureContext(): AudioContext | null {
    try {
      if (this.ctx && (this.ctx.state as string) === 'closed') {
        this.ctx = null;
        this.compressor = null;
        this.audioBuffers.clear();
      }
      if (!this.ctx) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!Ctx) return null;
        this.ctx = new Ctx();
        this.compressor = this.createCompressor(this.ctx);
      }
      return this.ctx;
    } catch {
      this.ctx = null;
      this.compressor = null;
      return null;
    }
  }

  private createCompressor(ctx: AudioContext): DynamicsCompressorNode | null {
    try {
      if (typeof ctx.createDynamicsCompressor !== 'function') return null;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;
      comp.connect(ctx.destination);
      return comp;
    } catch {
      return null;
    }
  }

  private getAudioBuffer(ctx: AudioContext, cue: TimerCue): AudioBuffer {
    const cached = this.audioBuffers.get(cue);
    if (cached && cached.sampleRate === ctx.sampleRate) return cached;
    const samples = renderCueSamples(cue, ctx.sampleRate);
    const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buffer.getChannelData(0).set(samples);
    this.audioBuffers.set(cue, buffer);
    return buffer;
  }

  private playViaWebAudio(
    ctx: AudioContext,
    cue: TimerCue,
    gainVal: number,
  ): boolean {
    try {
      const buffer = this.getAudioBuffer(ctx, cue);
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buffer;
      // Boost loud mode slightly into the limiter so cues project clearly over music.
      gain.gain.value = gainVal >= 0.9 ? 1.35 : gainVal;
      src.connect(gain);
      gain.connect(this.compressor ?? ctx.destination);
      src.start(0);
      return true;
    } catch {
      return false;
    }
  }

  private triggerHaptics(cue: TimerCue): void {
    try {
      const pattern = HAPTIC_PATTERNS[cue];
      if (
        pattern &&
        typeof navigator !== 'undefined' &&
        typeof navigator.vibrate === 'function'
      ) {
        navigator.vibrate(pattern);
      }
    } catch {
      // ignore
    }
  }

  private startResumeMonitor(): void {
    if (typeof window === 'undefined') return;
    this.bindLifecycle();
    if (this.resumeCheckInterval === null) {
      this.resumeCheckInterval = window.setInterval(() => {
        if (this.keepAliveHolders.size === 0) return;
        const c = this.ctx;
        if (
          c &&
          (c.state as string) !== 'running' &&
          (c.state as string) !== 'closed'
        ) {
          c.resume().catch(() => {});
        }
      }, 4000);
    }
  }

  private stopResumeMonitor(): void {
    if (this.resumeCheckInterval !== null) {
      window.clearInterval(this.resumeCheckInterval);
      this.resumeCheckInterval = null;
    }
  }

  private bindLifecycle(): void {
    if (this.lifecycleBound || typeof document === 'undefined') return;
    this.lifecycleBound = true;
    const recover = () => {
      if (document.visibilityState === 'hidden') return;
      if (this.keepAliveHolders.size === 0) return;
      this.configureAudioSession();
      const c = this.ensureContext();
      if (c && (c.state as string) !== 'running') {
        c.resume().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', recover);
    window.addEventListener('focus', recover);
    window.addEventListener('pageshow', recover);
  }
}

export const timerAudio = new TimerAudioEngine();
