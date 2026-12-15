import { describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { SillageDB } from '../../src/db/db';

describe('database upgrades', () => {
  it('v1 → v2 keeps existing fragrances and gives them empty photo fields', async () => {
    const name = `upgrade-${crypto.randomUUID()}`;
    // the schema as the first release created it
    const v1 = new Dexie(name);
    v1.version(1).stores({
      fragrances: 'id, dirty, updated_at',
      holdings: 'id, fragrance_id, dirty',
      wears: 'id, fragrance_id, worn_on, dirty',
      relations: 'id, from_id, to_id, dirty',
      suggestions: '++id, fragrance_id, at',
      meta: 'key',
    });
    await v1.table('fragrances').add({ id: 'f1', name: 'Old', house: 'H', dirty: 0, updated_at: '2026-01-01T00:00:00.000Z' });
    v1.close();

    const db = new SillageDB(name);
    const f = await db.fragrances.get('f1');
    expect(f).toMatchObject({ name: 'Old', photo_id: null, photo_credit: null, photo_source: null, dirty: 0 });
    expect(await db.photos.count()).toBe(0);
    db.close();
  });
});
