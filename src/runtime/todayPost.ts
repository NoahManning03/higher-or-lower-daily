import { context, reddit, redis } from '@devvit/web/server';
import type { T3 } from '@devvit/shared-types/tid.js';
import { parseJson, parseSavedPost } from '../game/persist.ts';
import { dateFromTitle, postTitleForDate } from '../game/select.ts';
import { isPostId } from '../game/streak.ts';
import { utcDateString } from '../game/time.ts';
import { KEYS } from './keys.ts';

export const TODAY_POST_READY = "Today's Higher or Lower post is ready.";
export const CHECK_COMMUNITY_FOR_TODAY = "Check the community for today's Higher or Lower post.";
/** Whole today-post check, including Redis and Reddit reads, must finish within this. */
export const TODAY_POST_CHECK_TIMEOUT_MS = 1000;
/** A live request that crosses midnight UTC should look up the new day's post. */
const LIVE_REQUEST_WINDOW_MS = 2 * 60 * 1000;

const APP_AUTHORS = ['higher-or-lower', 'sub-higher-lower'];

/**
 * UTC date to use for the today-post pointer. A live request uses the wall
 * clock so a lookup that finishes after midnight does not keep yesterday.
 * Tests that pass an older `nowMs` keep that request date.
 */
export function todayAtResponse(requestNowMs: number, wallNowMs = Date.now()): string {
  const requestDay = utcDateString(requestNowMs);
  if (wallNowMs >= requestNowMs && wallNowMs - requestNowMs <= LIVE_REQUEST_WINDOW_MS) {
    return utcDateString(wallNowMs);
  }
  return requestDay;
}

/**
 * URL of today's Higher or Lower post in this community, or empty when none
 * can be verified. Does not create a post and does not read today's puzzle.
 * A timeout, a failed read, or a post that fails the checks returns empty.
 */
export async function verifiedTodayPostUrl(today: string): Promise<string> {
  return withTimeout(lookupTodayPost(today), TODAY_POST_CHECK_TIMEOUT_MS);
}

export function closedPostNote(todayPostUrl: string): string {
  return todayPostUrl ? TODAY_POST_READY : CHECK_COMMUNITY_FOR_TODAY;
}

/**
 * Resolve with the lookup, or with empty if it takes too long.
 * The timer is always cleared so a finished request is not kept open.
 */
function withTimeout(work: Promise<string>, ms: number): Promise<string> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve('');
    }, ms);
    work.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve('');
      },
    );
  });
}

async function lookupTodayPost(today: string): Promise<string> {
  const community = communityName(context.subredditName);
  if (!community) return '';
  try {
    const saved = parseSavedPost(parseJson(await redis.get(KEYS.post(today))));
    if (!saved || !isPostId(saved.id)) return '';
    const post = await reddit.getPostById(saved.id as T3);
    if (post.id !== saved.id) return '';
    if (!isLivePost(post)) return '';
    if (!sameCommunity(post.subredditName, community)) return '';
    if (!sameAppAuthor(post.authorName)) return '';
    if (!sameAppPost(post.title, today)) return '';
    if (!(await sameAppPostData(post, today))) return '';
    return permalinkUrl(post.permalink, community, post.id);
  } catch (error) {
    console.error('Could not check today\'s post', error instanceof Error ? error.message : 'unknown');
    return '';
  }
}

function communityName(value: string | undefined): string {
  return (value ?? '').trim().replace(/^r\//i, '');
}

function sameCommunity(postSubreddit: string, current: string): boolean {
  return communityName(postSubreddit).toLowerCase() === current.toLowerCase();
}

function isLivePost(post: {
  removed?: boolean;
  spam?: boolean;
  removedByCategory?: string | undefined;
  authorName?: string | undefined;
}): boolean {
  if (post.removed || post.spam) return false;
  if (typeof post.removedByCategory === 'string' && post.removedByCategory.trim() !== '') return false;
  const author = post.authorName?.trim() ?? '';
  if (!author) return false;
  const lowered = author.toLowerCase();
  return lowered !== '[deleted]' && lowered !== 'deleted';
}

/** Custom daily posts are submitted as this app's account. */
function sameAppAuthor(authorName: string | undefined): boolean {
  const author = authorName?.trim().toLowerCase() ?? '';
  if (!author) return false;
  const allowed = new Set(
    [context.appName, context.appSlug, ...APP_AUTHORS].map((name) => name?.trim().toLowerCase() ?? '').filter(Boolean),
  );
  return allowed.has(author);
}

/** This app titles each daily post `Higher or Lower · YYYY-MM-DD`. */
function sameAppPost(title: string, today: string): boolean {
  return title.trim() === postTitleForDate(today) && dateFromTitle(title) === today;
}

async function sameAppPostData(
  post: { getPostData?: () => Promise<unknown> },
  today: string,
): Promise<boolean> {
  if (typeof post.getPostData !== 'function') return false;
  const data = await post.getPostData();
  if (!data || typeof data !== 'object') return false;
  return (data as { puzzleDate?: unknown }).puzzleDate === today;
}

/**
 * Build the link only from the fetched post's permalink. The saved Redis URL
 * is never used. The path must name this exact community and this post id.
 */
function permalinkUrl(permalink: string, community: string, postId: string): string {
  if (!permalink.startsWith('/') || permalink.startsWith('//')) return '';
  let decoded = permalink;
  try {
    decoded = decodeURIComponent(permalink);
  } catch {
    return '';
  }
  if (hasUnsafePath(permalink) || hasUnsafePath(decoded)) return '';
  let parsed: URL;
  try {
    parsed = new URL(permalink, 'https://www.reddit.com');
  } catch {
    return '';
  }
  if (parsed.origin !== 'https://www.reddit.com') return '';
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 4) return '';
  if (segments[0] !== 'r' || segments[2] !== 'comments') return '';
  if ((segments[1] ?? '').toLowerCase() !== community.toLowerCase()) return '';
  const expectedId = postId.replace(/^t3_/, '').toLowerCase();
  if ((segments[3] ?? '').toLowerCase() !== expectedId) return '';
  if (segments.some((segment) => segment === '.' || segment === '..' || segment.includes('..'))) return '';
  const path = parsed.pathname.endsWith('/') ? parsed.pathname : `${parsed.pathname}/`;
  return `https://www.reddit.com${path}`;
}

function hasUnsafePath(value: string): boolean {
  return value.includes('..') || value.includes('\\') || value.includes('\0') || /%2e/i.test(value);
}
