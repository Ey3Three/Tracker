// Daily sync between the app's private gist and the Yoga Journey databases in Notion.
// Run by .github/workflows/notion-sync.yml. Locally: NOTION_TOKEN=… GIST_TOKEN=… npm run notion:sync [-- --dry-run]
//
// What it does, in order:
//  1. Reads the gist the app syncs to (yoga-journey.json) and the five Notion databases.
//  2. Logs and pose goals: whichever side changed last wins. New ones in the app are created in Notion,
//     ones added or edited in Notion come back to the app, deletions on either side are carried over
//     (Notion deletions go to Trash, where they can be restored).
//  3. Works out XP, level, rest tokens, quest progress and badges with the app's own engine and writes
//     them to the Stats row, the quest and the Badges database.
//  4. Merges the result back into the gist (keeping anything the app saved meanwhile).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeGame, parseDate, todayKey } from '../src/engine';
import { findGist, readGist, writeGist } from '../src/sync/gist';
import { emptyWorkspace, later, mergeWorkspaces, StoredGoal, StoredLog, Workspace } from '../src/sync/model';
import { GoalRating, GoalStatus, MoodKey, PoseGoal, PracticeLog, QuestRecord } from '../src/types';

const LOGS_DS = process.env.NOTION_LOGS_DS || '64535ba1-2538-48c7-a720-e2d9ffd814e9';
const GOALS_DS = process.env.NOTION_GOALS_DS || '9c80a666-4208-4707-871c-8c7567c7aa3e';
const STATS_DS = process.env.NOTION_STATS_DS || 'b1a5bcd1-d3ba-4293-bab8-ad75759dddd1';
const QUESTS_DS = process.env.NOTION_QUESTS_DS || '41bda0eb-6b0e-815f-9c3c-000b786836b6';
const BADGES_DS = process.env.NOTION_BADGES_DS || '41bda0eb-6b0e-81e2-94a2-000b75beda43';
const STATS_PAGE = process.env.NOTION_STATS_PAGE || '3e6da0eb6b0e8185ad1fff27301f49f4';

const NOTION_VERSION = '2025-09-03';
const DRY = process.argv.includes('--dry-run');
const NOTION_TOKEN = process.env.NOTION_TOKEN || '';
const GIST_TOKEN = process.env.GIST_TOKEN || '';

const NOTION_MOOD: Record<MoodKey, string> = {
  energized: '⚡ Energized',
  peaceful: '😌 Peaceful',
  strong: '💪 Strong',
  open: '🤸 Open',
  tired: '😴 Tired',
};
const MOOD_FROM_NOTION = Object.fromEntries(Object.entries(NOTION_MOOD).map(([k, v]) => [v, k])) as Record<string, MoodKey>;

const log = (...a: unknown[]) => console.log(...a);
const plain = (id: string | null | undefined) => String(id || '').replace(/-/g, '');

