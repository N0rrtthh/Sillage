import pg from 'pg';
import type { SyncedTable } from '../../src/domain/types';
import { RemoteError, type RemoteRow, type RemoteStore } from '../../src/sync/remote';

// Keep DATE columns as 'YYYY-MM-DD' strings, as PostgREST returns them.
pg.types.setTypeParser(1082, (v: string) => v);

export function pool(): pg.Pool {
  return new pg.Pool({ connectionString: process.env.PGTEST_URL, max: 4 });
}

export function toRemoteError(e: unknown): RemoteError {
  const err = e as { code?: string; message?: string };
  const code = err.code ?? '';
  if (code.startsWith('22') || code.startsWith('23') || code === '42501') return new RemoteError('row', err.message ?? 'rejected', code);
  return new RemoteError('server', err.message ?? String(e), code);
}

/** Runs `fn` exactly as Supabase would for a signed-in user: role authenticated, JWT claims set, RLS on. */
export async function asUser<T>(p: pg.Pool, userId: string | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await p.connect();
  try {
    await c.query('begin');
    await c.query(userId ? 'set local role authenticated' : 'set local role anon');
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      userId ? JSON.stringify({ sub: userId, role: 'authenticated' }) : '',
    ]);
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}

/** The same contract as SupabaseRemote, backed by a real Postgres with the real migration and RLS. */
export class PgRemote implements RemoteStore {
  /** Set to simulate losing the connection. */
  offline = false;
  constructor(
    private p: pg.Pool,
    private userId: string,
  ) {}

  async pull(table: SyncedTable, after: number, limit: number): Promise<RemoteRow[]> {
    if (this.offline) throw new RemoteError('network', 'offline');
    try {
      return await asUser(this.p, this.userId, async (c) => {
        const r = await c.query(`select * from public.${table} where sync_seq > $1 order by sync_seq limit $2`, [after, limit]);
        return r.rows as RemoteRow[];
      });
    } catch (e) {
      throw toRemoteError(e);
    }
  }

  async push(table: SyncedTable, rows: Record<string, unknown>[]): Promise<void> {
    if (this.offline) throw new RemoteError('network', 'offline');
    if (rows.length === 0) return;
    const cols = Object.keys(rows[0]!);
    const params: unknown[] = [];
    const values = rows.map(
      (row) =>
        `(${cols
          .map((col) => {
            params.push(row[col]);
            return `$${params.length}`;
          })
          .join(', ')})`,
    );
    const updates = cols.filter((c) => c !== 'user_id' && c !== 'id').map((c) => `${c} = excluded.${c}`);
    const sql = `insert into public.${table} (${cols.join(', ')}) values ${values.join(', ')}
      on conflict (user_id, id) do update set ${updates.join(', ')}`;
    try {
      await asUser(this.p, this.userId, (c) => c.query(sql, params));
    } catch (e) {
      throw toRemoteError(e);
    }
  }

  // ---- photos, through storage.objects with the migration's RLS policies ----

  async putPhoto(path: string, bytes: ArrayBuffer, type: string): Promise<void> {
    if (this.offline) throw new RemoteError('network', 'offline');
    // what the Storage API enforces from the bucket's settings before touching the table
    const b = await this.p.query('select file_size_limit, allowed_mime_types from storage.buckets where id = $1', ['photos']);
    const bucket = b.rows[0] as { file_size_limit: string | null; allowed_mime_types: string[] | null } | undefined;
    if (!bucket) throw new RemoteError('row', 'Bucket not found');
    if (bucket.file_size_limit && bytes.byteLength > Number(bucket.file_size_limit)) throw new RemoteError('row', 'Payload too large');
    if (bucket.allowed_mime_types && !bucket.allowed_mime_types.includes(type)) throw new RemoteError('row', 'Invalid mime type');
    try {
      await asUser(this.p, this.userId, (c) =>
        c.query(
          `insert into storage.objects (bucket_id, name, metadata, stub_bytes) values ('photos', $1, $2, $3)
           on conflict (bucket_id, name) do update set metadata = excluded.metadata, stub_bytes = excluded.stub_bytes, updated_at = now()`,
          [path, { mimetype: type, size: bytes.byteLength }, Buffer.from(bytes)],
        ),
      );
    } catch (e) {
      throw toRemoteError(e);
    }
  }

  async getPhoto(path: string): Promise<{ bytes: ArrayBuffer; type: string } | null> {
    if (this.offline) throw new RemoteError('network', 'offline');
    try {
      const r = await asUser(this.p, this.userId, (c) =>
        c.query(`select metadata, stub_bytes from storage.objects where bucket_id = 'photos' and name = $1`, [path]),
      );
      const row = r.rows[0] as { metadata: { mimetype: string }; stub_bytes: Buffer } | undefined;
      if (!row) return null;
      const bytes = row.stub_bytes.buffer.slice(
        row.stub_bytes.byteOffset,
        row.stub_bytes.byteOffset + row.stub_bytes.byteLength,
      ) as ArrayBuffer;
      return { bytes, type: row.metadata.mimetype };
    } catch (e) {
      throw toRemoteError(e);
    }
  }

  async deletePhoto(path: string): Promise<void> {
    if (this.offline) throw new RemoteError('network', 'offline');
    try {
      await asUser(this.p, this.userId, (c) => c.query(`delete from storage.objects where bucket_id = 'photos' and name = $1`, [path]));
    } catch (e) {
      throw toRemoteError(e);
    }
  }
}
