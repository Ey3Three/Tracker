import React, { useState } from 'react';
import { DEFAULT_AVATAR_URL } from '../avatar';
import { Check, Moon, Plus, RefreshCw, Sun, UploadCloud } from 'lucide-react';
import {
  AURA_COLORS,
  BONUS_DAY,
  CORE_DAYS,
  GOAL_DAYS,
  GOAL_MAX,
  GOAL_MIN,
  MILESTONES,
  TOKEN_MAX,
  WK_LABELS,
} from '../constants';
import {
  addDays,
  dateKey,
  formatLongDate,
  formatShortDate,
  parseDate,
  titleForLevel,
  todayKey,
} from '../engine';
import { GameSummary, PracticeLog, QuestRecord } from '../types';

interface TodayDashboardProps {
  displayName: string;
  logs: Map<string, PracticeLog>;
  game: GameSummary;
  questRecord: QuestRecord;
  isDark: boolean;
  onToggleTheme: () => void;
  userUid: string | null;
  authReady: boolean;
  syncState: 'cloud' | 'local' | 'syncing';
  syncProblem?: string | null;
  hasSyncError?: boolean;
  localLogsToImport: number;
  onSignIn: () => void;
  onSignOut: () => void;
  onImportLocal: () => void;
  onJumpToBadges: () => void;
  onOpenLogModal: (date: string) => void;
  onUseRestToken: () => void;
  onSkipRestToken: () => void;
  tokenOfferDismissed: boolean;
  busy: boolean;
}