// ---------- Notion REST ----------
async function notion(path: string, method = 'GET', body?: unknown): Promise<any> {
  for (let attempt = 0; attempt < 5; attempt++) {
    let res: Response;
    try {
      res = await fetch(`https://api.notion.com/v1${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${NOTION_TOKEN}`,
          'Notion-Version': NOTION_VERSION,
          'Content-Type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      if (attempt < 4) {
        const wait = 2 ** attempt;
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
      throw new Error(`Notion ${method} ${path} network error: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get('retry-after')) || 2 ** attempt;
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const hint = res.status === 404 || res.status === 403
        ? ' Is the Yoga Journey sync integration connected to this database in Notion (••• → Connections)?'
        : '';
      throw new Error(`Notion ${method} ${path} failed (${res.status}): ${json.message || res.statusText}.${hint}`);
    }
    return json;
  }
  throw new Error(`Notion ${method} ${path} kept failing; try again later.`);
}

async function queryAll(ds: string): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | undefined;
  do {
    const res = await notion(`/data_sources/${ds}/query`, 'POST', { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    out.push(...res.results.filter((p: any) => !p.in_trash && !p.archived));
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);
  return out;
}

type Schema = Record<string, string>; // property name -> type
async function schemaOf(ds: string): Promise<Schema> {
  const res = await notion(`/data_sources/${ds}`);
  return Object.fromEntries(Object.entries(res.properties || {}).map(([k, v]: [string, any]) => [k, v.type]));
}

// ---------- reading properties ----------
const richText = (arr: any[] | undefined) => (arr || []).map((t: any) => t.plain_text || '').join('');
function read(page: any, name: string): any {
  const p = page.properties?.[name];
  if (!p) return null;
  switch (p.type) {
    case 'title': return richText(p.title);
    case 'rich_text': return richText(p.rich_text);
    case 'number': return p.number;
    case 'select': return p.select?.name ?? null;
    case 'status': return p.status?.name ?? null;
    case 'multi_select': return (p.multi_select || []).map((o: any) => o.name);
    case 'date': return p.date?.start ? String(p.date.start).slice(0, 10) : null;
    case 'checkbox': return !!p.checkbox;
    case 'relation': return (p.relation || []).map((r: any) => plain(r.id));
    default: return null;
  }
}

// ---------- writing properties ----------
function chunks(s: string) {
  const out = [];
  for (let i = 0; i < s.length; i += 1900) out.push({ type: 'text', text: { content: s.slice(i, i + 1900) } });
  return out;
}
function write(schema: Schema, values: Record<string, any>): Record<string, any> {
  const props: Record<string, any> = {};
  Object.entries(values).forEach(([name, v]) => {
    const type = schema[name];
    if (!type) return; // property not in this database: skip rather than fail
    switch (type) {
      case 'title': props[name] = { title: chunks(String(v ?? '')) }; break;
      case 'rich_text': props[name] = { rich_text: chunks(String(v ?? '')) }; break;
      case 'number': props[name] = { number: typeof v === 'number' ? v : null }; break;
      case 'select': props[name] = { select: v ? { name: String(v) } : null }; break;
      case 'status': if (v) props[name] = { status: { name: String(v) } }; break;
      case 'multi_select': props[name] = { multi_select: (v || []).map((n: string) => ({ name: String(n).replace(/,/g, ' ') })) }; break;
      case 'date': props[name] = { date: v ? { start: v } : null }; break;
      case 'checkbox': props[name] = { checkbox: !!v }; break;
      case 'relation': props[name] = { relation: (v || []).map((id: string) => ({ id })) }; break;
    }
  });
  return props;
}

// ---------- logs ----------
export function parseRatings(s: string): Record<string, GoalRating> {
  const out: Record<string, GoalRating> = {};
  String(s || '').split(/\s*;\s*/).forEach((part) => {
    const m = part.trim().match(/^(.+?)\s+([1-5])\/5(?:\s*\(restriction:\s*(.*)\))?$/i);
    if (m) out[m[1].trim()] = { ability: Number(m[2]), restriction: (m[3] || '').trim() };
  });
  return out;
}
export function formatRatings(g: Record<string, GoalRating>): string {
  return Object.entries(g || {})
    .filter(([, v]) => v && v.ability)
    .map(([pose, v]) => {
      const r = String(v.restriction || '').replace(/;/g, ',').trim();
      return `${pose.replace(/;/g, ',').trim()} ${v.ability}/5${r ? ` (restriction: ${r})` : ''}`;
    })
    .join('; ');
}

export function logFromPage(p: any): StoredLog | null {
  const date = read(p, 'Date');
  if (!date) return null;
  const rawIntensity = read(p, 'Intensity');
  const parsedIntensity = rawIntensity !== null && rawIntensity !== '' ? Number(rawIntensity) : NaN;
  const intensity = Number.isFinite(parsedIntensity) ? parsedIntensity : null;
  return {
    date,
    duration: read(p, 'Duration (min)'),
    style: read(p, 'Style'),
    mood: MOOD_FROM_NOTION[read(p, 'Mood')] || null,
    intensity,
    peaks: read(p, 'Skills / Peak Poses') || [],
    pain: !!read(p, 'Pain?'),
    painAreas: read(p, 'Pain Areas') || [],
    severity: read(p, 'Pain Severity (1-10)'),
    painNotes: read(p, 'Pain Notes') || '',
    notes: read(p, 'Notes') || '',
    felt: read(p, 'Felt It') || [],
    questions: read(p, 'Questions') || '',
    goals: parseRatings(read(p, 'Goal Ratings') || ''),
    pageId: plain(p.id),
    updatedAt: p.last_edited_time,
  };
}
export function logValues(l: PracticeLog): Record<string, any> {
  const d = parseDate(l.date);
  return {
    Session: `${d.getMonth() + 1}/${d.getDate()}`,
    Date: l.date,
    'Duration (min)': l.duration,
    '75+ min': !!(l.duration && l.duration >= 75),
    Style: l.style,
    Mood: l.mood ? NOTION_MOOD[l.mood] : null,
    Intensity: l.intensity ? String(l.intensity) : null,
    'Skills / Peak Poses': l.peaks,
    'Pain?': l.pain,
    'Pain Areas': l.pain ? l.painAreas : [],
    'Pain Severity (1-10)': l.pain ? l.severity : null,
    'Pain Notes': l.pain ? l.painNotes : '',
    Notes: l.notes,
    Stats: [STATS_PAGE],
    'Felt It': l.felt || [],
    Questions: l.questions || '',
    'Goal Ratings': formatRatings(l.goals),
  };
}

// ---------- goals ----------
export function goalFromPage(p: any): StoredGoal {
  const pose = read(p, 'Pose') || 'Untitled pose';
  const steps = String(read(p, 'Ladder') || '').split(/\s*(?:→|->)\s*/).map((s) => s.trim()).filter(Boolean);
  const rawStatus = read(p, 'Status');
  const status: GoalStatus = rawStatus === 'Active' || rawStatus === 'Achieved' || rawStatus === 'Paused' ? rawStatus : 'Active';
  return {
    id: plain(p.id),
    pageId: plain(p.id),
    pose,
    steps: steps.length ? steps : [pose],
    step: Math.max(1, Math.round(Number(read(p, 'Current Step')) || 1)),
    status,
    focus: read(p, 'Focus') || '',
    started: read(p, 'Started') || todayKey(),
    lastStepUp: read(p, 'Last Step Up'),
    updatedAt: p.last_edited_time,
  };
}
export const goalValues = (g: PoseGoal) => ({
  Pose: g.pose,
  Ladder: g.steps.join(' → '),
  'Current Step': g.step,
  Status: g.status,
  Focus: g.focus,
  Started: g.started || null,
  'Last Step Up': g.lastStepUp,
});

// ---------- main ----------
async function main() {
  if (!NOTION_TOKEN) throw new Error('Set the NOTION_TOKEN secret (a Notion integration with read and update access).');
  if (!GIST_TOKEN) throw new Error('Set the GIST_TOKEN secret (the same GitHub token the app uses, with the gist scope).');
  const counts = { logsToNotion: 0, logsFromNotion: 0, logsTrashed: 0, goalsToNotion: 0, goalsFromNotion: 0, goalsTrashed: 0, badges: 0 };

  const gistId = await findGist(GIST_TOKEN);
  const start: Workspace = (gistId && (await readGist(GIST_TOKEN, gistId))) || emptyWorkspace();
  log(gistId ? `Gist ${gistId}: ${Object.keys(start.logs).length} logs, ${Object.keys(start.goals).length} goals` : 'No gist yet; starting from Notion.');
  const ws: Workspace = structuredClone(start);
  const now = new Date().toISOString();

  const [logSchema, goalSchema, statsSchema, questSchema, badgeSchema] = await Promise.all(
    [LOGS_DS, GOALS_DS, STATS_DS, QUESTS_DS, BADGES_DS].map(schemaOf),
  );
  const [logPages, goalPages, statsPages, questPages, badgePages] = await Promise.all(
    [LOGS_DS, GOALS_DS, STATS_DS, QUESTS_DS, BADGES_DS].map(queryAll),
  );

  // A read that comes back empty while the app holds linked items means Notion access is broken, not that
  // everything was deleted. Stop before removing anything.
  if (!logPages.length && Object.values(ws.logs).some((l) => l.pageId)) {
    throw new Error('Notion returned no practice logs. Check that the integration is connected to Yoga Practice Logs; nothing was changed.');
  }
  if (!goalPages.length && Object.values(ws.goals).some((g) => g.pageId)) {
    throw new Error('Notion returned no pose goals. Check that the integration is connected to Pose Goals; nothing was changed.');
  }

  let createdAnyPage = false;
  let wroteGist = false;

  try {
    // ----- logs (one per date) -----
    const notionLogs = new Map<string, StoredLog>();
    logPages.map(logFromPage).forEach((l) => {
      if (!l) return;
      const cur = notionLogs.get(l.date);
      if (cur) {
        const keepNew = later(l.updatedAt, cur.updatedAt);
        const kept = keepNew ? l : cur;
        const skipped = keepNew ? cur : l;
        console.warn(
          `Warning: duplicate Notion practice log pages for Date ${l.date} — keeping ${kept.pageId} (${kept.updatedAt}) and ignoring ${skipped.pageId} (${skipped.updatedAt}).`,
        );
      }
      if (!cur || later(l.updatedAt, cur.updatedAt)) notionLogs.set(l.date, l);
    });
    const dates = new Set([...notionLogs.keys(), ...Object.keys(ws.logs), ...Object.keys(ws.deletedLogs)]);
    for (const date of [...dates].sort()) {
      const n = notionLogs.get(date);
      const g = ws.logs[date];
      const del = ws.deletedLogs[date];
      if (!g && del) {
        if (n && !later(n.updatedAt, del)) {
          log(`Trash log ${date}`);
          if (!DRY) await notion(`/pages/${n.pageId}`, 'PATCH', { in_trash: true });
          counts.logsTrashed++;
        } else if (n) {
          ws.logs[date] = n; // edited in Notion after the app deleted it: keep it
          delete ws.deletedLogs[date];
          counts.logsFromNotion++;
        }
      } else if (g && !n) {
        if (g.pageId) {
          // It had a Notion page that is gone now: deleted in Notion.
          delete ws.logs[date];
          ws.deletedLogs[date] = now;
          log(`Log ${date} was deleted in Notion; removing it from the app.`);
        } else {
          log(`Create log ${date}`);
          if (!DRY) {
            const vals = logValues(g);
            const props = write(logSchema, vals);
            Object.keys(props).forEach((k) => (vals as any)[k] === null && delete props[k]);
            const res = await notion('/pages', 'POST', { parent: { type: 'data_source_id', data_source_id: LOGS_DS }, properties: props });
            ws.logs[date] = { ...g, pageId: plain(res.id), updatedAt: res.last_edited_time || g.updatedAt };
            createdAnyPage = true;
          }
          counts.logsToNotion++;
        }
      } else if (g && n) {
        if (later(g.updatedAt, n.updatedAt)) {
          log(`Update log ${date} in Notion`);
          let editedAt = g.updatedAt;
          if (!DRY) {
            const res = await notion(`/pages/${n.pageId}`, 'PATCH', { properties: write(logSchema, logValues(g)) });
            if (res?.last_edited_time) editedAt = res.last_edited_time;
          }
          ws.logs[date] = { ...g, pageId: n.pageId, updatedAt: editedAt };
          counts.logsToNotion++;
        } else if (later(n.updatedAt, g.updatedAt)) {
          ws.logs[date] = n;
          counts.logsFromNotion++;
        } else if (g.pageId !== n.pageId) {
          ws.logs[date] = { ...g, pageId: n.pageId };
        }
      } else if (n) {
        ws.logs[date] = n;
        counts.logsFromNotion++;
      }
    }

    // ----- pose goals -----
    const notionGoals = new Map(goalPages.map((p) => [plain(p.id), goalFromPage(p)]));
    const claimed = new Set<string>();
    for (const [id, g] of Object.entries({ ...ws.goals })) {
      const pid = g.pageId || (notionGoals.has(id) ? id : null);
      const n = pid ? notionGoals.get(pid) : undefined;
      if (pid) claimed.add(pid);
      if (!pid) {
        log(`Create goal ${g.pose}`);
        if (!DRY) {
          const vals = goalValues(g);
          const res = await notion('/pages', 'POST', { parent: { type: 'data_source_id', data_source_id: GOALS_DS }, properties: write(goalSchema, vals) });
          ws.goals[id] = { ...g, pageId: plain(res.id), updatedAt: res.last_edited_time || g.updatedAt };
          createdAnyPage = true;
        }
        counts.goalsToNotion++;
      } else if (!n) {
        delete ws.goals[id];
        ws.deletedGoals[id] = now;
        log(`Goal ${g.pose} was deleted in Notion; removing it from the app.`);
      } else if (later(g.updatedAt, n.updatedAt)) {
        log(`Update goal ${g.pose} in Notion`);
        let editedAt = g.updatedAt;
        if (!DRY) {
          const res = await notion(`/pages/${pid}`, 'PATCH', { properties: write(goalSchema, goalValues(g)) });
          if (res?.last_edited_time) editedAt = res.last_edited_time;
        }
        ws.goals[id] = { ...g, pageId: pid, updatedAt: editedAt };
        counts.goalsToNotion++;
      } else if (later(n.updatedAt, g.updatedAt)) {
        const mergedDates = [
          ...new Set([
            ...(g.stepUpDates ?? []),
            ...(g.lastStepUp ? [g.lastStepUp] : []),
            ...(n.lastStepUp ? [n.lastStepUp] : []),
          ]),
        ].sort();
        ws.goals[id] = {
          ...n,
          id,
          pageId: pid,
          ...(mergedDates.length > 1 || g.stepUpDates ? { stepUpDates: mergedDates } : {}),
        };
        counts.goalsFromNotion++;
      }
    }
    for (const [pid, n] of notionGoals) {
      if (claimed.has(pid)) continue;
      const del = ws.deletedGoals[pid];
      if (del && !later(n.updatedAt, del)) {
        log(`Trash goal ${n.pose}`);
        if (!DRY) await notion(`/pages/${pid}`, 'PATCH', { in_trash: true });
        counts.goalsTrashed++;
      } else {
        ws.goals[pid] = n;
        delete ws.deletedGoals[pid];
        counts.goalsFromNotion++;
      }
    }

    // ----- quest -----
    const quests: QuestRecord[] = questPages
      .map((p) => ({
        id: plain(p.id),
        key: String(read(p, 'Key') || '').trim(),
        name: read(p, 'Quest') || 'Quest',
        theme: read(p, 'Theme') || '',
        start: read(p, 'Start') || '',
        cp1: read(p, 'Checkpoint I') || '',
        cp2: read(p, 'Checkpoint II') || '',
        end: read(p, 'End') || '',
        status: read(p, 'Status') || 'Upcoming',
        passed: Number(read(p, 'Checkpoints Passed')) || 0,
      }))
      .filter((q) => q.start && q.end)
      .sort((a, b) => a.start.localeCompare(b.start));
    const t = todayKey();
    const quest = quests.find((q) => q.start <= t && q.end >= t) || quests.find((q) => q.start > t) || quests[quests.length - 1];
    if (quest) ws.quest = quest;

    // ----- stats row: rest tokens used come from both sides -----
    const statsPage = statsPages.find((p) => plain(p.id) === STATS_PAGE) || statsPages[0];
    const usedInNotion = String((statsPage && read(statsPage, 'Rest Tokens Used')) || '').split(/[\s,]+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
    ws.restUsed = [...new Set([...ws.restUsed, ...usedInNotion])].sort();

    // ----- game numbers, worked out by the app's own engine -----
    const game = computeGame(
      new Map(Object.entries(ws.logs)),
      Object.values(ws.goals),
      ws.quest,
      new Set(ws.restUsed),
    );
    const used = ws.restUsed.join(', ');
    if (statsPage) {
      const have = { xp: read(statsPage, 'XP'), level: read(statsPage, 'Level'), tokens: read(statsPage, 'Rest Tokens'), used: read(statsPage, 'Rest Tokens Used') || '' };
      if (have.xp !== game.xp || have.level !== game.level || have.tokens !== game.tokens || have.used !== used) {
        log(`Stats: XP ${game.xp}, level ${game.level}, rest tokens ${game.tokens}`);
        if (!DRY) await notion(`/pages/${plain(statsPage.id)}`, 'PATCH', { properties: write(statsSchema, { XP: game.xp, Level: game.level, 'Rest Tokens': game.tokens, 'Rest Tokens Used': used }) });
      }
    }
    if (quest && quest.status !== 'Complete' && (quest.status !== game.quest.status || quest.passed !== game.quest.passedCps)) {
      log(`Quest ${quest.name}: ${game.quest.status}, ${game.quest.passedCps} checkpoints`);
      if (!DRY) await notion(`/pages/${quest.id}`, 'PATCH', { properties: write(questSchema, { Status: game.quest.status, 'Checkpoints Passed': game.quest.passedCps }) });
      ws.quest = { ...quest, status: game.quest.status, passed: game.quest.passedCps };
    }
    const haveBadges = new Set(badgePages.map((p) => String(read(p, 'Key') || '').trim()));
    for (const b of game.badges.filter((x) => x.date && !haveBadges.has(x.key))) {
      log(`Badge earned: ${b.name}`);
      if (!DRY) {
        await notion('/pages', 'POST', {
          parent: { type: 'data_source_id', data_source_id: BADGES_DS },
          icon: { type: 'emoji', emoji: b.icon },
          properties: write(badgeSchema, { Badge: b.name, Key: b.key, Category: b.cat, Icon: b.icon, Description: b.desc, Earned: b.date }),
        });
      }
      counts.badges++;
    }

    // ----- save back to the gist, keeping anything the app saved while this ran -----
    ws.notionSyncedAt = now;
    if (DRY) {
      log('Dry run: nothing written.', counts);
      return;
    }
    const fresh = (gistId && (await readGist(GIST_TOKEN, gistId))) || emptyWorkspace();
    const merged = mergeWorkspaces(fresh, ws);
    merged.notionSyncedAt = now;
    merged.quest = ws.quest;
    merged.restUsed = [...new Set([...merged.restUsed, ...ws.restUsed])].sort();
    await writeGist(GIST_TOKEN, gistId, merged);
    wroteGist = true;
    log('Done.', counts);
  } finally {
    if (!DRY && !wroteGist && createdAnyPage) {
      try {
        const fresh = (gistId && (await readGist(GIST_TOKEN, gistId))) || emptyWorkspace();
        const partial = mergeWorkspaces(fresh, ws);
        await writeGist(GIST_TOKEN, gistId, partial);
        log('Saved newly created Notion page links to the gist after partial failure.');
      } catch (saveErr) {
        console.error('Could not save newly created page links after failure:', saveErr instanceof Error ? saveErr.message : saveErr);
      }
    }
  }
}

const isMain =
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
