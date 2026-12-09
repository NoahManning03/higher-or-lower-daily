import { previousUtcDate } from './time.ts';

export type StreakState = {
  streak: number;
  best: number;
  lastDate: string | null;
};

export function emptyStreak(): StreakState {
  return { streak: 0, best: 0, lastDate: null };
}

/**
 * A finished puzzle on a new UTC day continues the streak when yesterday was
 * the previous finish. The same day does not add another day. A gap resets to 1.
 */
export function updateStreak(state: StreakState, playedDate: string): StreakState {
  if (state.lastDate === playedDate) return state;
  const yesterday = previousUtcDate(playedDate);
  const continued = state.lastDate !== null && yesterday !== null && state.lastDate === yesterday;
  const streak = continued ? state.streak + 1 : 1;
  return {
    streak,
    best: Math.max(state.best, streak),
    lastDate: playedDate,
  };
}

export function isUserId(value: string | undefined): value is string {
  return typeof value === 'string' && /^t2_[A-Za-z0-9]+$/.test(value);
}

export function isPostId(value: string | undefined): value is string {
  return typeof value === 'string' && /^t3_[A-Za-z0-9]+$/.test(value);
}
