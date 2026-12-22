import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { cleanCode, CODE_LENGTH, LIMITS, PASSWORD, type User } from '../../shared/protocol';
import { NOT_CONFIRMED, type AccountHandle } from '../account';
import type { Theme } from '../theme';
import { Hologram } from './Hologram';
import { primary, quiet } from './Panel';
import { ThemeToggle } from './ThemeToggle';

const input = 'h-12 min-w-0 rounded-lg border border-cream/30 bg-ink/80 px-4 text-base placeholder:text-cream/60';
const big = 'h-12! px-6! text-base!';
const link = 'underline underline-offset-4 hover:text-cream';

const FEATURES = ['YouTube in sync', 'Pomodoro timer', 'Quizzes', 'Room chat', 'Up to 20 friends'];

/**
 * The front page every screen before the hall sits in: a bar along the top, the words and the
 * form on the left, and the hall as a turning hologram on the right.
 */
interface LandingProps {
  nav?: ReactNode;
  theme: Theme;
  onTheme(): void;
  children: ReactNode;
}

export function Landing({ nav, theme, onTheme, children }: LandingProps) {
  return (
    <div className="absolute inset-0 z-10 overflow-y-auto bg-ink">
      <div aria-hidden="true" className="landing-glow pointer-events-none fixed inset-0" />
      {/* On a computer it all fits the window, footer included; it only scrolls when the window is very short. */}
      <div className="relative mx-auto flex min-h-full max-w-6xl flex-col px-5 sm:px-8">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 lg:h-[clamp(3.5rem,9vh,5rem)]">
          <span className="font-display text-2xl font-extrabold tracking-wide sm:text-3xl">Focusw<span className="text-gold">Frnds</span></span>
          <nav aria-label="Account" className="flex items-center gap-2">
            <ThemeToggle theme={theme} onToggle={onTheme} />
            {nav}
          </nav>
        </header>
        <div className="grid flex-1 items-center gap-2 pb-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-10 lg:pb-[2vh]">
          <div className="order-2 lg:order-1">{children}</div>
          <figure className="relative order-1 m-0 lg:order-2">
            <Hologram theme={theme} className="mx-auto h-[24vh] w-full max-w-[600px] lg:h-[min(560px,calc(100dvh-13rem))]" />
            <figcaption className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded-full border border-cream/15 bg-ink/75 px-3 py-1 text-xs whitespace-nowrap text-cream/80 lg:bottom-3">
              Your hall, in 3D. Drag to turn it.
            </figcaption>
          </figure>
        </div>
        <footer className="shrink-0 border-t border-cream/10 pt-5 pb-8 text-center lg:pt-[1.6vh] lg:pb-[2.2vh]">
          <p className="text-sm text-cream/60">Everything on one big screen, for everyone in the room</p>
          <ul className="font-display mt-2 flex flex-wrap justify-center gap-x-8 gap-y-1 text-lg font-bold tracking-wide text-cream/50 sm:text-xl">
            {FEATURES.map((f) => <li key={f}>{f}</li>)}
          </ul>
        </footer>
      </div>
    </div>
  );
}

/** The left side of the front page: the headline, a line about this step, and the step itself. */
function Entrance({ intro, problem, children }: { intro: ReactNode; problem?: string | null; children?: ReactNode }) {
  return (
    <section>
      <p className="text-xs font-bold tracking-[.25em] text-gold uppercase">Free · no download</p>
      <h1 className="font-display mt-3 text-[2.6rem] leading-[1.1] font-extrabold sm:text-7xl lg:text-[min(4.25rem,7.5vh)]">
        Study together in your own <span className="text-gold">cinema hall.</span>
      </h1>
      <p className="mt-4 max-w-md text-base text-cream/80 sm:text-lg">{intro}</p>
      {problem && <p role="alert" className="mt-4 max-w-md rounded-lg bg-velvet px-4 py-3 text-sm text-white">{problem}</p>}
      {children}
    </section>
  );
}

export type AuthMode = 'signin' | 'signup' | 'forgot';

interface AuthProps {
  account: AccountHandle;
  invited: string | null;
  notice: string | null;
  /** Kept by the page, so the buttons along the top can change it too. */
  mode: AuthMode;
  onMode(mode: AuthMode): void;
}

