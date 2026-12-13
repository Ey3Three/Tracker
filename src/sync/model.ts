// The whole Yoga Journey workspace as it is saved on the device and in the private gist.
// Pure TypeScript: the app and the daily Notion sync (scripts/notion-sync.ts) both use it.
import { DEFAULT_QUEST_SEED, MOODS } from '../constants';
import { GoalRating, GoalStatus, MoodKey, PoseGoal, PracticeLog, QuestRecord, QuestStatus } from '../types';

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

export interface Workspace {
  version: 1;
  logs: Record<string, StoredLog>;          // by date, one log per day
  deletedLogs: Record<string, string>;      // date -> deletedAt
  goals: Record<string, StoredGoal>;        // by goal id (a Notion page id or goal-<time>)
  deletedGoals: Record<string, string>;     // goal id -> deletedAt
  restUsed: string[];                       // Mondays of weeks covered by a rest token
  quest: QuestRecord;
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
  notionSyncedAt: null,
});

export function later(a?: string | null, b?: string | null): boolean {
  if (!a) return false;
  if (!b) return true;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isFinite(ta) && Number.isFinite(tb)) return ta > tb;
  if (Number.isFinite(ta)) return true;
  if (Number.isFinite(tb)) return false;
  return a > b;
}

function mergeKeyed<T extends { updatedAt: string; pageId?: string | null }>(
  a: Record<string, T>,
  b: Record<string, T>,
  delA: Record<string, string>,
  delB: Record<string, string>,
) {
  const deleted: Record<string, string> = { ...delA };
  Object.entries(delB).forEach(([k, t]) => {
    if (later(t, deleted[k])) deleted[k] = t;
  });
  const items: Record<string, T> = {};
  [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().forEach((k) => {
    const x = a[k];
    const y = b[k];
    let win = !x ? y : !y ? x : later(y.updatedAt, x.updatedAt) ? y : x;
    // Keep the Notion page link even if the winning copy was made before the page existed.
    const pageId = (x && x.pageId) || (y && y.pageId) || null;
    if (win && pageId && !win.pageId) win = { ...win, pageId };
    if (win && deleted[k] && !later(win.updatedAt, deleted[k])) {
      // Carry the tombstone onto the Notion page id too so cross-device deletions don't resurrect from Notion.
      if (pageId && pageId !== k && later(deleted[k], deleted[pageId])) {
        deleted[pageId] = deleted[k];
      }
    } else if (win) {
      items[k] = win;
    }
  });
  // A tombstone older than the item it covers is spent: the item was saved again later.
  const sortedDeleted: Record<string, string> = {};
  Object.keys(deleted)
    .sort()
    .forEach((k) => {
      if (!items[k]) sortedDeleted[k] = deleted[k];
    });
  return { items, deleted: sortedDeleted };
}

/** Merges two copies of the workspace. Order does not matter, and merging twice changes nothing. */
export function mergeWorkspaces(a: Workspace, b: Workspace): Workspace {
  const logs = mergeKeyed(a.logs, b.logs, a.deletedLogs, b.deletedLogs);
  const goals = mergeKeyed(a.goals, b.goals, a.deletedGoals, b.deletedGoals);
  Object.entries(goals.items).forEach(([k, win]) => {
    const aGoal = a.goals[k];
    const bGoal = b.goals[k];
    const dates = [
      ...new Set([
        ...(aGoal?.stepUpDates ?? []),
        ...(aGoal?.lastStepUp ? [aGoal.lastStepUp] : []),
        ...(bGoal?.stepUpDates ?? []),
        ...(bGoal?.lastStepUp ? [bGoal.lastStepUp] : []),
      ]),
    ].sort();
    if (dates.length > 1 || aGoal?.stepUpDates || bGoal?.stepUpDates) {
      goals.items[k] = { ...win, stepUpDates: dates };
    }
  });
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
    notionSyncedAt: later(b.notionSyncedAt, a.notionSyncedAt) ? b.notionSyncedAt : a.notionSyncedAt,
  };
}

const isDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const VALID_GOAL_STATUSES = new Set<GoalStatus>(['Active', 'Achieved', 'Paused']);
const VALID_QUEST_STATUSES = new Set<QuestStatus>(['Upcoming', 'Active', 'Complete', 'Missed']);

const stringArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

const finiteOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

