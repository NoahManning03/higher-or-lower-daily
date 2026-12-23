import type { Outcome } from './score.ts';
import type { PuzzlePost } from './select.ts';

export type RoundRecap = {
  anchorTitle: string;
  anchorScore: number;
  nextTitle: string;
  nextScore: number;
  result: Outcome;
};

export function roundRecaps(posts: readonly PuzzlePost[], results: readonly Outcome[]): RoundRecap[] {
  const rounds: RoundRecap[] = [];
  for (let index = 0; index < results.length; index++) {
    const anchor = posts[index];
    const next = posts[index + 1];
    const result = results[index];
    if (!anchor || !next || !result) break;
    rounds.push({
      anchorTitle: anchor.title,
      anchorScore: anchor.score,
      nextTitle: next.title,
      nextScore: next.score,
      result,
    });
  }
  return rounds;
}

/**
 * Score text a player can copy. It has no post titles and no scores from the
 * community, so it does not spoil the puzzle for someone else.
 */
export function recapText(input: {
  subreddit: string;
  date: string;
  points: number;
  total: number;
  results: readonly Outcome[];
  streak: number;
}): string {
  const name = input.subreddit.trim().replace(/^r\//i, '');
  const marks = input.results.map((result) => (result === 'correct' ? '🟩' : '🟥')).join('');
  return [
    `Higher or Lower · r/${name} · ${input.date}`,
    `${input.points}/${input.total}`,
    marks,
    `Streak ${input.streak}`,
  ].join('\n');
}

/** Practice recap. It does not name a community score or a streak. */
export function practiceRecapText(input: {
  date: string;
  points: number;
  total: number;
  results: readonly Outcome[];
}): string {
  const marks = input.results.map((result) => (result === 'correct' ? '🟩' : '🟥')).join('');
  return [
    `Higher or Lower · Practice · ${input.date}`,
    `${input.points}/${input.total}`,
    marks,
    'Practice only. This score does not count.',
  ].join('\n');
}
