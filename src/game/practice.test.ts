import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PUZZLE_LENGTH } from './score.ts';
import { isPracticePuzzle, PRACTICE_CUES, PRACTICE_POSTS, practiceCue, practicePuzzle } from './practice.ts';

describe('practicePuzzle', () => {
  it('bundles 11 original sample posts with different scores and no Reddit links', () => {
    const puzzle = practicePuzzle('2026-12-09', 'quietclub');
    assert.equal(puzzle.posts.length, PUZZLE_LENGTH);
    assert.equal(new Set(puzzle.posts.map((post) => post.score)).size, PUZZLE_LENGTH);
    assert.equal(isPracticePuzzle(puzzle), true);

    for (const post of PRACTICE_POSTS) {
      assert.match(post.id, /^sample-\d{2}$/);
      assert.equal(post.permalink, '');
      assert.equal(post.thumbnailUrl, null);
      assert.equal(post.title.toLowerCase().includes('reddit'), false);
      assert.equal(/u\/|r\//i.test(post.title), false);
      assert.equal(Number.isInteger(post.score) && post.score > 0, true);
      assert.equal(PRACTICE_CUES.includes(practiceCue(post.id) ?? 'bakery'), true);
      assert.notEqual(practiceCue(post.id), null);
    }
    assert.equal(practiceCue('t3_real'), null);
  });
});
