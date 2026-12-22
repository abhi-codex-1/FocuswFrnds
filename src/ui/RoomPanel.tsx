import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LIMITS, type Message, type Person, type RoomState } from '../../shared/protocol';
import { HALL, hall, parseSeat } from '../hall/layout';
import { primary, quiet } from './Panel';

export function RoomHeader({ room, offline, admin, onLeave }: { room: RoomState; offline: boolean; admin: boolean; onLeave(): void }) {
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const copy = async () => {
    const url = `${location.origin}/?room=${room.code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setLink(url); // Clipboard blocked: show it to copy by hand.
    }
  };
  return (
    <header className={`border-b border-cream/10 p-5 pb-4 ${admin ? 'border-t-4 border-t-gold bg-gold/10' : ''}`}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs text-cream/70">{admin ? <b className="text-gold">You're the admin</b> : 'Room code'}</p>
          <p className="font-display text-4xl leading-none font-extrabold tracking-wide text-gold select-all">{room.code}</p>
        </div>
        <div className="flex gap-2">
          <button className={primary} title="Copy the invite link" onClick={copy}>{copied ? 'Copied' : 'Invite'}</button>
          <button className={quiet} onClick={onLeave}>Leave</button>
        </div>
      </div>
      {link && <input readOnly aria-label="Invite link" value={link} onFocus={(e) => e.target.select()} className="mt-3 h-10 w-full rounded-lg bg-ink px-3 text-sm" />}
      <p role="status" className={offline ? 'mt-3 text-sm text-warn' : 'sr-only'}>{offline ? 'Connection lost. Reconnecting…' : ''}</p>
    </header>
  );
}

function place(p: Person): string {
  if (!p.online) return 'Reconnecting';
  const s = p.seat && parseSeat(p.seat);
  if (!s) return 'Choosing a seat';
  const section = hall.sections[s.section];
  return `${HALL.tiers[section.tier].name} ${section.id}, row ${s.row}, seat ${s.number}`;
}

const small = 'h-8 shrink-0 rounded-lg bg-cream/10 px-2.5 text-xs font-semibold hover:bg-cream/20';

interface PeopleProps { people: Person[]; me: string; host: string; onVisit(p: Person): void }

export function People({ people, me, host, onVisit }: PeopleProps) {
  return (
    <ul className="p-3">
      {people.map((p) => (
        <li key={p.id} className={`flex items-center gap-3 rounded-lg p-2 ${p.online ? '' : 'opacity-50'}`}>
          <span className={`font-display grid size-9 shrink-0 place-items-center rounded-full text-xl font-extrabold text-on-accent ${p.id === me ? 'bg-gold' : 'bg-mint'}`}>
            {[...p.name][0].toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{p.name}{p.id === me && ' (you)'}{p.id === host && <span className="font-normal text-gold"> admin</span>}{p.muted && <span className="font-normal text-cream/70"> muted</span>}</span>
            <span className="block truncate text-xs text-cream/70">{place(p)}</span>
          </span>
          {p.id !== me && p.seat && <button className={small} onClick={() => onVisit(p)}>Sit near</button>}
        </li>
      ))}
    </ul>
  );
}

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

interface ChatProps {
  messages: Message[];
  me: string;
  /** Why this person can't write right now, if they can't. */
  closed: string | null;
  onSay(text: string): Promise<string | null>;
}

export function Chat({ messages, me, closed, onSay }: ChatProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const pinned = useRef(true);
  const newest = messages.at(-1)?.id;

  useEffect(() => {
    // Follow new messages, unless they've scrolled up to read.
    if (pinned.current) list.current!.scrollTop = list.current!.scrollHeight;
  }, [newest]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    pinned.current = true;
    const problem = await onSay(text);
    setSending(false);
    setError(problem);
    if (!problem) setText('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ol ref={list} aria-live="polite" aria-label="Messages" className="min-h-0 flex-1 overflow-y-auto p-4"
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}>
        {messages.map((m, i) => {
          if (!m.from) return <li key={m.id} className="py-2 text-center text-xs text-cream/65">{m.text}</li>;
          const before = messages[i - 1];
          const follows = before?.from?.id === m.from.id && m.at - before.at < 180_000;
          const mine = m.from.id === me;
          return (
            <li key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'} ${follows ? 'mt-1' : 'mt-3'}`}>
              {!follows && <span className="mb-1 text-xs text-cream/70">{mine ? 'You' : m.from.name}, {time(m.at)}</span>}
              <span className={`max-w-[88%] rounded-xl px-3 py-2 text-sm wrap-anywhere ${mine ? 'bg-velvet text-white' : 'bg-cream/10'}`}>{m.text}</span>
            </li>
          );
        })}
      </ol>
      <form onSubmit={send} className="border-t border-cream/10 p-3">
        {error && <p role="alert" className="mb-2 text-sm text-warn">{error}</p>}
        <div className="flex gap-2">
          <input aria-label="Message" disabled={!!closed} placeholder={closed ?? 'Message the room'} autoComplete="off" maxLength={LIMITS.message} value={text}
            onChange={(e) => { setText(e.target.value); setError(null); }}
            className="h-10 min-w-0 flex-1 rounded-lg border border-cream/20 bg-ink px-3 text-sm placeholder:text-cream/60" />
          <button className={primary} disabled={!text.trim() || sending || !!closed}>Send</button>
        </div>
      </form>
    </div>
  );
}
