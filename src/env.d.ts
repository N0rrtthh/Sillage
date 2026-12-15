/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** Where emailed sign-in links land; needed in the Android app, which has no web address of its own. */
  readonly VITE_PUBLIC_URL?: string;
  /** Injected by vite.config.ts. */
  readonly VITE_APP_VERSION: string;
  /** True in the Android (Capacitor) build. Injected by vite.config.ts. */
  readonly VITE_NATIVE: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
