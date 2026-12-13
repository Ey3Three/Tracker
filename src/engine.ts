import {
  GOAL_DAYS,
  GOAL_MAX,
  GOAL_MIN,
  MILESTONES,
  TITLES,
  TOKEN_EVERY,
  TOKEN_MAX,
  XP_VALUES,
} from './constants';
import {
  BadgeItem,
  GameSummary,
  PoseGoal,
  PracticeLog,
  PracticeStats,
  QuestBlock,
  QuestCondition,
  QuestEvaluation,
  QuestRecord,
  TimerProtocol,
} from './types';

// ---------- Date Helpers (local time) ----------
export const pad = (n: number): string => String(n).padStart(2, '0');

export const dateKey = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const parseDate = (k: string): Date => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (d: Date, n: number): Date => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

export const mondayOf = (d: Date): Date => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return addDays(x, -((x.getDay() + 6) % 7));
};

export const todayKey = (): string => dateKey(new Date());

export const formatLongDate = (k: string): string =>
  parseDate(k).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

export const formatShortDate = (k: string): string =>
  parseDate(k).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export const slugify = (s: string): string =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export function blankLog(date: string): PracticeLog {
  return {
    date,
    duration: null,
    style: null,
    mood: null,
    intensity: null,
    peaks: [],
    pain: false,
    painAreas: [],
    severity: null,
    painNotes: '',
    notes: '',
    felt: [],
    questions: '',
    goals: {},
  };
}

// ---------- Stats ----------
export function computeStats(
  logs: Map<string, PracticeLog>,
  restUsed: Set<string>,
  today: string = todayKey(),
): PracticeStats {
  const t = today;
  const now = parseDate(t);
  const days = [...logs.keys()].filter((d) => d <= t).sort();
  const perWeek = new Map<string, number>();
  days.forEach((d) => {
    const w = dateKey(mondayOf(parseDate(d)));
    perWeek.set(w, (perWeek.get(w) || 0) + 1);
  });

  const thisWeek = dateKey(mondayOf(now));
  const weekCount = perWeek.get(thisWeek) || 0;

  const ok = (k: string) => (perWeek.get(k) || 0) >= GOAL_MIN || restUsed.has(k);
  let cur = ok(thisWeek) ? 1 : 0;
  let c = addDays(mondayOf(now), -7);
  while (ok(dateKey(c))) {
    cur++;
    c = addDays(c, -7);
  }

  let best = 0;
  let run = 0;
  let met = 0;
  let total = 0;
  if (days.length) {
    for (let w = mondayOf(parseDate(days[0])); w <= mondayOf(now); w = addDays(w, 7)) {
      const k = dateKey(w);
      const n = perWeek.get(k) || 0;
      const isCur = k === thisWeek;
      if (ok(k)) {
        run++;
        best = Math.max(best, run);
      } else if (!isCur) {
        run = 0;
      }
      if (!isCur || n >= GOAL_MIN) {
        total++;
        if (n >= GOAL_MIN) met++;
      }
    }
  }

  const y = now.getFullYear();
  const m = now.getMonth();
  const pre = `${y}-${pad(m + 1)}`;
  const monthCount = days.filter((d) => d.startsWith(pre)).length;
  let target = 0;
  let maxDays = 0;
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  for (let d = 1; d <= daysInMonth; d++) {
    const wd = new Date(y, m, d).getDay();
    if ([1, 3, 5].includes(wd)) target++;
    if (GOAL_DAYS.includes(wd)) maxDays++;
  }

  const minutes = [...logs.values()]
    .filter((l) => l.date <= t)
    .reduce((s, l) => s + Math.max(0, Number(l.duration) || 0), 0);
  return {
    days,
    perWeek,
    thisWeek,
    weekCount,
    cur,
    best,
    met,
    total,
    monthCount,
    target,
    maxDays,
    minutes,
  };
}

