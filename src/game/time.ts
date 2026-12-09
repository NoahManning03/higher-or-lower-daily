/** How long a saved puzzle, score, and leaderboard stay in Redis. */
export const RETENTION_DAYS = 30;
export const RETENTION_SECONDS = RETENTION_DAYS * 24 * 60 * 60;

/** Short cache so a community that is short on posts is not fetched on every open. */
export const MISS_TTL_SECONDS = 10 * 60;

const DAY_MS = 24 * 60 * 60 * 1000;
export const MONTH_WINDOW_MS = 30 * DAY_MS;
export const YEAR_WINDOW_MS = 365 * DAY_MS;

export function utcDateString(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** True only for a real UTC calendar day, such as 2026-12-09. */
export function isUtcDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) return false;
  return utcDateString(Date.UTC(year, month - 1, day)) === value;
}

export function utcDayStart(date: string): number | null {
  if (!isUtcDate(date)) return null;
  const [year, month, day] = date.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) return null;
  return Date.UTC(year, month - 1, day);
}

export function previousUtcDate(date: string): string | null {
  const start = utcDayStart(date);
  if (start === null) return null;
  return utcDateString(start - DAY_MS);
}

/** Milliseconds until the next 00:00 UTC, which is when the puzzle date rolls. */
export function msUntilNextPuzzle(nowMs: number): number {
  const next = utcDayStart(utcDateString(nowMs));
  if (next === null) return 0;
  const following = next + DAY_MS;
  return Math.max(0, following - nowMs);
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

/** Windows the selector understands. `all` has no age limit and is only used when widening. */
export type LookbackWindow = 'month' | 'year' | 'all';

export function lookbackWindowMs(lookback: LookbackWindow): number {
  if (lookback === 'all') return Number.POSITIVE_INFINITY;
  return lookback === 'year' ? YEAR_WINDOW_MS : MONTH_WINDOW_MS;
}

/**
 * The configured window first, then each wider one: month, year, all time.
 * Auto-widen tries these in order and stops at the first that yields a full set.
 */
export function widenWindows(lookback: 'month' | 'year'): LookbackWindow[] {
  return lookback === 'year' ? ['year', 'all'] : ['month', 'year', 'all'];
}
