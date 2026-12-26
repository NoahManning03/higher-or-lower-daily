import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PUZZLE_LENGTH } from './score.ts';
import { dateFromTitle, postTitleForDate, selectDailySet, safeThumbnail, type Candidate, type SelectInput } from './select.ts';
import { MONTH_WINDOW_MS, YEAR_WINDOW_MS } from './time.ts';

const NOW = Date.UTC(2026, 11, 9, 15, 0, 0);

function candidate(overrides: Partial<Candidate> & Pick<Candidate, 'id' | 'score'>): Candidate {
  return {
    title: `Post ${overrides.id}`,
    permalink: `/r/example/comments/${overrides.id}/title/`,
    createdAtMs: NOW - 2 * 24 * 60 * 60 * 1000,
    nsfw: false,
    removed: false,
    spam: false,
    quarantined: false,
    spoiler: false,
    authorName: 'alice',
    flairText: null,
    thumbnailUrl: 'https://i.redd.it/example.png',
    ...overrides,
  };
}

function input(candidates: Candidate[], overrides: Partial<SelectInput> = {}): SelectInput {
  return {
    subreddit: 'Example',
    date: '2026-12-09',
    nowMs: NOW,
    lookback: 'month',
    minScore: 1,
    excludeFlairs: [],
    candidates,
    ...overrides,
  };
}

function many(count: number): Candidate[] {
  return Array.from({ length: count }, (_item, index) =>
    candidate({ id: `t3_${String(index).padStart(3, '0')}`, score: (index + 1) * 10 }),
  );
}