// ---------- Game Layer ----------
export function sessionXP(l: PracticeLog): number {
  const wd = parseDate(l.date).getDay();
  const checks = Object.values(l.goals || {}).filter((v) => v && v.ability).length;
  const refl = Math.min(
    XP_VALUES.reflectMax,
    (String(l.notes || '').trim() ? XP_VALUES.reflect : 0) +
      ((l.felt || []).length ? XP_VALUES.reflect : 0) +
      (String(l.questions || '').trim() ? XP_VALUES.reflect : 0),
  );
  return (GOAL_DAYS.includes(wd) ? XP_VALUES.goalDay : XP_VALUES.otherDay) + XP_VALUES.checkIn * checks + refl;
}

export const xpNeededForLevel = (n: number): number => Math.min(300, 100 + 20 * (n - 1));

export function levelForXP(xp: number): { level: number; into: number; span: number } {
  let level = 1;
  let base = 0;
  while (xp >= base + xpNeededForLevel(level)) {
    base += xpNeededForLevel(level);
    level++;
  }
  return { level, into: xp - base, span: xpNeededForLevel(level) };
}

export const titleForLevel = (level: number): string => {
  const matched = TITLES.filter(([n]) => level >= n);
  return matched[matched.length - 1]?.[1] ?? 'Seeker';
};

const isGentle = (l: PracticeLog): boolean =>
  l.style === 'Yin' || l.style === 'Restorative' || (!!l.duration && l.duration <= 45);

export function evaluateQuest(
  quest: QuestRecord,
  logs: Map<string, PracticeLog>,
  goals: PoseGoal[],
  restUsed: Set<string>,
  today: string = todayKey(),
): QuestEvaluation {
  const t = today;
  const start = parseDate(quest.start);
  const activeGoals = goals.filter((g) => g.status === 'Active');
  const all = [...logs.values()].filter((l) => l.date <= t);

  const blocks: QuestBlock[] = [0, 1, 2].map((i) => {
    const bs = addDays(start, 28 * i);
    const bk = dateKey(bs);
    const ek = dateKey(addDays(bs, 27));
    const weeks = [0, 1, 2, 3].map((j) => {
      const w = dateKey(addDays(bs, 7 * j));
      const we = dateKey(addDays(bs, 7 * j + 6));
      const L = all.filter((l) => l.date >= w && l.date <= we);
      const weekActive = activeGoals
        .filter((g) => !g.started || g.started <= we)
        .map((g) => g.pose);
      return {
        w,
        over: we < t,
        started: w <= t,
        sessions: L.length >= GOAL_MIN || restUsed.has(w),
        checks: weekActive.length
          ? weekActive.every((p) => L.some((l) => l.goals && l.goals[p] && l.goals[p].ability))
          : L.length > 0,
        gentle: L.some(isGentle),
      };
    });

    const pain = all.filter((l) => l.date >= bk && l.date <= ek && l.pain).length;
    const weekly = (
      label: string,
      f: (x: (typeof weeks)[number]) => boolean,
    ): QuestCondition => ({
      label,
      n: weeks.filter(f).length,
      of: 4,
      fail: weeks.some((x) => x.over && !f(x)),
      done: weeks.every(f),
    });

    const conds: QuestCondition[] = [
      weekly('3+ sessions every week (rest token counts)', (x) => x.sessions),
      weekly('Check in on every pose goal each week', (x) => x.checks),
      {
        label: 'Pain-flagged sessions, max 1',
        n: pain,
        of: 1,
        fail: pain > 1,
        done: pain <= 1,
        inverse: true,
      },
      weekly('A gentle session each week (Yin, Restorative or ≤45 min)', (x) => x.gentle),
    ];

    const ended = ek < t;
    const failed = conds.some((c) => c.fail);
    const state: QuestBlock['state'] =
      bk > t ? 'upcoming' : failed ? 'failed' : ended ? 'passed' : 'active';
    return { i, bk, ek, conds, state };
  });

  const stepped = goals.some((g) => {
    const dates = g.stepUpDates && g.stepUpDates.length ? g.stepUpDates : g.lastStepUp ? [g.lastStepUp] : [];
    return dates.some((d) => d >= quest.start && d <= quest.end);
  });
  const passedCps = blocks.slice(0, 2).filter((b) => b.state === 'passed').length;
  const complete = blocks.every((b) => b.state === 'passed') && stepped;
  const status =
    t < quest.start ? 'Upcoming' : complete ? 'Complete' : t > quest.end ? 'Missed' : 'Active';
  const days = Math.max(1, Math.round((parseDate(quest.end).getTime() - start.getTime()) / 864e5) + 1);
  const elapsedDays = Math.round((parseDate(t).getTime() - start.getTime()) / 864e5);
  const el = Math.max(0, Math.min(days, elapsedDays + 1));
  const week =
    t < quest.start
      ? 0
      : Math.min(12, Math.floor(elapsedDays / 7) + 1);

  return { blocks, stepped, passedCps, complete, status, frac: el / days, week };
}

