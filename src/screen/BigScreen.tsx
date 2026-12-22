import { clock, phaseLength, remaining, useNow, type Timer } from './timer';
import { QUESTION_MS, SAMPLE, type Quiz } from './quiz';
import { YouTube } from './youtube';
import type { Action, Show, Video } from '../../shared/stage';

/** The quiz is for now a private one, shown over whatever the room is watching. */
export type Showing = Show | 'quiz';

interface Props {
  show: Showing;
  video: Video | null;
  videoError: string | null;
  control: boolean;
  hostName: string;
  catchUp: number;
  timer: Timer;
  quiz: Quiz | null;
  onAct(a: Action): void;
  onBehind(behind: boolean): void;
  onVideoError(message: string): void;
  onRetry(): void;
  onAnswer(option: number): void;
  onNext(): void;
}

/** The page shown on the cinema screen. Laid out for exactly 1280 x 720. */
export function BigScreen(p: Props) {
  if (p.show === 'video' && p.video) {
    if (p.videoError) {
      return (
        <Frame>
          <p className="font-display text-[84px] leading-none font-bold">Can't play this one</p>
          <p className="mt-6 max-w-[860px] text-center text-[30px] text-cream/75">{p.videoError}</p>
          <button onClick={p.onRetry} className="mt-10 h-[72px] rounded-2xl bg-gold px-10 text-[28px] font-semibold text-on-accent">Try again</button>
        </Frame>
      );
    }
    return (
      <YouTube key={p.video.id} video={p.video} control={p.control} catchUp={p.catchUp}
        onAct={p.onAct} onBehind={p.onBehind} onError={p.onVideoError} />
    );
  }
  if (p.show === 'timer') return <TimerScreen timer={p.timer} />;
  if (p.show === 'quiz' && p.quiz) return <QuizScreen quiz={p.quiz} onAnswer={p.onAnswer} onNext={p.onNext} />;
  return (
    <Frame>
      <p className="font-display text-center text-[150px] leading-[.9] font-extrabold">What are we studying?</p>
      <p className="mt-8 text-[30px] text-cream/70">{p.control ? 'Put on a video or start the timer.' : `Waiting for ${p.hostName} to put something on.`}</p>
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex size-full flex-col items-center justify-center bg-black px-20 text-cream">
      {children}
    </div>
  );
}

function TimerScreen({ timer }: { timer: Timer }) {
  const now = useNow(timer.endsAt !== null);
  const left = remaining(timer, now);
  if (timer.phase === 'done') {
    const minutes = timer.plan.focus * timer.plan.rounds;
    return (
      <Frame>
        <p className="font-display text-[170px] leading-none font-extrabold">Session done</p>
        <p className="mt-8 text-[34px] text-cream/75">{minutes} minutes of focus.</p>
      </Frame>
    );
  }
  const rest = timer.phase === 'break';
  const part = 1 - left / phaseLength(timer);
  return (
    <Frame>
      <p className={`text-[36px] font-medium ${rest ? 'text-mint' : 'text-cream/80'}`}>
        {rest ? 'Break' : 'Focus'}
        {timer.endsAt === null && ', paused'}
      </p>
      <p className="font-display text-[400px] leading-[.86] font-extrabold tabular-nums" role="timer">{clock(left)}</p>
      <div className="mt-10 flex w-[760px] gap-3" aria-label={`Round ${timer.round} of ${timer.plan.rounds}`}>
        {Array.from({ length: timer.plan.rounds }, (_, i) => {
          const fill = i + 1 < timer.round || (i + 1 === timer.round && rest) ? 1 : i + 1 === timer.round ? part : 0;
          return (
            <div key={i} className="h-3 flex-1 overflow-hidden rounded-full bg-cream/15">
              <div className="h-full origin-left bg-gold" style={{ transform: `scaleX(${fill})` }} />
            </div>
          );
        })}
      </div>
    </Frame>
  );
}

function QuizScreen({ quiz, onAnswer, onNext }: { quiz: Quiz; onAnswer(i: number): void; onNext(): void }) {
  const open = quiz.picked === null && !quiz.finished;
  const now = useNow(open);
  if (quiz.finished) {
    return (
      <Frame>
        <p className="text-[34px] text-cream/75">Final score</p>
        <p className="font-display text-[300px] leading-[.9] font-extrabold text-gold tabular-nums">{quiz.score}</p>
        <p className="mt-6 text-[34px]">{quiz.right} of {SAMPLE.length} right</p>
      </Frame>
    );
  }
  const q = SAMPLE[quiz.index];
  const left = Math.max(0, quiz.endsAt - now);
  const last = quiz.index + 1 === SAMPLE.length;
  return (
    <div className="flex size-full flex-col bg-black px-16 py-12 text-cream">
      <div className="flex items-baseline justify-between text-[28px] text-cream/75">
        <span>Question {quiz.index + 1} of {SAMPLE.length}</span>
        <span className="tabular-nums">{quiz.score} points</span>
      </div>
      <div className="mt-5 h-2 overflow-hidden rounded-full bg-cream/15">
        <div className="h-full origin-left bg-gold" style={{ transform: `scaleX(${open ? left / QUESTION_MS : 0})` }} />
      </div>
      <h2 className="font-display flex flex-1 items-center text-[72px] leading-[1.02] font-bold text-balance">{q.ask}</h2>
      <div className="grid grid-cols-2 gap-5">
        {q.options.map((o, i) => {
          const right = !open && i === q.answer;
          const wrong = !open && i === quiz.picked && i !== q.answer;
          const tone = right ? 'bg-[#1f7a5c]' : wrong ? 'bg-[#a3202f]' : open ? 'bg-cream/10 hover:bg-cream/20' : 'bg-cream/5 text-cream/50';
          return (
            <button key={o} disabled={!open} onClick={() => onAnswer(i)}
              className={`flex h-[104px] items-center gap-6 rounded-2xl px-8 text-left text-[34px] font-medium transition-colors ${tone}`}>
              <span className="font-display text-[44px] font-extrabold text-gold">{i + 1}</span>
              <span>{o}</span>
              {right && <span className="ml-auto text-[26px]">Correct</span>}
              {wrong && <span className="ml-auto text-[26px]">Your answer</span>}
            </button>
          );
        })}
      </div>
      <div className="mt-6 flex h-[64px] items-center justify-between text-[28px]">
        <span>{quiz.picked === -1 ? "Time's up." : ''}</span>
        {!open && (
          <button onClick={onNext} className="h-full rounded-2xl bg-gold px-10 font-semibold text-on-accent">
            {last ? 'See the score' : 'Next question'}
          </button>
        )}
      </div>
    </div>
  );
}
