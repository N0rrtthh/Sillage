import type { SillageDB } from '../db/db';
import { SYNCED_TABLES, type SyncedTable } from '../domain/types';
import { localDate } from '../domain/dates';
import { RemoteError, type RemoteRow, type RemoteStore } from './remote';

export interface SyncReport {
  pushed: number;
  pulled: number;
  /** rows the server refused; they stay dirty with sync_error set and are retried next time */
  rejected: number;
}

const PUSH_BATCH = 200;
const PULL_PAGE = 500;

const NUMERIC: Partial<Record<SyncedTable, string[]>> = {
  fragrances: ['rating', 'release_year'],
  holdings: ['size_ml', 'price'],
  wears: ['rating'],
};
const TIMESTAMPS = ['created_at', 'updated_at', 'deleted_at'];
const DATES: Partial<Record<SyncedTable, string[]>> = {
  holdings: ['acquired_on', 'released_on'],
  wears: ['worn_on'],
};

function toRemote(row: Record<string, unknown>): Record<string, unknown> {
  const { dirty: _d, sync_error: _e, ...rest } = row;
  return rest;
}

/** Normalises what the server returns into exactly the shape stored locally. */
export function fromRemote(table: SyncedTable, row: RemoteRow): Record<string, unknown> {
  const { sync_seq: _s, ...rest } = row;
  const out: Record<string, unknown> = { ...rest };
  for (const k of TIMESTAMPS) {
    const v = out[k];
    if (v !== null && v !== undefined) out[k] = new Date(v as string).toISOString();
  }
  for (const k of NUMERIC[table] ?? []) {
    const v = out[k];
    if (typeof v === 'string') out[k] = Number(v);
  }
  for (const k of DATES[table] ?? []) {
    const v = out[k];
    if (v instanceof Date) out[k] = localDate(v);
    else if (typeof v === 'string') out[k] = v.slice(0, 10);
  }
  return out;
}

async function pushTable(db: SillageDB, remote: RemoteStore, table: SyncedTable, userId: string, report: SyncReport) {
  const t = db.table(table);
  const dirty = (await t.where('dirty').equals(1).toArray()) as Record<string, unknown>[];
  const mine = dirty.filter((r) => r.user_id === userId);
  for (let i = 0; i < mine.length; i += PUSH_BATCH) {
    const batch = mine.slice(i, i + PUSH_BATCH);
    const accepted: Record<string, unknown>[] = [];
    try {
      await remote.push(table, batch.map(toRemote));
      accepted.push(...batch);
    } catch (err) {
      if (!(err instanceof RemoteError) || err.kind !== 'row') throw err;
      // One bad row must not block the rest: retry individually to isolate it.
      for (const row of batch) {
        try {
          await remote.push(table, [toRemote(row)]);
          accepted.push(row);
        } catch (e) {
          if (!(e instanceof RemoteError) || e.kind !== 'row') throw e;
          report.rejected++;
          await t.update(row.id as string, { sync_error: e.message });
        }
      }
    }
    // Mark clean only if nothing changed the row while the request was in flight.
    await db.transaction('rw', t, async () => {
      for (const sent of accepted) {
        const current = (await t.get(sent.id as string)) as Record<string, unknown> | undefined;
        if (current && current.updated_at === sent.updated_at) {
          await t.update(sent.id as string, { dirty: 0, sync_error: null });
        }
      }
    });
    report.pushed += accepted.length;
  }
}

async function pullTable(db: SillageDB, remote: RemoteStore, table: SyncedTable, report: SyncReport) {
  const t = db.table(table);
  const cursorKey = `cursor:${table}`;
  let cursor = Number(((await db.meta.get(cursorKey))?.value as number | undefined) ?? 0);
  for (;;) {
    const rows = await remote.pull(table, cursor, PULL_PAGE);
    if (rows.length === 0) break;
    await db.transaction('rw', t, db.meta, async () => {
      for (const raw of rows) {
        const incoming = fromRemote(table, raw);
        const local = (await t.get(incoming.id as string)) as Record<string, unknown> | undefined;
        const localNewer =
          local !== undefined && local.dirty === 1 && Date.parse(local.updated_at as string) > Date.parse(incoming.updated_at as string);
        if (!localNewer) {
          await t.put({ ...incoming, dirty: 0, sync_error: null });
          report.pulled++;
        }
      }
      cursor = Math.max(cursor, ...rows.map((r) => Number(r.sync_seq)));
      await db.meta.put({ key: cursorKey, value: cursor });
    });
    if (rows.length < PULL_PAGE) break;
  }
}

/**
 * One full sync: push local changes (parents before children), then pull
 * everything newer than our cursors. Safe to run repeatedly; merges are
 * idempotent and conflicts resolve last-writer-wins on updated_at, both here
 * and in the database trigger.
 */
export async function syncOnce(db: SillageDB, remote: RemoteStore, userId: string): Promise<SyncReport> {
  const report: SyncReport = { pushed: 0, pulled: 0, rejected: 0 };
  for (const table of SYNCED_TABLES) await pushTable(db, remote, table, userId, report);
  for (const table of SYNCED_TABLES) await pullTable(db, remote, table, report);
  return report;
}

/** Forget cursors so the next sync re-reads everything from the server. */
export async function resetCursors(db: SillageDB): Promise<void> {
  await db.meta.where('key').startsWith('cursor:').delete();
}
