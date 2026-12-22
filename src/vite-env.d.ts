/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The room server's address, when the page is hosted apart from it. */
  readonly VITE_SERVER_URL?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}
