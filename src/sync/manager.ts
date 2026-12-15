import type { Repo } from '../db/repo';
import { resetCursors, syncOnce, type SyncReport } from './engine';
import { RemoteError, type RemoteStore } from './remote';

export type SyncStatus = 'disabled' | 'signed_out' | 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncState {
  status: SyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  lastReport: SyncReport | null;
  pending: number;
}

/**
 * Decides when to sync: after local edits (debounced), when the app regains
 * focus or connectivity, every few minutes while open, and on demand. Runs at
 * most one sync at a time; a request made during a sync queues one more.
 */
export class SyncManager {
  private state: SyncState;
  private listeners = new Set<(s: SyncState) => void>();
  private remote: RemoteStore | null = null;
  private userId: string | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private detach: (() => void)[] = [];

  constructor(
    private repo: Repo,
    configured: boolean,
    private debounceMs = 2500,
  ) {
    this.state = { status: configured ? 'signed_out' : 'disabled', lastSyncedAt: null, lastError: null, lastReport: null, pending: 0 };
    this.detach.push(repo.onChange(() => this.schedule()));
    void this.refreshPending();
  }

  get snapshot(): SyncState {
    return this.state;
  }

  subscribe(fn: (s: SyncState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<SyncState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn(this.state);
  }

  private async refreshPending() {
    this.set({ pending: await this.repo.pendingCount() });
  }

  /** Attach to a signed-in user. Pass null on sign-out. */
  start(remote: RemoteStore | null, userId: string | null, lastSyncedAt: string | null) {
    this.remote = remote;
    this.userId = userId;
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    if (!remote || !userId) {
      if (this.state.status !== 'disabled') this.set({ status: 'signed_out', lastError: null });
      return;
    }
    this.set({ status: 'idle', lastSyncedAt, lastError: null });
    this.interval = setInterval(() => this.schedule(0), 5 * 60_000);
    void this.syncNow();
  }

  schedule(delay = this.debounceMs) {
    void this.refreshPending();
    if (!this.remote || !this.userId) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.syncNow();
    }, delay);
  }

  async fullResync(): Promise<void> {
    await resetCursors(this.repo.db);
    await this.syncNow();
  }

  /** Resolves when a sync (including one queued behind a running sync) has finished. */
  async syncNow(): Promise<void> {
    if (!this.remote || !this.userId) return;
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.runOnce();
      } while (this.again && this.remote);
    })();
    try {
      await this.running;
    } finally {
      this.running = null;
    }
  }

  private async runOnce() {
    const remote = this.remote;
    const userId = this.userId;
    if (!remote || !userId) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.set({ status: 'offline' });
      await this.refreshPending();
      return;
    }
    this.set({ status: 'syncing' });
    try {
      const report = await syncOnce(this.repo.db, remote, userId);
      const at = new Date().toISOString();
      await this.repo.db.meta.put({ key: 'lastSyncedAt', value: at });
      this.set({
        status: report.rejected > 0 ? 'error' : 'idle',
        lastSyncedAt: at,
        lastReport: report,
        lastError:
          report.rejected > 0 ? `${report.rejected} change${report.rejected === 1 ? '' : 's'} could not be saved to the cloud.` : null,
      });
    } catch (e) {
      const err = e instanceof RemoteError ? e : new RemoteError('server', e instanceof Error ? e.message : String(e));
      this.set({ status: err.kind === 'network' ? 'offline' : 'error', lastError: err.message });
    }
    await this.refreshPending();
  }

  /** Window events that should trigger a sync. Returns a cleanup function. */
  bindWindow(win: Window): () => void {
    const online = () => this.schedule(0);
    const offline = () => {
      if (this.remote) this.set({ status: 'offline' });
    };
    const visible = () => {
      if (win.document.visibilityState === 'visible') this.schedule(0);
    };
    win.addEventListener('online', online);
    win.addEventListener('offline', offline);
    win.document.addEventListener('visibilitychange', visible);
    return () => {
      win.removeEventListener('online', online);
      win.removeEventListener('offline', offline);
      win.document.removeEventListener('visibilitychange', visible);
    };
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    if (this.interval) clearInterval(this.interval);
    for (const d of this.detach) d();
  }
}
