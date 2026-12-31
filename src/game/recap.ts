import type { Outcome } from './score.ts';
import type { PuzzlePost } from './select.ts';

/** App Directory page moderators can use to install Higher or Lower. */
export const INSTALL_PAGE_URL = 'https://developers.reddit.com/apps/sub-higher-lower';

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

/** Reddit community name with a leading r/ stripped. */
export function communityName(subreddit: string): string {
  return subreddit.trim().replace(/^r\//i, '');
}

/**
 * Public community URL a shared result can send someone back to.
 * Empty when the name is missing, so the recap does not invent a link.
 */
export function communityPlayUrl(subreddit: string): string {
  const name = communityName(subreddit);
  if (!name) return '';
  return `https://www.reddit.com/r/${encodeURIComponent(name)}/`;
}

function communityLine(subreddit: string): string {
  const name = communityName(subreddit);
  const url = communityPlayUrl(name);
  if (!url) return '';
  return `Play in r/${name}: ${url}`;
}

function withCommunityLink(lines: string[], subreddit: string): string {
  const link = communityLine(subreddit);
  if (link) lines.push(link);
  return lines.join('\n');
}

/**
 * Score text a player can copy. It has no post titles and no scores from the
 * community, so it does not spoil the puzzle for someone else. The last line
 * is a link back to the community so the recipient can find the game.
 */
export function recapText(input: {
  subreddit: string;
  date: string;
  points: number;
  total: number;
  results: readonly Outcome[];
  streak: number;
}): string {
  const name = communityName(input.subreddit);
  const marks = input.results.map((result) => (result === 'correct' ? '🟩' : '🟥')).join('');
  return withCommunityLink(
    [`Higher or Lower · r/${name} · ${input.date}`, `${input.points}/${input.total}`, marks, `Streak ${input.streak}`],
    name,
  );
}

/** Practice recap. It does not name a community score or a streak. */
export function practiceRecapText(input: {
  subreddit: string;
  date: string;
  points: number;
  total: number;
  results: readonly Outcome[];
}): string {
  const marks = input.results.map((result) => (result === 'correct' ? '🟩' : '🟥')).join('');
  return withCommunityLink(
    [
      `Higher or Lower · Practice · ${input.date}`,
      `${input.points}/${input.total}`,
      marks,
      'Practice only. This score does not count.',
    ],
    input.subreddit,
  );
}
