import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { pickFragrance, repo } from '../../db/repo';
import { localDate } from '../../domain/dates';
import { ACQUIRED_LABEL, CONCENTRATION_LABEL, FAMILY_LABEL, FORMAT_LABEL, OCCASION_LABEL, SEASON_LABEL } from '../../domain/labels';
import {
  ACQUIRED_HOW,
  CONCENTRATIONS,
  FAMILIES,
  FORMATS,
  OCCASIONS,
  SEASONS,
  type AcquiredHow,
  type Concentration,
  type Family,
  type HoldingFormat,
  type Occasion,
  type Season,
  type Fragrance,
  type PhotoType,
} from '../../domain/types';
import { fieldErrors, fragranceInput, holdingInput, type FieldErrors } from '../../domain/validation';
import { ChipGroup, Field, NotesInput, parseOptionalNumber, Stars } from '../components/Fields';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { useLibrary } from '../library';
import { NameSuggest } from '../components/NameSuggest';
import type { CatalogItem } from '../../photos/catalog';
import { fetchImage } from '../../photos/fetch';
import { autoProcess } from '../../photos/image';
import { FragrancePhotoSheet, PhotoSheet } from '../components/PhotoSheet';
import { FragranceArt } from '../components/FragranceArt';
import { FetchSheet } from '../components/FetchSheet';
import { perfumeDbConfig } from '../../photos/perfumeDb';
import { Skeleton } from '../components/Skeleton';

interface Draft {
  name: string;
  house: string;
  concentration: Concentration;
  family: Family | '';
  notes_top: string[];
  notes_heart: string[];
  notes_base: string[];
  seasons: Season[];
  occasions: Occasion[];
  rating: number | null;
  wishlist: boolean;
  personal_notes: string;
  release_year: string;
}

interface HoldingDraft {
  own: boolean;
  format: HoldingFormat;
  size_ml: string;
  acquired_on: string;
  acquired_how: AcquiredHow;
  price: string;
  currency: string;
  source: string;
}

const emptyDraft: Draft = {
  name: '',
  house: '',
  concentration: 'edp',
  family: '',
  notes_top: [],
  notes_heart: [],
  notes_base: [],
  seasons: [],
  occasions: [],
  rating: null,
  wishlist: false,
  personal_notes: '',
  release_year: '',
};

export function FragranceFormScreen() {
  const { id } = useParams();
  const lib = useLibrary();
  if (!lib) return <Skeleton variant="detail" />;
  const existing = id ? lib.byId.get(id) : undefined;
  if (id && !existing) {
    return (
      <div className="empty">
        <h2>That fragrance isn’t here</h2>
        <p>It may have been deleted on another device.</p>
        <Link className="btn" to="/shelf">
          Back to shelf
        </Link>
      </div>
    );
  }
  return (
    <FragranceForm
      key={id ?? 'new'}
      existingId={id ?? null}
      existing={existing}
      initial={existing ? toDraft(pickFragrance(existing)) : emptyDraft}
      houses={[...new Set(lib.fragrances.map((f) => f.house))].sort()}
      shelf={lib.fragrances}
    />
  );
}

function toDraft(f: ReturnType<typeof pickFragrance>): Draft {
  return { ...f, family: f.family ?? '', release_year: f.release_year === null ? '' : String(f.release_year) };
}

type FormPhoto =
  | { state: 'loading'; credit: string }
  | {
      state: 'ready';
      url: string;
      bytes: ArrayBuffer;
      type: PhotoType;
      cutOut: boolean;
      /** why the background was kept, if it was */
      problem?: string | null;
      credit: string | null;
      source: string | null;
      /** fetched for a picked suggestion, rather than chosen in the photo sheet */
      auto: boolean;
    }
  | { state: 'failed'; credit: string; message: string };

