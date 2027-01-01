import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';
import { PRACTICE_POSTS } from '../game/practice.ts';
import type { Guess } from '../game/score.ts';
import type { Puzzle } from '../game/select.ts';
import type { GameView } from '../game/view.ts';

/**
 * End-to-end-ish gameplay test.
 *
 * `/api/state` calls `currentView` and `/api/guess` calls `guessView`. Both run
 * here against an in-memory Redis and a fake Reddit client that serves a fixed
 * set of posts. Nothing touches the network, Reddit, or a real subreddit.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY1 = Date.UTC(2026, 11, 9, 15, 0, 0);
const DAY2 = DAY1 + DAY_MS;
const DAY4 = DAY1 + 3 * DAY_MS;

type FakePost = {
  id: string;
  title: string;
  score: number;
  permalink: string;
  createdAt: Date;
  nsfw: boolean;
  removed: boolean;
  spam: boolean;
  quarantined: boolean;
  spoiler: boolean;
  authorName: string;
  flair: { text: string } | undefined;
  thumbnail: { url: string } | undefined;
};

function fakePost(id: string, score: number, ageDays: number, overrides: Partial<FakePost> = {}): FakePost {
  return {
    id: `t3_${id}`,
    title: `Post ${id}`,
    score,
    permalink: `/r/ExampleSub/comments/${id}/post_${id}/`,
    createdAt: new Date(DAY1 - ageDays * DAY_MS),
    nsfw: false,
    removed: false,
    spam: false,
    quarantined: false,
    spoiler: false,
    authorName: 'someone',
    flair: undefined,
    thumbnail: { url: `https://i.redd.it/${id}.png` },
    ...overrides,
  };
}

/** 15 SFW posts with distinct scores, plus decoys the game must skip. */
function communityPosts(): FakePost[] {
  const posts: FakePost[] = [];
  for (let index = 0; index < 15; index++) {
    posts.push(fakePost(`p${String(index).padStart(2, '0')}`, (index + 1) * 37, 2 + index));
  }
  posts.push(fakePost('nsfw', 5000, 1, { nsfw: true }));
  posts.push(fakePost('gone', 5001, 1, { removed: true }));
  posts.push(fakePost('tie', 37, 3));
  return posts;
}

type Stored = { value: string; expiresAt: number | null };

class FakeRedis {
  kv = new Map<string, Stored>();
  zsets = new Map<string, Map<string, number>>();
  failReads = false;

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
    if (this.failReads) throw new Error('redis down');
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

  async expire(): Promise<void> {}

  async zAdd(key: string, ...members: { member: string; score: number }[]): Promise<number> {
    const set = this.zsets.get(key) ?? new Map<string, number>();
    this.zsets.set(key, set);
    for (const entry of members) set.set(entry.member, entry.score);
    return members.length;
  }

  async zScore(key: string, member: string): Promise<number | undefined> {
    return this.zsets.get(key)?.get(member);
  }

  private sorted(key: string): { member: string; score: number }[] {
    const set = this.zsets.get(key) ?? new Map<string, number>();
    return [...set.entries()]
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => a.score - b.score || a.member.localeCompare(b.member));
  }

  async zRange(key: string, start: number, stop: number, options?: { reverse?: boolean }): Promise<{ member: string; score: number }[]> {
    const rows = this.sorted(key);
    if (options?.reverse) rows.reverse();
    return rows.slice(start, stop + 1);
  }

  async zRank(key: string, member: string): Promise<number | undefined> {
    const index = this.sorted(key).findIndex((row) => row.member === member);
    return index === -1 ? undefined : index;
  }

  async zCard(key: string): Promise<number> {
    return this.zsets.get(key)?.size ?? 0;
  }

  reset(): void {
    this.kv.clear();
    this.zsets.clear();
    this.failReads = false;
  }
}

const redis = new FakeRedis();
const context: Record<string, unknown> = {
  subredditName: 'ExampleSub',
  userId: undefined,
  appName: 'sub-higher-lower',
  appSlug: 'sub-higher-lower',
  postId: undefined,
  postData: undefined,
};
const settingValues: Record<string, unknown> = {};
let community: FakePost[] = [];
const timeframesRequested: string[] = [];
let listingFails = false;
let postReadFails = false;

type DailyPost = {
  id: string;
  title: string;
  subredditName: string;
  permalink: string;
  authorName: string;
  removed: boolean;
  spam: boolean;
  removedByCategory: string | undefined;
  postData: unknown;
};

let hangTodayPostRead = false;

const dailyPosts = new Map<string, DailyPost>();

const NAMES: Record<string, string> = {
  t2_alice1: 'alice',
  t2_bob22: 'bob',
  t2_carol3: 'carol',
  t2_modxx: 'moderator',
  t2_other: 'othermod',
};

/** Moderators of each subreddit. othermod mods OtherSub only. */
const MODS: Record<string, string[]> = {
  ExampleSub: ['moderator'],
  OtherSub: ['othermod'],
};
let moderatorListingFails = false;
let hangModeratorListing = false;
let hangUsernameLookup = false;
const moderatorRequests: { subredditName: string; username: string | undefined }[] = [];

function hang<T>(): Promise<T> {
  return new Promise(() => {});
}

