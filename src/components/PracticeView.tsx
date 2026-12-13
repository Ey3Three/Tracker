import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { TIMER_PROTOCOLS } from '../constants';
import { buildTimerQueue, formatShortDate, formatTimerClock } from '../engine';
import { SessionTimerController } from '../hooks/useSessionTimer';
import { PoseGoal, PracticeLog, TimerMode, TimerProtocol } from '../types';
import { SessionTimer } from './SessionTimer';

const TIMER_STORAGE_KEY = 'yogaJourney.timerProtocol.v3';

interface PracticeViewProps {
  sessionTimer: SessionTimerController;
  logs: Map<string, PracticeLog>;
  goals: PoseGoal[];
  onLogTimerSession: (params: {
    minutes: number;
    poses: string[];
    summaryLine: string;
  }) => void;
  onStepUpGoal: (goal: PoseGoal) => void;
  onAddGoal: (pose: string, ladder: string, focus: string) => void;
  onDeleteGoal: (goalId: string) => void;
  onToast: (msg: string) => void;
}

function loadSavedProtocol(): TimerProtocol {
  try {
    const raw = JSON.parse(localStorage.getItem(TIMER_STORAGE_KEY) || 'null');
    if (raw && typeof raw === 'object' && (raw.mode === 'strength' || raw.mode === 'rom')) {
      const base = TIMER_PROTOCOLS[raw.mode as TimerMode];
      return {
        ...base,
        rounds: typeof raw.rounds === 'number' ? raw.rounds : base.rounds,
        prep: typeof raw.prep === 'number' ? raw.prep : base.prep,
        prePassive:
          typeof raw.prePassive === 'number' ? raw.prePassive : base.prePassive,
        active: typeof raw.active === 'number' ? raw.active : base.active,
        passive: typeof raw.passive === 'number' ? raw.passive : base.passive,
        poses: Array.isArray(raw.poses) ? raw.poses : [],
        cue: typeof raw.cue === 'string' ? raw.cue : base.cue,
      };
    }
  } catch {
    // ignore corrupt cache
  }
  return { ...TIMER_PROTOCOLS.strength, poses: [] };
}

type NumericProtocolField = 'rounds' | 'prep' | 'prePassive' | 'active' | 'passive';

function draftsFromProtocol(p: TimerProtocol): Record<NumericProtocolField, string> {
  return {
    rounds: String(p.rounds),
    prep: String(p.prep),
    prePassive: String(p.prePassive ?? 60),
    active: String(p.active),
    passive: String(p.passive),
  };
}

