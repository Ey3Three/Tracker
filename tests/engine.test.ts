import { describe, expect, it } from 'vitest';
import { DEFAULT_QUEST_SEED } from '../src/constants';
import { blankLog, computeGame, computeStats, evaluateQuest, extractQuestions } from '../src/engine';
import { PoseGoal, PracticeLog, QuestRecord } from '../src/types';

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
});