export const TodayDashboard: React.FC<TodayDashboardProps> = ({
  displayName,
  logs,
  game,
  questRecord,
  isDark,
  onToggleTheme,
  userUid,
  authReady,
  syncState,
  syncProblem,
  hasSyncError,
  localLogsToImport,
  onSignIn,
  onSignOut,
  onImportLocal,
  onJumpToBadges,
  onOpenLogModal,
  onUseRestToken,
  onSkipRestToken,
  tokenOfferDismissed,
  busy,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const t = todayKey();
  const s = game.s;
  const mon = parseDate(s.thisWeek);
  const practicedToday = logs.has(t);
  const nextMilestone = MILESTONES.find((m) => m > s.cur);

  const rings = Math.min(5, 1 + Math.floor(game.level / 5));
  const auraOpacity = Math.min(1, 0.38 + 0.12 * game.ms);

  const earnedBadges = game.badges
    .filter((b) => b.date)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const xpPct = Math.round(Math.max(0, Math.min(1, game.into / game.span)) * 100);
  const pranaPct = Math.round(Math.max(0, Math.min(1, s.weekCount / GOAL_MIN)) * 100);
  const bodyPct = Math.round(Math.max(0, Math.min(100, game.body)));

  const q = game.quest;
  const questStartLabel = new Date(
    Number(questRecord.start.slice(0, 4)),
    Number(questRecord.start.slice(5, 7)) - 1,
    Number(questRecord.start.slice(8, 10)),
  ).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  const questLine =
    q.status === 'Upcoming'
      ? `${questRecord.name} Quest starts ${questStartLabel}`
      : q.status === 'Active'
        ? `${questRecord.name} Quest · Week ${q.week} of 12`
        : `${questRecord.name} Quest · ${q.status}`;

  const weekMessage =
    s.weekCount > GOAL_MAX
      ? 'Past your 4-day max. Rest is part of the practice.'
      : s.weekCount === GOAL_MAX
        ? 'All 4 days done. Enjoy the rest.'
        : s.weekCount >= GOAL_MIN
          ? 'Weekly goal met. Sunday is a bonus if your body wants it.'
          : `${GOAL_MIN - s.weekCount} more session${GOAL_MIN - s.weekCount === 1 ? '' : 's'} to hit this week’s goal.`;

  return (
    <div className="max-w-md mx-auto px-4 py-5 space-y-4 pb-24 sm:pb-12">
      {/* Vertical Mobile-First Practitioner Card */}
      <section className="rounded-[28px] overflow-hidden bg-gradient-to-b from-zinc-950 via-zinc-950 to-zinc-900 text-white border border-zinc-800 shadow-xl">
        {/* Top Utility Bar */}
        <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-zinc-400 truncate">
              {formatLongDate(t)}
            </div>
            <div
              className={`text-[11px] ${
                hasSyncError || (userUid && syncState === 'local')
                  ? 'text-red-400 font-semibold'
                  : 'text-zinc-500'
              }`}
              role={hasSyncError || (userUid && syncState === 'local') ? 'alert' : undefined}
            >
              {syncProblem}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {userUid && localLogsToImport > 0 && (
              <button
                type="button"
                onClick={onImportLocal}
                className="min-h-[34px] px-2.5 rounded-lg border border-zinc-800 hover:border-zinc-600 text-[11px] font-semibold text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Import {localLogsToImport}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onSignIn}
              className={
                userUid
                  ? 'min-h-[34px] px-2.5 rounded-lg border border-zinc-800 hover:border-zinc-600 text-[11px] font-semibold text-zinc-300 inline-flex items-center gap-1 cursor-pointer'
                  : 'min-h-[34px] px-2.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer'
              }
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncState === 'syncing' ? 'animate-spin' : ''}`} />
              <span>{userUid ? 'Sync' : 'Set up sync'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="min-h-[34px] min-w-[34px] rounded-lg border border-zinc-800 hover:border-zinc-600 text-zinc-300 grid place-items-center cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Centered Vertical Avatar & Identity */}
        <div className="px-6 pt-3 pb-6 flex flex-col items-center text-center space-y-5">
          <div className="relative w-[138px] h-[196px] grid place-items-center">
            <svg
              className="absolute inset-0 w-full h-full overflow-visible"
              viewBox="0 0 138 196"
              aria-hidden="true"
            >
              <defs>
                <radialGradient id="dashAuraGlow">
                  <stop
                    offset="0"
                    stopColor="#ffffff"
                    stopOpacity={(0.1 + 0.05 * game.ms).toFixed(2)}
                  />
                  <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
                </radialGradient>
              </defs>
              <ellipse cx="69" cy="98" rx="66" ry="96" fill="url(#dashAuraGlow)" />
              {Array.from({ length: rings }).map((_, i) => {
                const rx = 38 + 7 * i;
                const ry = 82 + 4 * i;
                const op = (auraOpacity * (1 - i * 0.12)).toFixed(2);
                return (
                  <ellipse
                    key={i}
                    cx="69"
                    cy="98"
                    rx={rx}
                    ry={ry}
                    fill="none"
                    stroke={AURA_COLORS[i]}
                    strokeWidth={i === 0 ? 2.5 : 1.75}
                    strokeOpacity={op}
                    className={i === rings - 1 ? 'aura-pulse' : undefined}
                  />
                );
              })}
            </svg>

            {!imgFailed ? (
              <img
                src={DEFAULT_AVATAR_URL}
                alt={`${displayName} yoga practitioner avatar`}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="relative h-[168px] w-auto object-contain drop-shadow-[0_8px_16px_rgba(0,0,0,0.7)]"
              />
            ) : (
              <svg
                viewBox="0 0 80 120"
                className="relative h-[156px] w-auto text-zinc-100"
                aria-hidden="true"
              >
                <circle cx="40" cy="24" r="10" fill="currentColor" />
                <path
                  d="M40 36 L40 72 M40 46 L18 62 M40 46 L62 62 M40 72 L22 98 L40 94 L58 98 Z"
                  stroke="currentColor"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </svg>
            )}

            <span
              className="absolute bottom-1 right-2 min-w-[34px] h-[34px] px-2 rounded-full bg-white text-black font-extrabold text-sm grid place-items-center border-[3px] border-red-600 shadow-lg num"
              title={`Level ${game.level}`}
            >
              {game.level}
            </span>
          </div>

          <div className="space-y-1">
            <h1 className="text-2xl font-extrabold tracking-tight text-white">
              {displayName}
            </h1>
            <p className="text-xs font-semibold tracking-wide text-zinc-400">
              Level {game.level} · {titleForLevel(game.level)}
            </p>
          </div>

          {/* Vertical Stack of Gauges */}
          <div className="w-full space-y-2.5 text-left">
            <div
              className="grid grid-cols-[46px_minmax(0,1fr)_68px] gap-2.5 items-center text-xs"
              role="progressbar"
              aria-label="XP to next level"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={xpPct}
            >
              <span className="font-bold text-zinc-300">XP</span>
              <span className="h-2 rounded-full bg-white/10 overflow-hidden block">
                <span
                  className="block h-full bg-white rounded-full transition-all duration-500"
                  style={{ width: `${xpPct}%` }}
                />
              </span>
              <span className="text-zinc-300 text-right num whitespace-nowrap">
                {game.into}/{game.span}
              </span>
            </div>

            <div
              className="grid grid-cols-[46px_minmax(0,1fr)_68px] gap-2.5 items-center text-xs"
              role="progressbar"
              aria-label="Prana: sessions this week"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pranaPct}
            >
              <span className="font-bold text-zinc-300">Prana</span>
              <span className="h-2 rounded-full bg-white/10 overflow-hidden block">
                <span
                  className={`block h-full rounded-full transition-all duration-500 ${
                    s.weekCount >= GOAL_MAX
                      ? 'bg-zinc-100 shadow-[0_0_10px_rgba(255,255,255,0.75)]'
                      : 'bg-zinc-400'
                  }`}
                  style={{ width: `${pranaPct}%` }}
                />
              </span>
              <span className="text-zinc-300 text-right num whitespace-nowrap">
                {s.weekCount}/{GOAL_MIN} wk
              </span>
            </div>

            <div
              className="grid grid-cols-[46px_minmax(0,1fr)_68px] gap-2.5 items-center text-xs"
              role="progressbar"
              aria-label="Body: recovery and pain"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={bodyPct}
            >
              <span
                className={`font-bold ${game.body < 40 ? 'text-red-400' : 'text-zinc-300'}`}
              >
                Body
              </span>
              <span className="h-2 rounded-full bg-white/10 overflow-hidden block">
                <span
                  className="block h-full bg-red-600 rounded-full transition-all duration-500"
                  style={{ width: `${bodyPct}%` }}
                />
              </span>
              <span
                className={`text-right num whitespace-nowrap ${
                  game.body < 40 ? 'text-red-400 font-semibold' : 'text-zinc-300'
                }`}
              >
                {game.body}/100
              </span>
            </div>
          </div>

          {game.body < 40 && (
            <p className="text-xs text-red-300">
              Body recovery is low. Consider Yin, Restorative, or a full rest day.
            </p>
          )}

          {/* Compact Status Summary */}
          <div className="space-y-1.5 pt-1">
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-zinc-300">
              <span>
                <strong className="text-white num">{s.cur}</strong> wk streak
              </span>
              <span aria-hidden="true" className="text-zinc-600">
                ·
              </span>
              <span>
                <strong className="text-white num">{game.tokens}</strong>/{TOKEN_MAX} rest tokens
              </span>
              <span aria-hidden="true" className="text-zinc-600">
                ·
              </span>
              <button
                type="button"
                onClick={onJumpToBadges}
                className="text-zinc-200 hover:text-white underline decoration-dotted underline-offset-4 cursor-pointer"
              >
                <strong className="text-white num">{earnedBadges.length}</strong> badges
              </button>
            </div>

            {earnedBadges.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-zinc-300">
                {earnedBadges.slice(0, 3).map((b, idx) => (
                  <span
                    key={b.key}
                    title={`${b.desc} · ${b.date}`}
                    className="inline-flex items-center gap-1"
                  >
                    {idx > 0 && (
                      <span aria-hidden="true" className="text-zinc-600 mr-1.5">
                        ·
                      </span>
                    )}
                    <span aria-hidden="true">{b.icon}</span>
                    <span>{b.name}</span>
                  </span>
                ))}
              </div>
            )}

            <p className="text-[11px] text-zinc-400">{questLine}</p>
          </div>
        </div>

        {/* 2x2 Portrait Metric Grid */}
        <div className="grid grid-cols-2 border-t border-zinc-800/90 bg-black/35">
          <div className="px-5 py-3.5 border-b border-r border-zinc-800/90">
            <div className="text-xl font-extrabold num text-white">{s.cur}</div>
            <div className="text-[11px] text-zinc-400">Week streak</div>
          </div>
          <div className="px-5 py-3.5 border-b border-zinc-800/90">
            <div className="text-xl font-extrabold num text-white">
              {s.weekCount}/{GOAL_MIN}
            </div>
            <div className="text-[11px] text-zinc-400">This week</div>
          </div>
          <div className="px-5 py-3.5 border-r border-zinc-800/90">
            <div className="text-xl font-extrabold num text-white">
              {s.monthCount}/{s.target}
            </div>
            <div className="text-[11px] text-zinc-400">This month</div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-xl font-extrabold num text-white">
              {nextMilestone ? `${nextMilestone} wk` : '52+'}
            </div>
            <div className="text-[11px] text-zinc-400">Next milestone</div>
          </div>
        </div>
      </section>

      {/* Rest Token Offer */}
      {game.offer && !tokenOfferDismissed && (
        <div className="bg-white dark:bg-zinc-900 border border-dashed border-zinc-400 dark:border-zinc-600 rounded-2xl p-4 space-y-3">
          <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
            Last week (from {formatShortDate(game.offer.w)}) had {game.offer.n} session
            {game.offer.n === 1 ? '' : 's'}. Use 1 of your {game.tokens} rest token
            {game.tokens === 1 ? '' : 's'} to keep your streak alive?
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onUseRestToken}
              className="flex-1 min-h-[38px] px-3 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-bold cursor-pointer"
            >
              Use rest token
            </button>
            <button
              type="button"
              onClick={onSkipRestToken}
              className="min-h-[38px] px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
            >
              Not now
            </button>
          </div>
        </div>
      )}

      {/* This Week Practice Card */}
      <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-extrabold text-zinc-950 dark:text-zinc-50">
            This Week
          </h2>
          <span
            className={`text-xs font-bold num ${
              s.weekCount >= GOAL_MIN
                ? 'text-emerald-700 dark:text-emerald-400'
                : s.weekCount > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {s.weekCount} of {GOAL_MIN} {s.weekCount >= GOAL_MIN ? '· Goal met' : 'sessions'}
          </span>
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {WK_LABELS.map((label, i) => {
            const d = addDays(mon, i);
            const k = dateKey(d);
            const done = logs.has(k);
            const wd = d.getDay();
            const isGoalDay = GOAL_DAYS.includes(wd);
            const isFuture = k > t;
            const isToday = k === t;

            return (
              <button
                key={k}
                type="button"
                disabled={isFuture}
                onClick={() => onOpenLogModal(k)}
                aria-label={`${formatLongDate(k)}${done ? ', practiced' : ''}`}
                className={`min-h-[54px] rounded-xl py-1.5 px-0.5 flex flex-col items-center justify-center gap-1 text-[11px] font-bold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-default ${
                  done
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border border-zinc-900 dark:border-zinc-100'
                    : isGoalDay
                      ? 'bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 border border-dashed border-zinc-400 dark:border-zinc-600 hover:border-zinc-900 dark:hover:border-zinc-300'
                      : 'bg-zinc-50 dark:bg-zinc-950 text-zinc-500 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800 hover:border-zinc-400'
                } ${
                  isToday
                    ? 'ring-2 ring-zinc-950 dark:ring-zinc-100 ring-offset-1 ring-offset-white dark:ring-offset-zinc-900'
                    : ''
                }`}
              >
                <span className="text-xs leading-none">
                  {done ? '✓' : CORE_DAYS.includes(wd) ? '○' : wd === BONUS_DAY ? '+' : '·'}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <p className="text-xs text-zinc-500 dark:text-zinc-400">{weekMessage}</p>
      </section>

      {/* Primary Action at Bottom of Vertical Dashboard */}
      <button
        type="button"
        onClick={() => onOpenLogModal(t)}
        className={`w-full min-h-[54px] px-6 py-3.5 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-transform active:scale-[0.99] cursor-pointer ${
          practicedToday
            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
            : 'bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 text-white dark:text-zinc-950'
        }`}
      >
        {practicedToday ? (
          <>
            <Check className="w-4 h-4" />
            <span>Edit Today’s Practice</span>
          </>
        ) : (
          <>
            <Plus className="w-4 h-4" />
            <span>Log Today’s Practice</span>
          </>
        )}
      </button>
    </div>
  );
};
