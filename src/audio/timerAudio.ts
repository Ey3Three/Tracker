// Loud, unmistakable, and mobile-reliable audio engine for both the Tabata
// (interval) timer and the 1h15m full practice session timer.
//
// Why this exists:
// - Pure single-oscillator sine waves at low gain (0.14–0.25) are barely audible
//   on phone speakers across a yoga mat.
// - Mobile browsers (iOS Safari, Android Chrome, PWAs) auto-suspend idle
//   AudioContexts after ~30s of silence (e.g. during 60s passive stretches) or
//   interrupt them when notifications arrive / screen dims.
// - On iOS, pure Web Audio is silenced by the hardware mute switch unless
//   `navigator.audioSession.type = 'playback'` is set or an HTMLAudioElement
//   plays through the media playback channel.
//
// How we solve all three:
// 1. Synthesize multi-harmonic, phone-speaker-friendly cues with soft-clipping
//    loudness boost into PCM buffers (and tiny in-memory WAV Blob URLs).
// 2. Unlock both Web Audio and a reusable HTMLAudioElement synchronously inside
//    user gestures, and set `navigator.audioSession.type = 'playback'` when
//    available.
// 3. Keep the AudioContext alive with an inaudible keep-alive node while any
//    timer is running, recover automatically on visibility/focus/pageshow, and
//    fall back to the pre-rendered WAV HTMLAudioElement if Web Audio is
//    suspended, interrupted, or silenced on older iOS.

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
      // Fast attack, strong initial body, smooth exponential tail.
      let env: number;
      if (i < attackSamples) {
        env = i / attackSamples;
      } else {
        const decayProgress = (i - attackSamples) / Math.max(1, toneLen - attackSamples);
        // Keep the first ~25% punchy, then decay smoothly to silence.
        env = Math.pow(1 - decayProgress, 1.35);
      }

      let sample = 0;
      for (const [mult, weight] of tone.harmonics) {
        const harmonicFreq = tone.freq * mult;
        // Skip harmonics above Nyquist to avoid aliasing.
        if (harmonicFreq >= sampleRate * 0.45) continue;
        // Slightly faster decay on upper harmonics for a natural bell/chime feel.
        const harmonicDecay = mult > 1 ? Math.pow(1 - progress, 0.35 * (mult - 1)) : 1;
        sample +=
          Math.sin(2 * Math.PI * harmonicFreq * t) * weight * harmonicDecay;
      }

      out[startIdx + i] += (sample / weightSum) * tone.amp * env;
    }
  }

  // Soft saturation + peak normalization so phone speakers stay loud & clean.
  let peak = 0;
  for (let i = 0; i < length; i++) {
    // Gentle drive through tanh boosts RMS loudness dramatically.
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

/** Encodes mono Float32Array samples into a standard 16-bit PCM WAV buffer. */
export function encodeWav(
  samples: Float32Array,
  sampleRate: number = SAMPLE_RATE,
): ArrayBuffer {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(
      offset,
      clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff),
      true,
    );
    offset += 2;
  }

  return buffer;
}