export function Auth({ account, invited, notice, mode, onMode }: AuthProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** An email is on its way: what it's for. */
  const [sent, setSent] = useState<'confirm' | 'reset' | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const got = mode === 'signup' ? await account.signUp({ name, email, password })
      : mode === 'forgot' ? await account.forgot(email)
      : await account.signIn({ email, password });
    setBusy(false);
    // After a sign-in this form is already gone.
    if (got === 'confirm') setSent('confirm');
    else if (!got && mode === 'forgot') setSent('reset');
    else setError(got);
  };
  const type = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setError(null); };
  const go = (m: AuthMode) => () => { onMode(m); setError(null); setSent(null); };
  // Changed from the bar along the top.
  useEffect(() => {
    setError(null);
    setSent(null);
  }, [mode]);

  if (sent) return <CheckEmail email={email} kind={sent} onResend={() => account.resend(email, sent)} onBack={go(mode)} />;

  const resendFromSignIn = async () => {
    const problem = await account.resend(email, 'confirm');
    if (problem) setError(problem);
    else setSent('confirm');
  };

  const label = { signin: 'Sign in', signup: 'Create account', forgot: 'Send reset link' }[mode];
  return (
    <Entrance problem={error ?? notice} intro={mode === 'forgot' ? "Enter your email and we'll send you a link to choose a new password."
      : invited ? <>You're invited to room <b className="text-gold">{invited}</b>. {mode === 'signup' ? 'Create an account' : 'Sign in'} to join.</>
      : 'Open a room, send friends the link, and watch, time and quiz together on one big screen.'}>
      <form onSubmit={submit} className="mt-6 grid w-full max-w-sm gap-2">
        {mode === 'signup' && (
          <input aria-label="Your name" placeholder="Your name" autoComplete="nickname" required maxLength={LIMITS.name}
            value={name} onChange={type(setName)} className={input} />
        )}
        <input type="email" aria-label="Email" placeholder="Email" autoComplete="email" required value={email} onChange={type(setEmail)} className={input} />
        {mode !== 'forgot' && (
          <input type="password" aria-label="Password" placeholder={mode === 'signup' ? `Password, at least ${PASSWORD.min} characters` : 'Password'}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={mode === 'signup' ? PASSWORD.min : undefined}
            maxLength={PASSWORD.max} value={password} onChange={type(setPassword)} className={input} />
        )}
        <button className={`${primary} ${big} mt-1`} disabled={busy}>{busy ? 'One moment…' : label}</button>
      </form>
      {error === NOT_CONFIRMED && mode === 'signin' && (
        <button className={`${quiet} mt-3`} onClick={resendFromSignIn}>Send the confirmation link again</button>
      )}
      <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-cream/80">
        {mode === 'signin' && <span>New here? <button className={link} onClick={go('signup')}>Create an account</button></span>}
        {mode === 'signin' && <button className={link} onClick={go('forgot')}>Forgot password?</button>}
        {mode !== 'signin' && <span>{mode === 'signup' && 'Already have an account? '}<button className={link} onClick={go('signin')}>{mode === 'signup' ? 'Sign in' : 'Back to sign in'}</button></span>}
      </p>
    </Entrance>
  );
}

/** Where to read mail, for the big webmail services. */
function mailbox(email: string): { name: string; url: string } | null {
  const domain = email.split('@')[1]?.toLowerCase() ?? '';
  if (/^(gmail|googlemail)\.com$/.test(domain)) return { name: 'Gmail', url: 'https://mail.google.com/' };
  if (/^(outlook|hotmail|live|msn)\.[a-z.]+$/.test(domain)) return { name: 'Outlook', url: 'https://outlook.live.com/mail/' };
  if (/^(yahoo|ymail)\.[a-z.]+$/.test(domain)) return { name: 'Yahoo Mail', url: 'https://mail.yahoo.com/' };
  if (/^(icloud|me|mac)\.com$/.test(domain)) return { name: 'iCloud Mail', url: 'https://www.icloud.com/mail' };
  return null;
}

const WAIT = 60;

/** Shown once an email is on its way: where to look, and what to do if it doesn't come. */
function CheckEmail({ email, kind, onResend, onBack }: { email: string; kind: 'confirm' | 'reset'; onResend(): Promise<string | null>; onBack(): void }) {
  const [wait, setWait] = useState(WAIT);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);
  const resend = async () => {
    setBusy(true);
    const problem = await onResend();
    setBusy(false);
    setNote(problem ? { ok: false, text: problem } : { ok: true, text: `Sent again. The newest email is the one to use.` });
    if (!problem) setWait(WAIT);
  };
  const box = mailbox(email);
  return (
    <Entrance intro={kind === 'confirm' ? 'One more step and your account is ready.' : 'Almost there.'}>
      <section role="status" aria-labelledby="check-title" className="mt-6 w-full max-w-md rounded-2xl border border-gold/40 bg-panel/95 p-6 shadow-2xl">
        <div className="flex items-center gap-4">
          <svg viewBox="0 0 48 48" aria-hidden="true" className="size-12 shrink-0 text-gold sm:size-14">
            <rect x="5" y="11" width="38" height="27" rx="4" fill="currentColor" opacity=".15" />
            <rect x="5" y="11" width="38" height="27" rx="4" fill="none" stroke="currentColor" strokeWidth="2.5" />
            <path d="M7 14l17 13 17-13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
          </svg>
          <div className="min-w-0">
            <h2 id="check-title" className="font-display text-3xl leading-none font-extrabold sm:text-4xl">Check your email</h2>
            <p className="mt-1 text-sm text-cream/80">We sent a link to <b className="break-all text-cream">{email}</b></p>
          </div>
        </div>
        <ol className="mt-5 grid gap-2 text-sm text-cream/90">
          <li className="flex gap-3"><Num n={1} /><span>Open the email from <b>FocuswFrnds</b>.</span></li>
          <li className="flex gap-3"><Num n={2} /><span>{kind === 'confirm' ? 'Click the link to confirm your account. You will come straight back here, signed in.' : 'Click the link, then choose a new password.'}</span></li>
        </ol>
        <p className="mt-5 rounded-xl bg-gold/12 px-4 py-3 text-sm text-cream/90">
          <b className="text-gold">Can't find it?</b> Look in your <b>Spam</b> or <b>Promotions</b> folder. If it's there, mark it "Not spam" so the next ones arrive normally. It can take a minute or two.
        </p>
        {note && <p role={note.ok ? 'status' : 'alert'} className={`mt-3 text-sm ${note.ok ? 'text-mint' : 'text-warn'}`}>{note.text}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          {box && <a href={box.url} target="_blank" rel="noopener noreferrer" className={`${primary} inline-flex items-center`}>Open {box.name}</a>}
          <button className={box ? quiet : primary} disabled={busy || wait > 0} onClick={resend}>
            {busy ? 'Sending…' : wait > 0 ? `Resend in ${wait}s` : 'Resend email'}
          </button>
        </div>
        <p className="mt-4 text-sm text-cream/75">Wrong address? <button className={link} onClick={onBack}>Use a different email</button></p>
      </section>
    </Entrance>
  );
}

