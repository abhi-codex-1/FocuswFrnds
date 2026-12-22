import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type ManagerOptions, type Socket, type SocketOptions } from 'socket.io-client';
import type { Action, Stage } from '../shared/stage';
import { SERVER } from './server';
import { LIMITS, type Door, type Manage, type Message, type Person, type Reply, type RoomState, type Signal, type ToClient, type ToServer } from '../shared/protocol';

/** Asks the server the time a few times and trusts the quickest answer. */
async function measureClock(s: Socket<ToClient, ToServer>): Promise<number | null> {
  let best = Infinity, ahead: number | null = null;
  for (let i = 0; i < 5; i++) {
    const sent = performance.now();
    try {
      const server = await s.timeout(3000).emitWithAck('time');
      const trip = performance.now() - sent;
      if (trip < best) [best, ahead] = [trip, server + trip / 2 - Date.now()];
    } catch {
      break;
    }
  }
  return ahead;
}

const OFFLINE = "Couldn't reach the server. Check your connection and try again.";

/** What voice needs from the room's connection. */
export interface VoiceLine {
  send(to: string, s: Signal): void;
  mic(on: boolean): void;
  listen(on: { signal(from: string, s: Signal): void; hush(): void } | null): void;
}

interface RoomHandle {
  room: RoomState | null;
  /** At the door of a room, until its admin decides. */
  waiting: { code: string; admin: string } | null;
  /** In a room, or waiting for one, but the connection has dropped and is being retried. */
  offline: boolean;
  /** Why you were put back at the entrance. */
  notice: string | null;
  /** Opening or joining is waiting for the server to wake up (free hosting sleeps when unused). */
  waking: boolean;
  /** Opens a new room, or asks to join one. */
  enter(code: string | null): Promise<string | null>;
  sit(seat: string): Promise<string | null>;
  say(text: string): Promise<string | null>;
  /** How far the server's clock is ahead of this computer's, in ms. */
  ahead: number;
  act(a: Action): Promise<string | null>;
  /** Admin only. */
  manage(a: Manage): Promise<string | null>;
  /** Back to the entrance, saying why if `why` is given. */
  leave(why?: string): void;
  voice: VoiceLine;
}

