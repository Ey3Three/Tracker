import { describe, expect, it } from 'vitest';
import { blankLog } from '../src/engine';
import { emptyWorkspace, later, mergeWorkspaces, parseWorkspace, StoredGoal, StoredLog, Workspace } from '../src/sync/model';

const logAt = (date: string, updatedAt: string, notes = '', pageId: string | null = null): StoredLog => ({ ...blankLog(date), notes, updatedAt, pageId });
const goalAt = (id: string, pose: string, updatedAt: string, patch: Partial<StoredGoal> = {}): StoredGoal => ({
  id,
  pose,
  steps: ['Step 1', 'Step 2'],
  step: 1,
  status: 'Active',
  focus: '',
  started: '2026-12-01',
  lastStepUp: null,
  pageId: null,
  updatedAt,
  ...patch,
});
const ws = (patch: Partial<Workspace>): Workspace => ({ ...emptyWorkspace(), ...patch });

describe('mergeWorkspaces', () => {
  it('keeps the copy changed last', () => {
    const a = ws({ logs: { '2026-12-01': logAt('2026-12-01', '2026-12-01T10:00:00Z', 'old') } });
    const b = ws({ logs: { '2026-12-01': logAt('2026-12-01', '2026-12-01T11:00:00Z', 'new') } });
    expect(mergeWorkspaces(a, b).logs['2026-12-01'].notes).toBe('new');
    expect(mergeWorkspaces(b, a).logs['2026-12-01'].notes).toBe('new');
  });

  it('keeps the Notion page link from either side', () => {
    const a = ws({ logs: { '2026-12-01': logAt('2026-12-01', '2026-12-01T11:00:00Z', 'edited') } });
    const b = ws({ logs: { '2026-12-01': logAt('2026-12-01', '2026-12-01T10:00:00Z', 'x', 'abc') } });
    const m = mergeWorkspaces(a, b).logs['2026-12-01'];
    expect(m.notes).toBe('edited');
    expect(m.pageId).toBe('abc');
  });

  it('a deletion beats an older copy and loses to a newer one', () => {
    const del = ws({ deletedLogs: { '2026-12-01': '2026-12-02T00:00:00Z' } });
    const older = ws({ logs: { '2026-12-01': logAt('2026-12-01', '2026-12-01T00:00:00Z') } });
    const newer = ws({ logs: { '2026-12-01': logAt('2026-12-01', '2026-12-03T00:00:00Z') } });
    expect(mergeWorkspaces(older, del).logs['2026-12-01']).toBeUndefined();
    expect(mergeWorkspaces(del, older).logs['2026-12-01']).toBeUndefined();
    expect(mergeWorkspaces(newer, del).logs['2026-12-01']).toBeDefined();
  });

  it('a stale device cannot bring a deleted log back', () => {
    const a = ws({ deletedLogs: { '2026-12-01': '2026-12-02T00:00:00Z' } });
    const stale = ws({ logs: { '2026-12-01': logAt('2026-12-01', '2026-12-01T00:00:00Z') } });
    const once = mergeWorkspaces(a, stale);
    expect(mergeWorkspaces(once, stale).logs['2026-12-01']).toBeUndefined();
  });

  it('joins rest tokens and is stable when merged twice', () => {
    const a = ws({ restUsed: ['2026-11-30'] });
    const b = ws({ restUsed: ['2026-12-07'] });
    const m = mergeWorkspaces(a, b);
    expect(m.restUsed).toEqual(['2026-11-30', '2026-12-07']);
    expect(mergeWorkspaces(m, m)).toEqual(m);
  });

  it('round-trips through JSON and drops broken entries', () => {
    const a = ws({ logs: { '2026-12-01': logAt('2026-12-01', '2026-12-01T10:00:00Z', 'hi') } });
    const raw = JSON.parse(JSON.stringify(a));
    raw.logs.bad = { date: 'nope' };
    const back = parseWorkspace(JSON.stringify(raw))!;
    expect(Object.keys(back.logs)).toEqual(['2026-12-01']);
    expect(back.logs['2026-12-01'].notes).toBe('hi');
  });

  it('records goal deletion tombstone under pageId too so Notion does not resurrect deleted goals', () => {
    const deviceA = ws({
      deletedGoals: { 'goal-1': '2026-12-02T12:00:00.000Z' },
    });
    const deviceB = ws({
      goals: {
        'goal-1': goalAt('goal-1', 'Crow Pose', '2026-12-01T10:00:00.000Z', { pageId: 'notion-page-99' }),
      },
    });
    const mergedAB = mergeWorkspaces(deviceA, deviceB);
    const mergedBA = mergeWorkspaces(deviceB, deviceA);
    expect(mergedAB.goals['goal-1']).toBeUndefined();
    expect(mergedAB.deletedGoals['goal-1']).toBe('2026-12-02T12:00:00.000Z');
    expect(mergedAB.deletedGoals['notion-page-99']).toBe('2026-12-02T12:00:00.000Z');
    expect(mergedBA).toEqual(mergedAB);
  });

  it('compares mixed-precision and offset ISO timestamps numerically', () => {
    expect(later('2026-12-01T10:00:00.500Z', '2026-12-01T10:00:00Z')).toBe(true);
    expect(later('2026-12-01T10:00:00Z', '2026-12-01T10:00:00.500Z')).toBe(false);
    expect(later('2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00Z')).toBe(false);
    expect(later('2026-12-01T09:00:00Z', '2026-12-01T10:00:00+02:00')).toBe(true);

    const a = ws({ logs: { '2026-12-01': logAt('2026-12-01', '2026-12-01T10:00:00Z', 'older') } });
    const b = ws({ logs: { '2026-12-01': logAt('2026-12-01', '2026-12-01T10:00:00.500Z', 'newer') } });
    expect(mergeWorkspaces(a, b).logs['2026-12-01'].notes).toBe('newer');
    expect(mergeWorkspaces(b, a).logs['2026-12-01'].notes).toBe('newer');
  });

  it('sorts keys canonically so JSON.stringify matches regardless of merge order', () => {
    const a = ws({
      logs: {
        '2026-12-03': logAt('2026-12-03', '2026-12-03T10:00:00Z'),
        '2026-12-01': logAt('2026-12-01', '2026-12-01T10:00:00Z'),
      },
    });
    const b = ws({
      logs: {
        '2026-12-01': logAt('2026-12-01', '2026-12-01T10:00:00Z'),
        '2026-12-02': logAt('2026-12-02', '2026-12-02T10:00:00Z'),
      },
    });
    expect(JSON.stringify(mergeWorkspaces(a, b))).toBe(JSON.stringify(mergeWorkspaces(b, a)));
    expect(Object.keys(mergeWorkspaces(a, b).logs)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });

  it('rejects null field overwrites, invalid calendar dates, and malformed quest objects in parseWorkspace', () => {
    const raw = {
      version: 1,
      logs: {
        '2026-12-01': {
          date: '2026-12-01',
          peaks: null,
          painAreas: null,
          felt: null,
          notes: null,
          painNotes: null,
          questions: null,
          goals: null,
          duration: 'bad',
          mood: 'unknown-mood',
          updatedAt: '2026-12-01T10:00:00Z',
        },
        '2026-99-99': { date: '2026-99-99', notes: 'invalid month/day' },
        '2026-02-30': { date: '2026-02-30', notes: 'nonexistent date' },
      },
      goals: {
        'goal-1': {
          id: 'goal-1',
          pose: 'Crow Pose',
          steps: null,
          step: null,
          status: 'Bogus',
          focus: null,
          started: '2026-99-99',
          lastStepUp: '2026-02-30',
        },
      },
      restUsed: ['2026-12-07', '2026-99-99', '2026-02-29'],
      quest: {
        start: '2026-11-23',
        end: '2027-02-14',
        status: 'InvalidStatus',
        passed: 'not-a-number',
        name: null,
      },
    };
    const parsed = parseWorkspace(JSON.stringify(raw))!;
    expect(Object.keys(parsed.logs)).toEqual(['2026-12-01']);
    const l = parsed.logs['2026-12-01'];
    expect(l.peaks).toEqual([]);
    expect(l.painAreas).toEqual([]);
    expect(l.felt).toEqual([]);
    expect(l.notes).toBe('');
    expect(l.painNotes).toBe('');
    expect(l.questions).toBe('');
    expect(l.goals).toEqual({});
    expect(l.duration).toBeNull();
    expect(l.mood).toBeNull();

    const g = parsed.goals['goal-1'];
    expect(g.steps).toEqual(['Crow Pose']);
    expect(g.step).toBe(1);
    expect(g.status).toBe('Active');
    expect(g.focus).toBe('');
    expect(g.started).toBe('');
    expect(g.lastStepUp).toBeNull();

    expect(parsed.restUsed).toEqual(['2026-12-07']);
    expect(parsed.quest.status).toBe('Active');
    expect(parsed.quest.passed).toBe(0);
    expect(parsed.quest.name).toBe('Foundations');
  });
});