export function computeBodyScore(logs: Map<string, PracticeLog>, today: string = todayKey()): number {
  let b = 70;
  const t = parseDate(today);
  for (let i = 59; i >= 0; i--) {
    const l = logs.get(dateKey(addDays(t, -i)));
    if (!l) {
      if (i > 0) b += 5;
    } else if (l.pain) {
      b -= l.severity ? 8 * l.severity : 20;
    } else {
      b += l.style === 'Yin' || l.style === 'Restorative' ? 20 : 10;
    }
    b = Math.max(0, Math.min(100, b));
  }
  return Math.round(b);
}

export function buildBadgeList(
  earned: Map<string, string>,
  quest: QuestRecord,
  goals: PoseGoal[],
): BadgeItem[] {
  const qk = quest.key;
  const qn = quest.name;
  const defs = [
    ...MILESTONES.map((m, i) => ({
      key: `streak-${m}`,
      icon: ['🔥', '🔥', '☀️', '🌕', '👑'][i],
      name: `${m}-Week Streak`,
      cat: 'Streak',
      desc: `${m} weeks in a row at 3+ sessions`,
    })),
    {
      key: 'full-week',
      icon: '🌟',
      name: 'Full Week',
      cat: 'Practice',
      desc: 'All 4 goal days in one week',
    },
    {
      key: 'tabata',
      icon: '⏱️',
      name: 'Interval Tested',
      cat: 'Practice',
      desc: 'Logged a Building Strength or Range of Motion timer session',
    },
    {
      key: 'step-up',
      icon: '🪜',
      name: 'First Step Up',
      cat: 'Skill',
      desc: 'Moved up a pose ladder',
    },
    ...(() => {
      const seen = new Set<string>();
      return goals
        .filter((g) => g.status !== 'Paused')
        .map((g) => ({
          key: `summit-${slugify(g.pose) || g.id}`,
          icon: '⛰️',
          name: `${g.pose} Summit`,
          cat: 'Skill',
          desc: `Reached the top of the ${g.pose} ladder`,
        }))
        .filter((b) => {
          if (seen.has(b.key)) return false;
          seen.add(b.key);
          return true;
        });
    })(),
    {
      key: 'pain-free-month',
      icon: '🌿',
      name: 'Pain-Free Month',
      cat: 'Body',
      desc: 'A month with 8+ sessions and no pain flags',
    },
    {
      key: 'reflective',
      icon: '📓',
      name: 'Reflective',
      cat: 'Reflection',
      desc: 'Notes on 10 sessions',
    },
    {
      key: 'curious',
      icon: '❓',
      name: 'Curious Mind',
      cat: 'Reflection',
      desc: '10 questions to explore',
    },
    {
      key: `${qk}-1`,
      icon: '🧱',
      name: `${qn} I`,
      cat: 'Quest',
      desc: 'Passed Checkpoint I',
    },
    {
      key: `${qk}-2`,
      icon: '🧱',
      name: `${qn} II`,
      cat: 'Quest',
      desc: 'Passed Checkpoint II',
    },
    {
      key: `${qk}-complete`,
      icon: '🏛️',
      name: `${qn} Complete`,
      cat: 'Quest',
      desc: `Finished the ${qn} quest`,
    },
  ];
  return defs.map((d) => ({ ...d, date: earned.get(d.key) || null }));
}