const reddit = {
  getTopPosts(options: { timeframe: string }) {
    timeframesRequested.push(options.timeframe);
    return {
      async get(): Promise<FakePost[]> {
        if (listingFails) throw new Error('listing down');
        const limitDays = options.timeframe === 'month' ? 31 : options.timeframe === 'year' ? 366 : Number.POSITIVE_INFINITY;
        return community.filter((post) => DAY1 - post.createdAt.getTime() <= limitDays * DAY_MS);
      },
    };
  },
  async getPostById(id: string) {
    if (hangTodayPostRead) return hang();
    if (postReadFails) throw new Error('post read down');
    const daily = dailyPosts.get(id);
    if (!daily) throw new Error('not used');
    return {
      id: daily.id,
      title: daily.title,
      subredditName: daily.subredditName,
      permalink: daily.permalink,
      authorName: daily.authorName,
      removed: daily.removed,
      spam: daily.spam,
      removedByCategory: daily.removedByCategory,
      async getPostData() {
        return daily.postData;
      },
    };
  },
  async getUserById(id: string): Promise<{ username: string } | undefined> {
    const name = NAMES[id];
    return name ? { username: name } : undefined;
  },
  async getCurrentUsername(): Promise<string | undefined> {
    if (hangUsernameLookup) return hang();
    const id = context['userId'];
    return typeof id === 'string' ? NAMES[id] : undefined;
  },
  getModerators(options: { subredditName: string; username?: string }) {
    moderatorRequests.push({ subredditName: options.subredditName, username: options.username });
    return {
      async get(): Promise<{ username: string }[]> {
        if (hangModeratorListing) return hang();
        if (moderatorListingFails) throw new Error('moderators down');
        const names = MODS[options.subredditName] ?? [];
        const wanted = options.username?.trim().toLowerCase();
        return names
          .filter((name) => !wanted || name.toLowerCase() === wanted)
          .map((username) => ({ username }));
      },
    };
  },
};

const settings = {
  async get(name: string): Promise<unknown> {
    return settingValues[name];
  },
};

let currentView: (nowMs: number, options?: { checkModerators?: boolean }) => Promise<GameView>;
let guessView: (guess: Guess, nowMs: number, options?: { checkModerators?: boolean }) => Promise<GameView>;
let replayPractice: (nowMs: number, options?: { checkModerators?: boolean }) => Promise<GameView>;

before(async () => {
  mock.module('@devvit/web/server', {
    namedExports: { context, reddit, redis, settings },
  });
  const play = await import('./play.ts');
  currentView = play.currentView;
  guessView = play.guessView;
  replayPractice = play.replayPractice;
});

beforeEach(() => {
  redis.reset();
  community = communityPosts();
  timeframesRequested.length = 0;
  listingFails = false;
  postReadFails = false;
  hangTodayPostRead = false;
  dailyPosts.clear();
  moderatorListingFails = false;
  hangModeratorListing = false;
  hangUsernameLookup = false;
  moderatorRequests.length = 0;
  for (const key of Object.keys(settingValues)) delete settingValues[key];
  context['subredditName'] = 'ExampleSub';
  context['userId'] = undefined;
  context['postId'] = undefined;
  context['postData'] = undefined;
});

function asUser(userId: string | undefined): void {
  context['userId'] = userId;
}

async function storedPuzzle(date: string): Promise<Puzzle> {
  const raw = await redis.get(`puzzle:${date}`);
  assert.ok(raw, `expected a saved puzzle for ${date}`);
  return JSON.parse(raw) as Puzzle;
}

/**
 * Plays all ten guesses. `wrongRounds` lists 0-based rounds to answer wrongly.
 * Returns the last view. The answer is read from the saved puzzle, not the view.
 */
async function playRun(date: string, nowMs: number, wrongRounds: number[] = [], step = 1000): Promise<GameView> {
  const puzzle = await storedPuzzle(date);
  let view = await currentView(nowMs);
  assert.equal(view.status, 'ready');
  for (let round = 0; round < 10; round++) {
    const anchor = puzzle.posts[round];
    const next = puzzle.posts[round + 1];
    assert.ok(anchor && next);
    const rightGuess: Guess = next.score > anchor.score ? 'higher' : 'lower';
    const wrongGuess: Guess = rightGuess === 'higher' ? 'lower' : 'higher';
    view = await guessView(wrongRounds.includes(round) ? wrongGuess : rightGuess, nowMs + round * step);
  }
  return view;
}

