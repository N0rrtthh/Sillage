import { useSyncExternalStore } from 'react';
import { isNative } from '../platform';

export type ThemePref = 'system' | 'light' | 'dark';
export const THEMES: ThemePref[] = ['system', 'light', 'dark'];
const KEY = 'sillage:theme';
// matches --bg in styles.css: the browser bar and Android status bar blend into the page
const BAR = { light: '#faf7f5', dark: '#160c11' } as const;

const dark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;
const listeners = new Set<() => void>();

/** Kept in localStorage, not the database: index.html reads it before the first paint. */
export function getTheme(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system'; // storage blocked (private mode in some browsers): follow the system
  }
}

export function resolvedTheme(pref = getTheme()): 'light' | 'dark' {
  return pref === 'system' ? (dark() ? 'dark' : 'light') : pref;
}

function paint(pref: ThemePref): void {
  const root = document.documentElement;
  if (pref === 'system') delete root.dataset.theme;
  else root.dataset.theme = pref;
  const mode = resolvedTheme(pref);
  // index.html has one per system scheme; a chosen theme overrides both
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const media = meta.getAttribute('media') ?? '';
    meta.content = pref === 'system' ? BAR[media.includes('dark') ? 'dark' : 'light'] : BAR[mode];
  }
  if (isNative) {
    void import('@capacitor/core').then(({ SystemBars, SystemBarsStyle }) =>
      // "Dark" means light icons for a dark background
      SystemBars.setStyle({ style: mode === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }),
    );
  }
}

/**
 * Switches theme. Where the browser supports view transitions, the new theme spreads out in
 * a circle from the control that was tapped; elsewhere colours cross-fade.
 */
export function setTheme(pref: ThemePref, from?: { x: number; y: number }): void {
  try {
    if (pref === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    // not persisted, but still applied for this visit
  }
  const before = resolvedTheme();
  const change = () => {
    paint(pref);
    listeners.forEach((l) => l());
  };
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (before === resolvedTheme(pref) || reduce) return change();
  if (from && document.startViewTransition) {
    const r = Math.hypot(Math.max(from.x, innerWidth - from.x), Math.max(from.y, innerHeight - from.y));
    const t = document.startViewTransition(change);
    void t.ready.then(() =>
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${from.x}px ${from.y}px)`, `circle(${r}px at ${from.x}px ${from.y}px)`] },
        { duration: 520, easing: 'cubic-bezier(.2,.7,.2,1)', pseudoElement: '::view-transition-new(root)' },
      ),
    );
    return;
  }
  const root = document.documentElement;
  root.classList.add('theme-fade');
  change();
  setTimeout(() => root.classList.remove('theme-fade'), 450);
}

/** Applies the saved theme and follows system changes while it's on "system". */
export function startTheme(): void {
  paint(getTheme());
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getTheme() === 'system') {
      paint('system');
      listeners.forEach((l) => l());
    }
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useTheme(): { pref: ThemePref; mode: 'light' | 'dark' } {
  const pref = useSyncExternalStore(subscribe, getTheme);
  const mode = useSyncExternalStore(subscribe, () => resolvedTheme());
  return { pref, mode };
}
