import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RefreshCw, X } from 'lucide-react';
import { findStudyToken, SyncSettings } from '../sync/device';

const NOTION_PAGE = 'https://app.notion.com/p/173da0eb6b0e81af8b9ad117ab202af5';
const TOKEN_HELP = 'https://github.com/settings/tokens/new?scopes=gist&description=Yoga%20Journey%20sync';

interface Props {
  open: boolean;
  settings: SyncSettings;
  syncing: boolean;
  syncError: string | null;
  notionSyncedAt: string | null;
  logCount: number;
  onClose: () => void;
  onSaveToken: (token: string) => void;
  onRemoveToken: () => void;
  onSyncNow: () => void;
}

const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never';

export function SyncSheet({ open, settings, syncing, syncError, notionSyncedAt, logCount, onClose, onSaveToken, onRemoveToken, onSyncNow }: Props) {
  const [token, setToken] = useState('');
  const [studyToken, setStudyToken] = useState<string | null>(null);

  useEffect(() => {
    if (!open || settings.token) return;
    let live = true;
    findStudyToken().then((t) => live && setStudyToken(t));
    return () => { live = false; };
  }, [open, settings.token]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sync-title"
            className="w-full sm:max-w-md bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 rounded-t-3xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 max-h-[90vh] overflow-y-auto"
            initial={{ y: 40 }}
            animate={{ y: 0 }}
            exit={{ y: 40 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id="sync-title" className="text-lg font-extrabold">Sync</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="min-h-[40px] min-w-[40px] rounded-lg border border-zinc-200 dark:border-zinc-700 grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Your logs save on this device first ({logCount} so far). With a GitHub token, they also sync between your
              phone and laptop through one private gist, like the Study app. Once a day, a GitHub Action copies them into
              your Yoga Journey databases in{' '}
              <a href={NOTION_PAGE} target="_blank" rel="noopener" className="underline font-semibold">Notion</a> and
              brings back anything you changed there.
            </p>

            {settings.token ? (
              <div className="space-y-3">
                <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-3 text-sm space-y-1">
                  <div><span className="text-zinc-500">Last synced: </span><span className="font-semibold">{when(settings.lastSync)}</span></div>
                  <div><span className="text-zinc-500">Notion last updated: </span><span className="font-semibold">{when(notionSyncedAt)}</span></div>
                  {syncError && <div className="text-red-600 dark:text-red-400">{syncError}</div>}
                </div>
                <button
                  type="button"
                  onClick={onSyncNow}
                  disabled={syncing}
                  className="w-full min-h-[46px] rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                  {syncing ? 'Syncing…' : 'Sync now'}
                </button>
                <button
                  type="button"
                  onClick={onRemoveToken}
                  className="text-sm text-zinc-500 underline cursor-pointer"
                >
                  Remove token from this device
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {studyToken && (
                  <button
                    type="button"
                    onClick={() => onSaveToken(studyToken)}
                    className="w-full min-h-[46px] rounded-xl bg-red-700 text-white font-bold cursor-pointer"
                  >
                    Use the token from my Study app
                  </button>
                )}
                <label className="block text-sm font-semibold space-y-1.5">
                  <span>GitHub token</span>
                  <input
                    type="password"
                    autoComplete="off"
                    value={token}
                    onChange={(e) => setToken(e.target.value.trim())}
                    placeholder="ghp_…"
                    className="w-full min-h-[46px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 text-base"
                  />
                </label>
                <p className="text-xs text-zinc-500">
                  A classic token with only the <b>gist</b> scope (the same kind the Study app uses).{' '}
                  <a href={TOKEN_HELP} target="_blank" rel="noopener" className="underline">Make one on GitHub</a>. It stays on
                  this device.
                </p>
                <button
                  type="button"
                  disabled={!token}
                  onClick={() => { onSaveToken(token); setToken(''); }}
                  className="w-full min-h-[46px] rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 font-bold cursor-pointer disabled:opacity-40"
                >
                  Save and sync
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
