import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { repo } from '../../db/repo';
import type { Fragrance, PhotoType } from '../../domain/types';
import { DEFAULT_TOLERANCE, type Pixels } from '../../photos/cutout';
import { suggest, type CatalogItem } from '../../photos/catalog';
import { fetchImage } from '../../photos/fetch';
import { chooseMethod, decode, encode, KEEP_BRUSH, prepare, render, type CutMethod, type Prepared } from '../../photos/image';
import { segment } from '../../photos/segment';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { errorText, useToast } from './Toast';
import { perfumeDbSource } from '../../photos/perfumeDb';

interface Source {
  pixels: Pixels;
  credit: string | null;
  source: string | null;
}

export interface PhotoResult {
  bytes: ArrayBuffer;
  type: PhotoType;
  credit: string | null;
  source: string | null;
  cutOut: boolean;
}

interface PhotoSheetProps {
  open: boolean;
  /** what to look up online straight away, e.g. "Sospiro Vibrato" */
  query: string;
  hasPhoto: boolean;
  onSave: (p: PhotoResult) => Promise<void>;
  onRemove: () => Promise<void>;
  onClose: () => void;
}

/**
 * Add or change a photo: choose one from the device, find one online, or paste a link; then
 * remove the background (adjustable, with taps for leftovers) and save. Works before the
 * fragrance exists (the Add form keeps the result until it's saved).
 */
export function PhotoSheet({ open, query, hasPhoto, onSave, onRemove, onClose }: PhotoSheetProps) {
  const [src, setSrc] = useState<Source | null>(null);
  useEffect(() => {
    if (!open) setSrc(null);
  }, [open]);
  return (
    <Sheet open={open} title={src ? 'Adjust photo' : hasPhoto ? 'Change photo' : 'Add a photo'} onClose={onClose}>
      {src ? (
        <PhotoEditor
          source={src}
          onBack={() => setSrc(null)}
          onSave={async (p) => {
            await onSave(p);
            onClose();
          }}
        />
      ) : (
        <PhotoSource
          initialQuery={query}
          hasPhoto={hasPhoto}
          onPicked={setSrc}
          onRemove={async () => {
            await onRemove();
            onClose();
          }}
        />
      )}
    </Sheet>
  );
}

/** The photo sheet for a saved fragrance: changes apply straight away. */
export function FragrancePhotoSheet({ open, fragrance, onClose }: { open: boolean; fragrance: Fragrance; onClose: () => void }) {
  const toast = useToast();
  return (
    <PhotoSheet
      open={open}
      query={`${fragrance.house} ${fragrance.name}`.trim()}
      hasPhoto={fragrance.photo_id !== null}
      onClose={onClose}
      onSave={async (p) => {
        await repo.setPhoto(fragrance.id, p.bytes, p.type, p.credit, p.source);
        toast.show('Photo saved');
      }}
      onRemove={async () => {
        await repo.removePhoto(fragrance.id);
        toast.show('Photo removed');
      }}
    />
  );
}

