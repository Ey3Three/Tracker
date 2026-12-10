import { describe, expect, it } from 'vitest';
import { blankLog } from '../src/engine';
import { emptyWorkspace, mergeWorkspaces, parseWorkspace, StoredLog, Workspace } from '../src/sync/model';

const logAt = (date: string, updatedAt: string, notes = '', pageId: string | null = null): StoredLog => ({ ...blankLog(date), notes, updatedAt, pageId });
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
});

describe('focus sessions', () => {
  it('keeps every session from both copies and the Notion link', async () => {
    const { emptyWorkspace, mergeWorkspaces } = await import('../src/sync/model');
    const a = emptyWorkspace();
    const b = emptyWorkspace();
    const s1 = { id: 'focus-1', block: 'Study', start: '2026-12-09T20:00:00.000Z', end: '2026-12-09T20:25:00.000Z', minutes: 25, updatedAt: '2026-12-09T20:25:00.000Z', pageId: null };
    a.focus[s1.id] = s1;
    b.focus[s1.id] = { ...s1, pageId: 'abc' };
    b.focus['focus-2'] = { ...s1, id: 'focus-2', block: 'Deep Work' };
    const m = mergeWorkspaces(a, b);
    expect(Object.keys(m.focus).sort()).toEqual(['focus-1', 'focus-2']);
    expect(m.focus['focus-1'].pageId).toBe('abc');
  });
});
