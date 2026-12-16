import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { getAccessToken, useSession } from '../../auth/session';
import { matchScore, type CatalogItem } from '../../photos/catalog';
import { isFragranticaPage, scrapeBrand, scrapeByUrl, type FetchStage, type PerfumeItem } from '../../photos/perfumeDb';
import { Icon } from './Icon';
import { clearSuggestCache } from './NameSuggest';
import { Sheet } from './Sheet';
import { errorText } from './Toast';

const STAGE: Record<FetchStage, { title: string; detail: string }> = {
  waking: {
    title: 'Waking up your perfume server',
    detail: 'It sleeps when nobody uses it, and takes about a minute to start.',
  },
  scraping: {
    title: 'Fetching from Fragrantica',
    detail: 'Reading the notes, details and photo, then saving them to your database.',
  },
};

/**
 * For perfumes no database has yet: asks your PerfumAPI server to fetch them from Fragrantica,
 * by link (exact) or by house, then offers what came back.
 */
export function FetchSheet({
  open,
  query,
  house,
  onPick,
  onClose,
}: {
  open: boolean;
  query: string;
  house: string;
  onPick: (item: CatalogItem) => void;
  onClose: () => void;
}) {
  const { configured, user } = useSession();
  const [link, setLink] = useState('');
  const [brand, setBrand] = useState(house);
  const [count, setCount] = useState(5);
  const [stage, setStage] = useState<FetchStage | null>(null);
  const [started, setStarted] = useState(0);
  const [now, setNow] = useState(0);
  const [results, setResults] = useState<PerfumeItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) {
      setBrand(house);
      setResults(null);
      setError(null);
    } else ctl.current?.abort();
  }, [open, house]);

  useEffect(() => {
    if (!stage) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [stage]);
  useEffect(() => () => ctl.current?.abort(), []);

  const run = async (job: (token: string, onStage: (s: FetchStage) => void, signal: AbortSignal) => Promise<PerfumeItem[]>) => {
    setError(null);
    setResults(null);
    const token = await getAccessToken().catch(() => null);
    if (!token) {
      setError('Your sign-in has expired. Sign in again in Settings.');
      return;
    }
    const c = new AbortController();
    ctl.current = c;
    const t0 = Date.now();
    setStarted(t0);
    setNow(t0);
    setStage('scraping');
    try {
      const found = await job(token, setStage, c.signal);
      clearSuggestCache();
      // the one that was typed first
      setResults([...found].sort((a, b) => matchScore(b, query) - matchScore(a, query)));
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(errorText(e));
    } finally {
      if (ctl.current === c) ctl.current = null;
      setStage(null);
    }
  };

  const byLink = (e: FormEvent) => {
    e.preventDefault();
    void run((token, onStage, signal) => scrapeByUrl(link, token, onStage, signal));
  };
  const byHouse = (e: FormEvent) => {
    e.preventDefault();
    void run((token, onStage, signal) => scrapeBrand(brand, count, token, onStage, signal));
  };

  const secs = Math.max(0, Math.round((now - started) / 1000));
  return (
    <Sheet open={open} title="Fetch a perfume" onClose={onClose}>
      {!configured ? (
        <p className="muted">
          Fetching new perfumes needs your Supabase project, and this build doesn’t have one. Add it as described in the README, then
          rebuild.
        </p>
      ) : user === null ? (
        <div className="form-grid">
          <p className="muted">Your perfume server only fetches for signed-in users. Sign in, then come back to add “{query}”.</p>
          <div className="row">
            <Link to="/settings#sync" className="btn primary" onClick={onClose}>
              Sign in
            </Link>
          </div>
        </div>
      ) : stage ? (
        <div className="fetch-progress" role="status" aria-live="polite">
          <div className="fetch-orb" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <p className="name">{STAGE[stage].title}…</p>
          <p className="muted small">{STAGE[stage].detail}</p>
          <div className="fetch-steps" aria-hidden="true">
            <i data-on={stage === 'waking' || stage === 'scraping'} />
            <i data-on={stage === 'scraping'} />
          </div>
          <p className="fetch-time">
            {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
          </p>
          <button type="button" className="btn" onClick={() => ctl.current?.abort()}>
            Cancel
          </button>
        </div>
      ) : results ? (
        <div className="form-grid">
          {results.length ? (
            <>
              <p className="muted">
                {results.length === 1
                  ? 'Fetched and saved to your perfume database:'
                  : `Fetched ${results.length} perfumes and saved them to your database:`}
              </p>
              <ul className="fetch-results">
                {results.map((r) => (
                  <li key={r.key}>
                    <article>
                      {r.thumb ? <img src={r.thumb} alt="" referrerPolicy="no-referrer" /> : <span className="thumb-gap" />}
                      <div>
                        <p className="name">{r.name}</p>
                        <p className="meta">
                          {[r.house, r.release_year, r.details.gender].filter(Boolean).join(' · ')}
                          {r.details.rating !== null ? (
                            <>
                              {' · '}
                              <Icon name="star" /> {r.details.rating.toFixed(2)}
                              {r.details.votes ? ` (${r.details.votes.toLocaleString()})` : ''}
                            </>
                          ) : null}
                        </p>
                        {r.notes_top.length + r.notes_heart.length + r.notes_base.length ? (
                          <p className="notes">
                            {[...r.notes_top.slice(0, 3), ...r.notes_heart.slice(0, 3), ...r.notes_base.slice(0, 3)].join(' · ')}
                          </p>
                        ) : null}
                        {r.details.longevity || r.details.sillage ? (
                          <p className="meta">
                            {[
                              r.details.longevity && `Longevity: ${r.details.longevity}`,
                              r.details.sillage && `Sillage: ${r.details.sillage}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        className="btn small primary"
                        onClick={() => {
                          onPick(r);
                          onClose();
                        }}
                        aria-label={`Use ${r.house} ${r.name}`}
                      >
                        Use
                      </button>
                    </article>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted">
              Nothing new came back. It may already be in your database under another name, or the server couldn’t read that page. Try its
              Fragrantica link, or fill in the form by hand.
            </p>
          )}
          <div className="row">
            <button type="button" className="btn" onClick={() => setResults(null)}>
              <Icon name="back" /> Fetch another
            </button>
          </div>
        </div>
      ) : (
        <div className="form-grid">
          <form className="field" onSubmit={byLink}>
            <label htmlFor="fetch-link" className="label">
              Its Fragrantica link
            </label>
            <div className="row nowrap">
              <input
                id="fetch-link"
                className="input"
                type="url"
                inputMode="url"
                placeholder="https://www.fragrantica.com/perfume/…"
                value={link}
                onChange={(e) => setLink(e.target.value)}
              />
              <button type="submit" className="btn primary" disabled={!isFragranticaPage(link)}>
                Fetch
              </button>
            </div>
            <p className="hint">
              The quickest way. Search{' '}
              <a href={`https://www.fragrantica.com/search/?query=${encodeURIComponent(query)}`} target="_blank" rel="noreferrer">
                Fragrantica for “{query}”
              </a>
              , open the perfume and copy its address.
            </p>
          </form>
          <p className="or-rule">
            <span>or</span>
          </p>
          <form className="field" onSubmit={byHouse}>
            <label htmlFor="fetch-house" className="label">
              Fetch a house’s perfumes
            </label>
            <div className="row nowrap">
              <input
                id="fetch-house"
                className="input"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. Sospiro"
                autoComplete="off"
              />
              <select className="input fetch-count" aria-label="How many" value={count} onChange={(e) => setCount(Number(e.target.value))}>
                {[3, 5, 10, 20].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn" disabled={!brand.trim()}>
              <Icon name="download" /> Fetch {brand.trim() || 'the house'}’s perfumes
            </button>
            <p className="hint">
              Takes a few seconds per perfume. It fetches the house’s first ones on Fragrantica, so yours may not be among them.
            </p>
          </form>
        </div>
      )}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
    </Sheet>
  );
}
