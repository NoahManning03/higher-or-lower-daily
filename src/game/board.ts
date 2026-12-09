import { ROUNDS } from './score.ts';

/** Room for one second-resolution tie break inside a UTC day. */
const TIE_SPAN = 100_000;

/**
 * Higher composite scores rank first. The point total is the main key.
 * An earlier finish ranks above a later finish with the same points.
 */
export function leaderboardScore(points: number, finishedAtMs: number, dayStartMs: number): number {
  const safePoints = Math.max(0, Math.min(ROUNDS, Math.trunc(points)));
  const elapsed = Math.floor((finishedAtMs - dayStartMs) / 1000);
  const clamped = Math.max(0, Math.min(TIE_SPAN - 1, elapsed));
  return safePoints * TIE_SPAN + (TIE_SPAN - 1 - clamped);
}

export function pointsFromLeaderboard(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(ROUNDS, Math.floor(score / TIE_SPAN)));
}

/**
 * Redis ZRANK is ascending: rank 0 has the lowest composite score (last place).
 * Place 1 is the best score.
 */
export function placeFromRank(ascendingRank: number | null, totalPlayers: number): number | null {
  if (ascendingRank === null || !Number.isInteger(ascendingRank)) return null;
  if (!Number.isInteger(totalPlayers) || totalPlayers <= 0) return null;
  if (ascendingRank < 0 || ascendingRank >= totalPlayers) return null;
  return totalPlayers - ascendingRank;
}
