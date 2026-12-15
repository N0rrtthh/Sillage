import { db as defaultDb, type SillageDB } from './db';
import { canonicalEndpoints, newId, relationId } from '../domain/ids';
import { fromBase64, toBase64 } from '../domain/bytes';
import {
  fragranceInput,
  holdingInput,
  relationInput,
  wearInput,
  exportFile,
  type ExportFile,
  type FragranceInput,
  type HoldingInput,
  type RelationInput,
  type WearInput,
} from '../domain/validation';
import type {
  Fragrance,
  Holding,
  Local,
  Photo,
  PhotoType,
  ReleasedHow,
  Relation,
  SuggestionEvent,
  SyncedTable,
  Wear,
} from '../domain/types';
import { PHOTO_MAX_BYTES, PHOTO_TYPES, SYNCED_TABLES } from '../domain/types';

/** What a delete touched, so it can be undone exactly. */
export interface UndoToken {
  at: string;
  rows: { table: SyncedTable; id: string }[];
}

type Listener = () => void;

/**
 * All writes go through here. Every write stamps updated_at, marks the row
 * dirty for sync, validates input with the same rules the database enforces,
 * and notifies listeners (the sync scheduler).
 */
export class Repo {
  private listeners = new Set<Listener>();
  userId: string | null = null;

  constructor(
    readonly db: SillageDB = defaultDb,
    private now: () => Date = () => new Date(),
  ) {}

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed() {
    for (const fn of this.listeners) fn();
  }

  private stamp(): string {
    return this.now().toISOString();
  }

  private base(id = newId()) {
    const t = this.stamp();
    return { id, user_id: this.userId, created_at: t, updated_at: t, deleted_at: null, dirty: 1 as const, sync_error: null };
  }

  private table<T extends SyncedTable>(name: T) {
    return this.db.table(name);
  }

  // ---------- fragrances ----------

  async createFragrance(raw: FragranceInput, firstHolding?: HoldingInput): Promise<string> {
    const input = fragranceInput.parse(raw);
    const holding = firstHolding ? holdingInput.parse(firstHolding) : null;
    const row: Local<Fragrance> = { ...this.base(), photo_id: null, photo_credit: null, photo_source: null, ...input };
    await this.db.transaction('rw', this.db.fragrances, this.db.holdings, async () => {
      await this.db.fragrances.add(row);
      if (holding) await this.db.holdings.add({ ...this.base(), fragrance_id: row.id, ...holding });
    });
    this.changed();
    return row.id;
  }

  async updateFragrance(id: string, raw: FragranceInput): Promise<void> {
    const input = fragranceInput.parse(raw);
    const n = await this.db.fragrances.update(id, { ...input, updated_at: this.stamp(), dirty: 1, sync_error: null });
    if (n === 0) throw new Error('That fragrance no longer exists.');
    this.changed();
  }

  async setWishlist(id: string, wishlist: boolean): Promise<void> {
    await this.db.fragrances.update(id, { wishlist, updated_at: this.stamp(), dirty: 1 });
    this.changed();
  }

