import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { errorView } from '../game/view.ts';
import { fetchGameViewOnce, fetchGameViewWithRetry } from './fetchGame.ts';

const VIEW = errorView('Could not load the game. Try again in a minute.', Date.UTC(2026, 11, 10), 'example');

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function hang<T>(): Promise<T> {
  return new Promise(() => {});
}

describe('fetchGameViewWithRetry', () => {
  it('retries once after the first attempt times out and then succeeds', async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) return hang();
      return jsonResponse(VIEW);
    };
    const started = Date.now();
    const view = await fetchGameViewWithRetry('/api/state', { mode: 'inline' }, {
      fetchImpl,
      attemptTimeoutMs: 40,
      backoffMs: 20,
      budgetMs: 300,
    });
    assert.equal(view.status, 'error');
    assert.equal(calls, 2);
    assert.equal(Date.now() - started < 250, true);
  });

  it('retries after a hung response body and then succeeds', async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return {
          json: () => hang(),
        } as Response;
      }
      return jsonResponse(VIEW);
    };
    const view = await fetchGameViewWithRetry('/api/state', { mode: 'inline' }, {
      fetchImpl,
      attemptTimeoutMs: 40,
      backoffMs: 20,
      budgetMs: 300,
    });
    assert.equal(view.message, VIEW.message);
    assert.equal(calls, 2);
  });

  it('shows the failure when both attempts time out', async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return hang();
    };
    const started = Date.now();
    await assert.rejects(
      () =>
        fetchGameViewWithRetry('/api/state', { mode: 'inline' }, {
          fetchImpl,
          attemptTimeoutMs: 40,
          backoffMs: 20,
          budgetMs: 300,
        }),
      /timeout/,
    );
    assert.equal(calls, 2);
    assert.equal(Date.now() - started < 250, true);
  });
});

describe('fetchGameViewOnce', () => {
  it('times out when the response body never finishes', async () => {
    const fetchImpl: typeof fetch = async () =>
      ({
        json: () => hang(),
      }) as Response;
    const started = Date.now();
    await assert.rejects(() => fetchGameViewOnce('/api/state', { mode: 'inline' }, 40, fetchImpl), /timeout/);
    assert.equal(Date.now() - started < 200, true);
  });
});
