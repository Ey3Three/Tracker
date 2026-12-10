import React, { useCallback, useEffect, useRef, useState } from 'react';
import { syncWithGist } from '../sync/gist';
import { findStudyToken, loadSettings, loadWorkspace, nowIso, saveSettings, saveWorkspace } from '../sync/device';
import { FocusSession, mergeWorkspaces } from '../sync/model';

// Pomodoro for the Notion pages (Projects, Teacher, Areas), opened as
// https://ey3three.github.io/Tracker/?focus=Deep%20Work
// A finished focus round is saved on this device, synced to the gist, and
// the Notion sync turns it into a review row on today's log in Log Database [EB].

const FOCUS_MIN = 25;
const BREAK_MIN = 5;
const STATE_KEY = (block: string) => `yogaJourney.focusTimer.${block}`;

type Phase = 'focus' | 'break';
interface Saved { phase: Phase; endAt: number | null; left: number; startedAt: string | null }

const total = (p: Phase) => (p === 'focus' ? FOCUS_MIN : BREAK_MIN) * 60;

function load(block: string): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(STATE_KEY(block)) || 'null');
    if (raw && (raw.phase === 'focus' || raw.phase === 'break')) return raw;
  } catch { /* ignore */ }
  return { phase: 'focus', endAt: null, left: total('focus'), startedAt: null };
}
function store(block: string, s: Saved) {
  try { localStorage.setItem(STATE_KEY(block), JSON.stringify(s)); } catch { /* ignore */ }
}

