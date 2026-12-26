import type { Post } from '@devvit/reddit';
import { context, reddit, redis } from '@devvit/web/server';
import { parseJson, parsePuzzle } from '../game/persist.ts';
import { selectDailySet, type Candidate, type Puzzle, type SelectResult } from '../game/select.ts';
import { settingsFingerprint, type GameSettings } from '../game/settings.ts';
import { MISS_TTL_SECONDS, RETENTION_SECONDS, widenWindows, type LookbackWindow } from '../game/time.ts';
import { KEYS } from './keys.ts';
import { readSettings } from './settings.ts';

const LISTING_LIMIT = 200;
const LISTING_PAGE = 100;

export type PuzzleLoad =
  | { ok: true; puzzle: Puzzle }
  | { ok: false; reason: 'not-enough'; eligible: number }
  | { ok: false; reason: 'fetch' };

export type PuzzleKind = { kind: 'daily' } | { kind: 'practice'; eligible: number };

export function parsePuzzleKind(raw: string | undefined): PuzzleKind | null {
  if (raw === 'daily') return { kind: 'daily' };
  if (typeof raw !== 'string' || !raw.startsWith('practice:')) return null;
  const eligible = Number(raw.slice('practice:'.length));
  return { kind: 'practice', eligible: Number.isInteger(eligible) && eligible >= 0 ? eligible : 0 };
}

async function writeKind(date: string, kind: PuzzleKind): Promise<void> {
  const value = kind.kind === 'daily' ? 'daily' : `practice:${kind.eligible}`;
  try {
    await redis.set(KEYS.kind(date), value);
  } catch (error) {
    console.error('Could not record the puzzle kind', error instanceof Error ? error.message : 'unknown');
  }
}

export async function readPuzzleKind(date: string): Promise<PuzzleKind | null> {
  return parsePuzzleKind(await redis.get(KEYS.kind(date)));
}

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
 * `timeframe` is `month`, `year`, or `all` (all is only used when widening). The pure selector then drops posts
 * outside a rolling 30- or 365-day window, or applies no age limit for `all`. Cap the read at 200 so a menu
 * action or the first open stays bounded.
 */
async function loadCandidates(subreddit: string, timeframe: LookbackWindow): Promise<Candidate[]> {
  const listing = reddit.getTopPosts({
    subredditName: subreddit,
    timeframe,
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
  if (stored && stored.date === date) {
    await writeKind(date, { kind: 'daily' });
    return { ok: true, puzzle: stored };
  }
  const corrupt = typeof raw === 'string';

  if (!corrupt) {
    const fingerprint = settingsFingerprint(gameSettings);
    const miss = await redis.get(KEYS.miss(date, fingerprint));
    if (typeof miss === 'string' && miss !== '') {
      const eligible = Number.isInteger(Number(miss)) ? Number(miss) : 0;
      await writeKind(date, { kind: 'practice', eligible });
      return { ok: false, reason: 'not-enough', eligible };
    }
  }

  /**
   * Auto-widen: try the configured window, then each wider one (month, year,
   * all time) and keep the first that yields a full set. Selection is the same
   * deterministic seeded shuffle at every step, so the same candidates always
   * give the same posts. The stored set is never rebuilt once it exists.
   */
  let selected: SelectResult | null = null;
  let bestEligible = 0;
  for (const window of widenWindows(gameSettings.lookback)) {
    let candidates: Candidate[];
    try {
      candidates = await loadCandidates(subreddit, window);
    } catch (error) {
      console.error('Could not list top posts', error instanceof Error ? error.message : 'unknown');
      return { ok: false, reason: 'fetch' };
    }
    const attempt = selectDailySet({
      subreddit,
      date,
      nowMs,
      lookback: window,
      minScore: gameSettings.minScore,
      minScoreGap: gameSettings.minScoreGap,
      excludeFlairs: gameSettings.excludeFlairs,
      candidates,
      appAuthors: [context.appName, context.appSlug, 'higher-or-lower', 'sub-higher-lower'],
    });
    if (attempt.ok) {
      selected = attempt;
      break;
    }
    bestEligible = Math.max(bestEligible, attempt.eligible);
    selected = { ok: false, reason: 'not-enough', eligible: bestEligible };
  }
  if (!selected) return { ok: false, reason: 'fetch' };

  if (!selected.ok) {
    try {
      await redis.set(KEYS.miss(date, settingsFingerprint(gameSettings)), String(selected.eligible), {
        expiration: expiresIn(MISS_TTL_SECONDS),
      });
    } catch (error) {
      console.error('Could not cache a short puzzle', error instanceof Error ? error.message : 'unknown');
    }
    await writeKind(date, { kind: 'practice', eligible: selected.eligible });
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
    if (winner) {
      await writeKind(date, { kind: 'daily' });
      return { ok: true, puzzle: winner };
    }
  } catch (error) {
    console.error('Could not store the daily set', error instanceof Error ? error.message : 'unknown');
  }
  await writeKind(date, { kind: 'daily' });
  return { ok: true, puzzle };
}
