import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { asUser, pool } from './pgRemote';

let p: pg.Pool;
const A = randomUUID();
const B = randomUUID();

const frag = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: 'Test',
  house: 'House',
  concentration: 'edp',
  updated_at: new Date().toISOString(),
  ...extra,
});

async function insertFragrance(user: string, row: Record<string, unknown>) {
  const cols = Object.keys(row);
  return asUser(p, user, (c) =>
    c.query(`insert into public.fragrances (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(row)),
  );
}

beforeAll(async () => {
  p = pool();
  await p.query('insert into auth.users (id) values ($1), ($2)', [A, B]);
});
afterAll(async () => {
  await p.end();
});

describe('row-level security', () => {
  it('fills user_id from the session and lets the owner read it back', async () => {
    const id = randomUUID();
    await insertFragrance(A, frag(id));
    const r = await asUser(p, A, (c) => c.query('select user_id from public.fragrances where id = $1', [id]));
    expect(r.rows).toEqual([{ user_id: A }]);
  });

  it('hides one user’s rows from another', async () => {
    const id = randomUUID();
    await insertFragrance(A, frag(id));
    const r = await asUser(p, B, (c) => c.query('select * from public.fragrances where id = $1', [id]));
    expect(r.rowCount).toBe(0);
  });

  it('does not let another user update or delete the row', async () => {
    const id = randomUUID();
    await insertFragrance(A, frag(id, { name: 'Original' }));
    const u = await asUser(p, B, (c) => c.query("update public.fragrances set name = 'Hacked' where id = $1", [id]));
    const d = await asUser(p, B, (c) => c.query('delete from public.fragrances where id = $1', [id]));
    expect(u.rowCount).toBe(0);
    expect(d.rowCount).toBe(0);
    const r = await asUser(p, A, (c) => c.query('select name from public.fragrances where id = $1', [id]));
    expect(r.rows[0].name).toBe('Original');
  });

  it('rejects writing a row on behalf of another user', async () => {
    await expect(insertFragrance(B, frag(randomUUID(), { user_id: A }))).rejects.toMatchObject({ code: '42501' });
  });

  it('rejects a holding that points at another user’s fragrance', async () => {
    const id = randomUUID();
    await insertFragrance(A, frag(id));
    await expect(
      asUser(p, B, (c) =>
        c.query("insert into public.holdings (id, fragrance_id, format, acquired_how) values ($1, $2, 'bottle', 'bought')", [
          randomUUID(),
          id,
        ]),
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('gives the anonymous role no access at all', async () => {
    await expect(asUser(p, null, (c) => c.query('select * from public.fragrances'))).rejects.toMatchObject({ code: '42501' });
  });
});

describe('constraints', () => {
  it('rejects an unknown concentration and an empty name', async () => {
    await expect(insertFragrance(A, frag(randomUUID(), { concentration: 'perfume' }))).rejects.toMatchObject({ code: '23514' });
    await expect(insertFragrance(A, frag(randomUUID(), { name: '   ' }))).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects unknown seasons', async () => {
    await expect(insertFragrance(A, frag(randomUUID(), { seasons: ['monsoon'] }))).rejects.toMatchObject({ code: '23514' });
  });

  it('requires release date and reason together, and not before acquisition', async () => {
    const fid = randomUUID();
    await insertFragrance(A, frag(fid));
    const ins = (released_on: string | null, released_how: string | null) =>
      asUser(p, A, (c) =>
        c.query(
          "insert into public.holdings (id, fragrance_id, format, acquired_how, acquired_on, released_on, released_how) values ($1, $2, 'bottle', 'bought', '2024-05-01', $3, $4)",
          [randomUUID(), fid, released_on, released_how],
        ),
      );
    await expect(ins('2024-06-01', null)).rejects.toMatchObject({ code: '23514' });
    await expect(ins('2024-04-01', 'sold')).rejects.toMatchObject({ code: '23514' });
    await expect(ins('2024-06-01', 'sold')).resolves.toBeTruthy();
  });

  it('stores symmetric relations in canonical order only', async () => {
    const [x, y] = [randomUUID(), randomUUID()].sort();
    await insertFragrance(A, frag(x!));
    await insertFragrance(A, frag(y!));
    const rel = (from: string, to: string) =>
      asUser(p, A, (c) =>
        c.query("insert into public.relations (id, from_id, to_id, kind) values ($1, $2, $3, 'similar')", [randomUUID(), from, to]),
      );
    await expect(rel(y!, x!)).rejects.toMatchObject({ code: '23514' });
    await expect(rel(x!, y!)).resolves.toBeTruthy();
    await expect(rel(x!, x!)).rejects.toMatchObject({ code: '23514' });
  });
});

describe('sync trigger', () => {
  it('keeps the newer row when an older update arrives late (last writer wins)', async () => {
    const id = randomUUID();
    await insertFragrance(A, frag(id, { name: 'Newer', updated_at: '2026-01-02T00:00:00Z' }));
    await asUser(p, A, (c) =>
      c.query("update public.fragrances set name = 'Older', updated_at = '2026-01-01T00:00:00Z' where id = $1", [id]),
    );
    const r = await asUser(p, A, (c) => c.query('select name from public.fragrances where id = $1', [id]));
    expect(r.rows[0].name).toBe('Newer');
  });

  it('assigns a fresh, larger sync_seq on every accepted write', async () => {
    const id = randomUUID();
    await insertFragrance(A, frag(id, { updated_at: '2026-01-01T00:00:00Z' }));
    const seq = async () =>
      Number((await asUser(p, A, (c) => c.query('select sync_seq from public.fragrances where id = $1', [id]))).rows[0].sync_seq);
    const s1 = await seq();
    await asUser(p, A, (c) => c.query("update public.fragrances set name = 'B', updated_at = '2026-01-03T00:00:00Z' where id = $1", [id]));
    const s2 = await seq();
    expect(s2).toBeGreaterThan(s1);
  });

  it('clamps far-future timestamps and keeps created_at immutable', async () => {
    const id = randomUUID();
    await insertFragrance(A, frag(id, { updated_at: '2099-01-01T00:00:00Z', created_at: '2020-01-01T00:00:00Z' }));
    await asUser(p, A, (c) =>
      c.query("update public.fragrances set created_at = '1999-01-01T00:00:00Z', updated_at = now() + interval '1 minute' where id = $1", [
        id,
      ]),
    );
    const r = await asUser(p, A, (c) => c.query('select created_at, updated_at from public.fragrances where id = $1', [id]));
    expect(new Date(r.rows[0].created_at).toISOString()).toBe('2020-01-01T00:00:00.000Z');
    expect(new Date(r.rows[0].updated_at).getFullYear()).toBeLessThan(2099);
  });
});
