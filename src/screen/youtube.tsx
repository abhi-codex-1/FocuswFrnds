import { useEffect, useRef, useState } from 'react';
import { position, type Action, type Video } from '../../shared/stage';

interface YTPlayer {
  destroy(): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setPlaybackRate(rate: number): void;
  getPlaybackRate(): number;
  getCurrentTime(): number;
  getPlayerState(): number;
}
interface YTApi {
  Player: new (el: HTMLElement, options: object) => YTPlayer;
}
declare global {
  interface Window {
    YT?: YTApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const ENDED = 0, PLAYING = 1, PAUSED = 2, BUFFERING = 3;

/** Video id from any common YouTube link, or from a bare id. */
export function videoId(input: string): string | null {
  const text = input.trim();
  if (/^[\w-]{11}$/.test(text)) return text;
  let url: URL;
  try {
    url = new URL(/^https?:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  let id: string | null | undefined = null;
  if (host === 'youtu.be') id = parts[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = url.searchParams.get('v') ?? (['embed', 'live', 'shorts'].includes(parts[0]) ? parts[1] : null);
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

let api: Promise<YTApi> | null = null;

function loadApi(): Promise<YTApi> {
  api ??= new Promise<YTApi>((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => {
      api = null;
      s.remove();
      reject(new Error('YouTube did not load'));
    };
    document.head.append(s);
  });
  return api;
}

function explain(code: number): string {
  if (code === 101 || code === 150) return "This video's owner doesn't allow it to play on other sites. Try another link.";
  if (code === 100) return 'This video is private or has been removed. Try another link.';
  if (code === 5) return 'YouTube stopped playing. Try again in a moment.';
  return `YouTube couldn't play this video (error ${code}). Try another link.`;
}

interface Props {
  /** Where the room is, with `since` on this computer's clock. */
  video: Video;
  /** May this person's play, pause and seek steer the whole room? */
  control: boolean;
  /** Goes up when they ask to catch up with the room. */
  catchUp: number;
  onAct(a: Action): void;
  /** The room is playing, but this person isn't. */
  onBehind(behind: boolean): void;
  onError(message: string): void;
}

/** How far apart two people may drift, in seconds, before one is moved. */
const DRIFT = 0.9;
const POLL = 400;

/**
 * YouTube's own player, kept in step with the room.
 *
 * Twice a second or so it compares the player with the room. A change the room didn't make must
 * have come from this person: someone in control steers the room with it, anyone else is brought
 * back. The one exception is a viewer's pause, which is theirs until they press play again.
 */
export function YouTube(props: Props) {
  const box = useRef<HTMLDivElement>(null);
  const p = useRef(props);
  p.current = props;
  const follow = useRef<() => void>(() => {});
  const resume = useRef<() => void>(() => {});
  const { id, playing, at, rate } = props.video;
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let player: YTPlayer | null = null;
    let gone = false;
    let timer = 0, retry = 0;
    let cleanup = () => {};
    // The API swaps this element for its iframe, so React must not own it.
    const target = document.createElement('div');
    box.current!.append(target);

    /** Until then, leave the player alone: it is still acting on something just asked of it. */
    let quietUntil = 0;
    let last = { pos: 0, at: 0, state: -1 };
    let personalPause = false;
    let started = false;
    let nextFix = 0, fixGap = 3000;
    const hush = (ms: number) => (quietUntil = Math.max(quietUntil, performance.now() + ms));
    const where = () => position(p.current.video, Date.now());

    const seek = (to: number) => {
      player!.seekTo(to, true);
      last = { ...last, pos: to, at: performance.now() };
      hush(900);
    };
    const tell = (a: Action) => {
      p.current.onAct(a);
      hush(1200);
    };

    /** Make the player match the room now. */
    follow.current = () => {
      if (!player) return;
      const v = p.current.video;
      const state = player.getPlayerState();
      if (player.getPlaybackRate() !== v.rate) player.setPlaybackRate(v.rate);
      if (!v.playing) {
        if (state === PLAYING || state === BUFFERING) player.pauseVideo();
        if (Math.abs(player.getCurrentTime() - v.at) > 0.5 && started) seek(v.at);
        hush(900);
      } else if (!personalPause) {
        if (Math.abs(player.getCurrentTime() - where()) > DRIFT && state !== ENDED) seek(where());
        if (state !== PLAYING && state !== ENDED) player.playVideo();
        hush(900);
      }
    };

    const check = () => {
      const { video: v, control } = p.current;
      const now = performance.now();
      const state = player!.getPlayerState();
      const pos = player!.getCurrentTime();
      const rate = player!.getPlaybackRate();
      const passed = ((now - last.at) / 1000) * rate;
      // A stall only ever falls short of the time that passed; a seek overshoots it or goes back.
      const jumped = last.at > 0 && (pos < last.pos - 1 || pos > last.pos + passed + 1.2);
      const was = last.state;
      if (state === PLAYING) started = true;
      p.current.onBehind(v.playing && (state === PAUSED || (!started && state !== BUFFERING)) && now > quietUntil);
      if (now < quietUntil) {
        last = { pos, at: now, state };
        return;
      }
      last = { pos, at: now, state };
      if (!started) return;
      // Said right away, so everyone loads the new spot together.
      if (control && jumped) return tell({ do: 'seek', at: pos });
      if (state === BUFFERING) return;

      if (state === PLAYING && personalPause) {
        personalPause = false;
        return follow.current();
      }
      if (control) {
        // Dragging along YouTube's bar pauses for a moment, so a pause must last two looks.
        if (state === PAUSED && v.playing) return was === PAUSED ? tell({ do: 'pause', at: pos }) : undefined;
        if (state === PLAYING && !v.playing) return tell({ do: 'play', at: pos });
        if (rate !== v.rate) return tell({ do: 'rate', rate, at: pos });
      } else {
        if (state === PAUSED && v.playing) {
          personalPause = true;
          return;
        }
        if ((state === PLAYING && !v.playing) || rate !== v.rate || jumped) return follow.current();
      }
      if (state === PLAYING && v.playing) {
        if (Math.abs(pos - where()) <= DRIFT) fixGap = 3000;
        else if (now > nextFix) {
          // On a slow connection, correct less and less often: constant seeking is worse than lagging.
          nextFix = now + fixGap;
          fixGap = Math.min(30_000, fixGap * 2);
          seek(where());
        }
      }
    };

    loadApi().then(
      (yt) => {
        if (gone) return;
        const made = new yt.Player(target, {
          width: '100%',
          height: '100%',
          videoId: id,
          playerVars: { autoplay: p.current.video.playing ? 1 : 0, playsinline: 1, rel: 0, start: Math.floor(where()) },
          events: {
            onReady: () => {
              if (gone) return;
              player = made;
              follow.current();
              hush(2500);
              timer = window.setInterval(check, POLL);
            },
            onError: (e: { data: number }) => {
              if (gone) return;
              // Error 5 is a hiccup in the player, not a problem with the video: start a fresh one.
              if (e.data === 5 && attempt < 3) retry = window.setTimeout(() => setAttempt(attempt + 1), 700 * (attempt + 1));
              else p.current.onError(explain(e.data));
            },
          },
        });
        if (gone) made.destroy();
        else cleanup = () => made.destroy();
      },
      () => {
        if (!gone) p.current.onError("Couldn't reach YouTube. Check your connection, then try again.");
      },
    );
    resume.current = () => {
      personalPause = false;
      follow.current();
    };
    return () => {
      gone = true;
      clearInterval(timer);
      clearTimeout(retry);
      follow.current = () => {};
      p.current.onBehind(false);
      cleanup();
      target.remove();
    };
  }, [id, attempt]);

  // `since` is left out on purpose: re-measuring the clock nudges it without anything happening.
  useEffect(() => follow.current(), [playing, at, rate]);
  useEffect(() => {
    if (props.catchUp) resume.current();
  }, [props.catchUp]);

  return <div ref={box} className="size-full bg-black" />;
}
