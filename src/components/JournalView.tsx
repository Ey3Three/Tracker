import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Copy, Pause, Play, Plus, Search, Timer, X } from 'lucide-react';
import { GOAL_DAYS, MONTHS, MOODS } from '../constants';
import {
  extractQuestions,
  formatLongDate,
  formatShortDate,
  parseDate,
  todayKey,
} from '../engine';
import { IntervalTimerController } from '../hooks/useIntervalTimer';
import {
  formatSessionPillClock,
  SessionTimerController,
} from '../hooks/useSessionTimer';
import { PracticeLog } from '../types';

interface JournalViewProps {
  logs: Map<string, PracticeLog>;
  intervalTimer: IntervalTimerController;
  sessionTimer: SessionTimerController;
  onBackToTimer: () => void;
  onOpenLog: (date: string, section?: 'session' | 'body' | 'notes') => void;
  onToast: (msg: string) => void;
}

export const JournalView: React.FC<JournalViewProps> = ({
  logs,
  intervalTimer,
  sessionTimer,
  onBackToTimer,
  onOpenLog,
  onToast,
}) => {
  const [queryText, setQueryText] = useState('');
  const [styleFilter, setStyleFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');

  const stylesList = useMemo(
    () =>
      [...new Set([...logs.values()].map((l) => l.style).filter(Boolean) as string[])].sort(),
    [logs],
  );

  const monthsList = useMemo(
    () => [...new Set([...logs.keys()].map((d) => d.slice(0, 7)))].sort().reverse(),
    [logs],
  );

  const filteredLogs = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return [...logs.values()]
      .filter((l) => {
        if (styleFilter && l.style !== styleFilter) return false;
        if (monthFilter && !l.date.startsWith(monthFilter)) return false;
        if (!q) return true;
        const hay = [
          l.notes,
          l.painNotes,
          l.style,
          l.date,
          formatLongDate(l.date),
          (l.peaks || []).join(' '),
          (l.painAreas || []).join(' '),
          (l.felt || []).join(' '),
          l.questions || '',
          Object.keys(l.goals || {}).join(' '),
          l.mood && MOODS[l.mood] ? MOODS[l.mood][1] : '',
        ]
          .join(' ')
          .toLowerCase();
        return q.split(/\s+/).every((word) => hay.includes(word));
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [logs, queryText, styleFilter, monthFilter]);

  const questions = useMemo(() => extractQuestions(logs), [logs]);
  const hasActiveFilters = Boolean(queryText.trim() || styleFilter || monthFilter);

  const copyQuestions = async () => {
    const text = questions.map((x) => `${formatShortDate(x.date)}: ${x.q}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      onToast('Questions copied');
    } catch {
      onToast('Couldn’t copy. Select the list and copy it instead.');
    }
  };

  const intervalActive = intervalTimer.started && !intervalTimer.done;
  const sessionActive = sessionTimer.started && sessionTimer.left > 0;
  const showTimerBanner = intervalActive || sessionActive;

  const intervalBg = !intervalTimer.curSeg || intervalTimer.curSeg.kind === 'active'
    ? 'bg-[#D82900]'
    : intervalTimer.curSeg.kind === 'prep'
      ? 'bg-[#15803D]'
      : 'bg-[#2563EB]';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5 pb-24 sm:pb-12">
      {showTimerBanner && (
        <div
          className={`rounded-2xl px-4 py-3 text-white shadow-md flex items-center justify-between gap-3 flex-wrap ${
            intervalActive ? intervalBg : 'bg-zinc-950 border border-zinc-800'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Timer className="w-5 h-5 shrink-0 opacity-90" />
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase tracking-[0.12em] text-white/85 truncate">
                {intervalActive
                  ? `${intervalTimer.curSeg?.label ?? 'Interval'} · ${intervalTimer.running ? 'Running' : 'Paused'}`
                  : `Full practice · ${sessionTimer.running ? 'Running' : 'Paused'}`}
              </div>
              <div className="text-lg font-extrabold font-mono-num leading-tight">
                {intervalActive
                  ? `${Math.max(0, Math.ceil(intervalTimer.leftSecs))}s`
                  : formatSessionPillClock(sessionTimer.left)}
                {intervalActive && sessionActive && (
                  <span className="ml-2 text-xs font-semibold text-white/80">
                    · Full {formatSessionPillClock(sessionTimer.left)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                intervalActive
                  ? intervalTimer.startOrPause()
                  : sessionTimer.running
                    ? sessionTimer.pause()
                    : sessionTimer.start()
              }
              aria-label={
                (intervalActive ? intervalTimer.running : sessionTimer.running)
                  ? 'Pause timer'
                  : 'Resume timer'
              }
              className="min-h-[40px] min-w-[40px] rounded-xl bg-black/25 hover:bg-black/35 grid place-items-center cursor-pointer transition-colors"
            >
              {(intervalActive ? intervalTimer.running : sessionTimer.running) ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
            </button>
            <button
              type="button"
              onClick={onBackToTimer}
              className="min-h-[40px] px-4 rounded-xl bg-white text-zinc-950 hover:bg-zinc-100 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <span>Back to Timer</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1.7fr_1fr] gap-6 items-start">
      {/* Practice Journal */}
      <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-baseline gap-3">
            <h2 className="text-xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
              Practice Journal
            </h2>
            {logs.size > 0 && (
              <span className="text-xs text-zinc-500 dark:text-zinc-400 num">
                {filteredLogs.length === logs.size
                  ? `${logs.size} log${logs.size === 1 ? '' : 's'}`
                  : `${filteredLogs.length} of ${logs.size}`}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenLog(todayKey(), 'notes')}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Write today’s note</span>
          </button>
        </div>

        {/* Packaged Search & Filter Controls (no native dropdowns) */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search logs"
                placeholder="Search notes, poses, styles, dates…"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                className="w-full min-h-[42px] pl-10 pr-9 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-100"
              />
              {queryText && (
                <button
                  type="button"
                  onClick={() => setQueryText('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 grid place-items-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setQueryText('');
                  setStyleFilter('');
                  setMonthFilter('');
                }}
                className="min-h-[42px] px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-50 whitespace-nowrap cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          {(stylesList.length > 0 || monthsList.length > 1) && (
            <div className="flex flex-col sm:flex-row gap-2">
              {stylesList.length > 0 && (
                <div
                  role="group"
                  aria-label="Filter by style"
                  className="flex items-center p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-x-auto gap-1 flex-1"
                >
                  <button
                    type="button"
                    aria-pressed={styleFilter === ''}
                    onClick={() => setStyleFilter('')}
                    className={`relative min-h-[32px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      styleFilter === ''
                        ? 'text-zinc-950 dark:text-zinc-950'
                        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    {styleFilter === '' && (
                      <motion.span
                        layoutId="journal-style-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 bg-white dark:bg-zinc-100 rounded-lg shadow-xs"
                      />
                    )}
                    <span className="relative z-10">All styles</span>
                  </button>
                  {stylesList.map((s) => {
                    const active = styleFilter === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setStyleFilter(active ? '' : s)}
                        className={`relative min-h-[32px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          active
                            ? 'text-zinc-950 dark:text-zinc-950'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="journal-style-pill"
                            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                            className="absolute inset-0 bg-white dark:bg-zinc-100 rounded-lg shadow-xs"
                          />
                        )}
                        <span className="relative z-10">{s}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {monthsList.length > 1 && (
                <div
                  role="group"
                  aria-label="Filter by month"
                  className="flex items-center p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-x-auto gap-1"
                >
                  <button
                    type="button"
                    aria-pressed={monthFilter === ''}
                    onClick={() => setMonthFilter('')}
                    className={`relative min-h-[32px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      monthFilter === ''
                        ? 'text-zinc-950 dark:text-zinc-950'
                        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    {monthFilter === '' && (
                      <motion.span
                        layoutId="journal-month-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 bg-white dark:bg-zinc-100 rounded-lg shadow-xs"
                      />
                    )}
                    <span className="relative z-10">All months</span>
                  </button>
                  {monthsList.map((m) => {
                    const [y, mo] = m.split('-').map(Number);
                    const active = monthFilter === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setMonthFilter(active ? '' : m)}
                        className={`relative min-h-[32px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          active
                            ? 'text-zinc-950 dark:text-zinc-950'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="journal-month-pill"
                            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                            className="absolute inset-0 bg-white dark:bg-zinc-100 rounded-lg shadow-xs"
                          />
                        )}
                        <span className="relative z-10">
                          {MONTHS[mo - 1]
                            ? `${MONTHS[mo - 1].slice(0, 3)} ${String(y).slice(2)}`
                            : m}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Entries List */}
        {filteredLogs.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              {logs.size > 0
                ? 'No logs match your current filters.'
                : 'No logs yet. Log today’s practice to start your journal.'}
            </p>
            {logs.size === 0 && (
              <button
                type="button"
                onClick={() => onOpenLog(todayKey())}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-bold cursor-pointer"
              >
                Log Today’s Practice
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {filteredLogs.map((l, idx) => {
              const isBonus = !GOAL_DAYS.includes(parseDate(l.date).getDay());
              const mood = l.mood && MOODS[l.mood];
              const goalChecks = Object.entries(l.goals || {}).filter(
                ([, v]) => v && v.ability,
              );

              const metaItems: { key: string; node: React.ReactNode }[] = [];
              if (l.duration) metaItems.push({ key: 'dur', node: <span>{l.duration} min</span> });
              if (l.style) metaItems.push({ key: 'style', node: <span>{l.style}</span> });
              if (l.intensity) metaItems.push({ key: 'int', node: <span>Intensity {l.intensity}/5</span> });
              if (l.peaks?.length) metaItems.push({ key: 'peaks', node: <span>{l.peaks.join(', ')}</span> });
              if (isBonus) metaItems.push({ key: 'bonus', node: <span>Bonus day</span> });
              if (l.felt?.length) metaItems.push({ key: 'felt', node: <span>Felt: {l.felt.join(', ')}</span> });
              goalChecks.forEach(([pose, v]) => {
                metaItems.push({
                  key: `goal-${pose}`,
                  node: (
                    <span>
                      {pose} {v.ability}/5
                    </span>
                  ),
                });
              });
              if (l.pain) {
                metaItems.push({
                  key: 'pain',
                  node: (
                    <span className="text-red-600 dark:text-red-400 font-semibold">
                      Pain{l.severity ? ` ${l.severity}/10` : ''}
                      {l.painAreas?.length ? `: ${l.painAreas.join(', ')}` : ''}
                    </span>
                  ),
                });
              }

              return (
                <motion.article
                  key={l.date}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, delay: Math.min(idx * 0.02, 0.14) }}
                  className="py-5 first:pt-1 last:pb-1 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                        {formatLongDate(l.date)}
                      </h3>
                      {metaItems.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                          {metaItems.map((item, i) => (
                            <React.Fragment key={item.key}>
                              {i > 0 && <span aria-hidden="true">·</span>}
                              {item.node}
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                    </div>

                    {mood && (
                      <div
                        className="text-xl shrink-0"
                        title={mood[1]}
                        aria-label={`Mood: ${mood[1]}`}
                      >
                        {mood[0]}
                      </div>
                    )}
                  </div>

                  <p
                    className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${
                      l.notes
                        ? 'text-zinc-700 dark:text-zinc-300'
                        : 'text-zinc-400 dark:text-zinc-500 italic'
                    }`}
                  >
                    {l.notes || 'No notes added'}
                  </p>

                  {l.painNotes && (
                    <p className="text-sm text-red-700 dark:text-red-300 whitespace-pre-wrap break-words">
                      {l.painNotes}
                    </p>
                  )}

                  {l.questions && (
                    <p className="text-sm text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap break-words">
                      <strong className="text-zinc-950 dark:text-zinc-100">
                        Questions:
                      </strong>{' '}
                      {l.questions}
                    </p>
                  )}

                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenLog(l.date)}
                      className="min-h-[34px] px-3 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </section>

      {/* Explore Questions Sidebar */}
      <aside className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-4 lg:sticky lg:top-20">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
            Explore
          </h3>
          {questions.length > 0 && (
            <span className="text-xs text-zinc-500 dark:text-zinc-400 num">
              {questions.length} question{questions.length === 1 ? '' : 's'}
            </span>
          )}
        </div>

        {questions.length === 0 ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Questions you add when you log show up here.
          </p>
        ) : (
          <>
            <ul className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
              {questions.map(({ q, date }, idx) => (
                <li
                  key={`${date}-${idx}`}
                  className="grid grid-cols-[auto_1fr] gap-2.5 text-sm leading-snug items-baseline"
                >
                  <button
                    type="button"
                    onClick={() => onOpenLog(date)}
                    aria-label={`Open the ${formatLongDate(date)} log`}
                    className="text-xs text-zinc-500 dark:text-zinc-400 underline hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap cursor-pointer"
                  >
                    {formatShortDate(date)}
                  </button>
                  <span className="text-zinc-800 dark:text-zinc-200">{q}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={copyQuestions}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-zinc-500 text-xs font-bold text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy all questions</span>
            </button>
          </>
        )}
      </aside>
      </div>
    </div>
  );
};