export function computeGame(
  logs: Map<string, PracticeLog>,
  goals: PoseGoal[],
  questRecord: QuestRecord,
  restUsed: Set<string>,
  today: string = todayKey(),
): GameSummary {
  const s = computeStats(logs, restUsed, today);
  const t = today;
  const thisW = s.thisWeek;
  const sortedLogs = [...logs.values()]
    .filter((l) => l.date <= t)
    .sort((a, b) => a.date.localeCompare(b.date));

  const parts = { sessions: 0, weeks: 0, steps: 0, quest: 0 };
  sortedLogs.forEach((l) => {
    parts.sessions += sessionXP(l);
  });

  const byWeek = new Map<string, string[]>();
  sortedLogs.forEach((l) => {
    const w = dateKey(mondayOf(parseDate(l.date)));
    if (!byWeek.has(w)) byWeek.set(w, []);
    byWeek.get(w)!.push(l.date);
  });

  const earned = new Map<string, string>();
  const earn = (k: string, d: string) => {
    if (!earned.has(k)) earned.set(k, d);
  };

  let tokens = 0;
  let run = 0;
  let streak = 0;
  if (sortedLogs.length) {
    for (
      let w = mondayOf(parseDate(sortedLogs[0].date));
      dateKey(w) <= thisW;
      w = addDays(w, 7)
    ) {
      const k = dateKey(w);
      const ds = byWeek.get(k) || [];
      const n = ds.length;
      const isCur = k === thisW;
      const cov = n < GOAL_MIN && restUsed.has(k);
      if (n >= GOAL_MIN) parts.weeks += XP_VALUES.week;
      if (n >= GOAL_MAX) earn('full-week', ds[GOAL_MAX - 1]);
      if (n >= GOAL_MIN || cov) {
        streak++;
        const d = n >= GOAL_MIN ? ds[GOAL_MIN - 1] : dateKey(addDays(w, 6));
        MILESTONES.forEach((m) => {
          if (streak === m) earn(`streak-${m}`, d);
        });
      } else if (!isCur) {
        streak = 0;
      }
      if (cov) {
        tokens = Math.max(0, tokens - 1);
      } else if (n >= GOAL_MIN) {
        if (++run >= TOKEN_EVERY) {
          run = 0;
          tokens = Math.min(TOKEN_MAX, tokens + 1);
        }
      } else if (!isCur) {
        run = 0;
      }
    }
  }

  goals.forEach((g) => {
    const done =
      g.status === 'Achieved'
        ? g.steps.length
        : Math.max(0, Math.min(g.step, g.steps.length) - 1);
    parts.steps += XP_VALUES.step * done;
    if (done > 0) earn('step-up', g.lastStepUp || t);
    if (g.status === 'Achieved') earn(`summit-${slugify(g.pose) || g.id}`, g.lastStepUp || t);
  });

  let noted = 0;
  let qs = 0;
  sortedLogs.forEach((l) => {
    if (String(l.notes || '').trim() && ++noted === 10) earn('reflective', l.date);
    const before = qs;
    qs += extractLogQuestions(l).length;
    if (before < 10 && qs >= 10) earn('curious', l.date);
    if (/(^|\n)(Tabata:|Building Strength|Increasing Range of Motion)/.test(l.notes || '')) {
      earn('tabata', l.date);
    }
  });

  const months = new Map<string, { n: number; pain: number }>();
  sortedLogs.forEach((l) => {
    const m = l.date.slice(0, 7);
    const v = months.get(m) || { n: 0, pain: 0 };
    v.n++;
    if (l.pain) v.pain++;
    months.set(m, v);
  });
  [...months.entries()].sort().forEach(([m, v]) => {
    const [y, mo] = m.split('-').map(Number);
    const last = dateKey(new Date(y, mo, 0));
    if (last < t && v.n >= 8 && !v.pain) earn('pain-free-month', last);
  });

  const q = evaluateQuest(questRecord, logs, goals, restUsed, today);
  if (q.blocks[0].state === 'passed') {
    parts.quest += XP_VALUES.checkpoint;
    earn(`${questRecord.key}-1`, q.blocks[0].ek);
  }
  if (q.blocks[1].state === 'passed') {
    parts.quest += XP_VALUES.checkpoint;
    earn(`${questRecord.key}-2`, q.blocks[1].ek);
  }
  if (q.complete) {
    parts.quest += XP_VALUES.quest;
    earn(`${questRecord.key}-complete`, q.blocks[2].ek);
  }

  const xp = parts.sessions + parts.weeks + parts.steps + parts.quest;
  const lv = levelForXP(xp);
  const ms = MILESTONES.filter((m) => s.best >= m).length;
  const prevW = dateKey(addDays(parseDate(thisW), -7));
  const prev2 = dateKey(addDays(parseDate(thisW), -14));
  const prevN = s.perWeek.get(prevW) || 0;
  const alive = (s.perWeek.get(prev2) || 0) >= GOAL_MIN || restUsed.has(prev2);
  const offer =
    tokens > 0 &&
    sortedLogs.length > 0 &&
    prevN < GOAL_MIN &&
    !restUsed.has(prevW) &&
    alive
      ? { w: prevW, n: prevN }
      : null;

  return {
    s,
    xp,
    parts,
    ...lv,
    tokens,
    offer,
    earned,
    quest: q,
    ms,
    body: computeBodyScore(logs, today),
    badges: buildBadgeList(earned, questRecord, goals),
  };
}

