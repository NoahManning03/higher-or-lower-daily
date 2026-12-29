import { hashString } from './seed.ts';

export const DEFAULT_HOUR = 0;
export const DEFAULT_LOOKBACK = 'month' as const;
export const DEFAULT_MIN_SCORE = 1;
export const DEFAULT_MIN_SCORE_GAP = 0;
export const MAX_MIN_SCORE = 1_000_000;
export const MAX_MIN_SCORE_GAP = 1_000_000;
export const MAX_FLAIR_SETTING = 300;

export type Lookback = 'month' | 'year';

export type GameSettings = {
  autoPost: boolean;
  hour: number;
  sticky: boolean;
  lookback: Lookback;
  minScore: number;
  minScoreGap: number;
  excludeFlairs: string[];
};

export function parseInteger(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isInteger(parsed)) return parsed;
  }
  return undefined;
}

/**
 * A Devvit select value is `string[]`. The settings bridge also wraps a
 * default into a one-element array before validation. A plain string or
 * number is still accepted. An empty array, or more than one choice, is
 * not a single selection.
 */
function selectScalar(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.length === 1 ? value[0] : undefined;
}

export function parseHour(value: unknown): number | undefined {
  const hour = parseInteger(selectScalar(value));
  if (hour === undefined || hour < 0 || hour > 23) return undefined;
  return hour;
}

export function parseLookback(value: unknown): Lookback | undefined {
  const lookback = selectScalar(value);
  if (lookback === 'month' || lookback === 'year') return lookback;
  return undefined;
}

export function parseMinScore(value: unknown): number | undefined {
  const score = parseInteger(value);
  if (score === undefined || score < 0 || score > MAX_MIN_SCORE) return undefined;
  return score;
}

export function parseMinScoreGap(value: unknown): number | undefined {
  const gap = parseInteger(value);
  if (gap === undefined || gap < 0 || gap > MAX_MIN_SCORE_GAP) return undefined;
  return gap;
}

export function parseBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

/**
 * Comma-separated flair text. Matching is exact and case-insensitive.
 * A flair whose text itself contains a comma cannot be listed, because the
 * setting is a single comma-separated string.
 * Returns null when the value is not a string or is too long.
 */
export function parseFlairList(value: unknown): string[] | null {
  if (value == null) return [];
  if (typeof value !== 'string') return null;
  if (value.length > MAX_FLAIR_SETTING) return null;
  const seen = new Set<string>();
  for (const part of value.split(',')) {
    const text = part.trim().toLowerCase();
    if (text) seen.add(text);
  }
  return [...seen];
}

export function hourError(value: unknown): string | null {
  return parseHour(value) === undefined ? 'Choose an hour from 0 to 23 UTC.' : null;
}

export function lookbackError(value: unknown): string | null {
  return parseLookback(value) === undefined ? 'Choose month or year.' : null;
}

export function minScoreError(value: unknown): string | null {
  if (parseMinScore(value) === undefined) {
    return `Enter a whole number from 0 to ${MAX_MIN_SCORE.toLocaleString('en-US')}.`;
  }
  return null;
}

export function minScoreGapError(value: unknown): string | null {
  if (parseMinScoreGap(value) === undefined) {
    return `Enter a whole number from 0 to ${MAX_MIN_SCORE_GAP.toLocaleString('en-US')}.`;
  }
  return null;
}

export function flairError(value: unknown): string | null {
  if (parseFlairList(value) === null) {
    return `Enter a comma-separated list, ${MAX_FLAIR_SETTING} characters or fewer.`;
  }
  return null;
}

export function booleanError(value: unknown): string | null {
  if (typeof value === 'boolean' || value === 'true' || value === 'false') return null;
  return 'Choose on or off.';
}

/** UNIX cron: minute hour day-of-month month day-of-week. Fires once a day. */
export function dailyCron(hour: number): string {
  return `0 ${hour} * * *`;
}

export function settingsFingerprint(
  settings: Pick<GameSettings, 'lookback' | 'minScore' | 'minScoreGap' | 'excludeFlairs'>,
): string {
  return hashString(
    `${settings.lookback}|${settings.minScore}|${settings.minScoreGap}|${settings.excludeFlairs.join('\n')}`,
  ).toString(36);
}

export function readGameSettings(raw: {
  autoPost: unknown;
  hour: unknown;
  sticky: unknown;
  lookback: unknown;
  minScore: unknown;
  minScoreGap: unknown;
  excludeFlairs: unknown;
}): GameSettings {
  return {
    autoPost: parseBoolean(raw.autoPost, false),
    hour: parseHour(raw.hour) ?? DEFAULT_HOUR,
    sticky: parseBoolean(raw.sticky, false),
    lookback: parseLookback(raw.lookback) ?? DEFAULT_LOOKBACK,
    minScore: parseMinScore(raw.minScore) ?? DEFAULT_MIN_SCORE,
    minScoreGap: parseMinScoreGap(raw.minScoreGap) ?? DEFAULT_MIN_SCORE_GAP,
    excludeFlairs: parseFlairList(raw.excludeFlairs) ?? [],
  };
}
