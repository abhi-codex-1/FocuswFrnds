import { randomInt, randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  cleanCode, CODE_CHARS, CODE_LENGTH, LIMITS,
  type Door, type Manage, type Message, type Person, type RoomState, type Signal, type ToClient, type ToServer, type User,
} from '../shared/protocol.ts';
import { act, LIGHTS, newStage, silenced, VOICES, type Stage } from '../shared/stage.ts';
import { parseSeat } from '../src/hall/layout.ts';
import { cleanText, limiter } from './util.ts';

interface Member {
  id: string;
  user: string;
  name: string;
  seat: string | null;
  online: boolean;
  socket: string | null;
  /** Their mic is sending. */
  mic: boolean;
  away?: NodeJS.Timeout;
}

/** Someone at the door, asking to join. */
interface Knock {
  id: string;
  user: User;
  at: number;
  socket: Line;
}

interface Room {
  code: string;
  /** Account that opened the room, or was handed it. Gets admin back on returning. */
  owner: string;
  members: Map<string, Member>;
  /** These are kept by account, so leaving and coming back changes nothing. */
  allowed: Set<string>;
  muted: Set<string>;
  blocked: Map<string, { id: string; name: string }>;
  waiting: Map<string, Knock>;
  messages: Message[];
  nextMessage: number;
  stage: Stage;
  empty?: NodeJS.Timeout;
}

type None = Record<string, never>;
interface SocketData { user: User }
export type IO = Server<ToServer, ToClient, None, SocketData>;
type Line = Socket<ToServer, ToClient, None, SocketData>;

const MAX_ROOMS = 1000;
const REPLACED = 'You opened this room somewhere else.';

/** A voice-link message rebuilt from its known parts, or null if it isn't one. `s` may be anything at all. */
export function cleanSignal(s: unknown): Signal | null {
  if (typeof s !== 'object' || s === null) return null;
  const got = s as Record<string, unknown>;
  if (got.kind === 'hello') return { kind: 'hello' };
  if (got.kind === 'offer' || got.kind === 'answer') {
    return typeof got.sdp === 'string' && got.sdp.length <= 12_000 ? { kind: got.kind, sdp: got.sdp } : null;
  }
  if (got.kind === 'ice' && typeof got.candidate === 'object' && got.candidate !== null) {
    const c = got.candidate as Record<string, unknown>;
    if (typeof c.candidate !== 'string' || c.candidate.length > 1000) return null;
    const mid = typeof c.sdpMid === 'string' && c.sdpMid.length <= 32 ? c.sdpMid : null;
    const line = Number.isInteger(c.sdpMLineIndex) && (c.sdpMLineIndex as number) >= 0 && (c.sdpMLineIndex as number) < 16 ? c.sdpMLineIndex as number : null;
    return { kind: 'ice', candidate: { candidate: c.candidate, sdpMid: mid, sdpMLineIndex: line } };
  }
  return null;
}

/**
 * Rooms live in memory: they end when the server restarts, or a while after everyone has left.
 * `identify` turns a sign-in token into a person; nobody else gets a connection. It throws if it cannot tell.
 * `graceMs` is how long a dropped person keeps their seat.
 */
