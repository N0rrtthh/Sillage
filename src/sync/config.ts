/** Read at build time. When either is missing the app runs fully local and never loads the Supabase client. */
export const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || undefined;
export const supabaseKey =
  ((import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined) || undefined;
export const cloudConfigured = Boolean(supabaseUrl && supabaseKey);
