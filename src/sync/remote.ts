import type { SyncedTable } from '../domain/types';

export type RemoteErrorKind =
  /** no connection; try again when back online */
  | 'network'
  /** session missing or expired */
  | 'auth'
  /** the server rejected this data (constraint, foreign key, policy) */
  | 'row'
  /** anything else on the server side; retry later */
  | 'server';

export class RemoteError extends Error {
  constructor(
    readonly kind: RemoteErrorKind,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'RemoteError';
  }
}

export type RemoteRow = Record<string, unknown> & { id: string; sync_seq: number | string; updated_at: string };

/** The server as the sync engine sees it. Implemented for Supabase and, in tests, for plain Postgres. */
export interface RemoteStore {
  /** Rows with sync_seq greater than `after`, ascending, at most `limit`. */
  pull(table: SyncedTable, after: number, limit: number): Promise<RemoteRow[]>;
  /** Upsert on (user_id, id). Must throw RemoteError on failure. */
  push(table: SyncedTable, rows: Record<string, unknown>[]): Promise<void>;
  /** Stores a photo file at `path` (`<user_id>/<photo_id>`), replacing any file there. */
  putPhoto(path: string, bytes: ArrayBuffer, type: string): Promise<void>;
  /** The photo file at `path`, or null if there's none (yet). */
  getPhoto(path: string): Promise<{ bytes: ArrayBuffer; type: string } | null>;
  /** Deletes the photo file at `path`; succeeds if it's already gone. */
  deletePhoto(path: string): Promise<void>;
}
