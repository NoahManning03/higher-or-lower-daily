import { PUZZLE_LENGTH } from './score.ts';
import { dailySeed, seededShuffle } from './seed.ts';
import { isUtcDate, lookbackWindowMs, type LookbackWindow } from './time.ts';

export const APP_TITLE_PREFIX = 'higher or lower';

const THUMB_HOSTS = new Set([
  'i.redd.it',
  'preview.redd.it',
  'external-preview.redd.it',
  'a.thumbs.redditmedia.com',
  'b.thumbs.redditmedia.com',
  'thumbs.redditmedia.com',
]);

export type Candidate = {
  id: string;
  title: string;
  score: number;
  permalink: string;
  createdAtMs: number;
  nsfw: boolean;
  removed: boolean;
  spam: boolean;
  quarantined: boolean;
  spoiler: boolean;
  authorName: string;
  flairText: string | null;
  thumbnailUrl: string | null;
};

export type PuzzlePost = {
  id: string;
  title: string;
  score: number;
  permalink: string;
  thumbnailUrl: string | null;
};

export type Puzzle = {
  date: string;
  subreddit: string;
  posts: PuzzlePost[];
};

export type SelectInput = {
  subreddit: string;
  date: string;
  nowMs: number;
  lookback: LookbackWindow;
  minScore: number;
  excludeFlairs: readonly string[];
  candidates: readonly Candidate[];
  appAuthors?: readonly string[];
  count?: number;
  /** Minimum absolute score difference between consecutive posts. 0 keeps the original selection. */
  minScoreGap?: number;
};

export type SelectResult =
  | { ok: true; posts: PuzzlePost[] }
  | { ok: false; reason: 'not-enough'; eligible: number };

const TITLE_MAX = 300;
const THUMB_MAX = 2000;

export function cleanTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
}

/** Reddit media hosts only. Placeholders and other sites become no thumbnail. */
export function safeThumbnail(url: string | null | undefined, spoiler: boolean): string | null {
  if (spoiler || !url || url.length > THUMB_MAX) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (!THUMB_HOSTS.has(host)) return null;
  return parsed.toString();
}

export function safePermalink(value: string): string {
  if (value.startsWith('/r/') || value.startsWith('/user/')) return value;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const redditHost = host === 'www.reddit.com' || host === 'reddit.com' || host === 'old.reddit.com';
    if (url.protocol === 'https:' && redditHost) return `${url.pathname}${url.search}`;
  } catch {
    return '';
  }
  return '';
}

export function isEligible(candidate: Candidate, input: SelectInput): boolean {
  if (candidate.nsfw || candidate.removed || candidate.spam || candidate.quarantined) return false;
  if (!Number.isFinite(candidate.score) || candidate.score < input.minScore) return false;
  const title = cleanTitle(candidate.title);
  if (!title) return false;
  if (title.toLowerCase().startsWith(APP_TITLE_PREFIX)) return false;
  const author = candidate.authorName.trim().toLowerCase();
  if (!author || author === '[deleted]' || author === 'deleted') return false;
  const blockedAuthors = new Set((input.appAuthors ?? []).map((name) => name.trim().toLowerCase()).filter(Boolean));
  if (blockedAuthors.has(author)) return false;
  const windowMs = lookbackWindowMs(input.lookback);
  if (candidate.createdAtMs > input.nowMs || candidate.createdAtMs < input.nowMs - windowMs) return false;
  const flair = candidate.flairText?.trim().toLowerCase() ?? '';
  if (flair && input.excludeFlairs.some((entry) => entry.trim().toLowerCase() === flair)) return false;
  return true;
}

function toPost(candidate: Candidate): PuzzlePost {
  return {
    id: candidate.id,
    title: cleanTitle(candidate.title),
    score: candidate.score,
    permalink: safePermalink(candidate.permalink),
    thumbnailUrl: safeThumbnail(candidate.thumbnailUrl, candidate.spoiler),
  };
}

/** Caps the gap search so a pathological candidate list cannot stall puzzle creation. */
const GAP_SEARCH_STEP_LIMIT = 1_000_000;

