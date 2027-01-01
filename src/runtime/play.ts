import { context, reddit, redis } from '@devvit/web/server';
import { parseJson, parseProgress, parsePuzzle, parseStreak } from '../game/persist.ts';
import { practicePuzzle } from '../game/practice.ts';
import { dateFromTitle, type Puzzle } from '../game/select.ts';
import { applyGuess, emptyProgress, judge, type Guess, type Progress } from '../game/score.ts';
import { emptyStreak, isUserId, updateStreak, type StreakState } from '../game/streak.ts';
import { RETENTION_SECONDS, isUtcDate, utcDateString } from '../game/time.ts';
import {
  buildView,
  errorView,
  practiceLoginMessage,
  practiceMessage,
  type GameStatus,
  type GameView,
} from '../game/view.ts';
import { ensureScore, readBoard } from './board.ts';
import { KEYS } from './keys.ts';
import { acquireLock, releaseLock } from './lock.ts';
import { currentUserModeratesThisSubreddit, resetModeratorCache } from './moderator.ts';
import { loadPuzzle, readPuzzleKind, type PuzzleLoad } from './puzzle.ts';
import { closedPostNote, todayAtResponse, verifiedTodayPostUrl } from './todayPost.ts';

function expiresIn(seconds: number): Date {
  return new Date(Date.now() + seconds * 1000);
}

type DateRead = { ok: true; date: string } | { ok: false };

async function puzzleDate(nowMs: number): Promise<DateRead> {
  const today = utcDateString(nowMs);
  const stored = context.postData?.['puzzleDate'];
  if (typeof stored === 'string' && isUtcDate(stored)) return { ok: true, date: stored };
  if (!context.postId) return { ok: true, date: today };
  try {
    const post = await reddit.getPostById(context.postId);
    return { ok: true, date: dateFromTitle(post.title) ?? today };
  } catch (error) {
    console.error('Could not read the post date', error instanceof Error ? error.message : 'unknown');
    return { ok: false };
  }
}

async function readProgress(date: string, userId: string): Promise<Progress | null> {
  try {
    return parseProgress(parseJson(await redis.get(KEYS.play(date, userId))));
  } catch (error) {
    console.error('Could not read a score', error instanceof Error ? error.message : 'unknown');
    return null;
  }
}

async function writeProgress(date: string, userId: string, progress: Progress): Promise<void> {
  await redis.set(KEYS.play(date, userId), JSON.stringify(progress), {
    expiration: expiresIn(RETENTION_SECONDS),
  });
}

async function readPractice(date: string, userId: string): Promise<Progress | null> {
  try {
    return parseProgress(parseJson(await redis.get(KEYS.practice(date, userId))));
  } catch (error) {
    console.error('Could not read a practice score', error instanceof Error ? error.message : 'unknown');
    return null;
  }
}

async function writePractice(date: string, userId: string, progress: Progress): Promise<void> {
  await redis.set(KEYS.practice(date, userId), JSON.stringify(progress), {
    expiration: expiresIn(RETENTION_SECONDS),
  });
}

async function clearPractice(date: string, userId: string): Promise<void> {
  await redis.del(KEYS.practice(date, userId));
}

async function readStreak(userId: string): Promise<StreakState> {
  try {
    return parseStreak(parseJson(await redis.get(KEYS.streak(userId)))) ?? emptyStreak();
  } catch (error) {
    console.error('Could not read a streak', error instanceof Error ? error.message : 'unknown');
    return emptyStreak();
  }
}

async function writeStreak(userId: string, streak: StreakState): Promise<void> {
  await redis.set(KEYS.streak(userId), JSON.stringify(streak), {
    expiration: expiresIn(RETENTION_SECONDS),
  });
}

type Resolved =
  | { mode: 'daily'; puzzle: Puzzle | null }
  | { mode: 'practice'; eligible: number }
  | { mode: 'closed' }
  | { mode: 'error' };

type Assembled = {
  status: GameStatus;
  puzzle: Puzzle | null;
  progress: Progress | null;
  streak: StreakState;
  message: string;
  practice: boolean;
  showCountdown: boolean;
};

