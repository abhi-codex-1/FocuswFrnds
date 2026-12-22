/** What the room's big screen shows. The server keeps it; every browser follows it. */
import { advance, newTimer, pause, PLAN_MAX, skip, start, type Plan, type Timer } from './timer.ts';

export type Show = 'idle' | 'video' | 'timer';

export interface Video {
  id: string;
  playing: boolean;
  /** Seconds into the video at the moment `since`. */
  at: number;
  since: number;
  rate: number;
}

/** House lights. 'auto' follows what is on the screen. */
export type Lights = 'auto' | 'up' | 'down';
export const LIGHTS: Lights[] = ['auto', 'up', 'down'];

/** Who may talk: everyone, only the admin, or nobody. */
export type Voice = 'everyone' | 'admin' | 'off';
export const VOICES: Voice[] = ['everyone', 'admin', 'off'];

export interface Stage {
  show: Show;
  video: Video | null;
  timer: Timer;
  /** Person id of the admin. */
  host: string;
  /** Everyone may control the screen, not just the admin. */
  open: boolean;
  /** Everyone may chat, not just the admin. */
  chat: boolean;
  /** New people wait until the admin lets them in. */
  approval: boolean;
  lights: Lights;
  voice: Voice;
  /** Mics close while a focus round is running, except the admin's. */
  quietFocus: boolean;
}

export type Action =
  | { do: 'show'; show: Show }
  | { do: 'video'; id: string }
  | { do: 'play' | 'pause' | 'seek'; at: number }
  | { do: 'rate'; rate: number; at: number }
  | { do: 'timer'; op: 'start' | 'pause' | 'skip' | 'reset' }
  | { do: 'plan'; plan: Plan };

const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export const newStage = (host: string): Stage => ({
  show: 'idle', video: null, timer: newTimer({ focus: 25, rest: 5, rounds: 4 }), host, open: false, chat: true, approval: true, lights: 'auto',
  voice: 'everyone', quietFocus: true,
});

/**
 * Why this person can't talk right now, or null if they can. Browsers ask before sending their mic,
 * and also refuse to play anyone this says no to, so the rules hold even against a changed page.
 */
export function silenced(s: Stage, person: string, muted: boolean, now: number): string | null {
  const admin = s.host === person;
  if (s.voice === 'off') return 'The admin turned mics off';
  if (muted) return 'The admin muted you';
  if (s.voice === 'admin' && !admin) return 'Only the admin can talk';
  if (s.quietFocus && !admin && s.timer.phase === 'focus' && s.timer.endsAt !== null && now < s.timer.endsAt) return 'Mics are closed during focus';
  return null;
}

/** Where the video should be right now, in seconds. */
export const position = (v: Video, now: number): number =>
  v.playing ? Math.max(0, v.at + ((now - v.since) / 1000) * v.rate) : v.at;

/** The same stage with its times moved from the server's clock to this computer's. */
export function shiftClock(s: Stage, serverAhead: number): Stage {
  return {
    ...s,
    video: s.video && { ...s.video, since: s.video.since - serverAhead },
    timer: { ...s.timer, endsAt: s.timer.endsAt === null ? null : s.timer.endsAt - serverAhead },
  };
}

const seconds = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 1e6;

function plan(p: unknown): Plan | null {
  const got = (p ?? {}) as Plan;
  const ok = (['focus', 'rest', 'rounds'] as const).every((k) => Number.isInteger(got[k]) && got[k] >= 1 && got[k] <= PLAN_MAX[k]);
  return ok ? { focus: got.focus, rest: got.rest, rounds: got.rounds } : null;
}

/** The stage after an action, or null if the action makes no sense. `a` may be anything at all. */
export function act(s: Stage, a: Action, now: number): Stage | null {
  if (typeof a !== 'object' || a === null) return null;
  const timer = advance(s.timer, now);
  const v = s.video;
  const freeze = v && { ...v, at: position(v, now), since: now, playing: false };
  switch (a.do) {
    case 'show':
      if (a.show === 'video') return v && (s.show === 'video' ? s : { ...s, show: 'video', video: { ...v, playing: true, since: now } });
      // Leaving a video holds its place for later.
      return a.show === 'idle' || a.show === 'timer' ? { ...s, timer, show: a.show, video: freeze } : null;
    case 'video':
      if (typeof a.id !== 'string' || !/^[\w-]{11}$/.test(a.id)) return null;
      return { ...s, show: 'video', video: { id: a.id, playing: true, at: 0, since: now, rate: 1 } };
    case 'play':
    case 'pause':
    case 'seek':
      if (!v || s.show !== 'video' || !seconds(a.at)) return null;
      return { ...s, video: { ...v, at: a.at, since: now, playing: a.do === 'seek' ? v.playing : a.do === 'play' } };
    case 'rate':
      if (!v || s.show !== 'video' || !seconds(a.at) || !RATES.includes(a.rate)) return null;
      return { ...s, video: { ...v, at: a.at, since: now, rate: a.rate } };
    case 'timer':
      if (a.op === 'start') return { ...s, show: 'timer', video: freeze, timer: start(timer, now) };
      if (a.op === 'pause') return { ...s, timer: pause(timer, now) };
      if (a.op === 'skip') return { ...s, timer: skip(timer, now) };
      return a.op === 'reset' ? { ...s, timer: newTimer(timer.plan) } : null;
    case 'plan': {
      const p = plan(a.plan);
      return p && { ...s, timer: newTimer(p) };
    }
    default:
      return null;
  }
}
