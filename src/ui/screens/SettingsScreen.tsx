import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { repo } from '../../db/repo';
import { localDate } from '../../domain/dates';
import { SYNCED_TABLES, type Hemisphere } from '../../domain/types';
import { syncManager, useSession, useSyncState } from '../../auth/session';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { errorText, useToast } from '../components/Toast';
import { useLibrary, usePref, useSeason, useToday } from '../library';
import { findMissingPhotos, type AutofillProgress } from '../../photos/autofill';
import { isNative, saveTextFile } from '../../platform';

function when(iso: string | null): string {
  if (!iso) return 'never';
  const d = new Date(iso);
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function SettingsScreen() {
  const loc = useLocation();
  useEffect(() => {
    if (loc.hash) document.getElementById(loc.hash.slice(1))?.scrollIntoView();
  }, [loc.hash]);
  return (
    <>
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      <AccountSection />
      <PreferencesSection />
      <LookupSection />
      <DataSection />
      <p className="muted small" style={{ marginTop: 28 }}>
        Sillage {import.meta.env.VITE_APP_VERSION ?? ''} · Your data lives on this device
        {useSession().configured ? ' and, when signed in, in your private cloud account' : ''}.
      </p>
    </>
  );
}

// ------------------------------------------------------------------ account

function AccountSection() {
  const session = useSession();
  const sync = useSyncState();
  const toast = useToast();
  const [confirm, setConfirm] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const rejected = useLiveQuery(async () => {
    const out: { table: string; id: string; error: string; label: string }[] = [];
    for (const t of SYNCED_TABLES) {
      const rows = (await db.table(t).where('dirty').equals(1).toArray()) as {
        id: string;
        sync_error?: string | null;
        name?: string;
        fragrance_id?: string;
      }[];
      for (const r of rows) if (r.sync_error) out.push({ table: t, id: r.id, error: r.sync_error, label: r.name ?? t.slice(0, -1) });
    }
    return out;
  }, []);

  if (!session.configured) {
    return (
      <section className="section-card" aria-labelledby="acct-h">
        <h2 id="acct-h">Cloud sync</h2>
        <p style={{ marginTop: 8 }}>
          This copy of Sillage was built without a cloud account, so everything stays on this device. It works fully offline.
        </p>
        <p className="muted small" style={{ marginTop: 8 }}>
          To sync between devices, the app needs a Supabase project: set <code>VITE_SUPABASE_URL</code> and{' '}
          <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> and rebuild. The README explains the steps. Until then, use Export below to back up.
        </p>
      </section>
    );
  }

  if (session.user === undefined) {
    return (
      <section className="section-card">
        <p className="muted">Checking your account…</p>
      </section>
    );
  }

  if (session.recovering) return <NewPasswordSection />;
  if (!session.user) return <SignInSection />;

  const signOut = async (discard: boolean) => {
    setBusy(true);
    try {
      const r = await session.signOut({ discardUnsynced: discard });
      if (r.blocked) setConfirm(r.blocked);
      else {
        setConfirm(null);
        toast.show('Signed out. This device is cleared.');
      }
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const statusText: Record<typeof sync.status, string> = {
    disabled: 'Off',
    signed_out: 'Signed out',
    idle: 'Up to date',
    syncing: 'Syncing…',
    offline: 'Offline; changes are saved here and will sync when you reconnect',
    error: 'Needs attention',
  };

  return (
    <section className="section-card" aria-labelledby="acct-h" id="sync">
      <h2 id="acct-h">Account and sync</h2>
      <dl className="kv" style={{ marginTop: 12 }}>
        <dt>Signed in as</dt>
        <dd>{session.user.email}</dd>
        <dt>Status</dt>
        <dd>
          <span className="badge" data-s={sync.status}>
            <i /> {statusText[sync.status]}
          </span>
        </dd>
        <dt>Last synced</dt>
        <dd>{when(sync.lastSyncedAt)}</dd>
        <dt>Waiting to sync</dt>
        <dd>{sync.pending === 0 ? 'Nothing' : `${sync.pending} change${sync.pending === 1 ? '' : 's'}`}</dd>
      </dl>
      {sync.lastError ? (
        <p className="notice warn" style={{ marginTop: 12 }} role="alert">
          {sync.lastError}
        </p>
      ) : null}
      {rejected && rejected.length > 0 ? (
        <div style={{ marginTop: 12 }}>
          <p className="label">The server refused these changes</p>
          <ul className="list" style={{ marginTop: 6 }}>
            {rejected.map((r) => (
              <li key={r.id} className="notice small">
                <b>{r.label}</b>: {r.error}
              </li>
            ))}
          </ul>
          <p className="muted small" style={{ marginTop: 6 }}>
            They stay on this device and are retried each sync. Editing the item usually fixes it.
          </p>
        </div>
      ) : null}
      <div className="row" style={{ marginTop: 16 }}>
        <button type="button" className="btn primary" disabled={sync.status === 'syncing'} onClick={() => void syncManager.syncNow()}>
          <Icon name="refresh" /> Sync now
        </button>
        <button
          type="button"
          className="btn"
          disabled={sync.status === 'syncing'}
          onClick={() => void syncManager.fullResync().then(() => toast.show('Re-read everything from the cloud'))}
        >
          Full resync
        </button>
        <button type="button" className="btn danger" disabled={busy} onClick={() => void signOut(false)}>
          Sign out
        </button>
      </div>
      <Sheet open={confirm !== null} title="Sign out anyway?" onClose={() => setConfirm(null)}>
        <p>
          {confirm} change{confirm === 1 ? ' hasn’t' : 's haven’t'} reached the cloud yet, probably because you’re offline. Signing out
          clears this device, so
          {confirm === 1 ? ' it' : ' they'} would be lost.
        </p>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={() => setConfirm(null)}>
            Stay signed in
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void signOut(true)}>
            Sign out and discard
          </button>
        </div>
      </Sheet>
    </section>
  );
}

function SignInSection() {
  const session = useSession();
  const toast = useToast();
  const [mode, setMode] = useState<'signin' | 'signup' | 'link' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useLibrary()?.fragrances.length ?? 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email address.');
    if ((mode === 'signin' || mode === 'signup') && password.length < (mode === 'signup' ? 8 : 1)) {
      return setError(mode === 'signup' ? 'Use at least 8 characters for your password.' : 'Enter your password.');
    }
    setBusy(true);
    try {
      if (mode === 'signin') {
        await session.signIn(email.trim(), password);
        toast.show('Signed in. Syncing…');
      } else if (mode === 'signup') {
        const r = await session.signUp(email.trim(), password);
        if (r.needsConfirmation) setInfo('Check your inbox and open the confirmation link, then sign in.');
        else toast.show('Account created. Syncing…');
      } else if (mode === 'link') {
        await session.sendLink(email.trim());
        setInfo('Sign-in link sent. Open it on this device.');
      } else {
        await session.sendReset(email.trim());
        setInfo(
          isNative
            ? 'If that email has an account, a reset link is on its way. Choose a new password from the link, then sign in here.'
            : 'If that email has an account, a reset link is on its way.',
        );
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const titles = { signin: 'Sign in', signup: 'Create account', link: 'Email me a link', reset: 'Reset password' } as const;
  return (
    <section className="section-card" aria-labelledby="acct-h" id="sync">
      <h2 id="acct-h">Back up and sync</h2>
      <p className="muted" style={{ marginTop: 6 }}>
        Sign in to keep your shelf safe in the cloud and use it on all your devices.
        {pending > 0 ? ` The ${pending} fragrance${pending === 1 ? '' : 's'} on this device will be added to your account.` : ''}
      </p>
      <div className="segmented" role="group" aria-label="Account action" style={{ marginTop: 14 }}>
        {/* in the app an emailed link would sign in the browser, not the app */}
        {(isNative ? (['signin', 'signup'] as const) : (['signin', 'signup', 'link'] as const)).map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>
            {titles[m]}
          </button>
        ))}
      </div>
      <form onSubmit={submit} noValidate className="form-grid" style={{ marginTop: 14 }}>
        <div className="field">
          <label htmlFor="auth-email" className="label">
            Email
          </label>
          <input
            id="auth-email"
            className="input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        {mode === 'signin' || mode === 'signup' ? (
          <div className="field">
            <label htmlFor="auth-password" className="label">
              Password {mode === 'signup' ? <span className="hint">at least 8 characters</span> : null}
            </label>
            <input
              id="auth-password"
              className="input"
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        ) : null}
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        {info ? (
          <p className="notice" role="status">
            {info}
          </p>
        ) : null}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          {mode === 'signin' ? (
            <button type="button" className="btn quiet small" onClick={() => setMode('reset')}>
              Forgot password?
            </button>
          ) : (
            <span />
          )}
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'Please wait…' : titles[mode]}
          </button>
        </div>
      </form>
    </section>
  );
}

