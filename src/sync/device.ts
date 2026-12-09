// Device storage: the workspace and the sync settings, in this browser's localStorage.
import { emptyWorkspace, parseWorkspace, StoredGoal, StoredLog, Workspace } from './model';

const WS_KEY = 'yogaJourney.workspace.v1';
const SETTINGS_KEY = 'yogaJourney.sync.v1';

export interface SyncSettings {
  token?: string;     // GitHub token with only the gist scope; stays on this device
  gistId?: string;
  lastSync?: string;
}

export function loadWorkspace(): Workspace {
  try {
    const ws = parseWorkspace(localStorage.getItem(WS_KEY));
    if (ws) return ws;
  } catch { /* storage unavailable */ }
  return emptyWorkspace();
}

export function saveWorkspace(ws: Workspace): void {
  try { localStorage.setItem(WS_KEY, JSON.stringify(ws)); } catch { /* storage full or unavailable */ }
}

export function loadSettings(): SyncSettings {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; } catch { return {}; }
}

export function saveSettings(s: SyncSettings): void {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

/** The Study app (same site) keeps its GitHub token in IndexedDB; offer to reuse it. */
export async function findStudyToken(): Promise<string | null> {
  try {
    const dbs = indexedDB.databases ? await indexedDB.databases() : [];
    if (!dbs.some((d) => d.name === 'study')) return null;
    return await new Promise((resolve) => {
      const req = indexedDB.open('study');
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        try {
          const get = db.transaction('kv', 'readonly').objectStore('kv').get('settings');
          get.onsuccess = () => { db.close(); resolve(get.result?.gistToken || null); };
          get.onerror = () => { db.close(); resolve(null); };
        } catch { db.close(); resolve(null); }
      };
    });
  } catch {
    return null;
  }
}

export const nowIso = () => new Date().toISOString();
export const stampLog = (l: Omit<StoredLog, 'updatedAt'> & { updatedAt?: string }): StoredLog => ({ ...l, updatedAt: nowIso() });
export const stampGoal = (g: Omit<StoredGoal, 'updatedAt'> & { updatedAt?: string }): StoredGoal => ({ ...g, updatedAt: nowIso() });
