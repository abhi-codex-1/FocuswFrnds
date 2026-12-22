import { createRemoteJWKSet, decodeProtectedHeader, errors, jwtVerify, type JWTPayload } from 'jose';
import { LIMITS, type User } from '../shared/protocol.ts';
import { cleanText } from './util.ts';

/**
 * Turns a Supabase sign-in token into the person it belongs to, or null if it isn't a valid one.
 * Throws when Supabase can't be reached, which is different from a bad token.
 */
export function supabaseIdentity(projectUrl: string, publishableKey: string): (token: unknown) => Promise<User | null> {
  const issuer = `${projectUrl.replace(/\/+$/, '')}/auth/v1`;
  // Supabase's public keys, fetched once and again when it starts signing with a new one.
  const keys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));

  /** Projects still on a shared secret can only be checked by asking Supabase. */
  const ask = async (token: string): Promise<JWTPayload | null> => {
    const r = await fetch(`${issuer}/user`, { headers: { apikey: publishableKey, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
    if (r.status === 401 || r.status === 403) return null;
    if (!r.ok) throw new Error(`Supabase answered ${r.status}`);
    const u = await r.json();
    return { sub: u.id, role: u.role ?? 'authenticated', is_anonymous: u.is_anonymous, user_metadata: u.user_metadata };
  };

  return async (token) => {
    if (typeof token !== 'string' || !token || token.length > 8192) return null;
    let alg: string | undefined;
    try {
      ({ alg } = decodeProtectedHeader(token));
    } catch {
      return null;
    }
    let claims: JWTPayload | null;
    try {
      claims = alg === 'HS256'
        ? await ask(token)
        : (await jwtVerify(token, keys, { issuer, audience: 'authenticated', algorithms: ['ES256', 'RS256', 'EdDSA'] })).payload;
    } catch (e) {
      // A bad token is just "no". Not reaching Supabase is an error.
      if (e instanceof errors.JOSEError && !(e instanceof errors.JWKSTimeout)) return null;
      throw e;
    }
    // Signed-in people only: not Supabase's guest sign-ins, and not its server keys.
    if (!claims || typeof claims.sub !== 'string' || claims.role !== 'authenticated' || claims.is_anonymous === true) return null;
    const meta = claims.user_metadata as { name?: unknown } | undefined;
    return { id: claims.sub, name: cleanText(meta?.name, LIMITS.name) || 'Someone' };
  };
}