  async setRating(id: string, rating: number | null): Promise<void> {
    if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) throw new Error('Rating must be 1 to 5');
    await this.db.fragrances.update(id, { rating, updated_at: this.stamp(), dirty: 1 });
    this.changed();
  }

  /** Soft-deletes the fragrance and everything that points at it. */
  async deleteFragrance(id: string): Promise<UndoToken> {
    const t = this.stamp();
    const token: UndoToken = { at: t, rows: [] };
    await this.db.transaction('rw', [this.db.fragrances, this.db.holdings, this.db.wears, this.db.relations], async () => {
      const f = await this.db.fragrances.get(id);
      if (!f || f.deleted_at) return;
      const mark = { deleted_at: t, updated_at: t, dirty: 1 as const };
      await this.db.fragrances.update(id, mark);
      token.rows.push({ table: 'fragrances', id });
      const holdings = await this.db.holdings
        .where('fragrance_id')
        .equals(id)
        .filter((r) => !r.deleted_at)
        .toArray();
      const wears = await this.db.wears
        .where('fragrance_id')
        .equals(id)
        .filter((r) => !r.deleted_at)
        .toArray();
      const relFrom = await this.db.relations
        .where('from_id')
        .equals(id)
        .filter((r) => !r.deleted_at)
        .toArray();
      const relTo = await this.db.relations
        .where('to_id')
        .equals(id)
        .filter((r) => !r.deleted_at)
        .toArray();
      for (const h of holdings) {
        await this.db.holdings.update(h.id, mark);
        token.rows.push({ table: 'holdings', id: h.id });
      }
      for (const w of wears) {
        await this.db.wears.update(w.id, mark);
        token.rows.push({ table: 'wears', id: w.id });
      }
      for (const r of [...relFrom, ...relTo]) {
        await this.db.relations.update(r.id, mark);
        token.rows.push({ table: 'relations', id: r.id });
      }
    });
    this.changed();
    return token;
  }

  /** Restores exactly the rows a delete removed, if nothing has changed them since. */
  async undo(token: UndoToken): Promise<void> {
    const t = this.stamp();
    await this.db.transaction('rw', [this.db.fragrances, this.db.holdings, this.db.wears, this.db.relations], async () => {
      for (const { table, id } of token.rows) {
        const row = (await this.table(table).get(id)) as Local<Fragrance> | undefined;
        if (row && row.deleted_at === token.at) {
          await this.table(table).update(id, { deleted_at: null, updated_at: t, dirty: 1 });
        }
      }
    });
    this.changed();
  }

  // ---------- holdings (ownership history) ----------

  // ---------- photos ----------

  /**
   * Gives a fragrance a new photo. The previous one is deleted locally and, if it had been
   * uploaded, queued for deletion from cloud storage.
   */
  async setPhoto(
    fragranceId: string,
    bytes: ArrayBuffer,
    type: PhotoType,
    credit: string | null = null,
    source: string | null = null,
  ): Promise<string> {
    if (!PHOTO_TYPES.includes(type)) throw new Error('That image format isn’t supported.');
    if (bytes.byteLength === 0 || bytes.byteLength > PHOTO_MAX_BYTES) throw new Error('That photo is too large to store.');
    if (credit !== null && credit.length > 300) throw new Error('Photo credit is too long.');
    if (source !== null && !/^https:\/\/\S+$/.test(source)) throw new Error('Photo source must be an https link.');
    const id = newId();
    await this.db.transaction('rw', this.db.fragrances, this.db.photos, this.db.meta, async () => {
      const f = await this.db.fragrances.get(fragranceId);
      if (!f || f.deleted_at) throw new Error('That fragrance no longer exists.');
      await this.db.photos.add({ id, fragrance_id: fragranceId, bytes, type, uploaded: 0, created_at: this.stamp() });
      await this.db.fragrances.update(fragranceId, {
        photo_id: id,
        photo_credit: credit,
        photo_source: source,
        updated_at: this.stamp(),
        dirty: 1,
        sync_error: null,
      });
      if (f.photo_id) await this.discardPhoto(f.photo_id);
    });
    this.changed();
    return id;
  }

  async removePhoto(fragranceId: string): Promise<void> {
    await this.db.transaction('rw', this.db.fragrances, this.db.photos, this.db.meta, async () => {
      const f = await this.db.fragrances.get(fragranceId);
      if (!f?.photo_id) return;
      await this.db.fragrances.update(fragranceId, {
        photo_id: null,
        photo_credit: null,
        photo_source: null,
        updated_at: this.stamp(),
        dirty: 1,
        sync_error: null,
      });
      await this.discardPhoto(f.photo_id);
    });
    this.changed();
  }

  /** Deletes a photo locally; remembers it for remote deletion if it may exist in storage. Call inside a transaction. */
  private async discardPhoto(photoId: string): Promise<void> {
    const old = await this.db.photos.get(photoId);
    await this.db.photos.delete(photoId);
    // A photo we never uploaded can't be in storage, unless it arrived from there (uploaded = 1),
    // or this device never had the bytes (another device's photo): queue those.
    if (!old || old.uploaded === 1) {
      const trash = ((await this.db.meta.get('photos:trash'))?.value as string[] | undefined) ?? [];
      if (!trash.includes(photoId)) await this.db.meta.put({ key: 'photos:trash', value: [...trash, photoId] });
    }
  }

  async addHolding(fragranceId: string, raw: HoldingInput): Promise<string> {
    const input = holdingInput.parse(raw);
    const f = await this.db.fragrances.get(fragranceId);
    if (!f || f.deleted_at) throw new Error('That fragrance no longer exists.');
    const row: Local<Holding> = { ...this.base(), fragrance_id: fragranceId, ...input };
    await this.db.holdings.add(row);
    this.changed();
    return row.id;
  }

  async updateHolding(id: string, raw: HoldingInput): Promise<void> {
    const input = holdingInput.parse(raw);
    const n = await this.db.holdings.update(id, { ...input, updated_at: this.stamp(), dirty: 1, sync_error: null });
    if (n === 0) throw new Error('That entry no longer exists.');
    this.changed();
  }

  async closeHolding(id: string, releasedOn: string, how: ReleasedHow): Promise<void> {
    const h = await this.db.holdings.get(id);
    if (!h || h.deleted_at) throw new Error('That entry no longer exists.');
    const next = holdingInput.parse({ ...pickHolding(h), released_on: releasedOn, released_how: how });
    await this.db.holdings.update(id, { ...next, updated_at: this.stamp(), dirty: 1 });
    this.changed();
  }

  async reopenHolding(id: string): Promise<void> {
    await this.db.holdings.update(id, { released_on: null, released_how: null, updated_at: this.stamp(), dirty: 1 });
    this.changed();
  }

  async deleteHolding(id: string): Promise<UndoToken> {
    return this.softDelete('holdings', id);
  }

  // ---------- wears ----------

  async logWear(raw: WearInput): Promise<string> {
    const input = wearInput.parse(raw);
    const f = await this.db.fragrances.get(input.fragrance_id);
    if (!f || f.deleted_at) throw new Error('That fragrance no longer exists.');
    const row: Local<Wear> = { ...this.base(), ...input };
    await this.db.wears.add(row);
    this.changed();
    return row.id;
  }

  async updateWear(id: string, raw: WearInput): Promise<void> {
    const input = wearInput.parse(raw);
    const n = await this.db.wears.update(id, { ...input, updated_at: this.stamp(), dirty: 1, sync_error: null });
    if (n === 0) throw new Error('That wear no longer exists.');
    this.changed();
  }

  async deleteWear(id: string): Promise<UndoToken> {
    return this.softDelete('wears', id);
  }

  // ---------- relations ----------

  async addRelation(raw: RelationInput): Promise<string> {
    const input = relationInput.parse(raw);
    const [from_id, to_id] = canonicalEndpoints(input.from_id, input.to_id, input.kind);
    const id = await relationId(from_id, to_id, input.kind);
    const [a, b] = await Promise.all([this.db.fragrances.get(from_id), this.db.fragrances.get(to_id)]);
    if (!a || a.deleted_at || !b || b.deleted_at) throw new Error('Both fragrances must exist.');
    const existing = await this.db.relations.get(id);
    const t = this.stamp();
    if (existing) {
      await this.db.relations.update(id, { deleted_at: null, note: input.note, updated_at: t, dirty: 1 });
    } else {
      await this.db.relations.add({ ...this.base(id), from_id, to_id, kind: input.kind, note: input.note });
    }
    this.changed();
    return id;
  }

  async deleteRelation(id: string): Promise<UndoToken> {
    return this.softDelete('relations', id);
  }

  private async softDelete(table: SyncedTable, id: string): Promise<UndoToken> {
    const t = this.stamp();
    const n = await this.table(table).update(id, { deleted_at: t, updated_at: t, dirty: 1 });
    this.changed();
    return { at: t, rows: n ? [{ table, id }] : [] };
  }

  // ---------- suggestions (device-only rotation memory) ----------

  async logSuggestions(ids: readonly string[], source: SuggestionEvent['source'], outcome: SuggestionEvent['outcome']): Promise<void> {
    const at = this.stamp();
    await this.db.suggestions.bulkAdd(ids.map((fragrance_id) => ({ fragrance_id, at, source, outcome })));
  }

  async pruneSuggestions(maxAgeDays = 30): Promise<number> {
    const cutoff = new Date(this.now().getTime() - maxAgeDays * 86_400_000).toISOString();
    return this.db.suggestions.where('at').below(cutoff).delete();
  }

  // ---------- account lifecycle ----------

  /**
   * Called on sign-in. Guest rows (no user) become this user's and are queued
   * for upload. Rows of a different account (left by an interrupted sign-out)
   * are dropped; they already live on the server.
   */
  async claimForUser(userId: string): Promise<{ claimed: number; dropped: number }> {
    let claimed = 0;
    let dropped = 0;
    const owner = (await this.db.meta.get('owner'))?.value as string | undefined;
    await this.db.transaction('rw', [this.db.fragrances, this.db.holdings, this.db.wears, this.db.relations, this.db.meta], async () => {
      if (owner && owner !== userId) {
        for (const t of SYNCED_TABLES) {
          dropped += await this.table(t)
            .filter((r: { user_id: string | null }) => r.user_id !== null && r.user_id !== userId)
            .delete();
        }
        await this.db.meta.where('key').startsWith('cursor:').delete();
      }
      for (const t of SYNCED_TABLES) {
        claimed += await this.table(t)
          .filter((r: { user_id: string | null }) => r.user_id === null)
          .modify({ user_id: userId, dirty: 1 });
      }
      await this.db.meta.put({ key: 'owner', value: userId });
    });
    this.userId = userId;
    if (claimed) this.changed();
    return { claimed, dropped };
  }

  async pendingCount(): Promise<number> {
    let n = 0;
    for (const t of SYNCED_TABLES) n += await this.table(t).where('dirty').equals(1).count();
    n += await this.db.photos.where('uploaded').equals(0).count();
    return n;
  }

  /** Clears the device: used by sign-out (after a successful sync) and "erase local data". */
  async wipe(): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.fragrances, this.db.holdings, this.db.wears, this.db.relations, this.db.suggestions, this.db.photos, this.db.meta],
      async () => {
        await Promise.all([
          this.db.photos.clear(),
          this.db.fragrances.clear(),
          this.db.holdings.clear(),
          this.db.wears.clear(),
          this.db.relations.clear(),
          this.db.suggestions.clear(),
        ]);
        const keep = (await this.db.meta.toArray()).filter((m) => m.key.startsWith('pref:'));
        await this.db.meta.clear();
        await this.db.meta.bulkPut(keep);
      },
    );
    this.userId = null;
    this.changed();
  }

  // ---------- export / import ----------

  async exportAll(): Promise<ExportFile> {
    const strip = <T extends { dirty?: unknown; sync_error?: unknown; user_id?: unknown }>(rows: T[]) =>
      rows
        .filter((r) => !(r as { deleted_at?: string | null }).deleted_at)
        .map(({ dirty: _d, sync_error: _e, user_id: _u, ...rest }) => rest);
    const [fragrances, holdings, wears, relations] = await Promise.all([
      this.db.fragrances.toArray(),
      this.db.holdings.toArray(),
      this.db.wears.toArray(),
      this.db.relations.toArray(),
    ]);
    const photos: NonNullable<ExportFile['photos']> = [];
    for (const f of fragrances) {
      if (f.deleted_at || !f.photo_id) continue;
      const p: Photo | undefined = await this.db.photos.get(f.photo_id);
      if (p) photos.push({ fragrance_id: f.id, type: p.type, data: toBase64(p.bytes), credit: f.photo_credit, source: f.photo_source });
    }
    return {
      app: 'sillage',
      version: 1,
      exported_at: this.stamp(),
      fragrances: strip(fragrances),
      holdings: strip(holdings),
      wears: strip(wears),
      relations: strip(relations),
      photos,
    } as ExportFile;
  }

  /**
   * Adds an export's contents as new rows. Ids are regenerated so the same file
   * can be imported twice, or into another account, without colliding.
   */
  async importFile(json: unknown): Promise<{ fragrances: number; holdings: number; wears: number; relations: number; photos: number }> {
    const file = exportFile.parse(json);
    const idMap = new Map<string, string>();
    const mapId = (old: string) => {
      let n = idMap.get(old);
      if (!n) idMap.set(old, (n = newId()));
      return n;
    };
    const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);
    const fragrances = live(file.fragrances);
    const known = new Set(fragrances.map((f) => f.id));
    const holdings = live(file.holdings).filter((h) => known.has(h.fragrance_id));
    const wears = live(file.wears).filter((w) => known.has(w.fragrance_id));
    const relations = live(file.relations).filter((r) => known.has(r.from_id) && known.has(r.to_id) && r.from_id !== r.to_id);
    const t = this.stamp();
    const meta = (created: string) => ({
      user_id: this.userId,
      created_at: created,
      updated_at: t,
      deleted_at: null,
      dirty: 1 as const,
      sync_error: null,
    });
    const relRows: Local<Relation>[] = [];
    for (const r of relations) {
      const [from_id, to_id] = canonicalEndpoints(mapId(r.from_id), mapId(r.to_id), r.kind);
      relRows.push({ ...r, ...meta(r.created_at), id: await relationId(from_id, to_id, r.kind), from_id, to_id });
    }
    const photoRows: Photo[] = [];
    const photoOf = new Map<string, { id: string; credit: string | null; source: string | null }>();
    for (const p of file.photos ?? []) {
      if (!known.has(p.fragrance_id) || photoOf.has(p.fragrance_id)) continue;
      const bytes = fromBase64(p.data);
      if (bytes.byteLength === 0 || bytes.byteLength > PHOTO_MAX_BYTES) continue;
      const id = newId();
      photoRows.push({ id, fragrance_id: mapId(p.fragrance_id), bytes, type: p.type, uploaded: 0, created_at: t });
      photoOf.set(p.fragrance_id, { id, credit: p.credit, source: p.source });
    }
    await this.db.transaction('rw', [this.db.fragrances, this.db.holdings, this.db.wears, this.db.relations, this.db.photos], async () => {
      await this.db.fragrances.bulkAdd(
        fragrances.map((f) => {
          const p = photoOf.get(f.id);
          return {
            ...f,
            ...meta(f.created_at),
            id: mapId(f.id),
            photo_id: p?.id ?? null,
            photo_credit: p?.credit ?? null,
            photo_source: p?.source ?? null,
          };
        }),
      );
      await this.db.photos.bulkAdd(photoRows);
      await this.db.holdings.bulkAdd(
        holdings.map((h) => ({ ...h, ...meta(h.created_at), id: newId(), fragrance_id: mapId(h.fragrance_id) })),
      );
      await this.db.wears.bulkAdd(wears.map((w) => ({ ...w, ...meta(w.created_at), id: newId(), fragrance_id: mapId(w.fragrance_id) })));
      await this.db.relations.bulkPut(relRows);
    });
    this.changed();
    return {
      fragrances: fragrances.length,
      holdings: holdings.length,
      wears: wears.length,
      relations: relRows.length,
      photos: photoRows.length,
    };
  }
}

export function pickHolding(h: Holding): HoldingInput {
  return {
    format: h.format,
    size_ml: h.size_ml,
    acquired_on: h.acquired_on,
    acquired_how: h.acquired_how,
    price: h.price,
    currency: h.currency,
    source: h.source,
    released_on: h.released_on,
    released_how: h.released_how,
    notes: h.notes,
  };
}

export function pickFragrance(f: Fragrance): FragranceInput {
  return {
    name: f.name,
    house: f.house,
    concentration: f.concentration,
    family: f.family,
    notes_top: f.notes_top,
    notes_heart: f.notes_heart,
    notes_base: f.notes_base,
    seasons: f.seasons,
    occasions: f.occasions,
    rating: f.rating,
    wishlist: f.wishlist,
    personal_notes: f.personal_notes,
    release_year: f.release_year,
  };
}

export const repo = new Repo();
