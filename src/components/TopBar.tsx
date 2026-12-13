import React, { useRef } from 'react';
import { motion } from 'motion/react';
import { BookOpen, CalendarDays, Check, Plus, Sun, Timer } from 'lucide-react';
import { AppView } from '../types';

interface TopBarProps {
  view: AppView;
  onChangeView: (v: AppView) => void;
  practicedToday: boolean;
  onOpenTodayLog: () => void;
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
}) => {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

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
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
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
