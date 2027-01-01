import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';

/**
 * Today's-post lookup against fake Redis and Reddit. Nothing touches the network.
 */

type Saved = { id: string; url: string };

const context: { subredditName?: string; appName?: string; appSlug?: string } = {
  subredditName: 'ExampleSub',
  appName: 'sub-higher-lower',
  appSlug: 'sub-higher-lower',
};
const store = new Map<string, string>();
let hangRedis = false;
let hangPostRead = false;
let hangPostData = false;
let post: {
  id: string;
  title: string;
  subredditName: string;
  permalink: string;
  authorName: string;
  removed: boolean;
  spam: boolean;
  removedByCategory: string | undefined;
  postData: unknown;
} | null = null;
let readFails = false;
let returnedId: string | null = null;

function hang<T>(): Promise<T> {
  return new Promise(() => {});
}

const redis = {
  async get(key: string): Promise<string | undefined> {
    if (hangRedis) return hang();
    return store.get(key);
  },
};

const reddit = {
  async getPostById(id: string) {
    if (hangPostRead) return hang();
    if (readFails) throw new Error('post read down');
    if (!post || id !== 't3_today1') throw new Error('missing post');
    return {
      id: returnedId ?? post.id,
      title: post.title,
      subredditName: post.subredditName,
      permalink: post.permalink,
      authorName: post.authorName,
      removed: post.removed,
      spam: post.spam,
      removedByCategory: post.removedByCategory,
      async getPostData() {
        if (hangPostData) return hang();
        return post?.postData;
      },
    };
  },
};

let verifiedTodayPostUrl: (today: string) => Promise<string>;
let todayAtResponse: (requestNowMs: number, wallNowMs?: number) => string;

before(async () => {
  mock.module('@devvit/web/server', {
    namedExports: { context, reddit, redis },
  });
  const todayPost = await import('./todayPost.ts');
  verifiedTodayPostUrl = todayPost.verifiedTodayPostUrl;
  todayAtResponse = todayPost.todayAtResponse;
});

function save(saved: Saved): void {
  store.set('post:2026-12-10', JSON.stringify(saved));
}

beforeEach(() => {
  store.clear();
  readFails = false;
  returnedId = null;
  hangRedis = false;
  hangPostRead = false;
  hangPostData = false;
  context.subredditName = 'ExampleSub';
  context.appName = 'sub-higher-lower';
  context.appSlug = 'sub-higher-lower';
  post = {
    id: 't3_today1',
    title: 'Higher or Lower · 2026-12-10',
    subredditName: 'ExampleSub',
    permalink: '/r/ExampleSub/comments/today1/higher_or_lower/',
    authorName: 'sub-higher-lower',
    removed: false,
    spam: false,
    removedByCategory: undefined,
    postData: { puzzleDate: '2026-12-10' },
  };
  save({ id: 't3_today1', url: 'https://www.reddit.com/r/ExampleSub/comments/today1/higher_or_lower/' });
});

describe('verifiedTodayPostUrl', () => {
  it('returns the fetched permalink when the post belongs to this app and community', async () => {
    assert.equal(
      await verifiedTodayPostUrl('2026-12-10'),
      'https://www.reddit.com/r/ExampleSub/comments/today1/higher_or_lower/',
    );
  });

  it('ignores the saved Redis URL and uses the fetched permalink', async () => {
    save({
      id: 't3_today1',
      url: 'https://www.reddit.com/r/OtherSub/comments/evil1/not_this_post/',
    });
    assert.equal(
      await verifiedTodayPostUrl('2026-12-10'),
      'https://www.reddit.com/r/ExampleSub/comments/today1/higher_or_lower/',
    );
  });

  it('rejects a post from another community', async () => {
    if (post) post.subredditName = 'OtherSub';
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
  });

  it('rejects a permalink whose slug only contains this community name', async () => {
    if (post) post.permalink = '/r/OtherSub/comments/today1/examplesub/';
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
  });

  it('rejects a permalink with parent segments or another community path', async () => {
    if (post) post.permalink = '/r/ExampleSub/comments/today1/../../OtherSub/comments/evil1/';
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
    if (post) post.permalink = '/r/OtherSub/comments/today1/higher_or_lower/';
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
  });

  it('rejects a fetched post whose id does not match the saved pointer', async () => {
    returnedId = 't3_other1';
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
  });

  it('rejects a post that is not this app\'s daily post', async () => {
    if (post) {
      post.title = 'A different post · 2026-12-10';
      post.postData = { puzzleDate: '2026-12-10' };
    }
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
  });

  it('rejects a custom post whose stored date is not today', async () => {
    if (post) post.postData = { puzzleDate: '2026-12-09' };
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
  });

  it('rejects a deleted, removed, or authorless post', async () => {
    if (post) post.removedByCategory = 'deleted';
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
    if (post) {
      post.removedByCategory = 'moderator';
    }
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
    if (post) {
      post.removedByCategory = undefined;
      post.authorName = '[deleted]';
    }
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
    if (post) post.authorName = '';
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
  });

  it('rejects a post whose author is not this app', async () => {
    if (post) post.authorName = 'someone';
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
    if (post) post.authorName = 'higher-or-lower';
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
  });

  it('returns empty when today has no saved post or the read fails', async () => {
    store.clear();
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
    save({ id: 't3_today1', url: 'https://www.reddit.com/r/ExampleSub/comments/today1/higher_or_lower/' });
    readFails = true;
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
  });

  it('returns empty quickly when Redis, the post read, or post data never resolves', async () => {
    for (const hang of ['redis', 'post', 'data'] as const) {
      hangRedis = hang === 'redis';
      hangPostRead = hang === 'post';
      hangPostData = hang === 'data';
      const started = Date.now();
      assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
      const elapsed = Date.now() - started;
      assert.equal(elapsed >= 900, true);
      assert.equal(elapsed < 2000, true);
    }
  });
});

describe('todayAtResponse', () => {
  it('uses the new UTC day when a live request finishes after midnight', () => {
    const beforeMidnight = Date.UTC(2026, 11, 10, 23, 59, 59, 500);
    const afterMidnight = Date.UTC(2026, 11, 11, 0, 0, 0, 200);
    assert.equal(todayAtResponse(beforeMidnight, afterMidnight), '2026-12-11');
    assert.equal(todayAtResponse(beforeMidnight, beforeMidnight), '2026-12-10');
  });

  it('keeps an older test clock instead of the wall clock', () => {
    const request = Date.UTC(2026, 11, 10, 15, 0, 0);
    const wall = Date.UTC(2027, 0, 1, 15, 0, 0);
    assert.equal(todayAtResponse(request, wall), '2026-12-10');
  });
});
