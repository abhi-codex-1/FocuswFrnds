import { useState, type FormEvent, type ReactNode } from 'react';
import { HALL, hall, type Seat } from '../hall/layout';
import { TIER_COLORS } from '../hall/model';
import type { Action, Video } from '../../shared/stage';
import type { Showing } from '../screen/BigScreen';
import { SAMPLE, type Quiz } from '../screen/quiz';
import { clock, PLAN_MAX, remaining, useNow, type Plan, type Timer } from '../screen/timer';
import { videoId } from '../screen/youtube';

const button = 'h-10 rounded-lg px-4 text-sm font-semibold transition-colors disabled:opacity-40';
export const primary = `${button} bg-gold text-on-accent hover:bg-[#ffd98c]`;
export const quiet = `${button} bg-cream/10 text-cream hover:bg-cream/20`;
const field = 'h-10 w-full rounded-lg border border-cream/20 bg-ink px-3 text-sm text-cream placeholder:text-cream/50';

interface SeatPickerProps {
  section: number | null;
  seat: Seat | null;
  isTaken(s: Seat): boolean;
  onSection(i: number): void;
  onSeat(s: Seat): void;
}

/** Reaches every seat without the 3D view. */
export function SeatPicker({ section, seat, isTaken, onSection, onSeat }: SeatPickerProps) {
  const current = section === null ? null : hall.sections[section];
  const inSection = seat && seat.section === section ? seat : null;
  const rows = current ? hall.rows.filter((r) => r.tier === current.tier) : [];
  const inRow = current && inSection ? current.seats.filter((s) => s.row === inSection.row) : [];
  return (
    <section aria-label="Your seat">
      <h2 className="font-display text-2xl font-bold">Pick your seat</h2>
      <p className="mt-1 text-sm text-cream/70">Choose a section in the hall, then a chair. Or use these menus.</p>
      <div className="mt-4 grid grid-cols-3 gap-2 text-xs text-cream/70">
        <label>
          Section
          <select className={`${field} mt-1`} value={section ?? ''} onChange={(e) => onSection(+e.target.value)}>
            <option value="" disabled>–</option>
            {HALL.tiers.map((t, ti) => (
              <optgroup key={t.name} label={t.name}>
                {hall.sections.map((s, i) => s.tier === ti && <option key={s.id} value={i}>{s.id}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          Row
          <select className={`${field} mt-1`} disabled={!current} value={inSection?.row ?? ''}
            onChange={(e) => {
              const row = current!.seats.filter((s) => s.row === +e.target.value);
              const middle = Math.floor(row.length / 2);
              const free = row.filter((s) => !isTaken(s)).sort((a, b) => Math.abs(a.number - 1 - middle) - Math.abs(b.number - 1 - middle))[0];
              if (free) onSeat(free);
            }}>
            <option value="" disabled>–</option>
            {rows.map((r) => <option key={r.row} value={r.row}>{r.row}</option>)}
          </select>
        </label>
        <label>
          Seat
          <select className={`${field} mt-1`} disabled={!inSection} value={inSection?.number ?? ''}
            onChange={(e) => onSeat(inRow.find((s) => s.number === +e.target.value)!)}>
            <option value="" disabled>–</option>
            {inRow.map((s) => <option key={s.number} value={s.number} disabled={isTaken(s)}>{s.number}{isTaken(s) && ' (taken)'}</option>)}
          </select>
        </label>
      </div>
      <ul className="mt-4 flex gap-4 text-xs text-cream/75">
        {HALL.tiers.map((t, i) => (
          <li key={t.name} className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm" style={{ background: TIER_COLORS[i] }} />{t.name}
          </li>
        ))}
      </ul>
    </section>
  );
}

interface ProgrammeProps {
  show: Showing;
  video: Video | null;
  timer: Timer;
  quiz: Quiz | null;
  /** May this person change what the room sees? */
  control: boolean;
  hostName: string;
  onChange(a: Action): void;
  onVideo(id: string): void;
  onQuiz(): void;
  onAnswer(option: number): void;
  onNext(): void;
  onPractice(on: boolean): void;
}

type Tab = 'video' | 'timer' | 'quiz';
const TABS: { id: Tab; label: string }[] = [
  { id: 'video', label: 'Video' },
  { id: 'timer', label: 'Timer' },
  { id: 'quiz', label: 'Quiz' },
];

/** Decides what the big screen shows, for the whole room. */
export function Programme(p: ProgrammeProps) {
  const [tab, setTab] = useState<Tab>('video');
  const locked = !p.control && tab !== 'quiz';
  return (
    <section aria-label="On the screen">
      <h2 className="font-display text-2xl font-bold">On the screen</h2>
      <p className="mt-1 text-sm text-cream/70">
        {p.control ? 'Everyone in the room sees what you put on.' : `${p.hostName} controls the screen for everyone.`}
      </p>
      <div role="tablist" className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-ink p-1">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-colors ${
              tab === t.id ? 'bg-velvet text-white' : 'text-cream/75 hover:text-cream'}`}>
            {t.label}
            {p.show === t.id && <span className="size-1.5 rounded-full bg-gold" aria-label="showing now" />}
          </button>
        ))}
      </div>
      <fieldset role="tabpanel" className="mt-4 min-w-0" disabled={locked}>
        {tab === 'video' && <VideoTab {...p} />}
        {tab === 'timer' && <TimerTab {...p} />}
        {tab === 'quiz' && <QuizTab {...p} />}
      </fieldset>
      {p.control && (p.show === 'video' || p.show === 'timer') && (
        <button className="mt-5 text-sm text-cream/70 underline underline-offset-4 hover:text-cream" onClick={() => p.onChange({ do: 'show', show: 'idle' })}>
          Clear the screen
        </button>
      )}
    </section>
  );
}

function VideoTab({ show, video, onVideo, onChange }: ProgrammeProps) {
  const [link, setLink] = useState('');
  const [bad, setBad] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const id = videoId(link);
    setBad(!id);
    if (id) onVideo(id);
  };
  return (
    <form onSubmit={submit}>
      <label className="text-sm text-cream/75" htmlFor="link">YouTube link</label>
      <input id="link" className={`${field} mt-1`} value={link} placeholder="youtube.com/watch?v=…" autoComplete="off"
        aria-invalid={bad} aria-describedby={bad ? 'link-error' : undefined}
        onChange={(e) => { setLink(e.target.value); setBad(false); }} />
      {bad && <p id="link-error" className="mt-2 text-sm text-warn">That isn't a YouTube video link. Copy it from the address bar or the Share button.</p>}
      <div className="mt-3 flex gap-2">
        <button className={primary} disabled={!link.trim()}>Play video</button>
        {video && show !== 'video' && <button type="button" className={quiet} onClick={() => onChange({ do: 'show', show: 'video' })}>Resume last</button>}
      </div>
    </form>
  );
}

const PRESETS: Plan[] = [
  { focus: 25, rest: 5, rounds: 4 },
  { focus: 50, rest: 10, rounds: 2 },
  { focus: 90, rest: 15, rounds: 2 },
];

function TimerTab({ show, timer, onChange }: ProgrammeProps) {
  const running = timer.endsAt !== null;
  const now = useNow(running);
  const { plan } = timer;
  const onPlan = (p: Plan) => onChange({ do: 'plan', plan: p });
  const op = (o: 'start' | 'pause' | 'skip' | 'reset') => () => onChange({ do: 'timer', op: o });
  const fresh = !running && timer.phase === 'focus' && timer.round === 1 && timer.left === plan.focus * 60_000;
  const set = (key: keyof Plan, raw: string) => {
    const n = Math.round(+raw);
    if (n >= 1) onPlan({ ...plan, [key]: Math.min(PLAN_MAX[key], n) });
  };
  return (
    <div>
      {fresh ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            {PRESETS.map((x) => {
              const on = x.focus === plan.focus && x.rest === plan.rest && x.rounds === plan.rounds;
              return (
                <button key={x.focus} aria-pressed={on} onClick={() => onPlan(x)}
                  className={`rounded-lg border py-2 text-center transition-colors ${on ? 'border-gold bg-gold/15' : 'border-cream/20 hover:border-cream/50'}`}>
                  <span className="font-display block text-2xl leading-none font-bold">{x.focus}/{x.rest}</span>
                  <span className="text-xs text-cream/70">{x.rounds} rounds</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-cream/70">
            {([['focus', 'Focus min'], ['rest', 'Break min'], ['rounds', 'Rounds']] as const).map(([k, label]) => (
              <label key={k}>
                {label}
                <NumberField key={plan[k]} value={plan[k]} max={PLAN_MAX[k]} onCommit={(v) => set(k, v)} />
              </label>
            ))}
          </div>
        </>
      ) : (
        <p className="text-sm text-cream/75">
          <span className="font-display mr-2 text-3xl font-bold text-cream tabular-nums">{clock(remaining(timer, now))}</span>
          {timer.phase === 'done' ? 'Session done' : `${timer.phase === 'break' ? 'Break' : 'Focus'}, round ${timer.round} of ${plan.rounds}`}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {timer.phase !== 'done' && <button className={primary} onClick={op(running ? 'pause' : 'start')}>{running ? 'Pause' : fresh ? 'Start timer' : 'Resume'}</button>}
        {!fresh && timer.phase !== 'done' && <button className={quiet} onClick={op('skip')}>Skip</button>}
        {!fresh && <button className={quiet} onClick={op('reset')}>Reset</button>}
        {!fresh && show !== 'timer' && <button className={quiet} onClick={() => onChange({ do: 'show', show: 'timer' })}>Show on screen</button>}
      </div>
    </div>
  );
}

function NumberField({ value, max, onCommit }: { value: number; max: number; onCommit(v: string): void }) {
  const [text, setText] = useState(String(value));
  return (
    <input type="number" min={1} max={max} className={`${field} mt-1`} value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      onBlur={() => { onCommit(text); setText(String(value)); }} />
  );
}

function QuizTab({ show, quiz, onQuiz, onPractice, onAnswer, onNext }: ProgrammeProps) {
  const going = quiz && !quiz.finished;
  return (
    <div>
      <p className="text-sm text-cream/75">
        Practise by yourself: friends don't see this one. {SAMPLE.length} sample questions, 20 seconds each. Faster answers score more. Answer here, on the screen, or with keys 1 to 4.
      </p>
      {going && show === 'quiz' && (quiz.picked === null ? (
        <div className="mt-4 grid gap-2">
          {SAMPLE[quiz.index].options.map((o, i) => (
            <button key={o} className={`${quiet} flex items-center gap-3 text-left`} onClick={() => onAnswer(i)}>
              <span className="font-display text-lg text-gold">{i + 1}</span>{o}
            </button>
          ))}
        </div>
      ) : (
        <button className={`${primary} mt-4 w-full`} onClick={onNext}>Next</button>
      ))}
      <div className="mt-4 flex flex-wrap gap-2">
        <button className={going ? quiet : primary} onClick={onQuiz}>{quiz ? 'Start again' : 'Start quiz'}</button>
        {going && show !== 'quiz' && <button className={primary} onClick={() => onPractice(true)}>Back to quiz</button>}
        {show === 'quiz' && <button className={quiet} onClick={() => onPractice(false)}>Room's screen</button>}
      </div>
    </div>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <div className="border-b border-cream/10 p-5">{children}</div>;
}