function createSilentWavDataUri(): string {
  // 20ms of silence at 8000Hz — tiny WAV used to unlock HTMLAudioElement on iOS.
  const buf = encodeWav(new Float32Array(160), 8000);
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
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

function isLegacyIosWithoutAudioSession(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  if (nav.audioSession) return false;
  const ua = navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return isIos;
}

type Listener = (level: TimerSoundLevel) => void;

class TimerAudioEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private audioBuffers = new Map<TimerCue, AudioBuffer>();
  private wavUrls = new Map<TimerCue, string>();
  private fallbackEl: HTMLAudioElement | null = null;
  private silentWavUri: string | null = null;
  private keepAliveHolders = new Set<string>();
  private keepAliveNode: OscillatorNode | null = null;
  private keepAliveGain: GainNode | null = null;
  private keepAliveInterval: number | null = null;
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
   * Unlocks both Web Audio and HTMLAudioElement so subsequent timer cues
   * play reliably even after long silent stretches or with iOS mute switch on.
   */
  unlock(): void {
    if (typeof window === 'undefined') return;
    this.configureAudioSession();
    this.bindLifecycle();

    // 1. Unlock Web Audio synchronously
    const ctx = this.ensureContext();
    if (ctx) {
      if ((ctx.state as string) !== 'running') {
        ctx.resume().catch(() => {});
      }
      try {
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        // ignore
      }
    }

    // 2. Unlock reusable HTMLAudioElement synchronously on the gesture
    try {
      const el = this.ensureFallbackElement();
      if (el) {
        if (!this.silentWavUri) this.silentWavUri = createSilentWavDataUri();
        if (el.paused) {
          el.src = this.silentWavUri;
          el.volume = 0.01;
          const p = el.play();
          if (p && typeof p.catch === 'function') {
            p.catch(() => {});
          }
        }
      }
    } catch {
      // ignore
    }
  }

  /**
   * Keeps the AudioContext awake while at least one timer is actively running.
   * Prevents mobile browsers from auto-suspending audio during 60s stretches.
   */
  setKeepAlive(holderId: string, active: boolean): void {
    if (active) {
      this.keepAliveHolders.add(holderId);
    } else {
      this.keepAliveHolders.delete(holderId);
    }

    if (this.keepAliveHolders.size > 0) {
      this.startKeepAlive();
    } else {
      this.stopKeepAlive();
    }
  }

  /** Plays a distinct, loud timer cue with automatic Web Audio / WAV fallback. */
  play(cue: TimerCue): void {
    if (this.level === 'muted') return;
    if (typeof window === 'undefined') return;

    this.triggerHaptics(cue);
    const gainVal = LEVEL_GAIN[this.level];

    // On older iOS Safari without `navigator.audioSession`, HTMLAudioElement
    // plays through the media channel even when the side mute switch is on.
    if (isLegacyIosWithoutAudioSession()) {
      if (this.playViaHtmlAudio(cue, gainVal)) return;
    }

    const ctx = this.ensureContext();
    if (ctx && (ctx.state as string) === 'running') {
      if (this.playViaWebAudio(ctx, cue, gainVal)) return;
    }

    // AudioContext is suspended/interrupted or unavailable — try resuming AND
    // fall back to HTMLAudioElement if resume doesn't complete right away.
    if (ctx && (ctx.state as string) !== 'closed') {
      let handled = false;
      const fallbackTimer = window.setTimeout(() => {
        if (!handled) {
          handled = true;
          this.playViaHtmlAudio(cue, gainVal);
        }
      }, 90);

      ctx
        .resume()
        .then(() => {
          if (handled) return;
          if ((ctx.state as string) === 'running') {
            handled = true;
            window.clearTimeout(fallbackTimer);
            if (!this.playViaWebAudio(ctx, cue, gainVal)) {
              this.playViaHtmlAudio(cue, gainVal);
            }
          }
        })
        .catch(() => {
          if (!handled) {
            handled = true;
            window.clearTimeout(fallbackTimer);
            this.playViaHtmlAudio(cue, gainVal);
          }
        });
      return;
    }

    this.playViaHtmlAudio(cue, gainVal);
  }

  private configureAudioSession(): void {
    try {
      const nav = navigator as Navigator & {
        audioSession?: { type: string };
      };
      if (nav.audioSession && nav.audioSession.type !== 'playback') {
        nav.audioSession.type = 'playback';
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
      // Boost loud mode slightly into the limiter for maximum clarity on small speakers.
      gain.gain.value = gainVal >= 0.9 ? 1.25 : gainVal;
      src.connect(gain);
      gain.connect(this.compressor ?? ctx.destination);
      src.start(0);
      return true;
    } catch {
      return false;
    }
  }

  private ensureFallbackElement(): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.fallbackEl) {
      const el = new Audio();
      el.preload = 'auto';
      el.setAttribute('playsinline', 'true');
      this.fallbackEl = el;
    }
    return this.fallbackEl;
  }

  private getWavUrl(cue: TimerCue): string | null {
    const existing = this.wavUrls.get(cue);
    if (existing) return existing;
    if (typeof Blob === 'undefined' || typeof URL === 'undefined') return null;
    try {
      const samples = renderCueSamples(cue, 22050);
      const wav = encodeWav(samples, 22050);
      const blob = new Blob([wav], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      this.wavUrls.set(cue, url);
      return url;
    } catch {
      return null;
    }
  }

  private playViaHtmlAudio(cue: TimerCue, gainVal: number): boolean {
    try {
      const el = this.ensureFallbackElement();
      const url = this.getWavUrl(cue);
      if (!el || !url) return false;
      el.pause();
      if (el.src !== url) el.src = url;
      el.currentTime = 0;
      el.volume = Math.max(0, Math.min(1, gainVal));
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  private triggerHaptics(cue: TimerCue): void {
    try {
      const pattern = HAPTIC_PATTERNS[cue];
      if (pattern && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // ignore
    }
  }

  private startKeepAlive(): void {
    if (typeof window === 'undefined') return;
    this.bindLifecycle();
    const ctx = this.ensureContext();
    if (ctx && !this.keepAliveNode) {
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        // Truly silent keep-alive signal so mobile browsers don't suspend AudioContext
        // during 60s passive stretches.
        osc.frequency.value = 1;
        gain.gain.value = 0.000001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        this.keepAliveNode = osc;
        this.keepAliveGain = gain;
      } catch {
        this.keepAliveNode = null;
        this.keepAliveGain = null;
      }
    }

    if (this.keepAliveInterval === null) {
      this.keepAliveInterval = window.setInterval(() => {
        if (this.keepAliveHolders.size === 0) return;
        const c = this.ctx;
        if (c && (c.state as string) !== 'running' && (c.state as string) !== 'closed') {
          c.resume().catch(() => {});
        }
      }, 4000);
    }
  }

  private stopKeepAlive(): void {
    if (this.keepAliveInterval !== null) {
      window.clearInterval(this.keepAliveInterval);
      this.keepAliveInterval = null;
    }
    if (this.keepAliveNode) {
      try {
        this.keepAliveNode.stop();
        this.keepAliveNode.disconnect();
      } catch {
        // ignore
      }
      this.keepAliveNode = null;
    }
    if (this.keepAliveGain) {
      try {
        this.keepAliveGain.disconnect();
      } catch {
        // ignore
      }
      this.keepAliveGain = null;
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
      if (!this.keepAliveNode) {
        this.startKeepAlive();
      }
    };
    document.addEventListener('visibilitychange', recover);
    window.addEventListener('focus', recover);
    window.addEventListener('pageshow', recover);
  }
}

export const timerAudio = new TimerAudioEngine();
