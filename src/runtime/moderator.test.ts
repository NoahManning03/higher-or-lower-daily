import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';

/**
 * Moderator checks against a fake Reddit client. Nothing touches the network.
 */

const context: { subredditName?: string; userId?: string } = {
  subredditName: 'ExampleSub',
  userId: 't2_modxx',
};

const NAMES: Record<string, string> = {
  t2_alice1: 'alice',
  t2_modxx: 'moderator',
  t2_other: 'othermod',
};

/** Usernames that moderate each subreddit. */
const MODS: Record<string, string[]> = {
  ExampleSub: ['moderator'],
  OtherSub: ['othermod'],
};

let listingFails = false;
let hangListing = false;
let hangUsername = false;
const requested: { subredditName: string; username: string | undefined }[] = [];

function hang<T>(): Promise<T> {
  return new Promise(() => {});
}

const reddit = {
  async getCurrentUsername(): Promise<string | undefined> {
    if (hangUsername) return hang();
    const id = context.userId;
    return id ? NAMES[id] : undefined;
  },
  async getUserById(id: string): Promise<{ username: string } | undefined> {
    const name = NAMES[id];
    return name ? { username: name } : undefined;
  },
  getModerators(options: { subredditName: string; username?: string }) {
    requested.push({ subredditName: options.subredditName, username: options.username });
    return {
      async get(): Promise<{ username: string }[]> {
        if (hangListing) return hang();
        if (listingFails) throw new Error('moderators down');
        const names = MODS[options.subredditName] ?? [];
        const wanted = options.username?.trim().toLowerCase();
        return names
          .filter((name) => !wanted || name.toLowerCase() === wanted)
          .map((username) => ({ username }));
      },
    };
  },
};

let currentUserModeratesThisSubreddit: () => Promise<boolean>;
let resetModeratorCache: () => void;

before(async () => {
  mock.module('@devvit/web/server', {
    namedExports: { context, reddit },
  });
  const moderator = await import('./moderator.ts');
  currentUserModeratesThisSubreddit = moderator.currentUserModeratesThisSubreddit;
  resetModeratorCache = moderator.resetModeratorCache;
});

beforeEach(() => {
  listingFails = false;
  hangListing = false;
  hangUsername = false;
  requested.length = 0;
  context.subredditName = 'ExampleSub';
  context.userId = 't2_modxx';
  resetModeratorCache();
});

describe('currentUserModeratesThisSubreddit', () => {
  it('accepts a moderator of the current subreddit', async () => {
    assert.equal(await currentUserModeratesThisSubreddit(), true);
    assert.deepEqual(requested, [{ subredditName: 'ExampleSub', username: 'moderator' }]);
  });

  it('rejects an ordinary player of the current subreddit', async () => {
    context.userId = 't2_alice1';
    resetModeratorCache();
    assert.equal(await currentUserModeratesThisSubreddit(), false);
  });

  it('rejects a moderator of a different subreddit', async () => {
    context.userId = 't2_other';
    resetModeratorCache();
    assert.equal(await currentUserModeratesThisSubreddit(), false);
    assert.equal(requested[0]?.subredditName, 'ExampleSub');
    assert.equal(requested[0]?.username, 'othermod');
  });

  it('treats a failed moderator listing as not a moderator', async () => {
    listingFails = true;
    assert.equal(await currentUserModeratesThisSubreddit(), false);
  });

  it('reuses one listing for the same user and subreddit in a request', async () => {
    assert.equal(await currentUserModeratesThisSubreddit(), true);
    assert.equal(await currentUserModeratesThisSubreddit(), true);
    assert.equal(requested.length, 1);
  });

  it('treats a hung moderator listing as not a moderator', async () => {
    hangListing = true;
    const started = Date.now();
    assert.equal(await currentUserModeratesThisSubreddit(), false);
    const elapsed = Date.now() - started;
    assert.equal(elapsed >= 900, true);
    assert.equal(elapsed < 2000, true);
  });

  it('treats a hung username lookup as not a moderator', async () => {
    hangUsername = true;
    const started = Date.now();
    assert.equal(await currentUserModeratesThisSubreddit(), false);
    const elapsed = Date.now() - started;
    assert.equal(elapsed >= 900, true);
    assert.equal(elapsed < 2000, true);
    assert.equal(requested.length, 0);
  });
});