describe('selectDailySet', () => {
  it('puts the puzzle date in the post title and reads it back', () => {
    const title = postTitleForDate('2026-12-09');
    assert.equal(dateFromTitle(title), '2026-12-09');
    assert.equal(dateFromTitle('Higher or Lower'), null);
  });

  it('needs eleven posts so the score can be out of ten', () => {
    assert.equal(PUZZLE_LENGTH, 11);
    const short = selectDailySet(input(many(10)));
    assert.equal(short.ok, false);
    if (!short.ok) assert.equal(short.eligible, 10);
    const enough = selectDailySet(input(many(11)));
    assert.equal(enough.ok, true);
    if (enough.ok) assert.equal(enough.posts.length, 11);
  });

  it('is the same set for the same subreddit and date, in any input order', () => {
    const posts = many(20);
    const first = selectDailySet(input(posts));
    const second = selectDailySet(input([...posts].reverse()));
    assert.deepEqual(first, second);
    assert.equal(first.ok, true);
  });

  it('changes with the subreddit or the date', () => {
    const posts = many(20);
    const base = selectDailySet(input(posts));
    const otherDay = selectDailySet(input(posts, { date: '2026-12-10' }));
    const otherSub = selectDailySet(input(posts, { subreddit: 'r/Other' }));
    assert.notDeepEqual(base, otherDay);
    assert.notDeepEqual(base, otherSub);
  });

  it('treats r/Example and example as the same seed', () => {
    const posts = many(15);
    const a = selectDailySet(input(posts, { subreddit: 'r/Example' }));
    const b = selectDailySet(input(posts, { subreddit: 'example' }));
    assert.deepEqual(a, b);
  });

  it('drops NSFW, removed, spam, quarantined, deleted, and this app’s posts', () => {
    const good = many(11);
    const blocked = [
      candidate({ id: 'nsfw', score: 900, nsfw: true }),
      candidate({ id: 'removed', score: 901, removed: true }),
      candidate({ id: 'spam', score: 902, spam: true }),
      candidate({ id: 'quar', score: 903, quarantined: true }),
      candidate({ id: 'gone', score: 904, authorName: '[deleted]' }),
      candidate({ id: 'blank', score: 905, title: '   ' }),
      candidate({ id: 'self', score: 906, title: 'Higher or Lower · 2026-12-09' }),
      candidate({ id: 'app', score: 907, authorName: 'Higher-or-Lower' }),
    ];
    const selected = selectDailySet(input([...blocked, ...good], { appAuthors: ['higher-or-lower'] }));
    assert.equal(selected.ok, true);
    if (selected.ok) {
      const ids = selected.posts.map((post) => post.id);
      for (const post of blocked) assert.equal(ids.includes(post.id), false);
    }
  });

  it('applies the minimum score and exact flair names', () => {
    const posts = [
      ...many(10),
      candidate({ id: 'low', score: 1, title: 'Too small' }),
      candidate({ id: 'art', score: 800, flairText: 'Art' }),
      candidate({ id: 'party', score: 801, flairText: 'Party' }),
    ];
    const selected = selectDailySet(input(posts, { minScore: 5, excludeFlairs: [' art ', 'News'] }));
    assert.equal(selected.ok, true);
    if (selected.ok) {
      const ids = selected.posts.map((post) => post.id);
      assert.equal(ids.includes('low'), false);
      assert.equal(ids.includes('art'), false);
      assert.equal(ids.includes('party'), true);
    }
  });

  it('keeps only one post when two scores match', () => {
    const posts = [...many(10), candidate({ id: 'tie_a', score: 50 }), candidate({ id: 'tie_b', score: 50 })];
    const selected = selectDailySet(input(posts));
    assert.equal(selected.ok, false);
    if (!selected.ok) assert.equal(selected.eligible, 10);
    const withExtra = selectDailySet(input([...posts, candidate({ id: 'extra', score: 777 })]));
    assert.equal(withExtra.ok, true);
    if (withExtra.ok) {
      const scores = withExtra.posts.map((post) => post.score);
      assert.equal(new Set(scores).size, scores.length);
      assert.equal(withExtra.posts.filter((post) => post.score === 50).length, 1);
    }
  });

  it('uses a rolling 30-day or 365-day window on top of the listing', () => {
    const old = candidate({ id: 'old', score: 500, createdAtMs: NOW - MONTH_WINDOW_MS - 1 });
    const insideMonth = candidate({ id: 'insideMonth', score: 501, createdAtMs: NOW - MONTH_WINDOW_MS });
    const insideYear = candidate({ id: 'insideYear', score: 502, createdAtMs: NOW - YEAR_WINDOW_MS });
    const tooOldForYear = candidate({ id: 'ancient', score: 503, createdAtMs: NOW - YEAR_WINDOW_MS - 1 });
    const future = candidate({ id: 'future', score: 504, createdAtMs: NOW + 1 });
    const month = selectDailySet(
      input([...many(10), old, insideMonth, insideYear, tooOldForYear, future], { lookback: 'month' }),
    );
    assert.equal(month.ok, true);
    if (month.ok) {
      const ids = month.posts.map((post) => post.id);
      assert.equal(ids.includes('old'), false);
      assert.equal(ids.includes('future'), false);
      assert.equal(ids.includes('insideYear'), false);
      assert.equal(ids.includes('insideMonth'), true);
    }
    const year = selectDailySet(
      input([...many(9), old, insideYear, tooOldForYear], { lookback: 'year' }),
    );
    assert.equal(year.ok, true);
    if (year.ok) {
      const ids = year.posts.map((post) => post.id);
      assert.equal(ids.includes('old'), true);
      assert.equal(ids.includes('insideYear'), true);
      assert.equal(ids.includes('ancient'), false);
    }
  });

  it('keeps very old posts when the window is all time, and still skips the future', () => {
    const ancient = candidate({ id: 'ancient', score: 900, createdAtMs: NOW - 5 * YEAR_WINDOW_MS });
    const future = candidate({ id: 'future', score: 901, createdAtMs: NOW + 1 });
    const set = [...many(10), ancient, future];
    assert.equal(selectDailySet(input(set, { lookback: 'year' })).ok, false);
    const all = selectDailySet(input(set, { lookback: 'all' }));
    assert.equal(all.ok, true);
    if (all.ok) {
      const ids = all.posts.map((post) => post.id);
      assert.equal(ids.includes('ancient'), true);
      assert.equal(ids.includes('future'), false);
    }
  });

  it('keeps the original selection when the minimum score gap is 0 or omitted', () => {
    const posts = many(20);
    const omitted = selectDailySet(input(posts));
    const zero = selectDailySet(input(posts, { minScoreGap: 0 }));
    assert.deepEqual(zero, omitted);
    assert.equal(omitted.ok, true);
    const short = selectDailySet(input(many(10), { minScoreGap: 0 }));
    assert.equal(short.ok, false);
    if (!short.ok) assert.equal(short.eligible, 10);
  });

  it('keeps consecutive scores at least the gap apart when that sequence exists', () => {
    const posts = Array.from({ length: 16 }, (_item, index) =>
      candidate({ id: `t3_${String(index).padStart(3, '0')}`, score: index + 1 }),
    );
    const gap = 4;
    const baseline = selectDailySet(input(posts));
    assert.equal(baseline.ok, true);
    if (baseline.ok) {
      const close = baseline.posts.some((post, index) => {
        const previous = baseline.posts[index - 1];
        return previous !== undefined && Math.abs(post.score - previous.score) < gap;
      });
      assert.equal(close, true);
    }
    const selected = selectDailySet(input(posts, { minScoreGap: gap }));
    assert.equal(selected.ok, true);
    if (selected.ok) {
      assert.equal(selected.posts.length, PUZZLE_LENGTH);
      const scores = selected.posts.map((post) => post.score);
      assert.equal(new Set(scores).size, scores.length);
      let previousScore: number | undefined;
      for (const post of selected.posts) {
        if (previousScore !== undefined) {
          assert.equal(Math.abs(post.score - previousScore) >= gap, true);
        }
        previousScore = post.score;
      }
    }
    const again = selectDailySet(input([...posts].reverse(), { minScoreGap: gap }));
    assert.deepEqual(again, selected);
  });

  it('falls back to the original selection when the gap cannot be satisfied', () => {
    const posts = Array.from({ length: 11 }, (_item, index) =>
      candidate({ id: `t3_${String(index).padStart(3, '0')}`, score: 100 + index }),
    );
    const baseline = selectDailySet(input(posts));
    const selected = selectDailySet(input(posts, { minScoreGap: 50 }));
    assert.equal(baseline.ok, true);
    assert.deepEqual(selected, baseline);
    if (selected.ok) assert.equal(selected.posts.length, PUZZLE_LENGTH);
  });

  it('still skips tied scores when a minimum score gap is set', () => {
    const posts = [...many(10), candidate({ id: 'tie_a', score: 50 }), candidate({ id: 'tie_b', score: 50 })];
    const selected = selectDailySet(input(posts, { minScoreGap: 5 }));
    assert.equal(selected.ok, false);
    if (!selected.ok) assert.equal(selected.eligible, 10);
    const withExtra = selectDailySet(input([...posts, candidate({ id: 'extra', score: 777 })], { minScoreGap: 5 }));
    assert.equal(withExtra.ok, true);
    if (withExtra.ok) {
      const scores = withExtra.posts.map((post) => post.score);
      assert.equal(new Set(scores).size, scores.length);
      assert.equal(withExtra.posts.filter((post) => post.score === 50).length, 1);
    }
  });

  it('drops thumbnails that are not Reddit media and hides spoiler images', () => {
    assert.equal(safeThumbnail('self', false), null);
    assert.equal(safeThumbnail('https://evil.example/a.png', false), null);
    assert.equal(safeThumbnail('http://i.redd.it/a.png', false), null);
    assert.equal(safeThumbnail('https://i.redd.it/a.png', true), null);
    assert.equal(safeThumbnail('https://preview.redd.it/a.png?width=100', false), 'https://preview.redd.it/a.png?width=100');
    const selected = selectDailySet(
      input([
        ...many(9),
        candidate({ id: 'remote', score: 42, thumbnailUrl: 'https://cdn.example/x.png' }),
        candidate({ id: 'spoil', score: 43, spoiler: true, thumbnailUrl: 'https://i.redd.it/secret.png' }),
      ]),
    );
    assert.equal(selected.ok, true);
    if (selected.ok) {
      const remote = selected.posts.find((post) => post.id === 'remote');
      const spoil = selected.posts.find((post) => post.id === 'spoil');
      assert.equal(remote?.thumbnailUrl, null);
      assert.equal(spoil?.thumbnailUrl, null);
    }
  });
});