function practicePuzzleLoad(date: string): Puzzle {
  return practicePuzzle(date, context.subredditName ?? '');
}

function assemble(
  date: string,
  today: string,
  userId: string | undefined,
  resolved: Resolved,
  progress: Progress | null,
): Assembled {
  const streak = emptyStreak();
  const dateLabel = date === today ? undefined : date;

  if (resolved.mode === 'error') {
    return {
      status: 'error',
      puzzle: null,
      progress,
      streak,
      message: "Could not load this community's posts right now. Try again in a minute.",
      practice: false,
      showCountdown: true,
    };
  }

  if (resolved.mode === 'practice') {
    const puzzle = practicePuzzleLoad(date);
    const showCountdown = date === today;
    if (!userId) {
      return {
        status: 'login',
        puzzle,
        progress: null,
        streak,
        message: practiceLoginMessage(resolved.eligible, dateLabel),
        practice: true,
        showCountdown,
      };
    }
    const finished = progress?.completed === true;
    return {
      status: finished ? 'done' : 'ready',
      puzzle,
      progress,
      streak,
      message: practiceMessage(resolved.eligible, finished, dateLabel),
      practice: true,
      showCountdown,
    };
  }

  const puzzle = resolved.mode === 'daily' ? resolved.puzzle : null;
  if (!userId) {
    if (date !== today || resolved.mode === 'closed') {
      return {
        status: 'closed',
        puzzle,
        progress: null,
        streak,
        message: 'This puzzle has closed.',
        practice: false,
        showCountdown: true,
      };
    }
    return {
      status: 'login',
      puzzle,
      progress: null,
      streak,
      message: 'Log in to play. Everyone in the community gets the same puzzle, and your streak stays on your account.',
      practice: false,
      showCountdown: true,
    };
  }
  if (date !== today || resolved.mode === 'closed') {
    const finished = progress?.completed === true;
    return {
      status: 'closed',
      puzzle,
      progress,
      streak,
      message: finished ? 'You finished this puzzle.' : 'This puzzle has closed.',
      practice: false,
      showCountdown: true,
    };
  }
  if (!puzzle) {
    return {
      status: 'error',
      puzzle: null,
      progress,
      streak,
      message: "Could not load this community's posts right now. Try again in a minute.",
      practice: false,
      showCountdown: true,
    };
  }
  if (progress?.completed) {
    return {
      status: 'done',
      puzzle,
      progress,
      streak,
      message: 'That is today’s puzzle. The next one starts at 00:00 UTC.',
      practice: false,
      showCountdown: true,
    };
  }
  return { status: 'ready', puzzle, progress, streak, message: '', practice: false, showCountdown: true };
}

export type PlayViewOptions = {
  /** Inline views never show the install link, so they skip the moderator lookup. */
  checkModerators?: boolean;
};

async function render(
  date: string,
  nowMs: number,
  userId: string | undefined,
  assembled: Assembled,
  last: { correct: boolean; revealed: number } | null,
  options: PlayViewOptions = {},
): Promise<GameView> {
  const subreddit = context.subredditName;
  if (userId && assembled.progress?.completed && !assembled.practice) {
    try {
      const current = await readStreak(userId);
      if (current.lastDate !== date) await writeStreak(userId, updateStreak(current, date));
      await ensureScore(date, userId, assembled.progress.correct, nowMs);
    } catch (error) {
      console.error('Could not save the finished score', error instanceof Error ? error.message : 'unknown');
    }
  }
  const streak = assembled.practice ? emptyStreak() : userId ? await readStreak(userId) : assembled.streak;
  const showBoard =
    !assembled.practice && (assembled.status === 'done' || assembled.status === 'closed' || assembled.status === 'login');
  const board = showBoard ? await readBoard(date, userId) : { rows: [], yourPlace: null };
  const finished = assembled.progress?.completed === true && (assembled.status === 'done' || assembled.status === 'closed');
  const showInstallLink =
    finished && options.checkModerators !== false ? await currentUserModeratesThisSubreddit() : false;
  const pointerToday = todayAtResponse(nowMs);
  let todayPostUrl = assembled.status === 'closed' ? await verifiedTodayPostUrl(pointerToday) : '';
  if (assembled.status === 'closed' && todayAtResponse(nowMs) !== pointerToday) todayPostUrl = '';
  const message = assembled.status === 'closed' ? `${assembled.message} ${closedPostNote(todayPostUrl)}` : assembled.message;
  return buildView({
    status: assembled.status,
    puzzle: assembled.puzzle,
    progress: assembled.progress,
    streak,
    nowMs,
    message,
    leaderboard: board.rows,
    yourPlace: board.yourPlace,
    lastCorrect: last ? last.correct : null,
    revealedScore: last ? last.revealed : null,
    subreddit,
    date,
    practice: assembled.practice,
    showCountdown: assembled.showCountdown,
    showInstallLink,
    todayPostUrl,
  });
}

