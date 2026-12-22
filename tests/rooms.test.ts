import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import { attachRooms, type IO } from '../server/rooms.ts';
import type { Door, Manage, Message, Person, Reply, RoomState, ToClient, ToServer } from '../shared/protocol.ts';

type Client = Socket<ToClient, ToServer>;
const GRACE = 250;
const http = createServer();
const server: IO = new Server(http);
/** Here a token simply says who someone is. Real ones are checked in supabase.test.ts. */
const identify = async (token: unknown) => {
  const [id, name] = typeof token === 'string' ? token.split('|') : [];
  return name ? { id, name: decodeURIComponent(name) } : null;
};
attachRooms(server, identify, { graceMs: GRACE, emptyMs: 150 });
const open: Client[] = [];
let n = 0;

before(() => new Promise<void>((r) => void http.listen(0, '127.0.0.1', r)));
after(() => {
  open.forEach((c) => c.disconnect());
  return server.close();
});

const key = () => `test-key-number-${++n}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function client(): Client {
  const c: Client = connect(`http://127.0.0.1:${(http.address() as AddressInfo).port}`, { forceNew: true, transports: ['websocket'], autoConnect: false });
  open.push(c);
  return c;
}
/** Connects as this person: the same key is the same account. */
function as(c: Client, name: string, k: string): Client {
  if (!c.connected) {
    c.auth = { token: `${k}|${encodeURIComponent(name)}` };
    c.connect();
  }
  return c;
}
const manage = (c: Client, a: Manage) => c.emitWithAck('manage', a);
/** A room where new people have to be let in. */
const createGuarded = (c: Client, name: string, k = key()) => as(c, name, k).emitWithAck('create').then(room);
/** A room anyone with the code can walk into. */
async function create(c: Client, name: string, k = key()): Promise<RoomState> {
  const r = await createGuarded(c, name, k);
  assert.ok((await manage(c, { do: 'approval', on: false })).ok);
  return r;
}
const join = (c: Client, code: string, name: string, k = key()) => as(c, name, k).emitWithAck('join', code);
function room(r: Reply<{ room?: RoomState }>): RoomState {
  assert.ok(r.ok, r.ok ? '' : r.error);
  assert.ok(r.room, 'expected to be let straight in');
  return r.room;
}
const next = <K extends keyof ToClient>(c: Client, event: K) =>
  new Promise<Parameters<ToClient[K]>[0]>((r) => (c as unknown as { once(e: K, f: (v: Parameters<ToClient[K]>[0]) => void): void }).once(event, r));
const failed = (r: Reply) => (r.ok ? assert.fail('expected a refusal') : r.error);

test('friends join by code, in any case, and see each other', async () => {
  const a = client(), b = client();
  const mine = await create(a, 'Asha');
  assert.match(mine.code, /^[A-Z2-9]{6}$/);
  const seen = new Promise<Person[]>((r) => a.once('people', r));
  const theirs = room(await join(b, ` ${mine.code.toLowerCase()} `, 'Ben'));
  assert.deepEqual(theirs.people.map((p) => p.name), ['Asha', 'Ben']);
  assert.equal((await seen).length, 2);
  assert.ok(!JSON.stringify(theirs).includes('test-key'), 'keys must never reach other people');
});

test('unknown rooms and bad input are refused', async () => {
  const c = client();
  assert.match(failed(await join(c, 'ZZZZZZ', 'Asha')), /no open room/);
  const raw = c as unknown as { emit(e: string, ...a: unknown[]): void; emitWithAck(e: string, ...a: unknown[]): Promise<Reply> };
  raw.emit('create');
  raw.emit('create', 5);
  raw.emit('sit', 5);
  raw.emit('say', { a: 1 }, 'not a function');
  failed(await raw.emitWithAck('join', null));
  failed(await raw.emitWithAck('sit', { x: 1 }));
  await create(c, 'Asha');
  for (const junk of [null, 5, {}, { do: 'end!' }, { do: 'lights', lights: 'red' }, { do: 'open', on: 'yes' }, { do: 'mute' }, { do: 'admin', id: { x: 1 } }]) {
    failed(await raw.emitWithAck('manage', junk));
  }
});

