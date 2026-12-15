import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.n0rrtthh.sillage',
  appName: 'Sillage',
  // built by `npm run android:build` (SILLAGE_TARGET=android: root base, no service worker)
  webDir: 'dist',
  backgroundColor: '#faf7f5',
  plugins: {
    SystemBars: {
      // edge-to-edge with env(safe-area-inset-*) filled in; index.html already uses viewport-fit=cover
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
      style: 'DEFAULT',
    },
  },
};

export default config;
