import { serve } from '@hono/node-server';
import { context, createServer, getServerPort } from '@devvit/web/server';
import type { TaskRequest, TaskResponse } from '@devvit/web/server';
import type {
  MenuItemRequest,
  OnAppInstallRequest,
  OnAppUpgradeRequest,
  SettingsValidationRequest,
  SettingsValidationResponse,
  TriggerResponse,
  UiResponse,
} from '@devvit/web/shared';
import { Hono } from 'hono';
import { parseGuess } from './game/score.ts';
import {
  booleanError,
  flairError,
  hourError,
  lookbackError,
  minScoreError,
  minScoreGapError,
  parseBoolean,
  parseHour,
} from './game/settings.ts';
import { errorView } from './game/view.ts';
import { currentView, guessView, replayPractice, type PlayViewOptions } from './runtime/play.ts';
import { createDailyPost } from './runtime/post.ts';
import { ensureDailySchedule, requestScheduleUpdate } from './runtime/schedule.ts';
import { sendInstallWelcome } from './runtime/welcome.ts';

const app = new Hono();

function playOptions(body: unknown): PlayViewOptions {
  if (!body || typeof body !== 'object') return {};
  return { checkModerators: (body as { mode?: unknown }).mode !== 'inline' };
}

app.post('/api/state', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json(await currentView(Date.now(), playOptions(body)));
  } catch (error) {
    console.error('Could not load the game', error instanceof Error ? error.message : 'unknown');
    return c.json(errorView('Could not load the game. Try again in a minute.', Date.now(), context.subredditName));
  }
});

app.post('/api/guess', async (c) => {
  const body = await c.req.json<{ choice?: unknown; mode?: unknown }>().catch(() => ({ choice: undefined }));
  const guess = parseGuess(body.choice);
  if (!guess) {
    return c.json(errorView('Choose Higher or Lower.', Date.now(), context.subredditName), 400);
  }
  try {
    return c.json(await guessView(guess, Date.now(), playOptions(body)));
  } catch (error) {
    console.error('Could not save a guess', error instanceof Error ? error.message : 'unknown');
    return c.json(errorView('Could not save that guess. Try again in a minute.', Date.now(), context.subredditName));
  }
});

app.post('/api/practice/replay', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json(await replayPractice(Date.now(), playOptions(body)));
  } catch (error) {
    console.error('Could not restart practice', error instanceof Error ? error.message : 'unknown');
    return c.json(errorView('Could not start another practice round. Try again in a minute.', Date.now(), context.subredditName));
  }
});

app.post('/internal/menu/create-post', async (c) => {
  await c.req.json<MenuItemRequest>();
  const result = await createDailyPost('menu');
  if (!result.ok && result.reason === 'busy') {
    return c.json<UiResponse>({
      showToast: { text: "Today's post is already being created.", appearance: 'neutral' },
    });
  }
  if (!result.ok) {
    return c.json<UiResponse>({
      showToast: { text: 'Could not create the post. Try again in a minute.', appearance: 'neutral' },
    });
  }
  if (result.action === 'exists') {
    return c.json<UiResponse>({
      showToast: { text: "Today's post is already up.", appearance: 'neutral' },
      ...(result.url ? { navigateTo: result.url } : {}),
    });
  }
  if (result.action === 'skipped') {
    return c.json<UiResponse>({
      showToast: { text: 'Daily auto-post is off.', appearance: 'neutral' },
    });
  }
  const text = result.pinned
    ? "Pinned today's Higher or Lower post."
    : result.pinFailed
      ? 'Created the post. Pin it from the post menu if it is not at the top.'
      : "Created today's Higher or Lower post.";
  return c.json<UiResponse>({
    showToast: {
      text,
      appearance: result.pinned ? 'success' : 'neutral',
    },
    ...(result.url ? { navigateTo: result.url } : {}),
  });
});

app.post('/internal/scheduler/daily-post', async (c) => {
  await c.req.json<TaskRequest>();
  const result = await createDailyPost('schedule');
  if (!result.ok) console.error('Scheduled post was not created', result.reason);
  return c.json<TaskResponse>({});
});

