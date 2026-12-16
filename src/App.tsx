import { useEffect } from 'react';
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { SessionProvider, useSession, useSyncState } from './auth/session';
import { Icon, type IconName } from './ui/components/Icon';
import { ToastProvider } from './ui/components/Toast';
import { LibraryProvider, useLibrary } from './ui/library';
import { ThemeToggle } from './ui/components/ThemeToggle';
import { hideSplash } from './ui/splash';
import { FragranceDetailScreen } from './ui/screens/FragranceDetailScreen';
import { FragranceFormScreen } from './ui/screens/FragranceFormScreen';
import { JournalScreen } from './ui/screens/JournalScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { ShelfScreen } from './ui/screens/ShelfScreen';
import { SpinScreen } from './ui/screens/SpinScreen';
import { TodayScreen } from './ui/screens/TodayScreen';

const NAV: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: '/', label: 'Today', icon: 'today', end: true },
  { to: '/shelf', label: 'Shelf', icon: 'shelf' },
  { to: '/spin', label: 'Roulette', icon: 'spin' },
  { to: '/journal', label: 'Journal', icon: 'journal' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
];

const TITLES: [RegExp, string][] = [
  [/^\/$/, 'Today'],
  [/^\/shelf\/new/, 'Add a fragrance'],
  [/^\/shelf/, 'Shelf'],
  [/^\/f\/[^/]+\/edit/, 'Edit fragrance'],
  [/^\/f\//, 'Fragrance'],
  [/^\/spin/, 'Roulette'],
  [/^\/journal/, 'Journal'],
  [/^\/settings/, 'Settings'],
];

function SyncBadge() {
  const s = useSyncState();
  const { configured, user } = useSession();
  if (!configured || !user) return null;
  const text = { idle: 'Synced', syncing: 'Syncing', offline: 'Offline', error: 'Sync issue', signed_out: '', disabled: '' }[s.status];
  if (!text) return null;
  return (
    <Link
      to="/settings#sync"
      className="badge"
      data-s={s.status}
      aria-label={`Sync status: ${text}${s.pending ? `, ${s.pending} waiting` : ''}`}
    >
      <i /> {text}
      {s.pending && s.status !== 'syncing' ? ` · ${s.pending}` : ''}
    </Link>
  );
}

function Shell() {
  const loc = useLocation();
  const lib = useLibrary();
  useEffect(() => {
    if (lib) hideSplash();
  }, [lib]);
  useEffect(() => {
    const t = TITLES.find(([re]) => re.test(loc.pathname))?.[1];
    document.title = t ? `${t} · Sillage` : 'Sillage';
    if (!loc.hash) window.scrollTo(0, 0);
  }, [loc.pathname, loc.hash]);

  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <span className="brand">
          Sillage
          <ThemeToggle />
        </span>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end}>
            <Icon name={n.icon} />
            <span>{n.label}</span>
          </NavLink>
        ))}
        <div className="sync-dot">
          <SyncBadge />
        </div>
      </nav>
      <main className="main" id="main">
        {/* keyed by path, so each screen plays its entrance */}
        <div className="page" key={loc.pathname}>
          <Routes>
            <Route path="/" element={<TodayScreen />} />
            <Route path="/shelf" element={<ShelfScreen />} />
            <Route path="/shelf/new" element={<FragranceFormScreen />} />
            <Route path="/f/:id" element={<FragranceDetailScreen />} />
            <Route path="/f/:id/edit" element={<FragranceFormScreen />} />
            <Route path="/spin" element={<SpinScreen />} />
            <Route path="/journal" element={<JournalScreen />} />
            <Route path="/settings" element={<SettingsScreen />} />
            <Route
              path="*"
              element={
                <div className="empty">
                  <h2>Page not found</h2>
                  <Link to="/" className="btn">
                    Go to Today
                  </Link>
                </div>
              }
            />
          </Routes>
        </div>
      </main>
    </div>
  );
}

export function App() {
  const base = import.meta.env.BASE_URL;
  return (
    <BrowserRouter basename={base}>
      <ToastProvider>
        <SessionProvider>
          <LibraryProvider>
            <Shell />
          </LibraryProvider>
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
