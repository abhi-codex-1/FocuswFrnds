import { useEffect, useState } from 'react';

export * from '../../shared/timer';

export function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Current time, refreshed while `on`. */
export function useNow(on: boolean): number {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    set(Date.now());
    const id = setInterval(() => set(Date.now()), 200);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

let audio: AudioContext | null = null;

/** Browsers only allow sound after a click, so call this from one. */
export function wakeAudio(): void {
  audio ??= new AudioContext();
  void audio.resume();
}

export function chime(): void {
  if (!audio) return;
  [523.25, 659.25, 783.99].forEach((hz, i) => {
    const at = audio!.currentTime + i * 0.22;
    const osc = audio!.createOscillator();
    const gain = audio!.createGain();
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.4);
    osc.connect(gain).connect(audio!.destination);
    osc.start(at);
    osc.stop(at + 1.5);
  });
}
