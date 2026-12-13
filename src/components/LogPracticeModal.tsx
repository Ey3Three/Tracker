import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  DURS,
  FELT_AREAS,
  MOODS,
  PAIN_AREAS,
  PEAKS,
  STYLES,
} from '../constants';
import { addDays, dateKey, formatShortDate, parseDate, todayKey } from '../engine';
import { MoodKey, PoseGoal, PracticeLog } from '../types';

type LogSection = 'session' | 'body' | 'notes';

interface LogPracticeModalProps {
  open: boolean;
  draft: PracticeLog;
  editingExisting: boolean;
  goals: PoseGoal[];
  busy: boolean;
  onClose: () => void;
  onSelectDate: (date: string) => void;
  onChangeDraft: (updater: (prev: PracticeLog) => PracticeLog) => void;
  onSave: () => void;
  onDelete: (date: string) => void;
}

const toggleArrayItem = (arr: string[], item: string): string[] =>
  arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];

export const LogPracticeModal: React.FC<LogPracticeModalProps> = ({
  open,
  draft,
  editingExisting,
  goals,
  busy,
  onClose,
  onSelectDate,
  onChangeDraft,
  onSave,
  onDelete,
}) => {
  const [section, setSection] = useState<LogSection>('session');
  const [deleteArmed, setDeleteArmed] = useState(false);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setDeleteArmed(false);
      setSection('session');
    }
  }, [open]);

  useEffect(() => {
    setDeleteArmed(false);
  }, [draft.date]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const openDatePicker = () => {
    const input = dateInputRef.current;
    if (!input) return;
    try {
      if (typeof input.showPicker === 'function') {
        input.showPicker();
        return;
      }
    } catch {
      // fall through to focus/click
    }
    input.focus();
    input.click();
  };

  const t = todayKey();
  const activeGoals = goals.filter((g) => g.status === 'Active');
  const goalPoseNames = [
    ...new Set([
      ...activeGoals.map((g) => g.pose),
      ...Object.keys(draft.goals || {}),
    ]),
  ];

  const stepDate = (delta: number) => {
    const next = dateKey(addDays(parseDate(draft.date || t), delta));
    if (next <= t) {
      setDeleteArmed(false);
      onSelectDate(next);
    }
  };

  const adjustDuration = (delta: number) => {
    onChangeDraft((prev) => {
      const cur = prev.duration ?? 60;
      const next = Math.min(300, Math.max(5, cur + delta));
      return { ...prev, duration: next };
    });
  };

  const dateLabel =
    draft.date === t
      ? `Today · ${formatShortDate(draft.date)}`
      : parseDate(draft.date).toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        });

  const sections: { id: LogSection; label: string }[] = [
    { id: 'session', label: 'Session' },
    { id: 'body', label: 'Body & Poses' },
    { id: 'notes', label: 'Notes' },
  ];

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="log-modal-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />

          {/* Sheet */}
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden"
          >
            {/* Header + Date Stepper */}
            <div className="px-5 pt-4 pb-3 border-b border-zinc-200 dark:border-zinc-800 space-y-3 shrink-0">
              <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto sm:hidden" />

              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2
                    id="log-modal-title"
                    className="text-lg font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50"
                  >
                    {editingExisting ? 'Edit Practice' : 'Log Practice'}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {editingExisting
                      ? `Updating entry for ${formatShortDate(draft.date)}`
                      : 'Record session details at your own pace'}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  {editingExisting &&
                    (!deleteArmed ? (
                      <button
                        type="button"
                        onClick={() => setDeleteArmed(true)}
                        aria-label="Delete log"
                        className="min-h-[36px] min-w-[36px] rounded-lg text-zinc-400 hover:text-red-600 dark:hover:text-red-400 grid place-items-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setDeleteArmed(false);
                          onDelete(draft.date);
                        }}
                        className="min-h-[36px] px-3 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer"
                      >
                        Confirm delete
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="min-h-[36px] min-w-[36px] rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 grid place-items-center hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Clean Packaged Date Bar + Section Tabs */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="inline-flex items-center rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-1">
                  <button
                    type="button"
                    onClick={() => stepDate(-1)}
                    aria-label="Previous day"
                    className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-white dark:hover:bg-zinc-800 grid place-items-center text-zinc-700 dark:text-zinc-300 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <div className="relative inline-flex items-center">
                    <button
                      type="button"
                      onClick={openDatePicker}
                      aria-label="Pick specific date"
                      className="px-3 py-1 text-xs font-bold text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap rounded-lg hover:bg-white dark:hover:bg-zinc-800"
                    >
                      <Calendar className="w-3.5 h-3.5 text-zinc-500" />
                      <span>{dateLabel}</span>
                    </button>
                    <input
                      ref={dateInputRef}
                      type="date"
                      max={t}
                      value={draft.date}
                      onChange={(e) => {
                        if (e.target.value) {
                          setDeleteArmed(false);
                          onSelectDate(e.target.value);
                        }
                      }}
                      tabIndex={-1}
                      aria-hidden="true"
                      className="sr-only"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={draft.date >= t}
                    onClick={() => stepDate(1)}
                    aria-label="Next day"
                    className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-white dark:hover:bg-zinc-800 grid place-items-center text-zinc-700 dark:text-zinc-300 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Packaged Section Switcher */}
                <div className="grid grid-cols-3 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                  {sections.map((s) => {
                    const active = section === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSection(s.id)}
                        className={`relative min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? 'text-zinc-950 dark:text-zinc-950'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="log-modal-section-pill"
                            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                            className="absolute inset-0 bg-white dark:bg-zinc-100 rounded-lg shadow-xs"
                          />
                        )}
                        <span className="relative z-10">{s.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="p-5 overflow-y-auto flex-1">
              <AnimatePresence mode="wait">
                {section === 'session' && (
                  <motion.div
                    key="session"
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 8 }}
                    transition={{ duration: 0.15 }}
                    className="space-y-5"
                  >
                    {/* Packaged Duration Bar */}
                    <div className="space-y-2">
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                          Duration
                        </span>
                        <span className="text-xs font-bold num text-zinc-900 dark:text-zinc-100">
                          {draft.duration ? `${draft.duration} min` : 'Not set'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="grid grid-cols-5 flex-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 gap-1">
                          {DURS.map((m) => {
                            const active = draft.duration === m;
                            return (
                              <button
                                key={m}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  onChangeDraft((prev) => ({
                                    ...prev,
                                    duration: prev.duration === m ? null : m,
                                  }))
                                }
                                className={`min-h-[38px] rounded-lg text-xs font-bold num transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-xs'
                                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
                                }`}
                              >
                                {m}m
                              </button>
                            );
                          })}
                        </div>

                        <div className="inline-flex items-center p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                          <button
                            type="button"
                            onClick={() => adjustDuration(-5)}
                            aria-label="Decrease duration 5 minutes"
                            className="min-h-[38px] min-w-[34px] rounded-lg hover:bg-white dark:hover:bg-zinc-800 grid place-items-center text-zinc-700 dark:text-zinc-300 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustDuration(5)}
                            aria-label="Increase duration 5 minutes"
                            className="min-h-[38px] min-w-[34px] rounded-lg hover:bg-white dark:hover:bg-zinc-800 grid place-items-center text-zinc-700 dark:text-zinc-300 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Packaged Style Grid */}
                    <div className="space-y-2">
                      <span className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Style
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 p-1.5 rounded-2xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 gap-1.5">
                        {STYLES.map((style) => {
                          const active = draft.style === style;
                          return (
                            <button
                              key={style}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                onChangeDraft((prev) => ({
                                  ...prev,
                                  style: prev.style === style ? null : style,
                                }))
                              }
                              className={`min-h-[40px] px-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                                active
                                  ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-xs'
                                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-white/70 dark:hover:bg-zinc-900'
                              }`}
                            >
                              {style}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Packaged Mood Strip */}
                    <div className="space-y-2">
                      <span className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        How did you feel?
                      </span>
                      <div className="grid grid-cols-5 p-1.5 rounded-2xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 gap-1">
                        {(
                          Object.entries(MOODS) as [MoodKey, [string, string]][]
                        ).map(([k, [emoji, label]]) => {
                          const active = draft.mood === k;
                          return (
                            <button
                              key={k}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                onChangeDraft((prev) => ({
                                  ...prev,
                                  mood: prev.mood === k ? null : k,
                                }))
                              }
                              className={`min-h-[54px] px-1 py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors cursor-pointer ${
                                active
                                  ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-xs'
                                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-white/70 dark:hover:bg-zinc-900'
                              }`}
                            >
                              <span className="text-base leading-none" aria-hidden="true">
                                {emoji}
                              </span>
                              <span className="truncate max-w-full">{label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Packaged Intensity Connected Bar */}
                    <div className="space-y-2">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="font-bold text-zinc-700 dark:text-zinc-300">
                          Intensity
                        </span>
                        <span className="text-zinc-500 dark:text-zinc-400">
                          {draft.intensity ? `${draft.intensity} / 5` : 'Optional'}
                        </span>
                      </div>
                      <div className="grid grid-cols-5 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 gap-1">
                        {[1, 2, 3, 4, 5].map((n) => {
                          const active = draft.intensity === n;
                          return (
                            <button
                              key={n}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                onChangeDraft((prev) => ({
                                  ...prev,
                                  intensity: prev.intensity === n ? null : n,
                                }))
                              }
                              className={`min-h-[38px] rounded-lg text-sm font-bold num transition-colors cursor-pointer ${
                                active
                                  ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-xs'
                                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-white/70 dark:hover:bg-zinc-900'
                              }`}
                            >
                              {n}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </motion.div>
                )}

                {section === 'body' && (
                  <motion.div
                    key="body"
                    initial={{ opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -8 }}
                    transition={{ duration: 0.15 }}
                    className="space-y-5"
                  >
                    {/* Pose Goal Check-ins */}
                    {goalPoseNames.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                          Pose Goal Check-in · ability 1–5
                        </div>
                        <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-800">
                          {goalPoseNames.map((pose) => {
                            const goalObj = goals.find((g) => g.pose === pose);
                            const stepName = goalObj
                              ? goalObj.steps[
                                  Math.min(goalObj.step, goalObj.steps.length) - 1
                                ]
                              : '';
                            const rating = draft.goals[pose] || {
                              ability: null,
                              restriction: '',
                            };

                            return (
                              <div key={pose} className="p-3.5 space-y-2.5">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                                    {pose}
                                    {stepName && (
                                      <span className="font-normal text-zinc-500 dark:text-zinc-400">
                                        {' '}
                                        · {stepName}
                                      </span>
                                    )}
                                  </div>
                                  <div className="inline-flex p-0.5 rounded-lg bg-zinc-200/70 dark:bg-zinc-900 gap-0.5">
                                    {[1, 2, 3, 4, 5].map((n) => {
                                      const active = rating.ability === n;
                                      return (
                                        <button
                                          key={n}
                                          type="button"
                                          aria-pressed={active}
                                          onClick={() =>
                                            onChangeDraft((prev) => {
                                              const cur = prev.goals[pose] || {
                                                ability: null,
                                                restriction: '',
                                              };
                                              return {
                                                ...prev,
                                                goals: {
                                                  ...prev.goals,
                                                  [pose]: {
                                                    ...cur,
                                                    ability: cur.ability === n ? null : n,
                                                  },
                                                },
                                              };
                                            })
                                          }
                                          className={`min-h-[30px] min-w-[30px] rounded-md text-xs font-bold num cursor-pointer ${
                                            active
                                              ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
                                              : 'text-zinc-600 dark:text-zinc-400'
                                          }`}
                                        >
                                          {n}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                                <input
                                  type="text"
                                  placeholder="Where is the restriction?"
                                  aria-label={`${pose} restriction`}
                                  value={rating.restriction}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    onChangeDraft((prev) => {
                                      const cur = prev.goals[pose] || {
                                        ability: null,
                                        restriction: '',
                                      };
                                      return {
                                        ...prev,
                                        goals: {
                                          ...prev.goals,
                                          [pose]: {
                                            ...cur,
                                            restriction: val,
                                          },
                                        },
                                      };
                                    });
                                  }}
                                  className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100"
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Peak Poses Grid */}
                    <div className="space-y-2">
                      <span className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Skills / Peak Poses
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-3 p-1.5 rounded-2xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 gap-1.5">
                        {PEAKS.map((pose) => {
                          const active = draft.peaks.includes(pose);
                          return (
                            <button
                              key={pose}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                onChangeDraft((prev) => ({
                                  ...prev,
                                  peaks: toggleArrayItem(prev.peaks, pose),
                                }))
                              }
                              className={`min-h-[36px] px-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                                active
                                  ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-xs'
                                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-white/70 dark:hover:bg-zinc-900'
                              }`}
                            >
                              {pose}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Where You Felt It */}
                    <div className="space-y-2">
                      <span className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Where did you feel it?
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 p-1.5 rounded-2xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 gap-1">
                        {FELT_AREAS.map((area) => {
                          const active = draft.felt.includes(area);
                          return (
                            <button
                              key={area}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                onChangeDraft((prev) => ({
                                  ...prev,
                                  felt: toggleArrayItem(prev.felt, area),
                                }))
                              }
                              className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold truncate transition-colors cursor-pointer ${
                                active
                                  ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
                                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-white/70 dark:hover:bg-zinc-900'
                              }`}
                            >
                              {area}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Pain Toggle & Package */}
                    <div className="space-y-3 pt-1">
                      <button
                        type="button"
                        aria-pressed={draft.pain}
                        onClick={() =>
                          onChangeDraft((prev) => ({ ...prev, pain: !prev.pain }))
                        }
                        className={`w-full min-h-[42px] px-4 rounded-xl text-xs font-bold border flex items-center justify-between cursor-pointer transition-colors ${
                          draft.pain
                            ? 'bg-red-600 text-white border-red-600'
                            : 'bg-zinc-100 dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        <span>Pain or irritation during practice?</span>
                        <span>{draft.pain ? 'Yes · Tap to clear' : 'No'}</span>
                      </button>

                      {draft.pain && (
                        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/50 space-y-3.5">
                          <div className="space-y-1.5">
                            <span className="block text-xs font-bold text-red-900 dark:text-red-200">
                              Areas
                            </span>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                              {PAIN_AREAS.map((area) => {
                                const active = draft.painAreas.includes(area);
                                return (
                                  <button
                                    key={area}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() =>
                                      onChangeDraft((prev) => ({
                                        ...prev,
                                        painAreas: toggleArrayItem(
                                          prev.painAreas,
                                          area,
                                        ),
                                      }))
                                    }
                                    className={`min-h-[32px] px-2 rounded-lg text-[11px] font-semibold truncate cursor-pointer ${
                                      active
                                        ? 'bg-red-600 text-white'
                                        : 'bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300'
                                    }`}
                                  >
                                    {area}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <span className="block text-xs font-bold text-red-900 dark:text-red-200">
                              Severity (1–10)
                            </span>
                            <div className="grid grid-cols-10 p-1 rounded-xl bg-white dark:bg-zinc-950 gap-1">
                              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
                                const active = draft.severity === n;
                                return (
                                  <button
                                    key={n}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() =>
                                      onChangeDraft((prev) => ({
                                        ...prev,
                                        severity: prev.severity === n ? null : n,
                                      }))
                                    }
                                    className={`min-h-[34px] rounded-lg text-xs font-bold num cursor-pointer ${
                                      active
                                        ? 'bg-red-600 text-white'
                                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                                    }`}
                                  >
                                    {n}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <textarea
                            rows={2}
                            aria-label="Pain notes"
                            placeholder="What triggered it, what helped"
                            value={draft.painNotes}
                            onChange={(e) =>
                              onChangeDraft((prev) => ({
                                ...prev,
                                painNotes: e.target.value,
                              }))
                            }
                            className="w-full px-3 py-2 rounded-xl border border-red-200 dark:border-red-900 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
                          />
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}

                {section === 'notes' && (
                  <motion.div
                    key="notes"
                    initial={{ opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -8 }}
                    transition={{ duration: 0.15 }}
                    className="space-y-4"
                  >
                    <div className="space-y-1.5">
                      <label
                        htmlFor="modal-notes"
                        className="block text-xs font-bold text-zinc-700 dark:text-zinc-300"
                      >
                        Session notes
                      </label>
                      <textarea
                        id="modal-notes"
                        rows={6}
                        placeholder="Sequence, cues that landed, what felt open or tight, insights…"
                        value={draft.notes}
                        onChange={(e) =>
                          onChangeDraft((prev) => ({
                            ...prev,
                            notes: e.target.value,
                          }))
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="modal-questions"
                        className="block text-xs font-bold text-zinc-700 dark:text-zinc-300"
                      >
                        Questions to explore
                      </label>
                      <textarea
                        id="modal-questions"
                        rows={3}
                        placeholder="One per line, e.g. How do we get the most out of lunges?"
                        value={draft.questions}
                        onChange={(e) =>
                          onChangeDraft((prev) => ({
                            ...prev,
                            questions: e.target.value,
                          }))
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Pinned Footer */}
            <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-bold text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDeleteArmed(false);
                  onSave();
                }}
                className="min-h-[42px] flex-1 sm:flex-none sm:min-w-[200px] px-6 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-sm font-extrabold hover:opacity-90 cursor-pointer disabled:opacity-50"
              >
                {busy
                  ? 'Saving…'
                  : editingExisting
                    ? 'Update practice'
                    : 'Save practice'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
