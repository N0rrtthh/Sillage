import { describe, expect, it } from 'vitest';
import { SillageDB } from '../../src/db/db';
import { Repo } from '../../src/db/repo';
import type { FragranceInput } from '../../src/domain/validation';

const input = (name: string): FragranceInput => ({
  name,
  house: 'House',
  concentration: 'edt',
  family: 'fresh',
  notes_top: [],
  notes_heart: [],
  notes_base: [],
  seasons: [],
  occasions: [],
  rating: null,
  wishlist: false,
  personal_notes: '',
  release_year: null,
});

const fresh = () => new Repo(new SillageDB(`t-${crypto.randomUUID()}`));

describe('repo', () => {
  it('marks every write dirty and counts pending changes', async () => {
    const r = fresh();
    const id = await r.createFragrance(input('A'));
    expect(await r.pendingCount()).toBe(1);
    await r.db.fragrances.update(id, { dirty: 0 });
    await r.setRating(id, 4);
    expect((await r.db.fragrances.get(id))?.dirty).toBe(1);
  });

  it('rejects invalid input before writing', async () => {
    const r = fresh();
    await expect(r.createFragrance({ ...input(''), house: '' })).rejects.toThrow();
    expect(await r.db.fragrances.count()).toBe(0);
  });

  it('deletes a fragrance with its holdings, wears and relations, and undo restores exactly those', async () => {
    const r = fresh();
    const a = await r.createFragrance(input('A'), {
      format: 'bottle',
      size_ml: 50,
      acquired_on: null,
      acquired_how: 'bought',
      price: null,
      currency: null,
      source: '',
      released_on: null,
      released_how: null,
      notes: '',
    });
    const b = await r.createFragrance(input('B'));
    await r.logWear({ fragrance_id: a, worn_on: '2026-12-01', occasion: null, rating: null, note: '' });
    const oldWear = await r.logWear({ fragrance_id: a, worn_on: '2026-11-01', occasion: null, rating: null, note: '' });
    await r.deleteWear(oldWear); // deleted earlier: must stay deleted after undo
    await r.addRelation({ from_id: a, to_id: b, kind: 'dupe_of', note: '' });

    const token = await r.deleteFragrance(a);
    expect(token.rows.map((x) => x.table).sort()).toEqual(['fragrances', 'holdings', 'relations', 'wears']);
    expect((await r.db.relations.toArray())[0]?.deleted_at).not.toBeNull();

    await r.undo(token);
    expect((await r.db.fragrances.get(a))?.deleted_at).toBeNull();
    expect((await r.db.relations.toArray())[0]?.deleted_at).toBeNull();
    expect((await r.db.wears.get(oldWear))?.deleted_at).not.toBeNull();
  });

  it('revives a deleted relation instead of duplicating it', async () => {
    const r = fresh();
    const a = await r.createFragrance(input('A'));
    const b = await r.createFragrance(input('B'));
    const id1 = await r.addRelation({ from_id: a, to_id: b, kind: 'similar', note: '' });
    await r.deleteRelation(id1);
    const id2 = await r.addRelation({ from_id: b, to_id: a, kind: 'similar', note: 'again' });
    expect(id2).toBe(id1);
    expect(await r.db.relations.count()).toBe(1);
    expect((await r.db.relations.get(id1))?.deleted_at).toBeNull();
  });

  it('refuses a relation to itself', async () => {
    const r = fresh();
    const a = await r.createFragrance(input('A'));
    await expect(r.addRelation({ from_id: a, to_id: a, kind: 'similar', note: '' })).rejects.toThrow();
  });

  it('closes and reopens a holding with validation', async () => {
    const r = fresh();
    const a = await r.createFragrance(input('A'));
    const h = await r.addHolding(a, {
      format: 'decant',
      size_ml: 10,
      acquired_on: '2026-03-01',
      acquired_how: 'swap',
      price: null,
      currency: null,
      source: '',
      released_on: null,
      released_how: null,
      notes: '',
    });
    await expect(r.closeHolding(h, '2026-01-01', 'finished')).rejects.toThrow();
    await r.closeHolding(h, '2026-06-01', 'finished');
    expect(await r.db.holdings.get(h)).toMatchObject({ released_on: '2026-06-01', released_how: 'finished' });
    await r.reopenHolding(h);
    expect(await r.db.holdings.get(h)).toMatchObject({ released_on: null, released_how: null });
  });

  it('exports and re-imports with fresh ids, keeping links intact', async () => {
    const r = fresh();
    const a = await r.createFragrance(input('A'));
    const b = await r.createFragrance(input('B'));
    await r.logWear({ fragrance_id: a, worn_on: '2026-12-01', occasion: 'work', rating: 4, note: 'x' });
    await r.addRelation({ from_id: a, to_id: b, kind: 'flanker_of', note: '' });
    const file = JSON.parse(JSON.stringify(await r.exportAll()));

    const other = fresh();
    const counts = await other.importFile(file);
    expect(counts).toEqual({ fragrances: 2, holdings: 0, wears: 1, relations: 1, photos: 0 });
    const imported = await other.db.fragrances.toArray();
    expect(imported.map((f) => f.id)).not.toContain(a);
    const rel = (await other.db.relations.toArray())[0]!;
    const byId = new Map(imported.map((f) => [f.id, f.name]));
    expect([byId.get(rel.from_id), byId.get(rel.to_id)]).toEqual(['A', 'B']);
    // Importing twice doubles, never collides
    await other.importFile(file);
    expect(await other.db.fragrances.count()).toBe(4);
  });

  it('rejects a malformed import without writing anything', async () => {
    const r = fresh();
    await expect(r.importFile({ app: 'sillage', version: 1, fragrances: [{ id: 'nope' }] })).rejects.toThrow();
    expect(await r.db.fragrances.count()).toBe(0);
  });

  it('wipe clears data but keeps preferences', async () => {
    const r = fresh();
    await r.createFragrance(input('A'));
    await r.db.meta.put({ key: 'pref:hemisphere', value: 'south' });
    await r.db.meta.put({ key: 'cursor:fragrances', value: 9 });
    await r.wipe();
    expect(await r.db.fragrances.count()).toBe(0);
    expect(await r.db.meta.get('pref:hemisphere')).toBeTruthy();
    expect(await r.db.meta.get('cursor:fragrances')).toBeUndefined();
  });

  describe('photos', () => {
    const bytes = (...b: number[]) => new Uint8Array(b).buffer;

    it('sets, replaces and removes a photo, queueing uploaded ones for deletion', async () => {
      const r = fresh();
      const id = await r.createFragrance(input('A'));
      const p1 = await r.setPhoto(
        id,
        bytes(1, 2),
        'image/webp',
        'Open Beauty Facts contributors, CC BY-SA 3.0',
        'https://www.fragrantica.com/perfume/Hermes/Terre-d-Hermes-17.html',
      );
      let f = (await r.db.fragrances.get(id))!;
      expect(f).toMatchObject({ photo_id: p1, photo_credit: 'Open Beauty Facts contributors, CC BY-SA 3.0', dirty: 1 });
      expect(await r.pendingCount()).toBe(2); // the row and the file

      await r.db.photos.update(p1, { uploaded: 1 }); // as if synced
      const p2 = await r.setPhoto(id, bytes(3), 'image/png');
      f = (await r.db.fragrances.get(id))!;
      expect(f.photo_id).toBe(p2);
      expect(f.photo_credit).toBeNull(); // a photo of your own has no credit
      expect(await r.db.photos.get(p1)).toBeUndefined();
      expect((await r.db.meta.get('photos:trash'))?.value).toEqual([p1]);

      await r.removePhoto(id);
      expect((await r.db.fragrances.get(id))!.photo_id).toBeNull();
      expect(await r.db.photos.count()).toBe(0);
      expect((await r.db.meta.get('photos:trash'))?.value).toEqual([p1]); // p2 was never uploaded
    });

    it('validates photos', async () => {
      const r = fresh();
      const id = await r.createFragrance(input('A'));
      await expect(r.setPhoto(id, bytes(1), 'image/gif' as never)).rejects.toThrow(/format/);
      await expect(r.setPhoto(id, new ArrayBuffer(0), 'image/webp')).rejects.toThrow(/too large/);
      await expect(r.setPhoto(id, new ArrayBuffer(3 * 1024 * 1024 + 1), 'image/webp')).rejects.toThrow(/too large/);
      await expect(r.setPhoto(id, bytes(1), 'image/webp', null, 'http://insecure.example')).rejects.toThrow(/https/);
      await expect(r.setPhoto(crypto.randomUUID(), bytes(1), 'image/webp')).rejects.toThrow(/no longer exists/);
      expect(await r.db.photos.count()).toBe(0); // nothing half-written
    });

    it('carries photos through export and import', async () => {
      const r = fresh();
      const a = await r.createFragrance(input('A'));
      await r.createFragrance(input('B'));
      await r.setPhoto(a, bytes(10, 20, 30), 'image/webp', 'Fragrantica, via your perfume database', null);
      const file = JSON.parse(JSON.stringify(await r.exportAll()));
      expect(file.photos).toHaveLength(1);

      const other = fresh();
      const counts = await other.importFile(file);
      expect(counts.photos).toBe(1);
      const fa = (await other.db.fragrances.toArray()).find((f) => f.name === 'A')!;
      const fb = (await other.db.fragrances.toArray()).find((f) => f.name === 'B')!;
      expect(fb.photo_id).toBeNull();
      expect(fa.photo_credit).toBe('Fragrantica, via your perfume database');
      const photo = (await other.db.photos.get(fa.photo_id!))!;
      expect(new Uint8Array(photo.bytes)).toEqual(new Uint8Array([10, 20, 30]));
      expect(photo).toMatchObject({ fragrance_id: fa.id, uploaded: 0 });
    });

    it('imports older backups that have no photos', async () => {
      const r = fresh();
      await r.createFragrance(input('A'));
      const file = JSON.parse(JSON.stringify(await r.exportAll()));
      delete file.photos;
      const counts = await fresh().importFile(file);
      expect(counts).toMatchObject({ fragrances: 1, photos: 0 });
    });

    it('wipe removes photos too', async () => {
      const r = fresh();
      const id = await r.createFragrance(input('A'));
      await r.setPhoto(id, bytes(1), 'image/webp');
      await r.wipe();
      expect(await r.db.photos.count()).toBe(0);
    });
  });
});
