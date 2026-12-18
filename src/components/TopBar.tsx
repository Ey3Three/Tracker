import React, { useRef } from 'react';
import { motion } from 'motion/react';
import { BookOpen, CalendarDays, Check, Plus, Sun, Timer } from 'lucide-react';
import { AppView } from '../types';
import { IntervalTimerController } from '../hooks/useIntervalTimer';
import {
  formatSessionPillClock,
  SessionTimerController,
} from '../hooks/useSessionTimer';

interface TopBarProps {
  view: AppView;
  onChangeView: (v: AppView) => void;
  practicedToday: boolean;
  onOpenTodayLog: () => void;
  sessionTimer: SessionTimerController;
  intervalTimer: IntervalTimerController;
}

const NAV_ITEMS: {
  id: AppView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'today', label: 'Today', icon: Sun },
  { id: 'practice', label: 'Practice', icon: Timer },
  { id: 'progress', label: 'Progress', icon: CalendarDays },
  { id: 'journal', label: 'Journal', icon: BookOpen },
];

export const TopBar: React.FC<TopBarProps> = ({
  view,
  onChangeView,
  practicedToday,
  onOpenTodayLog,
  sessionTimer,
  intervalTimer,
}) => {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const showSessionPill =
    view !== 'practice' && sessionTimer.started && sessionTimer.left > 0;
  const showIntervalPill =
    view !== 'practice' && intervalTimer.started && !intervalTimer.done;

  const intervalSeg = intervalTimer.curSeg;
  const intervalPillBg =
    !intervalSeg || intervalSeg.kind === 'active'
      ? 'bg-[#D82900] hover:bg-[#b82300]'
      : intervalSeg.kind === 'prep'
        ? 'bg-[#15803D] hover:bg-[#166534]'
        : 'bg-[#2563EB] hover:bg-[#1d4ed8]';
  const intervalPhaseShort =
    !intervalSeg || intervalSeg.kind === 'active'
      ? 'Engage'
      : intervalSeg.kind === 'prep'
        ? 'Ready'
        : 'Rest';
  const intervalCountdown = Math.max(0, Math.ceil(intervalTimer.leftSecs));

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const nextIdx =
      e.key === 'ArrowRight'
        ? (idx + 1) % NAV_ITEMS.length
        : (idx + NAV_ITEMS.length - 1) % NAV_ITEMS.length;
    onChangeView(NAV_ITEMS[nextIdx].id);
    tabRefs.current[nextIdx]?.focus();
  };

  return (
    <>
      <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top,0px)] bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md border-b border-zinc-200 dark:border-zinc-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-6">
          <a
            href="#today"
            onClick={(e) => {
              e.preventDefault();
              onChangeView('today');
            }}
            className="text-base sm:text-lg font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50 whitespace-nowrap shrink-0"
          >
            Yoga Journey
          </a>

          <nav
            role="tablist"
            aria-label="Views"
            className="hidden sm:flex items-center gap-6"
          >
            {NAV_ITEMS.map((item, idx) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  role="tab"
                  type="button"
                  id={`tab-${item.id}`}
                  aria-selected={active}
                  aria-controls={`view-${item.id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => onChangeView(item.id)}
                  onKeyDown={(e) => handleKeyDown(e, idx)}
                  className={`relative py-4 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'text-zinc-950 dark:text-zinc-50'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {item.label}
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-underline"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-zinc-950 dark:bg-zinc-50 rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {showIntervalPill && (
              <button
                type="button"
                onClick={() => onChangeView('practice')}
                aria-label={
                  intervalTimer.running
                    ? `Interval timer running (${intervalPhaseShort}, ${intervalCountdown}s left), return to Practice`
                    : `Interval timer paused (${intervalPhaseShort}, ${intervalCountdown}s left), return to Practice`
                }
                title="Return to interval timer"
                className={`min-h-[38px] px-3 py-1.5 rounded-full text-white text-xs sm:text-sm font-bold font-mono-num whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs ${intervalPillBg}`}
              >
                <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                  {intervalTimer.running && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      intervalTimer.running ? 'bg-white' : 'bg-white/50'
                    }`}
                  />
                </span>
                <span className="hidden xs:inline sm:inline">{intervalPhaseShort}</span>
                <span>{intervalCountdown}s</span>
              </button>
            )}

            {showSessionPill && (
              <button
                type="button"
                onClick={() => onChangeView('practice')}
                aria-label={
                  sessionTimer.running
                    ? 'Session timer running, return to Practice'
                    : 'Session timer paused, return to Practice'
                }
                title={
                  sessionTimer.running
                    ? 'Session timer running — click to return to Practice'
                    : 'Session timer paused — click to return to Practice'
                }
                className="min-h-[38px] px-3 py-1.5 rounded-full bg-zinc-950 text-white dark:bg-zinc-900 border border-zinc-800 dark:border-zinc-700 hover:bg-zinc-800 dark:hover:bg-zinc-800 text-xs sm:text-sm font-bold font-mono-num whitespace-nowrap shrink-0 inline-flex items-center gap-2 transition-colors cursor-pointer shadow-xs"
              >
                <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                  {sessionTimer.running && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                      sessionTimer.running ? 'bg-[#D82900]' : 'bg-red-500/50'
                    }`}
                  />
                </span>
                <span>{formatSessionPillClock(sessionTimer.left)}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenTodayLog}
              className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                practicedToday
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200'
              }`}
            >
              {practicedToday ? (
                <>
                  <Check className="w-4 h-4 shrink-0" />
                  <span>Practiced</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Log practice</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile bottom thumb-zone tab bar */}
      <nav
        role="tablist"
        aria-label="Mobile views"
        className="sm:hidden fixed bottom-0 left-0 right-0 z-40 h-[calc(3.5rem+env(safe-area-inset-bottom,0px))] bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-4 items-center pb-[env(safe-area-inset-bottom,0px)]"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => onChangeView(item.id)}
              className={`relative h-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                active
                  ? 'text-zinc-950 dark:text-zinc-50 font-bold'
                  : 'text-zinc-500 dark:text-zinc-400 font-medium'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                  aria-hidden="true"
                  className="absolute top-0 inset-x-4 h-0.5 bg-zinc-950 dark:bg-zinc-50 rounded-full"
                />
              )}
              <Icon className="w-5 h-5" />
              <span className="text-[10px] leading-none tracking-tight">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
