import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  dailyCron,
  flairError,
  minScoreError,
  parseFlairList,
  readGameSettings,
  settingsFingerprint,
} from './settings.ts';
import { RETENTION_DAYS } from './time.ts';

describe('settings', () => {
  it('defaults to no auto-post, midnight UTC, a month, and a minimum score of 1', () => {
    const settings = readGameSettings({
      autoPost: undefined,
      hour: undefined,
      sticky: 'nope',
      lookback: '',
      minScore: -4,
      excludeFlairs: 12,
    });
    assert.deepEqual(settings, {
      autoPost: false,
      hour: 0,
      sticky: false,
      lookback: 'month',
      minScore: 1,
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

  it('changes the miss-cache fingerprint when the pool settings change', () => {
    const base = settingsFingerprint({ lookback: 'month', minScore: 1, excludeFlairs: ['news'] });
    const changed = settingsFingerprint({ lookback: 'year', minScore: 1, excludeFlairs: ['news'] });
    assert.notEqual(base, changed);
  });
});
