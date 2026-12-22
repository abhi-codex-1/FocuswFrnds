import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cleanCode, type Manage, type Person } from '../shared/protocol';
import { newStage, shiftClock, type Action } from '../shared/stage';
import { HALL, hall, neighbour, parseSeat, seatCode, type Direction, type Seat } from './hall/layout';
import { HallView, ZOOM, type Hover, type Quality, type SectionSide, type ViewMode } from './hall/HallView';
import { useAccount } from './account';
import { useTheme } from './theme';
import { useRoom } from './room';
import { useVoice } from './voice';
import { BigScreen, type Showing } from './screen/BigScreen';
import { answer, newQuiz, nextQuestion, type Quiz } from './screen/quiz';
import { advance, chime, wakeAudio, type Timer } from './screen/timer';
import { AdminPanel } from './ui/AdminPanel';
import { Auth, Landing, NewPassword, Opening, Waiting, Welcome, type AuthMode } from './ui/Entrance';
import { Card, primary, Programme, quiet, SeatPicker } from './ui/Panel';
import { Chat, MicButton, People, RoomHeader } from './ui/RoomPanel';
import { ThemeToggle } from './ui/ThemeToggle';

type Tab = 'hall' | 'chat' | 'people' | 'admin';

/** House lights and the colour the screen throws into the room. */
function atmosphere(show: Showing, timer: Timer): [number, string, number] {
  if (show === 'video') return [0, '#a9c4ff', 0.3];
  if (show === 'quiz') return [0.12, '#c9a6ff', 0.25];
  if (show === 'timer') {
    if (timer.phase !== 'focus') return [0.5, '#8fe8d6', 0.3];
    return timer.endsAt === null ? [0.15, '#ffd9b8', 0.2] : [0, '#ffd9b8', 0.14];
  }
  return [0.4, '#ffc79a', 0.4];
}

const lowPower = () => matchMedia('(pointer: coarse)').matches || innerWidth < 820;

const invitedTo = () => cleanCode(new URLSearchParams(location.search).get('room') ?? '') || null;

