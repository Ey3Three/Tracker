import React from 'react';

const APP_STORAGE_PREFIX = 'yogaJourney.';
const SYNC_SETTINGS_KEY = 'yogaJourney.sync.v1';

interface State {
  hasError: boolean;
  message: string;
  confirmReset: boolean;
  backupNotice: string | null;
}

function collectAppStorageBackup(): Record<string, string | null> {
  const entries: Record<string, string | null> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith(APP_STORAGE_PREFIX)) continue;
    const raw = localStorage.getItem(key);
    if (key === SYNC_SETTINGS_KEY && raw) {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && 'token' in parsed) {
          entries[key] = JSON.stringify({ ...parsed, token: '[REDACTED]' });
          continue;
        }
      } catch {
        // Avoid exporting unparseable sync settings that may contain a raw token.
        entries[key] = '[REDACTED_CORRUPT_SYNC_SETTINGS]';
        continue;
      }
    }
    entries[key] = raw;
  }
  return entries;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      confirmReset: false,
      backupNotice: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, message: error.message || 'Unexpected error' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught an unhandled error:', error, info.componentStack);
  }

  private handleExportBackup = (): void => {
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        storage: collectAppStorageBackup(),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `yoga-journey-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.setState({ backupNotice: 'Backup downloaded.' });
    } catch (err) {
      console.error('Failed to export local backup:', err);
      this.setState({ backupNotice: 'Could not export backup from browser storage.' });
    }
  };

  private handleConfirmReset = (): void => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(APP_STORAGE_PREFIX)) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((key) => localStorage.removeItem(key));
    } catch (err) {
      console.error('Failed to clear local cache:', err);
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const friendly = this.state.message || 'Unexpected error';
      return (
        <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
            <h1 className="text-lg font-bold">Something went wrong</h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 break-words">
              {friendly}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-sm font-semibold cursor-pointer"
              >
                Reload app
              </button>
              <button
                type="button"
                onClick={this.handleExportBackup}
                className="px-4 py-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 text-sm font-semibold cursor-pointer"
              >
                Export Backup
              </button>
              {!this.state.confirmReset && (
                <button
                  type="button"
                  onClick={() => this.setState({ confirmReset: true })}
                  className="px-4 py-2.5 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 text-sm font-semibold cursor-pointer"
                >
                  Reset Local Cache
                </button>
              )}
            </div>
            {this.state.backupNotice && (
              <p className="text-xs text-zinc-600 dark:text-zinc-400" role="status">
                {this.state.backupNotice}
              </p>
            )}
            {this.state.confirmReset && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 space-y-3">
                <p className="text-xs text-red-800 dark:text-red-200 leading-relaxed">
                  This clears Yoga Journey&rsquo;s cached data on this device and reloads the app.
                  Export a backup first if you have unsynced logs.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={this.handleConfirmReset}
                    className="px-3.5 py-2 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Confirm Reset &amp; Reload
                  </button>
                  <button
                    type="button"
                    onClick={() => this.setState({ confirmReset: false })}
                    className="px-3.5 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
