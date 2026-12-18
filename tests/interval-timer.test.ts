import { describe, expect, it } from 'vitest';
import { buildTimerQueue } from '../src/engine';
import { resolveIntervalTick } from '../src/hooks/useIntervalTimer';
import { TimerProtocol } from '../src/types';

const TEST_PROTOCOL: TimerProtocol = {
  id: 'test-strength',
  mode: 'strength',
  name: 'Test Strength',
  subtitle: '',
  rounds: 2,
  prep: 10,
  prePassive: 0,
  active: 30,
  passive: 60,
  poses: [],
  cue: '',
};

describe('resolveIntervalTick', () => {
  it('fires 3-2-1 countdown cues once per whole second before a phase switch', () => {
    const queue = buildTimerQueue(TEST_PROTOCOL);
    const endAt = 10_000;

    // 4.2s left -> no cue
    const t4 = resolveIntervalTick({
      nowMs: endAt - 4200,
      queue,
      segmentIndex: 0,
      endAtMs: endAt,
      prevLeftSecs: 5,
      lastWholeSec: 5,
    });
    expect(t4.cue).toBeNull();
    expect(t4.lastWholeSec).toBe(5);

    // Drops into 3s (2.9s left -> ceil 3) -> countdown cue
    const t3 = resolveIntervalTick({
      nowMs: endAt - 2900,
      queue,
      segmentIndex: 0,
      endAtMs: endAt,
      prevLeftSecs: t4.leftSecs,
      lastWholeSec: t4.lastWholeSec,
    });
    expect(t3.cue).toBe('countdown');
    expect(t3.lastWholeSec).toBe(3);

    // Still in 3s (2.5s left -> ceil 3) -> should NOT double-fire
    const t3Again = resolveIntervalTick({
      nowMs: endAt - 2500,
      queue,
      segmentIndex: 0,
      endAtMs: endAt,
      prevLeftSecs: t3.leftSecs,
      lastWholeSec: t3.lastWholeSec,
    });
    expect(t3Again.cue).toBeNull();

    // Drops into 2s and 1s -> fires countdown each time
    const t2 = resolveIntervalTick({
      nowMs: endAt - 1800,
      queue,
      segmentIndex: 0,
      endAtMs: endAt,
      prevLeftSecs: t3Again.leftSecs,
      lastWholeSec: t3Again.lastWholeSec,
    });
    expect(t2.cue).toBe('countdown');
    expect(t2.lastWholeSec).toBe(2);

    const t1 = resolveIntervalTick({
      nowMs: endAt - 800,
      queue,
      segmentIndex: 0,
      endAtMs: endAt,
      prevLeftSecs: t2.leftSecs,
      lastWholeSec: t2.lastWholeSec,
    });
    expect(t1.cue).toBe('countdown');
    expect(t1.lastWholeSec).toBe(1);
  });

  it('plays distinct active and passive cues on phase switches and excludes prep from workSecs', () => {
    const queue = buildTimerQueue(TEST_PROTOCOL);
    // Queue: [0: prep 10s, 1: active 30s, 2: passive 60s, 3: active 30s, 4: passive 60s]
    const prepEnd = 10_000;

    // Cross prep -> active (0.1s into active)
    const toActive = resolveIntervalTick({
      nowMs: prepEnd + 100,
      queue,
      segmentIndex: 0,
      endAtMs: prepEnd,
      prevLeftSecs: 0.2,
      lastWholeSec: 1,
    });
    expect(toActive.transitioned).toBe(true);
    expect(toActive.segmentIndex).toBe(1);
    expect(toActive.cue).toBe('active');
    expect(toActive.addedWorkSecs).toBeCloseTo(0.1, 3);
    expect(toActive.endAtMs).toBe(40_000);

    // Cross active -> passive (0.2s into passive)
    const toPassive = resolveIntervalTick({
      nowMs: 40_200,
      queue,
      segmentIndex: 1,
      endAtMs: 40_000,
      prevLeftSecs: 0.3,
      lastWholeSec: 1,
    });
    expect(toPassive.transitioned).toBe(true);
    expect(toPassive.segmentIndex).toBe(2);
    expect(toPassive.cue).toBe('passive');
    expect(toPassive.addedWorkSecs).toBeCloseTo(0.5, 3);
    expect(toPassive.endAtMs).toBe(100_000);
  });

  it('catches up across multiple skipped segments and fires complete at the end', () => {
    const queue = buildTimerQueue(TEST_PROTOCOL);
    // Start at segment 1 (active 30s, ends at 40_000), jump ahead 95s -> inside segment 3 (active round 2)
    const jump = resolveIntervalTick({
      nowMs: 105_000,
      queue,
      segmentIndex: 1,
      endAtMs: 40_000,
      prevLeftSecs: 30,
      lastWholeSec: 30,
    });
    expect(jump.finished).toBe(false);
    expect(jump.segmentIndex).toBe(3);
    expect(jump.cue).toBe('active');
    // 30s (active 1) + 60s (passive 1) + 5s (into active 2) = 95s
    expect(jump.addedWorkSecs).toBeCloseTo(95, 2);

    // Jump past final segment (ends at 190_000) -> finished + complete cue
    const finish = resolveIntervalTick({
      nowMs: 200_000,
      queue,
      segmentIndex: 3,
      endAtMs: 130_000,
      prevLeftSecs: 25,
      lastWholeSec: 25,
    });
    expect(finish.finished).toBe(true);
    expect(finish.leftSecs).toBe(0);
    expect(finish.cue).toBe('complete');
    // 25s remaining of active 2 + 60s of passive 2 = 85s
    expect(finish.addedWorkSecs).toBeCloseTo(85, 2);
  });
});
