import { context, reddit, redis } from '@devvit/web/server';
import { isT5, type T5 } from '@devvit/shared-types/tid.js';
import { KEYS } from './keys.ts';
import { acquireLock, releaseLock } from './lock.ts';

export const WELCOME_SUBJECT = 'Higher or Lower is installed';

export const WELCOME_BODY = [
  "Thanks for installing Higher or Lower, a daily game built from this community's own top posts. Everyone plays the same ten guesses and gets a score out of 10.",
  "To start: open the community menu and choose **Create today's Higher or Lower post**. Running it again opens the post that is already up.",
  "To have it post every day on its own, turn on **Post a daily Higher or Lower automatically** in the app's install settings. It is off by default.",
  'The game works with the default settings. Nothing is posted to the community until you create a post or turn on auto-post.',
].join('\n\n');

const SENT = 'sent';

/**
 * Covers one modmail call. Released when the attempt finishes. If the process
 * dies while holding it, a later install trigger can try again after this.
 */
const WELCOME_LOCK_MS = 10 * 60 * 1000;

/**
 * One mods-only Mod Discussion on first install.
 * The install trigger may call this again; the Redis flag blocks a second send.
 * A modmail failure is logged and swallowed so install and the daily schedule still succeed.
 */
export async function sendInstallWelcome(): Promise<void> {
  let token: string | null = null;
  try {
    if ((await redis.get(KEYS.welcomeSent)) === SENT) return;

    token = await acquireLock(KEYS.welcomeLock, WELCOME_LOCK_MS);
    if (!token) return;

    if ((await redis.get(KEYS.welcomeSent)) === SENT) return;

    const subredditId = installSubredditId();
    if (!subredditId) {
      console.error('Welcome modmail skipped', 'no subreddit id');
      return;
    }

    await reddit.modMail.createModDiscussionConversation({
      subject: WELCOME_SUBJECT,
      bodyMarkdown: WELCOME_BODY,
      subredditId,
    });
    await redis.set(KEYS.welcomeSent, SENT);
    console.log('Welcome sent to Mod Discussions');
  } catch (error) {
    console.error('Welcome modmail failed', error instanceof Error ? error.message : 'unknown');
  } finally {
    if (token) await releaseLock(KEYS.welcomeLock, token);
  }
}

/** `context.subredditId` is a `t5_` id. Widen before the check so a missing value is handled. */
function installSubredditId(): T5 | null {
  const id: string = context.subredditId;
  return isT5(id) ? id : null;
}
