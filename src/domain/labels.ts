import type {
  AcquiredHow,
  Concentration,
  Family,
  FragranceStatus,
  HoldingFormat,
  Occasion,
  RelationKind,
  ReleasedHow,
  Season,
} from './types';
import type { DayPart } from './dates';

export const CONCENTRATION_LABEL: Record<Concentration, string> = {
  extrait: 'Extrait',
  parfum: 'Parfum',
  edp: 'Eau de parfum',
  edt: 'Eau de toilette',
  edc: 'Eau de cologne',
  oil: 'Perfume oil',
  other: 'Other',
};

export const CONCENTRATION_SHORT: Record<Concentration, string> = {
  extrait: 'Extrait',
  parfum: 'Parfum',
  edp: 'EDP',
  edt: 'EDT',
  edc: 'EDC',
  oil: 'Oil',
  other: '',
};

export const FAMILY_LABEL: Record<Family, string> = {
  floral: 'Floral',
  amber: 'Amber',
  woody: 'Woody',
  fresh: 'Fresh',
  citrus: 'Citrus',
  aromatic: 'Aromatic',
  chypre: 'Chypre',
  gourmand: 'Gourmand',
  leather: 'Leather',
  aquatic: 'Aquatic',
  green: 'Green',
  spicy: 'Spicy',
  musky: 'Musky',
  fruity: 'Fruity',
};

/** Each family gets a colour drawn from its materials; used for the bottle glyph. */
export const FAMILY_COLOR: Record<Family | 'none', string> = {
  floral: '#d9718f',
  amber: '#c27a2c',
  woody: '#8a5a3b',
  fresh: '#5fb3c9',
  citrus: '#e3b52b',
  aromatic: '#7c8f5a',
  chypre: '#5e6b3f',
  gourmand: '#a5603f',
  leather: '#5a3a2c',
  aquatic: '#3a86b8',
  green: '#4f9a5b',
  spicy: '#b5452f',
  musky: '#b9a3a8',
  fruity: '#d0486a',
  none: '#9a8b90',
};

export const DAY_PART_LABEL: Record<DayPart, string> = { day: 'Daytime', night: 'Night' };

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

export const OCCASION_LABEL: Record<Occasion, string> = {
  daily: 'Everyday',
  work: 'Work',
  evening: 'Evening',
  date: 'Date',
  formal: 'Formal',
  casual: 'Casual',
  sport: 'Sport',
};

export const FORMAT_LABEL: Record<HoldingFormat, string> = {
  bottle: 'Full bottle',
  travel: 'Travel size',
  decant: 'Decant',
  sample: 'Sample',
};

export const ACQUIRED_LABEL: Record<AcquiredHow, string> = {
  bought: 'Bought',
  gift: 'Gift',
  swap: 'Swap',
  free_sample: 'Free sample',
  other: 'Other',
};

export const RELEASED_LABEL: Record<ReleasedHow, string> = {
  finished: 'Finished',
  sold: 'Sold',
  gifted: 'Gave away',
  swapped: 'Swapped away',
  lost: 'Lost or broken',
  other: 'Other',
};

export const STATUS_LABEL: Record<FragranceStatus, string> = {
  collection: 'In collection',
  previously_owned: 'Previously owned',
  wishlist: 'Wishlist',
  untracked: 'Not owned',
};

/** How a relation reads from each side. Symmetric kinds read the same both ways. */
export const RELATION_LABEL: Record<RelationKind, { forward: string; inverse: string; symmetric: boolean }> = {
  similar: { forward: 'Similar to', inverse: 'Similar to', symmetric: true },
  layers_with: { forward: 'Layers well with', inverse: 'Layers well with', symmetric: true },
  flanker_of: { forward: 'Flanker of', inverse: 'Has flanker', symmetric: false },
  dupe_of: { forward: 'Dupe of', inverse: 'Has dupe', symmetric: false },
  inspired_by: { forward: 'Inspired by', inverse: 'Inspired', symmetric: false },
};
