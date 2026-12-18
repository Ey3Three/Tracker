import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Pause,
  Play,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { formatTimerClock } from '../engine';
import { IntervalTimerController } from '../hooks/useIntervalTimer';
import {
  formatSessionPillClock,
  SessionTimerController,
} from '../hooks/useSessionTimer';
import { PracticeLog } from '../types';

interface QuickJournalPanelProps {
  today: string;
  todayLog: PracticeLog | undefined;
  intervalTimer: IntervalTimerController;
  sessionTimer: SessionTimerController;
  onSaveQuickJournal: (patch: { notes: string; questions: string }) => void;
  onOpenFullLog: (section?: 'session' | 'body' | 'notes') => void;
  /** When provided, renders the pinned live mini-timer bar and 1-tap return button. */
  onBackToTimer?: () => void;
  /** Auto-focus the notes textarea on mount (used for the 1-tap mobile drawer). */
  autoFocus?: boolean;
}

type QuickTab = 'notes' | 'questions';

export const QuickJournalPanel: React.FC<QuickJournalPanelProps> = ({
  today,
  todayLog,
  intervalTimer,
  sessionTimer,
  onSaveQuickJournal,
  onOpenFullLog,
  onBackToTimer,
  autoFocus = false,
}) => {
  const [tab, setTab] = useState<QuickTab>('notes');
  const [notes, setNotes] = useState(() => todayLog?.notes ?? '');
  const [questions, setQuestions] = useState(() => todayLog?.questions ?? '');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>(() =>
    todayLog?.notes || todayLog?.questions ? 'saved' : 'idle',
  );

  const notesRef = useRef(notes);
  const questionsRef = useRef(questions);
  const dirtyRef = useRef(false);
  const lastCommittedRef = useRef<{ notes: string; questions: string }>({
    notes: todayLog?.notes ?? '',
    questions: todayLog?.questions ?? '',
  });
  const debounceRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const onSaveRef = useRef(onSaveQuickJournal);
  onSaveRef.current = onSaveQuickJournal;

  notesRef.current = notes;
  questionsRef.current = questions;

  // Sync external edits (e.g. from LogPracticeModal, Gist sync, or midnight rollover)
  // without clobbering unsaved keystrokes while the user is typing.
  const externalNotes = todayLog?.notes ?? '';
  const externalQuestions = todayLog?.questions ?? '';

  useEffect(() => {
    if (dirtyRef.current) return;
    if (textareaRef.current && document.activeElement === textareaRef.current) return;
    if (
      externalNotes !== lastCommittedRef.current.notes ||
      externalQuestions !== lastCommittedRef.current.questions
    ) {
      setNotes(externalNotes);
      setQuestions(externalQuestions);
      lastCommittedRef.current = {
        notes: externalNotes,
        questions: externalQuestions,
      };
      setSaveState(externalNotes || externalQuestions ? 'saved' : 'idle');
    }
  }, [today, externalNotes, externalQuestions]);

  // Reset cleanly if the calendar day rolls over while open.
  const prevTodayRef = useRef(today);
  useEffect(() => {
    if (prevTodayRef.current !== today) {
      prevTodayRef.current = today;
      dirtyRef.current = false;
      setNotes(externalNotes);
      setQuestions(externalQuestions);
      lastCommittedRef.current = {
        notes: externalNotes,
        questions: externalQuestions,
      };
      setSaveState(externalNotes || externalQuestions ? 'saved' : 'idle');
    }
  }, [today, externalNotes, externalQuestions]);

  useEffect(() => {
    if (autoFocus) {
      // Focus right after the slide-in frame so mobile keyboards open smoothly.
      const id = window.setTimeout(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          const len = el.value.length;
          el.setSelectionRange(len, len);
        }
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [autoFocus, tab]);

  const flushSave = useCallback(() => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    const nextNotes = notesRef.current;
    const nextQuestions = questionsRef.current;
    lastCommittedRef.current = {
      notes: nextNotes.trim(),
      questions: nextQuestions.trim(),
    };
    onSaveRef.current({ notes: nextNotes, questions: nextQuestions });
    setSaveState(nextNotes.trim() || nextQuestions.trim() ? 'saved' : 'idle');
  }, []);

  // Flush any pending edits if the panel closes or unmounts.
  useEffect(() => () => flushSave(), [flushSave]);

  const scheduleSave = useCallback(() => {
    dirtyRef.current = true;
    setSaveState('saving');
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      flushSave();
    }, 450);
  }, [flushSave]);

  const handleChangeNotes = (val: string) => {
    setNotes(val);
    notesRef.current = val;
    scheduleSave();
  };

  const handleChangeQuestions = (val: string) => {
    setQuestions(val);
    questionsRef.current = val;
    scheduleSave();
  };

  const handleBack = () => {
    flushSave();
    onBackToTimer?.();
  };

  const handleOpenFull = () => {
    flushSave();
    onOpenFullLog('notes');
  };

  const stampContext = () => {
    const seg = intervalTimer.curSeg;
    const label = seg?.pose
      ? `${seg.pose}: `
      : intervalTimer.protocol.poses.length
        ? `${intervalTimer.protocol.poses.join(', ')}: `
        : intervalTimer.protocol.mode === 'rom'
          ? 'ROM stretch: '
          : 'Strength set: ';

    if (tab === 'notes') {
      const prefix = notes.trim().length > 0 && !notes.endsWith('\n') ? '\n' : '';
      const next = `${notes}${prefix}${label}`;
      handleChangeNotes(next);
    } else {
      const prefix =
        questions.trim().length > 0 && !questions.endsWith('\n') ? '\n' : '';
      const next = `${questions}${prefix}${label}`;
      handleChangeQuestions(next);
    }
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  };

  const { curSeg, done, running, leftSecs, segmentIndex, queue } = intervalTimer;
  const miniPhaseBg = done
    ? 'bg-zinc-900'
    : !curSeg || curSeg.kind === 'active'
      ? 'bg-[#D82900]'
      : curSeg.kind === 'prep'
        ? 'bg-[#15803D]'
        : 'bg-[#2563EB]';
  const countdownNum = done
    ? '0'
    : String(Math.max(0, Math.ceil(curSeg ? leftSecs : 0)));

  const questionCount = questions
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean).length;

  return (
    <div className="flex flex-col h-full">
      {/* Pinned Live Mini-Timer Bar when in mobile quick-switch overlay */}
      {onBackToTimer && (
        <div
          className={`${miniPhaseBg} text-white px-4 py-3 shrink-0 transition-colors duration-300 shadow-md`}
        >
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleBack}
              className="min-h-[42px] px-3.5 py-1.5 rounded-xl bg-black/25 hover:bg-black/35 text-white font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Timer</span>
            </button>

            <button
              type="button"
              onClick={handleBack}
              aria-label="Return to full timer view"
              className="flex items-center gap-2.5 min-w-0 cursor-pointer text-left"
            >
              <span className="text-3xl font-light leading-none font-mono-num">
                {countdownNum}
              </span>
              <div className="min-w-0 leading-tight">
                <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-white/90 truncate">
                  {done ? 'Done' : curSeg?.label ?? 'Ready'}
                </div>
                <div className="text-[11px] text-white/80 font-mono-num truncate">
                  {done ? queue.length : Math.min(queue.length, segmentIndex + 1)}/
                  {queue.length} · {formatTimerClock(intervalTimer.remainingTotalSecs)}
                  {sessionTimer.started && sessionTimer.left > 0
                    ? ` · Full ${formatSessionPillClock(sessionTimer.left)}`
                    : ''}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => intervalTimer.startOrPause()}
              aria-label={running ? 'Pause timer' : 'Start timer'}
              className="min-h-[42px] min-w-[42px] rounded-xl bg-black/25 hover:bg-black/35 grid place-items-center cursor-pointer shrink-0 transition-colors"
            >
              {running ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Main Journal Surface */}
      <div
        className={`flex-1 flex flex-col ${
          onBackToTimer
            ? 'max-w-2xl w-full mx-auto px-4 py-4 gap-3.5'
            : 'space-y-3.5'
        }`}
      >
        {/* Header Row */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
              Practice Journal
            </h2>
            <span
              className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1"
              aria-live="polite"
            >
              {saveState === 'saving' && 'Saving…'}
              {saveState === 'saved' && (
                <>
                  <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  <span>Saved to today</span>
                </>
              )}
            </span>
          </div>

          <button
            type="button"
            onClick={handleOpenFull}
            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 text-xs font-bold text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Full log</span>
          </button>
        </div>

        {/* Notes / Questions Switcher + 1-tap Stamp */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div
            role="tablist"
            aria-label="Practice journal field"
            className="inline-grid grid-cols-2 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'notes'}
              onClick={() => setTab('notes')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                tab === 'notes'
                  ? 'bg-white dark:bg-zinc-100 text-zinc-950 shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              Notes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'questions'}
              onClick={() => setTab('questions')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                tab === 'questions'
                  ? 'bg-white dark:bg-zinc-100 text-zinc-950 shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              Questions{questionCount > 0 ? ` (${questionCount})` : ''}
            </button>
          </div>

          <button
            type="button"
            onClick={stampContext}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer transition-colors"
            title="Insert current pose or timer label"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              + {curSeg?.pose || (intervalTimer.protocol.mode === 'rom' ? 'ROM' : 'Strength')}
            </span>
          </button>
        </div>

        {/* Active Textarea */}
        {tab === 'notes' ? (
          <textarea
            ref={textareaRef}
            aria-label="Today's practice notes"
            rows={onBackToTimer ? 10 : 7}
            placeholder="Jot sensations, cues that landed, tightness, breath, breakthroughs… Auto-saves as you type."
            value={notes}
            onChange={(e) => handleChangeNotes(e.target.value)}
            onBlur={flushSave}
            className="w-full flex-1 min-h-[160px] px-3.5 py-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm sm:text-[15px] leading-relaxed text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-100 resize-y"
          />
        ) : (
          <textarea
            ref={textareaRef}
            aria-label="Questions to explore"
            rows={onBackToTimer ? 10 : 7}
            placeholder="Questions to look into later (one per line) — they automatically appear in your Journal Explore list."
            value={questions}
            onChange={(e) => handleChangeQuestions(e.target.value)}
            onBlur={flushSave}
            className="w-full flex-1 min-h-[160px] px-3.5 py-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm sm:text-[15px] leading-relaxed text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-100 resize-y"
          />
        )}

        {/* Bottom 1-Tap Return Button in mobile overlay */}
        {onBackToTimer && (
          <div className="pt-1 pb-[env(safe-area-inset-bottom,0px)]">
            <button
              type="button"
              onClick={handleBack}
              className="w-full min-h-[48px] px-5 rounded-2xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 transition-opacity"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Timer</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
