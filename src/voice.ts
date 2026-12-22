/**
 * Talking in a room. Every two people get a direct audio link between their browsers (WebRTC);
 * the room server only passes the setup messages along, so voice adds almost nothing to its load.
 * Voice alone is small (about 30 kbps a person), so even 20 people linked to each other is fine.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomState, Signal } from '../shared/protocol';
import { silenced, type Stage } from '../shared/stage';
import type { VoiceLine } from './room';

/** Public address finders. Most connections need nothing more. */
const ICE: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

/** A mic left unused this long is let go, so the browser stops showing it as recording. */
const RELEASE_MS = 20_000;
/** How loud counts as talking (RMS, 0 to 1), and how long a pause still counts. */
const LOUD = 0.025;
const HOLD_MS = 450;

interface Peer {
  pc: RTCPeerConnection;
  offerer: boolean;
  sender: RTCRtpSender | null;
  audio: HTMLAudioElement;
  level: AnalyserNode | null;
  /** Candidates that came before the description they belong to. */
  early: RTCIceCandidateInit[];
}

const problemOf = (e: unknown): string => {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return "Allow the microphone in your browser's address bar, then try again.";
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone found. Plug one in and try again.';
  if (name === 'NotReadableError') return 'Another app is using the microphone.';
  return "Couldn't start the microphone.";
};

export class VoiceLinks {
  private readonly peers = new Map<string, Peer>();
  private me = '';
  private wanted = new Set<string>();
  private heard = new Set<string>();
  private track: MediaStreamTrack | null = null;
  private getting: Promise<MediaStreamTrack> | null = null;
  private sending = false;
  private release: ReturnType<typeof setTimeout> | undefined;
  private ctx: AudioContext | null = null;
  private myLevel: AnalyserNode | null = null;
  private readonly loudAt = new Map<string, number>();
  private speaking = new Set<string>();
  private poll: ReturnType<typeof setInterval> | undefined;
  private closed = false;
  private readonly samples = new Float32Array(512);

  constructor(
    private readonly send: (to: string, s: Signal) => void,
    private readonly onSpeaking: (ids: Set<string>) => void,
  ) {}

  /** Who is in the room and online, not counting me. */
  setPeople(me: string, others: string[]): void {
    this.me = me;
    this.wanted = new Set(others);
    for (const id of [...this.peers.keys()]) if (!this.wanted.has(id)) this.drop(id);
    for (const id of others) {
      if (this.peers.has(id)) continue;
      // One side offers, so the two never talk over each other.
      if (this.offersTo(id)) this.open(id, true);
      else this.send(id, { kind: 'hello' });
    }
  }

  /** Whose sound to play. Everyone else is kept silent here, whatever their page sends. */
  setHeard(ids: Set<string>): void {
    this.heard = ids;
    for (const [id, p] of this.peers) p.audio.muted = !ids.has(id);
  }

