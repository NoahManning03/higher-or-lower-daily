import { settings } from '@devvit/web/server';
import { readGameSettings, type GameSettings } from '../game/settings.ts';

async function readSetting(name: string): Promise<unknown> {
  try {
    return await settings.get(name);
  } catch (error) {
    console.error(`Could not read setting ${name}`, error instanceof Error ? error.message : 'unknown');
    return undefined;
  }
}

export async function readSettings(): Promise<GameSettings> {
  const [autoPost, hour, sticky, lookback, minScore, minScoreGap, excludeFlairs] = await Promise.all([
    readSetting('autoPost'),
    readSetting('postHour'),
    readSetting('stickyPost'),
    readSetting('lookback'),
    readSetting('minScore'),
    readSetting('minScoreGap'),
    readSetting('excludeFlairs'),
  ]);
  return readGameSettings({ autoPost, hour, sticky, lookback, minScore, minScoreGap, excludeFlairs });
}
