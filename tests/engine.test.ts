import { describe, expect, it } from 'vitest';
import { DEFAULT_QUEST_SEED, TIMER_PROTOCOLS } from '../src/constants';
import { blankLog, buildTimerQueue, computeGame, computeStats, evaluateQuest, extractQuestions } from '../src/engine';
import { PoseGoal, PracticeLog, QuestRecord, TimerProtocol } from '../src/types';

const makeLog = (date: string, patch: Partial<PracticeLog> = {}): PracticeLog => ({
  ...blankLog(date),
  ...patch,
});

const makeGoal = (pose: string, patch: Partial<PoseGoal> = {}): PoseGoal => ({
  id: `goal-${pose.toLowerCase().replace(/\s+/g, '-')}`,
  pose,
  steps: ['Prep', 'Full'],
  step: 1,
  status: 'Active',
  focus: '',
  started: '2026-11-23',
  lastStepUp: null,
  ...patch,
});

const makeQuest = (patch: Partial<QuestRecord> = {}): QuestRecord => ({
  id: 'foundations',
  ...DEFAULT_QUEST_SEED,
  ...patch,
});

describe('computeStats', () => {
  it('excludes future logs and clamps negative durations in minutes', () => {
    const logs = new Map<string, PracticeLog>([
      ['2026-12-07', makeLog('2026-12-07', { duration: 60 })],
      ['2026-12-09', makeLog('2026-12-09', { duration: -30 })],
      ['2026-12-20', makeLog('2026-12-20', { duration: 90 })], // future relative to today
    ]);
    const stats = computeStats(logs, new Set(), '2026-12-10');
    expect(stats.days).toEqual(['2026-12-07', '2026-12-09']);
    expect(stats.minutes).toBe(60);
  });

  it('aligns cur streak with best streak when current week is covered by a rest token', () => {
    const logs = new Map<string, PracticeLog>([
      ['2026-11-30', makeLog('2026-11-30')],
      ['2026-12-02', makeLog('2026-12-02')],
      ['2026-12-04', makeLog('2026-12-04')],
      ['2026-12-07', makeLog('2026-12-07')],
    ]);
    // Current week (Monday 2026-12-07) has only 1 session, covered by a rest token.
    const stats = computeStats(logs, new Set(['2026-12-07']), '2026-12-10');
    expect(stats.best).toBe(2);
    expect(stats.cur).toBe(2);
  });
});

describe('evaluateQuest', () => {
  it('does not retroactively fail completed weeks when a new goal is added mid-quest', () => {
    const quest = makeQuest({
      start: '2026-11-23',
      cp1: '2026-12-20',
      cp2: '2027-01-17',
      end: '2027-02-14',
    });
    const logs = new Map<string, PracticeLog>([
      // Week 1 (2026-11-23 .. 2026-11-29): 3 sessions, gentle session, Crow Pose check-in
      ['2026-11-23', makeLog('2026-11-23', { duration: 45, style: 'Yin', goals: { 'Crow Pose': { ability: 3, restriction: '' } } })],
      ['2026-11-25', makeLog('2026-11-25', { duration: 60, style: 'Vinyasa' })],
      ['2026-11-27', makeLog('2026-11-27', { duration: 60, style: 'Vinyasa' })],
    ]);
    const goals: PoseGoal[] = [
      makeGoal('Crow Pose', { started: '2026-11-23' }),
      makeGoal('Full Split', { started: '2026-12-01' }), // added in Week 2
    ];

    const evalRes = evaluateQuest(quest, logs, goals, new Set(), '2026-12-02');
    const checksCond = evalRes.blocks[0].conds[1];
    expect(checksCond.fail).toBe(false);
    expect(checksCond.n).toBe(1);
    expect(evalRes.blocks[0].state).toBe('active');
  });

  it('handles DST spring-forward week boundaries without off-by-one errors', () => {
    const quest = makeQuest({
      start: '2026-03-02',
      cp1: '2026-03-29',
      cp2: '2026-04-26',
      end: '2026-05-24',
    });
    // US spring-forward DST is 2026-03-08; 2026-03-09 is exactly 7 calendar days after 2026-03-02 (Week 2).
    const evalRes = evaluateQuest(quest, new Map(), [], new Set(), '2026-03-09');
    expect(evalRes.week).toBe(2);
    // 14 calendar days later is Week 3.
    const evalWeek3 = evaluateQuest(quest, new Map(), [], new Set(), '2026-03-16');
    expect(evalWeek3.week).toBe(3);
  });

  it('preserves quest completion if a goal is stepped up again after quest.end', () => {
    const quest = makeQuest({
      start: '2026-11-23',
      cp1: '2026-12-20',
      cp2: '2027-01-17',
      end: '2027-02-14',
    });
    // Fill all 12 weeks (84 days) with 3 sessions per week including a gentle session and goal check-in.
    const logs = new Map<string, PracticeLog>();
    const startMs = new Date(2026, 10, 23).getTime();
    for (let w = 0; w < 12; w++) {
      for (const offset of [0, 2, 4]) {
        const d = new Date(startMs + (w * 7 + offset) * 864e5);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        logs.set(
          key,
          makeLog(key, {
            duration: offset === 0 ? 45 : 60,
            style: offset === 0 ? 'Yin' : 'Vinyasa',
            goals: offset === 0 ? { 'Crow Pose': { ability: 4, restriction: '' } } : {},
          }),
        );
      }
    }

    // Goal stepped up once inside quest (2027-01-10) and again AFTER quest end (2027-03-01).
    const goal = makeGoal('Crow Pose', {
      started: '2026-11-23',
      step: 2,
      lastStepUp: '2027-03-01',
      stepUpDates: ['2027-01-10', '2027-03-01'],
    });

    const evalRes = evaluateQuest(quest, logs, [goal], new Set(), '2027-03-05');
    expect(evalRes.stepped).toBe(true);
    expect(evalRes.complete).toBe(true);
    expect(evalRes.status).toBe('Complete');
  });
});