app.post('/internal/scheduler/apply-schedule', async (c) => {
  await c.req.json<TaskRequest>();
  try {
    await ensureDailySchedule();
  } catch (error) {
    console.error('Delayed schedule refresh failed', error instanceof Error ? error.message : 'unknown');
  }
  return c.json<TaskResponse>({});
});

app.post('/internal/triggers/on-app-install', async (c) => {
  const body = await c.req.json<OnAppInstallRequest>();
  const name = body.subreddit?.name ?? context.subredditName;
  console.log(`Higher or Lower installed on r/${name}`);
  try {
    await ensureDailySchedule();
  } catch (error) {
    console.error('Install schedule failed', error instanceof Error ? error.message : 'unknown');
  }
  try {
    await sendInstallWelcome();
  } catch (error) {
    console.error('Welcome modmail failed', error instanceof Error ? error.message : 'unknown');
  }
  return c.json<TriggerResponse>({});
});

app.post('/internal/triggers/on-app-upgrade', async (c) => {
  await c.req.json<OnAppUpgradeRequest>();
  // The welcome Mod Discussion is sent from the install trigger only.
  try {
    await ensureDailySchedule();
  } catch (error) {
    console.error('Upgrade schedule failed', error instanceof Error ? error.message : 'unknown');
  }
  return c.json<TriggerResponse>({});
});

app.post('/internal/settings/validate-auto-post', async (c) => {
  const { value } = await c.req.json<SettingsValidationRequest<boolean>>();
  const error = booleanError(value);
  if (error) return c.json<SettingsValidationResponse>({ success: false, error });
  try {
    await requestScheduleUpdate({ autoPost: parseBoolean(value, false) });
  } catch (scheduleError) {
    console.error('Could not apply the auto-post setting yet', scheduleError instanceof Error ? scheduleError.message : 'unknown');
  }
  return c.json<SettingsValidationResponse>({ success: true });
});

app.post('/internal/settings/validate-hour', async (c) => {
  const { value } = await c.req.json<SettingsValidationRequest<string | string[]>>();
  const error = hourError(value);
  if (error) return c.json<SettingsValidationResponse>({ success: false, error });
  const hour = parseHour(value);
  if (hour === undefined) return c.json<SettingsValidationResponse>({ success: false, error: 'Choose an hour from 0 to 23 UTC.' });
  try {
    await requestScheduleUpdate({ hour });
  } catch (scheduleError) {
    console.error('Could not apply the post hour yet', scheduleError instanceof Error ? scheduleError.message : 'unknown');
  }
  return c.json<SettingsValidationResponse>({ success: true });
});

app.post('/internal/settings/validate-sticky', async (c) => {
  const { value } = await c.req.json<SettingsValidationRequest<boolean>>();
  return c.json<SettingsValidationResponse>(validationBody(booleanError(value)));
});

app.post('/internal/settings/validate-lookback', async (c) => {
  const { value } = await c.req.json<SettingsValidationRequest<string | string[]>>();
  return c.json<SettingsValidationResponse>(validationBody(lookbackError(value)));
});

app.post('/internal/settings/validate-min-score', async (c) => {
  const { value } = await c.req.json<SettingsValidationRequest<number>>();
  return c.json<SettingsValidationResponse>(validationBody(minScoreError(value)));
});

app.post('/internal/settings/validate-min-score-gap', async (c) => {
  const { value } = await c.req.json<SettingsValidationRequest<number>>();
  return c.json<SettingsValidationResponse>(validationBody(minScoreGapError(value)));
});

app.post('/internal/settings/validate-flairs', async (c) => {
  const { value } = await c.req.json<SettingsValidationRequest<string>>();
  return c.json<SettingsValidationResponse>(validationBody(flairError(value)));
});

function validationBody(error: string | null): SettingsValidationResponse {
  if (error) return { success: false, error };
  return { success: true };
}

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