function scoreGap(input: SelectInput): number {
  const gap = input.minScoreGap;
  if (gap === undefined || !Number.isFinite(gap) || gap <= 0) return 0;
  return gap;
}

function shuffledEligible(input: SelectInput): Candidate[] {
  const eligible = input.candidates.filter((candidate) => isEligible(candidate, input));
  const byId = new Map<string, Candidate>();
  for (const candidate of eligible) {
    if (!byId.has(candidate.id)) byId.set(candidate.id, candidate);
  }
  const uniqueIds = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  return seededShuffle(uniqueIds, dailySeed(input.subreddit, input.date));
}

/** First post of each score, in shuffle order. Later ties are dropped. */
function uniqueScorePool(shuffled: readonly Candidate[]): Candidate[] {
  const usedScores = new Set<number>();
  const pool: Candidate[] = [];
  for (const candidate of shuffled) {
    if (usedScores.has(candidate.score)) continue;
    usedScores.add(candidate.score);
    pool.push(candidate);
  }
  return pool;
}

function takeDailyPosts(pool: readonly Candidate[], count: number): SelectResult {
  if (pool.length < count) {
    return { ok: false, reason: 'not-enough', eligible: pool.length };
  }
  return { ok: true, posts: pool.slice(0, count).map(toPost) };
}

/**
 * Depth-first search in shuffle order for `count` posts whose consecutive
 * scores differ by at least `gap`. Returns null when no such sequence exists
 * or the step limit is reached.
 */
function findGapSequence(pool: readonly Candidate[], count: number, gap: number): Candidate[] | null {
  const used = new Array<boolean>(pool.length).fill(false);
  const path: number[] = [];
  let steps = 0;

  const dfs = (): boolean => {
    if (path.length === count) return true;
    steps += 1;
    if (steps > GAP_SEARCH_STEP_LIMIT) return false;
    const previousIndex = path[path.length - 1];
    const previous = previousIndex === undefined ? undefined : pool[previousIndex];
    for (let index = 0; index < pool.length; index++) {
      if (used[index]) continue;
      const candidate = pool[index];
      if (!candidate) continue;
      if (previous && Math.abs(candidate.score - previous.score) < gap) continue;
      used[index] = true;
      path.push(index);
      if (dfs()) return true;
      path.pop();
      used[index] = false;
      if (steps > GAP_SEARCH_STEP_LIMIT) return false;
    }
    return false;
  };

  if (!dfs()) return null;
  const chosen: Candidate[] = [];
  for (const index of path) {
    const candidate = pool[index];
    if (!candidate) return null;
    chosen.push(candidate);
  }
  return chosen;
}

/**
 * One daily set for a subreddit and UTC date.
 * Candidates are sorted by id before the seeded shuffle, so listing order does
 * not change the result. Posts that share a score are not both kept, because
 * a tie has no higher or lower answer.
 *
 * A minimum score gap of 0 keeps that original walk. A gap above 0 looks for a
 * sequence whose neighboring scores differ by at least the gap. If the
 * community cannot fill that sequence, the original selection is kept so the
 * day still has a real puzzle when one can be built without the gap.
 */
export function selectDailySet(input: SelectInput): SelectResult {
  const count = input.count ?? PUZZLE_LENGTH;
  const shuffled = shuffledEligible(input);
  const pool = uniqueScorePool(shuffled);
  const gap = scoreGap(input);
  if (gap <= 0) return takeDailyPosts(pool, count);

  const baseline = takeDailyPosts(pool, count);
  if (!baseline.ok) return baseline;

  const gapped = findGapSequence(pool, count, gap);
  if (!gapped) return baseline;
  return { ok: true, posts: gapped.map(toPost) };
}

export function postTitleForDate(date: string): string {
  return `Higher or Lower · ${date}`;
}

export function dateFromTitle(title: string): string | null {
  const match = /(\d{4}-\d{2}-\d{2})\s*$/.exec(title);
  const date = match?.[1];
  if (!date || !isUtcDate(date)) return null;
  return date;
}
