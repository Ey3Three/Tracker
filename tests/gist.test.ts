import { afterEach, describe, expect, it, vi } from 'vitest';
import { blankLog } from '../src/engine';
import { findGist, readGist, SyncError, syncWithGist, writeGist } from '../src/sync/gist';
import { emptyWorkspace, GIST_FILE, Workspace } from '../src/sync/model';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('gist sync safety', () => {
  it('throws SyncError on corrupt JSON in an existing gist file instead of wiping remote data', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        id: 'gist-1',
        files: {
          [GIST_FILE]: { truncated: false, content: '{not-valid-json' },
        },
      }),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    await expect(readGist('tok', 'gist-1')).rejects.toThrow(SyncError);

    // syncWithGist must also abort without calling PATCH/POST
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        id: 'gist-1',
        files: {
          [GIST_FILE]: { truncated: false, content: '{not-valid-json' },
        },
      }),
    );
    await expect(syncWithGist('tok', 'gist-1', emptyWorkspace())).rejects.toThrow(SyncError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws SyncError when truncated raw_url returns non-OK HTTP status or network error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          id: 'gist-1',
          files: {
            [GIST_FILE]: { truncated: true, raw_url: 'https://gist.githubusercontent.com/raw/file' },
          },
        }),
      )
      .mockResolvedValueOnce(new Response('Server Error', { status: 502 }));
    globalThis.fetch = fetchMock as typeof fetch;

    await expect(readGist('tok', 'gist-1')).rejects.toThrow(SyncError);

    const netFailMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          id: 'gist-1',
          files: {
            [GIST_FILE]: { truncated: true, raw_url: 'https://gist.githubusercontent.com/raw/file' },
          },
        }),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    globalThis.fetch = netFailMock as typeof fetch;

    await expect(readGist('tok', 'gist-1')).rejects.toThrow(SyncError);
  });

  it('reads truncated gist file successfully when raw_url succeeds', async () => {
    const remote: Workspace = {
      ...emptyWorkspace(),
      logs: {
        '2026-12-01': { ...blankLog('2026-12-01'), notes: 'truncated ok', updatedAt: '2026-12-01T10:00:00.000Z', pageId: null },
      },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          id: 'gist-1',
          files: {
            [GIST_FILE]: { truncated: true, raw_url: 'https://gist.githubusercontent.com/raw/file' },
          },
        }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify(remote), { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const parsed = await readGist('tok', 'gist-1');
    expect(parsed?.logs['2026-12-01'].notes).toBe('truncated ok');
    expect(fetchMock).toHaveBeenNthCalledWith(2, 'https://gist.githubusercontent.com/raw/file', { cache: 'no-store' });
  });

  it('returns null on 404 for GET but throws SyncError on 404 for PATCH and POST', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }))
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }))
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }));
    globalThis.fetch = fetchMock as typeof fetch;

    await expect(readGist('tok', 'missing')).resolves.toBeNull();
    await expect(writeGist('tok', 'missing', emptyWorkspace())).rejects.toThrow(SyncError);
    await expect(writeGist('tok', undefined, emptyWorkspace())).rejects.toThrow(SyncError);
  });

  it('findGist stops when a page has fewer than 100 items and paginates past page 10 when full', async () => {
    const shortFetch = vi.fn().mockResolvedValueOnce(
      jsonResponse([{ id: 'other-1', files: { 'notes.txt': {} } }]),
    );
    globalThis.fetch = shortFetch as typeof fetch;

    await expect(findGist('tok')).resolves.toBeUndefined();
    expect(shortFetch).toHaveBeenCalledTimes(1);

    const fullPage = Array.from({ length: 100 }, (_, i) => ({
      id: `other-${i}`,
      files: { 'other.json': {} },
    }));
    const multiPageFetch = vi.fn();
    for (let p = 1; p <= 11; p++) {
      multiPageFetch.mockResolvedValueOnce(jsonResponse(fullPage));
    }
    multiPageFetch.mockResolvedValueOnce(
      jsonResponse([{ id: 'found-on-12', files: { [GIST_FILE]: {} } }]),
    );
    globalThis.fetch = multiPageFetch as typeof fetch;

    await expect(findGist('tok')).resolves.toBe('found-on-12');
    expect(multiPageFetch).toHaveBeenCalledTimes(12);
  });
});
