import { z } from 'zod';
import { addDays, isIsoDate, localDate } from './dates';
import {
  ACQUIRED_HOW,
  CONCENTRATIONS,
  FAMILIES,
  FORMATS,
  OCCASIONS,
  PHOTO_MAX_BYTES,
  PHOTO_TYPES,
  RELATION_KINDS,
  RELEASED_HOW,
  SEASONS,
} from './types';

const isoDate = z.string().refine(isIsoDate, 'Use a real date');
const noteList = z
  .array(z.string().trim().min(1).max(60, 'Each note is at most 60 characters'))
  .max(40, 'At most 40 notes per layer')
  .transform((list) => {
    // keep the first spelling of each note, ignoring case
    const seen = new Set<string>();
    return list.filter((n) => {
      const k = n.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  });

/** Same limits as the database's check constraints (supabase/migrations). */
export const fragranceInput = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120, 'Name is at most 120 characters'),
  house: z.string().trim().min(1, 'House is required').max(120, 'House is at most 120 characters'),
  concentration: z.enum(CONCENTRATIONS),
  family: z.enum(FAMILIES).nullable(),
  notes_top: noteList,
  notes_heart: noteList,
  notes_base: noteList,
  seasons: z.array(z.enum(SEASONS)).transform((s) => [...new Set(s)]),
  occasions: z.array(z.enum(OCCASIONS)).transform((s) => [...new Set(s)]),
  rating: z.number().int().min(1).max(5).nullable(),
  wishlist: z.boolean(),
  personal_notes: z.string().max(4000, 'Notes are at most 4000 characters'),
  release_year: z
    .number({ error: 'Year must be a number' })
    .int('Year must be a whole number')
    .min(1700, 'Year looks too early')
    .max(2100, 'Year looks too late')
    .nullable(),
});
export type FragranceInput = z.output<typeof fragranceInput>;

export const holdingInput = z
  .object({
    format: z.enum(FORMATS),
    size_ml: z.number({ error: 'Size must be a number' }).positive('Size must be above 0').max(5000, 'Size looks too large').nullable(),
    acquired_on: isoDate.nullable(),
    acquired_how: z.enum(ACQUIRED_HOW),
    price: z.number({ error: 'Price must be a number' }).min(0, 'Price cannot be negative').max(1_000_000).nullable(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code such as EUR')
      .nullable(),
    source: z.string().trim().max(200, 'At most 200 characters'),
    released_on: isoDate.nullable(),
    released_how: z.enum(RELEASED_HOW).nullable(),
    notes: z.string().max(2000, 'At most 2000 characters'),
  })
  .superRefine((h, ctx) => {
    if ((h.released_on === null) !== (h.released_how === null)) {
      ctx.addIssue({ code: 'custom', path: ['released_how'], message: 'Give both how and when it left your collection' });
    }
    if (h.released_on && h.acquired_on && h.released_on < h.acquired_on) {
      ctx.addIssue({ code: 'custom', path: ['released_on'], message: 'It can’t leave before you got it' });
    }
  });
export type HoldingInput = z.output<typeof holdingInput>;

export const wearInput = z.object({
  fragrance_id: z.uuid('Choose a fragrance'),
  // a day of slack for time zones; logging next week's wear is a mistake
  worn_on: isoDate.refine((d) => d <= addDays(localDate(), 1), 'That date is in the future'),
  occasion: z.enum(OCCASIONS).nullable(),
  rating: z.number().int().min(1).max(5).nullable(),
  note: z.string().max(1000, 'At most 1000 characters'),
});
export type WearInput = z.output<typeof wearInput>;

export const relationInput = z
  .object({
    from_id: z.uuid(),
    to_id: z.uuid('Choose a fragrance to link'),
    kind: z.enum(RELATION_KINDS),
    note: z.string().max(500, 'At most 500 characters'),
  })
  .refine((r) => r.from_id !== r.to_id, { path: ['to_id'], message: 'A fragrance can’t be related to itself' });
export type RelationInput = z.output<typeof relationInput>;

const meta = {
  id: z.uuid(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
};

/** Shape of a JSON export, checked before anything is written on import. */
export const exportFile = z.object({
  app: z.literal('sillage'),
  version: z.literal(1),
  exported_at: z.string(),
  fragrances: z.array(z.object({ ...meta, ...fragranceInput.shape })),
  holdings: z.array(
    z.object({
      ...meta,
      fragrance_id: z.uuid(),
      format: z.enum(FORMATS),
      size_ml: z.number().positive().max(5000).nullable(),
      acquired_on: isoDate.nullable(),
      acquired_how: z.enum(ACQUIRED_HOW),
      price: z.number().min(0).max(1_000_000).nullable(),
      currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .nullable(),
      source: z.string().max(200),
      released_on: isoDate.nullable(),
      released_how: z.enum(RELEASED_HOW).nullable(),
      notes: z.string().max(2000),
    }),
  ),
  wears: z.array(z.object({ ...meta, ...wearInput.shape })),
  relations: z.array(z.object({ ...meta, from_id: z.uuid(), to_id: z.uuid(), kind: z.enum(RELATION_KINDS), note: z.string().max(500) })),
  // added after the first release; older backups have no photos
  photos: z
    .array(
      z.object({
        fragrance_id: z.uuid(),
        type: z.enum(PHOTO_TYPES),
        data: z.base64().max(Math.ceil((PHOTO_MAX_BYTES * 4) / 3) + 4),
        credit: z.string().max(300).nullable(),
        source: z
          .string()
          .max(1000)
          .regex(/^https:\/\/\S+$/)
          .nullable(),
      }),
    )
    .optional(),
});
export type ExportFile = z.output<typeof exportFile>;

export type FieldErrors = Record<string, string>;

export function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || '_';
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
