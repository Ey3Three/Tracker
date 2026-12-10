// The whole Yoga Journey workspace as it is saved on the device and in the private gist.
// Pure TypeScript: the app and the daily Notion sync (scripts/notion-sync.ts) both use it.
import { DEFAULT_QUEST_SEED } from '../constants';
import { PoseGoal, PracticeLog, QuestRecord } from '../types';

export const GIST_FILE = 'yoga-journey.json';
export const GIST_DESCRIPTION = 'Yoga Journey practice data (private, synced by the app)';

export type StoredLog = PracticeLog & {
  updatedAt: string;          // ISO time of the last change, from the app or Notion
  pageId?: string | null;     // the Notion page, once the daily sync has created it
};

export type StoredGoal = PoseGoal & {
  updatedAt: string;
  pageId?: string | null;
};

/** One finished Pomodoro from a Notion page timer. The Notion sync copies it into Log Database [EB]. */
export interface FocusSession {
  id: string;
  block: string;              // Deep Work, Study or Practice
  start: string;              // ISO time
  end: string;                // ISO time
  minutes: number;
  updatedAt: string;
  pageId?: string | null;     // the review row in Log Database [EB], once synced
}

export interface Workspace {
  version: 1;
  logs: Record<string, StoredLog>;          // by date, one log per day
  deletedLogs: Record<string, string>;      // date -> deletedAt
  goals: Record<string, StoredGoal>;        // by goal id (a Notion page id or goal-<time>)
  deletedGoals: Record<string, string>;     // goal id -> deletedAt
  restUsed: string[];                       // Mondays of weeks covered by a rest token
  quest: QuestRecord;
  focus: Record<string, FocusSession>;      // Pomodoro sessions by id
  notionSyncedAt: string | null;            // last run of the daily Notion sync
}

export const emptyWorkspace = (): Workspace => ({
  version: 1,
  logs: {},
  deletedLogs: {},
  goals: {},
  deletedGoals: {},
  restUsed: [],
  quest: { id: 'foundations', ...DEFAULT_QUEST_SEED },
  focus: {},
  notionSyncedAt: null,
});

const later = (a?: string | null, b?: string | null) => (a || '') > (b || '');

function mergeKeyed<T extends { updatedAt: string; pageId?: string | null }>(
  a: Record<string, T>,
  b: Record<string, T>,
  delA: Record<string, string>,
  delB: Record<string, string>,
) {
  const deleted: Record<string, string> = { ...delA };
  Object.entries(delB).forEach(([k, t]) => { if (later(t, deleted[k])) deleted[k] = t; });
  const items: Record<string, T> = {};
  new Set([...Object.keys(a), ...Object.keys(b)]).forEach((k) => {
    const x = a[k];
    const y = b[k];
    let win = !x ? y : !y ? x : later(y.updatedAt, x.updatedAt) ? y : x;
    // Keep the Notion page link even if the winning copy was made before the page existed.
    const pageId = (x && x.pageId) || (y && y.pageId) || null;
    if (win && pageId && !win.pageId) win = { ...win, pageId };
    if (win && !(deleted[k] && !later(win.updatedAt, deleted[k]))) items[k] = win;
  });
  // A tombstone older than the item it covers is spent: the item was saved again later.
  Object.keys(deleted).forEach((k) => { if (items[k]) delete deleted[k]; });
  return { items, deleted };
}

/** Merges two copies of the workspace. Order does not matter, and merging twice changes nothing. */
export function mergeWorkspaces(a: Workspace, b: Workspace): Workspace {
  const logs = mergeKeyed(a.logs, b.logs, a.deletedLogs, b.deletedLogs);
  const goals = mergeKeyed(a.goals, b.goals, a.deletedGoals, b.deletedGoals);
  const focus = mergeKeyed(a.focus || {}, b.focus || {}, {}, {}).items;
  const restUsed = [...new Set([...a.restUsed, ...b.restUsed])].sort();
  // The quest record comes from Notion through the sync; take the copy that sync saw last.
  const quest = later(b.notionSyncedAt, a.notionSyncedAt) ? b.quest : a.quest;
  return {
    version: 1,
    logs: logs.items,
    deletedLogs: logs.deleted,
    goals: goals.items,
    deletedGoals: goals.deleted,
    restUsed,
    quest: quest || a.quest || b.quest,
    focus,
    notionSyncedAt: later(b.notionSyncedAt, a.notionSyncedAt) ? b.notionSyncedAt : a.notionSyncedAt,
  };
}

/** Reads a workspace from JSON, dropping anything malformed. */
export function parseWorkspace(text: string | null | undefined): Workspace | null {
  if (!text) return null;
  let raw: any;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const ws = emptyWorkspace();
  const isDate = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (raw.logs && typeof raw.logs === 'object') {
    Object.values(raw.logs as Record<string, any>).forEach((l) => {
      if (!l || !isDate(l.date)) return;
      ws.logs[l.date] = {
        duration: null, style: null, mood: null, intensity: null, peaks: [], pain: false, painAreas: [],
        severity: null, painNotes: '', notes: '', felt: [], questions: '', goals: {},
        ...l,
        updatedAt: typeof l.updatedAt === 'string' ? l.updatedAt : '1970-01-01T00:00:00.000Z',
      };
    });
  }
  if (raw.goals && typeof raw.goals === 'object') {
    Object.values(raw.goals as Record<string, any>).forEach((g) => {
      if (!g || typeof g.id !== 'string' || typeof g.pose !== 'string') return;
      ws.goals[g.id] = {
        steps: [g.pose], step: 1, status: 'Active', focus: '', started: '', lastStepUp: null,
        ...g,
        updatedAt: typeof g.updatedAt === 'string' ? g.updatedAt : '1970-01-01T00:00:00.000Z',
      };
    });
  }
  const tomb = (o: any) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  ws.deletedLogs = tomb(raw.deletedLogs);
  ws.deletedGoals = tomb(raw.deletedGoals);
  if (Array.isArray(raw.restUsed)) ws.restUsed = raw.restUsed.filter(isDate);
  if (raw.quest && isDate(raw.quest.start) && isDate(raw.quest.end)) ws.quest = raw.quest;
  if (raw.focus && typeof raw.focus === 'object') {
    Object.values(raw.focus as Record<string, any>).forEach((f) => {
      if (!f || typeof f.id !== 'string' || typeof f.start !== 'string' || typeof f.minutes !== 'number') return;
      ws.focus[f.id] = {
        block: 'Deep Work', end: f.start, pageId: null,
        ...f,
        updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : '1970-01-01T00:00:00.000Z',
      };
    });
  }
  if (typeof raw.notionSyncedAt === 'string') ws.notionSyncedAt = raw.notionSyncedAt;
  return ws;
}

export const sameWorkspace = (a: Workspace, b: Workspace) => JSON.stringify(a) === JSON.stringify(b);