function PhotoSource({
  initialQuery,
  hasPhoto,
  onPicked,
  onRemove,
}: {
  initialQuery: string;
  hasPhoto: boolean;
  onPicked: (s: Source) => void;
  onRemove: () => Promise<void>;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<CatalogItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');

  const search = async (q: string, signal?: AbortSignal) => {
    setSearching(true);
    setError(null);
    try {
      const r = await suggest(q, { perfumeDb: perfumeDbSource, signal });
      setResults(r.items.filter((i) => i.image));
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setResults([]);
      setError(errorText(e));
    } finally {
      if (!signal?.aborted) setSearching(false);
    }
  };

  // look it up straight away, as a video player fetches subtitles
  useEffect(() => {
    if (!perfumeDbSource || !navigator.onLine || query.trim().length < 3) return;
    const ctl = new AbortController();
    void search(query, ctl.signal);
    return () => ctl.abort();
    // only on open; later searches come from the form
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = async (what: string, get: () => Promise<Blob>, credit: string | null, source: string | null) => {
    setLoading(what);
    setError(null);
    try {
      const pixels = await decode(await get());
      onPicked({ pixels, credit, source });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(null);
    }
  };

  const remove = async () => {
    try {
      await onRemove();
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <div className="form-grid">
      <div className="row">
        <button type="button" className="btn primary" onClick={() => fileRef.current?.click()} disabled={loading !== null}>
          <Icon name="image" /> Choose a photo
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          aria-label="Photo file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void load('file', async () => file, null, null);
          }}
        />
        {hasPhoto ? (
          <button type="button" className="btn danger" onClick={() => void remove()}>
            <Icon name="trash" /> Remove photo
          </button>
        ) : null}
      </div>

      {perfumeDbSource ? (
        <form
          className="field"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void search(query);
          }}
        >
          <label htmlFor="photo-q" className="label">
            Find it online
          </label>
          <div className="row nowrap">
            <input
              id="photo-q"
              className="input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              enterKeyHint="search"
            />
            <button type="submit" className="btn" disabled={searching}>
              <Icon name="search" /> Search
            </button>
          </div>
          <p className="hint">Searches your perfume database. Not there? Choose your own photo, or paste a picture’s address.</p>
        </form>
      ) : null}

      {searching ? (
        <p className="muted row">
          <span className="spinner small" aria-hidden="true" /> Looking for photos…
        </p>
      ) : null}
      {results && !searching ? (
        results.length ? (
          <ul className="photo-results" aria-label="Photos found">
            {results.map((r) => (
              <li key={r.key}>
                <button
                  type="button"
                  onClick={() => void load(r.key, () => fetchImage(r.image!), r.credit, r.source)}
                  disabled={loading !== null}
                  aria-label={`Use the photo of ${r.house} ${r.name}`}
                >
                  <img src={r.thumb ?? r.image!} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  <span className="name">{r.name}</span>
                  <span className="meta">{r.house}</span>
                  {loading === r.key ? <span className="meta">Loading…</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No photos found for that. Try fewer words, or choose a photo of your own bottle.</p>
        )
      ) : null}

      <form
        className="field"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          const url = link.trim();
          if (url) void load('link', () => fetchImage(url), null, /^https:\/\/\S+$/.test(url) ? url : null);
        }}
      >
        <label htmlFor="photo-link" className="label">
          Or paste a picture’s address
        </label>
        <div className="row nowrap">
          <input
            id="photo-link"
            className="input"
            type="url"
            inputMode="url"
            placeholder="https://…"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
          <button type="submit" className="btn" disabled={loading !== null || !link.trim()}>
            {loading === 'link' ? 'Loading…' : 'Load'}
          </button>
        </div>
      </form>

      {loading === 'file' ? <p className="muted">Reading the photo…</p> : null}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const METHODS: { value: CutMethod; label: string }[] = [
  { value: 'smart', label: 'Smart' },
  { value: 'backdrop', label: 'Plain backdrop' },
  { value: 'none', label: 'Keep background' },
];

function PhotoEditor({ source, onBack, onSave }: { source: Source; onBack: () => void; onSave: (p: PhotoResult) => Promise<void> }) {
  const toast = useToast();
  // backdrop fill when the photo has a clean plain backdrop, the smart remover for anything else
  const [method, setMethod] = useState<CutMethod>(() => chooseMethod(source.pixels).method);
  const [tolerance, setTolerance] = useState(DEFAULT_TOLERANCE);
  const [taps, setTaps] = useState<{ x: number; y: number; keep: boolean; stroke: number }[]>([]);
  const strokes = useRef(0);
  const [tapKeeps, setTapKeeps] = useState(false);
  const seeds = useMemo(() => taps.filter((t) => !t.keep).map((t) => [t.x, t.y] as [number, number]), [taps]);
  const keeps = useMemo(() => taps.filter((t) => t.keep).map((t) => [t.x, t.y] as [number, number]), [taps]);
  const [smart, setSmart] = useState<
    { state: 'idle' | 'working' } | { state: 'ready'; alpha: Uint8ClampedArray } | { state: 'failed'; message: string }
  >({
    state: 'idle',
  });
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // run the smart remover once, when it's first needed ("Try again" sets it back to idle)
  const unmounted = useRef(false);
  useEffect(
    () => () => {
      unmounted.current = true;
    },
    [],
  );
  useEffect(() => {
    if (method !== 'smart' || smart.state !== 'idle') return;
    setSmart({ state: 'working' });
    // no cleanup here: the state change above re-runs this effect, and that mustn't drop the result
    segment(source.pixels).then(
      (alpha) => !unmounted.current && setSmart({ state: 'ready', alpha }),
      (e: unknown) => !unmounted.current && setSmart({ state: 'failed', message: errorText(e) }),
    );
  }, [method, smart.state, source]);

  // re-cut shortly after the slider stops moving
  const smartAlpha = smart.state === 'ready' ? smart.alpha : null;
  const waiting = method === 'smart' && !smartAlpha;
  useEffect(() => {
    if (waiting) return;
    const t = setTimeout(() => setPrepared(prepare(source.pixels, { method, tolerance, seeds, keeps }, smartAlpha)), 60);
    return () => clearTimeout(t);
  }, [source, method, tolerance, seeds, keeps, smartAlpha, waiting]);

  // the preview shows the whole frame (uncropped) so taps line up with the image
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !prepared) return;
    const full = render({ ...prepared, cut: prepared.cut && { ...prepared.cut, bbox: null } }, 700);
    c.width = full.width;
    c.height = full.height;
    c.getContext('2d')?.drawImage(full, 0, 0);
  }, [prepared]);

  const removing = method !== 'none';
  const toImage = (e: PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * source.pixels.width,
      y: ((e.clientY - rect.top) / rect.height) * source.pixels.height,
    };
  };
  // "remove" is a tap (it fills the area around it); "bring back" is a brush you can drag
  const brushing = useRef(false);
  const brushStep = Math.max(source.pixels.width, source.pixels.height) * KEEP_BRUSH * 0.5;
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!removing || waiting || !tapKeeps) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    brushing.current = true;
    const stroke = ++strokes.current;
    const pt = toImage(e); // now: the event's target is gone by the time React runs the updater
    setTaps((t) => [...t, { ...pt, keep: true, stroke }]);
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!brushing.current) return;
    const pt = toImage(e);
    setTaps((t) => {
      const last = t[t.length - 1];
      return !last || Math.hypot(last.x - pt.x, last.y - pt.y) < brushStep ? t : [...t, { ...pt, keep: true, stroke: last.stroke }];
    });
  };
  const up = (e: PointerEvent<HTMLCanvasElement>) => {
    if (brushing.current) {
      brushing.current = false;
      return;
    }
    if (!removing || waiting) return;
    const stroke = ++strokes.current;
    const pt = toImage(e);
    setTaps((t) => [...t, { ...pt, keep: false, stroke }]);
  };

  const save = async () => {
    if (waiting) return;
    setSaving(true);
    try {
      // from the current settings, not the preview: that refreshes a moment after each change
      const final = prepare(source.pixels, { method, tolerance, seeds, keeps }, smartAlpha);
      const { bytes, type } = await encode(render(final));
      await onSave({ bytes, type, credit: source.credit, source: source.source, cutOut: removing && final.cut !== null });
    } catch (e) {
      toast.error(e);
      setSaving(false);
    }
  };

  const cut = prepared?.cut;
  const busy = method === 'backdrop' && cut && cut.borderAgreement < 0.6;
  return (
    <div className="form-grid">
      <div className="photo-stage checker" data-state={waiting ? 'working' : 'ready'}>
        <canvas
          ref={canvasRef}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          role="img"
          aria-label={removing ? 'Preview. Tap any leftover background to remove it.' : 'Preview'}
          style={{ cursor: removing ? 'crosshair' : 'default' }}
        />
        {waiting && smart.state !== 'failed' ? (
          <div className="stage-overlay" role="status">
            <span className="spinner" aria-hidden="true" /> Finding the bottle…
          </div>
        ) : null}
      </div>
      {smart.state === 'failed' && method === 'smart' ? (
        <p className="error" role="alert">
          {smart.message}{' '}
          <button type="button" className="btn small" onClick={() => setSmart({ state: 'idle' })}>
            Try again
          </button>
        </p>
      ) : busy ? (
        <p className="hint" role="status">
          This photo has a busy background. Try Smart, or tap the parts to remove.
        </p>
      ) : removing && !waiting ? (
        <p className="hint">Tap leftover background to remove it, or switch to “Brings back” and drag over a part that went missing.</p>
      ) : null}
      <div className="field">
        <span className="label" id="cut-method">
          Background
        </span>
        <div className="segmented" role="group" aria-labelledby="cut-method">
          {METHODS.map((m) => (
            <button
              key={m.value}
              type="button"
              aria-pressed={method === m.value}
              onClick={() => {
                setMethod(m.value);
                setTaps([]);
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      {removing ? (
        <div className="field">
          {method === 'backdrop' ? (
            <>
              <label htmlFor="photo-tol" className="label">
                How much to remove
              </label>
              <input
                id="photo-tol"
                type="range"
                min={2}
                max={40}
                value={tolerance}
                onChange={(e) => setTolerance(Number(e.target.value))}
              />
            </>
          ) : null}
          <span className="label" id="tap-mode">
            A tap
          </span>
          <div className="segmented" role="group" aria-labelledby="tap-mode">
            <button type="button" aria-pressed={!tapKeeps} onClick={() => setTapKeeps(false)}>
              Removes
            </button>
            <button type="button" aria-pressed={tapKeeps} onClick={() => setTapKeeps(true)}>
              Brings back (drag)
            </button>
          </div>
          {taps.length ? (
            <div className="row">
              <button
                type="button"
                className="btn small"
                onClick={() => setTaps((t) => t.filter((p) => p.stroke !== t[t.length - 1]?.stroke))}
              >
                <Icon name="undo" /> Undo
              </button>
              <button type="button" className="btn small quiet" onClick={() => setTaps([])}>
                Clear taps
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {source.credit ? <p className="hint">Photo: {source.credit}</p> : null}
      <div className="row">
        <button type="button" className="btn primary" onClick={() => void save()} disabled={!prepared || saving || waiting}>
          <Icon name="check" /> {saving ? 'Saving…' : 'Save photo'}
        </button>
        <button type="button" className="btn" onClick={onBack} disabled={saving}>
          Back
        </button>
      </div>
    </div>
  );
}
