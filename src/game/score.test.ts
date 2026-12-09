import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ROUNDS, applyGuess, emptyProgress, formatScore, judge, parseGuess } from './score.ts';

describe('judge and applyGuess', () => {
  it('scores a higher or lower guess against the anchor', () => {
    assert.equal(judge(100, 140, 'higher'), 'correct');
    assert.equal(judge(100, 140, 'lower'), 'wrong');
    assert.equal(judge(100, 80, 'lower'), 'correct');
    assert.equal(judge(100, 80, 'higher'), 'wrong');
    assert.equal(judge(100, 100, 'higher'), 'wrong');
    assert.equal(judge(100, 100, 'lower'), 'wrong');
    assert.equal(judge(Number.NaN, 10, 'higher'), 'wrong');
  });

  it('adds one point per correct guess and stops at ten', () => {
    let progress = emptyProgress();
    for (let round = 0; round < ROUNDS; round++) {
      progress = applyGuess(progress, round % 2 === 0 ? 'correct' : 'wrong');
    }
    assert.equal(progress.completed, true);
    assert.equal(progress.round, 10);
    assert.equal(progress.correct, 5);
    assert.equal(progress.results.length, 10);
    const again = applyGuess(progress, 'correct');
    assert.deepEqual(again, progress);
    assert.equal(formatScore(1204), '1,204');
  });

  it('does not mutate the previous progress', () => {
    const start = emptyProgress();
    const next = applyGuess(start, 'correct');
    assert.equal(start.round, 0);
    assert.equal(next.round, 1);
    assert.equal(next.correct, 1);
    assert.deepEqual(next.results, ['correct']);
  });

  it('accepts only the two guesses', () => {
    assert.equal(parseGuess('higher'), 'higher');
    assert.equal(parseGuess('lower'), 'lower');
    assert.equal(parseGuess('left'), null);
    assert.equal(parseGuess(1), null);
  });
});
