// On-demand triggering and polling of the GitHub Actions Notion sync workflow.

const API = 'https://api.github.com';
const REPO = 'Ey3Three/Tracker';
const WORKFLOW = 'notion-sync.yml';
const DEFAULT_REF = 'main';
const DEFAULT_POLL_MS = 3000;
const MAX_WAIT_MS = 150_000;

export const LOCAL_ACTIONS_KEY = 'yogaJourney.actions.v1';
export const SHARED_ACTIONS_KEY = 'ey3three.actions.v1';
export const FOCUS_ACTIONS_KEY = 'focus.actions.v1';

const SCOPE_ERROR_MESSAGE =
  'Token needs Actions: Read and write permission for Ey3Three/Tracker.';

export class NotionActionError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'NotionActionError';
    this.status = status;
  }
}

export function loadActionsToken(): string | null {
  try {
    for (const key of [LOCAL_ACTIONS_KEY, SHARED_ACTIONS_KEY, FOCUS_ACTIONS_KEY]) {
      const value = localStorage.getItem(key)?.trim();
      if (value) return value;
    }
  } catch {
    // storage unavailable
  }
  return null;
}

export function saveActionsToken(token: string): void {
  const trimmed = token.trim();
  if (!trimmed) return;
  try {
    localStorage.setItem(LOCAL_ACTIONS_KEY, trimmed);
    localStorage.setItem(SHARED_ACTIONS_KEY, trimmed);
  } catch {
    // storage unavailable
  }
}

export function clearActionsToken(): void {
  try {
    localStorage.removeItem(LOCAL_ACTIONS_KEY);
  } catch {
    // storage unavailable
  }
}

export interface TriggerNotionSyncOptions {
  onStatus?: (msg: string) => void;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  pollMs?: number;
}

interface WorkflowRun {
  id: number;
  status: string | null;
  conclusion: string | null;
}

interface WorkflowRunsResponse {
  workflow_runs?: WorkflowRun[];
}

function makeAbortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error) return signal.reason;
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw makeAbortError(signal);
  }
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted || (err instanceof Error && err.name === 'AbortError'));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(makeAbortError(signal));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(makeAbortError(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function buildHeaders(token: string, hasBody = false): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
  };
}

function assertActionResponse(res: Response, context: string): void {
  if (res.status === 401 || res.status === 403 || res.status === 404) {
    throw new NotionActionError(SCOPE_ERROR_MESSAGE, res.status);
  }
  if (!res.ok) {
    throw new NotionActionError(
      `GitHub Actions returned ${res.status} while ${context}. Try again in a minute.`,
      res.status,
    );
  }
}

async function fetchDispatchRuns(
  token: string,
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<WorkflowRun[]> {
  let res: Response;
  try {
    res = await fetcher(
      `${API}/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=5`,
      {
        method: 'GET',
        cache: 'no-store',
        signal,
        headers: buildHeaders(token),
      },
    );
  } catch (err) {
    if (isAbortError(err, signal)) throw err;
    throw new NotionActionError(
      'No connection to GitHub Actions. Check your connection and try again.',
    );
  }
  assertActionResponse(res, 'checking Notion sync status');
  const data = (await res.json()) as WorkflowRunsResponse | null;
  return Array.isArray(data?.workflow_runs) ? data.workflow_runs : [];
}

/**
 * Triggers the Ey3Three/Tracker `notion-sync.yml` workflow via workflow_dispatch
 * and polls until the newly created run finishes.
 * Returns true if the run concluded with `success`, false otherwise.
 */
export async function triggerNotionSync(
  token: string,
  opts: TriggerNotionSyncOptions = {},
): Promise<boolean> {
  const { onStatus, signal, fetcher = fetch, pollMs = DEFAULT_POLL_MS } = opts;
  throwIfAborted(signal);

  const trimmed = token.trim();
  if (!trimmed) {
    throw new NotionActionError(SCOPE_ERROR_MESSAGE, 401);
  }

  // Record the latest existing workflow_dispatch run ID before dispatching
  // so run matching does not depend on local clock accuracy.
  onStatus?.('Syncing with Notion…');
  const existingRuns = await fetchDispatchRuns(trimmed, fetcher, signal);
  const prevId = existingRuns.reduce((max, run) => (run.id > max ? run.id : max), 0);

  throwIfAborted(signal);

  let dispatchRes: Response;
  try {
    dispatchRes = await fetcher(
      `${API}/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`,
      {
        method: 'POST',
        cache: 'no-store',
        signal,
        headers: buildHeaders(trimmed, true),
        body: JSON.stringify({ ref: DEFAULT_REF }),
      },
    );
  } catch (err) {
    if (isAbortError(err, signal)) throw err;
    throw new NotionActionError(
      'No connection to GitHub Actions. Check your connection and try again.',
    );
  }
  assertActionResponse(dispatchRes, 'starting Notion sync');

  const deadline = Date.now() + MAX_WAIT_MS;
  while (true) {
    throwIfAborted(signal);
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new NotionActionError(
        'Notion sync timed out waiting for GitHub Actions. Check your repository Actions tab.',
      );
    }

    await sleep(Math.min(pollMs, remaining), signal);
    throwIfAborted(signal);

    const runs = await fetchDispatchRuns(trimmed, fetcher, signal);
    const run = runs
      .filter((r) => r.id > prevId)
      .sort((a, b) => b.id - a.id)[0];

    if (!run) {
      onStatus?.('Waiting for Notion sync…');
      continue;
    }

    if (run.status === 'completed') {
      return run.conclusion === 'success';
    }

    onStatus?.(run.status === 'in_progress' ? 'Syncing with Notion…' : 'Queued Notion sync…');
  }
}
