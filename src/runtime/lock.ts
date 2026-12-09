import { redis } from '@devvit/web/server';

/**
 * Returns the token only when this caller holds the key. A failed NX set leaves
 * the previous token in place, which the follow-up read detects.
 */
export async function acquireLock(key: string, ttlMs: number): Promise<string | null> {
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  try {
    await redis.set(key, token, {
      nx: true,
      expiration: new Date(Date.now() + Math.max(ttlMs, 1000)),
    });
  } catch (error) {
    const current = await redis.get(key);
    if (current && current !== token) return null;
    throw error;
  }
  const current = await redis.get(key);
  return current === token ? token : null;
}

export async function releaseLock(key: string, token: string): Promise<void> {
  try {
    const current = await redis.get(key);
    if (current === token) await redis.del(key);
  } catch (error) {
    console.error('Could not release a lock', error instanceof Error ? error.message : 'unknown');
  }
}
