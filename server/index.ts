/**
 * One server for everything: the website, and the live connection behind rooms.
 *   npm run dev    website straight from source, with live reload
 *   npm start      the built website from dist/ (run `npm run build` first)
 * Sign-in is Supabase's. Put its project URL and publishable key in .env (see .env.example).
 * When the page is hosted elsewhere (Vercel), list its address in CLIENT_ORIGIN so it may connect.
 */
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { attachRooms, type IO } from './rooms.ts';
import { supabaseIdentity } from './supabase.ts';

try {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
}

const production = process.argv.includes('--prod');
const port = Number(process.env.PORT) || 5173;
// While developing, only this computer can connect. Set HOST=0.0.0.0 to let others on your network in.
const host = process.env.HOST ?? (production ? '0.0.0.0' : 'localhost');
const supabase = { url: process.env.SUPABASE_URL?.trim(), key: process.env.SUPABASE_PUBLISHABLE_KEY?.trim() };
const MISSING = 'Sign-in is not set up yet: add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, then restart the server.';
if (!supabase.url || !supabase.key) {
  if (production) {
    console.error(MISSING);
    process.exit(1);
  }
  console.warn(MISSING);
}

// Other sites allowed to use this server, such as the page on Vercel. Comma-separated.
const origins = (process.env.CLIENT_ORIGIN ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);

const app = express();
app.disable('x-powered-by');
const http = createServer(app);
// destroyUpgrade: Vite's live reload shares this port, so leave its connections alone.
const io: IO = new Server(http, { maxHttpBufferSize: 10_000, destroyUpgrade: false, ...(origins.length && { cors: { origin: origins } }) });
const identify = supabase.url && supabase.key ? supabaseIdentity(supabase.url, supabase.key) : async () => null;
attachRooms(io, identify);

// Both are public by design: the browser needs them to talk to Supabase.
app.get('/api/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const from = req.get('origin');
  if (from && origins.includes(from)) res.set({ 'Access-Control-Allow-Origin': from, Vary: 'Origin' });
  if (!supabase.url || !supabase.key) return void res.status(503).json({ error: MISSING });
  res.json({ url: supabase.url, key: supabase.key });
});
app.use('/api', (_req, res) => void res.status(404).json({ error: 'Not found.' }));

if (production) {
  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  app.use(express.static(dist));
} else {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({ server: { middlewareMode: true, hmr: { server: http } } });
  app.use(vite.middlewares);
}

http.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is the site running in another window?` : e);
  process.exit(1);
});
http.listen(port, host, () => console.log(`FocuswFrnds is at http://localhost:${port}`));
