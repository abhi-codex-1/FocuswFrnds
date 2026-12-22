import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { supabaseIdentity } from '../server/supabase.ts';

// A stand-in for a Supabase project: its public keys, and its /user answer for old-style tokens.
const ours = await generateKeyPair('ES256');
const strangers = await generateKeyPair('ES256');
const jwk = { ...(await exportJWK(ours.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
/** An old-style token, as the stand-in project knows it. */
const LEGACY = `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.eyJ4IjoxfQ.sig`;
let http: Server;
let url = '';
let issuer = '';

before(() => new Promise<void>((r) => {
  http = createServer((req, res) => {
    if (req.url === '/auth/v1/.well-known/jwks.json') return void res.end(JSON.stringify({ keys: [jwk] }));
    if (req.url === '/auth/v1/user') {
      const ok = req.headers.authorization === `Bearer ${LEGACY}` && req.headers.apikey === 'public-key';
      res.statusCode = ok ? 200 : 401;
      return void res.end(JSON.stringify(ok ? { id: 'old-id', role: 'authenticated', user_metadata: { name: 'Olu' } } : { msg: 'bad' }));
    }
    res.statusCode = 404;
    res.end();
  }).listen(0, '127.0.0.1', () => {
    url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    issuer = `${url}/auth/v1`;
    r();
  });
}));
after(() => void http.close());

const sign = (claims: JWTPayload, o: { key?: CryptoKey; iss?: string; aud?: string; exp?: string | number } = {}) =>
  new SignJWT({ role: 'authenticated', user_metadata: { name: ' Asha ' }, ...claims })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject('user-1').setIssuer(o.iss ?? issuer)
    .setAudience(o.aud ?? 'authenticated').setIssuedAt().setExpirationTime(o.exp ?? '1h').sign(o.key ?? ours.privateKey);

test('a real sign-in token gives the person', async () => {
  const who = supabaseIdentity(`${url}/`, 'public-key');
  assert.deepEqual(await who(await sign({})), { id: 'user-1', name: 'Asha' });
  assert.equal((await who(await sign({ user_metadata: {} })))?.name, 'Someone');
  assert.equal((await who(await sign({ user_metadata: { name: 'x'.repeat(99) } })))?.name.length, 24);
});

test('anything else is refused', async () => {
  const who = supabaseIdentity(url, 'public-key');
  const real = await sign({});
  const [head, body] = real.split('.');
  const forged = `${head}.${Buffer.from(JSON.stringify({ sub: 'admin', role: 'authenticated', iss: issuer, aud: 'authenticated', exp: 9e9 })).toString('base64url')}.${real.split('.')[2]}`;
  for (const [why, token] of [
    ['signed by someone else', await sign({}, { key: strangers.privateKey })],
    ['from another project', await sign({}, { iss: 'https://other.supabase.co/auth/v1' })],
    ['for another audience', await sign({}, { aud: 'somebody-else' })],
    ['run out', await sign({}, { exp: Math.floor(Date.now() / 1000) - 60 })],
    ['a guest sign-in', await sign({ is_anonymous: true })],
    ['a public key, not a person', await sign({ role: 'anon' })],
    ['changed after signing', forged],
    ['unsigned', `${Buffer.from('{"alg":"none"}').toString('base64url')}.${body}.`],
    ['nonsense', 'not.a.token'],
    ['empty', ''],
    ['not text', { token: real }],
    ['old-style but wrong', 'eyJhbGciOiJIUzI1NiJ9.eyJ4IjoyfQ.sig'],
  ] as const) assert.equal(await who(token), null, why);
});

test('old-style tokens are checked by asking Supabase', async () => {
  const who = supabaseIdentity(url, 'public-key');
  assert.deepEqual(await who(LEGACY), { id: 'old-id', name: 'Olu' });
  assert.equal(await supabaseIdentity(url, 'wrong-key')(LEGACY), null);
});

test('Supabase being unreachable is an error, not a refusal', async () => {
  const who = supabaseIdentity('http://127.0.0.1:9', 'public-key');
  await assert.rejects(who(await sign({}, { iss: 'http://127.0.0.1:9/auth/v1' })));
});
