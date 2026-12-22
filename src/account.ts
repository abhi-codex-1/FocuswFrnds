import { createClient, type AuthError, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import type { User } from '../shared/protocol';
import { BUILT_IN_SUPABASE, SERVER } from './server';

// 'implicit' lets a confirmation link work even when it's opened in another browser, such as a mail app's.
const connect = (url: string, key: string) =>
  createClient(url, key, { auth: { flowType: 'implicit', detectSessionInUrl: true, persistSession: true } });

/**
 * Supabase's address and public key: built into the page when it's hosted on its own, otherwise
 * from our server, so they can change without a rebuild.
 */
// Kept on globalThis so live reloads while developing don't start a second client.
const kept = globalThis as { focusSupabase?: Promise<SupabaseClient | string> | null };
function supabase(): Promise<SupabaseClient | string> {
  const { url, key } = BUILT_IN_SUPABASE;
  if (url && key) return (kept.focusSupabase ??= Promise.resolve(connect(url, key)));
  kept.focusSupabase ??= fetch(`${SERVER}/api/config`).then(async (r) => {
    const got = await r.json();
    if (!r.ok) return got.error as string;
    return connect(got.url, got.key);
  }).catch(() => {
    kept.focusSupabase = null;
    return OFFLINE;
  });
  return kept.focusSupabase;
}

const OFFLINE = "Couldn't reach the server. Check your connection and try again.";
/** Signing in before clicking the confirmation link. The page offers to send it again. */
export const NOT_CONFIRMED = 'Confirm your email first: open the link we sent you.';

/** Supabase's errors, in our words. */
function explain(e: AuthError): string {
  switch (e.code) {
    case 'invalid_credentials': return "That email and password don't match.";
    case 'user_already_exists':
    case 'email_exists': return 'There is already an account with that email. Sign in instead.';
    case 'email_not_confirmed': return NOT_CONFIRMED;
    case 'weak_password': return `Choose a stronger password. ${e.message}`;
    case 'email_address_invalid': return "That email address doesn't look right.";
    case 'email_address_not_authorized': return "We can't send email to that address yet. Ask whoever runs this site.";
    case 'over_email_send_rate_limit': return 'Too many emails were sent just now. Try again in an hour.';
    case 'over_request_rate_limit': return 'Too many tries. Wait a few minutes and try again.';
    case 'same_password': return 'Choose a password you have not used here before.';
    default:
      if (/sending .*email/i.test(e.message)) return "We couldn't send the email. Whoever runs this site needs to check its email settings in Supabase.";
      return e.status === 0 || !e.status ? OFFLINE : e.message;
  }
}

const person = (s: Session | null): User | null => {
  if (!s) return null;
  const name = s.user.user_metadata?.name;
  return { id: s.user.id, name: typeof name === 'string' && name.trim() ? name.trim() : 'Someone' };
};

export interface AccountHandle {
  /** Undefined until we know who you are. */
  user: User | null | undefined;
  /** Why signing in can't work at all, such as Supabase not being set up. */
  broken: string | null;
  /** They opened a password reset link, and need to choose a new password. */
  recovering: boolean;
  /** These return what went wrong, or null. `signUp` may instead say the person must confirm their email. */
  signIn(p: { email: string; password: string }): Promise<string | null>;
  signUp(p: { name: string; email: string; password: string }): Promise<string | null | 'confirm'>;
  forgot(email: string): Promise<string | null>;
  /** Sends the confirmation or password reset email again. */
  resend(email: string, kind: 'confirm' | 'reset'): Promise<string | null>;
  newPassword(password: string): Promise<string | null>;
  signOut(): Promise<string | null>;
  /** A current sign-in token, for the room server. */
  token(): Promise<string | null>;
}

export function useAccount(): AccountHandle {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [broken, setBroken] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    let stop = () => {};
    let gone = false;
    void supabase().then((sb) => {
      if (gone) return;
      if (typeof sb === 'string') {
        setBroken(sb);
        return setUser(null);
      }
      // Also fires for sign-ins and sign-outs in this browser's other tabs.
      const { data } = sb.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') setRecovering(true);
        if (event === 'SIGNED_OUT') setRecovering(false);
        const next = person(session);
        // Keep the same object when nothing changed, as tokens are refreshed every hour.
        setUser((was) => (was && next && was.id === next.id && was.name === next.name ? was : next));
      });
      stop = () => data.subscription.unsubscribe();
    });
    return () => {
      gone = true;
      stop();
    };
  }, []);

  const run = useCallback(async (go: (sb: SupabaseClient) => Promise<{ error: AuthError | null }>) => {
    const sb = await supabase();
    if (typeof sb === 'string') return sb;
    try {
      const { error } = await go(sb);
      return error ? explain(error) : null;
    } catch {
      return OFFLINE;
    }
  }, []);

  // Links in emails come back to this page, invitation included.
  const here = () => location.origin + location.pathname + location.search;

  return {
    user,
    broken,
    recovering,
    signIn: useCallback((p) => run((sb) => sb.auth.signInWithPassword(p)), [run]),
    signUp: useCallback(async ({ name, email, password }) => {
      let waiting = false;
      const problem = await run(async (sb) => {
        const r = await sb.auth.signUp({ email, password, options: { data: { name: name.trim() }, emailRedirectTo: here() } });
        waiting = !r.error && !r.data.session;
        return r;
      });
      return problem ?? (waiting ? 'confirm' : null);
    }, [run]),
    forgot: useCallback((email) => run((sb) => sb.auth.resetPasswordForEmail(email, { redirectTo: here() })), [run]),
    resend: useCallback((email, kind) => run((sb) => kind === 'reset'
      ? sb.auth.resetPasswordForEmail(email, { redirectTo: here() })
      : sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: here() } })), [run]),
    newPassword: useCallback(async (password) => {
      const problem = await run((sb) => sb.auth.updateUser({ password }));
      if (!problem) setRecovering(false);
      return problem;
    }, [run]),
    signOut: useCallback(() => run((sb) => sb.auth.signOut({ scope: 'local' })), [run]),
    token: useCallback(async () => {
      const sb = await supabase();
      if (typeof sb === 'string') return null;
      // Refreshed first if it has run out.
      const { data } = await sb.auth.getSession();
      return data.session?.access_token ?? null;
    }, []),
  };
}
