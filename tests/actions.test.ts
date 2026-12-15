import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearActionsToken,
  FOCUS_ACTIONS_KEY,
  loadActionsToken,
  LOCAL_ACTIONS_KEY,
  NotionActionError,
  saveActionsToken,
  SHARED_ACTIONS_KEY,
  triggerNotionSync,
} from '../src/sync/actions';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('actions token storage', () => {
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalLocalStorage !== undefined) {
      vi.stubGlobal('localStorage', originalLocalStorage);
    }
  });

  it('loads token with fallback yogaJourney.actions.v1 -> ey3three.actions.v1 -> focus.actions.v1', () => {
    expect(loadActionsToken()).toBeNull();

    localStorage.setItem(FOCUS_ACTIONS_KEY, '  focus-tok  ');
    expect(loadActionsToken()).toBe('focus-tok');

    localStorage.setItem(SHARED_ACTIONS_KEY, 'shared-tok');
    expect(loadActionsToken()).toBe('shared-tok');

    localStorage.setItem(LOCAL_ACTIONS_KEY, 'local-tok');
    expect(loadActionsToken()).toBe('local-tok');
  });

  it('saves trimmed token to both local and shared keys, and clears only local key', () => {
    saveActionsToken('  github_pat_abc123  ');
    expect(localStorage.getItem(LOCAL_ACTIONS_KEY)).toBe('github_pat_abc123');
    expect(localStorage.getItem(SHARED_ACTIONS_KEY)).toBe('github_pat_abc123');

    clearActionsToken();
    expect(localStorage.getItem(LOCAL_ACTIONS_KEY)).toBeNull();
    expect(localStorage.getItem(SHARED_ACTIONS_KEY)).toBe('github_pat_abc123');
  });
});

describe('triggerNotionSync', () => {
  it('ignores older completed runs and waits for a new run with id > prevId to complete', async () => {
    const statuses: string[] = [];
    const fetcher = vi
      .fn<typeof fetch>()
      // Pre-dispatch lookup: existing run id 100
      .mockResolvedValueOnce(
        jsonResponse({
          workflow_runs: [
            { id: 100, status: 'completed', conclusion: 'success' },
            { id: 99, status: 'completed', conclusion: 'success' },
          ],
        }),
      )
      // Dispatch POST -> 204 No Content
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      // Poll 1: still only sees old completed run id 100 (must ignore!)
      .mockResolvedValueOnce(
        jsonResponse({
          workflow_runs: [{ id: 100, status: 'completed', conclusion: 'success' }],
        }),
      )
      // Poll 2: new run id 101 is queued
      .mockResolvedValueOnce(
        jsonResponse({
          workflow_runs: [
            { id: 101, status: 'queued', conclusion: null },
            { id: 100, status: 'completed', conclusion: 'success' },
          ],
        }),
      )
      // Poll 3: new run id 101 is in_progress
      .mockResolvedValueOnce(
        jsonResponse({
          workflow_runs: [
            { id: 101, status: 'in_progress', conclusion: null },
            { id: 100, status: 'completed', conclusion: 'success' },
          ],
        }),
      )
      // Poll 4: new run id 101 completed successfully
      .mockResolvedValueOnce(
        jsonResponse({
          workflow_runs: [
            { id: 101, status: 'completed', conclusion: 'success' },
            { id: 100, status: 'completed', conclusion: 'success' },
          ],
        }),
      );

    const ok = await triggerNotionSync('pat_test_token', {
      fetcher,
      pollMs: 1,
      onStatus: (msg) => statuses.push(msg),
    });

    expect(ok).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(6);

    const [dispatchUrl, dispatchInit] = fetcher.mock.calls[1];
    expect(dispatchUrl).toBe(
      'https://api.github.com/repos/Ey3Three/Tracker/actions/workflows/notion-sync.yml/dispatches',
    );
    expect(dispatchInit?.method).toBe('POST');
    expect(dispatchInit?.body).toBe(JSON.stringify({ ref: 'main' }));
    expect(statuses).toContain('Syncing with Notion…');
  });

  it('returns false when the new workflow run concludes with failure', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ workflow_runs: [{ id: 50, status: 'completed', conclusion: 'success' }] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        jsonResponse({ workflow_runs: [{ id: 51, status: 'completed', conclusion: 'failure' }] }),
      );

    const ok = await triggerNotionSync('pat_test_token', { fetcher, pollMs: 1 });
    expect(ok).toBe(false);
  });

  it('throws NotionActionError with actionable scope message on 401, 403, and 404', async () => {
    for (const status of [401, 403, 404] as const) {
      const dispatchFailFetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse({ workflow_runs: [] }))
        .mockResolvedValueOnce(new Response('Forbidden/Not Found', { status }));

      await expect(
        triggerNotionSync('bad_token', { fetcher: dispatchFailFetcher, pollMs: 1 }),
      ).rejects.toSatisfy((err: unknown) => {
        return (
          err instanceof NotionActionError &&
          err.status === status &&
          err.message === 'Token needs Actions: Read and write permission for Ey3Three/Tracker.'
        );
      });
    }

    // Also verify 403/404 on the initial runs check before dispatch
    const preCheckFailFetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('Forbidden', { status: 403 }));

    await expect(
      triggerNotionSync('bad_token', { fetcher: preCheckFailFetcher, pollMs: 1 }),
    ).rejects.toThrow(
      new NotionActionError('Token needs Actions: Read and write permission for Ey3Three/Tracker.', 403),
    );
  });

  it('aborts immediately if signal is already aborted or aborted mid-poll', async () => {
    const alreadyAborted = new AbortController();
    alreadyAborted.abort();
    const neverCalled = vi.fn<typeof fetch>();

    await expect(
      triggerNotionSync('pat_test_token', {
        fetcher: neverCalled,
        signal: alreadyAborted.signal,
        pollMs: 1,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(neverCalled).not.toHaveBeenCalled();

    // Abort while sleeping between polls (using a long pollMs to confirm immediate wakeup)
    const midPollController = new AbortController();
    const midPollFetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ workflow_runs: [{ id: 10, status: 'completed', conclusion: 'success' }] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const pending = triggerNotionSync('pat_test_token', {
      fetcher: midPollFetcher,
      signal: midPollController.signal,
      pollMs: 60_000,
    });

    // Wait a tick for pre-dispatch + dispatch to finish and enter the poll sleep
    await new Promise((r) => setTimeout(r, 15));
    midPollController.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(midPollFetcher).toHaveBeenCalledTimes(2);
  });
});
