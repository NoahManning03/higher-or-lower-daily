import { context, reddit, redis } from '@devvit/web/server';
import type { T3 } from '@devvit/shared-types/tid.js';
import { parseJson, parseSavedPost } from '../game/persist.ts';
import { dateFromTitle, postTitleForDate } from '../game/select.ts';
import { isPostId } from '../game/streak.ts';
import { KEYS } from './keys.ts';
import { redditUrl } from './links.ts';

export const TODAY_POST_READY = "Today's Higher or Lower post is ready.";
export const CHECK_COMMUNITY_FOR_TODAY = "Check the community for today's Higher or Lower post.";

/**
 * URL of today's Higher or Lower post in this community, or empty when none
 * can be verified. Does not create a post and does not read today's puzzle.
 */
export async function verifiedTodayPostUrl(today: string): Promise<string> {
  const community = context.subredditName?.trim() ?? '';
  if (!community) return '';
  try {
    const saved = parseSavedPost(parseJson(await redis.get(KEYS.post(today))));
    if (!saved || !isPostId(saved.id)) return '';
    const post = await reddit.getPostById(saved.id as T3);
    if (post.removed || post.spam) return '';
    if (!sameCommunity(post.subredditName, community)) return '';
    if (!sameAppPost(post.title, today)) return '';
    if (!(await sameAppPostData(post, today))) return '';
    return postUrl(saved.url, post.permalink, community);
  } catch (error) {
    console.error('Could not check today\'s post', error instanceof Error ? error.message : 'unknown');
    return '';
  }
}

export function closedPostNote(todayPostUrl: string): string {
  return todayPostUrl ? TODAY_POST_READY : CHECK_COMMUNITY_FOR_TODAY;
}

function sameCommunity(postSubreddit: string, current: string): boolean {
  return postSubreddit.trim().replace(/^r\//i, '').toLowerCase() === current.replace(/^r\//i, '').toLowerCase();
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

function postUrl(savedUrl: string, permalink: string, community: string): string {
  const fromSaved = redditUrl(savedUrl);
  const fromPermalink = redditUrl(permalink);
  const url = fromSaved || fromPermalink;
  if (!url) return '';
  const path = `/${community.replace(/^r\//i, '')}/`.toLowerCase();
  return url.toLowerCase().includes(path) ? url : '';
}
