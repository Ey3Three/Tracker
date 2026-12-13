import React from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import {
  GOAL_DAYS,
  GOAL_MIN,
  MILESTONES,
  MONTHS,
  STYLES,
  STYLE_SHADES,
  WK_LABELS,
  XP_VALUES,
} from '../constants';
import {
  addDays,
  dateKey,
  formatLongDate,
  formatShortDate,
  mondayOf,
  todayKey,
} from '../engine';
import { GameSummary, PracticeLog, QuestRecord } from '../types';

interface ProgressViewProps {
  logs: Map<string, PracticeLog>;
  game: GameSummary;
  questRecord: QuestRecord;
  calMonthDate: Date;
  selectedDate: string;
  onChangeCalMonth: (next: Date) => void;
  onOpenLog: (date: string) => void;
  badgeSectionRef: React.RefObject<HTMLElement | null>;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  logs,
  game,
  questRecord,
  calMonthDate,
  selectedDate,
  onChangeCalMonth,
  onOpenLog,
  badgeSectionRef,
}) => {
  const s = game.s;
  const t = todayKey();
  const now = new Date();
  const mon = mondayOf(now);

  // Month progress
  const monthPct = s.target ? Math.min(100, Math.round((100 * s.monthCount) / s.target)) : 0;
  const nextMilestone = MILESTONES.find((m) => m > s.cur);

  // Calendar grid
  const firstOfMonth = new Date(calMonthDate.getFullYear(), calMonthDate.getMonth(), 1);
  const calStart = mondayOf(firstOfMonth);
  const calDays: Date[] = [];
  for (let i = 0; i < 42; i++) {
    const d = addDays(calStart, i);
    if (i >= 35 && d.getMonth() !== calMonthDate.getMonth()) break;
    calDays.push(d);
  }

  // 30-day Style Mix + Felt + Pain
  const since30 = dateKey(addDays(now, -29));
  const recent30 = [...logs.values()].filter((l) => l.date >= since30 && l.date <= t);

  const styleCounts: Record<string, number> = {};
  recent30.forEach((l) => {
    const name = l.style || 'No style';
    styleCounts[name] = (styleCounts[name] || 0) + 1;
  });
  const styleTotal = Object.values(styleCounts).reduce((a, b) => a + b, 0);
  const styleNames = Object.keys(styleCounts).sort((a, b) => styleCounts[b] - styleCounts[a]);
  const shadeForStyle = (name: string) => {
    const idx = STYLES.indexOf(name as (typeof STYLES)[number]);
    return idx >= 0 ? STYLE_SHADES[idx] : '#d4d4d8';
  };

  const feltCounts: Record<string, number> = {};
  const painCounts: Record<string, number> = {};
  recent30.forEach((l) => {
    (l.felt || []).forEach((area) => {
      feltCounts[area] = (feltCounts[area] || 0) + 1;
    });
    if (l.pain) {
      ((l.painAreas || []).length ? l.painAreas : ['Area not noted']).forEach((area) => {
        painCounts[area] = (painCounts[area] || 0) + 1;
      });
    }
  });

  const topFelt = Object.entries(feltCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const maxFelt = Math.max(1, ...topFelt.map(([, n]) => n));

  const topPain = Object.entries(painCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const maxPain = Math.max(1, ...topPain.map(([, n]) => n));

  const longSessions = recent30.filter((l) => (l.duration || 0) >= 75);
  const shortSessions = recent30.filter((l) => l.duration && l.duration < 75);
  const painCountIn = (arr: PracticeLog[]) => arr.filter((l) => l.pain).length;

  const q = game.quest;
  const blockNames = ['Checkpoint I', 'Checkpoint II', 'Final'];
  const earnedBadgeCount = game.badges.filter((b) => b.date).length;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6 pb-24 sm:pb-12">
      {/* Header Strip */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
            Progress & Practice Log
          </h2>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            {s.weekCount} of {GOAL_MIN} sessions this week · Tap any day on the calendar to log or edit
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenLog(t)}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{logs.has(t) ? 'Edit today’s log' : 'Log a practice'}</span>
        </button>
      </div>

      {/* 5-stat summary */}
      <div
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
        aria-label="Practice statistics"
      >
        <div className="col-span-2 sm:col-span-1 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 text-center">
          <div className="text-3xl font-extrabold num text-zinc-950 dark:text-zinc-50">
            {s.days.length}
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mt-1">
            Total Days
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 min-h-[16px]">
            {s.minutes ? `${(s.minutes / 60).toFixed(1)} hrs on the mat` : ''}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 text-center">
          <div className="text-3xl font-extrabold num text-zinc-950 dark:text-zinc-50">
            {s.cur}{' '}
            <span className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">
              wk
            </span>
            {s.cur >= 2 ? <span aria-hidden="true"> 🔥</span> : null}
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mt-1">
            Current Streak
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {s.cur ? 'weeks hitting 3+' : 'hit 3 this week to start'}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 text-center">
          <div className="text-3xl font-extrabold num text-zinc-950 dark:text-zinc-50">
            {s.best}{' '}
            <span className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">
              wk
            </span>
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mt-1">
            Best Streak
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {s.best && s.cur >= s.best
              ? 'you’re at your best'
              : s.best
                ? `${s.best - s.cur} wk to tie`
                : ''}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 text-center">
          <div className="text-3xl font-extrabold num text-zinc-950 dark:text-zinc-50">
            {s.monthCount}
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mt-1">
            This Month
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            of {s.target} goal days
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 text-center">
          <div className="text-3xl font-extrabold num text-zinc-950 dark:text-zinc-50">
            {s.total ? `${Math.round((100 * s.met) / s.total)}%` : '–'}
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mt-1">
            Goal Weeks
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {s.total ? `${s.met} of ${s.total} weeks` : 'no weeks yet'}
          </div>
        </div>
      </div>

      {/* Quest & Badges */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <h2 className="text-xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
              {questRecord.name} Quest
            </h2>
            <span
              className={`text-xs font-bold ${
                q.status === 'Complete'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : q.status === 'Missed'
                    ? 'text-red-700 dark:text-red-400'
                    : q.status === 'Active'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {q.status}
            </span>
          </div>

          {questRecord.theme && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {questRecord.theme}
            </p>
          )}

          <div
            className="h-2.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden"
            role="progressbar"
            aria-label={`${questRecord.name} Quest progress`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(q.frac * 100)}
          >
            <div
              className="h-full bg-zinc-900 dark:bg-zinc-100 rounded-full"
              style={{ width: `${Math.round(q.frac * 100)}%` }}
            />
          </div>

          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {q.blocks.map((b) => {
              const statusLabel =
                b.state === 'passed'
                  ? 'Passed ✓'
                  : b.state === 'failed'
                    ? 'Missed'
                    : b.state === 'active'
                      ? 'In progress'
                      : 'Upcoming';
              const statusColor =
                b.state === 'passed'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : b.state === 'failed'
                    ? 'text-red-700 dark:text-red-400'
                    : b.state === 'active'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-zinc-500 dark:text-zinc-400';

              return (
                <div key={b.i} className="py-3.5 first:pt-1 last:pb-1 space-y-2">
                  <div className="flex items-baseline justify-between gap-2 flex-wrap">
                    <div className="text-sm font-bold text-zinc-950 dark:text-zinc-50">
                      Weeks {b.i * 4 + 1}–{b.i * 4 + 4} · {blockNames[b.i]}
                    </div>
                    <span className={`text-xs font-bold ${statusColor}`}>
                      {statusLabel}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">
                    {formatShortDate(b.bk)} – {formatShortDate(b.ek)}
                  </div>
                  <ul className="space-y-1">
                    {b.conds.map((c, ci) => {
                      const mark = c.fail
                        ? '✗'
                        : c.done &&
                            b.state !== 'upcoming' &&
                            (c.inverse ? b.state === 'passed' : true)
                          ? '✓'
                          : '○';
                      const markColor = c.fail
                        ? 'text-red-600 dark:text-red-400 font-bold'
                        : mark === '✓'
                          ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                          : 'text-zinc-400';

                      return (
                        <li
                          key={ci}
                          className="grid grid-cols-[18px_1fr_auto] gap-2 text-xs items-baseline"
                        >
                          <span className={markColor}>{mark}</span>
                          <span className="text-zinc-700 dark:text-zinc-300">
                            {c.label}
                          </span>
                          <span className="text-zinc-500 dark:text-zinc-400 num">
                            {c.inverse ? `${c.n} / ${c.of}` : `${c.n} / ${c.of} wk`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>

          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Each checkpoint passed: +{XP_VALUES.checkpoint} XP. Pass all three and step up at
            least one pose ladder{q.stepped ? ' (done ✓)' : ''} to complete the quest: +
            {XP_VALUES.quest} XP.
          </p>
        </section>

        <section
          ref={badgeSectionRef}
          className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
              Badges
            </h2>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 num">
              {earnedBadgeCount} of {game.badges.length} earned
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {game.badges.map((b, idx) => (
              <div
                key={`${b.key}-${idx}`}
                title={b.desc}
                className={`p-4 rounded-2xl border text-center space-y-2 transition-colors ${
                  b.date
                    ? 'bg-zinc-50 dark:bg-zinc-950 border-zinc-300 dark:border-zinc-700'
                    : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 opacity-55'
                }`}
              >
                <div
                  className={`w-20 h-20 sm:w-24 sm:h-24 mx-auto rounded-2xl grid place-items-center text-5xl sm:text-6xl leading-none ${
                    b.date
                      ? 'bg-white dark:bg-zinc-900 shadow-xs'
                      : 'bg-zinc-100 dark:bg-zinc-950 grayscale'
                  }`}
                  aria-hidden="true"
                >
                  {b.icon}
                </div>
                <div className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  {b.name}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-tight">
                  {b.desc}
                </div>
                {b.date && (
                  <div className="text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
                    Earned {formatShortDate(b.date)}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-xs text-zinc-700 dark:text-zinc-300">
            <span>Sessions</span>
            <span className="font-bold num">{game.parts.sessions}</span>
            <span>Weekly goal bonuses</span>
            <span className="font-bold num">{game.parts.weeks}</span>
            <span>Ladder step-ups</span>
            <span className="font-bold num">{game.parts.steps}</span>
            <span>Quest checkpoints</span>
            <span className="font-bold num">{game.parts.quest}</span>
            <span className="font-bold text-zinc-950 dark:text-zinc-50 pt-1 border-t border-zinc-200 dark:border-zinc-800">
              Total XP
            </span>
            <span className="font-extrabold num text-zinc-950 dark:text-zinc-50 pt-1 border-t border-zinc-200 dark:border-zinc-800">
              {game.xp}
            </span>
          </div>
        </section>
      </div>

      {/* Calendar + Month / Milestones / Body Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() =>
                  onChangeCalMonth(
                    new Date(
                      calMonthDate.getFullYear(),
                      calMonthDate.getMonth() - 1,
                      1,
                    ),
                  )
                }
                className="min-h-[38px] min-w-[38px] rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 grid place-items-center cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="font-bold text-sm sm:text-base min-w-[140px] text-center text-zinc-950 dark:text-zinc-50">
                {MONTHS[calMonthDate.getMonth()]} {calMonthDate.getFullYear()}
              </div>
              <button
                type="button"
                aria-label="Next month"
                onClick={() =>
                  onChangeCalMonth(
                    new Date(
                      calMonthDate.getFullYear(),
                      calMonthDate.getMonth() + 1,
                      1,
                    ),
                  )
                }
                className="min-h-[38px] min-w-[38px] rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 grid place-items-center cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                onChangeCalMonth(new Date(now.getFullYear(), now.getMonth(), 1))
              }
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-bold text-zinc-800 dark:text-zinc-200 hover:border-zinc-500 cursor-pointer"
            >
              Today
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {WK_LABELS.map((w) => (
              <div
                key={w}
                className="text-center text-[11px] font-bold uppercase text-zinc-500 dark:text-zinc-400 py-1"
              >
                {w}
              </div>
            ))}
            {calDays.map((d) => {
              const k = dateKey(d);
              const log = logs.get(k);
              const isOther = d.getMonth() !== calMonthDate.getMonth();
              const isGoal = GOAL_DAYS.includes(d.getDay());
              const isToday = k === t;
              const isFuture = k > t;
              const isSelected = k === selectedDate;

              return (
                <button
                  key={k}
                  type="button"
                  disabled={isFuture}
                  onClick={() => onOpenLog(k)}
                  aria-label={`${formatLongDate(k)}${log ? ', practiced' : ''}`}
                  className={`aspect-square rounded-lg relative flex items-center justify-center text-xs sm:text-sm font-semibold transition-transform num cursor-pointer disabled:opacity-45 disabled:cursor-default ${
                    log
                      ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 font-extrabold'
                      : isGoal
                        ? 'bg-white dark:bg-zinc-950 border border-dashed border-zinc-400 dark:border-zinc-600 text-zinc-700 dark:text-zinc-300'
                        : 'bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800'
                  } ${!log && isOther ? 'text-zinc-300 dark:text-zinc-600' : !log ? 'text-zinc-700 dark:text-zinc-300' : ''} ${
                    isToday
                      ? 'ring-2 ring-zinc-950 dark:ring-zinc-100 ring-offset-1 ring-offset-white dark:ring-offset-zinc-900'
                      : ''
                  } ${isSelected && !isToday ? 'ring-2 ring-zinc-400' : ''}`}
                >
                  {d.getDate()}
                  {log && log.pain && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1 left-1/2 -translate-x-1/2 w-3.5 h-0.5 rounded-full bg-red-600"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <i className="w-3 h-3 rounded-sm bg-zinc-900 dark:bg-zinc-100 inline-block" />
              Practiced
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="w-3 h-3 rounded-sm border border-dashed border-zinc-500 inline-block" />
              Goal day
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="w-3 h-3 rounded-sm border-2 border-zinc-950 dark:border-zinc-100 inline-block" />
              Today
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="w-3 h-1 rounded-sm bg-red-600 inline-block" />
              Pain noted
            </span>
          </div>

          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Tap a day to open its log.
          </p>

          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
            <div className="flex items-baseline justify-between text-xs">
              <h3 className="font-bold text-zinc-900 dark:text-zinc-100 text-sm">
                Style mix
              </h3>
              <span className="text-zinc-500 dark:text-zinc-400">
                last 30 days
              </span>
            </div>
            <div className="h-3 rounded-full overflow-hidden flex bg-zinc-100 dark:bg-zinc-800">
              {styleTotal > 0 &&
                styleNames.map((n) => (
                  <div
                    key={n}
                    title={`${n}: ${styleCounts[n]}`}
                    style={{
                      width: `${(100 * styleCounts[n]) / styleTotal}%`,
                      backgroundColor: shadeForStyle(n),
                    }}
                  />
                ))}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
              {styleTotal > 0 ? (
                styleNames.map((n) => (
                  <span key={n} className="inline-flex items-center gap-1.5">
                    <i
                      className="w-2.5 h-2.5 rounded-xs inline-block"
                      style={{ backgroundColor: shadeForStyle(n) }}
                    />
                    <span>
                      {n} <strong className="num">{styleCounts[n]}</strong>
                    </span>
                  </span>
                ))
              ) : (
                <span>No sessions in the last 30 days yet.</span>
              )}
            </div>
          </div>
        </section>

        <div className="space-y-6">
          {/* Month Progress + 12 Week Strip */}
          <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-baseline justify-between">
              <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                {MONTHS[now.getMonth()]} Progress
              </h3>
              <span className="text-xs font-bold num text-zinc-600 dark:text-zinc-300">
                {monthPct}%
              </span>
            </div>
            <div
              className="h-3 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={monthPct}
            >
              <div
                className="h-full bg-zinc-900 dark:bg-zinc-100 rounded-full transition-all duration-500"
                style={{ width: `${monthPct}%` }}
              />
            </div>
            <div className="flex justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>
                {s.monthCount} session{s.monthCount === 1 ? '' : 's'}
              </span>
              <span>
                target {s.target} · max {s.maxDays}
              </span>
            </div>

            <div
              className="grid grid-cols-12 gap-1.5 pt-2"
              aria-label="Sessions in the last 12 weeks"
            >
              {Array.from({ length: 12 }).map((_, idx) => {
                const i = 11 - idx;
                const wkDate = dateKey(addDays(mon, -7 * i));
                const c = s.perWeek.get(wkDate) || 0;
                const cls =
                  c >= GOAL_MIN
                    ? 'bg-zinc-900 dark:bg-zinc-100'
                    : c === 2
                      ? 'bg-zinc-500 dark:bg-zinc-400'
                      : c === 1
                        ? 'bg-zinc-300 dark:bg-zinc-700'
                        : 'bg-zinc-100 dark:bg-zinc-800';
                const cellLabel = `Week of ${formatShortDate(wkDate)}: ${c} session${c === 1 ? '' : 's'}`;
                return (
                  <div
                    key={wkDate}
                    role="img"
                    aria-label={cellLabel}
                    title={cellLabel}
                    className={`aspect-square rounded ${cls} ${
                      i === 0
                        ? 'ring-2 ring-zinc-600 dark:ring-zinc-300 ring-offset-1 ring-offset-white dark:ring-offset-zinc-900'
                        : ''
                    }`}
                  />
                );
              })}
            </div>
            <div className="flex justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>Last 12 weeks</span>
              <span>darker = more sessions</span>
            </div>
          </section>

          {/* Milestones */}
          <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-baseline justify-between">
              <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                Milestones
              </h3>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                weeks at 3+
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {MILESTONES.map((m) => {
                const earned = s.best >= m;
                const frac = earned ? 1 : m === nextMilestone ? s.cur / m : 0;
                const C = 2 * Math.PI * 24;
                return (
                  <div
                    key={m}
                    title={earned ? `${m}-week streak earned` : `${m}-week streak`}
                    className={`flex flex-col items-center gap-1 text-[11px] font-semibold ${
                      earned
                        ? 'text-zinc-950 dark:text-zinc-50'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    <svg viewBox="0 0 60 60" className="w-12 h-12" aria-hidden="true">
                      <circle
                        cx="30"
                        cy="30"
                        r="24"
                        fill="none"
                        strokeWidth="5"
                        className="stroke-zinc-100 dark:stroke-zinc-800"
                      />
                      {frac > 0 && (
                        <circle
                          cx="30"
                          cy="30"
                          r="24"
                          fill="none"
                          strokeWidth="5"
                          strokeLinecap="round"
                          strokeDasharray={`${(C * frac).toFixed(1)} ${C.toFixed(1)}`}
                          transform="rotate(-90 30 30)"
                          className="stroke-zinc-900 dark:stroke-zinc-100"
                        />
                      )}
                      <circle
                        cx="30"
                        cy="30"
                        r="17"
                        strokeWidth="1"
                        className={
                          earned
                            ? 'fill-zinc-900 dark:fill-zinc-100 stroke-zinc-900 dark:stroke-zinc-100'
                            : 'fill-zinc-50 dark:fill-zinc-950 stroke-zinc-200 dark:stroke-zinc-800'
                        }
                      />
                      <text
                        x="30"
                        y="35"
                        textAnchor="middle"
                        className={`text-[14px] font-extrabold ${
                          earned
                            ? 'fill-white dark:fill-zinc-950'
                            : 'fill-zinc-900 dark:fill-zinc-100'
                        }`}
                      >
                        {m}
                      </text>
                    </svg>
                    <span>{earned ? 'Earned' : `${m} wk`}</span>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {nextMilestone
                ? `Next: ${nextMilestone} weeks · ${nextMilestone - s.cur} to go`
                : '52+ weeks. Legendary.'}
            </p>
          </section>

          {/* Body & Pain Insights */}
          <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                  Where you feel it
                </h3>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  last 30 days
                </span>
              </div>
              {topFelt.length > 0 ? (
                <div className="space-y-1.5">
                  {topFelt.map(([name, count]) => (
                    <div
                      key={name}
                      className="grid grid-cols-[110px_1fr_24px] gap-2 items-center text-xs"
                    >
                      <span className="truncate text-zinc-700 dark:text-zinc-300">
                        {name}
                      </span>
                      <span className="h-2.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden block">
                        <span
                          className="block h-full bg-zinc-900 dark:bg-zinc-100 rounded-full"
                          style={{ width: `${Math.round((100 * count) / maxFelt)}%` }}
                        />
                      </span>
                      <span className="text-right text-zinc-500 dark:text-zinc-400 num">
                        {count}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Tap “Where did you feel it?” when you log, and it builds up here.
                </p>
              )}
            </div>

            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                  Pain
                </h3>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  last 30 days
                </span>
              </div>
              {topPain.length > 0 ? (
                <div className="space-y-1.5">
                  {topPain.map(([name, count]) => (
                    <div
                      key={name}
                      className="grid grid-cols-[110px_1fr_24px] gap-2 items-center text-xs"
                    >
                      <span className="truncate text-zinc-700 dark:text-zinc-300">
                        {name}
                      </span>
                      <span className="h-2.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden block">
                        <span
                          className="block h-full bg-red-600 rounded-full"
                          style={{ width: `${Math.round((100 * count) / maxPain)}%` }}
                        />
                      </span>
                      <span className="text-right text-zinc-500 dark:text-zinc-400 num">
                        {count}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  No pain noted in the last 30 days.
                </p>
              )}

              {(longSessions.length > 0 || shortSessions.length > 0) && (
                <p className="text-xs text-zinc-600 dark:text-zinc-400 pt-1">
                  Pain on{' '}
                  <strong className="text-zinc-950 dark:text-zinc-50 num">
                    {painCountIn(longSessions)} of {longSessions.length}
                  </strong>{' '}
                  sessions of 75+ min, and{' '}
                  <strong className="text-zinc-950 dark:text-zinc-50 num">
                    {painCountIn(shortSessions)} of {shortSessions.length}
                  </strong>{' '}
                  shorter ones.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