  async receive(from: string, s: Signal): Promise<void> {
    if (this.closed || !this.wanted.has(from)) return;
    const mine = this.peers.get(from);
    switch (s.kind) {
      case 'hello':
        // They have no link to me: after a reload, say. Start again, unless an offer is already on its way.
        if (!this.offersTo(from) || (mine && !mine.pc.remoteDescription)) return;
        this.drop(from);
        this.open(from, true);
        return;
      case 'offer': {
        if (this.offersTo(from)) return;
        this.drop(from);
        const peer = this.open(from, false);
        try {
          await peer.pc.setRemoteDescription({ type: 'offer', sdp: s.sdp });
          const t = peer.pc.getTransceivers()[0];
          if (!t || this.peers.get(from) !== peer) return;
          t.direction = 'sendrecv';
          peer.sender = t.sender;
          if (this.track) await t.sender.replaceTrack(this.track);
          await peer.pc.setLocalDescription(await peer.pc.createAnswer());
          if (this.peers.get(from) !== peer) return;
          this.send(from, { kind: 'answer', sdp: peer.pc.localDescription!.sdp });
          await this.flush(peer);
        } catch {
          this.retry(from, peer);
        }
        return;
      }
      case 'answer':
        if (!mine?.offerer || mine.pc.signalingState !== 'have-local-offer') return;
        try {
          await mine.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp });
          await this.flush(mine);
        } catch {
          this.retry(from, mine);
        }
        return;
      case 'ice':
        if (!mine) return;
        if (!mine.pc.remoteDescription) mine.early.push(s.candidate);
        else await mine.pc.addIceCandidate(s.candidate).catch(() => {});
    }
  }

  /** Starts or stops sending my mic. Says what went wrong, if it couldn't start. */
  async setSending(on: boolean): Promise<string | null> {
    this.sending = on;
    clearTimeout(this.release);
    if (!on) {
      if (this.track) this.track.enabled = false;
      this.release = setTimeout(() => this.letGo(), RELEASE_MS);
      return null;
    }
    void this.audio()?.resume();
    try {
      const track = await this.mic();
      track.enabled = this.sending;
      return null;
    } catch (e) {
      this.sending = false;
      return problemOf(e);
    }
  }

  close(): void {
    this.closed = true;
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.letGo();
    clearInterval(this.poll);
    void this.ctx?.close();
    this.ctx = null;
  }

  /* ---------- links ---------- */

  private offersTo(id: string): boolean {
    return this.me < id;
  }

  private open(id: string, offerer: boolean): Peer {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const audio = new Audio();
    audio.autoplay = true;
    audio.muted = !this.heard.has(id);
    const peer: Peer = { pc, offerer, sender: null, audio, level: null, early: [] };
    this.peers.set(id, peer);
    pc.onicecandidate = (e) => {
      if (!e.candidate || this.peers.get(id) !== peer) return;
      const { candidate, sdpMid, sdpMLineIndex } = e.candidate;
      this.send(id, { kind: 'ice', candidate: { candidate, sdpMid, sdpMLineIndex } });
    };
    pc.ontrack = (e) => {
      const stream = new MediaStream([e.track]);
      audio.srcObject = stream;
      audio.play().catch(() => {
        // Sound before any click on the page: play once they do click.
        addEventListener('pointerdown', () => void audio.play().catch(() => {}), { once: true });
      });
      const ctx = this.audio();
      if (ctx) {
        peer.level = ctx.createAnalyser();
        peer.level.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(peer.level);
        this.listen();
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.retry(id, peer);
    };
    if (offerer) {
      const t = pc.addTransceiver('audio', { direction: 'sendrecv' });
      peer.sender = t.sender;
      void (async () => {
        try {
          if (this.track) await t.sender.replaceTrack(this.track);
          await pc.setLocalDescription(await pc.createOffer());
          if (this.peers.get(id) === peer) this.send(id, { kind: 'offer', sdp: pc.localDescription!.sdp });
        } catch {
          this.retry(id, peer);
        }
      })();
    }
    return peer;
  }

  private async flush(peer: Peer): Promise<void> {
    for (const c of peer.early.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
  }

  /** A link that broke: start it again in a moment, if they're still here. */
  private retry(id: string, peer: Peer): void {
    if (this.peers.get(id) !== peer) return;
    this.drop(id);
    setTimeout(() => {
      if (this.closed || !this.wanted.has(id) || this.peers.has(id)) return;
      if (this.offersTo(id)) this.open(id, true);
      else this.send(id, { kind: 'hello' });
    }, 1500);
  }

  private drop(id: string): void {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    this.loudAt.delete(id);
    p.pc.close();
    p.audio.srcObject = null;
  }

  /* ---------- my mic ---------- */

  private mic(): Promise<MediaStreamTrack> {
    if (this.track && this.track.readyState === 'live') return Promise.resolve(this.track);
    this.getting ??= (async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Talking needs a secure (https) page.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const track = stream.getAudioTracks()[0];
      track.enabled = false;
      this.track = track;
      await Promise.all([...this.peers.values()].map((p) => p.sender?.replaceTrack(track).catch(() => {})));
      const ctx = this.audio();
      if (ctx) {
        this.myLevel = ctx.createAnalyser();
        this.myLevel.fftSize = 512;
        ctx.createMediaStreamSource(new MediaStream([track])).connect(this.myLevel);
        this.listen();
      }
      return track;
    })().finally(() => {
      this.getting = null;
    });
    return this.getting;
  }

  private letGo(): void {
    if (!this.track || this.sending) return;
    this.track.stop();
    this.track = null;
    this.myLevel = null;
    for (const p of this.peers.values()) void p.sender?.replaceTrack(null).catch(() => {});
  }

  /* ---------- who is talking ---------- */

  private audio(): AudioContext | null {
    if (this.closed) return null;
    try {
      this.ctx ??= new AudioContext();
    } catch {
      return null;
    }
    return this.ctx;
  }

  private loud(a: AnalyserNode): boolean {
    a.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += v * v;
    return Math.sqrt(sum / this.samples.length) > LOUD;
  }

  private listen(): void {
    // Without a click on the page yet, levels can't be read: wait for one.
    if (this.ctx?.state === 'suspended') addEventListener('pointerdown', () => void this.ctx?.resume(), { once: true });
    this.poll ??= setInterval(() => {
      const now = performance.now();
      if (this.myLevel && this.sending && this.loud(this.myLevel)) this.loudAt.set(this.me, now);
      for (const [id, p] of this.peers) if (p.level && this.heard.has(id) && this.loud(p.level)) this.loudAt.set(id, now);
      const next = new Set([...this.loudAt].filter(([id, at]) => now - at < HOLD_MS && (id === this.me ? this.sending : this.heard.has(id))).map(([id]) => id));
      if (next.size !== this.speaking.size || [...next].some((id) => !this.speaking.has(id))) {
        this.speaking = next;
        this.onSpeaking(next);
      }
    }, 120);
  }
}

