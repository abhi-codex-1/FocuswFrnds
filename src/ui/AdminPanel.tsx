import { useEffect, useState, type ReactNode } from 'react';
import type { Manage, RoomState } from '../../shared/protocol';
import type { Lights, Voice } from '../../shared/stage';
import { Card, primary } from './Panel';

interface Props { room: RoomState; onManage(a: Manage): void }

const small = 'h-8 shrink-0 rounded-lg px-2.5 text-xs font-semibold';
const plain = `${small} bg-cream/10 hover:bg-cream/20`;
const gold = `${small} bg-gold text-on-accent hover:bg-[#ffd98c]`;

const LIGHTS: { id: Lights; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'up', label: 'On' },
  { id: 'down', label: 'Off' },
];

const VOICES: { id: Voice; label: string }[] = [
  { id: 'everyone', label: 'Everyone' },
  { id: 'admin', label: 'Only me' },
  { id: 'off', label: 'Nobody' },
];

/** Everything only the admin can do. The server checks every one of these again. */
export function AdminPanel({ room, onManage }: Props) {
  const { stage, people, me } = room;
  const { waiting, blocked } = room.door ?? { waiting: [], blocked: [] };
  const others = people.filter((p) => p.id !== me);
  return (
    <>
      <Card>
        <Title>Asking to join</Title>
        {waiting.length === 0 ? (
          <p className="mt-1 text-sm text-cream/70">{stage.approval ? 'Nobody is waiting.' : 'Anyone with the link walks straight in.'}</p>
        ) : (
          <ul className="mt-3 grid gap-2">
            {waiting.map((w) => (
              <li key={w.id} className="flex items-center gap-2 rounded-lg bg-gold/15 py-2 pr-2 pl-3">
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{w.name}</span>
                <button className={gold} aria-label={`Accept ${w.name}`} onClick={() => onManage({ do: 'admit', id: w.id })}>Accept</button>
                <button className={plain} aria-label={`Decline ${w.name}`} onClick={() => onManage({ do: 'decline', id: w.id })}>Decline</button>
              </li>
            ))}
          </ul>
        )}
        <Switch label="Ask me before anyone joins" on={stage.approval} onChange={(on) => onManage({ do: 'approval', on })} />
      </Card>

      <Card>
        <Title>Hall lights</Title>
        <p className="mt-1 text-sm text-cream/70">Changes them for the whole room. Auto dims them when something is on.</p>
        <Choice label="Hall lights" options={LIGHTS} value={stage.lights} onPick={(lights) => onManage({ do: 'lights', lights })} />
      </Card>

      <Card>
        <Title>Voice</Title>
        <p className="mt-1 text-sm text-cream/70">Who can talk. Everyone's mic starts off until they turn it on.</p>
        <Choice label="Who can talk" options={VOICES} value={stage.voice} onPick={(voice) => onManage({ do: 'voice', voice })} />
        <Switch label="Close mics during focus rounds, except mine" on={stage.quietFocus} onChange={(on) => onManage({ do: 'quietFocus', on })} />
        {others.some((p) => p.mic) && (
          <button className={`${plain} mt-3`} onClick={() => onManage({ do: 'hush' })}>
            Turn off every mic ({others.filter((p) => p.mic).length} on)
          </button>
        )}
      </Card>

      <Card>
        <Title>What others may do</Title>
        <Switch label="Control the screen" on={stage.open} onChange={(on) => onManage({ do: 'open', on })} />
        <Switch label="Chat" on={stage.chat} onChange={(on) => onManage({ do: 'chat', on })} />
      </Card>

      <Card>
        <Title>Manage people</Title>
        {others.length === 0 && <p className="mt-1 text-sm text-cream/70">You're the only one here.</p>}
        <ul className="mt-3 grid gap-4">
          {others.map((p) => (
            <li key={p.id}>
              <p className="truncate text-sm font-semibold">
                {p.name}
                {(p.muted || !p.online || p.mic) && <span className="font-normal text-cream/70"> {[p.muted && 'muted', p.mic && 'mic on', !p.online && 'reconnecting'].filter(Boolean).join(', ')}</span>}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button className={plain} title={p.muted ? 'Let them chat and talk again' : 'Stop them chatting and talking'}
                  onClick={() => onManage({ do: p.muted ? 'unmute' : 'mute', id: p.id })}>{p.muted ? 'Unmute' : 'Mute'}</button>
                {p.online && <Sure ask="Give up admin?" className={plain} onSure={() => onManage({ do: 'admin', id: p.id })}>Make admin</Sure>}
                <Sure ask={`Remove ${p.name}?`} className={plain} onSure={() => onManage({ do: 'remove', id: p.id })}>Remove</Sure>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      {blocked.length > 0 && (
        <Card>
          <Title>Not allowed in</Title>
          <ul className="mt-3 grid gap-2">
            {blocked.map((b) => (
              <li key={b.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm">{b.name}</span>
                <button className={plain} aria-label={`Let ${b.name} ask again`} onClick={() => onManage({ do: 'unblock', id: b.id })}>Let them ask again</button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="p-5">
        <Sure ask="End it for everyone?" className={`${primary} w-full bg-velvet! text-white! hover:bg-[#b92a3a]!`} onSure={() => onManage({ do: 'end' })}>End room</Sure>
      </div>
    </>
  );
}

function Choice<T extends string>({ label, options, value, onPick }: { label: string; options: { id: T; label: string }[]; value: T; onPick(v: T): void }) {
  return (
    <div role="radiogroup" aria-label={label} className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-ink p-1">
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} onClick={() => onPick(o.id)}
          className={`h-9 rounded-lg text-sm font-semibold transition-colors ${value === o.id ? 'bg-velvet text-white' : 'text-cream/75 hover:text-cream'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const Title = ({ children }: { children: ReactNode }) => <h2 className="font-display text-2xl font-bold">{children}</h2>;

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange(on: boolean): void }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className="mt-3 flex w-full items-center justify-between gap-3 text-left text-sm">
      {label}
      <span className={`flex h-6 w-10 shrink-0 rounded-full p-0.5 transition-colors ${on ? 'bg-gold' : 'bg-cream/25'}`}>
        <span className={`size-5 rounded-full bg-ink transition-transform ${on ? 'translate-x-4' : ''}`} />
      </span>
    </button>
  );
}

/** A button for things that are hard to undo: the first press asks, the second one does it. */
function Sure({ ask, className, onSure, children }: { ask: string; className: string; onSure(): void; children: ReactNode }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const id = setTimeout(() => setAsking(false), 4000);
    return () => clearTimeout(id);
  }, [asking]);
  return (
    <button className={`${className} max-w-full truncate ${asking ? 'ring-2 ring-gold' : ''}`} onBlur={() => setAsking(false)}
      onClick={() => { if (asking) onSure(); setAsking(!asking); }}>
      {asking ? ask : children}
    </button>
  );
}
