import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';

/**
 * Today's-post lookup against fake Redis and Reddit. Nothing touches the network.
 */

type Saved = { id: string; url: string };

const context: { subredditName?: string } = { subredditName: 'ExampleSub' };
const store = new Map<string, string>();
let post: {
  title: string;
  subredditName: string;
  permalink: string;
  removed: boolean;
  spam: boolean;
  postData: unknown;
} | null = null;
let readFails = false;

const redis = {
  async get(key: string): Promise<string | undefined> {
    return store.get(key);
  },
};

const reddit = {
  async getPostById(id: string) {
    if (readFails) throw new Error('post read down');
    if (!post || id !== 't3_today1') throw new Error('missing post');
    return {
      title: post.title,
      subredditName: post.subredditName,
      permalink: post.permalink,
      removed: post.removed,
      spam: post.spam,
      async getPostData() {
        return post?.postData;
      },
    };
  },
};

let verifiedTodayPostUrl: (today: string) => Promise<string>;

before(async () => {
  mock.module('@devvit/web/server', {
    namedExports: { context, reddit, redis },
  });
  verifiedTodayPostUrl = (await import('./todayPost.ts')).verifiedTodayPostUrl;
});

function save(saved: Saved): void {
  store.set('post:2026-12-10', JSON.stringify(saved));
}

beforeEach(() => {
  store.clear();
  readFails = false;
  context.subredditName = 'ExampleSub';
  post = {
    title: 'Higher or Lower · 2026-12-10',
    subredditName: 'ExampleSub',
    permalink: '/r/ExampleSub/comments/today1/higher_or_lower/',
    removed: false,
    spam: false,
    postData: { puzzleDate: '2026-12-10' },
  };
  save({ id: 't3_today1', url: 'https://www.reddit.com/r/ExampleSub/comments/today1/higher_or_lower/' });
});

describe('verifiedTodayPostUrl', () => {
  it('returns the saved URL when the post belongs to this app and community', async () => {
    assert.equal(
      await verifiedTodayPostUrl('2026-12-10'),
      'https://www.reddit.com/r/ExampleSub/comments/today1/higher_or_lower/',
    );
  });

  it('rejects a post from another community', async () => {
    if (post) post.subredditName = 'OtherSub';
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

  it('returns empty when today has no saved post or the read fails', async () => {
    store.clear();
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
    save({ id: 't3_today1', url: 'https://www.reddit.com/r/ExampleSub/comments/today1/higher_or_lower/' });
    readFails = true;
    assert.equal(await verifiedTodayPostUrl('2026-12-10'), '');
  });
});