export function attachRooms(
  io: IO, identify: (token: unknown) => Promise<User | null>, { graceMs = 30_000, emptyMs = 10 * 60_000 } = {},
): void {
  const rooms = new Map<string, Room>();
  /** Where each connection is: inside a room, or at its door. */
  const inside = new Map<string, { room: Room; me: Member }>();
  const atDoor = new Map<string, Room>();

  const people = (r: Room): Person[] => {
    const now = Date.now();
    return [...r.members.values()].map(({ id, user, name, seat, online, mic }) => {
      const muted = r.muted.has(user);
      return { id, name, seat, online, muted, mic: online && mic && !silenced(r.stage, id, muted, now) };
    });
  };
  const announce = (r: Room) => io.to(r.code).emit('people', people(r));

  const post = (r: Room, from: Message['from'], text: string) => {
    const m: Message = { id: r.nextMessage++, from, text, at: Date.now() };
    r.messages.push(m);
    if (r.messages.length > LIMITS.history) r.messages.shift();
    io.to(r.code).emit('message', m);
  };

  const setStage = (r: Room, s: Stage) => {
    r.stage = s;
    io.to(r.code).emit('stage', s);
  };

  const door = (r: Room): Door => ({
    waiting: [...r.waiting.values()].map(({ id, user, at }) => ({ id, name: user.name, at })),
    blocked: [...r.blocked.values()],
  });
  /** Only the admin ever learns who is at the door. */
  const tellAdmin = (r: Room) => {
    const to = r.members.get(r.stage.host)?.socket;
    if (to) io.to(to).emit('door', door(r));
  };

  const setAdmin = (r: Room, m: Member) => {
    const old = r.members.get(r.stage.host);
    if (old?.socket) io.to(old.socket).emit('door', null);
    r.muted.delete(m.user);
    setStage(r, { ...r.stage, host: m.id });
    tellAdmin(r);
    announce(r);
    if (r.members.size > 1) post(r, null, `${m.name} is now the admin`);
  };

  /** Sends someone back to the entrance. */
  const showOut = (socketId: string | null, why: string) => {
    if (!socketId) return;
    const s = io.sockets.sockets.get(socketId);
    const at = inside.get(socketId);
    inside.delete(socketId);
    atDoor.delete(socketId);
    if (at) void s?.leave(at.room.code);
    s?.emit('out', why);
  };

  const turnAway = (r: Room, k: Knock, why: string) => {
    r.waiting.delete(k.user.id);
    showOut(k.socket.id, why);
  };

  const remove = (r: Room, m: Member, notice = `${m.name} left`) => {
    clearTimeout(m.away);
    if (!r.members.delete(m.id)) return;
    post(r, null, notice);
    announce(r);
    if (r.stage.host === m.id) {
      const left = [...r.members.values()];
      const heir = left.find((x) => x.online) ?? left[0];
      if (heir) setAdmin(r, heir);
    }
    if (r.members.size === 0) {
      for (const k of [...r.waiting.values()]) turnAway(r, k, 'Everyone left that room, so nobody could let you in.');
      r.empty = setTimeout(() => rooms.delete(r.code), emptyMs).unref();
    }
  };

  const end = (r: Room) => {
    rooms.delete(r.code);
    clearTimeout(r.empty);
    for (const k of [...r.waiting.values()]) turnAway(r, k, 'The admin ended that room.');
    for (const m of r.members.values()) {
      clearTimeout(m.away);
      showOut(m.socket, m.id === r.stage.host ? 'You ended the room.' : 'The admin ended the room.');
    }
  };

  const newCode = (): string => {
    for (;;) {
      const code = Array.from({ length: CODE_LENGTH }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
      if (!rooms.has(code)) return code;
    }
  };

  /** Leaves the room, or stops waiting at the door. */
  const leave = (socket: Line) => {
    const at = inside.get(socket.id);
    const r = atDoor.get(socket.id);
    inside.delete(socket.id);
    atDoor.delete(socket.id);
    if (at) {
      void socket.leave(at.room.code);
      if (at.me.socket === socket.id) remove(at.room, at.me);
    }
    if (r?.waiting.get(socket.data.user.id)?.socket === socket) {
      r.waiting.delete(socket.data.user.id);
      tellAdmin(r);
    }
  };

  const enter = (room: Room, socket: Line): RoomState | string => {
    const { user } = socket.data;
    let me = [...room.members.values()].find((m) => m.user === user.id);
    if (!me && room.members.size >= LIMITS.people) return `This room is full (${LIMITS.people} people).`;
    if (me) {
      clearTimeout(me.away);
      const old = me.socket;
      Object.assign(me, { online: true, socket: socket.id, mic: false });
      if (old !== socket.id) showOut(old, REPLACED);
    } else {
      me = { id: randomUUID(), user: user.id, name: user.name, seat: null, online: true, socket: socket.id, mic: false };
      room.members.set(me.id, me);
      post(room, null, `${user.name} joined`);
    }
    room.allowed.add(user.id);
    clearTimeout(room.empty);
    if (!room.members.has(room.stage.host)) room.stage = { ...room.stage, host: me.id };
    else if (room.owner === user.id && room.stage.host !== me.id) setAdmin(room, me);
    inside.set(socket.id, { room, me });
    void socket.join(room.code);
    announce(room);
    return {
      code: room.code, me: me.id, people: people(room), messages: room.messages, stage: room.stage,
      door: room.stage.host === me.id ? door(room) : null,
    };
  };

  /** Lets someone in from the door. Returns what went wrong, if anything. */
  const admit = (r: Room, k: Knock): string | null => {
    const got = enter(r, k.socket);
    if (typeof got === 'string') return got;
    r.waiting.delete(k.user.id);
    atDoor.delete(k.socket.id);
    k.socket.emit('admitted', got);
    return null;
  };

  /** What only the admin may do. `a` may be anything at all. Returns what went wrong, if anything. */
  const manage = (r: Room, me: Member, a: Manage): string | null => {
    const NO = "That didn't work. Try again.";
    if (typeof a !== 'object' || a === null) return NO;
    switch (a.do) {
      case 'open':
      case 'chat':
      case 'approval':
      case 'quietFocus':
        if (typeof a.on !== 'boolean') return NO;
        setStage(r, { ...r.stage, [a.do]: a.on });
        if (a.do === 'quietFocus') announce(r);
        // With the door open there is nothing left to wait for.
        if (a.do === 'approval' && !a.on) {
          for (const k of [...r.waiting.values()]) admit(r, k);
          tellAdmin(r);
        }
        return null;
      case 'lights':
        if (!LIGHTS.includes(a.lights)) return NO;
        setStage(r, { ...r.stage, lights: a.lights });
        return null;
      case 'voice':
        if (!VOICES.includes(a.voice)) return NO;
        setStage(r, { ...r.stage, voice: a.voice });
        announce(r);
        return null;
      case 'hush':
        for (const m of r.members.values()) {
          if (m === me || !m.mic) continue;
          m.mic = false;
          if (m.socket) io.to(m.socket).emit('hush');
        }
        announce(r);
        return null;
      case 'end':
        end(r);
        return null;
      case 'admit':
      case 'decline': {
        const k = [...r.waiting.values()].find((x) => x.id === a.id);
        if (!k) return 'They stopped waiting.';
        let problem = null;
        if (a.do === 'admit') problem = admit(r, k);
        else {
          r.blocked.set(k.user.id, { id: k.id, name: k.user.name });
          turnAway(r, k, 'The admin declined your request to join.');
        }
        tellAdmin(r);
        return problem;
      }
      case 'unblock': {
        const found = [...r.blocked].find(([, b]) => b.id === a.id);
        if (found) r.blocked.delete(found[0]);
        tellAdmin(r);
        return null;
      }
      case 'mute':
      case 'unmute':
      case 'remove':
      case 'admin': {
        const m = r.members.get(a.id);
        if (!m) return 'They already left.';
        if (m === me) return NO;
        if (a.do === 'admin') {
          r.owner = m.user;
          setAdmin(r, m);
        } else if (a.do === 'remove') {
          r.allowed.delete(m.user);
          r.blocked.set(m.user, { id: m.id, name: m.name });
          showOut(m.socket, 'The admin removed you from the room.');
          remove(r, m, `${m.name} was removed by the admin`);
          tellAdmin(r);
        } else {
          if (a.do === 'mute') {
            r.muted.add(m.user);
            m.mic = false;
            if (m.socket) io.to(m.socket).emit('hush');
          } else r.muted.delete(m.user);
          announce(r);
        }
        return null;
      }
      default:
        return NO;
    }
  };

  io.use((socket, next) => {
    identify((socket.handshake.auth as { token?: unknown } | undefined)?.token).then((user) => {
      if (!user) return next(new Error('signin'));
      socket.data.user = user;
      next();
    }, (e) => {
      console.error(e);
      next(new Error('later'));
    });
  });

  io.on('connection', (socket: Line) => {
    const { user } = socket.data;
    const mayEnter = limiter(20, 60_000);
    const mayTalk = limiter(6, 6_000);
    const maySit = limiter(30, 5_000);
    const mayAct = limiter(40, 10_000);
    const mayManage = limiter(60, 10_000);
    const mayMic = limiter(40, 10_000);
    // Each link trades a few dozen of these at the start, and someone may link with 19 others at once.
    const maySignal = limiter(1500, 10_000);
    const OUTSIDE = { ok: false, error: 'You are not in a room.' } as const;
    const SLOW = { ok: false, error: 'Slow down a little.' } as const;
    const LATER = { ok: false, error: 'Too many tries. Wait a minute.' } as const;

    socket.on('create', (done) => {
      if (typeof done !== 'function') return;
      if (!mayEnter()) return done(LATER);
      if (rooms.size >= MAX_ROOMS) return done({ ok: false, error: 'The server is full right now. Try again later.' });
      leave(socket);
      const room: Room = {
        code: newCode(), owner: user.id, members: new Map(), allowed: new Set(), muted: new Set(), blocked: new Map(),
        waiting: new Map(), messages: [], nextMessage: 1, stage: newStage(''),
      };
      rooms.set(room.code, room);
      const got = enter(room, socket);
      done(typeof got === 'string' ? { ok: false, error: got } : { ok: true, room: got });
    });

    socket.on('join', (raw, done) => {
      if (typeof done !== 'function') return;
      if (!mayEnter()) return done(LATER);
      const code = cleanCode(typeof raw === 'string' ? raw : '');
      const room = rooms.get(code);
      if (!room) return done({ ok: false, error: `There's no open room ${code || 'with that code'}.` });
      if (room.blocked.has(user.id)) return done({ ok: false, error: "The admin hasn't allowed you into this room." });
      if (inside.get(socket.id)?.room !== room && atDoor.get(socket.id) !== room) leave(socket);
      if (!room.stage.approval || room.owner === user.id || room.allowed.has(user.id)) {
        const got = enter(room, socket);
        return done(typeof got === 'string' ? { ok: false, error: got } : { ok: true, room: got });
      }
      const admin = room.members.get(room.stage.host);
      if (!admin) return done({ ok: false, error: 'Nobody is in that room to let you in. Try again when the admin is back.' });
      const before = room.waiting.get(user.id);
      if (!before && room.waiting.size >= LIMITS.waiting) return done({ ok: false, error: 'Too many people are waiting to join. Try again later.' });
      if (before && before.socket !== socket) showOut(before.socket.id, REPLACED);
      room.waiting.set(user.id, { id: before?.id ?? randomUUID(), user, at: before?.at ?? Date.now(), socket });
      atDoor.set(socket.id, room);
      done({ ok: true, waiting: admin.name });
      tellAdmin(room);
    });

    socket.on('sit', (code, done) => {
      if (typeof done !== 'function') return;
      const here = inside.get(socket.id);
      if (!here) return done(OUTSIDE);
      if (!maySit()) return done(SLOW);
      if (typeof code !== 'string' || !parseSeat(code)) return done({ ok: false, error: "That seat doesn't exist." });
      const { room, me } = here;
      const sitter = [...room.members.values()].find((m) => m.seat === code);
      if (sitter && sitter !== me) return done({ ok: false, error: `${sitter.name} just took that seat.` });
      me.seat = code;
      done({ ok: true });
      announce(room);
    });

    socket.on('say', (raw, done) => {
      if (typeof done !== 'function') return;
      const here = inside.get(socket.id);
      if (!here) return done(OUTSIDE);
      const { room, me } = here;
      if (room.muted.has(user.id)) return done({ ok: false, error: 'The admin muted you.' });
      if (!room.stage.chat && room.stage.host !== me.id) return done({ ok: false, error: 'The admin turned chat off.' });
      const text = cleanText(raw, LIMITS.message);
      if (!text) return done({ ok: false, error: 'Write something first.' });
      if (!mayTalk()) return done({ ok: false, error: "You're sending too fast. Wait a few seconds." });
      done({ ok: true });
      post(room, { id: me.id, name: me.name }, text);
    });

    socket.on('act', (a, done) => {
      if (typeof done !== 'function') return;
      const here = inside.get(socket.id);
      if (!here) return done(OUTSIDE);
      const { room, me } = here;
      if (!room.stage.open && room.stage.host !== me.id) return done({ ok: false, error: 'Only the admin can change the screen.' });
      if (!mayAct()) return done(SLOW);
      const before = room.stage;
      const after = act(before, a, Date.now());
      if (!after) return done({ ok: false, error: "That can't be shown." });
      done({ ok: true });
      setStage(room, after);
      if (a.do === 'video') post(room, null, `${me.name} put on a video`);
      if (after.show === 'timer' && after.timer.endsAt !== null && before.timer.endsAt === null) post(room, null, `${me.name} started the timer`);
    });

    socket.on('manage', (a, done) => {
      if (typeof done !== 'function') return;
      const here = inside.get(socket.id);
      if (!here) return done(OUTSIDE);
      if (here.room.stage.host !== here.me.id) return done({ ok: false, error: 'Only the admin can do that.' });
      if (!mayManage()) return done(SLOW);
      const problem = manage(here.room, here.me, a);
      done(problem ? { ok: false, error: problem } : { ok: true });
    });

    socket.on('mic', (on) => {
      const here = inside.get(socket.id);
      if (!here || typeof on !== 'boolean' || !mayMic()) return;
      const { room, me } = here;
      const want = on && !silenced(room.stage, me.id, room.muted.has(user.id), Date.now());
      if (me.mic === want) return;
      me.mic = want;
      announce(room);
    });

    socket.on('signal', (to, raw) => {
      const here = inside.get(socket.id);
      if (!here || typeof to !== 'string' || !maySignal()) return;
      const them = here.room.members.get(to);
      const s = cleanSignal(raw);
      if (!them?.socket || them === here.me || !s) return;
      io.to(them.socket).emit('signal', here.me.id, s);
    });

    socket.on('time', (done) => {
      if (typeof done === 'function') done(Date.now());
    });

    socket.on('leave', () => leave(socket));

    socket.on('disconnect', () => {
      const here = inside.get(socket.id);
      if (!here) return leave(socket);
      inside.delete(socket.id);
      const { room, me } = here;
      if (me.socket !== socket.id) return;
      me.online = false;
      me.socket = null;
      me.mic = false;
      me.away = setTimeout(() => remove(room, me), graceMs).unref();
      announce(room);
    });
  });
}