export const PracticeView: React.FC<PracticeViewProps> = ({
  sessionTimer,
  logs,
  goals,
  onLogTimerSession,
  onStepUpGoal,
  onAddGoal,
  onDeleteGoal,
  onToast,
}) => {
  const [protocol, setProtocol] = useState<TimerProtocol>(() => loadSavedProtocol());
  const [numDrafts, setNumDrafts] = useState<Record<NumericProtocolField, string>>(() =>
    draftsFromProtocol(protocol),
  );
  const [posesText, setPosesText] = useState(() => protocol.poses.join(', '));
  const [segmentIndex, setSegmentIndex] = useState(0);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [workSecs, setWorkSecs] = useState(0);
  const [showCustomize, setShowCustomize] = useState(false);

  const queue = useMemo(() => buildTimerQueue(protocol), [protocol]);
  const [leftSecs, setLeftSecs] = useState(() => (queue[0] ? queue[0].secs : 0));

  const endAtRef = useRef(0);
  const lastWholeSecRef = useRef(0);
  const leftRef = useRef(leftSecs);
  const idxRef = useRef(segmentIndex);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const activeRowRef = useRef<HTMLDivElement | null>(null);
  const startingRef = useRef(false);
  const mountedRef = useRef(true);

  leftRef.current = leftSecs;
  idxRef.current = segmentIndex;

  // Pose Goal Form State
  const [newPose, setNewPose] = useState('');
  const [newLadder, setNewLadder] = useState('');
  const [newFocus, setNewFocus] = useState('');
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);

  const saveProtocol = (next: TimerProtocol) => {
    setProtocol(next);
    try {
      localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const beep = (freq: number, dur: number) => {
    try {
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = ctx.currentTime;
      osc.frequency.value = freq;
      osc.connect(gain);
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    } catch {
      // ignore audio context errors
    }
  };

  const acquireWakeLock = async () => {
    try {
      if ('wakeLock' in navigator && (!wakeLockRef.current || wakeLockRef.current.released)) {
        const sentinel = await navigator.wakeLock.request('screen');
        if (!mountedRef.current) {
          sentinel.release().catch(() => {});
          return;
        }
        sentinel.addEventListener('release', () => {
          if (wakeLockRef.current === sentinel) wakeLockRef.current = null;
        });
        wakeLockRef.current = sentinel;
      }
    } catch {
      wakeLockRef.current = null;
    }
  };

  const releaseWakeLock = () => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  };

  const resetTimerWithQueue = (nextQueue: ReturnType<typeof buildTimerQueue>) => {
    const firstSecs = nextQueue[0] ? nextQueue[0].secs : 0;
    setRunning(false);
    releaseWakeLock();
    setDone(false);
    setWorkSecs(0);
    idxRef.current = 0;
    leftRef.current = firstSecs;
    setSegmentIndex(0);
    setLeftSecs(firstSecs);
  };

  const switchMode = (mode: TimerMode) => {
    if (mode === protocol.mode) return;
    if (running) {
      onToast('Pause the timer before switching settings.');
      return;
    }
    const base = TIMER_PROTOCOLS[mode];
    const next: TimerProtocol = { ...base, poses: [...base.poses] };
    saveProtocol(next);
    setNumDrafts(draftsFromProtocol(next));
    setPosesText(next.poses.join(', '));
    resetTimerWithQueue(buildTimerQueue(next));
  };

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const now = Date.now();
      let idx = idxRef.current;
      let cur = queue[idx];
      if (!cur) return;

      let addedWork = 0;
      let transitioned = false;
      let finished = false;
      let lastTransitionKind: 'prep' | 'active' | 'passive' | null = null;

      while (now >= endAtRef.current) {
        if (cur.kind !== 'prep') {
          addedWork += Math.max(0, leftRef.current);
        }
        const nxtIdx = idx + 1;
        const nxt = queue[nxtIdx];
        if (!nxt) {
          finished = true;
          break;
        }
        idx = nxtIdx;
        cur = nxt;
        idxRef.current = idx;
        endAtRef.current += nxt.secs * 1000;
        leftRef.current = nxt.secs;
        transitioned = true;
        lastTransitionKind = nxt.kind;
      }

      if (finished) {
        if (addedWork > 0) setWorkSecs((w) => w + addedWork);
        setRunning(false);
        setDone(true);
        leftRef.current = 0;
        setLeftSecs(0);
        releaseWakeLock();
        beep(990, 0.45);
        return;
      }

      const nextLeft = Math.max(0, (endAtRef.current - now) / 1000);
      if (cur.kind !== 'prep') {
        addedWork += Math.max(0, leftRef.current - nextLeft);
      }
      if (addedWork > 0) setWorkSecs((w) => w + addedWork);

      leftRef.current = nextLeft;
      setLeftSecs(nextLeft);

      if (transitioned) {
        setSegmentIndex(idx);
        lastWholeSecRef.current = Math.ceil(nextLeft);
        if (lastTransitionKind) {
          beep(lastTransitionKind === 'active' ? 880 : 440, 0.2);
        }
      } else {
        const whole = Math.ceil(nextLeft);
        if (whole !== lastWholeSecRef.current && whole > 0 && whole <= 3) {
          beep(520, 0.08);
        }
        lastWholeSecRef.current = whole;
      }
    };

    const interval = window.setInterval(tick, 150);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        tick();
        acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [running, queue]);

  useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [segmentIndex]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      releaseWakeLock();
      audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;
    };
  }, []);

  const startOrPause = async () => {
    if (startingRef.current) return;
    if (running) {
      setRunning(false);
      releaseWakeLock();
      return;
    }
    if (!queue.length) {
      onToast('Add at least one round to start.');
      return;
    }
    startingRef.current = true;
    try {
      let startLeft = leftRef.current;
      if (done) {
        resetTimerWithQueue(queue);
        startLeft = queue[0] ? queue[0].secs : 0;
      }
      try {
        if (!audioCtxRef.current) {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext })
              .webkitAudioContext;
          if (AudioCtx) audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          await audioCtxRef.current.resume();
        }
      } catch {
        audioCtxRef.current = null;
      }
      await acquireWakeLock();
      if (!mountedRef.current) return;
      endAtRef.current = Date.now() + startLeft * 1000;
      lastWholeSecRef.current = Math.ceil(startLeft);
      beep(660, 0.15);
      setRunning(true);
    } finally {
      startingRef.current = false;
    }
  };

  const stepSegment = (delta: number) => {
    const nextIdx = segmentIndex + delta;
    if (nextIdx < 0) {
      const firstSecs = queue[0]?.secs ?? 0;
      setDone(false);
      idxRef.current = 0;
      leftRef.current = firstSecs;
      setSegmentIndex(0);
      setLeftSecs(firstSecs);
      if (running) {
        endAtRef.current = Date.now() + firstSecs * 1000;
        lastWholeSecRef.current = Math.ceil(firstSecs);
      }
      return;
    }
    if (nextIdx >= queue.length) {
      setRunning(false);
      setDone(true);
      leftRef.current = 0;
      setLeftSecs(0);
      releaseWakeLock();
      if (running) beep(990, 0.45);
      return;
    }
    const target = queue[nextIdx];
    setDone(false);
    idxRef.current = nextIdx;
    leftRef.current = target.secs;
    setSegmentIndex(nextIdx);
    setLeftSecs(target.secs);
    if (running) {
      endAtRef.current = Date.now() + target.secs * 1000;
      lastWholeSecRef.current = Math.ceil(target.secs);
      beep(target.kind === 'active' ? 880 : 440, 0.2);
    }
  };

  const curSeg = queue[segmentIndex];
  const totalSecs = queue.reduce((a, x) => a + x.secs, 0);
  const elapsedSecs = done
    ? totalSecs
    : queue.slice(0, segmentIndex).reduce((a, x) => a + x.secs, 0) +
      (curSeg ? curSeg.secs - leftSecs : 0);
  const remainingTotalSecs = Math.max(0, totalSecs - elapsedSecs);
  const progressPct = totalSecs
    ? Math.min(100, Math.max(0, (100 * elapsedSecs) / totalSecs))
    : 0;

  // Phase colors: Green = Get ready, Red = Active / Engage, Blue = Passive / Release
  const phaseBgClass = done
    ? 'bg-zinc-900'
    : !curSeg || curSeg.kind === 'active'
      ? 'bg-[#D82900]'
      : curSeg.kind === 'prep'
        ? 'bg-[#15803D]'
        : 'bg-[#2563EB]';

  const countdownDisplay = done
    ? '0'
    : String(Math.max(0, Math.ceil(curSeg ? leftSecs : 0)));

  const clampNum = (val: string, lo: number, hi: number, fallback: number) => {
    const n = parseInt(val, 10);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
  };

  const updateCustomField = (patch: Partial<TimerProtocol>) => {
    if (running) {
      setRunning(false);
      releaseWakeLock();
    }
    const next: TimerProtocol = {
      ...protocol,
      ...patch,
    };
    saveProtocol(next);
    resetTimerWithQueue(buildTimerQueue(next));
  };

  const handleNumericChange = (
    field: NumericProtocolField,
    raw: string,
    lo: number,
    hi: number,
  ) => {
    setNumDrafts((prev) => ({ ...prev, [field]: raw }));
    if (raw.trim() === '') return;
    const n = parseInt(raw, 10);
    if (Number.isFinite(n) && n >= lo && n <= hi) {
      updateCustomField({ [field]: n });
    }
  };

  const handleNumericBlur = (
    field: NumericProtocolField,
    lo: number,
    hi: number,
    fallback: number,
  ) => {
    const clamped = clampNum(numDrafts[field], lo, hi, fallback);
    setNumDrafts((prev) => ({ ...prev, [field]: String(clamped) }));
    const currentVal = field === 'prePassive' ? (protocol.prePassive ?? 60) : protocol[field];
    if (clamped !== currentVal) {
      updateCustomField({ [field]: clamped });
    }
  };

  const handleLogTimer = () => {
    const mins = Math.max(1, Math.round(workSecs / 60));
    const line =
      protocol.mode === 'strength'
        ? `Building Strength: ${protocol.rounds} rounds · ${protocol.active}s Active / Engage · ${protocol.passive}s Passive / Release${protocol.poses.length ? ` · ${protocol.poses.join(', ')}` : ''}`
        : `Increasing Range of Motion: ${protocol.rounds} cycles · ${protocol.prePassive ?? 60}s Stretch · ${protocol.active}s Engage · ${protocol.passive}s Stretch${protocol.poses.length ? ` · ${protocol.poses.join(', ')}` : ''}`;
    onLogTimerSession({ minutes: mins, poses: protocol.poses, summaryLine: line });
  };

  const protocolSummary =
    protocol.mode === 'strength'
      ? `${protocol.active}s Active / Engage · ${protocol.passive}s Rest · ${protocol.rounds} rounds`
      : `${protocol.prePassive ?? 60}s Stretch → ${protocol.active}s Engage → ${protocol.passive}s Stretch · ${protocol.rounds} cycles`;

  // Pose Goals
  const activeGoals = goals.filter((g) => g.status === 'Active');
  const achievedGoals = goals.filter((g) => g.status === 'Achieved');

  const ratingHistory = (pose: string) =>
    [...logs.values()]
      .filter((l) => l.goals && l.goals[pose] && l.goals[pose].ability)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((l) => ({ date: l.date, ...l.goals[pose] }));

  const handleCreateGoal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPose.trim()) {
      onToast('Name the pose first.');
      return;
    }
    onAddGoal(newPose, newLadder, newFocus);
    setNewPose('');
    setNewLadder('');
    setNewFocus('');
  };

  return (
    <>
      <SessionTimer timer={sessionTimer} />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-6 items-start pb-24 sm:pb-12">
      {/* Left Column: Clean 2-Setting Switcher + Full-Bleed Color-Coded Timer Stage */}
      <div className="space-y-3.5 max-w-md w-full mx-auto lg:max-w-none">
        {/* Clean Two-Setting Selector */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-2 space-y-2">
          <div className="grid grid-cols-2 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 gap-1">
            {(
              [
                ['strength', 'Building Strength'],
                ['rom', 'Increasing Range of Motion'],
              ] as [TimerMode, string][]
            ).map(([mode, label]) => {
              const active = protocol.mode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => switchMode(mode)}
                  className={`relative min-h-[44px] px-2.5 py-2 rounded-lg text-xs sm:text-sm font-bold leading-tight transition-colors cursor-pointer ${
                    active
                      ? 'text-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="practice-mode-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="absolute inset-0 bg-zinc-950 dark:bg-zinc-100 rounded-lg shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>

          <div className="text-center text-xs font-semibold text-zinc-500 dark:text-zinc-400 pb-1 num">
            {protocolSummary}
          </div>
        </div>

        {/* Full-Bleed Color-Coded Timer Stage */}
        <section
          aria-label="Interval timer"
          className={`relative rounded-[28px] overflow-hidden text-white shadow-xl transition-colors duration-300 ${phaseBgClass}`}
        >
          {/* Thin top progress bar */}
          <div className="h-1.5 w-full bg-black/25">
            <div
              className="h-full bg-white transition-all duration-200"
              style={{ width: `${progressPct.toFixed(1)}%` }}
            />
          </div>

          <div className="p-5 sm:p-7 flex flex-col justify-between min-h-[550px] sm:min-h-[600px]">
            {/* Top Header Row: Customize · Total Remaining Clock · Play/Pause */}
            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => setShowCustomize((v) => !v)}
                aria-label="Customize rounds or durations"
                aria-expanded={showCustomize}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-black/15 hover:bg-black/25 grid place-items-center transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-5 h-5" />
              </button>

              <div className="text-center">
                <div className="text-3xl sm:text-4xl font-light tracking-tight font-mono-num">
                  {formatTimerClock(remainingTotalSecs)}
                </div>
              </div>

              <button
                type="button"
                onClick={startOrPause}
                aria-label={running ? 'Pause timer' : 'Start timer'}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-black/15 hover:bg-black/25 grid place-items-center transition-colors cursor-pointer"
              >
                {running ? (
                  <Pause className="w-6 h-6 fill-current" />
                ) : (
                  <Play className="w-6 h-6 fill-current" />
                )}
              </button>
            </div>

            {/* Optional Customizer Drawer */}
            <AnimatePresence>
              {showCustomize && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18 }}
                  className="overflow-hidden mt-3"
                >
                  <div className="p-4 rounded-2xl bg-black/30 backdrop-blur-sm space-y-3 text-xs">
                    <div
                      className={`grid gap-2 ${
                        protocol.mode === 'rom'
                          ? 'grid-cols-2 sm:grid-cols-5'
                          : 'grid-cols-2 sm:grid-cols-4'
                      }`}
                    >
                      <label className="space-y-1">
                        <span className="block font-semibold text-white/80">
                          {protocol.mode === 'rom' ? 'Cycles' : 'Rounds'}
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={numDrafts.rounds}
                          onChange={(e) =>
                            handleNumericChange('rounds', e.target.value, 1, 30)
                          }
                          onBlur={() => handleNumericBlur('rounds', 1, 30, 4)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/20 text-white num"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block font-semibold text-white/80">
                          Get ready (s)
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={60}
                          value={numDrafts.prep}
                          onChange={(e) =>
                            handleNumericChange('prep', e.target.value, 0, 60)
                          }
                          onBlur={() => handleNumericBlur('prep', 0, 60, 10)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/20 text-white num"
                        />
                      </label>
                      {protocol.mode === 'rom' && (
                        <label className="space-y-1">
                          <span className="block font-semibold text-white/80">
                            Stretch 1 (s)
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={600}
                            value={numDrafts.prePassive}
                            onChange={(e) =>
                              handleNumericChange('prePassive', e.target.value, 0, 600)
                            }
                            onBlur={() => handleNumericBlur('prePassive', 0, 600, 60)}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/20 text-white num"
                          />
                        </label>
                      )}
                      <label className="space-y-1">
                        <span className="block font-semibold text-white/80">
                          Engage (s)
                        </span>
                        <input
                          type="number"
                          min={5}
                          max={300}
                          value={numDrafts.active}
                          onChange={(e) =>
                            handleNumericChange('active', e.target.value, 5, 300)
                          }
                          onBlur={() => handleNumericBlur('active', 5, 300, 30)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/20 text-white num"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block font-semibold text-white/80">
                          {protocol.mode === 'rom' ? 'Stretch 2 (s)' : 'Rest (s)'}
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={600}
                          value={numDrafts.passive}
                          onChange={(e) =>
                            handleNumericChange('passive', e.target.value, 0, 600)
                          }
                          onBlur={() => handleNumericBlur('passive', 0, 600, 60)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/20 text-white num"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="space-y-1">
                        <span className="block font-semibold text-white/80">
                          Poses (optional, comma-separated)
                        </span>
                        <input
                          type="text"
                          placeholder="e.g. Pigeon, Pancake, Low Lunge"
                          value={posesText}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setPosesText(raw);
                            updateCustomField({
                              poses: raw
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            });
                          }}
                          onBlur={() => setPosesText(protocol.poses.join(', '))}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/20 text-white placeholder:text-white/40"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block font-semibold text-white/80">
                          Breath cue
                        </span>
                        <input
                          type="text"
                          value={protocol.cue}
                          onChange={(e) =>
                            updateCustomField({ cue: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/20 text-white"
                        />
                      </label>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Screen-reader phase announcement (separate from per-second countdown) */}
            <div className="sr-only" aria-live="polite" aria-atomic="true">
              {done
                ? 'Session Complete'
                : running && curSeg
                  ? `${curSeg.label}${curSeg.pose ? `, ${curSeg.pose}` : ''}`
                  : ''}
            </div>

            {/* Giant Countdown Hero */}
            <div
              onClick={startOrPause}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  startOrPause();
                }
              }}
              aria-label={running ? 'Pause timer' : 'Start timer'}
              className="py-6 sm:py-8 text-center select-none cursor-pointer"
              aria-live="off"
            >
              <div className="text-sm sm:text-base font-bold uppercase tracking-[0.16em] text-white/90 mb-2">
                {done
                  ? 'Session Complete'
                  : curSeg
                    ? curSeg.label
                    : 'Ready'}
              </div>

              <div className="text-[112px] sm:text-[156px] font-light leading-[0.88] tracking-tight font-mono-num">
                {countdownDisplay}
              </div>

              {curSeg?.pose && !done && (
                <div className="mt-3 text-base sm:text-lg font-bold text-white">
                  {curSeg.pose}
                </div>
              )}
              {protocol.cue && (
                <div className="mt-2 text-xs sm:text-sm text-white/80 italic">
                  {protocol.cue}
                </div>
              )}
            </div>

            {/* Upcoming Interval Stack */}
            <div className="max-h-[188px] overflow-y-auto border-t border-white/25 divide-y divide-white/20">
              {queue.map((seg, i) => {
                const isActive = !done && i === segmentIndex;
                return (
                  <div
                    key={seg.index}
                    ref={isActive ? activeRowRef : undefined}
                    onClick={() => {
                      if (!running) {
                        setDone(false);
                        setSegmentIndex(i);
                        setLeftSecs(seg.secs);
                      }
                    }}
                    className={`px-3 py-2.5 text-center text-sm sm:text-base transition-colors num ${
                      isActive
                        ? 'bg-black/25 font-extrabold text-white rounded-lg'
                        : i < segmentIndex || done
                          ? 'text-white/45 font-normal'
                          : 'text-white/90 font-medium cursor-pointer hover:bg-black/10'
                    }`}
                  >
                    {seg.index}. {seg.label}: {seg.secs}
                    {seg.pose ? ` · ${seg.pose}` : ''}
                  </div>
                );
              })}
            </div>

            {/* Bottom Transport Row */}
            <div className="pt-4 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => stepSegment(-1)}
                  aria-label="Previous interval"
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-black/15 hover:bg-black/25 grid place-items-center cursor-pointer"
                >
                  <SkipBack className="w-6 h-6 fill-current" />
                </button>

                <div className="text-3xl sm:text-4xl font-light font-mono-num">
                  {done ? queue.length : Math.min(queue.length, segmentIndex + 1)}/
                  {queue.length}
                </div>

                <button
                  type="button"
                  disabled={done}
                  onClick={() => stepSegment(1)}
                  aria-label="Next interval"
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-black/15 hover:bg-black/25 grid place-items-center cursor-pointer disabled:opacity-35"
                >
                  <SkipForward className="w-6 h-6 fill-current" />
                </button>
              </div>

              {(elapsedSecs > 0 || done) && (
                <div className="flex items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => resetTimerWithQueue(queue)}
                    className="min-h-[38px] px-4 py-1.5 rounded-xl bg-black/20 hover:bg-black/30 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                  {(done || workSecs >= 30) && (
                    <button
                      type="button"
                      onClick={handleLogTimer}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-100 text-xs font-extrabold cursor-pointer"
                    >
                      Log this session →
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Right Column: Pose Goals */}
      <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <h2 className="text-xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
            Pose Goals
          </h2>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {activeGoals.length} active · aim for 3 a month
          </span>
        </div>

        <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {activeGoals.length === 0 ? (
            <p className="py-4 text-sm text-zinc-500 dark:text-zinc-400">
              No active pose goals. Add one below to track progression steps.
            </p>
          ) : (
            activeGoals.map((g) => {
              const hist = ratingHistory(g.pose);
              const last = hist[hist.length - 1];
              const atEnd = g.step >= g.steps.length;

              return (
                <div key={g.id} className="py-4 first:pt-0 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-base font-extrabold text-zinc-950 dark:text-zinc-50">
                      {g.pose}
                    </h3>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400 num">
                      Step {Math.min(g.step, g.steps.length)} of {g.steps.length}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {g.steps.map((stepLabel, idx) => {
                      const isDone = idx + 1 < g.step;
                      const isCurrent = idx + 1 === g.step;
                      return (
                        <React.Fragment key={`${g.id}-${idx}`}>
                          {idx > 0 && (
                            <span aria-hidden="true" className="text-zinc-400">
                              →
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded ${
                              isCurrent
                                ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-bold'
                                : isDone
                                  ? 'text-zinc-700 dark:text-zinc-300 line-through decoration-zinc-400'
                                  : 'text-zinc-500 dark:text-zinc-400'
                            }`}
                          >
                            {stepLabel}
                          </span>
                        </React.Fragment>
                      );
                    })}
                  </div>

                  {g.focus && (
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">
                      {g.focus}
                    </p>
                  )}

                  <div className="flex items-end justify-between gap-3 flex-wrap">
                    <div className="space-y-1">
                      {hist.length >= 2 && (
                        <Sparkline points={hist.map((p) => p.ability || 1)} />
                      )}
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        {last
                          ? `Last check-in ${formatShortDate(last.date)}: ${last.ability}/5${last.restriction ? ` · ${last.restriction}` : ''}`
                          : 'No check-ins yet.'}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onStepUpGoal(g)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-zinc-500 text-xs font-bold text-zinc-900 dark:text-zinc-100 cursor-pointer"
                      >
                        {atEnd ? 'Mark achieved ✓' : 'Step up ↑'}
                      </button>

                      {armedDeleteId !== g.id ? (
                        <button
                          type="button"
                          onClick={() => setArmedDeleteId(g.id)}
                          aria-label={`Remove ${g.pose}`}
                          className="min-h-[36px] min-w-[36px] px-2 rounded-lg text-zinc-400 hover:text-red-600 dark:hover:text-red-400 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setArmedDeleteId(null);
                            onDeleteGoal(g.id);
                          }}
                          className="min-h-[36px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {achievedGoals.length > 0 && (
          <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800">
            <div className="text-xs font-bold text-zinc-500 dark:text-zinc-400 mb-1.5">
              Achieved ({achievedGoals.length})
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-700 dark:text-zinc-300">
              {achievedGoals.map((g) => (
                <span key={g.id}>
                  ✓ {g.pose}
                  {g.lastStepUp ? ` · ${formatShortDate(g.lastStepUp)}` : ''}
                </span>
              ))}
            </div>
          </div>
        )}

        <details className="group border-t border-zinc-200 dark:border-zinc-800 pt-3">
          <summary className="list-none flex items-center justify-between cursor-pointer text-xs font-bold text-zinc-700 dark:text-zinc-300 py-1">
            <span className="inline-flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5" />
              <span>Add a pose goal</span>
            </span>
            <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
          </summary>
          <form onSubmit={handleCreateGoal} className="pt-4 space-y-3">
            <div className="space-y-1">
              <label htmlFor="gPose" className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                Pose
              </label>
              <input
                id="gPose"
                type="text"
                placeholder="e.g. Hanumanasana"
                value={newPose}
                onChange={(e) => setNewPose(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="gLadder" className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                Progression (separate steps with →)
              </label>
              <input
                id="gLadder"
                type="text"
                placeholder="Half split → Blocks under hips → Full split"
                value={newLadder}
                onChange={(e) => setNewLadder(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="gFocus" className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                Focus cue (optional)
              </label>
              <input
                id="gFocus"
                type="text"
                placeholder="e.g. Keep pelvis square and breath steady"
                value={newFocus}
                onChange={(e) => setNewFocus(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[42px] py-2 px-4 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-bold cursor-pointer"
            >
              Add goal
            </button>
          </form>
        </details>
      </section>
      </div>
    </>
  );
};

const Sparkline: React.FC<{ points: number[] }> = ({ points }) => {
  const w = 120;
  const h = 28;
  const pad = 3;
  const xs = (i: number) => pad + (i * (w - 2 * pad)) / (points.length - 1);
  const ys = (v: number) => h - pad - ((v - 1) * (h - 2 * pad)) / 4;
  const line = points
    .map((p, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(p).toFixed(1)}`)
    .join(' ');
  const area = `${line} L${xs(points.length - 1).toFixed(1)},${h - pad} L${xs(0).toFixed(1)},${h - pad} Z`;
  const lastY = ys(points[points.length - 1]);

  return (
    <svg
      className="w-[120px] h-[28px] block text-zinc-900 dark:text-zinc-100"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label="Ability ratings over time"
    >
      <path d={area} fill="currentColor" opacity="0.12" />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx={xs(points.length - 1)} cy={lastY} r="3" fill="currentColor" />
    </svg>
  );
};
