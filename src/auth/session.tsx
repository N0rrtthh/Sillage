import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { repo } from '../db/repo';
import { getMeta } from '../db/db';
import { cloudConfigured } from '../sync/config';
import { SyncManager, type SyncState } from '../sync/manager';
import { authRedirectUrl } from '../platform';

export const syncManager = new SyncManager(repo, cloudConfigured);

interface SessionApi {
  configured: boolean;
  /** undefined while the stored session is being read */
  user: User | null | undefined;
  recovering: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ needsConfirmation: boolean }>;
  sendLink: (email: string) => Promise<void>;
  sendReset: (email: string) => Promise<void>;
  setPassword: (password: string) => Promise<void>;
  /** Syncs first. Returns the number of unsynced changes if it refused to sign out. */
  signOut: (opts?: { discardUnsynced?: boolean }) => Promise<{ blocked: number }>;
}

const Ctx = createContext<SessionApi | null>(null);

type SupabaseModule = typeof import('../sync/supabase');
let modPromise: Promise<SupabaseModule> | null = null;
/** Loads the Supabase client the first time it's needed (and only if configured). */
function loadSupabase(): Promise<SupabaseModule> {
  if (!cloudConfigured) return Promise.reject(new Error('Cloud sync is not configured in this build.'));
  modPromise ??= import('../sync/supabase');
  return modPromise;
}
async function need(): Promise<SupabaseClient> {
  return (await loadSupabase()).supabase;
}

/** The signed-in user's current access token (refreshed if needed), for calling PerfumAPI. */
export async function getAccessToken(): Promise<string | null> {
  if (!cloudConfigured) return null;
  const { data } = await (await need()).auth.getSession();
  return data.session?.access_token ?? null;
}

function friendly(e: { message: string; status?: number; code?: string }): Error {
  if (e.status === 0 || /fetch|network/i.test(e.message)) return new Error('Can’t reach the server. Check your connection.');
  if (/invalid login credentials/i.test(e.message)) return new Error('That email and password don’t match.');
  if (/email not confirmed/i.test(e.message)) return new Error('Confirm your email first; check your inbox for the link.');
  return new Error(e.message);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(cloudConfigured ? undefined : null);
  const [recovering, setRecovering] = useState(false);

  const attach = useCallback(async (u: User | null) => {
    setUser(u);
    if (!cloudConfigured) return;
    if (u) {
      const mod = await loadSupabase();
      await repo.claimForUser(u.id);
      syncManager.start(new mod.SupabaseRemote(mod.supabase), u.id, await getMeta<string | null>('lastSyncedAt', null));
    } else {
      repo.userId = null;
      syncManager.start(null, null, null);
    }
  }, []);

  useEffect(() => {
    if (!cloudConfigured) return;
    const unbind = syncManager.bindWindow(window);
    let current: string | null | undefined;
    let unsubscribe: (() => void) | null = null;
    let cancelled = false;
    void loadSupabase()
      .then(({ supabase }) => {
        if (cancelled) return;
        const { data } = supabase.auth.onAuthStateChange((event, session) => {
          if (event === 'PASSWORD_RECOVERY') setRecovering(true);
          const next = session?.user ?? null;
          // Don't call Supabase from inside this callback (it holds an auth lock); defer.
          if ((next?.id ?? null) !== current) {
            current = next?.id ?? null;
            setTimeout(() => void attach(next), 0);
          } else if (next) {
            setUser(next);
          }
        });
        unsubscribe = () => data.subscription.unsubscribe();
      })
      .catch(() => setUser(null));
    return () => {
      cancelled = true;
      unsubscribe?.();
      unbind();
    };
  }, [attach]);

  const api = useMemo<SessionApi>(
    () => ({
      configured: cloudConfigured,
      user,
      recovering,
      async signIn(email, password) {
        const { error } = await (await need()).auth.signInWithPassword({ email, password });
        if (error) throw friendly(error);
      },
      async signUp(email, password) {
        const { data, error } = await (await need()).auth.signUp({ email, password, options: { emailRedirectTo: authRedirectUrl() } });
        if (error) throw friendly(error);
        return { needsConfirmation: !data.session };
      },
      async sendLink(email) {
        const { error } = await (await need()).auth.signInWithOtp({ email, options: { emailRedirectTo: authRedirectUrl() } });
        if (error) throw friendly(error);
      },
      async sendReset(email) {
        const { error } = await (await need()).auth.resetPasswordForEmail(email, { redirectTo: authRedirectUrl() });
        if (error) throw friendly(error);
      },
      async setPassword(password) {
        const { error } = await (await need()).auth.updateUser({ password });
        if (error) throw friendly(error);
        setRecovering(false);
      },
      async signOut(opts) {
        await syncManager.syncNow();
        const pending = await repo.pendingCount();
        if (pending > 0 && !opts?.discardUnsynced) return { blocked: pending };
        const { error } = await (await need()).auth.signOut({ scope: 'local' });
        if (error) throw friendly(error);
        await repo.wipe();
        return { blocked: 0 };
      },
    }),
    [user, recovering],
  );

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useSession(): SessionApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

export function useSyncState(): SyncState {
  const [s, setS] = useState(syncManager.snapshot);
  useEffect(() => syncManager.subscribe(setS), []);
  return s;
}