const Num = ({ n }: { n: number }) => (
  <span className="font-display grid size-6 shrink-0 place-items-center rounded-full bg-gold text-sm font-extrabold text-on-accent">{n}</span>
);

/** After opening a password reset link. */
export function NewPassword({ account }: { account: AccountHandle }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(await account.newPassword(password));
    setBusy(false);
  };
  return (
    <Entrance problem={error} intro="Choose a new password.">
      <form onSubmit={submit} className="mt-6 grid w-full max-w-sm gap-2">
        <input type="password" aria-label="New password" placeholder={`New password, at least ${PASSWORD.min} characters`} autoComplete="new-password"
          required minLength={PASSWORD.min} maxLength={PASSWORD.max} value={password}
          onChange={(e) => { setPassword(e.target.value); setError(null); }} className={input} />
        <button className={`${primary} ${big} mt-1`} disabled={busy}>{busy ? 'One moment…' : 'Save password'}</button>
      </form>
    </Entrance>
  );
}

interface WelcomeProps {
  user: User;
  ready: boolean;
  /** Waiting for the server to wake up. */
  waking: boolean;
  /** Room code from an invite link. */
  invited: string | null;
  notice: string | null;
  /** Returns what went wrong, if anything. */
  onEnter(code: string | null): Promise<string | null>;
  onDecline(): void;
}

export function Welcome({ user, ready, waking, invited, notice, onEnter, onDecline }: WelcomeProps) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async (to: string | null) => {
    if (busy || !ready) return;
    setBusy(true);
    setError(null);
    const problem = await onEnter(to);
    // On success this is already gone.
    if (problem) {
      setError(problem);
      setBusy(false);
    }
  };

  return (
    <Entrance problem={error ?? notice} intro={invited
      ? <>Hi {user.name}. You're invited to room <b className="text-gold">{invited}</b>.</>
      : <>Hi {user.name}. Open a room and send friends the link, or join one.</>}>
      <div className="mt-6 flex max-w-2xl flex-wrap gap-2">
        {invited ? (
          <>
            <button className={`${primary} ${big}`} disabled={busy || !ready} onClick={() => go(invited)}>{busy ? 'Joining…' : 'Join room'}</button>
            <button className={`${quiet} ${big}`} onClick={onDecline}>Use another room</button>
          </>
        ) : (
          <>
            <button className={`${primary} ${big}`} disabled={busy || !ready} onClick={() => go(null)}>{busy ? 'Opening…' : 'Create a room'}</button>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void go(code); }}>
              <input aria-label="Room code" placeholder="Room code" autoComplete="off" value={code}
                onChange={(e) => { setCode(cleanCode(e.target.value)); setError(null); }} className={`${input} w-36 uppercase placeholder:normal-case`} />
              <button className={`${quiet} ${big}`} disabled={busy || !ready || code.length < CODE_LENGTH}>Join</button>
            </form>
          </>
        )}
      </div>
      <p role="status" className={waking ? 'mt-4 flex max-w-md items-center gap-2 text-sm text-cream/80' : 'sr-only'}>
        {waking && <>
          <span className="size-2 shrink-0 animate-pulse rounded-full bg-gold" />
          Waking up the server. After a quiet spell this takes up to a minute.
        </>}
      </p>
    </Entrance>
  );
}

export function Waiting({ code, admin, offline, onCancel }: { code: string; admin: string; offline: boolean; onCancel(): void }) {
  return (
    <Entrance intro={(
      <span role="status">
        <b className="text-gold">Waiting for {admin} to let you in.</b> You'll go into room {code} as soon as they accept.
        {offline && ' Connection lost. Reconnecting…'}
      </span>
    )}>
      <button className={`${quiet} ${big} mt-6`} onClick={onCancel}>Stop waiting</button>
    </Entrance>
  );
}

/** While the server is asked who this is. */
export const Opening = () => <Entrance intro="Opening the doors…" />;
