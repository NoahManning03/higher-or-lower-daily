import type { Post } from '@devvit/reddit';
import { context, reddit, redis } from '@devvit/web/server';
import { parseJson, parsePuzzle } from '../game/persist.ts';
import { selectDailySet, type Candidate, type Puzzle } from '../game/select.ts';
import { settingsFingerprint, type GameSettings } from '../game/settings.ts';
import { MISS_TTL_SECONDS, RETENTION_SECONDS } from '../game/time.ts';
import { KEYS } from './keys.ts';
import { readSettings } from './settings.ts';

const LISTING_LIMIT = 200;
const LISTING_PAGE = 100;

export type PuzzleLoad =
  | { ok: true; puzzle: Puzzle }
  | { ok: false; reason: 'not-enough'; eligible: number }
  | { ok: false; reason: 'fetch' };

function expiresIn(seconds: number): Date {
  return new Date(Date.now() + seconds * 1000);
}

function mapCandidate(post: Post): Candidate | null {
  const createdAtMs = post.createdAt.getTime();
  if (!Number.isFinite(createdAtMs)) return null;
  return {
    id: post.id,
    title: post.title,
    score: post.score,
    permalink: post.permalink,
    createdAtMs,
    nsfw: post.nsfw,
    removed: post.removed,
    spam: post.spam,
    quarantined: post.quarantined,
    spoiler: post.spoiler,
    authorName: post.authorName,
    flairText: post.flair?.text ?? null,
    thumbnailUrl: post.thumbnail?.url ?? null,
  };
}

/**
 * Reddit's top listing is a ranked slice, not every post in the window.
 * `timeframe` is only `month` or `year`. The pure selector then drops posts
 * outside a rolling 30- or 365-day window. Cap the read at 200 so a menu
 * action or the first open stays bounded.
 */
async function loadCandidates(subreddit: string, settings: GameSettings): Promise<Candidate[]> {
  const listing = reddit.getTopPosts({
    subredditName: subreddit,
    timeframe: settings.lookback,
    limit: LISTING_LIMIT,
    pageSize: LISTING_PAGE,
  });
  const posts = await listing.get(LISTING_LIMIT);
  const candidates: Candidate[] = [];
  for (const post of posts) {
    const candidate = mapCandidate(post);
    if (candidate) candidates.push(candidate);
  }
  return candidates;
}

export async function loadPuzzle(date: string, nowMs: number, settings?: GameSettings): Promise<PuzzleLoad> {
  const subreddit = context.subredditName;
  if (!subreddit) return { ok: false, reason: 'fetch' };
  const gameSettings = settings ?? (await readSettings());
  const raw = await redis.get(KEYS.puzzle(date));
  const stored = parsePuzzle(parseJson(raw));
  if (stored && stored.date === date) return { ok: true, puzzle: stored };
  const corrupt = typeof raw === 'string';

  if (!corrupt) {
    const fingerprint = settingsFingerprint(gameSettings);
    const miss = await redis.get(KEYS.miss(date, fingerprint));
    if (typeof miss === 'string' && miss !== '') {
      const eligible = Number(miss);
      return { ok: false, reason: 'not-enough', eligible: Number.isInteger(eligible) ? eligible : 0 };
    }
  }

  let candidates: Candidate[];
  try {
    candidates = await loadCandidates(subreddit, gameSettings);
  } catch (error) {
    console.error('Could not list top posts', error instanceof Error ? error.message : 'unknown');
    return { ok: false, reason: 'fetch' };
  }

  const selected = selectDailySet({
    subreddit,
    date,
    nowMs,
    lookback: gameSettings.lookback,
    minScore: gameSettings.minScore,
    excludeFlairs: gameSettings.excludeFlairs,
    candidates,
    appAuthors: [context.appName, context.appSlug, 'higher-or-lower'],
  });

  if (!selected.ok) {
    try {
      await redis.set(KEYS.miss(date, settingsFingerprint(gameSettings)), String(selected.eligible), {
        expiration: expiresIn(MISS_TTL_SECONDS),
      });
    } catch (error) {
      console.error('Could not cache a short puzzle', error instanceof Error ? error.message : 'unknown');
    }
    return selected;
  }

  const puzzle: Puzzle = { date, subreddit, posts: selected.posts };
  try {
    await redis.set(
      KEYS.puzzle(date),
      JSON.stringify(puzzle),
      corrupt
        ? { expiration: expiresIn(RETENTION_SECONDS) }
        : { nx: true, expiration: expiresIn(RETENTION_SECONDS) },
    );
    const winner = parsePuzzle(parseJson(await redis.get(KEYS.puzzle(date))));
    if (winner) return { ok: true, puzzle: winner };
  } catch (error) {
    console.error('Could not store the daily set', error instanceof Error ? error.message : 'unknown');
  }
  return { ok: true, puzzle };
}
