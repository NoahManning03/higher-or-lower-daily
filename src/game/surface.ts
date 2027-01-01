import { formatScore } from './score.ts';
import type { GameView } from './view.ts';

/** Key in devvit.json `post.entrypoints` for the recap and leaderboard. */
export const EXPANDED_ENTRY = 'expanded';

export type SurfaceMode = 'inline' | 'expanded';

export type SurfaceBanner = {
  tone: 'good' | 'bad';
  text: string;
};

/**
 * What one mode of the post renders. The inline card has to fit in 360px
 * with no internal scrolling, so the recap, round list, and leaderboard
 * stay behind an expanded-mode button.
 */
export type Surface = {
  mode: SurfaceMode;
  scoreLabel: string;
  /** Community and streak. The client adds the live countdown beside this. */
  meta: string;
  banner: SurfaceBanner | null;
  notice: string;
  /**
   * Longer explanation shown after the guess buttons. Used so a practice
   * round can keep Higher and Lower on screen before the moderator note.
   */
  detail: string;
  showCards: boolean;
  showQuestion: boolean;
  question: string;
  progressLine: string;
  showGuessButtons: boolean;
  resultLine: string;
  showRecap: boolean;
  /** Moderator install URL, only after a finished round in expanded mode. */
  showInstallLink: boolean;
  /** Open today's verified post from a closed older daily post. */
  showTodayPost: boolean;
  showRounds: boolean;
  showLeaderboard: boolean;
  leaderboardNote: string;
  /** Empty when this mode has no button that opens the expanded entry. */
  expandLabel: string;
  showRefresh: boolean;
  showReplay: boolean;
  showCountdown: boolean;
};

const INLINE_UNAVAILABLE = 'Not enough posts for today’s puzzle.';
const INLINE_PRACTICE = 'Practice round · made-up sample posts and scores.';
const INLINE_PRACTICE_LOGIN = 'Practice round · log in to play the sample posts.';
export const GUESS_QUESTION = 'Does the next post have a higher or lower score?';

export function surfaceFor(view: GameView, mode: SurfaceMode): Surface {
  const playing = view.status === 'ready' && view.anchor !== null && view.challenge !== null;
  const finished = view.status === 'done' || view.recap !== '';
  const hasBoard = !view.practice && (view.leaderboard.length > 0 || view.yourPlace !== null);
  const inline = mode === 'inline';
  const scored = view.status === 'ready' || view.status === 'done';

  return {
    mode,
    scoreLabel: scored ? `Score ${view.points}/${view.total}` : view.date,
    meta: metaLine(view, mode),
    banner: bannerFor(view),
    notice: noticeFor(view, mode, finished, playing),
    detail: detailFor(view, mode, playing),
    showCards: playing,
    showQuestion: playing,
    question: playing ? GUESS_QUESTION : '',
    progressLine: playing && view.results.length > 0 ? marks(view.results) : '',
    showGuessButtons: playing,
    resultLine: finished && inline ? resultLine(view) : '',
    showRecap: !inline && view.recap !== '',
    showInstallLink: !inline && view.showInstallLink,
    showTodayPost: view.status === 'closed' && view.todayPostUrl !== '',
    showRounds: !inline && view.rounds.length > 0,
    showLeaderboard: !inline && hasBoard,
    leaderboardNote: !inline && playing && !hasBoard && !view.practice ? 'Today’s leaderboard appears after you finish.' : '',
    expandLabel: inline ? expandLabel(view, playing, finished, hasBoard) : '',
    showRefresh: view.status === 'error' || view.status === 'unavailable',
    showReplay: view.practice && finished,
    showCountdown: view.showCountdown,
  };
}

function metaLine(view: GameView, mode: SurfaceMode): string {
  const where = view.subreddit ? `r/${view.subreddit}` : 'This community';
  if (view.status === 'error') return where;
  if (view.practice) {
    if (mode === 'inline') return `Practice · ${where}`;
    return `${where} · ${view.date} · Practice`;
  }
  const streak = view.streak > 0 ? `Streak ${view.streak}` : 'No streak yet';
  if (mode === 'inline') return `${streak} · ${where}`;
  return `${where} · ${view.date} · ${streak}`;
}

function noticeFor(view: GameView, mode: SurfaceMode, finished: boolean, playing: boolean): string {
  if (mode === 'inline') return inlineNotice(view, finished);
  if (view.practice && playing) return INLINE_PRACTICE;
  return view.message;
}

function detailFor(view: GameView, mode: SurfaceMode, playing: boolean): string {
  if (mode === 'expanded' && view.practice && playing) return view.message;
  return '';
}

function inlineNotice(view: GameView, finished: boolean): string {
  if (view.status === 'closed') return view.message;
  if (finished) return '';
  if (view.practice && view.status === 'login') return INLINE_PRACTICE_LOGIN;
  if (view.practice) return INLINE_PRACTICE;
  if (view.status === 'unavailable') return INLINE_UNAVAILABLE;
  return view.message;
}

function expandLabel(view: GameView, playing: boolean, finished: boolean, hasBoard: boolean): string {
  if (view.practice && finished) return 'See practice recap';
  if (view.practice && (playing || view.status === 'login')) return 'Why no daily puzzle?';
  if (finished) return 'See recap & leaderboard';
  if (playing) return 'Leaderboard';
  if (view.status === 'unavailable') return 'See details';
  if (hasBoard) return 'See leaderboard';
  return '';
}

function resultLine(view: GameView): string {
  if (view.practice) return `Practice score ${view.points}/${view.total} · does not count`;
  const streak = view.streak > 0 ? `Streak ${view.streak}` : 'No streak yet';
  return `You scored ${view.points}/${view.total} · ${streak}`;
}

function marks(results: GameView['results']): string {
  const right = results.filter((result) => result === 'correct').length;
  return `${results.map((result) => (result === 'correct' ? '✓' : '✗')).join(' ')} · ${right} right`;
}

function bannerFor(view: GameView): SurfaceBanner | null {
  if (view.lastCorrect === null || view.revealedScore === null) return null;
  return {
    tone: view.lastCorrect ? 'good' : 'bad',
    text: view.lastCorrect
      ? `Correct. The score was ${formatScore(view.revealedScore)}.`
      : `Not quite. The score was ${formatScore(view.revealedScore)}.`,
  };
}
