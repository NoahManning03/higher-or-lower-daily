import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { leaderboardScore, placeFromRank, pointsFromLeaderboard } from './board.ts';

describe('leaderboard scores', () => {
  it('ranks more points first and an earlier finish ahead of a tie', () => {
    const day = Date.UTC(2026, 11, 9);
    const early = leaderboardScore(7, day + 60_000, day);
    const late = leaderboardScore(7, day + 3_600_000, day);
    const perfect = leaderboardScore(10, day + 3_600_000, day);
    assert.ok(perfect > early);
    assert.ok(early > late);
    assert.equal(pointsFromLeaderboard(early), 7);
    assert.equal(pointsFromLeaderboard(perfect), 10);
  });

  it('turns an ascending Redis rank into place 1 for the best score', () => {
    assert.equal(placeFromRank(4, 5), 1);
    assert.equal(placeFromRank(0, 5), 5);
    assert.equal(placeFromRank(0, 1), 1);
    assert.equal(placeFromRank(null, 5), null);
    assert.equal(placeFromRank(5, 5), null);
  });
});
