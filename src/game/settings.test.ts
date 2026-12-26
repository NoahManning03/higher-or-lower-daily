import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  dailyCron,
  flairError,
  minScoreError,
  minScoreGapError,
  parseFlairList,
  readGameSettings,
  settingsFingerprint,
} from './settings.ts';
import { RETENTION_DAYS } from './time.ts';

describe('settings', () => {
  it('defaults to no auto-post, midnight UTC, a month, a minimum score of 1, and no score gap', () => {
    const settings = readGameSettings({
      autoPost: undefined,
      hour: undefined,
      sticky: 'nope',
      lookback: '',
      minScore: -4,
      minScoreGap: -1,
      excludeFlairs: 12,
    });
    assert.deepEqual(settings, {
      autoPost: false,
      hour: 0,
      sticky: false,
      lookback: 'month',
      minScore: 1,
      minScoreGap: 0,
      excludeFlairs: [],
    });
    assert.equal(dailyCron(0), '0 0 * * *');
    assert.equal(dailyCron(14), '0 14 * * *');
    assert.equal(RETENTION_DAYS, 30);
  });

  it('parses flairs as exact case-insensitive names', () => {
    assert.deepEqual(parseFlairList(' Art, News, art '), ['art', 'news']);
    assert.deepEqual(parseFlairList(''), []);
    assert.equal(flairError('x'.repeat(301)), 'Enter a comma-separated list, 300 characters or fewer.');
    assert.equal(minScoreError(1.5), 'Enter a whole number from 0 to 1,000,000.');
    assert.equal(minScoreError(0), null);
  });

  it('accepts a minimum score gap of 0 and rejects a fraction or a negative gap', () => {
    const settings = readGameSettings({
      autoPost: false,
      hour: 0,
      sticky: false,
      lookback: 'month',
      minScore: 1,
      minScoreGap: 25,
      excludeFlairs: '',
    });
    assert.equal(settings.minScoreGap, 25);
    assert.equal(minScoreGapError(0), null);
    assert.equal(minScoreGapError(1.5), 'Enter a whole number from 0 to 1,000,000.');
    assert.equal(minScoreGapError(-3), 'Enter a whole number from 0 to 1,000,000.');
  });

  it('changes the miss-cache fingerprint when the pool settings change', () => {
    const base = settingsFingerprint({ lookback: 'month', minScore: 1, minScoreGap: 0, excludeFlairs: ['news'] });
    const changed = settingsFingerprint({ lookback: 'year', minScore: 1, minScoreGap: 0, excludeFlairs: ['news'] });
    const gapped = settingsFingerprint({ lookback: 'month', minScore: 1, minScoreGap: 10, excludeFlairs: ['news'] });
    assert.notEqual(base, changed);
    assert.notEqual(base, gapped);
  });
});
