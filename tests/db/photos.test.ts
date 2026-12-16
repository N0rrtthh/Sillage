import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { SillageDB } from '../../src/db/db';
import { Repo } from '../../src/db/repo';
import { photoPath, syncOnce } from '../../src/sync/engine';
import { RemoteError } from '../../src/sync/remote';
import { PgRemote, asUser, pool } from './pgRemote';

let p: pg.Pool;
let user: string;

const input = {
  name: 'Sospiro Vibrato',
  house: 'Sospiro',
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

const bytes = (...b: number[]) => new Uint8Array(b).buffer;

function device(name: string, as = user) {
  let clock = Date.parse('2026-12-01T10:00:00Z');
  const db = new SillageDB(`${name}-${randomUUID()}`);
  const repo = new Repo(db, () => new Date(clock));
  repo.userId = as;
  const remote = new PgRemote(p, as);
  return { db, repo, remote, tick: (ms = 1000) => void (clock += ms), sync: () => syncOnce(db, remote, as) };
}

async function objectNames(owner: string): Promise<string[]> {
  const r = await p.query(`select name from storage.objects where bucket_id = 'photos' and name like $1 order by name`, [`${owner}/%`]);
  return r.rows.map((x: { name: string }) => x.name);
}

beforeAll(() => {
  p = pool();
});
beforeEach(async () => {
  user = randomUUID();
  await p.query('insert into auth.users (id) values ($1)', [user]);
});
afterAll(async () => {
  await p.end();
});

describe('photos: storage bucket, policies and sync', () => {
  it('the migration creates a private bucket limited to images under 3 MB', async () => {
    const r = await p.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'photos'`);
    expect(r.rows[0]).toEqual({ public: false, file_size_limit: '3145728', allowed_mime_types: ['image/webp', 'image/png', 'image/jpeg'] });
  });

  it('moves a photo to a second device, and replacing it removes the old file everywhere', async () => {
    const a = device('a');
    const b = device('b');
    const id = await a.repo.createFragrance(input);
    const first = await a.repo.setPhoto(
      id,
      bytes(1, 2, 3),
      'image/webp',
      'Open Beauty Facts contributors, CC BY-SA 3.0',
      'https://www.fragrantica.com/perfume/Hermes/Terre-d-Hermes-17.html',
    );
    const up = await a.sync();
    expect(up.photosUp).toBe(1);
    expect(await objectNames(user)).toEqual([photoPath(user, first)]);

    const down = await b.sync();
    expect(down.photosDown).toBe(1);
    const got = await b.db.photos.get(first);
    expect(new Uint8Array(got!.bytes)).toEqual(new Uint8Array([1, 2, 3]));
    expect(got!.type).toBe('image/webp');
    const fb = await b.db.fragrances.get(id);
    expect(fb!.photo_credit).toBe('Open Beauty Facts contributors, CC BY-SA 3.0');

    a.tick();
    const second = await a.repo.setPhoto(id, bytes(9, 9), 'image/png');
    await a.sync();
    expect(await objectNames(user)).toEqual([photoPath(user, second)]);

    await b.sync();
    expect(await b.db.photos.get(first)).toBeUndefined();
    expect(new Uint8Array((await b.db.photos.get(second))!.bytes)).toEqual(new Uint8Array([9, 9]));
  });

  it('removing a photo deletes the file and clears it on other devices', async () => {
    const a = device('a');
    const b = device('b');
    const id = await a.repo.createFragrance(input);
    const photo = await a.repo.setPhoto(id, bytes(5), 'image/webp');
    await a.sync();
    await b.sync();
    a.tick();
    await a.repo.removePhoto(id);
    await a.sync();
    expect(await objectNames(user)).toEqual([]);
    await b.sync();
    expect((await b.db.fragrances.get(id))!.photo_id).toBeNull();
    expect(await b.db.photos.get(photo)).toBeUndefined();
  });

  it('a photo replaced before it was ever uploaded is never uploaded', async () => {
    const a = device('a');
    const id = await a.repo.createFragrance(input);
    await a.repo.setPhoto(id, bytes(1), 'image/webp');
    const keep = await a.repo.setPhoto(id, bytes(2), 'image/webp');
    const r = await a.sync();
    expect(r.photosUp).toBe(1);
    expect(await objectNames(user)).toEqual([photoPath(user, keep)]);
  });

  it('a device that syncs before the file arrives picks it up on a later sync', async () => {
    const a = device('a');
    const b = device('b');
    const id = await a.repo.createFragrance(input);
    const photo = await a.repo.setPhoto(id, bytes(7), 'image/webp');
    await a.sync();
    await p.query(`delete from storage.objects where name = $1`, [photoPath(user, photo)]); // as if still uploading
    const first = await b.sync();
    expect(first.photosDown).toBe(0);
    expect((await b.db.fragrances.get(id))!.photo_id).toBe(photo);
    await a.remote.putPhoto(photoPath(user, photo), bytes(7), 'image/webp');
    const second = await b.sync();
    expect(second.photosDown).toBe(1);
  });

  it("RLS: nobody can read, write or delete another user's photos", async () => {
    const other = randomUUID();
    await p.query('insert into auth.users (id) values ($1)', [other]);
    const mine = new PgRemote(p, user);
    const theirs = new PgRemote(p, other);
    await mine.putPhoto(`${user}/x`, bytes(1), 'image/webp');

    expect(await theirs.getPhoto(`${user}/x`)).toBeNull(); // invisible, as if it didn't exist
    await expect(theirs.putPhoto(`${user}/y`, bytes(1), 'image/webp')).rejects.toMatchObject({ kind: 'row' });
    await theirs.deletePhoto(`${user}/x`); // silently affects nothing
    expect(await objectNames(user)).toEqual([`${user}/x`]);
    // overwriting through upsert is blocked too
    await expect(theirs.putPhoto(`${user}/x`, bytes(2), 'image/webp')).rejects.toBeInstanceOf(RemoteError);
    expect(new Uint8Array((await mine.getPhoto(`${user}/x`))!.bytes)).toEqual(new Uint8Array([1]));
    // and an anonymous visitor sees nothing
    const anon = await asUser(p, null, (c) =>
      c.query(`select count(*)::int as n from storage.objects`).catch(() => ({ rows: [{ n: -1 }] })),
    );
    expect(anon.rows[0].n).not.toBeGreaterThan(0);
  });

  it('the bucket refuses non-images and oversized files, and sync carries on', async () => {
    const mine = new PgRemote(p, user);
    await expect(mine.putPhoto(`${user}/a`, bytes(1), 'text/html')).rejects.toMatchObject({ kind: 'row' });
    await expect(mine.putPhoto(`${user}/b`, new ArrayBuffer(3145729), 'image/webp')).rejects.toMatchObject({ kind: 'row' });

    const a = device('a');
    const id = await a.repo.createFragrance(input);
    const photo = await a.repo.setPhoto(id, bytes(1), 'image/webp');
    await a.db.photos.update(photo, { type: 'text/html' as never }); // a corrupted local row
    const r = await a.sync();
    expect(r.rejected).toBe(1);
    expect(r.pushed).toBe(1); // the fragrance row still went up
    expect((await a.db.photos.get(photo))!.uploaded).toBe(0); // retried next time
  });

  it('check constraints keep photo metadata sane', async () => {
    const id = randomUUID();
    const insert = (source: string) =>
      asUser(p, user, (c) =>
        c.query(`insert into public.fragrances (id, name, house, concentration, photo_source) values ($1, 'A', 'B', 'edp', $2)`, [
          id,
          source,
        ]),
      );
    await expect(insert('http://insecure.example/x.jpg')).rejects.toMatchObject({ code: '23514' });
    await expect(insert('javascript:alert(1)')).rejects.toMatchObject({ code: '23514' });
    await insert('https://fimgs.net/mdimg/perfume/x.jpg');
  });
});
