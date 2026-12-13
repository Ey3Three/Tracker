import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dateKey } from '../engine';

// Full practice session: counts down from 1 hour 15 minutes and logs the
// session when it reaches zero. The end time is saved on the device, so the
// countdown keeps its place if the phone locks or the app closes.

export const SESSION_SECS = 75 * 60;
export const SESSION_KEY = 'yogaJourney.sessionTimer.v1';
export const CHIME_EVERY_SECS = 15 * 60;

interface SavedSession {
  endAt: number | null; // running: when it hits zero (ms)
  left: number; // paused: seconds left
}

export interface SessionTimerController {
  left: number;
  started: boolean;
  running: boolean;
  pct: number;
  start: () => Promise<void>;
  pause: () => void;
  reset: () => void;
}

function loadSaved(): SavedSession | null {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (
      raw &&
      typeof raw === 'object' &&
      typeof raw.left === 'number' &&
      Number.isFinite(raw.left) &&
      (raw.endAt === null || (typeof raw.endAt === 'number' && Number.isFinite(raw.endAt)))
    ) {
      const clampedLeft = Math.min(SESSION_SECS, Math.max(0, raw.left));
      if (raw.endAt === null && clampedLeft <= 0) return null;
      return {
        endAt: raw.endAt,
        left: clampedLeft,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

function save(s: SavedSession | null) {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

/** Formats seconds remaining as H:MM:SS for the full session hero clock. */
export function formatSessionClock(secs: number): string {
  const s = Math.max(0, Math.ceil(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** Formats seconds remaining as MM:SS (total minutes) for the compact header pill. */
export function formatSessionPillClock(secs: number): string {
  const s = Math.max(0, Math.ceil(secs));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/**
 * Returns the latest 15-minute chime milestone crossed beyond `lastChime` (1..4),
 * or `null` if no new chime should fire. Completion at 0s uses the end chime instead.
 */
export function nextChimeMilestone(
  remainingSecs: number,
  lastChime: number,
  totalSecs: number = SESSION_SECS,
  intervalSecs: number = CHIME_EVERY_SECS,
): number | null {
  if (remainingSecs <= 0 || intervalSecs <= 0 || totalSecs <= 0) return null;
  const elapsed = Math.max(0, totalSecs - remainingSecs);
  const mark = Math.floor(elapsed / intervalSecs);
  const maxMark = Math.floor((totalSecs - 1) / intervalSecs);
  const capped = Math.min(mark, maxMark);
  return capped > lastChime ? capped : null;
}

/** Returns the local YYYY-MM-DD calendar date on which `endAtMs` occurred. */
export function completionDateKey(endAtMs: number): string {
  return dateKey(new Date(endAtMs));
}

export function useSessionTimer(
  onComplete: (minutes: number, completedDate?: string) => void,
): SessionTimerController {
  const [session, setSession] = useState<SavedSession>(() => {
    const initial = loadSaved();
    if (!initial) return { endAt: null, left: SESSION_SECS };
    if (initial.endAt !== null) {
      return {
        endAt: initial.endAt,
        left: Math.max(0, (initial.endAt - Date.now()) / 1000),
      };
    }
    return { endAt: null, left: initial.left };
  });

  const { endAt, left } = session;
  const started = endAt !== null || left < SESSION_SECS;
  const running = endAt !== null;

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const endAtRef = useRef<number | null>(endAt);
  const leftRef = useRef<number>(left);
  endAtRef.current = endAt;
  leftRef.current = left;

  const audioRef = useRef<AudioContext | null>(null);
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const lastChimeRef = useRef<number>(
    Math.floor(Math.max(0, SESSION_SECS - left) / CHIME_EVERY_SECS),
  );
  const completedRef = useRef(false);
  const completedTimerRef = useRef<number | null>(null);
  const startingRef = useRef(false);
  const mountedRef = useRef(true);

  const tone = useCallback((freq: number, at: number, dur: number, vol = 0.22) => {
    const ctx = audioRef.current;
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = ctx.currentTime + at;
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(gain);
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    } catch {
      // ignore audio errors
    }
  }, []);

  const startSound = useCallback(() => {
    tone(523, 0, 0.5);
    tone(784, 0.18, 0.9);
  }, [tone]);

  const quarterSound = useCallback(() => {
    tone(659, 0, 1.2, 0.14);
  }, [tone]);

  const endSound = useCallback(() => {
    tone(784, 0, 1.4);
    tone(659, 0.45, 1.4);
    tone(523, 0.9, 2.4);
  }, [tone]);

  const ensureAudio = useCallback(async () => {
    try {
      if (!audioRef.current) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (Ctx) audioRef.current = new Ctx();
      }
      if (audioRef.current?.state === 'suspended') await audioRef.current.resume();
    } catch {
      audioRef.current = null;
    }
  }, []);

  const holdScreen = useCallback(async () => {
    try {
      if ('wakeLock' in navigator && (!wakeRef.current || wakeRef.current.released)) {
        const sentinel = await navigator.wakeLock.request('screen');
        if (!mountedRef.current || (!startingRef.current && endAtRef.current === null)) {
          sentinel.release().catch(() => {});
          return;
        }
        sentinel.addEventListener('release', () => {
          if (wakeRef.current === sentinel) wakeRef.current = null;
        });
        wakeRef.current = sentinel;
      }
    } catch {
      wakeRef.current = null;
    }
  }, []);

  const releaseScreen = useCallback(() => {
    wakeRef.current?.release().catch(() => {});
    wakeRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (completedTimerRef.current) window.clearTimeout(completedTimerRef.current);
      releaseScreen();
      audioRef.current?.close().catch(() => {});
      audioRef.current = null;
    };
  }, [releaseScreen]);

  const finish = useCallback(
    (finishedEndAt: number) => {
      if (completedRef.current) return;
      completedRef.current = true;
      endAtRef.current = null;
      leftRef.current = SESSION_SECS;
      setSession({ endAt: null, left: SESSION_SECS });
      save(null);
      releaseScreen();
      endSound();
      const completedDate = completionDateKey(finishedEndAt);
      onCompleteRef.current(Math.round(SESSION_SECS / 60), completedDate);
      lastChimeRef.current = 0;
      if (completedTimerRef.current) window.clearTimeout(completedTimerRef.current);
      completedTimerRef.current = window.setTimeout(() => {
        completedRef.current = false;
      }, 1000);
    },
    [endSound, releaseScreen],
  );

  // Tick while running; also catch up after the phone wakes or app reloads.
  useEffect(() => {
    if (endAt === null) return;
    ensureAudio();
    holdScreen();
    const tick = () => {
      const remaining = (endAt - Date.now()) / 1000;
      if (remaining <= 0) {
        finish(endAt);
        return;
      }
      leftRef.current = remaining;
      setSession((prev) => (prev.endAt === endAt ? { endAt, left: remaining } : prev));
      const mark = nextChimeMilestone(remaining, lastChimeRef.current);
      if (mark !== null) {
        lastChimeRef.current = mark;
        quarterSound();
      }
    };
    tick();
    const id = window.setInterval(tick, 250);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        tick();
        ensureAudio();
        holdScreen();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [endAt, finish, ensureAudio, holdScreen, quarterSound]);

  const start = useCallback(async () => {
    if (startingRef.current || endAtRef.current !== null) return;
    startingRef.current = true;
    try {
      await ensureAudio();
      await holdScreen();
      if (!mountedRef.current) return;
      const curLeft = leftRef.current;
      const next = Date.now() + curLeft * 1000;
      endAtRef.current = next;
      setSession({ endAt: next, left: curLeft });
      save({ endAt: next, left: curLeft });
      startSound();
    } finally {
      startingRef.current = false;
    }
  }, [ensureAudio, holdScreen, startSound]);

  const pause = useCallback(() => {
    const curEndAt = endAtRef.current;
    const remaining =
      curEndAt !== null ? Math.max(0, (curEndAt - Date.now()) / 1000) : leftRef.current;
    endAtRef.current = null;
    leftRef.current = remaining;
    setSession({ endAt: null, left: remaining });
    save({ endAt: null, left: remaining });
    releaseScreen();
  }, [releaseScreen]);

  const reset = useCallback(() => {
    endAtRef.current = null;
    leftRef.current = SESSION_SECS;
    setSession({ endAt: null, left: SESSION_SECS });
    save(null);
    releaseScreen();
    lastChimeRef.current = 0;
  }, [releaseScreen]);

  const pct = Math.min(100, Math.max(0, (100 * (SESSION_SECS - left)) / SESSION_SECS));

  return useMemo(
    () => ({ left, started, running, pct, start, pause, reset }),
    [left, started, running, pct, start, pause, reset],
  );
}