describe('computeGame', () => {
  it('counts Curious Mind questions consistently with extractQuestions (including notes and deduplication)', () => {
    const logs = new Map<string, PracticeLog>([
      [
        '2026-12-01',
        makeLog('2026-12-01', {
          questions: 'Q1?\nQ2?\nq1?', // q1? is duplicate of Q1?
          notes: 'Great class. How do I open hips? Where should knees track?',
        }),
      ],
      [
        '2026-12-02',
        makeLog('2026-12-02', {
          questions: 'Q3?\nQ4?\nQ5?',
          notes: 'Should heels touch? Is breath steady? Can I bind deeper?',
        }),
      ],
    ]);

    const extracted = extractQuestions(logs);
    expect(extracted).toHaveLength(10);

    const game = computeGame(logs, [], makeQuest(), new Set(), '2026-12-05');
    expect(game.earned.get('curious')).toBe('2026-12-02');
  });

  it('keeps the stable tabata badge key while using Strength/ROM wording', () => {
    const logs = new Map<string, PracticeLog>([
      ['2026-12-03', makeLog('2026-12-03', { notes: 'Building Strength: 6 rounds · 30s Active / Engage · 60s Passive / Release' })],
    ]);
    const game = computeGame(logs, [], makeQuest(), new Set(), '2026-12-05');
    const badge = game.badges.find((b) => b.key === 'tabata');
    expect(badge?.date).toBe('2026-12-03');
    expect(badge?.name).not.toMatch(/tabata/i);
    expect(badge?.desc).toMatch(/Strength|Range of Motion/i);
  });
});

describe('buildTimerQueue', () => {
  it('builds a Building Strength queue with prep, active, passive segments and cycling poses', () => {
    const protocol: TimerProtocol = {
      ...TIMER_PROTOCOLS.strength,
      rounds: 3,
      prep: 10,
      prePassive: 0,
      active: 30,
      passive: 60,
      poses: ['Crow Pose', 'L-Sit'],
    };

    const q = buildTimerQueue(protocol);
    expect(q).toHaveLength(7); // 1 prep + 3 * (active + passive)
    expect(q[0]).toEqual({ index: 1, kind: 'prep', label: 'Get ready', secs: 10, round: 0 });
    expect(q[1]).toEqual({ index: 2, kind: 'active', label: 'Active / Engage', secs: 30, round: 1, pose: 'Crow Pose' });
    expect(q[2]).toEqual({ index: 3, kind: 'passive', label: 'Passive / Release', secs: 60, round: 1, pose: 'Crow Pose' });
    expect(q[3]).toEqual({ index: 4, kind: 'active', label: 'Active / Engage', secs: 30, round: 2, pose: 'L-Sit' });
    expect(q[5]).toEqual({ index: 6, kind: 'active', label: 'Active / Engage', secs: 30, round: 3, pose: 'Crow Pose' });
    expect(q.map((s) => s.index)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('builds an Increasing Range of Motion queue with prePassive, active, and passive per cycle', () => {
    const protocol: TimerProtocol = {
      ...TIMER_PROTOCOLS.rom,
      rounds: 2,
      prep: 5,
      prePassive: 60,
      active: 30,
      passive: 60,
      poses: ['Pigeon'],
    };

    const q = buildTimerQueue(protocol);
    expect(q).toHaveLength(7); // 1 prep + 2 * 3
    expect(q.map((s) => s.kind)).toEqual(['prep', 'passive', 'active', 'passive', 'passive', 'active', 'passive']);
    expect(q[1]).toMatchObject({ kind: 'passive', secs: 60, round: 1, pose: 'Pigeon' });
    expect(q[2]).toMatchObject({ kind: 'active', secs: 30, round: 1, pose: 'Pigeon' });
    expect(q[3]).toMatchObject({ kind: 'passive', secs: 60, round: 1, pose: 'Pigeon' });
  });

  it('omits zero-duration prep, prePassive, and passive segments', () => {
    const protocol: TimerProtocol = {
      ...TIMER_PROTOCOLS.strength,
      rounds: 2,
      prep: 0,
      prePassive: 0,
      active: 20,
      passive: 0,
      poses: [],
    };

    const q = buildTimerQueue(protocol);
    expect(q).toEqual([
      { index: 1, kind: 'active', label: 'Active / Engage', secs: 20, round: 1, pose: undefined },
      { index: 2, kind: 'active', label: 'Active / Engage', secs: 20, round: 2, pose: undefined },
    ]);
  });
});
