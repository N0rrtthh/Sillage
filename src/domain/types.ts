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
  /** The current photo (a row in the local `photos` table and, when syncing, a file in Storage). */
  photo_id: string | null;
  /** Attribution for a photo that came from a catalogue, e.g. "Open Beauty Facts contributors, CC BY-SA 3.0". */
  photo_credit: string | null;
  /** Where that photo came from (https), for the credit link. */
  photo_source: string | null;
}

export const PHOTO_TYPES = ['image/webp', 'image/png', 'image/jpeg'] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];
/** Largest photo the app stores or uploads; processed photos are far smaller. */
export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;

/**
 * A photo's bytes. Each new photo gets a new id and is never edited, so devices can't
 * conflict over one; the fragrance row just points at the current id.
 */
export interface Photo {
  id: string;
  fragrance_id: string;
  /** Encoded image (WebP or PNG with transparency, or JPEG). Stored as bytes, not a Blob, for portability. */
  bytes: ArrayBuffer;
  type: PhotoType;
  /** 1 once the file is in cloud storage (or came from there). */
  uploaded: 0 | 1;
  created_at: string;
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
