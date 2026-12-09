import { recapText, roundRecaps, type RoundRecap } from './recap.ts';
import { ROUNDS, emptyProgress, type Outcome, type Progress } from './score.ts';
import type { Puzzle, PuzzlePost } from './select.ts';
import { emptyStreak, type StreakState } from './streak.ts';
import { msUntilNextPuzzle, utcDateString } from './time.ts';

export type PublicCard = {
  title: string;
  thumbnailUrl: string | null;
  /** Null while this card is the one the player is judging. */
  score: number | null;
};

export type LeaderboardRow = {
  place: number;
  label: string;
  points: number;
  you: boolean;
};

export type GameStatus = 'login' | 'unavailable' | 'error' | 'closed' | 'ready' | 'done';

export type GameView = {
  status: GameStatus;
  date: string;
  subreddit: string;
  round: number;
  total: number;
  points: number;
  streak: number;
  best: number;
  countdownMs: number;
  message: string;
  anchor: PublicCard | null;
  challenge: PublicCard | null;
  results: Outcome[];
  rounds: RoundRecap[];
  recap: string;
  leaderboard: LeaderboardRow[];
  yourPlace: number | null;
  lastCorrect: boolean | null;
  revealedScore: number | null;
};

export type ViewInput = {
  status: GameStatus;
  puzzle: Puzzle | null;
  progress: Progress | null;
  streak: StreakState;
  nowMs: number;
  message: string;
  leaderboard: LeaderboardRow[];
  yourPlace: number | null;
  lastCorrect: boolean | null;
  revealedScore: number | null;
  subreddit: string;
  date: string;
};

function card(post: PuzzlePost, showScore: boolean): PublicCard {
  return {
    title: post.title,
    thumbnailUrl: post.thumbnailUrl,
    score: showScore ? post.score : null,
  };
}

export function buildView(input: ViewInput): GameView {
  const progress = input.progress ?? emptyProgress();
  const finished = progress.completed;
  const showPlay = input.status === 'ready' && !finished && input.puzzle !== null;
  const showRecap = finished && (input.status === 'done' || input.status === 'closed');
  const anchorPost = showPlay ? input.puzzle?.posts[progress.round] : undefined;
  const challengePost = showPlay ? input.puzzle?.posts[progress.round + 1] : undefined;
  const subreddit = input.subreddit.trim().replace(/^r\//i, '');
  return {
    status: input.status,
    date: input.date,
    subreddit,
    round: showPlay ? progress.round + 1 : finished ? ROUNDS : 0,
    total: ROUNDS,
    points: progress.correct,
    streak: input.streak.streak,
    best: input.streak.best,
    countdownMs: msUntilNextPuzzle(input.nowMs),
    message: input.message,
    anchor: anchorPost ? card(anchorPost, true) : null,
    challenge: challengePost ? card(challengePost, false) : null,
    results: progress.results.slice(),
    rounds: showRecap && input.puzzle ? roundRecaps(input.puzzle.posts, progress.results) : [],
    recap: showRecap
      ? recapText({
          subreddit,
          date: input.date,
          points: progress.correct,
          total: ROUNDS,
          results: progress.results,
          streak: input.streak.streak,
        })
      : '',
    leaderboard: input.leaderboard,
    yourPlace: input.yourPlace,
    lastCorrect: input.lastCorrect,
    revealedScore: input.revealedScore,
  };
}

export function errorView(message: string, nowMs: number, subreddit: string): GameView {
  return buildView({
    status: 'error',
    puzzle: null,
    progress: null,
    streak: emptyStreak(),
    nowMs,
    message,
    leaderboard: [],
    yourPlace: null,
    lastCorrect: null,
    revealedScore: null,
    subreddit,
    date: utcDateString(nowMs),
  });
}

export function notEnoughMessage(eligible: number): string {
  const found = eligible === 1 ? '1 post qualified' : `${eligible} posts qualified`;
  return `This community does not have enough posts for today's puzzle. ${found}, and the game needs 11 with different scores. The game already looked back through the past month, the past year, and all time. A moderator can lower the minimum score or clear a flair exclusion.`;
}

export function isGameView(value: unknown): value is GameView {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const status = record['status'];
  const statuses = ['login', 'unavailable', 'error', 'closed', 'ready', 'done'];
  return (
    typeof status === 'string' &&
    statuses.includes(status) &&
    typeof record['message'] === 'string' &&
    typeof record['points'] === 'number' &&
    typeof record['streak'] === 'number' &&
    typeof record['countdownMs'] === 'number' &&
    typeof record['recap'] === 'string' &&
    Array.isArray(record['results'])
  );
}
