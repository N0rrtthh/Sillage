import { useId, useMemo, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { FragranceArt } from './FragranceArt';
import { matchesQuery } from '../../domain/search';
import { CONCENTRATION_SHORT } from '../../domain/labels';
import type { Fragrance } from '../../domain/types';

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string | undefined;
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const errId = `${id}-err`;
  return (
    <div className={className ? `field ${className}` : 'field'}>
      <label htmlFor={id}>
        <span className="label">{label}</span> {hint ? <span className="hint">{hint}</span> : null}
      </label>
      {children({ id, 'aria-invalid': !!error, 'aria-describedby': error ? errId : undefined })}
      {error ? (
        <span id={errId} className="error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function ChipGroup<T extends string>({
  legend,
  options,
  labels,
  value,
  onChange,
  single = false,
}: {
  legend: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: readonly T[];
  onChange: (v: T[]) => void;
  single?: boolean;
}) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="chips">
        {options.map((o) => {
          const on = value.includes(o);
          return (
            <button
              key={o}
              type="button"
              className="chip"
              aria-pressed={on}
              onClick={() => {
                if (single) onChange(on ? [] : [o]);
                else onChange(on ? value.filter((v) => v !== o) : [...value, o]);
              }}
            >
              {labels[o]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Type a note and press Enter or comma; pasting "a, b, c" adds three. */
export function NotesInput({
  id,
  value,
  onChange,
  placeholder,
  invalid,
}: {
  id: string;
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  invalid?: boolean;
}) {
  const [draft, setDraft] = useState('');
  const commit = (text: string) => {
    const parts = text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const lower = new Set(value.map((v) => v.toLowerCase()));
    const next = [...value];
    for (const p of parts) {
      if (!lower.has(p.toLowerCase())) {
        next.push(p.slice(0, 60));
        lower.add(p.toLowerCase());
      }
    }
    onChange(next);
    setDraft('');
  };
  return (
    <div className="note-input" aria-invalid={invalid}>
      {value.map((n) => (
        <span className="note-chip" key={n}>
          {n}
          <button type="button" aria-label={`Remove ${n}`} onClick={() => onChange(value.filter((v) => v !== n))}>
            <Icon name="close" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        placeholder={value.length ? '' : placeholder}
        enterKeyHint="enter"
        autoComplete="off"
        onChange={(e) => {
          const v = e.target.value;
          if (v.includes(',')) commit(v);
          else setDraft(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit(draft);
          } else if (e.key === 'Backspace' && draft === '' && value.length > 0) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => commit(draft)}
      />
    </div>
  );
}

export function Stars({
  value,
  onChange,
  label = 'Rating',
}: {
  value: number | null;
  onChange?: (v: number | null) => void;
  label?: string;
}) {
  if (!onChange) {
    if (value === null) return null;
    return (
      <span className="stars readonly" aria-label={`${value} out of 5`}>
        {'★'.repeat(value)}
        <span className="muted">{'★'.repeat(5 - value)}</span>
      </span>
    );
  }
  return (
    <div className="stars" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} star${n > 1 ? 's' : ''}`}
          data-on={value !== null && n <= value}
          onClick={() => onChange(value === n ? null : n)}
        >
          <Icon name="star" />
        </button>
      ))}
    </div>
  );
}

/** Search-as-you-type list for choosing a fragrance. */
export function FragrancePicker({
  id,
  fragrances,
  value,
  onChange,
  exclude = [],
  invalid,
}: {
  id: string;
  fragrances: readonly Fragrance[];
  value: string | null;
  onChange: (id: string) => void;
  exclude?: readonly string[];
  invalid?: boolean;
}) {
  const [q, setQ] = useState('');
  const chosen = fragrances.find((f) => f.id === value) ?? null;
  const results = useMemo(
    () =>
      fragrances
        .filter((f) => !exclude.includes(f.id) && matchesQuery(f, q))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, 30),
    [fragrances, exclude, q],
  );
  if (chosen) {
    return (
      <div className="item" style={{ gridTemplateColumns: '44px minmax(0,1fr) auto' }}>
        <FragranceArt fragrance={chosen} size={34} />
        <div>
          <div className="title">{chosen.name}</div>
          <div className="meta">{chosen.house}</div>
        </div>
        <button type="button" className="btn small" onClick={() => onChange('')}>
          Change
        </button>
      </div>
    );
  }
  return (
    <div className="field">
      <div className="search">
        <Icon name="search" />
        <input
          id={id}
          className="input"
          type="search"
          placeholder="Search your fragrances"
          value={q}
          aria-invalid={invalid}
          autoComplete="off"
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <ul className="list" style={{ maxHeight: 300, overflowY: 'auto' }}>
        {results.map((f) => (
          <li key={f.id}>
            <button type="button" className="item" onClick={() => onChange(f.id)}>
              <FragranceArt fragrance={f} size={34} />
              <span>
                <span className="title" style={{ display: 'block' }}>
                  {f.name}
                </span>
                <span className="meta" style={{ display: 'block' }}>
                  {f.house} {CONCENTRATION_SHORT[f.concentration]}
                </span>
              </span>
              <span />
            </button>
          </li>
        ))}
        {results.length === 0 ? <li className="muted small">No matches.</li> : null}
      </ul>
    </div>
  );
}

/** Parses an optional number field; returns undefined when the text isn't a number. */
export function parseOptionalNumber(s: string): number | null | undefined {
  const t = s.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/** A password box with a button that shows or hides what was typed. */
export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: 'current-password' | 'new-password';
  invalid?: boolean;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="password-input">
      <input
        id={id}
        className="input"
        type={shown ? 'text' : 'password'}
        autoComplete={autoComplete}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={invalid || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        className="password-toggle"
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
        aria-controls={id}
        onClick={() => setShown((v) => !v)}
      >
        <Icon name={shown ? 'eyeOff' : 'eye'} />
      </button>
    </div>
  );
}
