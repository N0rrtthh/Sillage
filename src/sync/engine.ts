import type { SillageDB } from '../db/db';
import { PHOTO_MAX_BYTES, PHOTO_TYPES, SYNCED_TABLES, type PhotoType, type SyncedTable } from '../domain/types';
import { localDate } from '../domain/dates';
import { RemoteError, type RemoteRow, type RemoteStore } from './remote';

export interface SyncReport {
  pushed: number;
  pulled: number;
  /** rows the server refused; they stay dirty with sync_error set and are retried next time */
  rejected: number;
  photosUp: number;
  photosDown: number;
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

export const photoPath = (userId: string, photoId: string) => `${userId}/${photoId}`;

/**
 * Uploads photos this device made, before the rows that point at them are pushed, so another
 * device never sees a photo_id whose file isn't there yet. Also deletes replaced photos.
 */
async function pushPhotos(db: SillageDB, remote: RemoteStore, userId: string, report: SyncReport) {
  const pending = await db.photos.where('uploaded').equals(0).toArray();
  for (const p of pending) {
    const f = await db.fragrances.get(p.fragrance_id);
    if (!f || f.photo_id !== p.id) {
      await db.photos.delete(p.id); // replaced before it was ever uploaded
      continue;
    }
    try {
      await remote.putPhoto(photoPath(userId, p.id), p.bytes, p.type);
    } catch (e) {
      // a refused file (type, size, policy) mustn't block the rest; it's retried next sync
      if (e instanceof RemoteError && e.kind === 'row') {
        report.rejected++;
        continue;
      }
      throw e;
    }
    await db.photos.update(p.id, { uploaded: 1 });
    report.photosUp++;
  }
  const trash = ((await db.meta.get('photos:trash'))?.value as string[] | undefined) ?? [];
  if (trash.length) {
    for (const id of trash) {
      try {
        await remote.deletePhoto(photoPath(userId, id));
      } catch (e) {
        if (!(e instanceof RemoteError) || e.kind !== 'row') throw e; // refused: nothing more we can do
      }
    }
    await db.transaction('rw', db.meta, async () => {
      const now = ((await db.meta.get('photos:trash'))?.value as string[] | undefined) ?? [];
      await db.meta.put({ key: 'photos:trash', value: now.filter((id) => !trash.includes(id)) });
    });
  }
}

/**
 * Downloads photos that fragrances point at but this device doesn't have, and drops local
 * photos nothing points at any more (another device replaced them). A file that isn't on the
 * server yet is skipped and tried again next sync.
 */
async function pullPhotos(db: SillageDB, remote: RemoteStore, userId: string, report: SyncReport) {
  const fragrances = await db.fragrances.toArray();
  const wanted = new Map<string, string>();
  for (const f of fragrances) if (f.photo_id) wanted.set(f.photo_id, f.id);
  const have = await db.photos.toArray();
  const haveIds = new Set(have.map((p) => p.id));
  for (const p of have) if (!wanted.has(p.id) && p.uploaded === 1) await db.photos.delete(p.id);
  for (const f of fragrances) {
    if (f.deleted_at || !f.photo_id || haveIds.has(f.photo_id)) continue;
    let file: Awaited<ReturnType<RemoteStore['getPhoto']>>;
    try {
      file = await remote.getPhoto(photoPath(userId, f.photo_id));
    } catch (e) {
      if (e instanceof RemoteError && e.kind === 'row') continue;
      throw e;
    }
    if (!file || file.bytes.byteLength === 0 || file.bytes.byteLength > PHOTO_MAX_BYTES) continue;
    const type: PhotoType = (PHOTO_TYPES as readonly string[]).includes(file.type) ? (file.type as PhotoType) : 'image/webp';
    // the row may have changed while downloading; only keep the file if it's still wanted
    await db.transaction('rw', db.fragrances, db.photos, async () => {
      const now = await db.fragrances.get(f.id);
      if (now?.photo_id === f.photo_id && !(await db.photos.get(f.photo_id!))) {
        await db.photos.add({
          id: f.photo_id!,
          fragrance_id: f.id,
          bytes: file.bytes,
          type,
          uploaded: 1,
          created_at: new Date().toISOString(),
        });
        report.photosDown++;
      }
    });
  }
}

/**
 * One full sync: push local changes (parents before children), then pull
 * everything newer than our cursors. Safe to run repeatedly; merges are
 * idempotent and conflicts resolve last-writer-wins on updated_at, both here
 * and in the database trigger.
 */
export async function syncOnce(db: SillageDB, remote: RemoteStore, userId: string): Promise<SyncReport> {
  const report: SyncReport = { pushed: 0, pulled: 0, rejected: 0, photosUp: 0, photosDown: 0 };
  await pushPhotos(db, remote, userId, report);
  for (const table of SYNCED_TABLES) await pushTable(db, remote, table, userId, report);
  for (const table of SYNCED_TABLES) await pullTable(db, remote, table, report);
  await pullPhotos(db, remote, userId, report);
  return report;
}

/** Forget cursors so the next sync re-reads everything from the server. */
export async function resetCursors(db: SillageDB): Promise<void> {
  await db.meta.where('key').startsWith('cursor:').delete();
}
