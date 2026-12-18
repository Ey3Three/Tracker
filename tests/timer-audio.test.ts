import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  renderCueSamples,
  TimerAudioEngine,
  TimerCue,
} from '../src/audio/timerAudio';

const ALL_CUES: TimerCue[] = [
  'prep',
  'countdown',
  'active',
  'passive',
  'complete',
  'quarter',
  'sessionEnd',
];

function peakAndRms(samples: Float32Array): { peak: number; rms: number } {
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
    sumSq += v * v;
  }
  return { peak, rms: Math.sqrt(sumSq / samples.length) };
}

describe('timerAudio synthesis', () => {
  it('renders loud, normalized, non-clipping PCM waveforms for every cue', () => {
    for (const cue of ALL_CUES) {
      const samples = renderCueSamples(cue, 22050);
      expect(samples.length).toBeGreaterThan(2000);
      const { peak, rms } = peakAndRms(samples);
      expect(peak).toBeGreaterThan(0.9);
      expect(peak).toBeLessThanOrEqual(1.0);
      expect(rms).toBeGreaterThan(0.15);
    }
  });

  it('produces distinct durations/signatures for countdown, active, passive, and complete', () => {
    const sr = 22050;
    const countdown = renderCueSamples('countdown', sr);
    const active = renderCueSamples('active', sr);
    const passive = renderCueSamples('passive', sr);
    const complete = renderCueSamples('complete', sr);

    expect(countdown.length).toBeLessThan(active.length);
    expect(active.length).toBeLessThan(passive.length);
    expect(passive.length).toBeLessThan(complete.length);
  });
});

describe('TimerAudioEngine music mixing & recovery', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses ambient audioSession so background music apps keep playing and resumes suspended contexts', async () => {
    const startedBuffers: number[] = [];
    let state: 'running' | 'suspended' = 'suspended';

    const mockResume = vi.fn(async () => {
      state = 'running';
    });

    class FakeAudioContext {
      sampleRate = 22050;
      destination = {};
      get state() {
        return state;
      }
      resume = mockResume;
      createBuffer(_ch: number, len: number, sr: number) {
        const data = new Float32Array(len);
        return {
          length: len,
          sampleRate: sr,
          getChannelData: () => data,
        };
      }
      createBufferSource() {
        const node = {
          buffer: null as { length: number } | null,
          connect: vi.fn(),
          start: vi.fn(() => {
            if (node.buffer) startedBuffers.push(node.buffer.length);
          }),
        };
        return node;
      }
      createGain() {
        return { gain: { value: 1 }, connect: vi.fn() };
      }
      createDynamicsCompressor() {
        return {
          threshold: { value: 0 },
          knee: { value: 0 },
          ratio: { value: 0 },
          attack: { value: 0 },
          release: { value: 0 },
          connect: vi.fn(),
        };
      }
    }

    const audioSession = { type: 'auto' };
    const htmlAudioSpy = vi.fn();

    vi.stubGlobal('window', {
      AudioContext: FakeAudioContext,
      addEventListener: vi.fn(),
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
    });
    vi.stubGlobal('navigator', { audioSession });
    vi.stubGlobal('Audio', htmlAudioSpy);

    const engine = new TimerAudioEngine();
    engine.unlock();

    // Must configure 'ambient' (never 'playback') and never touch HTMLAudioElement
    expect(audioSession.type).toBe('ambient');
    expect(htmlAudioSpy).not.toHaveBeenCalled();

    // Simulate OS suspending the AudioContext mid-session, then playing a cue
    state = 'suspended';
    engine.play('active');
    await Promise.resolve();

    expect(mockResume).toHaveBeenCalled();
    expect(startedBuffers.some((len) => len > 2000)).toBe(true);
  });
});
