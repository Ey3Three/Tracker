import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { GOAL_MIN } from './constants';
import {
  blankLog,
  computeGame,
  dateKey,
  mondayOf,
  parseDate,
  todayKey,
} from './engine';
import { syncWithGist, SyncError } from './sync/gist';
import {
  loadSettings,
  loadWorkspace,
  nowIso,
  saveSettings,
  saveWorkspace,
  SyncSettings,
} from './sync/device';
import { mergeWorkspaces, StoredGoal, StoredLog, Workspace } from './sync/model';
import { AppView, PoseGoal, PracticeLog } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { JournalView } from './components/JournalView';
import { LogPracticeModal } from './components/LogPracticeModal';
import { PracticeView } from './components/PracticeView';
import { SessionTimer } from './components/SessionTimer';
import { ProgressView } from './components/ProgressView';
import { SyncSheet } from './components/SyncSheet';
import { TodayDashboard } from './components/TodayDashboard';
import { TopBar } from './components/TopBar';

const VIEW_STORAGE_KEY = 'yogaJourney.view';
const THEME_STORAGE_KEY = 'yogaJourney.theme';
const TOKEN_SKIP_KEY = 'yogaJourney.tokenSkip';
const VALID_VIEWS: AppView[] = ['today', 'practice', 'progress', 'journal'];
const AUTO_SYNC_GAP_MS = 3 * 60 * 1000;

function getInitialView(): AppView {
  const hash = window.location.hash.slice(1) as AppView;
  if (VALID_VIEWS.includes(hash)) return hash;
  try {
    const saved = localStorage.getItem(VIEW_STORAGE_KEY) as AppView | null;
    if (saved && VALID_VIEWS.includes(saved)) return saved;
  } catch {
    // ignore
  }
  return 'today';
}

