import { describe, expect, it } from 'vitest';
import {
  CHIME_EVERY_SECS,
  SESSION_SECS,
  completionDateKey,
  formatSessionClock,
  formatSessionPillClock,
  nextChimeMilestone,
} from '../src/hooks/useSessionTimer';

describe('formatSessionClock', () => {
  it('formats full 75-minute session and hour boundaries as H:MM:SS', () => {
    expect(formatSessionClock(SESSION_SECS)).toBe('1:15:00');
    expect(formatSessionClock(3600)).toBe('1:00:00');
    expect(formatSessionClock(3599)).toBe('0:59:59');
    expect(formatSessionClock(65)).toBe('0:01:05');
  });

  it('rounds fractional seconds up and clamps negative values to zero', () => {
    expect(formatSessionClock(0.1)).toBe('0:00:01');
    expect(formatSessionClock(59.2)).toBe('0:01:00');
    expect(formatSessionClock(0)).toBe('0:00:00');
    expect(formatSessionClock(-12)).toBe('0:00:00');
  });
});

describe('formatSessionPillClock', () => {
  it('formats remaining time as MM:SS total minutes for the header pill', () => {
    expect(formatSessionPillClock(SESSION_SECS)).toBe('75:00');
    expect(formatSessionPillClock(4499.2)).toBe('75:00');
    expect(formatSessionPillClock(3599)).toBe('59:59');
    expect(formatSessionPillClock(65)).toBe('01:05');
    expect(formatSessionPillClock(9.1)).toBe('00:10');
    expect(formatSessionPillClock(0)).toBe('00:00');
    expect(formatSessionPillClock(-5)).toBe('00:00');
  });
});

describe('nextChimeMilestone', () => {
  it('returns null before the first 15-minute mark and fires once per 15-minute milestone', () => {
    expect(nextChimeMilestone(SESSION_SECS, 0)).toBeNull();
    expect(nextChimeMilestone(SESSION_SECS - CHIME_EVERY_SECS + 1, 0)).toBeNull();

    // 15m elapsed (60m left) -> milestone 1
    expect(nextChimeMilestone(SESSION_SECS - CHIME_EVERY_SECS, 0)).toBe(1);
    expect(nextChimeMilestone(SESSION_SECS - CHIME_EVERY_SECS - 0.5, 1)).toBeNull();

    // 30m, 45m, 60m elapsed -> milestones 2, 3, 4
    expect(nextChimeMilestone(SESSION_SECS - 2 * CHIME_EVERY_SECS, 1)).toBe(2);
    expect(nextChimeMilestone(SESSION_SECS - 3 * CHIME_EVERY_SECS, 2)).toBe(3);
    expect(nextChimeMilestone(SESSION_SECS - 4 * CHIME_EVERY_SECS, 3)).toBe(4);
    expect(nextChimeMilestone(1, 4)).toBeNull();
  });

  it('catches up cleanly across multiple skipped milestones without chiming at completion', () => {
    // Phone woke after 46 minutes elapsed with lastChime still 0 -> jumps to milestone 3
    expect(nextChimeMilestone(SESSION_SECS - 46 * 60, 0)).toBe(3);
    // At or past zero remaining, completion handles endSound instead of a quarter chime
    expect(nextChimeMilestone(0, 4)).toBeNull();
    expect(nextChimeMilestone(-300, 0)).toBeNull();
  });
});

describe('completionDateKey', () => {
  it('logs an overnight-expired session on endAt calendar date rather than today', () => {
    // Session started at 22:30 on 2026-12-10 and ended at 23:45 on 2026-12-10,
    // even if the user opens the app the next morning (2026-12-11).
    const endedLastNight = new Date(2026, 11, 10, 23, 45, 0).getTime();
    expect(completionDateKey(endedLastNight)).toBe('2026-12-10');

    // Session started at 23:30 on 2026-12-10 and ended at 00:45 on 2026-12-11.
    const endedAfterMidnight = new Date(2026, 11, 11, 0, 45, 0).getTime();
    expect(completionDateKey(endedAfterMidnight)).toBe('2026-12-11');
  });
});
