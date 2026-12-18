import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TimerCue, TimerSoundLevel, timerAudio } from '../audio/timerAudio';
import { TIMER_PROTOCOLS } from '../constants';
import { buildTimerQueue, TimerPhaseKind, TimerSegment } from '../engine';
import { TimerMode, TimerProtocol } from '../types';

export const TIMER_STORAGE_KEY = 'yogaJourney.timerProtocol.v3';

export interface IntervalTickInput {
  nowMs: number;
  queue: TimerSegment[];
  segmentIndex: number;
  endAtMs: number;
  prevLeftSecs: number;
  lastWholeSec: number;
}

export interface IntervalTickResult {
  segmentIndex: number;
  endAtMs: number;
  leftSecs: number;
  lastWholeSec: number;
  addedWorkSecs: number;
  transitioned: boolean;
  finished: boolean;
  cue: TimerCue | null;
}

/**
 * Pure tick progression for the interval / Tabata timer.
 * Handles multi-segment catch-up if the tab or phone slept briefly, computes
 * accumulated work seconds, and decides the exact audio cue to play.
 */
export function resolveIntervalTick(input: IntervalTickInput): IntervalTickResult {
  const { nowMs, queue } = input;
  let idx = input.segmentIndex;
  let endAtMs = input.endAtMs;
  let prevLeft = input.prevLeftSecs;
  let cur = queue[idx];

  if (!cur) {
    return {
      segmentIndex: idx,
      endAtMs,
      leftSecs: 0,
      lastWholeSec: 0,
      addedWorkSecs: 0,
      transitioned: false,
      finished: true,
      cue: null,
    };
  }

  let addedWorkSecs = 0;
  let transitioned = false;
  let finished = false;
  let lastTransitionKind: TimerPhaseKind | null = null;

  while (nowMs >= endAtMs) {
    if (cur.kind !== 'prep') {
      addedWorkSecs += Math.max(0, prevLeft);
    }
    const nxtIdx = idx + 1;
    const nxt = queue[nxtIdx];
    if (!nxt) {
      finished = true;
      break;
    }
    idx = nxtIdx;
    cur = nxt;
    endAtMs += nxt.secs * 1000;
    prevLeft = nxt.secs;
    transitioned = true;
    lastTransitionKind = nxt.kind;
  }

  if (finished) {
    return {
      segmentIndex: idx,
      endAtMs,
      leftSecs: 0,
      lastWholeSec: 0,
      addedWorkSecs,
      transitioned,
      finished: true,
      cue: 'complete',
    };
  }

  const nextLeft = Math.max(0, (endAtMs - nowMs) / 1000);
  if (cur.kind !== 'prep') {
    addedWorkSecs += Math.max(0, prevLeft - nextLeft);
  }

  const whole = Math.ceil(nextLeft);
  let cue: TimerCue | null = null;

  if (transitioned) {
    if (lastTransitionKind === 'active') cue = 'active';
    else if (lastTransitionKind === 'passive') cue = 'passive';
    else if (lastTransitionKind === 'prep') cue = 'prep';
  } else if (whole !== input.lastWholeSec && whole > 0 && whole <= 3) {
    cue = 'countdown';
  }

  return {
    segmentIndex: idx,
    endAtMs,
    leftSecs: nextLeft,
    lastWholeSec: whole,
    addedWorkSecs,
    transitioned,
    finished: false,
    cue,
  };
}

