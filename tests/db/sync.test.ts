import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { SillageDB } from '../../src/db/db';
import { Repo } from '../../src/db/repo';
import { syncOnce } from '../../src/sync/engine';
import { PgRemote, asUser, pool } from './pgRemote';
import type { FragranceInput } from '../../src/domain/validation';

let p: pg.Pool;
let user: string;

const input = (name: string, extra: Partial<FragranceInput> = {}): FragranceInput => ({
  name,
  house: 'Maison Test',
  concentration: 'edp',
  family: 'woody',
  notes_top: ['bergamot'],
  notes_heart: ['iris'],
  notes_base: ['vetiver'],
  seasons: ['autumn'],
  occasions: ['work'],
  rating: 4,
  wishlist: false,
  personal_notes: '',
  release_year: 2019,
  ...extra,
});

/** A device: its own IndexedDB, its own repo with a controllable clock. */
function device(name: string) {
  let clock = Date.parse('2026-12-01T10:00:00Z');
  const db = new SillageDB(`${name}-${randomUUID()}`);
  const repo = new Repo(db, () => new Date(clock));
  repo.userId = user;
  const remote = new PgRemote(p, user);
  return {
    db,
    repo,
    remote,
    tick: (ms = 1000) => {
      clock += ms;
    },
    sync: () => syncOnce(db, remote, user),
  };
}

beforeAll(async () => {
  p = pool();
});
beforeEach(async () => {
  user = randomUUID();
  await p.query('insert into auth.users (id) values ($1)', [user]);
});
afterAll(async () => {
  await p.end();
});

