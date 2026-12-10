import React, { useCallback, useEffect, useRef, useState } from 'react';

// Full practice session: counts down from 1 hour 15 minutes and logs the
// session when it reaches zero. The end time is saved on the device, so the
// countdown keeps its place if the phone locks or the app closes.

const SESSION_SECS = 75 * 60;
const SESSION_KEY = 'yogaJourney.sessionTimer.v1';
const CHIME_EVERY_SECS = 15 * 60;

interface SavedSession {
  endAt: number | null; // running: when it hits zero (ms)
  left: number; // paused: seconds left
}

function loadSaved(): SavedSession | null {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (raw && typeof raw.left === 'number') return raw as SavedSession;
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

function clock(secs: number): string {
  const s = Math.max(0, Math.ceil(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

interface SessionTimerProps {
  onComplete: (minutes: number) => void;
}

export const SessionTimer: React.FC<SessionTimerProps> = ({ onComplete }) => {
  const initial = loadSaved();
  const [endAt, setEndAt] = useState<number | null>(initial?.endAt ?? null);
  const [left, setLeft] = useState<number>(() => {
    if (!initial) return SESSION_SECS;
    if (initial.endAt) return Math.max(0, (initial.endAt - Date.now()) / 1000);
    return initial.left;
  });
  const started = endAt !== null || left < SESSION_SECS;
  const running = endAt !== null;

  const audioRef = useRef<AudioContext | null>(null);
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const lastChimeRef = useRef<number>(Math.floor((SESSION_SECS - left) / CHIME_EVERY_SECS));
  const completedRef = useRef(false);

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

  const startSound = () => {
    tone(523, 0, 0.5);
    tone(784, 0.18, 0.9);
  };
  const quarterSound = () => tone(659, 0, 1.2, 0.14);
  const endSound = () => {
    tone(784, 0, 1.4);
    tone(659, 0.45, 1.4);
    tone(523, 0.9, 2.4);
  };

  const ensureAudio = async () => {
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
  };

  const holdScreen = async () => {
    try {
      if ('wakeLock' in navigator && !wakeRef.current) {
        wakeRef.current = await navigator.wakeLock.request('screen');
      }
    } catch {
      wakeRef.current = null;
    }
  };

  const releaseScreen = () => {
    wakeRef.current?.release().catch(() => {});
    wakeRef.current = null;
  };

  const finish = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setEndAt(null);
    setLeft(SESSION_SECS);
    save(null);
    releaseScreen();
    endSound();
    onComplete(Math.round(SESSION_SECS / 60));
    lastChimeRef.current = 0;
    window.setTimeout(() => {
      completedRef.current = false;
    }, 1000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onComplete]);

  // Tick while running; also catch up after the phone wakes.
  useEffect(() => {
    if (endAt === null) return;
    const tick = () => {
      const remaining = (endAt - Date.now()) / 1000;
      if (remaining <= 0) {
        finish();
        return;
      }
      setLeft(remaining);
      const mark = Math.floor((SESSION_SECS - remaining) / CHIME_EVERY_SECS);
      if (mark > lastChimeRef.current) {
        lastChimeRef.current = mark;
        quarterSound();
      }
    };
    tick();
    const id = window.setInterval(tick, 250);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        tick();
        holdScreen();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endAt, finish]);

  const start = async () => {
    await ensureAudio();
    await holdScreen();
    const next = Date.now() + left * 1000;
    setEndAt(next);
    save({ endAt: next, left });
    startSound();
  };

  const pause = () => {
    const remaining = endAt ? Math.max(0, (endAt - Date.now()) / 1000) : left;
    setEndAt(null);
    setLeft(remaining);
    save({ endAt: null, left: remaining });
    releaseScreen();
  };

  const reset = () => {
    setEndAt(null);
    setLeft(SESSION_SECS);
    save(null);
    releaseScreen();
    lastChimeRef.current = 0;
  };

  const pct = Math.min(100, Math.max(0, (100 * (SESSION_SECS - left)) / SESSION_SECS));

  return (
    <section
      aria-label="Full practice session timer"
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-6"
    >
      <div className="rounded-[28px] overflow-hidden bg-zinc-950 text-white shadow-xl border border-zinc-800">
        <div className="h-1.5 w-full bg-white/10">
          <div className="h-full bg-[#D82900] transition-all duration-300" style={{ width: `${pct.toFixed(2)}%` }} />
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
              {clock(left)}
            </div>
            <div className="text-sm text-zinc-400 mt-1">
              {running
                ? 'A soft chime every 15 minutes. It logs the session at zero.'
                : started
                  ? 'Paused.'
                  : 'Tap Start Practice when you step on the mat.'}
            </div>
          </div>
          <div className="flex gap-2.5 shrink-0">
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