// ---------- Timer Queue Builder ----------
export type TimerPhaseKind = 'prep' | 'active' | 'passive';

export interface TimerSegment {
  index: number;
  kind: TimerPhaseKind;
  label: string;
  secs: number;
  round: number;
  pose?: string;
}

export function buildTimerQueue(p: TimerProtocol): TimerSegment[] {
  const q: TimerSegment[] = [];
  let idx = 1;
  if (p.prep > 0) {
    q.push({
      index: idx++,
      kind: 'prep',
      label: 'Get ready',
      secs: p.prep,
      round: 0,
    });
  }
  for (let r = 1; r <= p.rounds; r++) {
    const pose = p.poses.length ? p.poses[(r - 1) % p.poses.length] : undefined;
    if (p.prePassive && p.prePassive > 0) {
      q.push({
        index: idx++,
        kind: 'passive',
        label: 'Passive / Release',
        secs: p.prePassive,
        round: r,
        pose,
      });
    }
    q.push({
      index: idx++,
      kind: 'active',
      label: 'Active / Engage',
      secs: p.active,
      round: r,
      pose,
    });
    if (p.passive > 0) {
      q.push({
        index: idx++,
        kind: 'passive',
        label: 'Passive / Release',
        secs: p.passive,
        round: r,
        pose,
      });
    }
  }
  return q;
}

export const formatTimerClock = (s: number): string => {
  const sec = Math.max(0, Math.ceil(s));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

export function extractLogQuestions(l: PracticeLog): string[] {
  const lines = String(l.questions || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  String(l.notes || '')
    .split(/\n|(?<=\?)\s+/)
    .map((s) => s.trim())
    .filter((s) => s.endsWith('?'))
    .forEach((s) => lines.push(s));
  const seen = new Set<string>();
  const out: string[] = [];
  lines.forEach((q) => {
    const k = q.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(q);
    }
  });
  return out;
}

export function extractQuestions(logs: Map<string, PracticeLog>): { q: string; date: string }[] {
  const qs: { q: string; date: string }[] = [];
  [...logs.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .forEach((l) => {
      extractLogQuestions(l).forEach((q) => qs.push({ q, date: l.date }));
    });
  return qs;
}
