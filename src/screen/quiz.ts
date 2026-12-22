export interface Question { ask: string; options: string[]; answer: number }

export const QUESTION_MS = 20_000;

/** Stand-in questions until people can write their own. */
export const SAMPLE: Question[] = [
  { ask: 'Which part of a cell releases most of its energy?', options: ['Nucleus', 'Mitochondrion', 'Ribosome', 'Vacuole'], answer: 1 },
  { ask: 'What is the derivative of x³?', options: ['3x²', 'x²', '3x', 'x⁴ / 4'], answer: 0 },
  { ask: 'Which gas do plants take in for photosynthesis?', options: ['Oxygen', 'Nitrogen', 'Hydrogen', 'Carbon dioxide'], answer: 3 },
  { ask: 'What is the SI unit of force?', options: ['Joule', 'Watt', 'Newton', 'Pascal'], answer: 2 },
  { ask: 'How many moles are in 36 g of water?', options: ['1', '2', '18', '36'], answer: 1 },
];

export interface Quiz {
  index: number;
  /** Chosen option; -1 means time ran out; null means still open. */
  picked: number | null;
  endsAt: number;
  score: number;
  right: number;
  finished: boolean;
}

export const newQuiz = (now: number): Quiz => ({
  index: 0, picked: null, endsAt: now + QUESTION_MS, score: 0, right: 0, finished: false,
});

export function answer(q: Quiz, option: number, now: number): Quiz {
  if (q.picked !== null || q.finished) return q;
  const left = Math.max(0, q.endsAt - now);
  if (option >= 0 && left === 0) option = -1;
  const ok = option === SAMPLE[q.index].answer;
  // Half for being right, up to half more for being quick.
  const points = ok ? Math.round(500 + (500 * left) / QUESTION_MS) : 0;
  return { ...q, picked: option, score: q.score + points, right: q.right + (ok ? 1 : 0) };
}

export function nextQuestion(q: Quiz, now: number): Quiz {
  if (q.picked === null) return q;
  if (q.index + 1 >= SAMPLE.length) return { ...q, finished: true };
  return { ...q, index: q.index + 1, picked: null, endsAt: now + QUESTION_MS };
}
