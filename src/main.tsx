import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource-variable/manrope';
import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-ext-500.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-ext-600.css';
import './styles.css';
import { App } from './App';
import { db } from './db/db';
import { startPlatform } from './platform';
import { hideSplash } from './ui/splash';
import { startTheme } from './ui/theme';

if (import.meta.env.PROD && !import.meta.env.VITE_NATIVE) {
  // Caches the app shell so Sillage opens with no connection; updates apply on next launch.
  registerSW({ immediate: true });
}

startPlatform();
startTheme();
// normally hidden as soon as the shelf has loaded (App.tsx); this is the fallback if it never does
window.setTimeout(hideSplash, 6000);

// Fragella lookups were removed; don't keep a third-party API key some users saved earlier.
db.meta.delete('pref:fragellaKey').catch((e: unknown) => console.warn('Couldn’t remove the old Fragella key', e));

// Ask the browser not to evict IndexedDB under storage pressure.
void navigator.storage?.persist?.().catch(() => undefined);

const root = document.getElementById('root');
if (!root) throw new Error('#root missing from index.html');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