/** Closest free seat in the given direction. */
function freeSeat(from: Seat, d: Direction, taken: (s: Seat) => boolean): Seat | null {
  let to = neighbour(from, d);
  while (to && taken(to)) to = neighbour(to, d);
  return to;
}

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<HallView | null>(null);
  const [screenEl, setScreenEl] = useState<HTMLElement | null>(null);
  const [noWebgl, setNoWebgl] = useState(false);

  const account = useAccount();
  const [theme, toggleTheme] = useTheme();
  const { user } = account;
  const { room, waiting, offline, notice, waking, enter, sit, say, ahead, act, manage, leave, voice: voiceLine } = useRoom(account.token);
  const entered = room !== null;
  const me = room?.people.find((p) => p.id === room.me);
  const [invited, setInvited] = useState(invitedTo);
  const [authMode, setAuthMode] = useState<AuthMode>(() => (invitedTo() ? 'signup' : 'signin'));
  const [signOutProblem, setSignOutProblem] = useState<string | null>(null);
  // Once in, signing out later should lead back to signing in, not to a new account.
  useEffect(() => {
    if (user) setAuthMode('signin');
  }, [user]);
  const [tab, setTab] = useState<Tab>('hall');
  const [panel, setPanel] = useState(true);
  const [seen, setSeen] = useState(0);
  const [refused, setRefused] = useState<string | null>(null);
  const [mode, setMode] = useState<ViewMode>('orbit');
  const [section, setSection] = useState<number | null>(null);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [zoom, setZoom] = useState(1);
  const [side, setSide] = useState<SectionSide>('front');
  const [quality, setQuality] = useState<Quality>(() => (lowPower() ? 'low' : 'high'));

  // The room's screen, with its times moved onto this computer's clock.
  const raw = room?.stage;
  const stage = useMemo(() => shiftClock(raw ?? newStage(''), ahead), [raw, ahead]);
  const video = stage.video;
  const [, phaseEnded] = useState(0);
  const timer = advance(stage.timer, Date.now());
  const admin = room !== null && stage.host === room.me;
  const control = room !== null && (stage.open || admin);
  const { lights } = stage;
  const hostName = room?.people.find((p) => p.id === stage.host)?.name ?? 'the admin';
  const [broken, setBroken] = useState<{ id: string; why: string } | null>(null);
  const [behind, setBehind] = useState(false);
  const [catchUp, setCatchUp] = useState(0);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [practising, setPractising] = useState(false);
  const show: Showing = practising ? 'quiz' : stage.show;
  const voice = useVoice(room, stage, voiceLine, offline);
  const change = (a: Action) => void act(a).then(setRefused);
  const rule = (a: Manage) => void manage(a).then(setRefused);

  // The hall calls this from outside React, so it reads the newest version through a ref.
  const claim = useRef<(s: Seat) => void>(() => {});
  claim.current = (s) => {
    setRefused(null);
    const code = seatCode(s);
    history.replaceState(null, '', `#${code}`);
    const old = me?.seat;
    void sit(code).then((problem) => {
      if (!problem) return;
      setRefused(problem);
      const back = old && old !== code ? parseSeat(old) : null;
      if (back) view.current?.goSeat(back);
      else view.current?.standUp();
    });
  };

  useEffect(() => {
    let v: HallView | null = null;
    let gone = false;
    // The section numbers are painted on canvases, which don't wait for web fonts.
    void document.fonts.load('800 56px "Big Shoulders Variable"').catch(() => {}).then(() => {
      if (gone) return;
      try {
        v = new HallView(host.current!, {
          onMode: (m, s, mine) => {
            setMode(m);
            setSection(s);
            setSeat(mine);
            if (m === 'seat' && mine) claim.current(mine);
          },
          onHover: setHover,
          onZoom: setZoom,
        }, quality);
      } catch {
        setNoWebgl(true);
        return;
      }
      view.current = v;
      setScreenEl(v.screenEl);
    });
    return () => {
      gone = true;
      v?.dispose();
      view.current = null;
    };
  }, []);

  useEffect(() => view.current?.setQuality(quality), [quality, screenEl]);
  useEffect(() => view.current?.setSectionSide(side), [side, screenEl]);
  // The front page covers the hall: no need to draw it until someone goes in.
  useEffect(() => view.current?.setPaused(!entered), [entered, screenEl]);

  useLayoutEffect(() => view.current?.setTrueSize(show === 'video'), [show, screenEl]);

  useEffect(() => {
    const [house, color, glow] = atmosphere(show, timer);
    const auto = mode === 'seat' ? house : 1;
    view.current?.setAtmosphere(lights === 'auto' ? auto : lights === 'up' ? 1 : 0, color, glow);
  }, [show, timer.phase, timer.endsAt === null, mode, lights, screenEl]);

  // Phase changes. A timeout per phase, plus a check when a sleeping tab comes back.
  useEffect(() => {
    if (timer.endsAt === null) return;
    const check = () => {
      if (Date.now() < timer.endsAt!) return;
      chime();
      phaseEnded((n) => n + 1);
    };
    const id = setTimeout(check, Math.max(0, timer.endsAt - Date.now()) + 20);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(id);
      document.removeEventListener('visibilitychange', check);
    };
  }, [timer.endsAt]);

  useEffect(() => {
    if (!quiz || quiz.picked !== null || quiz.finished) return;
    const id = setTimeout(() => setQuiz((q) => q && answer(q, -1, Date.now())), Math.max(0, quiz.endsAt - Date.now()));
    return () => clearTimeout(id);
  }, [quiz]);

  const isTaken = (s: Seat) => view.current?.isTaken(s) ?? false;
  const move = (d: Direction) => {
    const to = seat && freeSeat(seat, d, isTaken);
    if (to) view.current?.goSeat(to);
  };
  const pickAnswer = (i: number) => setQuiz((q) => q && answer(q, i, Date.now()));
  const next = () => setQuiz((q) => q && nextQuestion(q, Date.now()));

  useEffect(() => {
    if (!entered) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape' && mode !== 'orbit') return view.current?.overview();
      if (e.target instanceof Element && e.target.closest('input, select')) return;
      if (mode !== 'seat') return;
      const dirs: Record<string, Direction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'back', ArrowDown: 'forward' };
      if (dirs[e.key]) {
        e.preventDefault();
        move(dirs[e.key]);
      } else if (e.key === '+' || e.key === '=') view.current?.setZoom(zoom + 0.1);
      else if (e.key === '-') view.current?.setZoom(zoom - 0.1);
      else if (e.key.toLowerCase() === 'r') view.current?.recentre();
      else if (show === 'quiz' && /^[1-4]$/.test(e.key)) pickAnswer(+e.key - 1);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const onEnter = (code: string | null) => {
    wakeAudio(); // Browsers only allow sound after a click.
    return enter(code);
  };

  useEffect(() => {
    if (user) view.current?.setName(user.name);
  }, [user, screenEl]);

  // Signed out in another tab, or the sign-in ended.
  const inside = !!(room || waiting);
  useEffect(() => {
    if (user === null && inside) leave('You signed out.');
  }, [user, inside]);

  // Glows round the seats of whoever is talking.
  const talking = room ? room.people.filter((p) => voice.speaking.has(p.id) && p.seat).map((p) => p.seat!).sort().join(' ') : '';
  useEffect(() => {
    view.current?.setTalking(talking ? talking.split(' ').flatMap((c) => parseSeat(c) ?? []) : []);
  }, [talking, screenEl]);

  // Push to talk: hold Space, anywhere but a text box.
  useEffect(() => {
    if (!entered) return;
    const typing = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest('input, textarea, select, [contenteditable]');
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || typing(e) || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault(); // not a click on whatever button has focus, nor a scroll
      if (!e.repeat) voice.hold(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      if (!typing(e)) e.preventDefault();
      voice.hold(false);
    };
    const away = () => voice.hold(false);
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', away);
    return () => {
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', away);
    };
  }, [entered, voice.hold]);

  const others = JSON.stringify(room?.people.filter((p) => p.id !== room.me && p.seat).map((p) => [p.seat, p.name]) ?? []);
  useLayoutEffect(() => {
    const list = (JSON.parse(others) as [string, string][]).flatMap(([code, name]) => {
      const s = parseSeat(code);
      return s ? [{ seat: s, name, mine: false }] : [];
    });
    view.current?.setOthers(list);
  }, [others, screenEl]);

  // After the panel has taken its space, so the camera frames the hall for the room that's left.
  // Declared after the effect above, so it already knows which seats are taken.
  useLayoutEffect(() => {
    if (!room) return;
    history.replaceState(null, '', `/?room=${room.code}${location.hash}`);
    setInvited(null);
    setTab('hall');
    const mine = parseSeat(me?.seat ?? location.hash);
    if (mine && !isTaken(mine)) view.current?.goSeat(mine);
    else view.current?.overview();
  }, [entered]);

  // Back at the entrance, by choice or because the room ended.
  const wasIn = useRef(false);
  useEffect(() => {
    if (wasIn.current && !entered) {
      view.current?.standUp();
      history.replaceState(null, '', '/');
      setQuiz(null);
      setPractising(false);
      setRefused(null);
    }
    wasIn.current = entered;
  }, [entered]);

  // Reconnected: claim the seat again, in case it changed or lapsed while the line was down.
  useEffect(() => {
    if (!offline && entered && seat) claim.current(seat);
  }, [offline]);

  const newest = room?.messages.at(-1)?.id ?? 0;
  useEffect(() => {
    if (tab === 'chat' && panel) setSeen(newest);
  }, [tab, panel, newest]);
  const unread = room?.messages.filter((m) => m.from && m.from.id !== room.me && m.id > seen).length ?? 0;

  const knocks = room?.door?.waiting ?? [];
  useEffect(() => {
    document.title = knocks.length ? `(${knocks.length}) FocuswFrnds` : 'FocuswFrnds';
  }, [knocks.length]);
  // Admin can be handed over at any moment.
  useEffect(() => {
    if (!admin) setTab((t) => (t === 'admin' ? 'hall' : t));
  }, [admin]);
  const noChat = me?.muted ? 'The admin muted you' : !stage.chat && !admin ? 'The admin turned chat off' : null;

  const visit = (p: Person) => {
    const theirs = p.seat && parseSeat(p.seat);
    if (!theirs) return;
    const near = (['right', 'left', 'back', 'forward'] as const).map((d) => neighbour(theirs, d));
    if (near.some((s) => s && s === seat)) return setTab('hall');
    const free = near.find((s) => s && !isTaken(s));
    if (free) view.current?.goSeat(free);
    setTab('hall');
  };

  if (noWebgl) {
    return (
      <main className="grid h-dvh place-items-center p-8 text-center">
        <p className="max-w-md">This browser can't draw the 3D hall. Turn on hardware acceleration in its settings, or open the page in another browser.</p>
      </main>
    );
  }

  return (
    <main className={`grid h-dvh overflow-hidden ${!entered ? 'grid-rows-[minmax(0,1fr)]' : panel
      ? 'grid-rows-[minmax(0,1fr)_auto_minmax(0,52%)] lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[minmax(0,1fr)_auto]'
      : 'grid-rows-[minmax(0,1fr)_auto]'}`}>
      <div className="relative min-h-0 min-w-0 overflow-hidden">
        <div ref={host} className={`absolute inset-0 ${entered ? '' : 'pointer-events-none'}`} />
        {!entered && (
          <Landing theme={theme} onTheme={toggleTheme} nav={user === undefined ? null : !user ? (
            <>
              <button className="rounded-lg px-3 py-2 text-sm font-semibold text-cream/85 hover:text-cream" onClick={() => setAuthMode('signin')}>Sign in</button>
              <button className={primary} onClick={() => setAuthMode('signup')}>Sign up</button>
            </>
          ) : (
            <>
              <span className="max-w-40 truncate text-sm text-cream/70 max-sm:hidden">{user.name}</span>
              <button className={quiet} onClick={() => void account.signOut().then(setSignOutProblem)}>Sign out</button>
            </>
          )}>
            {user === undefined ? <Opening />
              : !user ? <Auth account={account} invited={invited} notice={account.broken ?? notice} mode={authMode} onMode={setAuthMode} />
              : account.recovering ? <NewPassword account={account} />
              : waiting ? <Waiting {...waiting} offline={offline} onCancel={() => leave()} />
              : <Welcome user={user} ready={!!screenEl} waking={waking} invited={invited} notice={signOutProblem ?? notice} onEnter={onEnter}
                  onDecline={() => { setInvited(null); history.replaceState(null, '', '/'); }} />}
          </Landing>
        )}
        {hover && entered && <Tip hover={hover} mode={mode} who={room.people.find((p) => hover.seat && p.seat === seatCode(hover.seat))} />}
      </div>

      {entered && (
        <>
          <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-t border-cream/10 bg-panel px-4 py-2 text-sm lg:col-start-1">
            <MicButton voice={voice} me={room.me} />
            {voice.problem && <p role="alert" className="text-warn">{voice.problem}</p>}
            {behind && show === 'video' && video && (
              <span className="flex items-center gap-3">
                <span className="text-gold">You're paused. The room is still watching.</span>
                <button className={primary} onClick={() => setCatchUp((n) => n + 1)}>Catch up</button>
              </span>
            )}
            {knocks.length > 0 && (
              <div role="status" className="flex items-center gap-2 rounded-xl bg-gold/15 py-1 pr-1 pl-3">
                <span className="max-w-44 truncate"><b className="text-gold">{knocks[0].name}</b> wants to join</span>
                <button className={`${primary} h-8! px-3!`} onClick={() => rule({ do: 'admit', id: knocks[0].id })}>Accept</button>
                <button className={`${quiet} h-8! px-3!`} onClick={() => rule({ do: 'decline', id: knocks[0].id })}>Decline</button>
                {knocks.length > 1 && <button className="px-2 text-gold underline underline-offset-4" onClick={() => { setPanel(true); setTab('admin'); }}>{knocks.length - 1} more</button>}
              </div>
            )}
            {refused && <p role="alert" className="text-warn">{refused}</p>}
            {mode === 'orbit' ? (
              <p className="text-cream/80">{seat ? 'Click a section to move seats.' : 'Choose a section to get closer.'}</p>
            ) : (
              <button className={quiet} onClick={() => view.current?.overview()}>Whole hall</button>
            )}
            {mode === 'section' && (
              <button className={quiet} onClick={() => setSide(side === 'front' ? 'back' : 'front')}>
                {side === 'front' ? 'See their view of the screen' : 'See the seats from the front'}
              </button>
            )}
            {mode === 'orbit' && seat && <button className={primary} onClick={() => view.current?.goSeat(seat)}>Back to my seat</button>}
            {mode === 'seat' && seat && (
              <>
                <p className="whitespace-nowrap">
                  <b>{HALL.tiers[hall.sections[seat.section].tier].name} {hall.sections[seat.section].id}</b>
                  <span className="text-cream/75"> row {seat.row}, seat {seat.number}</span>
                </p>
                <div className="flex gap-1">
                  {([['left', '←', 'Seat to the left'], ['right', '→', 'Seat to the right'], ['back', '↑', 'Row behind'], ['forward', '↓', 'Row in front']] as const)
                    .map(([d, glyph, label]) => (
                      <button key={d} title={label} aria-label={label} disabled={!freeSeat(seat, d, isTaken)} onClick={() => move(d)}
                        className="size-10 rounded-lg bg-cream/10 hover:bg-cream/20 disabled:opacity-30">{glyph}</button>
                    ))}
                </div>
                <label className="flex items-center gap-2 text-cream/80">
                  Zoom
                  <input type="range" min={ZOOM.min} max={ZOOM.max} step={0.01} value={zoom} className="w-24 accent-gold"
                    onChange={(e) => view.current?.setZoom(+e.target.value)} />
                </label>
              </>
            )}
            <button className={`${quiet} ml-auto flex items-center gap-2`} aria-expanded={panel} aria-controls="panel" onClick={() => setPanel(!panel)}>
              {panel ? 'Hide panel' : 'Show panel'}
              {!panel && unread > 0 && <span className="rounded-full bg-gold px-1.5 text-xs text-on-accent" aria-label={`${unread} unread messages`}>{unread}</span>}
            </button>
          </div>
          {/* Hidden, not removed, so nothing half-typed in it is lost. */}
          <aside id="panel" className={`${panel ? 'flex' : 'hidden'} min-h-0 flex-col border-cream/10 bg-panel max-lg:border-t lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:border-l`}>
            <RoomHeader room={room} offline={offline} admin={admin} onLeave={() => leave()} />
            <div role="tablist" aria-label="Room" className="flex shrink-0 gap-5 border-b border-cream/10 px-5">
              {([['hall', 'Hall'], ['chat', 'Chat'], ['people', `People ${room.people.length}`], ['admin', 'Admin']] as const).map(([id, label]) => (id !== 'admin' || admin) && (
                <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                  className={`flex h-11 items-center gap-2 border-b-2 text-sm font-semibold ${tab === id ? 'border-gold text-cream' : 'border-transparent text-cream/70 hover:text-cream'}`}>
                  {label}
                  {id === 'chat' && unread > 0 && <span className="rounded-full bg-gold px-1.5 text-xs text-on-accent" aria-label={`${unread} unread`}>{unread}</span>}
                  {id === 'admin' && knocks.length > 0 && <span className="rounded-full bg-gold px-1.5 text-xs text-on-accent" aria-label={`${knocks.length} waiting to join`}>{knocks.length}</span>}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === 'chat' && panel && <Chat messages={room.messages} me={room.me} closed={noChat} onSay={say} />}
            {tab === 'people' && <People people={room.people} me={room.me} host={stage.host} speaking={voice.speaking} onVisit={visit} />}
            {tab === 'admin' && admin && <AdminPanel room={room} onManage={rule} />}
            {/* Hidden, not removed, so a half-typed link survives a look at the chat. */}
            <div className={tab === 'hall' ? '' : 'hidden'}>
            {(mode !== 'seat') && (
              <Card>
                <SeatPicker section={section} seat={seat} isTaken={isTaken} onSection={(i) => view.current?.goSection(i)} onSeat={(s) => view.current?.goSeat(s)} />
              </Card>
            )}
            {seat && (
              <Card>
                <Programme show={show} video={video} timer={timer} quiz={quiz}
                  control={control} hostName={hostName} onChange={change}
                  onVideo={(id) => { setBroken(null); setPractising(false); change({ do: 'video', id }); }}
                  onAnswer={pickAnswer} onNext={next}
                  onQuiz={() => { setQuiz(newQuiz(Date.now())); setPractising(true); }}
                  onPractice={setPractising} />
              </Card>
            )}
            <div className="flex gap-2 p-5">
              <button className={quiet} onClick={() => setQuality(quality === 'high' ? 'low' : 'high')}>Graphics: {quality}</button>
              <ThemeToggle theme={theme} onToggle={toggleTheme} label />
            </div>
            </div>
            </div>
          </aside>
        </>
      )}

      {/* Nothing plays until you sit: the curtain is still closed. */}
      {screenEl && createPortal(
        <BigScreen show={seat ? show : 'idle'} video={video} videoError={broken && broken.id === video?.id ? broken.why : null}
          timer={timer} quiz={quiz} control={control} hostName={hostName} catchUp={catchUp}
          onAct={change} onBehind={setBehind} onRetry={() => setBroken(null)} onAnswer={pickAnswer} onNext={next}
          onVideoError={(why) => video && setBroken({ id: video.id, why })} />,
        screenEl,
      )}
    </main>
  );
}

function Tip({ hover, mode, who }: { hover: Hover; mode: ViewMode; who?: Person }) {
  const s = hall.sections[hover.section];
  const flip = hover.x > innerWidth - 220;
  return (
    <div className="pointer-events-none fixed z-10 rounded-lg bg-cream px-3 py-2 text-sm text-ink shadow-lg"
      style={{ left: hover.x + (flip ? -14 : 14), top: hover.y + 14, transform: flip ? 'translateX(-100%)' : undefined }}>
      <b>{HALL.tiers[s.tier].name} {s.id}</b>
      {hover.seat ? <> row {hover.seat.row}, seat {hover.seat.number}{who && <>, <b>{who.name}</b></>}</> : mode === 'orbit' && <> · {s.seats.length} seats</>}
    </div>
  );
}