async function storedPuzzle(date: string): Promise<{ ok: true; puzzle: Puzzle } | { ok: false; reason: 'missing' | 'error' }> {
  try {
    const raw = await redis.get(KEYS.puzzle(date));
    if (raw === undefined || raw === null || raw === '') return { ok: false, reason: 'missing' };
    const puzzle = parsePuzzle(parseJson(raw));
    if (!puzzle) return { ok: false, reason: 'missing' };
    return { ok: true, puzzle };
  } catch (error) {
    console.error('Could not read the daily set', error instanceof Error ? error.message : 'unknown');
    return { ok: false, reason: 'error' };
  }
}

function fromTodayLoad(load: PuzzleLoad): Resolved {
  if (load.ok) return { mode: 'daily', puzzle: load.puzzle };
  if (load.reason === 'not-enough') return { mode: 'practice', eligible: load.eligible };
  return { mode: 'error' };
}

/**
 * An older post stays practice only when this install recorded that the date
 * never received a real set. A missing or expired puzzle, or a failed read,
 * closes or errors. It does not become practice.
 */
async function resolvePast(date: string): Promise<Resolved> {
  const stored = await storedPuzzle(date);
  if (!stored.ok && stored.reason === 'error') return { mode: 'error' };
  if (stored.ok) return { mode: 'daily', puzzle: stored.puzzle };
  try {
    const kind = await readPuzzleKind(date);
    if (kind?.kind === 'practice') return { mode: 'practice', eligible: kind.eligible };
    if (kind?.kind === 'daily') return { mode: 'closed' };
    return { mode: 'closed' };
  } catch (error) {
    console.error('Could not read the puzzle kind', error instanceof Error ? error.message : 'unknown');
    return { mode: 'error' };
  }
}

async function resolvePost(date: string, today: string, nowMs: number): Promise<Resolved> {
  if (date !== today) return resolvePast(date);
  try {
    return fromTodayLoad(await loadPuzzle(date, nowMs));
  } catch (error) {
    console.error('Could not load the daily set', error instanceof Error ? error.message : 'unknown');
    return { mode: 'error' };
  }
}

function dateError(nowMs: number): GameView {
  return errorView('Could not load the game. Try again in a minute.', nowMs, context.subredditName);
}

async function progressFor(date: string, userId: string | undefined, resolved: Resolved): Promise<Progress | null> {
  if (!userId) return null;
  if (resolved.mode === 'practice') return readPractice(date, userId);
  if (resolved.mode === 'daily' || resolved.mode === 'closed') return readProgress(date, userId);
  return null;
}

export async function currentView(nowMs: number, options: PlayViewOptions = {}): Promise<GameView> {
  resetModeratorCache();
  const today = utcDateString(nowMs);
  const dated = await puzzleDate(nowMs);
  if (!dated.ok) return dateError(nowMs);
  const date = dated.date;
  const userId = isUserId(context.userId) ? context.userId : undefined;
  const resolved = await resolvePost(date, today, nowMs);
  const assembled = assemble(date, today, userId, resolved, await progressFor(date, userId, resolved));
  return render(date, nowMs, userId, assembled, null, options);
}

