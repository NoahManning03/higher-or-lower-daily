import { context, reddit, redis } from '@devvit/web/server';
import { parseJson, parseProgress, parsePuzzle, parseStreak } from '../game/persist.ts';
import { practicePuzzle } from '../game/practice.ts';
import { dateFromTitle } from '../game/select.ts';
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
import { loadPuzzle, type PuzzleLoad } from './puzzle.ts';

function expiresIn(seconds: number): Date {
  return new Date(Date.now() + seconds * 1000);
}

async function puzzleDate(nowMs: number): Promise<string> {
  const today = utcDateString(nowMs);
  const stored = context.postData?.['puzzleDate'];
  if (typeof stored === 'string' && isUtcDate(stored)) return stored;
  if (!context.postId) return today;
  try {
    const post = await reddit.getPostById(context.postId);
    return dateFromTitle(post.title) ?? today;
  } catch (error) {
    console.error('Could not read the post date', error instanceof Error ? error.message : 'unknown');
    return today;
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

type Assembled = {
  status: GameStatus;
  load: PuzzleLoad | null;
  progress: Progress | null;
  streak: StreakState;
  message: string;
  practice: boolean;
};

function dailyLoad(date: string, today: string, load: PuzzleLoad | null): PuzzleLoad | null {
  if (load?.ok) return load;
  if (date === today && load && !load.ok && load.reason === 'not-enough') {
    const subreddit = context.subredditName ?? '';
    return { ok: true, puzzle: practicePuzzle(date, subreddit) };
  }
  return load;
}

function assemble(
  date: string,
  today: string,
  userId: string | undefined,
  load: PuzzleLoad | null,
  progress: Progress | null,
): Assembled {
  const streak = emptyStreak();
  const short = date === today && load !== null && !load.ok && load.reason === 'not-enough' ? load.eligible : null;
  if (!userId) {
    if (date !== today) {
      return {
        status: 'closed',
        load,
        progress: null,
        streak,
        message: 'This puzzle has closed. A new one starts at 00:00 UTC.',
        practice: false,
      };
    }
    return {
      status: 'login',
      load: dailyLoad(date, today, load),
      progress: null,
      streak,
      message:
        short !== null
          ? practiceLoginMessage(short)
          : 'Log in to play. Everyone in the community gets the same puzzle, and your streak stays on your account.',
      practice: short !== null,
    };
  }
  if (date !== today) {
    const finished = progress?.completed === true;
    return {
      status: 'closed',
      load,
      progress,
      streak,
      message: finished
        ? 'You finished this puzzle. A new one starts at 00:00 UTC.'
        : 'This puzzle has closed. A new one starts at 00:00 UTC.',
      practice: false,
    };
  }
  if (!load || (!load.ok && load.reason === 'fetch')) {
    return {
      status: 'error',
      load,
      progress,
      streak,
      message: "Could not load this community's posts right now. Try again in a minute.",
      practice: false,
    };
  }
  if (!load.ok) {
    const finished = progress?.completed === true;
    return {
      status: finished ? 'done' : 'ready',
      load: dailyLoad(date, today, load),
      progress,
      streak,
      message: practiceMessage(load.eligible, finished),
      practice: true,
    };
  }
  if (progress?.completed) {
    return {
      status: 'done',
      load,
      progress,
      streak,
      message: 'That is today’s puzzle. The next one starts at 00:00 UTC.',
      practice: false,
    };
  }
  return { status: 'ready', load, progress, streak, message: '', practice: false };
}

async function render(
  date: string,
  nowMs: number,
  userId: string | undefined,
  assembled: Assembled,
  last: { correct: boolean; revealed: number } | null,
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
  const puzzle = assembled.load?.ok ? assembled.load.puzzle : null;
  return buildView({
    status: assembled.status,
    puzzle,
    progress: assembled.progress,
    streak,
    nowMs,
    message: assembled.message,
    leaderboard: board.rows,
    yourPlace: board.yourPlace,
    lastCorrect: last ? last.correct : null,
    revealedScore: last ? last.revealed : null,
    subreddit,
    date,
    practice: assembled.practice,
  });
}

async function storedPuzzle(date: string): Promise<PuzzleLoad | null> {
  try {
    const puzzle = parsePuzzle(parseJson(await redis.get(KEYS.puzzle(date))));
    if (!puzzle) return null;
    return { ok: true, puzzle };
  } catch (error) {
    console.error('Could not read the daily set', error instanceof Error ? error.message : 'unknown');
    return null;
  }
}

async function todayLoad(date: string, today: string, nowMs: number, userId: string | undefined): Promise<PuzzleLoad | null> {
  if (date === today && userId) return loadPuzzle(date, nowMs);
  if (date === today) {
    const stored = await storedPuzzle(date);
    if (stored) return stored;
    return loadPuzzle(date, nowMs);
  }
  return storedPuzzle(date);
}

export async function currentView(nowMs: number): Promise<GameView> {
  const today = utcDateString(nowMs);
  const date = await puzzleDate(nowMs);
  const userId = isUserId(context.userId) ? context.userId : undefined;
  const load = await todayLoad(date, today, nowMs, userId);
  const practice = date === today && load !== null && !load.ok && load.reason === 'not-enough';
  const progress = userId ? (practice ? await readPractice(date, userId) : await readProgress(date, userId)) : null;
  const assembled = assemble(date, today, userId, load, progress);
  return render(date, nowMs, userId, assembled, null);
}

async function applyRound(
  date: string,
  nowMs: number,
  userId: string,
  load: PuzzleLoad,
  puzzle: { posts: { score: number }[] },
  existing: Progress | null,
  guess: Guess,
  write: (progress: Progress) => Promise<void>,
): Promise<GameView> {
  const today = utcDateString(nowMs);
  const subreddit = context.subredditName;
  if (existing?.completed) {
    const assembled = assemble(date, today, userId, load, existing);
    return render(date, nowMs, userId, assembled, null);
  }
  const progress = existing ?? emptyProgress();
  const anchor = puzzle.posts[progress.round];
  const next = puzzle.posts[progress.round + 1];
  if (!anchor || !next) return errorView('This puzzle could not be read. Try again in a minute.', nowMs, subreddit);
  const outcome = judge(anchor.score, next.score, guess);
  const updated = applyGuess(progress, outcome);
  await write(updated);
  const assembled = assemble(date, today, userId, load, updated);
  return render(date, nowMs, userId, assembled, { correct: outcome === 'correct', revealed: next.score });
}

export async function guessView(guess: Guess, nowMs: number): Promise<GameView> {
  const today = utcDateString(nowMs);
  const date = await puzzleDate(nowMs);
  const subreddit = context.subredditName;
  const userId = isUserId(context.userId) ? context.userId : undefined;
  if (!userId) {
    const assembled = assemble(date, today, undefined, await todayLoad(date, today, nowMs, undefined), null);
    return render(date, nowMs, undefined, assembled, null);
  }
  if (date !== today) {
    const assembled = assemble(date, today, userId, await storedPuzzle(date), await readProgress(date, userId));
    return render(date, nowMs, userId, assembled, null);
  }

  const load = await loadPuzzle(date, nowMs);
  if (load.ok) {
    const token = await acquireLock(KEYS.playLock(date, userId), 15_000);
    if (!token) return errorView('Still saving that guess. Try again.', nowMs, subreddit);
    try {
      const existing = await readProgress(date, userId);
      return applyRound(date, nowMs, userId, load, load.puzzle, existing, guess, (progress) =>
        writeProgress(date, userId, progress),
      );
    } finally {
      await releaseLock(KEYS.playLock(date, userId), token);
    }
  }
  if (load.reason === 'fetch') {
    const assembled = assemble(date, today, userId, load, await readProgress(date, userId));
    return render(date, nowMs, userId, assembled, null);
  }

  const token = await acquireLock(KEYS.practiceLock(date, userId), 15_000);
  if (!token) return errorView('Still saving that guess. Try again.', nowMs, subreddit);
  try {
    const existing = await readPractice(date, userId);
    const puzzle = practicePuzzle(date, subreddit ?? '');
    return applyRound(date, nowMs, userId, load, puzzle, existing, guess, (progress) => writePractice(date, userId, progress));
  } finally {
    await releaseLock(KEYS.practiceLock(date, userId), token);
  }
}

export async function replayPractice(nowMs: number): Promise<GameView> {
  const today = utcDateString(nowMs);
  const date = await puzzleDate(nowMs);
  const userId = isUserId(context.userId) ? context.userId : undefined;
  if (!userId || date !== today) return currentView(nowMs);
  const load = await loadPuzzle(date, nowMs);
  if (load.ok || load.reason === 'fetch') return currentView(nowMs);
  try {
    await clearPractice(date, userId);
  } catch (error) {
    console.error('Could not reset a practice round', error instanceof Error ? error.message : 'unknown');
  }
  return currentView(nowMs);
}
