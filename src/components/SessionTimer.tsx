import React from 'react';
import { BookOpen } from 'lucide-react';
import {
  formatSessionClock,
  SessionTimerController,
} from '../hooks/useSessionTimer';

interface SessionTimerProps {
  timer: SessionTimerController;
  onOpenQuickJournal?: () => void;
  hasNotesToday?: boolean;
}

export const SessionTimer: React.FC<SessionTimerProps> = ({
  timer,
  onOpenQuickJournal,
  hasNotesToday = false,
}) => {
  const { left, started, running, pct, start, pause, reset } = timer;

  return (
    <section
      aria-label="Full practice session timer"
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-6"
    >
      <div className="rounded-[28px] overflow-hidden bg-zinc-950 text-white shadow-xl border border-zinc-800">
        <div className="h-1.5 w-full bg-white/10">
          <div
            className="h-full bg-[#D82900] transition-all duration-300"
            style={{ width: `${pct.toFixed(2)}%` }}
          />
        </div>
        <div className="p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.14em] text-zinc-400">
              Full practice · 1 hour 15 minutes
            </div>
            <div
              className="text-6xl sm:text-7xl font-black tracking-tight num mt-1"
              role="timer"
              aria-live="off"
            >
              {formatSessionClock(left)}
            </div>
            <div className="text-sm text-zinc-400 mt-1">
              {running
                ? 'A soft chime every 15 minutes. It logs the session at zero.'
                : started
                  ? 'Paused.'
                  : 'Tap Start Practice when you step on the mat.'}
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            {running ? (
              <button
                type="button"
                onClick={pause}
                className="min-h-[52px] px-6 rounded-2xl bg-white text-zinc-950 font-bold text-base cursor-pointer hover:bg-zinc-200 transition-colors"
              >
                Pause
              </button>
            ) : (
              <button
                type="button"
                onClick={start}
                className="min-h-[52px] px-6 rounded-2xl bg-[#D82900] text-white font-bold text-base cursor-pointer hover:bg-[#b82300] transition-colors"
              >
                {started ? 'Resume' : 'Start Practice'}
              </button>
            )}
            {onOpenQuickJournal && (
              <button
                type="button"
                onClick={onOpenQuickJournal}
                className="min-h-[52px] px-4 rounded-2xl bg-white/10 text-white font-semibold text-sm sm:text-base inline-flex items-center gap-2 cursor-pointer hover:bg-white/20 transition-colors"
              >
                <BookOpen className="w-4 h-4 shrink-0" />
                <span>Journal</span>
                {hasNotesToday && (
                  <span
                    className="h-2 w-2 rounded-full bg-emerald-400 shrink-0"
                    aria-label="Notes saved today"
                  />
                )}
              </button>
            )}
            {started && (
              <button
                type="button"
                onClick={reset}
                className="min-h-[52px] px-5 rounded-2xl bg-white/10 text-white font-semibold text-base cursor-pointer hover:bg-white/20 transition-colors"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