test('two people cannot hold one seat, and moving frees the old one', async () => {
  const a = client(), b = client();
  const { code } = await create(a, 'Asha');
  await join(b, code, 'Ben');
  const [one, two] = await Promise.all([a.emitWithAck('sit', 'S-103-R2-N2'), b.emitWithAck('sit', 'S-103-R2-N2')]);
  assert.equal([one, two].filter((r) => r.ok).length, 1);
  const [winner, loser] = one.ok ? [a, b] : [b, a];
  assert.ok((await winner.emitWithAck('sit', 'S-103-R2-N3')).ok);
  assert.ok((await loser.emitWithAck('sit', 'S-103-R2-N2')).ok);
  assert.match(failed(await a.emitWithAck('sit', 'S-999-R1-N1')), /doesn't exist/);
});

test('messages reach the room only, and are kept for latecomers', async () => {
  const a = client(), b = client(), outsider = client();
  const { code } = await create(a, 'Asha');
  await join(b, code, 'Ben');
  await create(outsider, 'Zed');
  let leaked = false;
  outsider.on('message', () => (leaked = true));
  const got = new Promise<Message>((r) => b.once('message', r));
  assert.ok((await a.emitWithAck('say', ' hello <b>x</b> ')).ok);
  assert.equal((await got).text, 'hello <b>x</b>');
  const late = room(await join(client(), code, 'Cy'));
  assert.ok(late.messages.some((m) => m.from?.name === 'Asha' && m.text.startsWith('hello')));
  failed(await a.emitWithAck('say', '   '));
  const burst = await Promise.all(Array.from({ length: 10 }, () => a.emitWithAck('say', 'spam')));
  assert.ok(burst.some((r) => !r.ok), 'flooding is limited');
  assert.equal(leaked, false);
});

test('a dropped person keeps their seat for a while, then loses it', async () => {
  const a = client(), b = client(), k = key();
  const { code } = await create(a, 'Asha');
  const ben = room(await join(b, code, 'Ben', k)).me;
  await b.emitWithAck('sit', 'S-201-R1-N1');
  b.disconnect();
  await wait(60);
  assert.match(failed(await a.emitWithAck('sit', 'S-201-R1-N1')), /Ben/);
  const again = client();
  const back = room(await join(again, code, 'Ben', k));
  assert.equal(back.me, ben);
  assert.equal(back.people.find((p) => p.id === ben)?.seat, 'S-201-R1-N1');
  await wait(GRACE + 60);
  assert.ok(!(await a.emitWithAck('sit', 'S-201-R1-N1')).ok, 'coming back cancels the countdown');
  again.disconnect();
  await wait(GRACE + 100);
  assert.ok((await a.emitWithAck('sit', 'S-201-R1-N1')).ok);
});

test('the same identity in a second tab takes over from the first', async () => {
  const a = client(), k = key();
  const { code } = await create(a, 'Asha', k);
  const replaced = next(a, 'out');
  const b = client();
  assert.equal(room(await join(b, code, 'Asha', k)).people.length, 1);
  assert.match(await replaced, /somewhere else/);
  await wait(GRACE + 60);
  assert.equal(room(await join(client(), code, 'Ben')).people.length, 2);
});

test('rooms fill up at 20, and close after everyone leaves', async () => {
  const a = client();
  const { code } = await create(a, 'P1');
  const rest = await Promise.all(Array.from({ length: 19 }, (_, i) => join(client(), code, `P${i + 2}`)));
  assert.ok(rest.every((r) => r.ok));
  assert.match(failed(await join(client(), code, 'P21')), /full/);

  const solo = client();
  const small = await create(solo, 'Solo');
  solo.emit('leave');
  await wait(300);
  assert.match(failed(await join(client(), small.code, 'Late')), /no open room/);
});

test('only the admin steers the screen, until they open it up or hand it over', async () => {
  const a = client(), b = client();
  const { code, me: asha } = await create(a, 'Asha');
  const ben = room(await join(b, code, 'Ben')).me;
  const video = { do: 'video', id: 'aqz-KE-bpKQ' } as const;
  const stage = (c: Client) => new Promise<RoomState['stage']>((r) => c.once('stage', r));

  assert.match(failed(await b.emitWithAck('act', video)), /Only the admin/);
  let after = stage(b);
  assert.ok((await a.emitWithAck('act', video)).ok);
  assert.equal((await after).video?.id, video.id);
  assert.equal(room(await join(client(), code, 'Late')).stage.show, 'video', 'latecomers see it too');

  for (const a of [{ do: 'open', on: true }, { do: 'admin', id: ben }, { do: 'lights', lights: 'down' }, { do: 'remove', id: asha }, { do: 'end' }] as Manage[]) {
    assert.match(failed(await manage(b, a)), /Only the admin/);
  }
  assert.match(failed(await b.emitWithAck('act', video)), /Only the admin/, 'guests cannot promote themselves');
  after = stage(b);
  await manage(a, { do: 'open', on: true });
  assert.equal((await after).open, true);
  assert.ok((await b.emitWithAck('act', { do: 'pause', at: 3 })).ok);

  await manage(a, { do: 'open', on: false });
  await manage(a, { do: 'admin', id: ben });
  assert.ok((await b.emitWithAck('act', { do: 'play', at: 3 })).ok);
  assert.match(failed(await a.emitWithAck('act', video)), /Only the admin/);

  after = stage(a);
  b.emit('leave');
  assert.equal((await after).host, asha, 'the room is never left without an admin');
});

/** Asks to join and expects to be kept waiting. */
async function knock(c: Client, code: string, name: string, k = key()): Promise<string> {
  const r = await join(c, code, name, k);
  assert.ok(r.ok && !r.room && r.waiting, 'expected to be kept waiting');
  return r.waiting;
}
const doorWith = (c: Client, waiting: number) => new Promise<Door>((r) => {
  const on = (d: Door | null) => {
    if (d?.waiting.length !== waiting) return;
    c.off('door', on);
    r(d);
  };
  c.on('door', on);
});

test('nobody connects without signing in', async () => {
  const c = client();
  const refused = new Promise<Error>((r) => c.once('connect_error', r));
  c.connect();
  assert.equal((await refused).message, 'signin');
});

test('new people wait at the door, and see nothing, until the admin accepts them', async () => {
  const a = client(), b = client(), k = key();
  const { code } = await createGuarded(a, 'Asha');
  let leaked = false;
  for (const e of ['message', 'people', 'stage', 'door'] as const) b.on(e, () => (leaked = true));
  let door = doorWith(a, 1);
  assert.equal(await knock(b, code, 'Ben', k), 'Asha');
  const [ben] = (await door).waiting;
  assert.equal(ben.name, 'Ben');
  await a.emitWithAck('say', 'secret');
  failed(await b.emitWithAck('say', 'let me in'));
  failed(await manage(b, { do: 'admit', id: ben.id }));
  assert.equal(leaked, false);

  door = doorWith(a, 0);
  const inside = next(b, 'admitted');
  assert.ok((await manage(a, { do: 'admit', id: ben.id })).ok);
  const seen = await inside;
  assert.deepEqual(seen.people.map((p) => p.name), ['Asha', 'Ben']);
  assert.equal(seen.door, null, 'only the admin sees the door');
  await door;

  b.emit('leave');
  await wait(30);
  room(await join(b, code, 'Ben', k)); // accepted once is enough
});

test('declined people cannot ask again until the admin allows it', async () => {
  const a = client(), b = client(), k = key();
  const { code } = await createGuarded(a, 'Asha');
  let door = doorWith(a, 1);
  await knock(b, code, 'Ben', k);
  const { id } = (await door).waiting[0];
  const out = next(b, 'out');
  door = doorWith(a, 0);
  assert.ok((await manage(a, { do: 'decline', id })).ok);
  assert.match(await out, /declined/);
  const [blocked] = (await door).blocked;
  assert.match(failed(await join(b, code, 'Ben', k)), /hasn't allowed/);
  assert.match(failed(await join(client(), code, 'Ben again', k)), /hasn't allowed/, 'a new tab is still the same account');
  assert.ok((await manage(a, { do: 'unblock', id: blocked.id })).ok);
  await knock(b, code, 'Ben', k);
});

test('leaving the door withdraws the request, and opening it lets everyone in', async () => {
  const a = client(), b = client(), c = client();
  const { code } = await createGuarded(a, 'Asha');
  let door = doorWith(a, 1);
  await knock(b, code, 'Ben');
  await door;
  door = doorWith(a, 0);
  b.disconnect();
  await door;
  door = doorWith(a, 1);
  await knock(c, code, 'Cy');
  await door;
  const inside = next(c, 'admitted');
  assert.ok((await manage(a, { do: 'approval', on: false })).ok);
  assert.equal((await inside).people.length, 2);
});

test('nobody is left waiting for an empty room', async () => {
  const a = client(), b = client(), k = key();
  const { code } = await createGuarded(a, 'Asha', k);
  await knock(b, code, 'Ben');
  const out = next(b, 'out');
  a.emit('leave');
  assert.match(await out, /Everyone left/);
  assert.match(failed(await join(b, code, 'Ben')), /Nobody is in/);
  assert.equal(room(await join(a, code, 'Asha', k)).door?.waiting.length, 0, 'the admin can come back');
});

test('the admin can mute, close the chat, set the lights, and remove people', async () => {
  const a = client(), b = client(), k = key();
  const { code } = await create(a, 'Asha');
  const ben = room(await join(b, code, 'Ben', k)).me;
  assert.ok((await manage(a, { do: 'mute', id: ben })).ok);
  assert.match(failed(await b.emitWithAck('say', 'hi')), /muted you/);
  b.emit('leave');
  await wait(30);
  const again = room(await join(b, code, 'Ben', k));
  assert.match(failed(await b.emitWithAck('say', 'hi')), /muted you/, 'leaving does not lift it');
  await manage(a, { do: 'unmute', id: again.me });
  assert.ok((await b.emitWithAck('say', 'hi')).ok);

  await manage(a, { do: 'chat', on: false });
  assert.match(failed(await b.emitWithAck('say', 'hi')), /turned chat off/);
  assert.ok((await a.emitWithAck('say', 'quiet please')).ok);

  const stage = next(b, 'stage');
  await manage(a, { do: 'lights', lights: 'down' });
  assert.equal((await stage).lights, 'down');

  const out = next(b, 'out');
  assert.ok((await manage(a, { do: 'remove', id: again.me })).ok);
  assert.match(await out, /removed you/);
  assert.match(failed(await b.emitWithAck('say', 'hi')), /not in a room/);
  assert.match(failed(await join(b, code, 'Ben', k)), /hasn't allowed/);
});

test('whoever opened the room gets admin back, unless they gave it away', async () => {
  const a = client(), b = client(), k = key();
  const { code } = await create(a, 'Asha', k);
  const ben = room(await join(b, code, 'Ben')).me;
  a.emit('leave');
  await wait(30);
  assert.ok((await manage(b, { do: 'open', on: false })).ok, 'someone is in charge meanwhile');
  let back = room(await join(a, code, 'Asha', k));
  assert.equal(back.stage.host, back.me);
  assert.ok(back.door);
  assert.match(failed(await manage(b, { do: 'end' })), /Only the admin/);

  await manage(a, { do: 'admin', id: ben });
  a.emit('leave');
  await wait(30);
  back = room(await join(a, code, 'Asha', k));
  assert.equal(back.stage.host, ben);
  assert.equal(back.door, null);
});

test('ending the room sends everyone out, waiting or not', async () => {
  const a = client(), b = client(), c = client();
  const { code } = await create(a, 'Asha');
  room(await join(b, code, 'Ben'));
  await manage(a, { do: 'approval', on: true });
  await knock(c, code, 'Cy');
  const all = Promise.all([a, b, c].map((x) => next(x, 'out')));
  await manage(a, { do: 'end' });
  assert.match((await all)[0], /You ended/);
  assert.match(failed(await join(b, code, 'Ben')), /no open room/);
});

/** The next people list where this check holds. */
const peopleWhere = (c: Client, ok: (p: Person[]) => boolean) =>
  new Promise<Person[]>((r) => {
    const f = (p: Person[]) => {
      if (!ok(p)) return;
      c.off('people', f);
      r(p);
    };
    c.on('people', f);
  });

test('voice setup messages reach only the person they are for, in the same room', async () => {
  const a = client(), b = client(), c = client(), d = client();
  const { code, me: asha } = await create(a, 'Asha');
  const ben = room(await join(b, code, 'Ben')).me;
  const cy = room(await join(c, code, 'Cy')).me;
  const elsewhere = (await create(d, 'Dev')).me;
  const got: [string, unknown][] = [];
  c.on('signal', (from, s) => void got.push([from, s]));
  d.on('signal', (from, s) => void got.push([from, s]));
  const toBen = new Promise((r) => b.once('signal', (from, s) => r([from, s])));
  a.emit('signal', ben, { kind: 'offer', sdp: 'v=0', extra: 'dropped' } as never);
  a.emit('signal', elsewhere, { kind: 'hello' });
  a.emit('signal', cy, { kind: 'nonsense' } as never);
  a.emit('signal', cy, { kind: 'offer', sdp: 'x'.repeat(20_001) });
  assert.deepEqual(await toBen, [asha, { kind: 'offer', sdp: 'v=0' }], 'from Asha, with only the known parts');
  await wait(80);
  assert.deepEqual(got, [], 'nothing for other rooms, and nothing malformed');
});

test('mics follow the admin: mute, nobody, only me, and quiet focus rounds', async () => {
  const a = client(), b = client();
  const { code } = await create(a, 'Asha');
  const ben = room(await join(b, code, 'Ben')).me;
  const micOf = (p: Person[]) => p.find((x) => x.id === ben)!.mic;

  let on = peopleWhere(a, micOf);
  b.emit('mic', true);
  await on;
  let hushed = next(b, 'hush');
  let off = peopleWhere(a, (p) => !micOf(p));
  await manage(a, { do: 'hush' });
  await hushed;
  await off;

  on = peopleWhere(a, micOf);
  b.emit('mic', true);
  await on;
  off = peopleWhere(a, (p) => !micOf(p));
  await manage(a, { do: 'voice', voice: 'admin' });
  await off;
  b.emit('mic', true);
  await wait(60);
  let list = next(a, 'people');
  await manage(a, { do: 'voice', voice: 'everyone' });
  assert.equal(micOf(await list), false, 'asking while only the admin could talk did nothing');

  // A running focus round closes everyone's mic but the admin's.
  await manage(a, { do: 'open', on: true });
  assert.ok((await b.emitWithAck('act', { do: 'timer', op: 'start' })).ok);
  b.emit('mic', true);
  a.emit('mic', true);
  const p = await peopleWhere(a, (x) => x.find((y) => y.id !== ben)!.mic);
  assert.equal(micOf(p), false);
  await manage(a, { do: 'quietFocus', on: false });
  b.emit('mic', true);
  await peopleWhere(a, micOf);

  hushed = next(b, 'hush');
  await manage(a, { do: 'mute', id: ben });
  await hushed;
  b.emit('mic', true);
  await wait(60);
  assert.ok(failed(await manage(a, { do: 'voice', voice: 'loud' as never })));
  list = next(a, 'people');
  await manage(a, { do: 'quietFocus', on: true });
  assert.equal(micOf(await list), false, 'a muted person cannot turn their mic on');
});
