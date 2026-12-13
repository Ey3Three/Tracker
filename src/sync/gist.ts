// Sync through one private GitHub Gist, the same way the Study app does.
// Runs in the browser and in Node (the daily Notion sync), using fetch.
import { GIST_DESCRIPTION, GIST_FILE, mergeWorkspaces, parseWorkspace, Workspace } from './model';

const API = 'https://api.github.com';

export class SyncError extends Error {}

async function gh(token: string, path: string, init: RequestInit = {}) {
  const method = (init.method || 'GET').toUpperCase();
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      cache: 'no-store',
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new SyncError('No connection to GitHub. Your logs are saved on this device and will sync later.');
  }
  if (res.status === 401) throw new SyncError('GitHub rejected the token. Check it and that it has the "gist" scope.');
  if (res.status === 404 && method === 'GET') return null;
  if (!res.ok) throw new SyncError(`GitHub returned ${res.status}. Try again in a minute.`);
  return res.json();
}

const GIST_PAGE_SIZE = 100;
const MAX_GIST_PAGES = 50;

interface GistSummary {
  id: string;
  files?: Record<string, unknown>;
}

export async function findGist(token: string): Promise<string | undefined> {
  for (let page = 1; page <= MAX_GIST_PAGES; page++) {
    const gists = (await gh(
      token,
      `/gists?per_page=${GIST_PAGE_SIZE}&page=${page}`,
    )) as GistSummary[] | null;
    if (!gists?.length) return undefined;
    const hit = gists.find((g) => Boolean(g.files?.[GIST_FILE]));
    if (hit) return hit.id;
    if (gists.length < GIST_PAGE_SIZE) return undefined;
  }
  return undefined;
}

export async function readGist(token: string, id: string): Promise<Workspace | null> {
  const gist = await gh(token, `/gists/${id}`);
  if (!gist) return null;
  const file = gist.files?.[GIST_FILE];
  if (!file) return null;
  let text: string;
  if (file.truncated) {
    let rawRes: Response;
    try {
      rawRes = await fetch(file.raw_url, { cache: 'no-store' });
    } catch {
      throw new SyncError('No connection to GitHub while reading your practice data. Your logs are saved on this device and will sync later.');
    }
    if (!rawRes.ok) {
      throw new SyncError(`GitHub returned ${rawRes.status} while reading your practice data. Try again in a minute.`);
    }
    text = await rawRes.text();
  } else {
    text = file.content;
  }
  const parsed = parseWorkspace(text);
  if (!parsed) {
    throw new SyncError('Remote gist data could not be read. Refusing to overwrite it.');
  }
  return parsed;
}

export async function writeGist(token: string, id: string | undefined, ws: Workspace): Promise<string> {
  const files = { [GIST_FILE]: { content: JSON.stringify(ws, null, 1) } };
  if (id) {
    await gh(token, `/gists/${id}`, { method: 'PATCH', body: JSON.stringify({ description: GIST_DESCRIPTION, files }) });
    return id;
  }
  const created = await gh(token, '/gists', {
    method: 'POST',
    body: JSON.stringify({ description: GIST_DESCRIPTION, public: false, files }),
  });
  if (!created?.id) throw new SyncError('GitHub did not return a gist id. Try again in a minute.');
  return created.id as string;
}

/** Pulls the gist, merges it with this copy, and pushes the result back. */
export async function syncWithGist(token: string, gistId: string | undefined, local: Workspace) {
  let id = gistId;
  let remote = id ? await readGist(token, id) : null;
  if (remote === null) {
    id = await findGist(token);
    remote = id ? await readGist(token, id) : null;
  }
  const merged = remote ? mergeWorkspaces(local, remote) : local;
  const changed = !remote || JSON.stringify(merged) !== JSON.stringify(remote);
  if (changed) id = await writeGist(token, id, merged);
  return { gistId: id!, workspace: merged };
}
