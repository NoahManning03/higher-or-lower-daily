/** Guesses in one puzzle. The set also keeps one starting post, so it holds 11. */
export const ROUNDS = 10;
export const PUZZLE_LENGTH = ROUNDS + 1;

export type Guess = 'higher' | 'lower';
export type Outcome = 'correct' | 'wrong';

export type Progress = {
  /** Guesses already saved. 0 means the player is looking at the first guess. */
  round: number;
  correct: number;
  results: Outcome[];
  completed: boolean;
};

export function emptyProgress(): Progress {
  return { round: 0, correct: 0, results: [], completed: false };
}

export function parseGuess(value: unknown): Guess | null {
  if (value === 'higher' || value === 'lower') return value;
  return null;
}

/**
 * Compare the next post's score with the one on screen.
 * Equal scores count as wrong. Selection avoids ties, so this is a fallback.
 */
export function judge(anchorScore: number, nextScore: number, guess: Guess): Outcome {
  if (!Number.isFinite(anchorScore) || !Number.isFinite(nextScore) || nextScore === anchorScore) {
    return 'wrong';
  }
  const higher = nextScore > anchorScore;
  if (guess === 'higher') return higher ? 'correct' : 'wrong';
  return higher ? 'wrong' : 'correct';
}

/** Returns the same progress when the puzzle is already finished. */
export function applyGuess(progress: Progress, outcome: Outcome): Progress {
  if (progress.completed || progress.round >= ROUNDS) return progress;
  const correct = progress.correct + (outcome === 'correct' ? 1 : 0);
  const round = progress.round + 1;
  return {
    round,
    correct,
    results: [...progress.results, outcome],
    completed: round >= ROUNDS,
  };
}

export function formatScore(score: number): string {
  return Math.trunc(score).toLocaleString('en-US');
}