const mmss = (secs: number) => {
  const s = Math.max(0, Math.ceil(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const FocusTimer: React.FC<{ block: string }> = ({ block }) => {
  const [st, setSt] = useState<Saved>(() => {
    const s = load(block);
    return s.endAt ? { ...s, left: Math.max(0, (s.endAt - Date.now()) / 1000) } : s;
  });
  const [todayMin, setTodayMin] = useState(0);
  const [hasToken, setHasToken] = useState(() => !!loadSettings().token);
  const [studyToken, setStudyToken] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const doneRef = useRef(false);

  const running = st.endAt !== null;

  const refreshToday = useCallback(() => {
    const ws = loadWorkspace();
    const today = localDay(nowIso());
    setTodayMin(
      Object.values(ws.focus)
        .filter((f) => f.block === block && localDay(f.start) === today)
        .reduce((a, f) => a + f.minutes, 0),
    );
  }, [block]);

  useEffect(() => {
    refreshToday();
    if (!hasToken) findStudyToken().then(setStudyToken);
  }, [refreshToday, hasToken]);

  const tone = (freq: number, at: number, dur: number) => {
    const ctx = audioRef.current;
    if (!ctx) return;
    try {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const t0 = ctx.currentTime + at;
      o.frequency.value = freq;
      o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.start(t0); o.stop(t0 + dur + 0.05);
    } catch { /* ignore */ }
  };

  const sync = async () => {
    const s = loadSettings();
    if (!s.token) return;
    try {
      const before = loadWorkspace();
      const res = await syncWithGist(s.token, s.gistId, before);
      saveWorkspace(mergeWorkspaces(loadWorkspace(), res.workspace));
      saveSettings({ ...loadSettings(), gistId: res.gistId, lastSync: nowIso() });
    } catch {
      setNote('Saved on this device. It syncs next time there is a connection.');
    }
  };

  const logFocus = (startedAt: string) => {
    const end = nowIso();
    const session: FocusSession = {
      id: `focus-${Date.now()}`,
      block,
      start: startedAt,
      end,
      minutes: FOCUS_MIN,
      updatedAt: end,
      pageId: null,
    };
    const ws = loadWorkspace();
    ws.focus = { ...ws.focus, [session.id]: session };
    saveWorkspace(ws);
    refreshToday();
    setNote(`Logged ${FOCUS_MIN} minutes of ${block}. Take your break.`);
    sync();
  };

  const finishPhase = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    setSt((cur) => {
      if (cur.phase === 'focus') {
        tone(784, 0, 1.2); tone(659, 0.4, 1.2); tone(523, 0.8, 2);
        if (cur.startedAt) logFocus(cur.startedAt);
        const next: Saved = { phase: 'break', endAt: null, left: total('break'), startedAt: null };
        store(block, next);
        return next;
      }
      tone(523, 0, 0.5); tone(784, 0.2, 0.9);
      setNote('Break over. Start the next round when you are ready.');
      const next: Saved = { phase: 'focus', endAt: null, left: total('focus'), startedAt: null };
      store(block, next);
      return next;
    });
    window.setTimeout(() => { doneRef.current = false; }, 800);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block]);

  useEffect(() => {
    if (st.endAt === null) return;
    const tick = () => {
      const left = (st.endAt! - Date.now()) / 1000;
      if (left <= 0) finishPhase();
      else setSt((cur) => ({ ...cur, left }));
    };
    tick();
    const id = window.setInterval(tick, 250);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [st.endAt, finishPhase]);

  const start = async () => {
    try {
      if (!audioRef.current) {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (Ctx) audioRef.current = new Ctx();
      }
      if (audioRef.current?.state === 'suspended') await audioRef.current.resume();
    } catch { audioRef.current = null; }
    tone(660, 0, 0.2);
    setNote(null);
    const next: Saved = {
      ...st,
      endAt: Date.now() + st.left * 1000,
      startedAt: st.startedAt || (st.phase === 'focus' ? nowIso() : null),
    };
    setSt(next);
    store(block, next);
  };

  const pause = () => {
    const next: Saved = { ...st, endAt: null, left: st.endAt ? Math.max(0, (st.endAt - Date.now()) / 1000) : st.left };
    setSt(next);
    store(block, next);
  };

  const reset = () => {
    const next: Saved = { phase: 'focus', endAt: null, left: total('focus'), startedAt: null };
    setSt(next);
    store(block, next);
    setNote(null);
  };

  const useStudyToken = () => {
    if (!studyToken) return;
    saveSettings({ ...loadSettings(), token: studyToken });
    setHasToken(true);
    sync();
  };

  const pct = (100 * (total(st.phase) - st.left)) / total(st.phase);
  const fresh = !running && st.left >= total(st.phase) - 0.5;

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex items-center justify-center p-3">
      <div className="w-full max-w-xl">
        <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
          <div className={`h-full ${st.phase === 'focus' ? 'bg-[#D82900]' : 'bg-[#2563EB]'} transition-all`} style={{ width: `${pct.toFixed(2)}%` }} />
        </div>
        <div className="flex items-center justify-between gap-4 pt-3">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.14em] text-zinc-400">
              {block} · {st.phase === 'focus' ? `Focus ${FOCUS_MIN}` : `Break ${BREAK_MIN}`}
            </div>
            <div className="text-5xl sm:text-6xl font-black tracking-tight num" role="timer">{mmss(st.left)}</div>
            <div className="text-xs text-zinc-400 mt-0.5 num">Today: {todayMin} min of {block}</div>
          </div>
          <div className="flex gap-2 shrink-0">
            {running ? (
              <button type="button" onClick={pause} className="min-h-[48px] px-5 rounded-2xl bg-white text-zinc-950 font-bold cursor-pointer hover:bg-zinc-200">Pause</button>
            ) : (
              <button type="button" onClick={start} className={`min-h-[48px] px-5 rounded-2xl font-bold cursor-pointer text-white ${st.phase === 'focus' ? 'bg-[#D82900] hover:bg-[#b82300]' : 'bg-[#2563EB] hover:bg-[#1d4fc4]'}`}>
                {fresh ? (st.phase === 'focus' ? 'Start focus' : 'Start break') : 'Resume'}
              </button>
            )}
            {!fresh && (
              <button type="button" onClick={reset} className="min-h-[48px] px-4 rounded-2xl bg-white/10 font-semibold cursor-pointer hover:bg-white/20">Reset</button>
            )}
          </div>
        </div>
        {note && <div className="text-sm text-zinc-300 mt-2">{note}</div>}
        {!hasToken && (
          <div className="text-xs text-zinc-400 mt-2">
            Sessions save on this device. To send them to Today's Log, connect sync:{' '}
            {studyToken ? (
              <button type="button" onClick={useStudyToken} className="underline text-white cursor-pointer">use the Study app's token</button>
            ) : (
              <a href="./" target="_blank" rel="noreferrer" className="underline text-white">open Yoga Journey → Today → Set up sync</a>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
