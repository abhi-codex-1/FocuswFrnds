/** What the browser and the server say to each other. */

import type { Action, Lights, Stage } from './stage.ts';

export interface User { id: string; name: string }

export interface Person {
  id: string;
  name: string;
  /** Seat code such as S-103-R2-N2, or null while choosing. */
  seat: string | null;
  online: boolean;
  /** The admin stopped them from chatting. */
  muted: boolean;
}

export interface Message {
  id: number;
  /** Null for room notices such as "Asha joined". */
  from: { id: string; name: string } | null;
  text: string;
  at: number;
}

export interface RoomState {
  code: string;
  me: string;
  people: Person[];
  messages: Message[];
  stage: Stage;
  /** Only the admin gets this. */
  door: Door | null;
}

export interface Door {
  /** Asking to join, longest wait first. */
  waiting: { id: string; name: string; at: number }[];
  /** Declined or removed, and unable to ask again until the admin says so. */
  blocked: { id: string; name: string }[];
}

/** What only the admin may do. */
export type Manage =
  | { do: 'admit' | 'decline' | 'unblock' | 'mute' | 'unmute' | 'remove' | 'admin'; id: string }
  | { do: 'open' | 'chat' | 'approval'; on: boolean }
  | { do: 'lights'; lights: Lights }
  | { do: 'end' };

export type Reply<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface ToServer {
  create(done: (r: Reply<{ room: RoomState }>) => void): void;
  /** Answers with the room, or with the name of the admin who has to let you in. */
  join(code: string, done: (r: Reply<{ room?: RoomState; waiting?: string }>) => void): void;
  sit(seat: string, done: (r: Reply) => void): void;
  say(text: string, done: (r: Reply) => void): void;
  /** Change the big screen. */
  act(a: Action, done: (r: Reply) => void): void;
  manage(a: Manage, done: (r: Reply) => void): void;
  /** The server's clock, so browsers can work out how far off their own is. */
  time(done: (now: number) => void): void;
  leave(): void;
}

export interface ToClient {
  people(p: Person[]): void;
  message(m: Message): void;
  stage(s: Stage): void;
  /** The admin let you in. */
  admitted(room: RoomState): void;
  door(d: Door | null): void;
  /** You're back at the entrance, and why. */
  out(why: string): void;
}

export const LIMITS = { name: 24, message: 500, people: 20, waiting: 20, history: 100 };
/** Supabase checks passwords too; this is just what the form asks for. */
export const PASSWORD = { min: 8, max: 72 };

/** No 0/O or 1/I/L, so a code can be read out loud. */
export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

export function cleanCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}