function NewPasswordSection() {
  const session = useSession();
  const toast = useToast();
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) return setError('Use at least 8 characters.');
    try {
      await session.setPassword(pw);
      toast.show('Password updated');
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <section className="section-card" aria-labelledby="pw-h">
      <h2 id="pw-h">Choose a new password</h2>
      <form onSubmit={submit} noValidate className="form-grid" style={{ marginTop: 12 }}>
        <div className="field">
          <label htmlFor="new-pw" className="label">
            New password
          </label>
          <input
            id="new-pw"
            className="input"
            type="password"
            autoComplete="new-password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
        </div>
        {error ? <p className="error">{error}</p> : null}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="submit" className="btn primary">
            Save password
          </button>
        </div>
      </form>
    </section>
  );
}

// -------------------------------------------------------------- preferences

function PreferencesSection() {
  const today = useToday();
  const { hemisphere, setHemisphere, season } = useSeason(today);
  return (
    <section className="section-card" aria-labelledby="pref-h">
      <h2 id="pref-h">Seasons</h2>
      <p className="muted" style={{ marginTop: 6 }}>
        Suggestions favour fragrances tagged for the current season. It’s {season} where you are.
      </p>
      <p className="label" style={{ marginTop: 12 }}>
        Hemisphere
      </p>
      <div className="segmented" role="group" aria-label="Hemisphere" style={{ marginTop: 6 }}>
        {(['north', 'south'] as Hemisphere[]).map((h) => (
          <button key={h} type="button" aria-pressed={hemisphere === h} onClick={() => void setHemisphere(h)}>
            {h === 'north' ? 'Northern' : 'Southern'}
          </button>
        ))}
      </div>
    </section>
  );
}

