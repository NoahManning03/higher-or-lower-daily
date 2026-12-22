import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { practiceRecapText, recapText, roundRecaps } from './recap.ts';
import type { PuzzlePost } from './select.ts';

function post(id: string, score: number): PuzzlePost {
  return { id, title: `Secret ${id}`, score, permalink: `/r/example/comments/${id}/`, thumbnailUrl: null };
}

describe('recapText', () => {
  it('shows the score and streak without post titles', () => {
    const text = recapText({
      subreddit: 'r/example',
      date: '2026-12-09',
      points: 7,
      total: 10,
      results: ['correct', 'correct', 'wrong', 'correct', 'correct', 'correct', 'wrong', 'correct', 'correct', 'correct'],
      streak: 4,
    });
    assert.match(text, /7\/10/);
    assert.match(text, /Streak 4/);
    assert.match(text, /r\/example/);
    assert.equal(text.includes('Secret'), false);
    assert.equal(Array.from(text.split('\n')[2] ?? '').length, 10);
  });

  it('builds one row per guess from the anchor and the next post', () => {
    const posts = [post('a', 10), post('b', 20), post('c', 5)];
    const rows = roundRecaps(posts, ['correct', 'wrong']);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], {
      anchorTitle: 'Secret a',
      anchorScore: 10,
      nextTitle: 'Secret b',
      nextScore: 20,
      result: 'correct',
    });
    assert.equal(rows[1]?.result, 'wrong');
  });

  it('labels a practice recap and leaves the streak off', () => {
    const text = practiceRecapText({
      date: '2026-12-09',
      points: 6,
      total: 10,
      results: ['correct', 'wrong', 'correct', 'correct', 'wrong', 'correct', 'wrong', 'correct', 'correct', 'wrong'],
    });
    assert.match(text, /Practice/);
    assert.match(text, /6\/10/);
    assert.match(text, /does not count/);
    assert.equal(text.includes('Streak'), false);
    assert.equal(text.includes('r/'), false);
  });
});