/** Reads a workspace from JSON, dropping anything malformed. */
export function parseWorkspace(text: string | null | undefined): Workspace | null {
  if (!text) return null;
  let raw: any;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const ws = emptyWorkspace();

  if (raw.logs && typeof raw.logs === 'object' && !Array.isArray(raw.logs)) {
    const parsedLogs: Record<string, StoredLog> = {};
    Object.values(raw.logs as Record<string, any>).forEach((l) => {
      if (!l || typeof l !== 'object' || !isDate(l.date)) return;
      const goals: Record<string, GoalRating> = {};
      if (l.goals && typeof l.goals === 'object' && !Array.isArray(l.goals)) {
        Object.entries(l.goals as Record<string, any>).forEach(([pose, r]) => {
          if (!r || typeof r !== 'object') return;
          goals[pose] = {
            ability: finiteOrNull(r.ability),
            restriction: typeof r.restriction === 'string' ? r.restriction : '',
          };
        });
      }
      parsedLogs[l.date] = {
        date: l.date,
        duration: finiteOrNull(l.duration),
        style: typeof l.style === 'string' ? l.style : null,
        mood: typeof l.mood === 'string' && l.mood in MOODS ? (l.mood as MoodKey) : null,
        intensity: finiteOrNull(l.intensity),
        peaks: stringArray(l.peaks),
        pain: Boolean(l.pain),
        painAreas: stringArray(l.painAreas),
        severity: finiteOrNull(l.severity),
        painNotes: typeof l.painNotes === 'string' ? l.painNotes : '',
        notes: typeof l.notes === 'string' ? l.notes : '',
        felt: stringArray(l.felt),
        questions: typeof l.questions === 'string' ? l.questions : '',
        goals,
        pageId: typeof l.pageId === 'string' ? l.pageId : null,
        updatedAt: typeof l.updatedAt === 'string' ? l.updatedAt : '1970-01-01T00:00:00.000Z',
      };
    });
    Object.keys(parsedLogs).sort().forEach((k) => { ws.logs[k] = parsedLogs[k]; });
  }

  if (raw.goals && typeof raw.goals === 'object' && !Array.isArray(raw.goals)) {
    const parsedGoals: Record<string, StoredGoal> = {};
    Object.values(raw.goals as Record<string, any>).forEach((g) => {
      if (!g || typeof g !== 'object' || typeof g.id !== 'string' || !g.id || typeof g.pose !== 'string') return;
      const steps = stringArray(g.steps).filter(Boolean);
      const stepUpDates = Array.isArray(g.stepUpDates)
        ? [...new Set<string>((g.stepUpDates as unknown[]).filter(isDate))].sort()
        : undefined;
      parsedGoals[g.id] = {
        id: g.id,
        pose: g.pose,
        steps: steps.length ? steps : [g.pose],
        step: typeof g.step === 'number' && Number.isFinite(g.step) ? Math.max(1, Math.round(g.step)) : 1,
        status: VALID_GOAL_STATUSES.has(g.status) ? (g.status as GoalStatus) : 'Active',
        focus: typeof g.focus === 'string' ? g.focus : '',
        started: isDate(g.started) ? g.started : '',
        lastStepUp: isDate(g.lastStepUp) ? g.lastStepUp : null,
        ...(stepUpDates && stepUpDates.length ? { stepUpDates } : {}),
        pageId: typeof g.pageId === 'string' ? g.pageId : null,
        updatedAt: typeof g.updatedAt === 'string' ? g.updatedAt : '1970-01-01T00:00:00.000Z',
      };
    });
    Object.keys(parsedGoals).sort().forEach((k) => { ws.goals[k] = parsedGoals[k]; });
  }

  const tomb = (o: any) => {
    const entries = Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {})
      .filter(([, v]) => typeof v === 'string')
      .sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries) as Record<string, string>;
  };
  ws.deletedLogs = tomb(raw.deletedLogs);
  ws.deletedGoals = tomb(raw.deletedGoals);
  if (Array.isArray(raw.restUsed)) ws.restUsed = [...new Set<string>((raw.restUsed as unknown[]).filter(isDate))].sort();
  if (raw.quest && typeof raw.quest === 'object' && !Array.isArray(raw.quest) && isDate(raw.quest.start) && isDate(raw.quest.end)) {
    const q = raw.quest;
    ws.quest = {
      id: typeof q.id === 'string' && q.id ? q.id : ws.quest.id,
      key: typeof q.key === 'string' && q.key ? q.key : ws.quest.key,
      name: typeof q.name === 'string' && q.name ? q.name : ws.quest.name,
      theme: typeof q.theme === 'string' ? q.theme : '',
      start: q.start,
      cp1: isDate(q.cp1) ? q.cp1 : ws.quest.cp1,
      cp2: isDate(q.cp2) ? q.cp2 : ws.quest.cp2,
      end: q.end,
      status: VALID_QUEST_STATUSES.has(q.status) ? (q.status as QuestStatus) : 'Active',
      passed: typeof q.passed === 'number' && Number.isFinite(q.passed) ? Math.max(0, Math.round(q.passed)) : 0,
    };
  }
  if (typeof raw.notionSyncedAt === 'string') ws.notionSyncedAt = raw.notionSyncedAt;
  return ws;
}

export const sameWorkspace = (a: Workspace, b: Workspace) => JSON.stringify(a) === JSON.stringify(b);
