import { useState, type FormEvent } from 'react';
import { pickHolding, repo } from '../../db/repo';
import { localDate } from '../../domain/dates';
import { ACQUIRED_LABEL, FORMAT_LABEL, OCCASION_LABEL, RELATION_LABEL, RELEASED_LABEL } from '../../domain/labels';
import {
  ACQUIRED_HOW,
  FORMATS,
  OCCASIONS,
  RELATION_KINDS,
  RELEASED_HOW,
  type AcquiredHow,
  type Fragrance,
  type Holding,
  type HoldingFormat,
  type Occasion,
  type RelationKind,
  type ReleasedHow,
  type Wear,
} from '../../domain/types';
import { fieldErrors, holdingInput, relationInput, wearInput, type FieldErrors } from '../../domain/validation';
import { Field, FragrancePicker, parseOptionalNumber, Stars } from './Fields';
import { Sheet } from './Sheet';
import { useToast } from './Toast';

function focusFirstError() {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('dialog[open] [aria-invalid="true"]')?.focus());
}

// ------------------------------------------------------------------ holding

export function HoldingSheet({
  open,
  onClose,
  fragranceId,
  holding,
}: {
  open: boolean;
  onClose: () => void;
  fragranceId: string;
  holding: Holding | null;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={holding ? 'Edit ownership' : 'Add a bottle, decant or sample'}>
      <HoldingForm key={holding?.id ?? 'new'} fragranceId={fragranceId} holding={holding} onDone={onClose} />
    </Sheet>
  );
}

