/** Focus timer rules, used by both the server and the browser. */

export interface Plan { focus: number; rest: number; rounds: number }

export interface Timer {
  plan: Plan;
  phase: 'focus' | 'break' | 'done';
  round: number;
  /** When the phase ends, or null while paused. Storing the end, not a count, keeps it exact. */
  endsAt: number | null;
  /** Milliseconds left while paused. */
  left: number;
}

export const PLAN_MAX: Plan = { focus: 180, rest: 60, rounds: 8 };
const MIN = 60_000;

export function newTimer(plan: Plan): Timer {
  return { plan, phase: 'focus', round: 1, endsAt: null, left: plan.focus * MIN };
}

export const start = (t: Timer, now: number): Timer =>
  t.phase === 'done' || t.endsAt !== null ? t : { ...t, endsAt: now + t.left };

export const pause = (t: Timer, now: number): Timer =>
  t.endsAt === null ? t : { ...t, endsAt: null, left: Math.max(0, t.endsAt - now) };

export const remaining = (t: Timer, now: number): number => (t.endsAt === null ? t.left : Math.max(0, t.endsAt - now));

export const phaseLength = (t: Timer): number => (t.phase === 'break' ? t.plan.rest : t.plan.focus) * MIN;

/** The phase after this one, running from `from`. */
function next(t: Timer, from: number): Timer {
  if (t.phase === 'focus' && t.round >= t.plan.rounds) return { ...t, phase: 'done', endsAt: null, left: 0 };
  if (t.phase === 'focus') return { ...t, phase: 'break', endsAt: from + t.plan.rest * MIN };
  return { ...t, phase: 'focus', round: t.round + 1, endsAt: from + t.plan.focus * MIN };
}

/** Move past every phase that has ended, however long ago. */
export function advance(t: Timer, now: number): Timer {
  while (t.endsAt !== null && now >= t.endsAt) t = next(t, t.endsAt);
  return t;
}

export function skip(t: Timer, now: number): Timer {
  if (t.phase === 'done') return t;
  const n = next(t, now);
  return t.endsAt === null ? pause(n, now) : n;
}
