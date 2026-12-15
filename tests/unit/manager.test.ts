import { afterEach, describe, expect, it, vi } from 'vitest';
import { SillageDB } from '../../src/db/db';
import { Repo } from '../../src/db/repo';
import { SyncManager } from '../../src/sync/manager';
import { RemoteError, type RemoteRow, type RemoteStore } from '../../src/sync/remote';
import type { SyncedTable } from '../../src/domain/types';

const USER = '11111111-1111-4111-8111-111111111111';

/** An in-memory server with upsert and last-writer-wins, for scheduler tests. */
class MemoryRemote implements RemoteStore {
  rows = new Map<string, RemoteRow & { table: SyncedTable }>();
  seq = 0;
  pushes = 0;
  fail: RemoteError | null = null;
  async pull(table: SyncedTable, after: number) {
    if (this.fail) throw this.fail;
    return [...this.rows.values()]
      .filter((r) => r.table === table && Number(r.sync_seq) > after)
      .sort((a, b) => Number(a.sync_seq) - Number(b.sync_seq));
  }
  async push(table: SyncedTable, rows: Record<string, unknown>[]) {
    if (this.fail) throw this.fail;
    this.pushes++;
    for (const r of rows) {
      const prev = this.rows.get(r.id as string);
      if (prev && Date.parse(prev.updated_at) > Date.parse(r.updated_at as string)) continue;
      this.rows.set(r.id as string, { ...(r as RemoteRow), table, sync_seq: ++this.seq });
    }
  }
  files = new Map<string, { bytes: ArrayBuffer; type: string }>();
  async putPhoto(path: string, bytes: ArrayBuffer, type: string) {
    if (this.fail) throw this.fail;
    this.files.set(path, { bytes, type });
  }
  async getPhoto(path: string) {
    if (this.fail) throw this.fail;
    return this.files.get(path) ?? null;
  }
  async deletePhoto(path: string) {
    if (this.fail) throw this.fail;
    this.files.delete(path);
  }
}

const input = {
  name: 'A',
  house: 'H',
  concentration: 'edp' as const,
  family: null,
  notes_top: [],
  notes_heart: [],
  notes_base: [],
  seasons: [],
  occasions: [],
  rating: null,
  wishlist: false,
  personal_notes: '',
  release_year: null,
};

function setup() {
  const repo = new Repo(new SillageDB(`m-${crypto.randomUUID()}`));
  repo.userId = USER;
  const remote = new MemoryRemote();
  const m = new SyncManager(repo, true, 50);
  return { repo, remote, m };
}

afterEach(() => vi.useRealTimers());

describe('SyncManager', () => {
  it('reports signed out until started, then syncs and goes idle', async () => {
    const { repo, remote, m } = setup();
    expect(m.snapshot.status).toBe('signed_out');
    await repo.createFragrance(input);
    m.start(remote, USER, null);
    await m.syncNow();
    expect(m.snapshot.status).toBe('idle');
    expect(m.snapshot.pending).toBe(0);
    expect(m.snapshot.lastSyncedAt).not.toBeNull();
    expect(remote.rows.size).toBe(1);
    m.dispose();
  });

  it('debounces bursts of local edits into one sync', async () => {
    const { repo, remote, m } = setup();
    m.start(remote, USER, null);
    await m.syncNow();
    const before = remote.pushes;
    for (let i = 0; i < 5; i++) await repo.createFragrance({ ...input, name: `F${i}` });
    await new Promise((r) => setTimeout(r, 300));
    await m.syncNow();
    expect(remote.rows.size).toBe(5);
    expect(remote.pushes - before).toBe(1);
    m.dispose();
  });

  it('shows offline on network failure and keeps changes pending', async () => {
    const { repo, remote, m } = setup();
    remote.fail = new RemoteError('network', 'offline');
    await repo.createFragrance(input);
    m.start(remote, USER, null);
    await m.syncNow();
    expect(m.snapshot.status).toBe('offline');
    expect(m.snapshot.pending).toBe(1);
    remote.fail = null;
    await m.syncNow();
    expect(m.snapshot.status).toBe('idle');
    expect(m.snapshot.pending).toBe(0);
    m.dispose();
  });

  it('surfaces an expired session as an error with a message', async () => {
    const { remote, m } = setup();
    remote.fail = new RemoteError('auth', 'Your session has expired. Sign in again to sync.');
    m.start(remote, USER, null);
    await m.syncNow();
    expect(m.snapshot.status).toBe('error');
    expect(m.snapshot.lastError).toMatch(/session has expired/);
    m.dispose();
  });

  it('queues one more sync when asked during a running one', async () => {
    const { repo, remote, m } = setup();
    m.start(remote, USER, null);
    await m.syncNow();
    await repo.createFragrance(input);
    const a = m.syncNow();
    await repo.createFragrance({ ...input, name: 'B' }); // edit lands while the first sync runs
    const b = m.syncNow();
    await Promise.all([a, b]);
    expect(remote.rows.size).toBe(2);
    expect(m.snapshot.pending).toBe(0);
    m.dispose();
  });

  it('does nothing after sign-out', async () => {
    const { repo, remote, m } = setup();
    m.start(remote, USER, null);
    await m.syncNow();
    m.start(null, null, null);
    await repo.createFragrance(input);
    await m.syncNow();
    expect(remote.rows.size).toBe(0);
    expect(m.snapshot.status).toBe('signed_out');
    m.dispose();
  });
});