describe('gameplay through the /api/state and /api/guess code paths', () => {
  it('builds one saved set of 11 SFW posts with distinct scores and hides the challenge score', async () => {
    asUser('t2_alice1');
    const view = await currentView(DAY1);
    assert.equal(view.status, 'ready');
    assert.equal(view.total, 10);
    assert.equal(view.round, 1);
    assert.ok(view.anchor);
    assert.ok(view.challenge);
    assert.equal(typeof view.anchor?.score, 'number');
    assert.equal(view.challenge?.score, null);

    const puzzle = await storedPuzzle('2026-12-09');
    assert.equal(puzzle.posts.length, 11);
    assert.equal(new Set(puzzle.posts.map((post) => post.score)).size, 11);
    assert.equal(puzzle.posts.some((post) => post.id === 't3_nsfw' || post.id === 't3_gone'), false);
    // The unrevealed score of the next card must not appear anywhere in the first view.
    const hidden = puzzle.posts[1]?.score;
    assert.ok(hidden !== undefined);
    assert.equal(view.anchor?.score === hidden, false);
    assert.equal(JSON.stringify(view.challenge).includes(String(hidden)), false);
  });

  it('scores a full 10-guess run: all right is 10/10, and each wrong answer costs a point', async () => {
    asUser('t2_alice1');
    await currentView(DAY1);
    const perfect = await playRun('2026-12-09', DAY1);
    assert.equal(perfect.status, 'done');
    assert.equal(perfect.points, 10);
    assert.deepEqual(perfect.results, Array(10).fill('correct'));
    assert.equal(perfect.rounds.length, 10);
    assert.match(perfect.recap, /10\/10/);
    assert.match(perfect.recap, /https:\/\/www\.reddit\.com\/r\/ExampleSub\//);
    assert.equal(perfect.recap.includes('Post '), false);
    assert.equal(perfect.showInstallLink, false);

    asUser('t2_bob22');
    await currentView(DAY1);
    const mixed = await playRun('2026-12-09', DAY1, [1, 4, 8]);
    assert.equal(mixed.status, 'done');
    assert.equal(mixed.points, 7);
    assert.deepEqual(
      mixed.results,
      ['correct', 'wrong', 'correct', 'correct', 'wrong', 'correct', 'correct', 'correct', 'wrong', 'correct'],
    );
    assert.match(mixed.recap, /7\/10/);
    assert.match(mixed.recap, /Play in r\/ExampleSub: https:\/\/www\.reddit\.com\/r\/ExampleSub\//);
  });

  it('reveals each score only after the guess and advances round by round', async () => {
    asUser('t2_alice1');
    const puzzle = (await currentView(DAY1), await storedPuzzle('2026-12-09'));
    const first = puzzle.posts[0];
    const second = puzzle.posts[1];
    assert.ok(first && second);
    const guess: Guess = second.score > first.score ? 'higher' : 'lower';
    const view = await guessView(guess, DAY1);
    assert.equal(view.status, 'ready');
    assert.equal(view.round, 2);
    assert.equal(view.lastCorrect, true);
    assert.equal(view.revealedScore, second.score);
    assert.equal(view.anchor?.score, second.score);
    assert.equal(view.points, 1);
  });

  it('refuses a second play on the same day and keeps the first score', async () => {
    asUser('t2_alice1');
    await currentView(DAY1);
    const first = await playRun('2026-12-09', DAY1, [0, 1]);
    assert.equal(first.status, 'done');
    assert.equal(first.points, 8);

    const again = await guessView('higher', DAY1 + 60_000);
    assert.equal(again.status, 'done');
    assert.equal(again.points, 8);
    assert.equal(again.results.length, 10);
    assert.equal(again.anchor, null);
    assert.equal(again.challenge, null);

    for (const guess of ['higher', 'lower'] as const) {
      const retry = await guessView(guess, DAY1 + 120_000);
      assert.equal(retry.status, 'done');
      assert.equal(retry.points, 8);
    }
    const reopened = await currentView(DAY1 + 180_000);
    assert.equal(reopened.status, 'done');
    assert.equal(reopened.points, 8);
    assert.equal(reopened.streak, 1);
    assert.equal(await redis.zCard('board:2026-12-09'), 1);
  });

  it('increments the streak on consecutive dates, and resets it after a gap while keeping the best', async () => {
    asUser('t2_alice1');
    await currentView(DAY1);
    const day1 = await playRun('2026-12-09', DAY1);
    assert.equal(day1.streak, 1);
    assert.equal(day1.best, 1);

    await currentView(DAY2);
    const day2 = await playRun('2026-12-10', DAY2);
    assert.equal(day2.date, '2026-12-10');
    assert.equal(day2.streak, 2);
    assert.equal(day2.best, 2);

    // Replaying a finished day does not add to the streak.
    const replay = await currentView(DAY2 + 1000);
    assert.equal(replay.streak, 2);

    // Skip 12-11 and 12-12; finishing 12-12 starts over at 1 and keeps best 2.
    await currentView(DAY4);
    const day4 = await playRun('2026-12-12', DAY4);
    assert.equal(day4.streak, 1);
    assert.equal(day4.best, 2);
  });

  it('ranks the leaderboard by points, then by earlier finish, and reports your place', async () => {
    const min = 60_000;
    asUser('t2_alice1');
    await currentView(DAY1);
    const alice = await playRun('2026-12-09', DAY1, [], 1000); // 10/10, first
    assert.equal(alice.points, 10);

    asUser('t2_bob22');
    await currentView(DAY1);
    const bob = await playRun('2026-12-09', DAY1 + 2 * min, [2, 5, 7]); // 7/10
    assert.equal(bob.points, 7);

    asUser('t2_carol3');
    await currentView(DAY1);
    const carol = await playRun('2026-12-09', DAY1 + 10 * min, []); // 10/10 but later than alice
    assert.equal(carol.points, 10);

    const asCarol = await currentView(DAY1 + 11 * min);
    assert.deepEqual(
      asCarol.leaderboard.map((row) => [row.place, row.label, row.points, row.you]),
      [
        [1, 'u/alice', 10, false],
        [2, 'You', 10, true],
        [3, 'u/bob', 7, false],
      ],
    );
    assert.equal(asCarol.yourPlace, 2);

    asUser('t2_bob22');
    const asBob = await currentView(DAY1 + 11 * min);
    assert.equal(asBob.yourPlace, 3);
    assert.deepEqual(asBob.leaderboard.map((row) => row.label), ['u/alice', 'u/carol', 'You']);

    asUser('t2_alice1');
    const asAlice = await currentView(DAY1 + 11 * min);
    assert.equal(asAlice.yourPlace, 1);
    assert.equal(asAlice.leaderboard[0]?.you, true);
    assert.equal(JSON.stringify(asAlice).includes('t2_'), false);
  });

  it('asks logged-out viewers to log in and never saves a guess for them', async () => {
    asUser(undefined);
    const view = await currentView(DAY1);
    assert.equal(view.status, 'login');
    const guessed = await guessView('higher', DAY1);
    assert.equal(guessed.status, 'login');
    assert.equal(await redis.get('play:2026-12-09:t2_alice1'), undefined);
    assert.equal(await redis.get('practice:2026-12-09:t2_alice1'), undefined);
    assert.equal(await redis.get('streak:t2_alice1'), undefined);
  });
});

describe('auto-widen when the configured window is short', () => {
  it('uses the configured month when it already has 11 qualifying posts', async () => {
    asUser('t2_alice1');
    const view = await currentView(DAY1);
    assert.equal(view.status, 'ready');
    assert.deepEqual(timeframesRequested, ['month']);
  });

  it('widens from month to year when the month is short', async () => {
    community = [
      ...Array.from({ length: 6 }, (_item, index) => fakePost(`m${index}`, 10 + index * 7, 3 + index)),
      ...Array.from({ length: 6 }, (_item, index) => fakePost(`y${index}`, 200 + index * 11, 60 + index * 20)),
    ];
    asUser('t2_alice1');
    const view = await currentView(DAY1);
    assert.equal(view.status, 'ready');
    assert.deepEqual(timeframesRequested, ['month', 'year']);
    const puzzle = await storedPuzzle('2026-12-09');
    assert.equal(puzzle.posts.length, 11);
    assert.equal(puzzle.posts.some((post) => post.id.startsWith('t3_y')), true);
  });

  it('widens to all time when even the year is short', async () => {
    community = [
      ...Array.from({ length: 4 }, (_item, index) => fakePost(`m${index}`, 10 + index * 7, 3 + index)),
      ...Array.from({ length: 3 }, (_item, index) => fakePost(`y${index}`, 200 + index * 11, 60 + index * 20)),
      ...Array.from({ length: 5 }, (_item, index) => fakePost(`a${index}`, 900 + index * 13, 400 + index * 90)),
    ];
    asUser('t2_alice1');
    const view = await currentView(DAY1);
    assert.equal(view.status, 'ready');
    assert.deepEqual(timeframesRequested, ['month', 'year', 'all']);
    const puzzle = await storedPuzzle('2026-12-09');
    assert.equal(puzzle.posts.some((post) => post.id.startsWith('t3_a')), true);
  });

  it('starts at year and goes straight to all time when the setting is year', async () => {
    settingValues['lookback'] = 'year';
    community = [
      ...Array.from({ length: 5 }, (_item, index) => fakePost(`y${index}`, 200 + index * 11, 60 + index * 20)),
      ...Array.from({ length: 6 }, (_item, index) => fakePost(`a${index}`, 900 + index * 13, 400 + index * 90)),
    ];
    asUser('t2_alice1');
    const view = await currentView(DAY1);
    assert.equal(view.status, 'ready');
    assert.deepEqual(timeframesRequested, ['year', 'all']);
  });

  it('offers a playable practice round when even all time is short, and does not re-fetch for ten minutes', async () => {
    community = Array.from({ length: 4 }, (_item, index) => fakePost(`m${index}`, 10 + index * 7, 3 + index));
    asUser('t2_alice1');
    const view = await currentView(DAY1);
    assert.equal(view.status, 'ready');
    assert.equal(view.practice, true);
    assert.match(view.message, /4 posts qualified/);
    assert.match(view.message, /needs 11 with different scores/);
    assert.match(view.message, /made-up sample posts/);
    assert.equal(view.anchor?.title.includes('Post m'), false);
    assert.equal(view.challenge?.score, null);
    assert.deepEqual(timeframesRequested, ['month', 'year', 'all']);
    assert.equal(await redis.get('puzzle:2026-12-09'), undefined);

    await currentView(DAY1 + 1000);
    assert.equal(timeframesRequested.length, 3);
    const guessed = await guessView('higher', DAY1 + 2000);
    assert.equal(guessed.practice, true);
    assert.equal(guessed.status, 'ready');
    assert.equal(guessed.round, 2);
  });

  it('picks the same posts every time for the same community and date', async () => {
    community = [
      ...Array.from({ length: 6 }, (_item, index) => fakePost(`m${index}`, 10 + index * 7, 3 + index)),
      ...Array.from({ length: 6 }, (_item, index) => fakePost(`y${index}`, 200 + index * 11, 60 + index * 20)),
    ];
    asUser('t2_alice1');
    await currentView(DAY1);
    const first = (await storedPuzzle('2026-12-09')).posts.map((post) => post.id);

    redis.reset();
    community = [...community].reverse();
    await currentView(DAY1 + 5000);
    const second = (await storedPuzzle('2026-12-09')).posts.map((post) => post.id);
    assert.deepEqual(second, first);
  });

  it('shows an error, not a cached empty state, when Reddit cannot list posts', async () => {
    listingFails = true;
    asUser('t2_alice1');
    const view = await currentView(DAY1);
    assert.equal(view.status, 'error');
    listingFails = false;
    const retry = await currentView(DAY1 + 1000);
    assert.equal(retry.status, 'ready');
    assert.equal(retry.practice, false);
  });
});

async function playPractice(nowMs: number, wrongRounds: number[] = []): Promise<GameView> {
  let view = await currentView(nowMs);
  assert.equal(view.practice, true);
  assert.equal(view.status, 'ready');
  for (let round = 0; round < 10; round++) {
    const anchor = PRACTICE_POSTS[round];
    const next = PRACTICE_POSTS[round + 1];
    assert.ok(anchor && next);
    const rightGuess: Guess = next.score > anchor.score ? 'higher' : 'lower';
    const wrongGuess: Guess = rightGuess === 'higher' ? 'lower' : 'higher';
    view = await guessView(wrongRounds.includes(round) ? wrongGuess : rightGuess, nowMs + round * 1000);
  }
  return view;
}

async function clearMissCache(): Promise<void> {
  const misses = [...redis.kv.keys()].filter((key) => key.includes(':miss:'));
  if (misses.length > 0) await redis.del(...misses);
}

describe('practice round when the community cannot build a daily puzzle', () => {
  beforeEach(() => {
    community = [];
  });

  it('serves the bundled sample set, labels it as practice, and hides the next sample score', async () => {
    asUser('t2_alice1');
    const view = await currentView(DAY1);
    assert.equal(view.status, 'ready');
    assert.equal(view.practice, true);
    assert.equal(view.anchor?.title, PRACTICE_POSTS[0]?.title);
    assert.equal(view.anchor?.score, PRACTICE_POSTS[0]?.score);
    assert.equal(view.challenge?.title, PRACTICE_POSTS[1]?.title);
    assert.equal(view.challenge?.score, null);
    assert.match(view.message, /0 posts qualified/);
    assert.match(view.message, /does not affect streaks/);
    assert.equal(JSON.stringify(view).includes('reddit.com'), false);
    assert.equal(view.streak, 0);
    assert.deepEqual(view.leaderboard, []);
  });

  it('plays a full practice run without writing daily results, streaks, or the locked puzzle', async () => {
    asUser('t2_alice1');
    await redis.set('streak:t2_alice1', JSON.stringify({ streak: 4, best: 6, lastDate: '2026-12-08' }));
    const finished = await playPractice(DAY1, [2, 7]);
    assert.equal(finished.status, 'done');
    assert.equal(finished.practice, true);
    assert.equal(finished.points, 8);
    assert.match(finished.recap, /Practice/);
    assert.match(finished.recap, /https:\/\/www\.reddit\.com\/r\/ExampleSub\//);
    assert.equal(finished.recap.includes('Streak'), false);
    assert.equal(finished.recap.includes(PRACTICE_POSTS[0]?.title ?? 'missing'), false);
    assert.equal(finished.showInstallLink, false);
    assert.equal(finished.streak, 0);
    assert.equal(finished.leaderboard.length, 0);
    assert.equal(await redis.get('puzzle:2026-12-09'), undefined);
    assert.equal(await redis.get('play:2026-12-09:t2_alice1'), undefined);
    assert.equal(await redis.zCard('board:2026-12-09'), 0);
    assert.deepEqual(JSON.parse((await redis.get('streak:t2_alice1')) ?? ''), {
      streak: 4,
      best: 6,
      lastDate: '2026-12-08',
    });
    assert.ok(await redis.get('practice:2026-12-09:t2_alice1'));
  });

  it('lets a finished practice round be replayed and still leaves daily stats alone', async () => {
    asUser('t2_alice1');
    const first = await playPractice(DAY1);
    assert.equal(first.status, 'done');
    const blocked = await guessView('higher', DAY1 + 20_000);
    assert.equal(blocked.status, 'done');
    assert.equal(blocked.points, 10);

    const again = await replayPractice(DAY1 + 30_000);
    assert.equal(again.status, 'ready');
    assert.equal(again.practice, true);
    assert.equal(again.round, 1);
    assert.equal(again.points, 0);
    const second = await playPractice(DAY1 + 40_000, [0]);
    assert.equal(second.status, 'done');
    assert.equal(second.points, 9);
    assert.equal(await redis.get('play:2026-12-09:t2_alice1'), undefined);
    assert.equal(await redis.get('streak:t2_alice1'), undefined);
    assert.equal(await redis.zCard('board:2026-12-09'), 0);
  });

  it('switches to the real daily puzzle as soon as the community qualifies', async () => {
    asUser('t2_alice1');
    const practice = await playPractice(DAY1, [1]);
    assert.equal(practice.practice, true);
    assert.equal(practice.points, 9);

    community = communityPosts();
    await clearMissCache();
    const daily = await currentView(DAY1 + 60_000);
    assert.equal(daily.status, 'ready');
    assert.equal(daily.practice, false);
    assert.equal(daily.round, 1);
    assert.equal(daily.points, 0);
    const puzzle = await storedPuzzle('2026-12-09');
    assert.equal(puzzle.posts.length, 11);
    assert.equal(puzzle.posts.some((post) => post.id.startsWith('sample-')), false);

    const finished = await playRun('2026-12-09', DAY1 + 60_000);
    assert.equal(finished.status, 'done');
    assert.equal(finished.practice, false);
    assert.equal(finished.points, 10);
    assert.equal(finished.streak, 1);
    assert.equal(await redis.zCard('board:2026-12-09'), 1);
  });

  it('asks a logged-out viewer to log in for practice and does not save a practice guess', async () => {
    asUser(undefined);
    const view = await currentView(DAY1);
    assert.equal(view.status, 'login');
    assert.equal(view.practice, true);
    assert.match(view.message, /practice round/i);
    assert.match(view.message, /0 posts qualified/);
    const guessed = await guessView('higher', DAY1);
    assert.equal(guessed.status, 'login');
    assert.equal(await redis.get('practice:2026-12-09:t2_alice1'), undefined);
  });
});

describe('older posts after the UTC day ends', () => {
  function openPost(date: string): void {
    context['postData'] = { puzzleDate: date };
  }

  it('keeps a never-real post playable as practice, with wording that fits an older post', async () => {
    community = [];
    asUser('t2_alice1');
    const created = await currentView(DAY1);
    assert.equal(created.practice, true);
    assert.equal(await redis.get('puzzle:2026-12-09:kind'), 'practice:0');

    openPost('2026-12-09');
    const later = await currentView(DAY2);
    assert.equal(later.status, 'ready');
    assert.equal(later.practice, true);
    assert.equal(later.date, '2026-12-09');
    assert.equal(later.showCountdown, false);
    assert.equal(later.anchor?.title, PRACTICE_POSTS[0]?.title);
    assert.match(later.message, /practice round/i);
    assert.match(later.message, /puzzle on 2026-12-09/);
    assert.equal(later.message.includes("today's"), false);
    assert.equal(later.message.includes('today’s'), false);
    assert.equal(later.todayPostUrl, '');

    const guessed = await guessView('higher', DAY2 + 1000);
    assert.equal(guessed.practice, true);
    assert.equal(guessed.status, 'ready');
    assert.equal(guessed.round, 2);
    assert.equal(await redis.get('play:2026-12-09:t2_alice1'), undefined);
    assert.equal(await redis.get('streak:t2_alice1'), undefined);
    assert.equal(await redis.zCard('board:2026-12-09'), 0);
    assert.equal(await redis.get('puzzle:2026-12-09'), undefined);
  });

  it('lets an older practice post be replayed without touching daily stats', async () => {
    community = [];
    asUser('t2_alice1');
    await playPractice(DAY1);
    openPost('2026-12-09');
    const finished = await currentView(DAY2);
    assert.equal(finished.status, 'done');
    assert.equal(finished.practice, true);
    assert.equal(finished.showCountdown, false);
    assert.match(finished.message, /play the practice round again/);
    assert.equal(finished.message.includes("today's"), false);

    const again = await replayPractice(DAY2 + 1000);
    assert.equal(again.status, 'ready');
    assert.equal(again.practice, true);
    assert.equal(again.round, 1);
    assert.equal(again.points, 0);
    const replayed = await playPractice(DAY2 + 2000, [0]);
    assert.equal(replayed.status, 'done');
    assert.equal(replayed.points, 9);
    assert.equal(await redis.get('play:2026-12-09:t2_alice1'), undefined);
    assert.equal(await redis.get('streak:t2_alice1'), undefined);
    assert.equal(await redis.zCard('board:2026-12-09'), 0);
  });

  it('closes an older real post, including for a player who never finished it', async () => {
    asUser('t2_alice1');
    await currentView(DAY1);
    await guessView('higher', DAY1 + 1000);
    assert.equal(await redis.get('puzzle:2026-12-09:kind'), 'daily');

    openPost('2026-12-09');
    const closed = await currentView(DAY2);
    assert.equal(closed.status, 'closed');
    assert.equal(closed.practice, false);
    assert.match(closed.message, /closed/);
    assert.match(closed.message, /Check the community for today's Higher or Lower post/);
    assert.equal(closed.todayPostUrl, '');
    assert.equal(closed.anchor, null);
    const guessed = await guessView('lower', DAY2 + 1000);
    assert.equal(guessed.status, 'closed');
    assert.equal(guessed.practice, false);
    const progress = JSON.parse((await redis.get('play:2026-12-09:t2_alice1')) ?? '') as { round: number };
    assert.equal(progress.round, 1);
  });

  it('closes an older real post whose puzzle data is gone, and does not turn it into practice', async () => {
    asUser('t2_alice1');
    const started = await currentView(DAY1);
    assert.equal(started.practice, false);
    await redis.del('puzzle:2026-12-09');
    assert.equal(await redis.get('puzzle:2026-12-09:kind'), 'daily');

    openPost('2026-12-09');
    const closed = await currentView(DAY2);
    assert.equal(closed.status, 'closed');
    assert.equal(closed.practice, false);
    assert.equal(closed.anchor, null);
    assert.equal(closed.todayPostUrl, '');
    assert.match(closed.message, /Check the community for today's Higher or Lower post/);
    const guessed = await guessView('higher', DAY2 + 1000);
    assert.equal(guessed.status, 'closed');
    assert.equal(guessed.practice, false);
    assert.equal(await redis.get('practice:2026-12-09:t2_alice1'), undefined);
  });

  it('points a closed older post at today\'s verified post without revealing today\'s puzzle', async () => {
    asUser('t2_alice1');
    await currentView(DAY1);
    await guessView('higher', DAY1 + 1000);
    const yesterday = await storedPuzzle('2026-12-09');
    const todayUrl = 'https://www.reddit.com/r/ExampleSub/comments/today1/higher_or_lower/';
    await redis.set(
      'post:2026-12-10',
      JSON.stringify({ id: 't3_today1', url: todayUrl }),
    );
    dailyPosts.set('t3_today1', {
      id: 't3_today1',
      title: 'Higher or Lower · 2026-12-10',
      subredditName: 'ExampleSub',
      permalink: '/r/ExampleSub/comments/today1/higher_or_lower/',
      authorName: 'sub-higher-lower',
      removed: false,
      spam: false,
      removedByCategory: undefined,
      postData: { puzzleDate: '2026-12-10' },
    });
    await redis.set(
      'puzzle:2026-12-10',
      JSON.stringify({
        date: '2026-12-10',
        subreddit: 'ExampleSub',
        posts: yesterday.posts.map((post, index) => ({
          ...post,
          title: `Today secret title ${index}`,
          score: 9000 + index,
        })),
      }),
    );

    openPost('2026-12-09');
    const closed = await currentView(DAY2);
    assert.equal(closed.status, 'closed');
    assert.equal(closed.todayPostUrl, todayUrl);
    assert.match(closed.message, /Today's Higher or Lower post is ready/);
    assert.equal(JSON.stringify(closed).includes('Today secret title'), false);
    assert.equal(JSON.stringify(closed).includes('9000'), false);
    assert.equal(closed.anchor, null);
    const progress = JSON.parse((await redis.get('play:2026-12-09:t2_alice1')) ?? '') as { round: number };
    assert.equal(progress.round, 1);
    assert.equal(await redis.get('play:2026-12-10:t2_alice1'), undefined);
  });

  it('does not link a closed older post to a post from another community or another app', async () => {
    asUser('t2_alice1');
    await currentView(DAY1);
    openPost('2026-12-09');
    const todayUrl = 'https://www.reddit.com/r/ExampleSub/comments/today1/higher_or_lower/';
    await redis.set('post:2026-12-10', JSON.stringify({ id: 't3_today1', url: todayUrl }));
    dailyPosts.set('t3_today1', {
      id: 't3_today1',
      title: 'Higher or Lower · 2026-12-10',
      subredditName: 'OtherSub',
      permalink: '/r/OtherSub/comments/today1/higher_or_lower/',
      authorName: 'sub-higher-lower',
      removed: false,
      spam: false,
      removedByCategory: undefined,
      postData: { puzzleDate: '2026-12-10' },
    });
    const otherCommunity = await currentView(DAY2);
    assert.equal(otherCommunity.status, 'closed');
    assert.equal(otherCommunity.todayPostUrl, '');
    assert.match(otherCommunity.message, /Check the community for today's Higher or Lower post/);

    dailyPosts.set('t3_today1', {
      id: 't3_today1',
      title: 'A community post · 2026-12-10',
      subredditName: 'ExampleSub',
      permalink: '/r/ExampleSub/comments/today1/higher_or_lower/',
      authorName: 'someone',
      removed: false,
      spam: false,
      removedByCategory: undefined,
      postData: { puzzleDate: '2026-12-10' },
    });
    const otherApp = await currentView(DAY2);
    assert.equal(otherApp.todayPostUrl, '');
    assert.match(otherApp.message, /Check the community for today's Higher or Lower post/);
  });

  it('returns a closed older post quickly when today\'s post lookup never resolves', async () => {
    asUser('t2_alice1');
    await currentView(DAY1);
    openPost('2026-12-09');
    await redis.set(
      'post:2026-12-10',
      JSON.stringify({ id: 't3_today1', url: 'https://www.reddit.com/r/ExampleSub/comments/today1/higher_or_lower/' }),
    );
    hangTodayPostRead = true;
    const started = Date.now();
    const closed = await currentView(DAY2);
    const elapsed = Date.now() - started;
    assert.equal(closed.status, 'closed');
    assert.equal(closed.todayPostUrl, '');
    assert.match(closed.message, /Check the community for today's Higher or Lower post/);
    assert.equal(elapsed < 2000, true);
  });

  it('shows an error, not practice, when a Redis or Reddit read fails', async () => {
    community = [];
    asUser('t2_alice1');
    await currentView(DAY1);
    openPost('2026-12-09');

    redis.failReads = true;
    const redisFailed = await currentView(DAY2);
    assert.equal(redisFailed.status, 'error');
    assert.equal(redisFailed.practice, false);
    redis.failReads = false;

    context['postData'] = undefined;
    context['postId'] = 't3_post1';
    postReadFails = true;
    const redditFailed = await currentView(DAY2);
    assert.equal(redditFailed.status, 'error');
    assert.equal(redditFailed.practice, false);
    const guessed = await guessView('higher', DAY2 + 1000);
    assert.equal(guessed.status, 'error');
    assert.equal(guessed.practice, false);
  });
});

describe('minimum score gap', () => {
  function closeScorePosts(count: number, startScore: number): FakePost[] {
    return Array.from({ length: count }, (_item, index) =>
      fakePost(`g${String(index).padStart(2, '0')}`, startScore + index, 2 + index),
    );
  }

  it('builds the same saved puzzle when the gap is left at the default 0', async () => {
    asUser('t2_alice1');
    await currentView(DAY1);
    const baseline = (await storedPuzzle('2026-12-09')).posts.map((post) => post.id);

    redis.reset();
    settingValues['minScoreGap'] = 0;
    await currentView(DAY1);
    const withZero = (await storedPuzzle('2026-12-09')).posts.map((post) => post.id);
    assert.deepEqual(withZero, baseline);
  });

  it('keeps consecutive saved scores at least the gap apart when that is possible', async () => {
    community = closeScorePosts(16, 1);
    settingValues['minScoreGap'] = 4;
    asUser('t2_alice1');
    const view = await currentView(DAY1);
    assert.equal(view.status, 'ready');
    assert.equal(view.practice, false);
    const puzzle = await storedPuzzle('2026-12-09');
    assert.equal(puzzle.posts.length, 11);
    let previousScore: number | undefined;
    for (const post of puzzle.posts) {
      if (previousScore !== undefined) {
        assert.equal(Math.abs(post.score - previousScore) >= 4, true);
      }
      previousScore = post.score;
    }
  });

  it('falls back to a real puzzle when the gap cannot be satisfied', async () => {
    community = closeScorePosts(11, 100);
    asUser('t2_alice1');
    await currentView(DAY1);
    const baseline = (await storedPuzzle('2026-12-09')).posts.map((post) => post.id);

    redis.reset();
    settingValues['minScoreGap'] = 50;
    const view = await currentView(DAY1);
    assert.equal(view.status, 'ready');
    assert.equal(view.practice, false);
    const fallback = await storedPuzzle('2026-12-09');
    assert.deepEqual(
      fallback.posts.map((post) => post.id),
      baseline,
    );
    assert.equal(await redis.get('puzzle:2026-12-09:kind'), 'daily');
  });

  it('keeps the saved puzzle for the UTC date after the gap setting changes', async () => {
    asUser('t2_alice1');
    await currentView(DAY1);
    const first = (await storedPuzzle('2026-12-09')).posts.map((post) => post.id);

    settingValues['minScoreGap'] = 20;
    await currentView(DAY1 + 1000);
    const second = (await storedPuzzle('2026-12-09')).posts.map((post) => post.id);
    assert.deepEqual(second, first);
  });
});

describe('moderator install link', () => {
  it('hides the install link from an ordinary player who finished', async () => {
    asUser('t2_alice1');
    await currentView(DAY1);
    const finished = await playRun('2026-12-09', DAY1);
    assert.equal(finished.status, 'done');
    assert.equal(finished.showInstallLink, false);
    assert.match(finished.recap, /https:\/\/www\.reddit\.com\/r\/ExampleSub\//);
  });

  it('shows the install link to a moderator of this subreddit after they finish', async () => {
    asUser('t2_modxx');
    const playing = await currentView(DAY1);
    assert.equal(playing.showInstallLink, false);
    const finished = await playRun('2026-12-09', DAY1);
    assert.equal(finished.status, 'done');
    assert.equal(finished.showInstallLink, true);
    assert.equal(moderatorRequests.at(-1)?.subredditName, 'ExampleSub');
    assert.equal(moderatorRequests.at(-1)?.username, 'moderator');
  });

  it('hides the install link from a moderator of a different subreddit', async () => {
    asUser('t2_other');
    await currentView(DAY1);
    const finished = await playRun('2026-12-09', DAY1);
    assert.equal(finished.status, 'done');
    assert.equal(finished.showInstallLink, false);
    assert.equal(moderatorRequests.at(-1)?.subredditName, 'ExampleSub');
    assert.equal(moderatorRequests.at(-1)?.username, 'othermod');
  });

  it('hides the install link when the moderator listing fails', async () => {
    asUser('t2_modxx');
    await currentView(DAY1);
    moderatorListingFails = true;
    const finished = await playRun('2026-12-09', DAY1);
    assert.equal(finished.status, 'done');
    assert.equal(finished.showInstallLink, false);
  });

  it('returns a finished recap quickly when the moderator listing never resolves', async () => {
    asUser('t2_modxx');
    await currentView(DAY1);
    const finished = await playRun('2026-12-09', DAY1);
    assert.equal(finished.status, 'done');
    hangModeratorListing = true;
    const started = Date.now();
    const view = await currentView(DAY1 + 20_000);
    const elapsed = Date.now() - started;
    assert.equal(view.status, 'done');
    assert.equal(view.recap !== '', true);
    assert.equal(view.showInstallLink, false);
    assert.equal(elapsed < 2000, true);
  });

  it('returns the final-guess recap quickly when the username lookup never resolves', async () => {
    asUser('t2_modxx');
    await currentView(DAY1);
    const puzzle = await storedPuzzle('2026-12-09');
    for (let round = 0; round < 9; round++) {
      const anchor = puzzle.posts[round];
      const next = puzzle.posts[round + 1];
      assert.ok(anchor && next);
      const guess: Guess = next.score > anchor.score ? 'higher' : 'lower';
      await guessView(guess, DAY1 + round * 1000);
    }
    hangUsernameLookup = true;
    const anchor = puzzle.posts[9];
    const next = puzzle.posts[10];
    assert.ok(anchor && next);
    const lastGuess: Guess = next.score > anchor.score ? 'higher' : 'lower';
    const started = Date.now();
    const finished = await guessView(lastGuess, DAY1 + 10_000);
    const elapsed = Date.now() - started;
    assert.equal(finished.status, 'done');
    assert.equal(finished.recap !== '', true);
    assert.equal(finished.showInstallLink, false);
    assert.equal(elapsed < 2000, true);
  });

  it('does not check moderators for an inline finished view', async () => {
    asUser('t2_modxx');
    await currentView(DAY1, { checkModerators: false });
    const puzzle = await storedPuzzle('2026-12-09');
    let view: GameView | undefined;
    for (let round = 0; round < 10; round++) {
      const anchor = puzzle.posts[round];
      const next = puzzle.posts[round + 1];
      assert.ok(anchor && next);
      const guess: Guess = next.score > anchor.score ? 'higher' : 'lower';
      view = await guessView(guess, DAY1 + round * 1000, { checkModerators: false });
    }
    assert.equal(view?.status, 'done');
    assert.equal(view?.showInstallLink, false);
    assert.equal(moderatorRequests.length, 0);
    const expanded = await currentView(DAY1 + 20_000);
    assert.equal(expanded.showInstallLink, true);
    assert.equal(moderatorRequests.length > 0, true);
  });
});
