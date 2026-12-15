import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { repo } from '../../db/repo';
import type { Fragrance } from '../../domain/types';
import { DEFAULT_TOLERANCE, type Pixels } from '../../photos/cutout';
import { suggest, type CatalogItem } from '../../photos/catalog';
import { fetchImage } from '../../photos/fetch';
import { decode, encode, prepare, render, type Prepared } from '../../photos/image';
import { usePref } from '../library';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { errorText, useToast } from './Toast';

interface Source {
  pixels: Pixels;
  credit: string | null;
  source: string | null;
}

/**
 * Add or change a fragrance's photo: choose one from the device, find one online, or paste a
 * link; then remove the background (adjustable, with taps for leftovers) and save.
 */
export function PhotoSheet({ open, fragrance, onClose }: { open: boolean; fragrance: Fragrance; onClose: () => void }) {
  const [src, setSrc] = useState<Source | null>(null);
  useEffect(() => {
    if (!open) setSrc(null);
  }, [open]);
  return (
    <Sheet open={open} title={src ? 'Adjust photo' : fragrance.photo_id ? 'Change photo' : 'Add a photo'} onClose={onClose}>
      {src ? (
        <PhotoEditor fragrance={fragrance} source={src} onBack={() => setSrc(null)} onDone={onClose} />
      ) : (
        <PhotoSource fragrance={fragrance} onPicked={setSrc} onClose={onClose} />
      )}
    </Sheet>
  );
}

function PhotoSource({ fragrance, onPicked, onClose }: { fragrance: Fragrance; onPicked: (s: Source) => void; onClose: () => void }) {
  const toast = useToast();
  const [fragellaKey] = usePref<string>('fragellaKey', '');
  const fileRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(`${fragrance.house} ${fragrance.name}`.trim());
  const [results, setResults] = useState<CatalogItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');

  const search = async (q: string, signal?: AbortSignal) => {
    setSearching(true);
    setError(null);
    try {
      const r = await suggest(q, { fragellaKey, signal });
      setResults(r.items.filter((i) => i.image));
      if (r.warnings.length) setError(r.warnings.join(' '));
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
    if (!navigator.onLine) return;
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
      await repo.removePhoto(fragrance.id);
      toast.show('Photo removed');
      onClose();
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
        {fragrance.photo_id ? (
          <button type="button" className="btn danger" onClick={() => void remove()}>
            <Icon name="trash" /> Remove photo
          </button>
        ) : null}
      </div>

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
        <p className="hint">
          Searches Open Beauty Facts{fragellaKey ? ' and Fragella' : ''}.{' '}
          {fragellaKey ? '' : 'Add a Fragella key in Settings for niche houses.'}
        </p>
      </form>

      {searching ? <p className="muted">Looking for photos…</p> : null}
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

function PhotoEditor({
  fragrance,
  source,
  onBack,
  onDone,
}: {
  fragrance: Fragrance;
  source: Source;
  onBack: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [removeBg, setRemoveBg] = useState(true);
  const [tolerance, setTolerance] = useState(DEFAULT_TOLERANCE);
  const [seeds, setSeeds] = useState<[number, number][]>([]);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // re-cut shortly after the slider stops moving
  useEffect(() => {
    const t = setTimeout(() => setPrepared(prepare(source.pixels, removeBg, tolerance, seeds)), 60);
    return () => clearTimeout(t);
  }, [source, removeBg, tolerance, seeds]);

  // the preview shows the whole frame (uncropped) so taps line up with the image
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !prepared) return;
    const full = render({ ...prepared, cut: prepared.cut && { ...prepared.cut, bbox: null } }, 700);
    c.width = full.width;
    c.height = full.height;
    c.getContext('2d')?.drawImage(full, 0, 0);
  }, [prepared]);

  const tap = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!removeBg) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * source.pixels.width;
    const y = ((e.clientY - rect.top) / rect.height) * source.pixels.height;
    setSeeds((s) => [...s, [x, y]]);
  };

  const save = async () => {
    if (!prepared) return;
    setSaving(true);
    try {
      const { bytes, type } = await encode(render(prepared));
      await repo.setPhoto(fragrance.id, bytes, type, source.credit, source.source);
      toast.show('Photo saved');
      onDone();
    } catch (e) {
      toast.error(e);
      setSaving(false);
    }
  };

  const cut = prepared?.cut;
  const busy = removeBg && cut && cut.borderAgreement < 0.6;
  return (
    <div className="form-grid">
      <div className="photo-stage checker">
        <canvas
          ref={canvasRef}
          onPointerUp={tap}
          role="img"
          aria-label={removeBg ? 'Preview. Tap any leftover background to remove it.' : 'Preview'}
          style={{ cursor: removeBg ? 'crosshair' : 'default' }}
        />
      </div>
      {busy ? (
        <p className="hint" role="status">
          This photo has a busy background. Tap the parts to remove, or switch background removal off.
        </p>
      ) : removeBg ? (
        <p className="hint">Tap any leftover background to remove it.</p>
      ) : null}
      <label className="check">
        <input type="checkbox" checked={removeBg} onChange={(e) => setRemoveBg(e.target.checked)} /> Remove background
      </label>
      {removeBg ? (
        <div className="field">
          <label htmlFor="photo-tol" className="label">
            How much to remove
          </label>
          <input id="photo-tol" type="range" min={2} max={40} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} />
          {seeds.length ? (
            <div className="row">
              <button type="button" className="btn small" onClick={() => setSeeds((s) => s.slice(0, -1))}>
                <Icon name="undo" /> Undo tap
              </button>
              <button type="button" className="btn small quiet" onClick={() => setSeeds([])}>
                Clear taps
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {source.credit ? <p className="hint">Photo: {source.credit}</p> : null}
      <div className="row">
        <button type="button" className="btn primary" onClick={() => void save()} disabled={!prepared || saving}>
          <Icon name="check" /> {saving ? 'Saving…' : 'Save photo'}
        </button>
        <button type="button" className="btn" onClick={onBack} disabled={saving}>
          Back
        </button>
      </div>
    </div>
  );
}