export interface VoiceState {
  /** The mic button is on: sending whenever talking is allowed. */
  open: boolean;
  /** Sending right now, by the button or by holding Space. */
  sending: boolean;
  /** Why I can't talk right now, if I can't. */
  blocked: string | null;
  /** Something went wrong with the mic. */
  problem: string | null;
  /** People talking right now, me included. */
  speaking: Set<string>;
  toggle(): void;
  /** Push to talk. */
  hold(on: boolean): void;
}

const NOBODY = new Set<string>();

/** Voice for the room I'm in. `stage` must already be on this computer's clock. */
export function useVoice(room: RoomState | null, stage: Stage, line: VoiceLine, offline: boolean): VoiceState {
  const [open, setOpen] = useState(false);
  const [held, setHeld] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState<Set<string>>(NOBODY);
  const links = useRef<VoiceLinks | null>(null);
  const code = room?.code ?? null;
  const me = room?.people.find((p) => p.id === room.me);
  const now = Date.now();
  const blocked = room && me ? silenced(stage, room.me, me.muted, now) : null;
  const sending = !!room && (open || held) && !blocked;

  // A new set of links for each room.
  useEffect(() => {
    if (!code) return;
    const l = new VoiceLinks(line.send, setSpeaking);
    links.current = l;
    line.listen({
      signal: (from, s) => void l.receive(from, s),
      hush: () => {
        setOpen(false);
        setHeld(false);
      },
    });
    return () => {
      line.listen(null);
      l.close();
      links.current = null;
      setOpen(false);
      setHeld(false);
      setProblem(null);
      setSpeaking(NOBODY);
    };
  }, [code, line]);

  const others = room ? room.people.filter((p) => p.id !== room.me && p.online).map((p) => p.id).sort().join(' ') : '';
  useEffect(() => {
    if (room) links.current?.setPeople(room.me, others ? others.split(' ') : []);
  }, [others, code]);

  const heard = room ? room.people.filter((p) => p.id !== room.me && !silenced(stage, p.id, p.muted, now)).map((p) => p.id).sort().join(' ') : '';
  useEffect(() => {
    links.current?.setHeard(new Set(heard ? heard.split(' ') : []));
  }, [heard, code]);

  // Start or stop the mic, and tell the room.
  const turn = useRef(0);
  useEffect(() => {
    const l = links.current;
    if (!l) return;
    const mine = ++turn.current;
    void l.setSending(sending).then((p) => {
      if (mine !== turn.current) return;
      if (p) {
        setProblem(p);
        setOpen(false);
        setHeld(false);
      }
      line.mic(sending && !p);
    });
    if (sending) setProblem(null);
  }, [sending, code]);

  // Back after a dropped connection: the server forgot that my mic was on.
  useEffect(() => {
    if (!offline && sending) line.mic(true);
  }, [offline]);

  const toggle = useCallback(() => setOpen((o) => !o), []);
  const hold = useCallback((on: boolean) => setHeld(on), []);
  return { open, sending, blocked, problem, speaking, toggle, hold };
}