function loadSavedProtocol(): TimerProtocol {
  try {
    const raw = JSON.parse(localStorage.getItem(TIMER_STORAGE_KEY) || 'null');
    if (
      raw &&
      typeof raw === 'object' &&
      (raw.mode === 'strength' || raw.mode === 'rom')
    ) {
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

function persistProtocol(next: TimerProtocol) {
  try {
    localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export interface IntervalTimerController {
  protocol: TimerProtocol;
  queue: TimerSegment[];
  curSeg: TimerSegment | undefined;
  segmentIndex: number;
  leftSecs: number;
  running: boolean;
  done: boolean;
  started: boolean;
  workSecs: number;
  totalSecs: number;
  elapsedSecs: number;
  remainingTotalSecs: number;
  progressPct: number;
  soundLevel: TimerSoundLevel;
  startOrPause: () => Promise<void>;
  reset: () => void;
  stepSegment: (delta: number) => void;
  jumpToSegment: (index: number) => void;
  switchMode: (mode: TimerMode) => boolean;
  updateCustomField: (patch: Partial<TimerProtocol>) => void;
  cycleSoundLevel: () => TimerSoundLevel;
  setSoundLevel: (level: TimerSoundLevel) => void;
  testSound: (cue?: TimerCue) => void;
}

export function useIntervalTimer(
  onToast?: (msg: string) => void,
): IntervalTimerController {
  const [protocol, setProtocol] = useState<TimerProtocol>(() => loadSavedProtocol());
  const queue = useMemo(() => buildTimerQueue(protocol), [protocol]);

  const [segmentIndex, setSegmentIndex] = useState(0);
  const [leftSecs, setLeftSecs] = useState(() => (queue[0] ? queue[0].secs : 0));
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [workSecs, setWorkSecs] = useState(0);
  const [soundLevel, setSoundLevelState] = useState<TimerSoundLevel>(() =>
    timerAudio.getSoundLevel(),
  );

  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const endAtRef = useRef(0);
  const lastWholeSecRef = useRef(0);
  const leftRef = useRef(leftSecs);
  const idxRef = useRef(segmentIndex);
  const runningRef = useRef(running);
  const doneRef = useRef(done);
  const queueRef = useRef(queue);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const startingRef = useRef(false);
  const mountedRef = useRef(true);

  leftRef.current = leftSecs;
  idxRef.current = segmentIndex;
  runningRef.current = running;
  doneRef.current = done;
  queueRef.current = queue;

  useEffect(() => timerAudio.subscribe(setSoundLevelState), []);

  const acquireWakeLock = useCallback(async () => {
    try {
      if (
        'wakeLock' in navigator &&
        (!wakeLockRef.current || wakeLockRef.current.released)
      ) {
        const sentinel = await navigator.wakeLock.request('screen');
        if (!mountedRef.current || (!startingRef.current && !runningRef.current)) {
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
  }, []);

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }, []);

  const resetWithQueue = useCallback(
    (nextQueue: TimerSegment[]) => {
      const firstSecs = nextQueue[0] ? nextQueue[0].secs : 0;
      runningRef.current = false;
      doneRef.current = false;
      setRunning(false);
      releaseWakeLock();
      setDone(false);
      setWorkSecs(0);
      idxRef.current = 0;
      leftRef.current = firstSecs;
      lastWholeSecRef.current = Math.ceil(firstSecs);
      setSegmentIndex(0);
      setLeftSecs(firstSecs);
    },
    [releaseWakeLock],
  );

  const reset = useCallback(() => {
    resetWithQueue(queueRef.current);
  }, [resetWithQueue]);

  // Main ticking loop while running — lives at App root so switching tabs never stops it.
  useEffect(() => {
    if (!running) {
      timerAudio.setKeepAlive('interval', false);
      return;
    }
    timerAudio.setKeepAlive('interval', true);

    const tick = () => {
      const res = resolveIntervalTick({
        nowMs: Date.now(),
        queue: queueRef.current,
        segmentIndex: idxRef.current,
        endAtMs: endAtRef.current,
        prevLeftSecs: leftRef.current,
        lastWholeSec: lastWholeSecRef.current,
      });

      if (res.addedWorkSecs > 0) {
        setWorkSecs((w) => w + res.addedWorkSecs);
      }

      if (res.finished) {
        runningRef.current = false;
        doneRef.current = true;
        setRunning(false);
        setDone(true);
        leftRef.current = 0;
        setLeftSecs(0);
        releaseWakeLock();
        if (res.cue) timerAudio.play(res.cue);
        return;
      }

      idxRef.current = res.segmentIndex;
      endAtRef.current = res.endAtMs;
      leftRef.current = res.leftSecs;
      lastWholeSecRef.current = res.lastWholeSec;

      if (res.transitioned) {
        setSegmentIndex(res.segmentIndex);
      }
      setLeftSecs(res.leftSecs);

      if (res.cue) {
        timerAudio.play(res.cue);
      }
    };

    const interval = window.setInterval(tick, 100);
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
      timerAudio.setKeepAlive('interval', false);
    };
  }, [running, acquireWakeLock, releaseWakeLock]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      releaseWakeLock();
      timerAudio.setKeepAlive('interval', false);
    };
  }, [releaseWakeLock]);

  const startOrPause = useCallback(async () => {
    if (startingRef.current) return;
    if (runningRef.current) {
      runningRef.current = false;
      setRunning(false);
      releaseWakeLock();
      return;
    }
    const curQueue = queueRef.current;
    if (!curQueue.length) {
      onToastRef.current?.('Add at least one round to start.');
      return;
    }
    // Unlock audio synchronously inside the click/tap gesture BEFORE any await!
    timerAudio.unlock();
    startingRef.current = true;
    try {
      let startLeft = leftRef.current;
      let startKind: TimerPhaseKind = curQueue[idxRef.current]?.kind ?? 'prep';
      if (doneRef.current) {
        resetWithQueue(curQueue);
        startLeft = curQueue[0] ? curQueue[0].secs : 0;
        startKind = curQueue[0]?.kind ?? 'prep';
      }
      await acquireWakeLock();
      if (!mountedRef.current) return;
      endAtRef.current = Date.now() + startLeft * 1000;
      lastWholeSecRef.current = Math.ceil(startLeft);
      timerAudio.play(startKind === 'active' ? 'active' : 'prep');
      runningRef.current = true;
      setRunning(true);
    } finally {
      startingRef.current = false;
    }
  }, [acquireWakeLock, releaseWakeLock, resetWithQueue]);

  const stepSegment = useCallback(
    (delta: number) => {
      timerAudio.unlock();
      const curQueue = queueRef.current;
      const nextIdx = idxRef.current + delta;
      if (nextIdx < 0) {
        const firstSecs = curQueue[0]?.secs ?? 0;
        doneRef.current = false;
        setDone(false);
        idxRef.current = 0;
        leftRef.current = firstSecs;
        setSegmentIndex(0);
        setLeftSecs(firstSecs);
        if (runningRef.current) {
          endAtRef.current = Date.now() + firstSecs * 1000;
          lastWholeSecRef.current = Math.ceil(firstSecs);
          timerAudio.play('prep');
        }
        return;
      }
      if (nextIdx >= curQueue.length) {
        const wasRunning = runningRef.current;
        runningRef.current = false;
        doneRef.current = true;
        setRunning(false);
        setDone(true);
        leftRef.current = 0;
        setLeftSecs(0);
        releaseWakeLock();
        if (wasRunning) timerAudio.play('complete');
        return;
      }
      const target = curQueue[nextIdx];
      doneRef.current = false;
      setDone(false);
      idxRef.current = nextIdx;
      leftRef.current = target.secs;
      setSegmentIndex(nextIdx);
      setLeftSecs(target.secs);
      if (runningRef.current) {
        endAtRef.current = Date.now() + target.secs * 1000;
        lastWholeSecRef.current = Math.ceil(target.secs);
        timerAudio.play(
          target.kind === 'active'
            ? 'active'
            : target.kind === 'passive'
              ? 'passive'
              : 'prep',
        );
      }
    },
    [releaseWakeLock],
  );

  const jumpToSegment = useCallback((index: number) => {
    if (runningRef.current) return;
    const target = queueRef.current[index];
    if (!target) return;
    doneRef.current = false;
    setDone(false);
    idxRef.current = index;
    leftRef.current = target.secs;
    lastWholeSecRef.current = Math.ceil(target.secs);
    setSegmentIndex(index);
    setLeftSecs(target.secs);
  }, []);

  const switchMode = useCallback(
    (mode: TimerMode): boolean => {
      if (mode === protocol.mode) return false;
      if (runningRef.current) {
        onToastRef.current?.('Pause the timer before switching settings.');
        return false;
      }
      const base = TIMER_PROTOCOLS[mode];
      const next: TimerProtocol = { ...base, poses: [...base.poses] };
      setProtocol(next);
      persistProtocol(next);
      resetWithQueue(buildTimerQueue(next));
      return true;
    },
    [protocol.mode, resetWithQueue],
  );

  const updateCustomField = useCallback(
    (patch: Partial<TimerProtocol>) => {
      if (runningRef.current) {
        runningRef.current = false;
        setRunning(false);
        releaseWakeLock();
      }
      setProtocol((prev) => {
        const next: TimerProtocol = { ...prev, ...patch };
        persistProtocol(next);
        resetWithQueue(buildTimerQueue(next));
        return next;
      });
    },
    [releaseWakeLock, resetWithQueue],
  );

  const setSoundLevel = useCallback((level: TimerSoundLevel) => {
    timerAudio.unlock();
    timerAudio.setSoundLevel(level);
    if (level !== 'muted') {
      timerAudio.play('active');
    }
  }, []);

  const cycleSoundLevel = useCallback((): TimerSoundLevel => {
    timerAudio.unlock();
    const next = timerAudio.cycleSoundLevel();
    if (next !== 'muted') {
      timerAudio.play('active');
    }
    return next;
  }, []);

  const testSound = useCallback((cue: TimerCue = 'active') => {
    timerAudio.unlock();
    if (timerAudio.getSoundLevel() === 'muted') {
      timerAudio.setSoundLevel('loud');
    }
    timerAudio.play(cue);
  }, []);

  const curSeg = queue[segmentIndex];
  const totalSecs = useMemo(
    () => queue.reduce((a, x) => a + x.secs, 0),
    [queue],
  );
  const elapsedSecs = done
    ? totalSecs
    : queue.slice(0, segmentIndex).reduce((a, x) => a + x.secs, 0) +
      (curSeg ? curSeg.secs - leftSecs : 0);
  const remainingTotalSecs = Math.max(0, totalSecs - elapsedSecs);
  const progressPct = totalSecs
    ? Math.min(100, Math.max(0, (100 * elapsedSecs) / totalSecs))
    : 0;
  const started = running || done || elapsedSecs > 0.05;

  return useMemo(
    () => ({
      protocol,
      queue,
      curSeg,
      segmentIndex,
      leftSecs,
      running,
      done,
      started,
      workSecs,
      totalSecs,
      elapsedSecs,
      remainingTotalSecs,
      progressPct,
      soundLevel,
      startOrPause,
      reset,
      stepSegment,
      jumpToSegment,
      switchMode,
      updateCustomField,
      cycleSoundLevel,
      setSoundLevel,
      testSound,
    }),
    [
      protocol,
      queue,
      curSeg,
      segmentIndex,
      leftSecs,
      running,
      done,
      started,
      workSecs,
      totalSecs,
      elapsedSecs,
      remainingTotalSecs,
      progressPct,
      soundLevel,
      startOrPause,
      reset,
      stepSegment,
      jumpToSegment,
      switchMode,
      updateCustomField,
      cycleSoundLevel,
      setSoundLevel,
      testSound,
    ],
  );
}
