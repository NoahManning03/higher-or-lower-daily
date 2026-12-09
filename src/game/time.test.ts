import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MONTH_WINDOW_MS, YEAR_WINDOW_MS, lookbackWindowMs, widenWindows } from './time.ts';

describe('widenWindows', () => {
  it('goes month, year, all time from a month setting', () => {
    assert.deepEqual(widenWindows('month'), ['month', 'year', 'all']);
  });

  it('goes year, all time from a year setting', () => {
    assert.deepEqual(widenWindows('year'), ['year', 'all']);
  });

  it('has no age limit for all time', () => {
    assert.equal(lookbackWindowMs('month'), MONTH_WINDOW_MS);
    assert.equal(lookbackWindowMs('year'), YEAR_WINDOW_MS);
    assert.equal(lookbackWindowMs('all'), Number.POSITIVE_INFINITY);
  });
});