describe('sync between two devices through Postgres + RLS', () => {
  it('moves a fragrance with its holding, wear and relation to a second device', async () => {
    const d1 = device('d1');
    const d2 = device('d2');
    const a = await d1.repo.createFragrance(input('Alpha'), {
      format: 'bottle',
      size_ml: 100,
      acquired_on: '2025-03-01',
      acquired_how: 'bought',
      price: 120.5,
      currency: 'EUR',
      source: 'Boutique',
      released_on: null,
      released_how: null,
      notes: '',
    });
    const b = await d1.repo.createFragrance(input('Beta'));
    await d1.repo.logWear({ fragrance_id: a, worn_on: '2026-11-30', occasion: 'work', rating: 5, note: 'Great' });
    await d1.repo.addRelation({ from_id: a, to_id: b, kind: 'similar', note: '' });

    const r1 = await d1.sync();
    expect(r1).toMatchObject({ pushed: 5, rejected: 0 });
    expect(await d1.repo.pendingCount()).toBe(0);

    await d2.sync();
    const f = await d2.db.fragrances.get(a);
    expect(f).toMatchObject({ name: 'Alpha', notes_base: ['vetiver'], rating: 4, dirty: 0 });
    const h = await d2.db.holdings.where('fragrance_id').equals(a).first();
    expect(h).toMatchObject({ price: 120.5, size_ml: 100, acquired_on: '2025-03-01', currency: 'EUR' });
    expect(await d2.db.wears.where('fragrance_id').equals(a).first()).toMatchObject({ worn_on: '2026-11-30', rating: 5 });
    expect(await d2.db.relations.count()).toBe(1);
  });

  it('resolves concurrent offline edits by the later edit, on both devices', async () => {
    const d1 = device('d1');
    const d2 = device('d2');
    const id = await d1.repo.createFragrance(input('Original'));
    await d1.sync();
    await d2.sync();

    d1.tick(1000);
    await d1.repo.updateFragrance(id, input('Edited on phone'));
    d2.tick(5000); // later
    await d2.repo.updateFragrance(id, input('Edited on laptop'));

    // The later edit syncs first, then the earlier one arrives: the server must keep the later.
    await d2.sync();
    await d1.sync();
    await d2.sync();

    expect((await d1.db.fragrances.get(id))?.name).toBe('Edited on laptop');
    expect((await d2.db.fragrances.get(id))?.name).toBe('Edited on laptop');
    const server = await asUser(p, user, (c) => c.query('select name from public.fragrances where id = $1', [id]));
    expect(server.rows[0].name).toBe('Edited on laptop');
    expect(await d1.repo.pendingCount()).toBe(0);
  });

  it('propagates deletes (tombstones) including the cascade to wears', async () => {
    const d1 = device('d1');
    const d2 = device('d2');
    const id = await d1.repo.createFragrance(input('Doomed'));
    await d1.repo.logWear({ fragrance_id: id, worn_on: '2026-11-01', occasion: null, rating: null, note: '' });
    await d1.sync();
    await d2.sync();
    d1.tick();
    await d1.repo.deleteFragrance(id);
    await d1.sync();
    await d2.sync();
    expect((await d2.db.fragrances.get(id))?.deleted_at).not.toBeNull();
    expect((await d2.db.wears.where('fragrance_id').equals(id).first())?.deleted_at).not.toBeNull();
  });

  it('creates the same relation on two offline devices without a duplicate', async () => {
    const d1 = device('d1');
    const d2 = device('d2');
    const a = await d1.repo.createFragrance(input('A'));
    const b = await d1.repo.createFragrance(input('B'));
    await d1.sync();
    await d2.sync();
    await d1.repo.addRelation({ from_id: a, to_id: b, kind: 'layers_with', note: '' });
    d2.tick(10);
    await d2.repo.addRelation({ from_id: b, to_id: a, kind: 'layers_with', note: 'both ways' });
    await d1.sync();
    await d2.sync();
    await d1.sync();
    const rows = await asUser(p, user, (c) => c.query('select note from public.relations'));
    expect(rows.rows).toEqual([{ note: 'both ways' }]);
    expect(await d1.db.relations.count()).toBe(1);
  });

  it('isolates a row the server rejects and still syncs the rest', async () => {
    const d1 = device('d1');
    const good = await d1.repo.createFragrance(input('Good'));
    const bad = await d1.repo.createFragrance(input('Bad'));
    // Corrupt one row behind the validator's back, as an old app version might.
    await d1.db.fragrances.update(bad, { concentration: 'perfume' as never });
    const r = await d1.sync();
    expect(r.rejected).toBe(1);
    expect((await d1.db.fragrances.get(good))?.dirty).toBe(0);
    const badRow = await d1.db.fragrances.get(bad);
    expect(badRow?.dirty).toBe(1);
    expect(badRow?.sync_error).toMatch(/check constraint/);
  });

  it('keeps changes queued while offline and sends them on reconnect', async () => {
    const d1 = device('d1');
    d1.remote.offline = true;
    const id = await d1.repo.createFragrance(input('Offline'));
    await expect(d1.sync()).rejects.toMatchObject({ kind: 'network' });
    expect((await d1.db.fragrances.get(id))?.dirty).toBe(1);
    d1.remote.offline = false;
    await d1.sync();
    expect((await d1.db.fragrances.get(id))?.dirty).toBe(0);
  });

  it('does not lose an edit made while a push is in flight', async () => {
    const d1 = device('d1');
    const id = await d1.repo.createFragrance(input('First'));
    const realPush = d1.remote.push.bind(d1.remote);
    d1.remote.push = async (table, rows) => {
      await realPush(table, rows);
      // the user edits the same row before the response is processed
      d1.tick();
      await d1.repo.updateFragrance(id, input('Second'));
    };
    await d1.sync();
    expect((await d1.db.fragrances.get(id))?.dirty).toBe(1);
    d1.remote.push = realPush;
    await d1.sync();
    const server = await asUser(p, user, (c) => c.query('select name from public.fragrances where id = $1', [id]));
    expect(server.rows[0].name).toBe('Second');
  });

  it('claims guest data on sign-in and uploads it', async () => {
    const db = new SillageDB(`guest-${randomUUID()}`);
    const guest = new Repo(db);
    const id = await guest.createFragrance(input('Before sign-in'));
    expect((await db.fragrances.get(id))?.user_id).toBeNull();
    const { claimed } = await guest.claimForUser(user);
    expect(claimed).toBe(1);
    await syncOnce(db, new PgRemote(p, user), user);
    const server = await asUser(p, user, (c) => c.query('select name from public.fragrances'));
    expect(server.rows).toEqual([{ name: 'Before sign-in' }]);
  });
});
