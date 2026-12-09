import { reddit, redis } from '@devvit/web/server';
import type { T2 } from '@devvit/shared-types/tid.js';
import { leaderboardScore, placeFromRank, pointsFromLeaderboard } from '../game/board.ts';
import type { LeaderboardRow } from '../game/view.ts';
import { isUserId } from '../game/streak.ts';
import { RETENTION_SECONDS, utcDayStart } from '../game/time.ts';
import { KEYS } from './keys.ts';

const TOP_ROWS = 5;

type RankedMember = { member: string; score: number };

function rankedMembers(value: unknown): RankedMember[] {
  if (!Array.isArray(value)) return [];
  const rows: RankedMember[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (typeof record['member'] !== 'string' || typeof record['score'] !== 'number') continue;
    rows.push({ member: record['member'], score: record['score'] });
  }
  return rows;
}

async function labelFor(userId: string, selfId: string | undefined): Promise<string> {
  if (selfId && userId === selfId) return 'You';
  if (!isUserId(userId)) return 'Player';
  try {
    const user = await reddit.getUserById(userId as T2);
    const name = user?.username.trim();
    if (!name || name === '[deleted]') return 'Player';
    return `u/${name}`;
  } catch (error) {
    console.error('Could not read a leaderboard name', error instanceof Error ? error.message : 'unknown');
    return 'Player';
  }
}

export async function ensureScore(date: string, userId: string, points: number, finishedAtMs: number): Promise<void> {
  const key = KEYS.board(date);
  const existing = await redis.zScore(key, userId);
  if (typeof existing === 'number') return;
  await recordScore(date, userId, points, finishedAtMs);
}

export async function recordScore(date: string, userId: string, points: number, finishedAtMs: number): Promise<void> {
  const dayStart = utcDayStart(date);
  if (dayStart === null) return;
  const key = KEYS.board(date);
  await redis.zAdd(key, { member: userId, score: leaderboardScore(points, finishedAtMs, dayStart) });
  await redis.expire(key, RETENTION_SECONDS);
}

export async function readBoard(date: string, selfId: string | undefined): Promise<{ rows: LeaderboardRow[]; yourPlace: number | null }> {
  const key = KEYS.board(date);
  try {
    const range = await redis.zRange(key, 0, TOP_ROWS - 1, { by: 'rank', reverse: true });
    const ranked = rankedMembers(range);
    const rows: LeaderboardRow[] = [];
    for (let index = 0; index < ranked.length; index++) {
      const row = ranked[index];
      if (!row) continue;
      rows.push({
        place: index + 1,
        label: await labelFor(row.member, selfId),
        points: pointsFromLeaderboard(row.score),
        you: selfId !== undefined && row.member === selfId,
      });
    }
    let yourPlace: number | null = null;
    if (selfId) {
      const rank = await redis.zRank(key, selfId);
      const total = await redis.zCard(key);
      yourPlace = placeFromRank(typeof rank === 'number' ? rank : null, total);
    }
    return { rows, yourPlace };
  } catch (error) {
    console.error('Could not read the leaderboard', error instanceof Error ? error.message : 'unknown');
    return { rows: [], yourPlace: null };
  }
}