function getInitialDark(): boolean {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // ignore
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

function shortAgo(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!isFinite(mins) || mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

function YogaJourneyApp() {
  const [view, setView] = useState<AppView>(getInitialView);
  const [isDark, setIsDark] = useState<boolean>(getInitialDark);

  const [ws, setWs] = useState<Workspace>(loadWorkspace);
  const [settings, setSettings] = useState<SyncSettings>(loadSettings);
  const [today, setToday] = useState<string>(todayKey);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const displayName = 'Quamay';

  const logs = useMemo(() => new Map<string, PracticeLog>(Object.entries(ws.logs)), [ws.logs]);
  const goals = useMemo<PoseGoal[]>(
    () => Object.values(ws.goals).sort((a, b) => (a.started || '').localeCompare(b.started || '') || a.pose.localeCompare(b.pose)),
    [ws.goals],
  );
  const restUsed = useMemo(() => new Set(ws.restUsed), [ws.restUsed]);
  const questRecord = ws.quest;

  const [draft, setDraft] = useState<PracticeLog>(() => {
    const t = todayKey();
    const existing = ws.logs[t];
    return existing ? structuredClone(existing) : blankLog(t);
  });
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [calMonthDate, setCalMonthDate] = useState<Date>(() => new Date());
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [xpPopMsg, setXpPopMsg] = useState<string | null>(null);
  const [skippedTokenWeek, setSkippedTokenWeek] = useState<string | null>(() => {
    try {
      return localStorage.getItem(TOKEN_SKIP_KEY);
    } catch {
      return null;
    }
  });

  const toastTimerRef = useRef<number | null>(null);
  const xpPopTimerRef = useRef<number | null>(null);
  const wsRef = useRef(ws);
  const settingsRef = useRef(settings);
  const syncingRef = useRef(false);
  const pendingRef = useRef(false);
  const lastSyncRef = useRef(0);
  const syncTimerRef = useRef<number | null>(null);
  const pendingSyncTimerRef = useRef<number | null>(null);
  const jumpTimerRef = useRef<number | null>(null);
  const armedXpSnapshotRef = useRef<{
    xp: number;
    level: number;
    badges: string[];
  } | null>(null);
  const badgeSectionRef = useRef<HTMLElement | null>(null);

  wsRef.current = ws;
  settingsRef.current = settings;

  // Clear all pending timers on unmount
  useEffect(() => () => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    if (xpPopTimerRef.current) window.clearTimeout(xpPopTimerRef.current);
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    if (pendingSyncTimerRef.current) window.clearTimeout(pendingSyncTimerRef.current);
    if (jumpTimerRef.current) window.clearTimeout(jumpTimerRef.current);
  }, []);

  // Refresh today key across midnight on visibility/focus
  useEffect(() => {
    const refreshToday = () => {
      if (document.visibilityState === 'hidden') return;
      const t = todayKey();
      setToday((prev) => (prev === t ? prev : t));
    };
    document.addEventListener('visibilitychange', refreshToday);
    window.addEventListener('focus', refreshToday);
    return () => {
      document.removeEventListener('visibilitychange', refreshToday);
      window.removeEventListener('focus', refreshToday);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3600);
  }, []);

  // Theme class sync on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  // View persistence
  const changeView = useCallback((next: AppView) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next);
      if (window.location.hash !== `#${next}`) {
        window.history.replaceState(null, '', `#${next}`);
      }
    } catch {
      // ignore
    }
  }, []);

  // ---------- storage and sync ----------
  const updateSettings = useCallback((patch: Partial<SyncSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    Object.keys(next).forEach((k) => (next as Record<string, unknown>)[k] === undefined && delete (next as Record<string, unknown>)[k]);
    settingsRef.current = next;
    saveSettings(next);
    setSettings(next);
  }, []);

  const syncNow = useCallback(async (manual = false) => {
    const s = settingsRef.current;
    const tokenUsed = s.token;
    if (!tokenUsed) {
      if (manual) setSyncOpen(true);
      return;
    }
    if (syncingRef.current) {
      pendingRef.current = true;
      return;
    }
    syncingRef.current = true;
    setSyncing(true);
    try {
      const before = wsRef.current;
      const res = await syncWithGist(tokenUsed, s.gistId, before);
      if (settingsRef.current.token !== tokenUsed) return;
      // Keep anything saved on this device while the sync ran.
      const cur = wsRef.current;
      const changedWhileSyncing = cur !== before;
      const next = changedWhileSyncing ? mergeWorkspaces(cur, res.workspace) : res.workspace;
      if (changedWhileSyncing) pendingRef.current = true;
      wsRef.current = next;
      saveWorkspace(next);
      setWs(next);
      const at = nowIso();
      updateSettings({ gistId: res.gistId, lastSync: at });
      lastSyncRef.current = Date.now();
      setSyncError(null);
      if (manual) showToast('Synced ✓');
    } catch (err) {
      if (settingsRef.current.token !== tokenUsed) return;
      const msg = err instanceof SyncError ? err.message : 'Sync failed. Your logs are saved on this device.';
      setSyncError(msg);
      if (manual) showToast(msg);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
      if (pendingRef.current && settingsRef.current.token) {
        pendingRef.current = false;
        if (pendingSyncTimerRef.current) window.clearTimeout(pendingSyncTimerRef.current);
        pendingSyncTimerRef.current = window.setTimeout(() => syncNow(), 500);
      }
    }
  }, [showToast, updateSettings]);

  const scheduleSync = useCallback(() => {
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => syncNow(), 1500);
  }, [syncNow]);

  /** Applies a change, saves it on the device and queues a sync. */
  const commit = useCallback((fn: (w: Workspace) => Workspace) => {
    const next = fn(wsRef.current);
    wsRef.current = next;
    saveWorkspace(next);
    setWs(next);
    scheduleSync();
  }, [scheduleSync]);

  // Sync when the app opens and when it comes back to the screen, at most every few minutes.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncRef.current < AUTO_SYNC_GAP_MS) return;
      syncNow();
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('online', tick);
    return () => {
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('online', tick);
    };
  }, [syncNow]);

  // Other tabs of the app on this device
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'yogaJourney.workspace.v1') setWs(loadWorkspace());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Compute game metrics
  const game = useMemo(
    () => computeGame(logs, goals, questRecord, restUsed, today),
    [logs, goals, questRecord, restUsed, today],
  );

  const earnedBadgeSig = useMemo(
    () =>
      game.badges
        .filter((b) => b.date)
        .map((b) => b.key)
        .join(','),
    [game.badges],
  );

  // Show XP / Level-up / Badge popover after armed user actions
  useEffect(() => {
    const snap = armedXpSnapshotRef.current;
    if (!snap) return;
    armedXpSnapshotRef.current = null;

    const gain = game.xp - snap.xp;
    const freshBadge = game.badges.find(
      (b) => b.date && !snap.badges.includes(b.key),
    );
    if (gain <= 0 && !freshBadge) return;

    const parts: string[] = [];
    if (gain > 0) parts.push(`+${gain} XP`);
    if (game.level > snap.level) parts.push(`Level ${game.level}!`);
    if (freshBadge) parts.push(`${freshBadge.icon} ${freshBadge.name}`);

    setXpPopMsg(parts.join(' · '));
    if (xpPopTimerRef.current) window.clearTimeout(xpPopTimerRef.current);
    xpPopTimerRef.current = window.setTimeout(() => setXpPopMsg(null), 2800);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.xp, game.level, earnedBadgeSig]);

  const armXpPop = useCallback(() => {
    armedXpSnapshotRef.current = {
      xp: game.xp,
      level: game.level,
      badges: game.badges.filter((b) => b.date).map((b) => b.key),
    };
  }, [game]);

  const selectDate = useCallback(
    (date: string) => {
      const existing = logs.get(date);
      setDraft(existing ? structuredClone(existing) : blankLog(date));
      const d = parseDate(date);
      setCalMonthDate(new Date(d.getFullYear(), d.getMonth(), 1));
    },
    [logs],
  );

  const openLogModal = useCallback(
    (date: string) => {
      selectDate(date);
      setLogModalOpen(true);
    },
    [selectDate],
  );

  const saveDraft = useCallback(() => {
    if (!draft.date) {
      showToast('Pick a date first.');
      return;
    }
    if (draft.date > todayKey()) {
      showToast('You can only log days that have happened.');
      return;
    }

    const beforeWeek = game.s.weekCount;
    let isNew = false;
    let savedLog: StoredLog | null = null;

    armXpPop();
    commit((w) => {
      const existing = w.logs[draft.date];
      isNew = !existing;
      const cleaned: StoredLog = {
        ...draft,
        painNotes: draft.pain ? draft.painNotes.trim() : '',
        painAreas: draft.pain ? draft.painAreas : [],
        severity: draft.pain ? draft.severity : null,
        notes: draft.notes.trim(),
        questions: draft.questions.trim(),
        pageId: existing?.pageId ?? null,
        updatedAt: nowIso(),
      };
      savedLog = cleaned;
      const deletedLogs = { ...w.deletedLogs };
      delete deletedLogs[cleaned.date];
      return { ...w, logs: { ...w.logs, [cleaned.date]: cleaned }, deletedLogs };
    });
    if (savedLog) setDraft(structuredClone(savedLog));
    setLogModalOpen(false);

    const inThisWeek =
      dateKey(mondayOf(parseDate(draft.date))) ===
      dateKey(mondayOf(new Date()));
    showToast(
      isNew && inThisWeek && beforeWeek + 1 === GOAL_MIN
        ? 'Weekly goal reached! 🎉'
        : isNew
          ? 'Practice logged 🧘'
          : 'Log updated ✓',
    );
  }, [draft, game.s.weekCount, armXpPop, commit, showToast]);

  const handleDeleteLog = useCallback(
    (date: string) => {
      commit((w) => {
        const nextLogs = { ...w.logs };
        delete nextLogs[date];
        return { ...w, logs: nextLogs, deletedLogs: { ...w.deletedLogs, [date]: nowIso() } };
      });
      setDraft(blankLog(date));
      setLogModalOpen(false);
      showToast('Log removed. It goes to Notion Trash at the next daily sync.');
    },
    [commit, showToast],
  );

  const handleUseRestToken = useCallback(() => {
    const offer = game.offer;
    if (!offer) return;
    armXpPop();
    commit((w) => ({ ...w, restUsed: [...new Set([...w.restUsed, offer.w])].sort() }));
    showToast('Rest token used. Streak kept 🔥');
  }, [game.offer, armXpPop, commit, showToast]);

  const handleSkipRestToken = useCallback(() => {
    const offer = game.offer;
    if (!offer) return;
    setSkippedTokenWeek(offer.w);
    try {
      localStorage.setItem(TOKEN_SKIP_KEY, offer.w);
    } catch {
      // ignore
    }
  }, [game.offer]);

  // Full practice session finished: log the session date as practiced, then open the
  // log so the journal is one tap away.
  const handleSessionComplete = useCallback(
    (minutes: number, completedDate?: string) => {
      const nowKey = todayKey();
      const t = completedDate && completedDate <= nowKey ? completedDate : nowKey;
      const line = `Full practice session: ${minutes} minutes`;
      let savedLog: StoredLog | null = null;
      armXpPop();
      commit((w) => {
        const existing = w.logs[t];
        const base: PracticeLog = existing ? structuredClone(existing) : blankLog(t);
        const logged: StoredLog = {
          ...base,
          duration: (base.duration || 0) + minutes,
          notes: base.notes ? `${base.notes}\n${line}` : line,
          pageId: existing?.pageId ?? null,
          updatedAt: nowIso(),
        };
        savedLog = logged;
        const deletedLogs = { ...w.deletedLogs };
        delete deletedLogs[t];
        return { ...w, logs: { ...w.logs, [t]: logged }, deletedLogs };
      });
      if (savedLog) setDraft(structuredClone(savedLog));
      setLogModalOpen(true);
      showToast('Practice logged 🧘 Add your journal if you like.');
    },
    [armXpPop, commit, showToast],
  );

  const handleLogTimerSession = useCallback(
    ({
      minutes,
      poses,
      summaryLine,
    }: {
      minutes: number;
      poses: string[];
      summaryLine: string;
    }) => {
      const t = todayKey();
      const base = logs.get(t) ? structuredClone(logs.get(t)!) : blankLog(t);
      const nextPeaks = [...base.peaks];
      poses.forEach((p) => {
        if (!nextPeaks.includes(p)) nextPeaks.push(p);
      });
      const nextNotes = base.notes.includes(summaryLine)
        ? base.notes
        : base.notes
          ? `${base.notes}\n${summaryLine}`
          : summaryLine;

      setDraft({
        ...base,
        duration: base.duration || minutes,
        peaks: nextPeaks,
        notes: nextNotes,
      });
      setLogModalOpen(true);
      showToast('Timer details added. Review and save.');
    },
    [logs, showToast],
  );

  const handleStepUpGoal = useCallback(
    (goal: PoseGoal) => {
      if (goal.status === 'Achieved') return;
      let steppedMsg: string | null = null;
      armXpPop();
      commit((w) => {
        const g = w.goals[goal.id];
        if (!g || g.status === 'Achieved') return w;
        const atEnd = g.step >= g.steps.length;
        const t = todayKey();
        const prevDates = g.stepUpDates ?? (g.lastStepUp ? [g.lastStepUp] : []);
        const stepUpDates = [...new Set([...prevDates, t])].sort();
        const updated: StoredGoal = {
          ...g,
          step: atEnd ? g.step : g.step + 1,
          status: atEnd ? 'Achieved' : g.status,
          lastStepUp: t,
          stepUpDates,
          updatedAt: nowIso(),
        };
        steppedMsg = atEnd
          ? `${g.pose} achieved! 🎉`
          : `${g.pose}: on to “${g.steps[g.step]}”`;
        return { ...w, goals: { ...w.goals, [goal.id]: updated } };
      });
      if (steppedMsg) showToast(steppedMsg);
    },
    [armXpPop, commit, showToast],
  );

  const handleAddGoal = useCallback(
    (pose: string, ladder: string, focus: string) => {
      const steps = ladder
        .split(/\s*(?:→|->)\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      const created: StoredGoal = {
        id: `goal-${Date.now()}`,
        pose: pose.trim().slice(0, 100),
        steps: steps.length ? steps : [pose.trim()],
        step: 1,
        status: 'Active',
        focus: focus.trim(),
        started: todayKey(),
        lastStepUp: null,
        pageId: null,
        updatedAt: nowIso(),
      };
      commit((w) => ({ ...w, goals: { ...w.goals, [created.id]: created } }));
      showToast(`Added ${created.pose}`);
    },
    [commit, showToast],
  );

  const handleDeleteGoal = useCallback(
    (goalId: string) => {
      commit((w) => {
        const nextGoals = { ...w.goals };
        const pageId = nextGoals[goalId]?.pageId;
        delete nextGoals[goalId];
        const t = nowIso();
        // Mark the Notion page too, so the daily sync can move it to Trash.
        const deletedGoals = { ...w.deletedGoals, [goalId]: t, ...(pageId && pageId !== goalId ? { [pageId]: t } : {}) };
        return { ...w, goals: nextGoals, deletedGoals };
      });
      showToast('Pose goal removed');
    },
    [commit, showToast],
  );

  const handleJumpToBadges = useCallback(() => {
    changeView('progress');
    if (jumpTimerRef.current) window.clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = window.setTimeout(() => {
      badgeSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 180);
  }, [changeView]);

  const syncState: 'cloud' | 'local' | 'syncing' = syncing ? 'syncing' : settings.token && !syncError ? 'cloud' : 'local';
  const syncLabel = syncing
    ? 'Syncing…'
    : !settings.token
      ? 'Saved on this device'
      : syncError
        ? syncError
        : ws.notionSyncedAt
          ? `Synced · Notion updated ${shortAgo(ws.notionSyncedAt)}`
          : 'Synced · waiting for the first Notion sync';

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-zinc-100 dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50 transition-colors">
        <TopBar
          view={view}
          onChangeView={changeView}
          practicedToday={logs.has(today)}
          onOpenTodayLog={() => openLogModal(today)}
        />

        <main className="overflow-x-clip">
          <AnimatePresence mode="wait">
            {view === 'today' && (
              <motion.div
                key="today"
                id="view-today"
                role="tabpanel"
                aria-labelledby="tab-today"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                <TodayDashboard
                  displayName={displayName}
                  logs={logs}
                  game={game}
                  questRecord={
                    questRecord
                  }
                  isDark={isDark}
                  onToggleTheme={() => setIsDark((d) => !d)}
                  userUid={settings.token ? 'gist' : null}
                  authReady={true}
                  syncState={syncState}
                  syncProblem={syncLabel}
                  hasSyncError={Boolean(syncError)}
                  localLogsToImport={0}
                  onSignIn={() => setSyncOpen(true)}
                  onSignOut={() => {}}
                  onImportLocal={() => {}}
                  onJumpToBadges={handleJumpToBadges}
                  onOpenLogModal={openLogModal}
                  onUseRestToken={handleUseRestToken}
                  onSkipRestToken={handleSkipRestToken}
                  tokenOfferDismissed={
                    !!game.offer && skippedTokenWeek === game.offer.w
                  }
                  busy={false}
                />
              </motion.div>
            )}

            {view === 'practice' && (
              <motion.div
                key="practice"
                id="view-practice"
                role="tabpanel"
                aria-labelledby="tab-practice"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                <SessionTimer onComplete={handleSessionComplete} />
                <PracticeView
                  logs={logs}
                  goals={goals}
                  busy={false}
                  onLogTimerSession={handleLogTimerSession}
                  onStepUpGoal={handleStepUpGoal}
                  onAddGoal={handleAddGoal}
                  onDeleteGoal={handleDeleteGoal}
                  onToast={showToast}
                />
              </motion.div>
            )}

            {view === 'progress' && (
              <motion.div
                key="progress"
                id="view-progress"
                role="tabpanel"
                aria-labelledby="tab-progress"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                <ProgressView
                  logs={logs}
                  game={game}
                  questRecord={questRecord}
                  calMonthDate={calMonthDate}
                  selectedDate={draft.date}
                  onChangeCalMonth={setCalMonthDate}
                  onOpenLog={openLogModal}
                  badgeSectionRef={badgeSectionRef}
                />
              </motion.div>
            )}

            {view === 'journal' && (
              <motion.div
                key="journal"
                id="view-journal"
                role="tabpanel"
                aria-labelledby="tab-journal"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                <JournalView
                  logs={logs}
                  onOpenLog={openLogModal}
                  onToast={showToast}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        <LogPracticeModal
          open={logModalOpen}
          draft={draft}
          editingExisting={logs.has(draft.date)}
          goals={goals}
          busy={false}
          onClose={() => setLogModalOpen(false)}
          onSelectDate={selectDate}
          onChangeDraft={(updater) => setDraft(updater)}
          onSave={saveDraft}
          onDelete={handleDeleteLog}
        />

        <SyncSheet
          open={syncOpen}
          settings={settings}
          syncing={syncing}
          syncError={syncError}
          notionSyncedAt={ws.notionSyncedAt}
          logCount={logs.size}
          onClose={() => setSyncOpen(false)}
          onSaveToken={(token) => {
            updateSettings({ token, gistId: undefined });
            syncNow(true);
          }}
          onRemoveToken={() => {
            if (syncTimerRef.current) {
              window.clearTimeout(syncTimerRef.current);
              syncTimerRef.current = null;
            }
            if (pendingSyncTimerRef.current) {
              window.clearTimeout(pendingSyncTimerRef.current);
              pendingSyncTimerRef.current = null;
            }
            pendingRef.current = false;
            setSyncError(null);
            updateSettings({ token: undefined, gistId: undefined, lastSync: undefined });
          }}
          onSyncNow={() => syncNow(true)}
        />

        {/* XP / Level / Badge Popover */}
        <AnimatePresence>
          {xpPopMsg && (
            <motion.div
              role="status"
              initial={{ opacity: 0, y: -12, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.94 }}
              transition={{ duration: 0.18 }}
              className="fixed left-1/2 -translate-x-1/2 top-16 z-50 bg-white text-black border-[3px] border-red-600 rounded-full px-5 py-2 text-sm font-extrabold shadow-xl num"
            >
              {xpPopMsg}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Toast */}
        <AnimatePresence>
          {toastMsg && (
            <motion.div
              role="status"
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.16 }}
              className="fixed top-16 right-4 z-50 max-w-[calc(100vw-2rem)] bg-zinc-950 text-white border border-zinc-700 rounded-xl px-4 py-3 text-sm font-medium shadow-xl"
            >
              {toastMsg}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <YogaJourneyApp />
    </ErrorBoundary>
  );
}
