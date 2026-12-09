import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyStreak, isUserId, updateStreak } from './streak.ts';
import { formatCountdown, isUtcDate, msUntilNextPuzzle, previousUtcDate, utcDateString } from './time.ts';

describe('updateStreak', () => {
  it('starts at 1, continues across a UTC midnight, and resets after a gap', () => {
    const first = updateStreak(emptyStreak(), '2026-12-08');
    assert.deepEqual(first, { streak: 1, best: 1, lastDate: '2026-12-08' });
    const second = updateStreak(first, '2026-12-09');
    assert.deepEqual(second, { streak: 2, best: 2, lastDate: '2026-12-09' });
    const sameDay = updateStreak(second, '2026-12-09');
    assert.deepEqual(sameDay, second);
    const later = updateStreak(second, '2026-12-11');
    assert.deepEqual(later, { streak: 1, best: 2, lastDate: '2026-12-11' });
  });

  it('crosses month and leap-day boundaries', () => {
    assert.equal(previousUtcDate('2026-03-01'), '2026-02-28');
    assert.equal(previousUtcDate('2024-03-01'), '2024-02-29');
    assert.equal(previousUtcDate('2026-01-01'), '2025-12-31');
    const across = updateStreak({ streak: 4, best: 4, lastDate: '2024-02-29' }, '2024-03-01');
    assert.equal(across.streak, 5);
  });

  it('rejects a second finish on the same day even when the best is higher', () => {
    const state = { streak: 3, best: 9, lastDate: '2026-12-09' };
    assert.deepEqual(updateStreak(state, '2026-12-09'), state);
  });
});

describe('utc dates and countdown', () => {
  it('counts down to the next 00:00 UTC', () => {
    const almost = Date.UTC(2026, 11, 9, 23, 59, 0);
    assert.equal(utcDateString(almost), '2026-12-09');
    assert.equal(msUntilNextPuzzle(almost), 60_000);
    assert.equal(formatCountdown(60_000), '0h 01m 00s');
    const midnight = Date.UTC(2026, 11, 10, 0, 0, 0);
    assert.equal(msUntilNextPuzzle(midnight), 24 * 60 * 60 * 1000);
  });

  it('rejects calendar dates that do not exist', () => {
    assert.equal(isUtcDate('2026-12-09'), true);
    assert.equal(isUtcDate('2026-13-01'), false);
    assert.equal(isUtcDate('2026-02-29'), false);
    assert.equal(isUserId('t2_abc'), true);
    assert.equal(isUserId('alice'), false);
  });
});
