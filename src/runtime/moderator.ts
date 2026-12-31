import { context, reddit } from '@devvit/web/server';
import type { T2 } from '@devvit/shared-types/tid.js';
import { isUserId } from '../game/streak.ts';

type Cache = { key: string; result: Promise<boolean> };

let cache: Cache | null = null;

/** Drop the per-request moderator cache. Call at the start of each play request. */
export function resetModeratorCache(): void {
  cache = null;
}

/**
 * True only when the signed-in user moderates the current subreddit.
 * A missing user, a missing name, or a failed Reddit read counts as not a moderator.
 */
export function currentUserModeratesThisSubreddit(): Promise<boolean> {
  const subredditName = context.subredditName?.trim() ?? '';
  const userId = isUserId(context.userId) ? context.userId : '';
  const key = `${subredditName}\n${userId}`;
  if (cache?.key === key) return cache.result;
  const result = lookup(subredditName, userId);
  cache = { key, result };
  return result;
}

async function lookup(subredditName: string, userId: string): Promise<boolean> {
  if (!subredditName || !userId) return false;
  try {
    const username = await currentUsername(userId);
    if (!username) return false;
    const moderators = await reddit.getModerators({ subredditName, username, limit: 1 }).get(1);
    return moderators.some((moderator) => moderator.username.trim().toLowerCase() === username.toLowerCase());
  } catch (error) {
    console.error('Could not check moderators', error instanceof Error ? error.message : 'unknown');
    return false;
  }
}

async function currentUsername(userId: string): Promise<string> {
  const current = (await reddit.getCurrentUsername())?.trim() ?? '';
  if (current) return current;
  const user = await reddit.getUserById(userId as T2);
  return user?.username.trim() ?? '';
}
