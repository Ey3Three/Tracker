// Sync through one private GitHub Gist, the same way the Study app does.
// Runs in the browser and in Node (the daily Notion sync), using fetch.
import { GIST_DESCRIPTION, GIST_FILE, mergeWorkspaces, parseWorkspace, Workspace } from './model';

const API = 'https://api.github.com';

export class SyncError extends Error {}

async function gh(token: string, path: string, init: RequestInit = {}) {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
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
  if (res.status === 404) return null;
  if (!res.ok) throw new SyncError(`GitHub returned ${res.status}. Try again in a minute.`);
  return res.json();
}

export async function findGist(token: string): Promise<string | undefined> {
  for (let page = 1; page <= 10; page++) {
    const gists = (await gh(token, `/gists?per_page=100&page=${page}`)) as any[] | null;
    if (!gists?.length) return undefined;
    const hit = gists.find((g) => g.files?.[GIST_FILE]);
    if (hit) return hit.id;
  }
  return undefined;
}

export async function readGist(token: string, id: string): Promise<Workspace | null> {
  const gist = await gh(token, `/gists/${id}`);
  const file = gist?.files?.[GIST_FILE];
  if (!file) return null;
  const text = file.truncated ? await (await fetch(file.raw_url)).text() : file.content;
  return parseWorkspace(text);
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
