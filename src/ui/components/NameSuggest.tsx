import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { matchesQuery, normalize } from '../../domain/search';
import type { Fragrance } from '../../domain/types';
import { CONCENTRATION_SHORT } from '../../domain/labels';
import { suggest, type CatalogItem } from '../../photos/catalog';
import { usePref } from '../library';

// one answer per query for this session; typing back and forth doesn't ask again
const cache = new Map<string, CatalogItem[]>();

/**
 * The name field on "Add a fragrance", with suggestions as you type: fragrances already on your
 * shelf (so you don't add one twice) and matches found online. Picking one fills in the form.
 */
export function NameSuggest({
  value,
  onChange,
  onPick,
  shelf,
  inputProps,
}: {
  value: string;
  onChange: (v: string) => void;
  onPick: (item: CatalogItem) => void;
  shelf: readonly Fragrance[];
  inputProps: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string };
}) {
  const [fragellaKey] = usePref<string>('fragellaKey', '');
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [status, setStatus] = useState<'idle' | 'searching' | 'error' | 'offline'>('idle');
  const [error, setError] = useState('');
  const [active, setActive] = useState(-1);
  const listId = useId();
  const typed = useRef(false); // only search for text the user typed, not text we filled in

  const q = value.trim();
  const local = q.length >= 2 ? shelf.filter((f) => !f.deleted_at && matchesQuery(f, q)).slice(0, 3) : [];

  useEffect(() => {
    if (!typed.current || normalize(q).length < 3) {
      setItems([]);
      setStatus('idle');
      return;
    }
    const key = `${fragellaKey ? 'k' : '-'}|${normalize(q)}`;
    const hit = cache.get(key);
    if (hit) {
      setItems(hit);
      setStatus('idle');
      return;
    }
    if (!navigator.onLine) {
      setItems([]);
      setStatus('offline');
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      setStatus('searching');
      suggest(q, { fragellaKey, signal: ctl.signal })
        .then((r) => {
          cache.set(key, r.items);
          setItems(r.items);
          setStatus('idle');
          setActive(-1);
        })
        .catch((e: unknown) => {
          if (e instanceof DOMException && e.name === 'AbortError') return;
          setItems([]);
          setStatus('error');
          setError(e instanceof Error ? e.message : String(e));
        });
    }, 350);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, fragellaKey]);

  const pick = (item: CatalogItem) => {
    typed.current = false;
    setOpen(false);
    setActive(-1);
    onPick(item);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!open || items.length === 0) {
      if (e.key === 'ArrowDown' && items.length) setOpen(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a <= 0 ? items.length - 1 : a - 1));
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      pick(items[active]!);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const showList = open && (items.length > 0 || local.length > 0 || status !== 'idle');
  return (
    <div className="suggest">
      <input
        {...inputProps}
        className="input"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        value={value}
        onChange={(e) => {
          typed.current = true;
          setOpen(true);
          onChange(e.target.value);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKey}
        autoComplete="off"
        maxLength={120}
        placeholder="Start typing, e.g. Sospiro"
      />
      {showList ? (
        <div className="suggest-pop">
          {local.length ? (
            <div className="suggest-group">
              <p className="suggest-head">Already on your shelf</p>
              {local.map((f) => (
                <Link key={f.id} to={`/f/${f.id}`} className="suggest-item" onMouseDown={(e) => e.preventDefault()}>
                  <span className="name">{f.name}</span>
                  <span className="meta">{f.house}</span>
                </Link>
              ))}
            </div>
          ) : null}
          <ul id={listId} role="listbox" aria-label="Suggestions" className="suggest-group">
            {items.map((it, i) => (
              <li
                key={it.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={i === active ? 'suggest-item active' : 'suggest-item'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(it)}
              >
                {it.thumb ? <img src={it.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="thumb-gap" />}
                <span>
                  <span className="name">{it.name}</span>
                  <span className="meta">
                    {it.house}
                    {it.concentration ? ` · ${CONCENTRATION_SHORT[it.concentration]}` : ''}
                    {it.release_year ? ` · ${it.release_year}` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {status === 'searching' ? <p className="suggest-note">Looking it up…</p> : null}
          {status === 'offline' ? <p className="suggest-note">You’re offline, so only your shelf is searched.</p> : null}
          {status === 'error' ? <p className="suggest-note">{error}</p> : null}
          {status === 'idle' && items.length === 0 && normalize(q).length >= 3 && typed.current ? (
            <p className="suggest-note">
              Nothing found online.{fragellaKey ? '' : ' Add a Fragella key in Settings to search niche houses too.'}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