function FragranceForm({
  existingId,
  existing,
  initial,
  houses,
  shelf,
}: {
  existingId: string | null;
  existing: Fragrance | undefined;
  initial: Draft;
  houses: string[];
  shelf: readonly Fragrance[];
}) {
  const [d, setD] = useState<Draft>(initial);
  const [h, setH] = useState<HoldingDraft>({
    own: true,
    format: 'bottle',
    size_ml: '',
    acquired_on: localDate(),
    acquired_how: 'bought',
    price: '',
    currency: '',
    source: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const nav = useNavigate();
  const toast = useToast();
  const isNew = existingId === null;
  const up = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const [photo, setPhoto] = useState<FormPhoto | null>(null);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [fetchFor, setFetchFor] = useState<string | null>(null);
  const photoTry = useRef(0);
  useEffect(() => () => (photo?.state === 'ready' ? URL.revokeObjectURL(photo.url) : undefined), [photo]);

  /** A suggestion was picked: fill in what it knows, and fetch its photo in the background. */
  const fill = (it: CatalogItem) => {
    setD((x) => ({
      ...x,
      name: it.name,
      house: it.house || x.house,
      concentration: it.concentration ?? x.concentration,
      family: x.family || it.family || '',
      release_year: x.release_year || (it.release_year ? String(it.release_year) : ''),
      notes_top: x.notes_top.length ? x.notes_top : it.notes_top,
      notes_heart: x.notes_heart.length ? x.notes_heart : it.notes_heart,
      notes_base: x.notes_base.length ? x.notes_base : it.notes_base,
      seasons: x.seasons.length ? x.seasons : it.seasons,
      occasions: x.occasions.length ? x.occasions : it.occasions,
    }));
    const attempt = ++photoTry.current;
    if (!it.image) {
      setPhoto(null);
      return;
    }
    setPhoto({ state: 'loading', credit: it.credit });
    fetchImage(it.image)
      .then(autoProcess)
      .then((r) => {
        if (attempt !== photoTry.current) return;
        const url = URL.createObjectURL(new Blob([r.bytes], { type: r.type }));
        setPhoto({
          state: 'ready',
          url,
          bytes: r.bytes,
          type: r.type,
          cutOut: r.method !== 'none',
          problem: r.problem,
          credit: it.credit,
          source: it.source,
          auto: true,
        });
      })
      .catch((e: unknown) => {
        if (attempt !== photoTry.current) return;
        setPhoto({ state: 'failed', credit: it.credit, message: e instanceof Error ? e.message : String(e) });
      });
  };
  const uh = <K extends keyof HoldingDraft>(k: K, v: HoldingDraft[K]) => setH((x) => ({ ...x, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const year = parseOptionalNumber(d.release_year);
    const parsed = fragranceInput.safeParse({
      ...d,
      family: d.family === '' ? null : d.family,
      release_year: year === undefined ? Number.NaN : year,
    });
    const errs: FieldErrors = parsed.success ? {} : fieldErrors(parsed.error);
    const owning = isNew && h.own && !d.wishlist;
    let holding = null;
    if (owning) {
      const size = parseOptionalNumber(h.size_ml);
      const price = parseOptionalNumber(h.price);
      const hp = holdingInput.safeParse({
        format: h.format,
        size_ml: size === undefined ? Number.NaN : size,
        acquired_on: h.acquired_on || null,
        acquired_how: h.acquired_how,
        price: price === undefined ? Number.NaN : price,
        currency: h.currency.trim() ? h.currency : null,
        source: h.source,
        released_on: null,
        released_how: null,
        notes: '',
      });
      if (hp.success) holding = hp.data;
      else for (const [k, v] of Object.entries(fieldErrors(hp.error))) errs[`h.${k}`] = v;
    }
    setErrors(errs);
    if (!parsed.success || Object.keys(errs).length > 0) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setSaving(true);
    try {
      if (isNew) {
        const newId = await repo.createFragrance(parsed.data, holding ?? undefined);
        if (photo?.state === 'ready') {
          await repo.setPhoto(newId, photo.bytes, photo.type, photo.credit, photo.source).catch((err: unknown) => toast.error(err));
        }
        toast.show(`Added ${parsed.data.name}`);
        nav(`/f/${newId}`, { replace: true });
      } else {
        await repo.updateFragrance(existingId, parsed.data);
        toast.show('Saved');
        nav(`/f/${existingId}`, { replace: true });
      }
    } catch (err) {
      toast.error(err);
      setSaving(false);
    }
  };

  return (
    <>
      <form onSubmit={submit} noValidate>
        <Link to={existingId ? `/f/${existingId}` : '/shelf'} className="back">
          <Icon name="back" /> {existingId ? 'Back' : 'Shelf'}
        </Link>
        <div className="page-head">
          <h1>{isNew ? 'Add a fragrance' : 'Edit fragrance'}</h1>
        </div>

        <div className="section-card">
          <div className="form-grid two">
            <Field label="Name" error={errors.name}>
              {(p) =>
                isNew ? (
                  <NameSuggest
                    value={d.name}
                    onChange={(v) => up('name', v)}
                    onPick={fill}
                    shelf={shelf}
                    inputProps={p}
                    onNotListed={perfumeDbConfig ? setFetchFor : undefined}
                  />
                ) : (
                  <input
                    {...p}
                    className="input"
                    value={d.name}
                    onChange={(e) => up('name', e.target.value)}
                    autoComplete="off"
                    maxLength={120}
                    placeholder="e.g. Terre d’Hermès"
                  />
                )
              }
            </Field>
            {isNew ? (
              <div className="found-photo photo-slot" role="status" aria-live="polite" data-state={photo?.state ?? 'none'}>
                <button type="button" className="slot-art" tabIndex={-1} aria-hidden="true" onClick={() => setPhotoSheet(true)}>
                  {photo?.state === 'ready' ? (
                    <img className="checker" src={photo.url} alt="" width={56} height={78} />
                  ) : photo?.state === 'loading' ? (
                    <span className="spinner" />
                  ) : (
                    <Icon name="image" />
                  )}
                </button>
                <span>
                  <span className="name">
                    {photo === null
                      ? 'Photo'
                      : photo.state === 'loading'
                        ? 'Fetching a photo…'
                        : photo.state === 'failed'
                          ? 'No photo this time'
                          : photo.auto
                            ? 'Photo found'
                            : 'Photo ready'}
                  </span>
                  <span className="meta">
                    {photo === null
                      ? 'Pick a suggestion to fetch one, or add your own: any perfume can have a photo.'
                      : photo.state === 'loading'
                        ? photo.credit
                        : photo.state === 'failed'
                          ? `${photo.message} Add your own instead.`
                          : `${photo.cutOut ? 'Background removed. ' : photo.problem ? `Background kept: ${photo.problem} ` : ''}${photo.credit ? `From ${photo.credit}.` : 'Your own photo.'}`}
                  </span>
                </span>
                <span className="slot-actions">
                  {photo?.state !== 'loading' ? (
                    <button type="button" className="btn small" onClick={() => setPhotoSheet(true)}>
                      <Icon name="image" /> {photo?.state === 'ready' ? 'Change' : 'Add a photo'}
                    </button>
                  ) : null}
                  {photo && photo.state !== 'loading' ? (
                    <button
                      type="button"
                      className="btn small quiet"
                      onClick={() => {
                        photoTry.current++;
                        setPhoto(null);
                      }}
                    >
                      {photo.state === 'ready' ? 'Don’t use' : 'Dismiss'}
                    </button>
                  ) : null}
                </span>
              </div>
            ) : existing ? (
              <div className="found-photo photo-slot" data-state={existing.photo_id ? 'ready' : 'none'}>
                <button type="button" className="slot-art" tabIndex={-1} aria-hidden="true" onClick={() => setPhotoSheet(true)}>
                  <FragranceArt fragrance={existing} size={40} />
                </button>
                <span>
                  <span className="name">Photo</span>
                  <span className="meta">
                    {existing.photo_id ? (existing.photo_credit ? `From ${existing.photo_credit}.` : 'Your own photo.') : 'No photo yet.'}
                  </span>
                </span>
                <span className="slot-actions">
                  <button type="button" className="btn small" onClick={() => setPhotoSheet(true)}>
                    <Icon name="image" /> {existing.photo_id ? 'Change' : 'Add a photo'}
                  </button>
                </span>
              </div>
            ) : null}
            <Field label="House" error={errors.house}>
              {(p) => (
                <>
                  <input
                    {...p}
                    className="input"
                    list="houses"
                    value={d.house}
                    onChange={(e) => up('house', e.target.value)}
                    autoComplete="off"
                    maxLength={120}
                    placeholder="e.g. Hermès"
                  />
                  <datalist id="houses">
                    {houses.map((x) => (
                      <option key={x} value={x} />
                    ))}
                  </datalist>
                </>
              )}
            </Field>
            <Field label="Concentration" error={errors.concentration}>
              {(p) => (
                <select
                  {...p}
                  className="input"
                  value={d.concentration}
                  onChange={(e) => up('concentration', e.target.value as Concentration)}
                >
                  {CONCENTRATIONS.map((c) => (
                    <option key={c} value={c}>
                      {CONCENTRATION_LABEL[c]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Family" error={errors.family}>
              {(p) => (
                <select {...p} className="input" value={d.family} onChange={(e) => up('family', e.target.value as Family | '')}>
                  <option value="">Not sure</option>
                  {FAMILIES.map((f) => (
                    <option key={f} value={f}>
                      {FAMILY_LABEL[f]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Release year" hint="optional" error={errors.release_year}>
              {(p) => (
                <input
                  {...p}
                  className="input"
                  inputMode="numeric"
                  value={d.release_year}
                  onChange={(e) => up('release_year', e.target.value)}
                  placeholder="e.g. 2006"
                />
              )}
            </Field>
            <div className="field">
              <span className="label">Your rating</span>
              <Stars value={d.rating} onChange={(v) => up('rating', v)} />
            </div>
          </div>
        </div>

        <div className="section-card">
          <div className="form-grid">
            <h2>Notes</h2>
            <p className="muted small" style={{ marginTop: -10 }}>
              Press Enter or type a comma after each note. Notes power search and wishlist matches.
            </p>
            {(['notes_top', 'notes_heart', 'notes_base'] as const).map((k) => (
              <Field key={k} label={k === 'notes_top' ? 'Top' : k === 'notes_heart' ? 'Heart' : 'Base'} error={errors[k]}>
                {(p) => (
                  <NotesInput
                    id={p.id}
                    invalid={p['aria-invalid']}
                    value={d[k]}
                    onChange={(v) => up(k, v)}
                    placeholder={k === 'notes_top' ? 'grapefruit, orange' : k === 'notes_heart' ? 'pepper, geranium' : 'vetiver, cedar'}
                  />
                )}
              </Field>
            ))}
          </div>
        </div>

        <div className="section-card">
          <div className="form-grid">
            <ChipGroup legend="Best seasons" options={SEASONS} labels={SEASON_LABEL} value={d.seasons} onChange={(v) => up('seasons', v)} />
            <ChipGroup
              legend="Occasions"
              options={OCCASIONS}
              labels={OCCASION_LABEL}
              value={d.occasions}
              onChange={(v) => up('occasions', v)}
            />
            <Field label="Personal notes" hint="optional" error={errors.personal_notes}>
              {(p) => (
                <textarea
                  {...p}
                  className="input"
                  value={d.personal_notes}
                  maxLength={4000}
                  onChange={(e) => up('personal_notes', e.target.value)}
                  placeholder="How it wears on you, compliments, longevity…"
                />
              )}
            </Field>
            {isNew ? (
              <label className="check">
                <input type="checkbox" checked={d.wishlist} onChange={(e) => up('wishlist', e.target.checked)} /> I don’t own it; add to my
                wishlist
              </label>
            ) : null}
          </div>
        </div>

        {isNew && !d.wishlist ? (
          <div className="section-card">
            <div className="form-grid two">
              <label className="check span-2">
                <input type="checkbox" checked={h.own} onChange={(e) => uh('own', e.target.checked)} /> I own it now
              </label>
              {h.own ? (
                <>
                  <Field label="What you have" error={errors['h.format']}>
                    {(p) => (
                      <select {...p} className="input" value={h.format} onChange={(e) => uh('format', e.target.value as HoldingFormat)}>
                        {FORMATS.map((f) => (
                          <option key={f} value={f}>
                            {FORMAT_LABEL[f]}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <Field label="Size (ml)" hint="optional" error={errors['h.size_ml']}>
                    {(p) => (
                      <input
                        {...p}
                        className="input"
                        inputMode="decimal"
                        value={h.size_ml}
                        onChange={(e) => uh('size_ml', e.target.value)}
                        placeholder="100"
                      />
                    )}
                  </Field>
                  <Field label="How you got it" error={errors['h.acquired_how']}>
                    {(p) => (
                      <select
                        {...p}
                        className="input"
                        value={h.acquired_how}
                        onChange={(e) => uh('acquired_how', e.target.value as AcquiredHow)}
                      >
                        {ACQUIRED_HOW.map((a) => (
                          <option key={a} value={a}>
                            {ACQUIRED_LABEL[a]}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <Field label="When" hint="optional" error={errors['h.acquired_on']}>
                    {(p) => (
                      <input
                        {...p}
                        className="input"
                        type="date"
                        value={h.acquired_on}
                        max={localDate()}
                        onChange={(e) => uh('acquired_on', e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label="Price" hint="optional" error={errors['h.price']}>
                    {(p) => (
                      <input
                        {...p}
                        className="input"
                        inputMode="decimal"
                        value={h.price}
                        onChange={(e) => uh('price', e.target.value)}
                        placeholder="0.00"
                      />
                    )}
                  </Field>
                  <Field label="Currency" hint="optional" error={errors['h.currency']}>
                    {(p) => (
                      <input
                        {...p}
                        className="input"
                        value={h.currency}
                        maxLength={3}
                        onChange={(e) => uh('currency', e.target.value.toUpperCase())}
                        placeholder="EUR"
                        autoCapitalize="characters"
                      />
                    )}
                  </Field>
                  <Field label="Where from" hint="optional" className="span-2" error={errors['h.source']}>
                    {(p) => (
                      <input
                        {...p}
                        className="input"
                        value={h.source}
                        maxLength={200}
                        onChange={(e) => uh('source', e.target.value)}
                        placeholder="Boutique, a friend, a swap group…"
                      />
                    )}
                  </Field>
                </>
              ) : (
                <p className="muted span-2">It will be saved without ownership. Add a bottle, decant or sample later from its page.</p>
              )}
            </div>
          </div>
        ) : null}

        <div className="row" style={{ marginTop: 20, justifyContent: 'flex-end' }}>
          <Link to={existingId ? `/f/${existingId}` : '/shelf'} className="btn">
            Cancel
          </Link>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? 'Saving…' : isNew ? 'Add to shelf' : 'Save changes'}
          </button>
        </div>
      </form>
      {/* outside the form: the sheets have their own forms, and forms can't nest */}
      {isNew ? (
        <FetchSheet open={fetchFor !== null} query={fetchFor ?? ''} house={d.house} onPick={fill} onClose={() => setFetchFor(null)} />
      ) : null}
      {isNew ? (
        <PhotoSheet
          open={photoSheet}
          query={`${d.house} ${d.name}`.trim()}
          hasPhoto={photo?.state === 'ready'}
          onClose={() => setPhotoSheet(false)}
          onSave={async (p) => {
            photoTry.current++; // a suggestion's photo still loading must not replace this one
            const url = URL.createObjectURL(new Blob([p.bytes], { type: p.type }));
            setPhoto({ state: 'ready', url, ...p, auto: false });
          }}
          onRemove={async () => {
            photoTry.current++;
            setPhoto(null);
          }}
        />
      ) : existing ? (
        <FragrancePhotoSheet open={photoSheet} fragrance={existing} onClose={() => setPhotoSheet(false)} />
      ) : null}
    </>
  );
}
