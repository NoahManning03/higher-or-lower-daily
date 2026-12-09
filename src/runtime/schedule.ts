import { ScheduledActionManager, scheduler, type ScheduledCronJob, type ScheduledJob } from '@devvit/web/server';
import { dailyCron } from '../game/settings.ts';
import { APPLY_SCHEDULE_JOB, DAILY_POST_JOB, KEYS } from './keys.ts';
import { acquireLock } from './lock.ts';
import { readSettings } from './settings.ts';

function isDailyCron(job: ScheduledJob | ScheduledCronJob): job is ScheduledCronJob {
  return job.name === DAILY_POST_JOB && 'cron' in job;
}

async function cancelJob(id: string): Promise<void> {
  try {
    await scheduler.cancelJob(id);
  } catch (error) {
    console.error('Could not cancel a daily post schedule', error instanceof Error ? error.message : 'unknown');
  }
}

/**
 * Keep a single daily cron when auto-post is on, and none when it is off.
 * The hour is UTC. Auto-post is off until a moderator turns it on.
 */
export async function ensureDailySchedule(override?: { autoPost?: boolean; hour?: number }): Promise<void> {
  const saved = await readSettings();
  const autoPost = override?.autoPost ?? saved.autoPost;
  const hour = override?.hour ?? saved.hour;
  const cron = dailyCron(hour);
  const jobs = await scheduler.listJobs([ScheduledActionManager.USER]);
  const daily = jobs.filter(isDailyCron);

  if (!autoPost) {
    for (const job of daily) await cancelJob(job.id);
    return;
  }

  const matching = daily.filter((job) => job.cron === cron);
  const stale = daily.filter((job) => job.cron !== cron);
  for (const job of stale) await cancelJob(job.id);
  const keep = matching[0];
  if (keep) {
    for (const extra of matching.slice(1)) await cancelJob(extra.id);
    return;
  }

  await scheduler.runJob({
    name: DAILY_POST_JOB,
    cron,
    data: { v: 1 },
  });
}

/** Apply the new hour or switch, then read the saved settings again after the form finishes. */
export async function requestScheduleUpdate(override?: { autoPost?: boolean; hour?: number }): Promise<void> {
  await ensureDailySchedule(override);
  const locked = await acquireLock(KEYS.reconcileLock, 30_000);
  if (!locked) return;
  try {
    await scheduler.runJob({
      name: APPLY_SCHEDULE_JOB,
      runAt: new Date(Date.now() + 20_000),
      data: {},
    });
  } catch (error) {
    console.error('Could not queue a schedule refresh', error instanceof Error ? error.message : 'unknown');
  }
}
