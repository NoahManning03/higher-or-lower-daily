import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEYS } from './keys.ts';

/**
 * The install welcome, against an in-memory Redis and a fake modmail client.
 * Nothing touches the network, Reddit, or a real subreddit.
 */

type Stored = { value: string; expiresAt: number | null };

class FakeRedis {
  kv = new Map<string, Stored>();

  private live(key: string): Stored | undefined {
    const entry = this.kv.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.kv.delete(key);
      return undefined;
    }
    return entry;
  }

  async get(key: string): Promise<string | undefined> {
    return this.live(key)?.value;
  }

  async set(key: string, value: string, options?: { nx?: boolean; expiration?: Date }): Promise<string> {
    if (options?.nx && this.live(key)) return '';
    this.kv.set(key, { value, expiresAt: options?.expiration ? options.expiration.getTime() : null });
    return 'OK';
  }

  async del(...keys: string[]): Promise<void> {
    for (const key of keys) this.kv.delete(key);
  }

  reset(): void {
    this.kv.clear();
  }
}

type WelcomeCall = { subject: string; bodyMarkdown: string; subredditId: string };

const redis = new FakeRedis();
const context: { subredditId?: string } = { subredditId: 't5_example' };
const calls: WelcomeCall[] = [];
let sendError: Error | null = null;

const reddit = {
  modMail: {
    async createModDiscussionConversation(params: WelcomeCall): Promise<string> {
      if (sendError) throw sendError;
      calls.push(params);
      return 'modmail_1';
    },
  },
};

const errorLog = mock.method(console, 'error', () => {});

let sendInstallWelcome: () => Promise<void>;
let WELCOME_SUBJECT: string;
let WELCOME_BODY: string;

before(async () => {
  mock.module('@devvit/web/server', {
    namedExports: { context, reddit, redis },
  });
  const welcome = await import('./welcome.ts');
  sendInstallWelcome = welcome.sendInstallWelcome;
  WELCOME_SUBJECT = welcome.WELCOME_SUBJECT;
  WELCOME_BODY = welcome.WELCOME_BODY;
});

after(() => {
  errorLog.mock.restore();
});

beforeEach(() => {
  redis.reset();
  calls.length = 0;
  sendError = null;
  context.subredditId = 't5_example';
  errorLog.mock.resetCalls();
});

function devvitConfig(): {
  menu: { items: { label: string; location: string; forUserType: string }[] };
  settings: { subreddit: { autoPost: { label: string; defaultValue: boolean } } };
} {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
  return JSON.parse(readFileSync(join(root, 'devvit.json'), 'utf8'));
}

describe('install welcome', () => {
  it('uses the menu label and the auto-post setting, and says nothing is posted yet', () => {
    const config = devvitConfig();
    const menu = config.menu.items[0];
    assert.ok(menu);
    assert.equal(menu.location, 'subreddit');
    assert.equal(menu.forUserType, 'moderator');
    assert.equal(config.settings.subreddit.autoPost.defaultValue, false);

    assert.equal(WELCOME_SUBJECT, 'Higher or Lower is installed');
    assert.equal(
      WELCOME_BODY,
      [
        "Thanks for installing Higher or Lower, a daily game built from this community's own top posts. Everyone plays the same ten guesses and gets a score out of 10.",
        `To start: open the community menu and choose **${menu.label}**. Running it again opens the post that is already up.`,
        `To have it post every day on its own, turn on **${config.settings.subreddit.autoPost.label}** in the app's install settings. It is off by default.`,
        'The game works with the default settings. Nothing is posted to the community until you create a post or turn on auto-post.',
      ].join('\n\n'),
    );
  });

  it('sends one Mod Discussion and records it so a second call does not send again', async () => {
    await sendInstallWelcome();
    await sendInstallWelcome();

    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      subject: WELCOME_SUBJECT,
      bodyMarkdown: WELCOME_BODY,
      subredditId: 't5_example',
    });
    assert.equal(await redis.get(KEYS.welcomeSent), 'sent');
    assert.equal(redis.kv.get(KEYS.welcomeSent)?.expiresAt, null);
    assert.equal(await redis.get(KEYS.welcomeLock), undefined);
    assert.equal(errorLog.mock.calls.length, 0);
  });

  it('does nothing when the welcome was already sent', async () => {
    await redis.set(KEYS.welcomeSent, 'sent');
    await sendInstallWelcome();
    assert.equal(calls.length, 0);
  });

  it('does not send while another install still holds the lock', async () => {
    await redis.set(KEYS.welcomeLock, 'someone-else', { expiration: new Date(Date.now() + 60_000) });
    await sendInstallWelcome();
    assert.equal(calls.length, 0);
    assert.equal(await redis.get(KEYS.welcomeSent), undefined);
  });

  it('sends once when two installs run together', async () => {
    await Promise.all([sendInstallWelcome(), sendInstallWelcome()]);
    assert.equal(calls.length, 1);
    assert.equal(await redis.get(KEYS.welcomeSent), 'sent');
  });

  it('logs a modmail failure, leaves the welcome unsent, and still resolves', async () => {
    sendError = new Error('modmail down');
    await sendInstallWelcome();
    assert.equal(calls.length, 0);
    assert.equal(await redis.get(KEYS.welcomeSent), undefined);
    assert.equal(await redis.get(KEYS.welcomeLock), undefined);
    assert.equal(errorLog.mock.calls.length, 1);
    assert.equal(errorLog.mock.calls[0]?.arguments[0], 'Welcome modmail failed');
    assert.equal(errorLog.mock.calls[0]?.arguments[1], 'modmail down');

    sendError = null;
    await sendInstallWelcome();
    assert.equal(calls.length, 1);
  });

  it('skips the send when the subreddit id is missing and does not mark it sent', async () => {
    context.subredditId = '';
    await sendInstallWelcome();
    assert.equal(calls.length, 0);
    assert.equal(await redis.get(KEYS.welcomeSent), undefined);
    assert.equal(errorLog.mock.calls[0]?.arguments[0], 'Welcome modmail skipped');
  });
});
