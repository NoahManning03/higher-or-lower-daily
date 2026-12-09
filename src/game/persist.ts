import { ROUNDS, type Outcome, type Progress } from './score.ts';
import type { Puzzle, PuzzlePost } from './select.ts';
import { isPostId, type StreakState } from './streak.ts';
import { isUtcDate } from './time.ts';

function isOutcome(value: unknown): value is Outcome {
  return value === 'correct' || value === 'wrong';
}

function isPost(value: unknown): value is PuzzlePost {
  if (!value || typeof value !== 'object') return false;
  const post = value as Record<string, unknown>;
  return (
    typeof post['id'] === 'string' &&
    typeof post['title'] === 'string' &&
    typeof post['score'] === 'number' &&
    Number.isFinite(post['score']) &&
    typeof post['permalink'] === 'string' &&
    (post['thumbnailUrl'] === null || typeof post['thumbnailUrl'] === 'string')
  );
}

export function parsePuzzle(value: unknown): Puzzle | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record['date'] !== 'string' || !isUtcDate(record['date'])) return null;
  if (typeof record['subreddit'] !== 'string' || record['subreddit'].trim() === '') return null;
  if (!Array.isArray(record['posts']) || record['posts'].length !== ROUNDS + 1) return null;
  if (!record['posts'].every(isPost)) return null;
  return {
    date: record['date'],
    subreddit: record['subreddit'],
    posts: record['posts'],
  };
}

export function parseProgress(value: unknown): Progress | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const round = record['round'];
  const correct = record['correct'];
  const results = record['results'];
  if (typeof round !== 'number' || !Number.isInteger(round) || round < 0 || round > ROUNDS) return null;
  if (typeof correct !== 'number' || !Number.isInteger(correct) || correct < 0 || correct > round) return null;
  if (!Array.isArray(results) || results.length !== round || !results.every(isOutcome)) return null;
  return {
    round,
    correct,
    results,
    completed: round >= ROUNDS,
  };
}

export function parseStreak(value: unknown): StreakState | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const streak = record['streak'];
  const best = record['best'];
  const lastDate = record['lastDate'];
  if (typeof streak !== 'number' || !Number.isInteger(streak) || streak < 0) return null;
  if (typeof best !== 'number' || !Number.isInteger(best) || best < 0) return null;
  if (lastDate !== null && (typeof lastDate !== 'string' || !isUtcDate(lastDate))) return null;
  return { streak, best, lastDate };
}

export type SavedPost = { id: string; url: string };

export function parseSavedPost(value: unknown): SavedPost | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const id = record['id'];
  const url = record['url'];
  if (typeof id !== 'string' || !isPostId(id)) return null;
  if (typeof url !== 'string' || !url.startsWith('https://')) return null;
  const hostOk = url.startsWith('https://www.reddit.com/') || url.startsWith('https://reddit.com/') || url.startsWith('https://old.reddit.com/');
  if (!hostOk) return null;
  return { id, url };
}

export function parseJson(raw: string | null | undefined): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}
