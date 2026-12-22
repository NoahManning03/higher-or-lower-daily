import { context, reddit, redis } from '@devvit/web/server';
import type { T3 } from '@devvit/shared-types/tid.js';
import { EntrypointHeight } from '@devvit/protos/json/reddit/devvit/post/v1/post.js';
import { parseJson, parseSavedPost, type SavedPost } from '../game/persist.ts';
import { postTitleForDate } from '../game/select.ts';
import { isPostId } from '../game/streak.ts';
import { RETENTION_SECONDS, utcDateString } from '../game/time.ts';
import { KEYS } from './keys.ts';
import { redditUrl } from './links.ts';
import { acquireLock, releaseLock } from './lock.ts';
import { loadPuzzle } from './puzzle.ts';
import { readSettings } from './settings.ts';

/** Keep this in sync with the post height in devvit.json. 512 is the SDK maximum. */
const INLINE_HEIGHT = 360;

export type CreateResult =
  | { ok: true; action: 'created'; url: string; pinned: boolean; pinFailed: boolean }
  | { ok: true; action: 'exists'; url: string; pinned: boolean }
  | { ok: true; action: 'skipped' }
  | { ok: false; reason: 'busy' | 'failed' };

function fallbackText(date: string): string {
  return [
    `Higher or Lower for ${date}.`,
    'Open this post in the Reddit app to play. You get one play, the same ten guesses as everyone else, and a score out of 10.',
    'The puzzle uses public post titles and scores from this community. The result you can copy does not include those titles.',
    'If this community does not yet have 11 eligible posts with different scores, the post offers a practice round with made-up sample posts. Practice does not count toward the daily score.',
  ].join('\n\n');
}

function postLink(url: string, permalink: string): string {
  if (url.startsWith('https://')) {
    const reddit = redditUrl(url);
    if (reddit) return reddit;
  }
  return redditUrl(permalink);
}

async function readSaved(date: string): Promise<SavedPost | null> {
  try {
    return parseSavedPost(parseJson(await redis.get(KEYS.post(date))));
  } catch (error) {
    console.error('Could not read the saved post', error instanceof Error ? error.message : 'unknown');
    return null;
  }
}

async function writeSaved(date: string, saved: SavedPost): Promise<void> {
  await redis.set(KEYS.post(date), JSON.stringify(saved), {
    expiration: new Date(Date.now() + RETENTION_SECONDS * 1000),
  });
}

async function stillLive(saved: SavedPost): Promise<boolean> {
  if (!isPostId(saved.id)) return false;
  try {
    const post = await reddit.getPostById(saved.id as T3);
    return !post.removed && !post.spam;
  } catch (error) {
    console.error('Could not open the saved post', error instanceof Error ? error.message : 'unknown');
    return false;
  }
}

export async function createDailyPost(source: 'menu' | 'schedule'): Promise<CreateResult> {
  const gameSettings = await readSettings();
  if (source === 'schedule' && !gameSettings.autoPost) return { ok: true, action: 'skipped' };

  const date = utcDateString(Date.now());
  const token = await acquireLock(KEYS.postLock(date), 2 * 60 * 1000);
  if (!token) return { ok: false, reason: 'busy' };

  try {
    const saved = await readSaved(date);
    if (saved && (await stillLive(saved))) {
      try {
        await loadPuzzle(date, Date.now(), gameSettings);
      } catch (error) {
        console.error('Could not prepare the puzzle', error instanceof Error ? error.message : 'unknown');
      }
      return { ok: true, action: 'exists', url: saved.url, pinned: false };
    }

    const post = await reddit.submitCustomPost({
      title: postTitleForDate(date),
      subredditName: context.subredditName,
      entry: 'default',
      sendreplies: false,
      // postData is capped at 2KB, so the post stores the date and Redis stores the puzzle.
      postData: { puzzleDate: date },
      textFallback: { text: fallbackText(date) },
      styles: {
        height: EntrypointHeight.REGULAR,
        heightPixels: INLINE_HEIGHT,
        backgroundColor: '#FFFFFFFF',
        backgroundColorDark: '#1A1A1BFF',
      },
    });

    const url = postLink(post.url, post.permalink);
    if (url) {
      try {
        await writeSaved(date, { id: post.id, url });
      } catch (error) {
        console.error('Could not remember the daily post', error instanceof Error ? error.message : 'unknown');
      }
    }

    let pinned = false;
    let pinFailed = false;
    if (gameSettings.sticky) {
      try {
        await post.sticky();
        pinned = true;
      } catch (error) {
        pinFailed = true;
        console.error('Could not pin the daily post', error instanceof Error ? error.message : 'unknown');
      }
    }

    try {
      await loadPuzzle(date, Date.now(), gameSettings);
    } catch (error) {
      console.error('Could not prepare the puzzle', error instanceof Error ? error.message : 'unknown');
    }

    return { ok: true, action: 'created', url, pinned, pinFailed };
  } catch (error) {
    console.error('Could not create the daily post', error instanceof Error ? error.message : 'unknown');
    return { ok: false, reason: 'failed' };
  } finally {
    await releaseLock(KEYS.postLock(date), token);
  }
}
