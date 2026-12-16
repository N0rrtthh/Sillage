import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { repo } from '../../db/repo';
import { dayOfMonth, daysBetween, formatDate, monthShort, relativeDays } from '../../domain/dates';
import {
  ACQUIRED_LABEL,
  CONCENTRATION_LABEL,
  FAMILY_LABEL,
  FORMAT_LABEL,
  OCCASION_LABEL,
  RELATION_LABEL,
  RELEASED_LABEL,
  SEASON_LABEL,
  STATUS_LABEL,
} from '../../domain/labels';
import { isOpen } from '../../domain/status';
import type { Fragrance, Holding, Relation, Wear } from '../../domain/types';
import { FragranceArt } from '../components/FragranceArt';
import { FragrancePhotoSheet } from '../components/PhotoSheet';
import { CloseHoldingSheet, HoldingSheet, RelationSheet, WearSheet } from '../components/EditSheets';
import { Stars } from '../components/Fields';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { useLibrary, useToday } from '../library';
import { Skeleton } from '../components/Skeleton';

function money(price: number | null, currency: string | null): string | null {
  if (price === null) return null;
  if (!currency) return price.toFixed(2);
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(price);
  } catch {
    return `${price.toFixed(2)} ${currency}`;
  }
}

export function FragranceDetailScreen() {
  const { id = '' } = useParams();
  const lib = useLibrary();
  const today = useToday();
  const nav = useNavigate();
  const toast = useToast();
  const [holdingSheet, setHoldingSheet] = useState<{ open: boolean; holding: Holding | null }>({ open: false, holding: null });
  const [closing, setClosing] = useState<Holding | null>(null);
  const [relating, setRelating] = useState(false);
  const [wearSheet, setWearSheet] = useState<{ open: boolean; wear: Wear | null }>({ open: false, wear: null });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);

  if (!lib) return <Skeleton variant="detail" />;
  const f = lib.byId.get(id);
  if (!f) {
    return (
      <div className="empty">
        <h2>That fragrance isn’t here</h2>
        <p>It may have been deleted, possibly on another device.</p>
        <Link className="btn" to="/shelf">
          Back to shelf
        </Link>
      </div>
    );
  }

  const status = lib.statusById.get(f.id) ?? 'untracked';
  const holdings = lib.holdings
    .filter((h) => h.fragrance_id === f.id)
    .sort((a, b) => (b.acquired_on ?? b.created_at).localeCompare(a.acquired_on ?? a.created_at));
  const wears = lib.wearsBy.get(f.id) ?? [];
  const relations = lib.relations.filter((r) => r.from_id === f.id || r.to_id === f.id);
  const wornToday = wears.some((w) => w.worn_on === today);
  const first = wears[wears.length - 1];
  const sinceLast = wears[0] ? daysBetween(wears[0].worn_on, today) : null;
  const notesEmpty = f.notes_top.length + f.notes_heart.length + f.notes_base.length === 0;

  const wear = async () => {
    try {
      const wid = await repo.logWear({ fragrance_id: f.id, worn_on: today, occasion: null, rating: null, note: '' });
      toast.show('Logged for today', { action: { label: 'Undo', run: () => repo.deleteWear(wid).then(() => undefined) } });
    } catch (e) {
      toast.error(e);
    }
  };

  const remove = async () => {
    setConfirmDelete(false);
    try {
      const token = await repo.deleteFragrance(f.id);
      nav('/shelf', { replace: true });
      toast.show(`Deleted ${f.name}`, { action: { label: 'Undo', run: () => repo.undo(token) } });
    } catch (e) {
      toast.error(e);
    }
  };

  const removeHolding = async (h: Holding) => {
    const token = await repo.deleteHolding(h.id);
    toast.show('Entry removed from history', { action: { label: 'Undo', run: () => repo.undo(token) } });
  };

  const removeRelation = async (r: Relation) => {
    const token = await repo.deleteRelation(r.id);
    toast.show('Link removed', { action: { label: 'Undo', run: () => repo.undo(token) } });
  };

  return (
    <>
      <Link to="/shelf" className="back">
        <Icon name="back" /> Shelf
      </Link>
      <header className="detail-head">
        <div>
          <button
            type="button"
            className="photo-button"
            onClick={() => setPhotoSheet(true)}
            aria-label={f.photo_id ? 'Change photo' : 'Add a photo'}
          >
            <FragranceArt fragrance={f} size={140} label={`${f.name} bottle`} />
            <span>
              <Icon name="image" /> {f.photo_id ? 'Change photo' : 'Add a photo'}
            </span>
          </button>
          {f.photo_credit ? (
            <p className="photo-credit">
              Photo:{' '}
              {f.photo_source ? (
                <a href={f.photo_source} target="_blank" rel="noopener noreferrer">
                  {f.photo_credit}
                </a>
              ) : (
                f.photo_credit
              )}
            </p>
          ) : null}
        </div>
        <div>
          <div className="row" style={{ marginBottom: 8 }}>
            <span className={status === 'collection' ? 'pill' : 'pill gold'}>{STATUS_LABEL[status]}</span>
          </div>
          <h1>{f.name}</h1>
          <p className="house">
            {f.house} · {CONCENTRATION_LABEL[f.concentration]}
            {f.release_year ? ` · ${f.release_year}` : ''}
            {f.family ? ` · ${FAMILY_LABEL[f.family]}` : ''}
          </p>
          <div style={{ marginTop: 8 }}>
            <Stars value={f.rating} onChange={(v) => void repo.setRating(f.id, v).catch(toast.error)} label="Your rating" />
          </div>
        </div>
      </header>

      <div className="row" style={{ marginTop: 18 }}>
        {status === 'collection' ? (
          wornToday ? (
            <span className="btn" aria-disabled="true">
              <Icon name="check" /> Worn today
            </span>
          ) : (
            <button type="button" className="btn primary" onClick={wear}>
              <Icon name="drop" /> Wear today
            </button>
          )
        ) : null}
        <button type="button" className="btn" onClick={() => setWearSheet({ open: true, wear: null })}>
          Log a wear
        </button>
        <Link to={`/f/${f.id}/edit`} className="btn">
          <Icon name="edit" /> Edit
        </Link>
        {status !== 'collection' && status !== 'previously_owned' ? (
          <button type="button" className="btn" onClick={() => void repo.setWishlist(f.id, !f.wishlist).catch(toast.error)}>
            <Icon name="heart" /> {f.wishlist ? 'Remove from wishlist' : 'Add to wishlist'}
          </button>
        ) : null}
        <button type="button" className="btn danger" onClick={() => setConfirmDelete(true)}>
          <Icon name="trash" /> Delete
        </button>
      </div>

      <section className="section" aria-labelledby="stats-h">
        <h2 id="stats-h" className="sr-only">
          Wear stats
        </h2>
        <div className="stats">
          <div className="stat">
            <b>{wears.length}</b>
            <span>{wears.length === 1 ? 'wear' : 'wears'}</span>
          </div>
          <div className="stat">
            {sinceLast === null ? <b>–</b> : sinceLast === 0 ? <b className="text">Today</b> : <b>{sinceLast}</b>}
            <span>
              {sinceLast === null
                ? 'never worn'
                : sinceLast === 0
                  ? 'last worn'
                  : sinceLast === 1
                    ? 'day since last wear'
                    : 'days since last wear'}
            </span>
          </div>
          <div className="stat">
            <b className="date">{first ? formatDate(first.worn_on) : '–'}</b>
            <span>first worn</span>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="notes-h">
        <div className="head">
          <h2 id="notes-h">Notes</h2>
        </div>
        {notesEmpty ? (
          <p className="muted">
            No notes yet. <Link to={`/f/${f.id}/edit`}>Add the pyramid</Link> to improve search and wishlist matches.
          </p>
        ) : (
          <div className="pyramid">
            {(
              [
                ['Top', f.notes_top],
                ['Heart', f.notes_heart],
                ['Base', f.notes_base],
              ] as const
            ).map(([label, notes]) =>
              notes.length ? (
                <div className="layer" key={label}>
                  <span>{label}</span>
                  <div className="chips">
                    {notes.map((n) => (
                      <span className="chip static" key={n}>
                        {n}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null,
            )}
          </div>
        )}
        {f.seasons.length || f.occasions.length ? (
          <div className="chips" style={{ marginTop: 14 }}>
            {f.seasons.map((s) => (
              <span className="chip static" key={s}>
                {SEASON_LABEL[s]}
              </span>
            ))}
            {f.occasions.map((o) => (
              <span className="chip static" key={o}>
                {OCCASION_LABEL[o]}
              </span>
            ))}
          </div>
        ) : null}
        {f.personal_notes ? (
          <p style={{ marginTop: 14, whiteSpace: 'pre-wrap' }} className="notice">
            {f.personal_notes}
          </p>
        ) : null}
      </section>

      <section className="section" aria-labelledby="own-h">
        <div className="head">
          <h2 id="own-h">Ownership history</h2>
          <button type="button" className="btn small" onClick={() => setHoldingSheet({ open: true, holding: null })}>
            <Icon name="plus" /> Add
          </button>
        </div>
        {holdings.length === 0 ? (
          <p className="muted">You haven’t recorded owning this. Add a full bottle, decant or sample when you get one.</p>
        ) : (
          <ul className="timeline">
            {holdings.map((h) => (
              <HoldingRow
                key={h.id}
                h={h}
                onEdit={() => setHoldingSheet({ open: true, holding: h })}
                onClose={() => setClosing(h)}
                onReopen={() => void repo.reopenHolding(h.id).catch(toast.error)}
                onDelete={() => void removeHolding(h).catch(toast.error)}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="rel-h">
        <div className="head">
          <h2 id="rel-h">Related</h2>
          {lib.fragrances.length > 1 ? (
            <button type="button" className="btn small" onClick={() => setRelating(true)}>
              <Icon name="link" /> Link
            </button>
          ) : null}
        </div>
        {relations.length === 0 ? (
          <p className="muted">
            {lib.fragrances.length > 1
              ? 'Link similar scents, flankers, dupes and good layering partners.'
              : 'Add more fragrances to link them together.'}
          </p>
        ) : (
          <ul className="list">
            {relations.map((r) => (
              <RelationRow
                key={r.id}
                r={r}
                self={f}
                other={lib.byId.get(r.from_id === f.id ? r.to_id : r.from_id)!}
                onRemove={() => void removeRelation(r).catch(toast.error)}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="wears-h">
        <div className="head">
          <h2 id="wears-h">Wear history</h2>
        </div>
        {wears.length === 0 ? (
          <p className="muted">Not worn yet.</p>
        ) : (
          <ul className="list">
            {wears.slice(0, 20).map((w) => (
              <li key={w.id}>
                <button type="button" className="item" onClick={() => setWearSheet({ open: true, wear: w })}>
                  <span className="day">
                    <b>{dayOfMonth(w.worn_on)}</b>
                    <span>
                      {monthShort(w.worn_on)} {w.worn_on.slice(2, 4)}
                    </span>
                  </span>
                  <span>
                    <span className="title" style={{ display: 'block' }}>
                      {w.occasion ? OCCASION_LABEL[w.occasion] : relativeDays(w.worn_on, today)}
                    </span>
                    <span className="meta" style={{ display: 'block' }}>
                      {w.note || (w.occasion ? relativeDays(w.worn_on, today) : '')}
                    </span>
                  </span>
                  <span className="end">
                    <Stars value={w.rating} />
                  </span>
                </button>
              </li>
            ))}
            {wears.length > 20 ? <li className="muted small">And {wears.length - 20} earlier wears in the journal.</li> : null}
          </ul>
        )}
      </section>

      <FragrancePhotoSheet open={photoSheet} fragrance={f} onClose={() => setPhotoSheet(false)} />
      <HoldingSheet
        open={holdingSheet.open}
        holding={holdingSheet.holding}
        fragranceId={f.id}
        onClose={() => setHoldingSheet({ open: false, holding: null })}
      />
      <CloseHoldingSheet holding={closing} onClose={() => setClosing(null)} />
      <RelationSheet open={relating} from={f} fragrances={lib.fragrances} onClose={() => setRelating(false)} />
      <WearSheet
        open={wearSheet.open}
        wear={wearSheet.wear}
        fragrances={lib.fragrances}
        presetFragranceId={f.id}
        onClose={() => setWearSheet({ open: false, wear: null })}
      />
      <Sheet open={confirmDelete} title={`Delete ${f.name}?`} onClose={() => setConfirmDelete(false)}>
        <p>
          This removes it with its ownership history ({holdings.length}), {wears.length} {wears.length === 1 ? 'wear' : 'wears'} and{' '}
          {relations.length} {relations.length === 1 ? 'link' : 'links'}, on every device you sync. You can undo right after.
        </p>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>
            Keep it
          </button>
          <button type="button" className="btn primary" onClick={remove}>
            Delete
          </button>
        </div>
      </Sheet>
    </>
  );
}

function HoldingRow({
  h,
  onEdit,
  onClose,
  onReopen,
  onDelete,
}: {
  h: Holding;
  onEdit: () => void;
  onClose: () => void;
  onReopen: () => void;
  onDelete: () => void;
}) {
  const open = isOpen(h);
  const acquired = [
    ACQUIRED_LABEL[h.acquired_how],
    h.acquired_on ? formatDate(h.acquired_on) : null,
    money(h.price, h.currency),
    h.source || null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className={open ? '' : 'closed'}>
      <span className="dot" />
      <div>
        <div className="what">
          {FORMAT_LABEL[h.format]}
          {h.size_ml ? `, ${h.size_ml} ml` : ''}
        </div>
        <div className="when">{acquired}</div>
        {!open && h.released_how ? (
          <div className="when">
            <b>{RELEASED_LABEL[h.released_how]}</b>
            {h.released_on ? ` · ${formatDate(h.released_on)}` : ''}
          </div>
        ) : null}
        {h.notes ? <div className="when">{h.notes}</div> : null}
        <div className="row" style={{ marginTop: 6 }}>
          {open ? (
            <button type="button" className="btn small" onClick={onClose}>
              Finished, sold…
            </button>
          ) : (
            <button type="button" className="btn small" onClick={onReopen}>
              I have it again
            </button>
          )}
          <button type="button" className="btn small quiet" onClick={onEdit}>
            Edit
          </button>
          <button type="button" className="btn small quiet danger" onClick={onDelete}>
            Remove
          </button>
        </div>
      </div>
    </li>
  );
}

function RelationRow({ r, self, other, onRemove }: { r: Relation; self: Fragrance; other: Fragrance; onRemove: () => void }) {
  const l = RELATION_LABEL[r.kind];
  const text = l.symmetric || r.from_id === self.id ? l.forward : l.inverse;
  return (
    <li className="item" style={{ gridTemplateColumns: '44px minmax(0,1fr) auto' }}>
      <FragranceArt fragrance={other} size={34} />
      <Link to={`/f/${other.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
        <span className="meta" style={{ display: 'block' }}>
          {text}
        </span>
        <span className="title" style={{ display: 'block' }}>
          {other.name}
        </span>
        {r.note ? (
          <span className="meta" style={{ display: 'block' }}>
            {r.note}
          </span>
        ) : null}
      </Link>
      <button type="button" className="icon-btn" aria-label={`Remove link to ${other.name}`} onClick={onRemove}>
        <Icon name="close" />
      </button>
    </li>
  );
}
