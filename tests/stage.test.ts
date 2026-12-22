import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, newStage, position, shiftClock, type Action, type Stage } from '../shared/stage.ts';
import { advance, remaining } from '../shared/timer.ts';

const MIN = 60_000;
const id = 'aqz-KE-bpKQ';
const go = (s: Stage, a: Action, now: number): Stage => act(s, a, now) ?? assert.fail(`refused ${JSON.stringify(a)}`);

test('a video moves on with the clock, at its speed, and holds while paused', () => {
  let s = go(newStage('h'), { do: 'video', id }, 0);
  assert.equal(position(s.video!, 10_000), 10);
  s = go(s, { do: 'rate', rate: 2, at: 10 }, 10_000);
  assert.equal(position(s.video!, 15_000), 20);
  s = go(s, { do: 'pause', at: 20 }, 15_000);
  assert.equal(position(s.video!, 99_000), 20);
  s = go(s, { do: 'seek', at: 300 }, 100_000);
  assert.equal(s.video!.playing, false, 'seeking while paused stays paused');
  s = go(s, { do: 'play', at: 300 }, 200_000);
  assert.equal(position(s.video!, 201_000), 302);
});

test('leaving a video for the timer keeps its place', () => {
  let s = go(newStage('h'), { do: 'video', id }, 0);
  s = go(s, { do: 'timer', op: 'start' }, 30_000);
  assert.equal(s.show, 'timer');
  assert.deepEqual([s.video!.playing, s.video!.at], [false, 30]);
  s = go(s, { do: 'show', show: 'video' }, 90_000);
  assert.equal(position(s.video!, 91_000), 31);
  assert.equal(remaining(s.timer, 91_000), 25 * MIN - 61_000, 'the timer keeps running behind it');
});

test('the timer runs through focus and breaks however late it is looked at', () => {
  const s = go(go(newStage('h'), { do: 'plan', plan: { focus: 25, rest: 5, rounds: 2 } }, 0), { do: 'timer', op: 'start' }, 0);
  const at = (m: number) => advance(s.timer, m * MIN);
  assert.deepEqual([at(26).phase, at(31).phase, at(31).round, at(99).phase], ['break', 'focus', 2, 'done']);
  const paused = go(s, { do: 'timer', op: 'pause' }, 26 * MIN);
  assert.deepEqual([paused.timer.phase, paused.timer.left], ['break', 4 * MIN], 'pausing late pauses the phase it is really in');
});

test('people with wrong clocks still agree', () => {
  const s = go(newStage('h'), { do: 'video', id }, 1_000_000);
  // This computer runs 7 seconds slow, so the server is 7 seconds ahead.
  assert.equal(position(shiftClock(s, 7000).video!, 1_010_000 - 7000), 10);
});

test('nonsense is refused', () => {
  const s = go(newStage('h'), { do: 'video', id }, 0);
  const bad: unknown[] = [null, 5, 'play', {}, { do: 'video', id: '"><script>' }, { do: 'video' }, { do: 'seek', at: NaN }, { do: 'seek', at: -1 },
    { do: 'play' }, { do: 'rate', rate: 99, at: 0 }, { do: 'show', show: 'x' }, { do: 'timer', op: 'x' }, { do: 'plan' },
    { do: 'plan', plan: { focus: 0, rest: 5, rounds: 2 } }, { do: 'plan', plan: { focus: 1.5, rest: 5, rounds: 2 } }, { do: 'plan', plan: { focus: 25, rest: 5, rounds: 1e9 } }];
  for (const a of bad) assert.equal(act(s, a as Action, 0), null, JSON.stringify(a));
  assert.equal(act(newStage('h'), { do: 'play', at: 0 }, 0), null, 'nothing to play yet');
});
