export const CONCENTRATIONS = ['extrait', 'parfum', 'edp', 'edt', 'edc', 'oil', 'other'] as const;
export type Concentration = (typeof CONCENTRATIONS)[number];

export const FAMILIES = [
  'floral',
  'amber',
  'woody',
  'fresh',
  'citrus',
  'aromatic',
  'chypre',
  'gourmand',
  'leather',
  'aquatic',
  'green',
  'spicy',
  'musky',
  'fruity',
] as const;
export type Family = (typeof FAMILIES)[number];

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const OCCASIONS = ['daily', 'work', 'evening', 'date', 'formal', 'casual', 'sport'] as const;
export type Occasion = (typeof OCCASIONS)[number];

export const FORMATS = ['bottle', 'travel', 'decant', 'sample'] as const;
export type HoldingFormat = (typeof FORMATS)[number];

export const ACQUIRED_HOW = ['bought', 'gift', 'swap', 'free_sample', 'other'] as const;
export type AcquiredHow = (typeof ACQUIRED_HOW)[number];

export const RELEASED_HOW = ['finished', 'sold', 'gifted', 'swapped', 'lost', 'other'] as const;
export type ReleasedHow = (typeof RELEASED_HOW)[number];

export const RELATION_KINDS = ['similar', 'layers_with', 'flanker_of', 'dupe_of', 'inspired_by'] as const;
export type RelationKind = (typeof RELATION_KINDS)[number];

/** Columns every synced row carries. `dirty` exists only on the device. */
export interface SyncMeta {
  id: string;
  user_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface LocalMeta {
  /** 1 while the row has local changes not yet accepted by the server. */
  dirty: 0 | 1;
  /** Last server rejection for this row, shown in Settings so it can't fail silently. */
  sync_error?: string | null;
}

export interface Fragrance extends SyncMeta {
  name: string;
  house: string;
  concentration: Concentration;
  family: Family | null;
  notes_top: string[];
  notes_heart: string[];
  notes_base: string[];
  seasons: Season[];
  occasions: Occasion[];
  rating: number | null;
  wishlist: boolean;
  personal_notes: string;
  release_year: number | null;
}

export interface Holding extends SyncMeta {
  fragrance_id: string;
  format: HoldingFormat;
  size_ml: number | null;
  acquired_on: string | null;
  acquired_how: AcquiredHow;
  price: number | null;
  currency: string | null;
  source: string;
  released_on: string | null;
  released_how: ReleasedHow | null;
  notes: string;
}

export interface Wear extends SyncMeta {
  fragrance_id: string;
  worn_on: string;
  occasion: Occasion | null;
  rating: number | null;
  note: string;
}

export interface Relation extends SyncMeta {
  from_id: string;
  to_id: string;
  kind: RelationKind;
  note: string;
}

export type SyncedTable = 'fragrances' | 'holdings' | 'wears' | 'relations';
/** Push order matters: children reference fragrances through foreign keys. */
export const SYNCED_TABLES: readonly SyncedTable[] = ['fragrances', 'holdings', 'wears', 'relations'];

export interface RowByTable {
  fragrances: Fragrance;
  holdings: Holding;
  wears: Wear;
  relations: Relation;
}

export type Local<T> = T & LocalMeta;

export interface SuggestionEvent {
  id?: number;
  fragrance_id: string;
  /** ISO timestamp */
  at: string;
  source: 'today' | 'roulette';
  outcome: 'shown' | 'skipped' | 'worn';
}

export type Hemisphere = 'north' | 'south';

export type FragranceStatus = 'collection' | 'previously_owned' | 'wishlist' | 'untracked';
