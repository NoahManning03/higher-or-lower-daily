import { isGameView, type GameView } from '../game/view.ts';

/** Whole load, including one retry, stays within this budget. */
export const CLIENT_FETCH_BUDGET_MS = 20_000;
/** One attempt, including a hung response body, must finish within this. */
export const CLIENT_ATTEMPT_TIMEOUT_MS = 9_000;
/** Short pause before the single automatic retry. */
export const CLIENT_RETRY_BACKOFF_MS = 500;

export type FetchGameOptions = {
  fetchImpl?: typeof fetch;
  budgetMs?: number;
  attemptTimeoutMs?: number;
  backoffMs?: number;
  retries?: number;
};

/**
 * Load a game view. The first failure waits briefly and tries once more.
 * Each attempt times out even if the response body never finishes.
 */
export async function fetchGameViewWithRetry(
  path: string,
  body: unknown,
  options: FetchGameOptions = {},
): Promise<GameView> {
  const budgetMs = options.budgetMs ?? CLIENT_FETCH_BUDGET_MS;
  const attemptTimeoutMs = options.attemptTimeoutMs ?? CLIENT_ATTEMPT_TIMEOUT_MS;
  const backoffMs = options.backoffMs ?? CLIENT_RETRY_BACKOFF_MS;
  const retries = options.retries ?? 1;
  const started = Date.now();
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const remaining = budgetMs - (Date.now() - started);
    if (remaining <= 0) break;
    try {
      return await fetchGameViewOnce(path, body, Math.min(attemptTimeoutMs, remaining), options.fetchImpl ?? fetch);
    } catch (error) {
      lastError = error;
      if (attempt >= retries) break;
      const afterAttempt = budgetMs - (Date.now() - started);
      if (afterAttempt <= backoffMs) break;
      await sleep(backoffMs);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Could not load the game');
}

/** One request. Guess and replay use this so a retry cannot submit twice. */
export async function fetchGameViewOnce(
  path: string,
  body: unknown,
  timeoutMs = CLIENT_ATTEMPT_TIMEOUT_MS,
  fetchImpl: typeof fetch = fetch,
): Promise<GameView> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new Error('timeout'));
    }, timeoutMs);
  });
  try {
    const work = (async () => {
      const response = await fetchImpl(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const payload: unknown = await response.json();
      if (!isGameView(payload)) throw new Error('unexpected response');
      return payload;
    })();
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
