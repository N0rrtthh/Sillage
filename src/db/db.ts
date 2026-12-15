import Dexie, { type EntityTable } from 'dexie';
import type { Fragrance, Holding, Local, Relation, SuggestionEvent, Wear } from '../domain/types';

export interface MetaRow {
  key: string;
  value: unknown;
}

export class SillageDB extends Dexie {
  fragrances!: EntityTable<Local<Fragrance>, 'id'>;
  holdings!: EntityTable<Local<Holding>, 'id'>;
  wears!: EntityTable<Local<Wear>, 'id'>;
  relations!: EntityTable<Local<Relation>, 'id'>;
  suggestions!: EntityTable<SuggestionEvent, 'id'>;
  meta!: EntityTable<MetaRow, 'key'>;

  constructor(name = 'sillage') {
    super(name);
    this.version(1).stores({
      fragrances: 'id, dirty, updated_at',
      holdings: 'id, fragrance_id, dirty',
      wears: 'id, fragrance_id, worn_on, dirty',
      relations: 'id, from_id, to_id, dirty',
      suggestions: '++id, fragrance_id, at',
      meta: 'key',
    });
  }
}

export const db = new SillageDB();

export async function getMeta<T>(key: string, fallback: T, database: SillageDB = db): Promise<T> {
  const row = await database.meta.get(key);
  return row === undefined ? fallback : (row.value as T);
}

export async function setMeta(key: string, value: unknown, database: SillageDB = db): Promise<void> {
  await database.meta.put({ key, value });
}
