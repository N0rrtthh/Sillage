import type { Fragrance, Holding, Wear } from '../../src/domain/types';

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const meta = () => ({
  id: id(),
  user_id: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  deleted_at: null,
});

export function fragrance(over: Partial<Fragrance> = {}): Fragrance {
  return {
    ...meta(),
    name: 'Scent',
    house: 'House',
    concentration: 'edp',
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
    photo_id: null,
    photo_credit: null,
    photo_source: null,
    ...over,
  };
}

export function holding(fragrance_id: string, over: Partial<Holding> = {}): Holding {
  return {
    ...meta(),
    fragrance_id,
    format: 'bottle',
    size_ml: 100,
    acquired_on: '2025-01-01',
    acquired_how: 'bought',
    price: null,
    currency: null,
    source: '',
    released_on: null,
    released_how: null,
    notes: '',
    ...over,
  };
}

export function wear(fragrance_id: string, worn_on: string, over: Partial<Wear> = {}): Wear {
  return { ...meta(), fragrance_id, worn_on, occasion: null, rating: null, note: '', ...over };
}