// --------------------------------------------------------------------- lookup

function LookupSection() {
  const toast = useToast();
  const lib = useLibrary();
  const [key, setKey] = usePref<string>('fragellaKey', '');
  const [draft, setDraft] = useState('');
  const [reveal, setReveal] = useState(false);
  const [run, setRun] = useState<{ ctl: AbortController; progress: AutofillProgress } | null>(null);
  const missing = lib ? lib.fragrances.filter((f) => !f.photo_id).length : 0;

  const saveKey = async (e: FormEvent) => {
    e.preventDefault();
    const k = draft.trim();
    if (!/^[\w.-]{8,200}$/.test(k)) return toast.show('That doesn’t look like an API key.', { tone: 'error' });
    await setKey(k);
    setDraft('');
    toast.show('Fragella key saved on this device');
  };

  const findAll = async () => {
    if (!lib) return;
    const ctl = new AbortController();
    setRun({ ctl, progress: { done: 0, total: missing, found: 0, current: null } });
    try {
      const r = await findMissingPhotos(repo, lib.fragrances, {
        fragellaKey: key,
        signal: ctl.signal,
        onProgress: (progress) => setRun({ ctl, progress }),
      });
      toast.show(r.found ? `Found ${r.found} of ${r.total} photos` : 'No confident matches found. Add photos from each fragrance’s page.');
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') toast.show('Stopped looking for photos');
      else toast.error(e);
    } finally {
      setRun(null);
    }
  };

  return (
    <section className="section-card" aria-labelledby="lookup-h" id="lookup">
      <h2 id="lookup-h">Fragrance lookup</h2>
      <p className="muted" style={{ marginTop: 6 }}>
        When you add a fragrance, Sillage suggests names as you type and fetches a photo, using Open Beauty Facts (free, mostly mainstream
        bottles). For niche houses and full note pyramids, add a{' '}
        <a href="https://api.fragella.com" target="_blank" rel="noopener noreferrer">
          Fragella
        </a>{' '}
        API key. It stays on this device and is only sent to Fragella.
      </p>
      {key ? (
        <div className="row" style={{ marginTop: 12 }}>
          <span className="pill">Fragella key saved</span>
          <code className="muted">{reveal ? key : `${key.slice(0, 4)}…${key.slice(-4)}`}</code>
          <button type="button" className="btn small quiet" onClick={() => setReveal((r) => !r)}>
            {reveal ? 'Hide' : 'Show'}
          </button>
          <button type="button" className="btn small danger" onClick={() => void setKey('').then(() => toast.show('Key removed'))}>
            Remove key
          </button>
        </div>
      ) : (
        <form className="field" onSubmit={(e) => void saveKey(e)} style={{ marginTop: 12 }}>
          <label htmlFor="fragella-key" className="label">
            Fragella API key <span className="hint">optional</span>
          </label>
          <div className="row nowrap">
            <input
              id="fragella-key"
              className="input"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="submit" className="btn" disabled={!draft.trim()}>
              Save
            </button>
          </div>
        </form>
      )}
      <div style={{ marginTop: 16 }}>
        {run ? (
          <div className="row" role="status">
            <span>
              Looking for photos… {run.progress.done} of {run.progress.total}
              {run.progress.current ? ` (${run.progress.current})` : ''}, {run.progress.found} found
            </span>
            <button type="button" className="btn small" onClick={() => run.ctl.abort()}>
              Stop
            </button>
          </div>
        ) : (
          <>
            <button type="button" className="btn" onClick={() => void findAll()} disabled={missing === 0}>
              <Icon name="wand" /> Find photos for my shelf
            </button>
            <p className="hint" style={{ marginTop: 6 }}>
              {missing === 0
                ? 'Every fragrance has a photo.'
                : `${missing} without a photo. Only clear matches are used; about one search every 7 seconds, as Open Beauty Facts asks.`}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

// --------------------------------------------------------------------- data

function DataSection() {
  const toast = useToast();
  const session = useSession();
  const fileRef = useRef<HTMLInputElement>(null);
  const [erase, setErase] = useState(false);

  const exportData = async () => {
    try {
      const data = await repo.exportAll();
      const saved = await saveTextFile(`sillage-backup-${localDate()}.json`, JSON.stringify(data, null, 2), 'application/json');
      if (!saved) return;
      toast.show(`Exported ${data.fragrances.length} fragrances and ${data.wears.length} wears`);
    } catch (e) {
      toast.error(e);
    }
  };

  const importData = async (file: File) => {
    try {
      if (file.size > 200 * 1024 * 1024) throw new Error('That file is too large to be a Sillage backup.');
      let json: unknown;
      try {
        json = JSON.parse(await file.text());
      } catch {
        throw new Error('That file isn’t valid JSON.');
      }
      const r = await repo.importFile(json);
      toast.show(
        `Imported ${r.fragrances} fragrances, ${r.holdings} ownership entries, ${r.wears} wears, ${r.relations} links and ${r.photos} photos`,
      );
    } catch (e) {
      const msg = errorText(e);
      toast.show(
        /expected|invalid|required/i.test(msg) ? 'That file isn’t a Sillage backup, or it’s damaged. Nothing was imported.' : msg,
        { tone: 'error', ms: 7000 },
      );
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <section className="section-card" aria-labelledby="data-h" id="data">
      <h2 id="data-h">Your data</h2>
      <p className="muted" style={{ marginTop: 6 }}>
        Export a backup file any time. Importing adds a backup’s contents to what’s already here.
      </p>
      <div className="row" style={{ marginTop: 12 }}>
        <button type="button" className="btn" onClick={exportData}>
          <Icon name="download" /> Export backup
        </button>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          <Icon name="upload" /> Import backup
        </button>
        <input
          ref={fileRef}
          id="import-file"
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importData(f);
          }}
        />
        {!session.user ? (
          <button type="button" className="btn danger" onClick={() => setErase(true)}>
            <Icon name="trash" /> Erase this device
          </button>
        ) : null}
      </div>
      <Sheet open={erase} title="Erase everything on this device?" onClose={() => setErase(false)}>
        <p>
          Every fragrance, ownership entry, wear and link on this device will be deleted. This can’t be undone. Export a backup first if you
          might want it back.
        </p>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={() => setErase(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={async () => {
              await repo.wipe();
              setErase(false);
              toast.show('This device is now empty');
            }}
          >
            Erase
          </button>
        </div>
      </Sheet>
    </section>
  );
}
