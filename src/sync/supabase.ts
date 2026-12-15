import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SyncedTable } from '../domain/types';
import { RemoteError, type RemoteRow, type RemoteStore } from './remote';

import { supabaseKey, supabaseUrl } from './config';

/**
 * This module is loaded on demand (dynamic import) only when cloud sync is
 * configured, so local-only builds never download the Supabase client.
 */
export const supabase: SupabaseClient = createClient(supabaseUrl!, supabaseKey!, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});

interface PgError {
  message: string;
  code?: string;
}

export function classify(error: PgError, status: number): RemoteError {
  const code = error.code ?? '';
  if (status === 0 || /failed to fetch|network|load failed/i.test(error.message)) {
    return new RemoteError('network', 'You appear to be offline.', code);
  }
  if (status === 401 || code === 'PGRST301' || code === 'PGRST303') {
    return new RemoteError('auth', 'Your session has expired. Sign in again to sync.', code);
  }
  if (code.startsWith('22') || code.startsWith('23') || code === '42501' || status === 400 || status === 409) {
    return new RemoteError('row', error.message, code);
  }
  return new RemoteError('server', error.message || `Server error (${status})`, code);
}

export class SupabaseRemote implements RemoteStore {
  constructor(private client: SupabaseClient) {}

  async pull(table: SyncedTable, after: number, limit: number): Promise<RemoteRow[]> {
    try {
      const { data, error, status } = await this.client
        .from(table)
        .select('*')
        .gt('sync_seq', after)
        .order('sync_seq', { ascending: true })
        .limit(limit);
      if (error) throw classify(error, status);
      return (data ?? []) as RemoteRow[];
    } catch (e) {
      if (e instanceof RemoteError) throw e;
      throw classify({ message: String(e) }, 0);
    }
  }

  async push(table: SyncedTable, rows: Record<string, unknown>[]): Promise<void> {
    if (rows.length === 0) return;
    try {
      const { error, status } = await this.client.from(table).upsert(rows, { onConflict: 'user_id,id' });
      if (error) throw classify(error, status);
    } catch (e) {
      if (e instanceof RemoteError) throw e;
      throw classify({ message: String(e) }, 0);
    }
  }

  // ---- photos: private bucket "photos", one folder per user (see the photos migration) ----

  async putPhoto(path: string, bytes: ArrayBuffer, type: string): Promise<void> {
    const { error } = await this.client.storage
      .from('photos')
      .upload(path, new Blob([bytes], { type }), { contentType: type, upsert: true });
    if (error) throw classifyStorage(error);
  }

  async getPhoto(path: string): Promise<{ bytes: ArrayBuffer; type: string } | null> {
    const { data, error } = await this.client.storage.from('photos').download(path);
    if (error) {
      const e = classifyStorage(error);
      if (e.code === 'not_found') return null;
      throw e;
    }
    return { bytes: await data.arrayBuffer(), type: data.type };
  }

  async deletePhoto(path: string): Promise<void> {
    // remove() succeeds for paths that don't exist
    const { error } = await this.client.storage.from('photos').remove([path]);
    if (error) throw classifyStorage(error);
  }
}

interface StorageErrorLike {
  message: string;
  status?: number;
  statusCode?: string;
  code?: string;
}

/** Storage errors carry an HTTP status (and a service code) rather than a Postgres code. */
export function classifyStorage(error: StorageErrorLike): RemoteError {
  const status = error.status ?? Number(error.statusCode ?? 0);
  const code = error.code ?? '';
  if (status === 404 || code === 'NoSuchKey' || /not.?found/i.test(error.message))
    return new RemoteError('row', error.message, 'not_found');
  if (!status && /failed to fetch|network|load failed/i.test(error.message))
    return new RemoteError('network', 'You appear to be offline.', code);
  if (status === 401 || code === 'InvalidJWT') return new RemoteError('auth', 'Your session has expired. Sign in again to sync.', code);
  if (status === 403 || status === 400 || status === 413 || status === 415) return new RemoteError('row', error.message, code);
  return new RemoteError('server', error.message || `Storage error (${status})`, code);
}