function HoldingForm({ fragranceId, holding, onDone }: { fragranceId: string; holding: Holding | null; onDone: () => void }) {
  const init = holding ? pickHolding(holding) : null;
  const [format, setFormat] = useState<HoldingFormat>(init?.format ?? 'bottle');
  const [size, setSize] = useState(init?.size_ml?.toString() ?? '');
  const [how, setHow] = useState<AcquiredHow>(init?.acquired_how ?? 'bought');
  const [on, setOn] = useState(init?.acquired_on ?? localDate());
  const [price, setPrice] = useState(init?.price?.toString() ?? '');
  const [currency, setCurrency] = useState(init?.currency ?? '');
  const [source, setSource] = useState(init?.source ?? '');
  const [notes, setNotes] = useState(init?.notes ?? '');
  const [releasedOn, setReleasedOn] = useState(init?.released_on ?? '');
  const [releasedHow, setReleasedHow] = useState<ReleasedHow | ''>(init?.released_how ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const toast = useToast();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const s = parseOptionalNumber(size);
    const p = parseOptionalNumber(price);
    const r = holdingInput.safeParse({
      format,
      size_ml: s === undefined ? Number.NaN : s,
      acquired_on: on || null,
      acquired_how: how,
      price: p === undefined ? Number.NaN : p,
      currency: currency.trim() ? currency : null,
      source,
      released_on: releasedOn || null,
      released_how: releasedHow || null,
      notes,
    });
    if (!r.success) {
      setErrors(fieldErrors(r.error));
      focusFirstError();
      return;
    }
    try {
      if (holding) await repo.updateHolding(holding.id, r.data);
      else await repo.addHolding(fragranceId, r.data);
      toast.show(holding ? 'Ownership updated' : 'Added to your collection');
      onDone();
    } catch (err) {
      toast.error(err);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="form-grid two">
      <Field label="What it is" error={errors.format}>
        {(a) => (
          <select {...a} className="input" value={format} onChange={(e) => setFormat(e.target.value as HoldingFormat)}>
            {FORMATS.map((f) => (
              <option key={f} value={f}>
                {FORMAT_LABEL[f]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Size (ml)" hint="optional" error={errors.size_ml}>
        {(a) => <input {...a} className="input" inputMode="decimal" value={size} onChange={(e) => setSize(e.target.value)} />}
      </Field>
      <Field label="How you got it" error={errors.acquired_how}>
        {(a) => (
          <select {...a} className="input" value={how} onChange={(e) => setHow(e.target.value as AcquiredHow)}>
            {ACQUIRED_HOW.map((x) => (
              <option key={x} value={x}>
                {ACQUIRED_LABEL[x]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="When" hint="optional" error={errors.acquired_on}>
        {(a) => <input {...a} className="input" type="date" value={on} onChange={(e) => setOn(e.target.value)} />}
      </Field>
      <Field label="Price" hint="optional" error={errors.price}>
        {(a) => <input {...a} className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />}
      </Field>
      <Field label="Currency" hint="optional" error={errors.currency}>
        {(a) => (
          <input
            {...a}
            className="input"
            maxLength={3}
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            placeholder="EUR"
          />
        )}
      </Field>
      <Field label="Where from" hint="optional" className="span-2" error={errors.source}>
        {(a) => <input {...a} className="input" maxLength={200} value={source} onChange={(e) => setSource(e.target.value)} />}
      </Field>
      {holding && (holding.released_on || releasedOn) ? (
        <>
          <Field label="Left your collection" error={errors.released_how}>
            {(a) => (
              <select {...a} className="input" value={releasedHow} onChange={(e) => setReleasedHow(e.target.value as ReleasedHow | '')}>
                <option value="">Still have it</option>
                {RELEASED_HOW.map((x) => (
                  <option key={x} value={x}>
                    {RELEASED_LABEL[x]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="On" error={errors.released_on}>
            {(a) => <input {...a} className="input" type="date" value={releasedOn} onChange={(e) => setReleasedOn(e.target.value)} />}
          </Field>
        </>
      ) : null}
      <Field label="Notes" hint="optional" className="span-2" error={errors.notes}>
        {(a) => <textarea {...a} className="input" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />}
      </Field>
      <div className="row span-2" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn primary">
          Save
        </button>
      </div>
    </form>
  );
}

export function CloseHoldingSheet({ holding, onClose }: { holding: Holding | null; onClose: () => void }) {
  return (
    <Sheet open={holding !== null} onClose={onClose} title="It left your collection">
      {holding ? <CloseForm key={holding.id} holding={holding} onDone={onClose} /> : null}
    </Sheet>
  );
}

function CloseForm({ holding, onDone }: { holding: Holding; onDone: () => void }) {
  const [how, setHow] = useState<ReleasedHow>('finished');
  const [on, setOn] = useState(localDate());
  const [error, setError] = useState<string | undefined>();
  const toast = useToast();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await repo.closeHolding(holding.id, on, how);
      toast.show(`Marked as ${RELEASED_LABEL[how].toLowerCase()}`);
      onDone();
    } catch (err) {
      const issues = (err as { issues?: { message: string }[] }).issues;
      setError(issues?.[0]?.message ?? (err instanceof Error ? err.message : String(err)));
      focusFirstError();
    }
  };
  return (
    <form onSubmit={submit} noValidate className="form-grid">
      <fieldset>
        <legend>What happened</legend>
        <div className="chips">
          {RELEASED_HOW.map((x) => (
            <button key={x} type="button" className="chip" aria-pressed={how === x} onClick={() => setHow(x)}>
              {RELEASED_LABEL[x]}
            </button>
          ))}
        </div>
      </fieldset>
      <Field label="When" error={error}>
        {(a) => <input {...a} className="input" type="date" value={on} onChange={(e) => setOn(e.target.value)} />}
      </Field>
      <p className="muted small">It stays in the fragrance’s history. You can reopen it later.</p>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn primary">
          Save
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- relation

export function RelationSheet({
  open,
  onClose,
  from,
  fragrances,
}: {
  open: boolean;
  onClose: () => void;
  from: Fragrance;
  fragrances: readonly Fragrance[];
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Link another fragrance">
      {open ? <RelationForm from={from} fragrances={fragrances} onDone={onClose} /> : null}
    </Sheet>
  );
}

function RelationForm({ from, fragrances, onDone }: { from: Fragrance; fragrances: readonly Fragrance[]; onDone: () => void }) {
  const [kind, setKind] = useState<RelationKind>('similar');
  /** for one-way kinds: does this fragrance point at the other (forward) or the reverse? */
  const [forward, setForward] = useState(true);
  const [other, setOther] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const toast = useToast();
  const label = RELATION_LABEL[kind];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const pair = forward || label.symmetric ? { from_id: from.id, to_id: other ?? '' } : { from_id: other ?? '', to_id: from.id };
    const r = relationInput.safeParse({ ...pair, kind, note });
    if (!r.success) {
      const errs = fieldErrors(r.error);
      setErrors({ to_id: errs.to_id ?? errs.from_id ?? Object.values(errs)[0] ?? 'Check this' });
      focusFirstError();
      return;
    }
    try {
      await repo.addRelation(r.data);
      toast.show('Linked');
      onDone();
    } catch (err) {
      toast.error(err);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="form-grid">
      <fieldset>
        <legend>Relationship</legend>
        <div className="chips">
          {RELATION_KINDS.map((k) => (
            <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>
              {RELATION_LABEL[k].forward}
            </button>
          ))}
        </div>
      </fieldset>
      {!label.symmetric ? (
        <div className="segmented" role="group" aria-label="Direction">
          <button type="button" aria-pressed={forward} onClick={() => setForward(true)}>
            {from.name} is the {kind === 'flanker_of' ? 'flanker' : kind === 'dupe_of' ? 'dupe' : 'newer one'}
          </button>
          <button type="button" aria-pressed={!forward} onClick={() => setForward(false)}>
            The other one is
          </button>
        </div>
      ) : null}
      <Field
        label={
          label.symmetric
            ? `${from.name} is ${label.forward.toLowerCase()}`
            : forward
              ? `${from.name} is ${label.forward.toLowerCase()}`
              : `${from.name} ${label.inverse.toLowerCase()}`
        }
        error={errors.to_id}
      >
        {(a) => (
          <FragrancePicker
            id={a.id}
            invalid={a['aria-invalid']}
            fragrances={fragrances}
            value={other}
            onChange={(v) => setOther(v || null)}
            exclude={[from.id]}
          />
        )}
      </Field>
      <Field label="Note" hint="optional" error={errors.note}>
        {(a) => (
          <input
            {...a}
            className="input"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. layer 2 sprays over 1"
          />
        )}
      </Field>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn primary">
          Link
        </button>
      </div>
    </form>
  );
}

// -------------------------------------------------------------------- wear

export function WearSheet({
  open,
  onClose,
  fragrances,
  wear,
  presetFragranceId,
}: {
  open: boolean;
  onClose: () => void;
  fragrances: readonly Fragrance[];
  wear: Wear | null;
  presetFragranceId?: string;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={wear ? 'Edit wear' : 'Log a wear'}>
      {open ? (
        <WearForm key={wear?.id ?? 'new'} fragrances={fragrances} wear={wear} presetFragranceId={presetFragranceId} onDone={onClose} />
      ) : null}
    </Sheet>
  );
}

function WearForm({
  fragrances,
  wear,
  presetFragranceId,
  onDone,
}: {
  fragrances: readonly Fragrance[];
  wear: Wear | null;
  presetFragranceId?: string | undefined;
  onDone: () => void;
}) {
  const [fid, setFid] = useState<string | null>(wear?.fragrance_id ?? presetFragranceId ?? null);
  const [date, setDate] = useState(wear?.worn_on ?? localDate());
  const [occasion, setOccasion] = useState<Occasion | null>(wear?.occasion ?? null);
  const [rating, setRating] = useState<number | null>(wear?.rating ?? null);
  const [note, setNote] = useState(wear?.note ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const toast = useToast();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = wearInput.safeParse({ fragrance_id: fid ?? '', worn_on: date, occasion, rating, note });
    if (!r.success) {
      setErrors(fieldErrors(r.error));
      focusFirstError();
      return;
    }
    try {
      if (wear) await repo.updateWear(wear.id, r.data);
      else await repo.logWear(r.data);
      toast.show(wear ? 'Wear updated' : 'Wear logged');
      onDone();
    } catch (err) {
      toast.error(err);
    }
  };

  const remove = async () => {
    if (!wear) return;
    try {
      const token = await repo.deleteWear(wear.id);
      toast.show('Wear deleted', { action: { label: 'Undo', run: () => repo.undo(token) } });
      onDone();
    } catch (err) {
      toast.error(err);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="form-grid">
      <Field label="Fragrance" error={errors.fragrance_id}>
        {(a) => (
          <FragrancePicker id={a.id} invalid={a['aria-invalid']} fragrances={fragrances} value={fid} onChange={(v) => setFid(v || null)} />
        )}
      </Field>
      <Field label="Date" error={errors.worn_on}>
        {(a) => <input {...a} className="input" type="date" value={date} max={localDate()} onChange={(e) => setDate(e.target.value)} />}
      </Field>
      <fieldset>
        <legend>Occasion</legend>
        <div className="chips">
          {OCCASIONS.map((o) => (
            <button
              key={o}
              type="button"
              className="chip"
              aria-pressed={occasion === o}
              onClick={() => setOccasion(occasion === o ? null : o)}
            >
              {OCCASION_LABEL[o]}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <span className="label">How was it today?</span>
        <Stars value={rating} onChange={setRating} label="Wear rating" />
      </div>
      <Field label="Note" hint="optional" error={errors.note}>
        {(a) => (
          <textarea
            {...a}
            className="input"
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Weather, compliments, how long it lasted…"
          />
        )}
      </Field>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        {wear ? (
          <button type="button" className="btn danger" onClick={remove}>
            Delete
          </button>
        ) : (
          <span />
        )}
        <div className="row">
          <button type="button" className="btn" onClick={onDone}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Save
          </button>
        </div>
      </div>
    </form>
  );
}