async function applyRound(
  date: string,
  nowMs: number,
  userId: string,
  resolved: Resolved,
  puzzle: Puzzle,
  existing: Progress | null,
  guess: Guess,
  write: (progress: Progress) => Promise<void>,
  options: PlayViewOptions,
): Promise<GameView> {
  const today = utcDateString(nowMs);
  const subreddit = context.subredditName;
  if (existing?.completed) {
    const assembled = assemble(date, today, userId, resolved, existing);
    return render(date, nowMs, userId, assembled, null, options);
  }
  const progress = existing ?? emptyProgress();
  const anchor = puzzle.posts[progress.round];
  const next = puzzle.posts[progress.round + 1];
  if (!anchor || !next) return errorView('This puzzle could not be read. Try again in a minute.', nowMs, subreddit);
  const outcome = judge(anchor.score, next.score, guess);
  const updated = applyGuess(progress, outcome);
  await write(updated);
  const assembled = assemble(date, today, userId, resolved, updated);
  return render(date, nowMs, userId, assembled, { correct: outcome === 'correct', revealed: next.score }, options);
}

export async function guessView(guess: Guess, nowMs: number, options: PlayViewOptions = {}): Promise<GameView> {
  resetModeratorCache();
  const today = utcDateString(nowMs);
  const dated = await puzzleDate(nowMs);
  if (!dated.ok) return dateError(nowMs);
  const date = dated.date;
  const subreddit = context.subredditName;
  const userId = isUserId(context.userId) ? context.userId : undefined;
  if (!userId) return currentView(nowMs, options);

  const resolved = await resolvePost(date, today, nowMs);
  if (resolved.mode !== 'practice' && (date !== today || resolved.mode !== 'daily' || !resolved.puzzle)) {
    const assembled = assemble(date, today, userId, resolved, await progressFor(date, userId, resolved));
    return render(date, nowMs, userId, assembled, null, options);
  }

  if (resolved.mode === 'daily' && resolved.puzzle) {
    const token = await acquireLock(KEYS.playLock(date, userId), 15_000);
    if (!token) return errorView('Still saving that guess. Try again.', nowMs, subreddit);
    try {
      const existing = await readProgress(date, userId);
      return applyRound(
        date,
        nowMs,
        userId,
        resolved,
        resolved.puzzle,
        existing,
        guess,
        (progress) => writeProgress(date, userId, progress),
        options,
      );
    } finally {
      await releaseLock(KEYS.playLock(date, userId), token);
    }
  }

  if (resolved.mode !== 'practice') {
    const assembled = assemble(date, today, userId, resolved, await progressFor(date, userId, resolved));
    return render(date, nowMs, userId, assembled, null, options);
  }

  const token = await acquireLock(KEYS.practiceLock(date, userId), 15_000);
  if (!token) return errorView('Still saving that guess. Try again.', nowMs, subreddit);
  try {
    const existing = await readPractice(date, userId);
    return applyRound(
      date,
      nowMs,
      userId,
      resolved,
      practicePuzzleLoad(date),
      existing,
      guess,
      (progress) => writePractice(date, userId, progress),
      options,
    );
  } finally {
    await releaseLock(KEYS.practiceLock(date, userId), token);
  }
}

export async function replayPractice(nowMs: number, options: PlayViewOptions = {}): Promise<GameView> {
  resetModeratorCache();
  const today = utcDateString(nowMs);
  const dated = await puzzleDate(nowMs);
  if (!dated.ok) return dateError(nowMs);
  const date = dated.date;
  const userId = isUserId(context.userId) ? context.userId : undefined;
  if (!userId) return currentView(nowMs, options);
  const resolved = await resolvePost(date, today, nowMs);
  if (resolved.mode !== 'practice') return currentView(nowMs, options);
  try {
    await clearPractice(date, userId);
  } catch (error) {
    console.error('Could not reset a practice round', error instanceof Error ? error.message : 'unknown');
  }
  return currentView(nowMs, options);
}
