import { describe, expect, it } from 'vitest';
import {
  encodeWav,
  renderCueSamples,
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
      // Peak normalized near 0.96 (loud, without digital clipping > 1.0)
      expect(peak).toBeGreaterThan(0.9);
      expect(peak).toBeLessThanOrEqual(1.0);
      // Strong RMS energy so cues cut through on small phone speakers
      expect(rms).toBeGreaterThan(0.15);
    }
  });

  it('produces distinct durations/signatures for countdown, active, passive, and complete', () => {
    const sr = 22050;
    const countdown = renderCueSamples('countdown', sr);
    const active = renderCueSamples('active', sr);
    const passive = renderCueSamples('passive', sr);
    const complete = renderCueSamples('complete', sr);

    // Countdown pip is shortest; active & passive are distinct medium chimes; complete is longest fanfare
    expect(countdown.length).toBeLessThan(active.length);
    expect(active.length).toBeLessThan(passive.length);
    expect(passive.length).toBeLessThan(complete.length);
  });

  it('encodes a valid 16-bit mono PCM WAV header and payload', () => {
    const samples = renderCueSamples('active', 22050);
    const wav = encodeWav(samples, 22050);
    expect(wav.byteLength).toBe(44 + samples.length * 2);

    const view = new DataView(wav);
    const ascii = (offset: number, len: number) =>
      String.fromCharCode(
        ...Array.from({ length: len }, (_, i) => view.getUint8(offset + i)),
      );

    expect(ascii(0, 4)).toBe('RIFF');
    expect(ascii(8, 4)).toBe('WAVE');
    expect(ascii(12, 4)).toBe('fmt ');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // Mono
    expect(view.getUint32(24, true)).toBe(22050); // Sample rate
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    expect(ascii(36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(samples.length * 2);
  });
});
