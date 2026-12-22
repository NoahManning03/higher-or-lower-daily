export const DAILY_POST_JOB = 'daily-post';
export const APPLY_SCHEDULE_JOB = 'apply-schedule';

export const KEYS = {
  puzzle: (date: string) => `puzzle:${date}`,
  miss: (date: string, fingerprint: string) => `puzzle:${date}:miss:${fingerprint}`,
  /** Survives puzzle expiry so an old post can tell a real daily set from a practice-only date. */
  kind: (date: string) => `puzzle:${date}:kind`,
  play: (date: string, userId: string) => `play:${date}:${userId}`,
  practice: (date: string, userId: string) => `practice:${date}:${userId}`,
  streak: (userId: string) => `streak:${userId}`,
  board: (date: string) => `board:${date}`,
  post: (date: string) => `post:${date}`,
  postLock: (date: string) => `lock:post:${date}`,
  playLock: (date: string, userId: string) => `lock:play:${date}:${userId}`,
  practiceLock: (date: string, userId: string) => `lock:practice:${date}:${userId}`,
  reconcileLock: 'lock:schedule',
  welcomeSent: 'welcome:sent',
  welcomeLock: 'lock:welcome',
} as const;
