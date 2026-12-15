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
}