/** `token` gives a current sign-in token, which the room server checks on every connection. */
export function useRoom(token: () => Promise<string | null>): RoomHandle {
  const [room, setRoom] = useState<RoomState | null>(null);
  const [waiting, setWaiting] = useState<RoomHandle['waiting']>(null);
  const [offline, setOffline] = useState(false);
  const [ahead, setAhead] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [waking, setWaking] = useState(false);
  const socket = useRef<Socket<ToClient, ToServer> | null>(null);
  const session = useRef<{ code: string } | null>(null);
  const voiceEars = useRef<Parameters<VoiceLine['listen']>[0]>(null);

  const out = useCallback((why: string | null) => {
    session.current = null;
    socket.current?.disconnect();
    socket.current = null;
    setRoom(null);
    setWaiting(null);
    setOffline(false);
    setNotice(why);
  }, []);

  const settle = useCallback((r: { room?: RoomState; waiting?: string }, code: string) => {
    setRoom(r.room ?? null);
    setWaiting(r.room ? null : { code, admin: r.waiting ?? 'the admin' });
    setOffline(false);
  }, []);

  const line = useCallback(() => {
    if (socket.current) return socket.current;
    const options: Partial<ManagerOptions & SocketOptions> = { auth: (send) => void token().then((t) => send({ token: t })) };
    const s: Socket<ToClient, ToServer> = SERVER ? io(SERVER, options) : io(options);
    socket.current = s;
    s.on('people', (people: Person[]) => setRoom((r) => r && { ...r, people }));
    s.on('message', (m: Message) =>
      setRoom((r) => (r && !r.messages.some((x) => x.id === m.id) ? { ...r, messages: [...r.messages, m].slice(-LIMITS.history) } : r)));
    s.on('stage', (stage: Stage) => setRoom((r) => r && { ...r, stage }));
    s.on('door', (door: Door | null) => setRoom((r) => r && { ...r, door }));
    s.on('admitted', (r) => settle({ room: r }, r.code));
    s.on('signal', (from, sig) => voiceEars.current?.signal(from, sig));
    s.on('hush', () => voiceEars.current?.hush());
    s.on('out', out);
    s.on('disconnect', (why) => {
      if (!session.current) return;
      setOffline(true);
      if (why === 'io server disconnect') s.connect();
    });
    s.on('connect_error', (e) => {
      if (e.message !== 'signin') {
        // Refused for now, which the socket doesn't retry by itself.
        if (!s.active) setTimeout(() => socket.current === s && s.connect(), 2000);
        return;
      }
      out("The server couldn't confirm your sign-in. Sign out, then sign in again.");
    });
    s.on('connect', () => {
      void measureClock(s).then((ms) => ms !== null && setAhead(ms));
      const was = session.current;
      if (!was) return;
      s.timeout(8000).emit('join', was.code, (err, r) => {
        if (session.current !== was) return;
        // No answer: drop the line so it reconnects and asks again.
        if (err) return void s.disconnect().connect();
        if (!r.ok) return out(r.error);
        settle(r, was.code);
      });
    });
    return s;
  }, [out, settle, token]);

  useEffect(() => () => void socket.current?.disconnect(), []);

  const enter = useCallback(async (code: string | null): Promise<string | null> => {
    setNotice(null);
    const mine = line();
    // Not connected yet: the server may be asleep, and waking it takes up to a minute.
    const s = mine.timeout(mine.connected ? 8000 : 75_000);
    const slow = setTimeout(() => !mine.connected && setWaking(true), 2500);
    let r: Reply<{ room?: RoomState; waiting?: string }>;
    try {
      r = code === null ? await s.emitWithAck('create') : await s.emitWithAck('join', code);
    } catch {
      // Already back at the entrance for another reason.
      if (socket.current !== mine) return null;
      out(null);
      return OFFLINE;
    } finally {
      clearTimeout(slow);
      setWaking(false);
    }
    if (!r.ok) return r.error;
    const at = r.room?.code ?? code!;
    session.current = { code: at };
    settle(r, at);
    return null;
  }, [line, out, settle]);

  const sit = useCallback(async (seat: string) => {
    // While offline, nothing is lost: the seat is claimed again after reconnecting.
    if (!socket.current?.connected) return null;
    try {
      const r = await socket.current.timeout(8000).emitWithAck('sit', seat);
      return r.ok ? null : r.error;
    } catch {
      return null;
    }
  }, []);

  const ask = useCallback(async (send: (s: Socket<ToClient, ToServer>) => Promise<Reply>) => {
    if (!socket.current?.connected) return "You're offline. Try again once you're reconnected.";
    try {
      const r = await send(socket.current);
      return r.ok ? null : r.error;
    } catch {
      return "That didn't reach the room. Try again.";
    }
  }, []);
  const say = useCallback((text: string) => ask((s) => s.timeout(8000).emitWithAck('say', text)), [ask]);
  const act = useCallback((a: Action) => ask((s) => s.timeout(8000).emitWithAck('act', a)), [ask]);
  const manage = useCallback((a: Manage) => ask((s) => s.timeout(8000).emitWithAck('manage', a)), [ask]);

  const leave = useCallback((why?: string) => {
    socket.current?.emit('leave');
    out(why ?? null);
  }, [out]);

  const voice = useMemo<VoiceLine>(() => ({
    send: (to, s) => void (socket.current?.connected && socket.current.emit('signal', to, s)),
    mic: (on) => void (socket.current?.connected && socket.current.emit('mic', on)),
    listen: (on) => {
      voiceEars.current = on;
    },
  }), []);

  return { room, waiting, offline, notice, waking, enter, sit, say, ahead, act, manage, leave, voice };
}
