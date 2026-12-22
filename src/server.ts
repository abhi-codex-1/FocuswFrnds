/**
 * Where the room server is. Empty when this page comes from that same server, as on your computer.
 * Set VITE_SERVER_URL when the page is hosted apart from it, as on Vercel with the server on Render.
 */
export const SERVER = (import.meta.env.VITE_SERVER_URL ?? '').trim().replace(/\/+$/, '');

/**
 * Supabase's address and public key, when they're built into the page. Then signing in never waits
 * for the room server, which on a free plan may be asleep. Otherwise the server hands them out.
 */
export const BUILT_IN_SUPABASE = {
  url: (import.meta.env.VITE_SUPABASE_URL ?? '').trim(),
  key: (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim(),
};
