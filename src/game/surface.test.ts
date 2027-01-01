import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { applyGuess, emptyProgress, judge } from './score.ts';
import type { Puzzle } from './select.ts';
import { surfaceFor } from './surface.ts';
import { buildView, errorView, notEnoughMessage, practiceMessage, type GameView } from './view.ts';

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);

function puzzle(): Puzzle {
  return {
    date: '2026-12-09',
    subreddit: 'example',
    posts: Array.from({ length: 11 }, (_item, index) => ({
      id: `t3_${index}`,
      title: `Title ${index} with enough words to wrap onto a second line`,
      score: 1000 + index * 111,
      permalink: `/r/example/comments/${index}/`,
      thumbnailUrl: 'https://i.redd.it/a.png',
    })),
  };
}

const base = {
  puzzle: puzzle(),
  streak: { streak: 3, best: 4, lastDate: '2026-12-08' },
  nowMs: NOW,
  message: '',
  leaderboard: [{ place: 1, label: 'Ada', points: 9, you: false }],
  yourPlace: 2,
  lastCorrect: null,
  revealedScore: null,
  subreddit: 'r/example',
  date: '2026-12-09',
};

function finishedProgress() {
  let progress = emptyProgress();
  const posts = puzzle().posts;
  for (let index = 0; index < 10; index++) {
    const anchor = posts[index];
    const next = posts[index + 1];
    if (!anchor || !next) break;
    progress = applyGuess(progress, judge(anchor.score, next.score, index % 2 === 0 ? 'higher' : 'lower'));
  }
  return progress;
}

function assertInlineHidesLongContent(view: GameView): void {
  const inline = surfaceFor(view, 'inline');
  assert.equal(inline.showRecap, false);
  assert.equal(inline.showInstallLink, false);
  assert.equal(inline.showRounds, false);
  assert.equal(inline.showLeaderboard, false);
  assert.equal(JSON.stringify(inline).includes('🟩'), false);
  assert.equal(JSON.stringify(inline).includes('Title 0'), false);
}

describe('surfaceFor', () => {
  it('keeps a game in progress on the inline card and offers the leaderboard', () => {
    let progress = emptyProgress();
    progress = applyGuess(progress, 'correct');
    progress = applyGuess(progress, 'wrong');
    const view = buildView({
      ...base,
      status: 'ready',
      progress,
      leaderboard: [],
      yourPlace: null,
      lastCorrect: false,
      revealedScore: 1222,
    });
    const inline = surfaceFor(view, 'inline');
    assert.equal(inline.scoreLabel, 'Score 1/10');
    assert.equal(inline.showCards, true);
    assert.equal(inline.showQuestion, true);
    assert.equal(inline.question, 'Does the next post have a higher or lower score?');
    assert.equal(inline.showGuessButtons, true);
    assert.equal(inline.progressLine, '✓ ✗ · 1 right');
    assert.equal(inline.banner?.tone, 'bad');
    assert.match(inline.banner?.text ?? '', /1,222/);
    assert.equal(inline.expandLabel, 'Leaderboard');
    assert.equal(inline.resultLine, '');
    assert.match(inline.meta, /Streak 3/);
    assertInlineHidesLongContent(view);

    const expanded = surfaceFor(view, 'expanded');
    assert.equal(expanded.showCards, true);
    assert.equal(expanded.showQuestion, true);
    assert.equal(expanded.question, inline.question);
    assert.equal(expanded.scoreLabel, 'Score 1/10');
    assert.equal(expanded.showGuessButtons, true);
    assert.equal(expanded.expandLabel, '');
    assert.equal(expanded.showRecap, false);
    assert.equal(expanded.showInstallLink, false);
    assert.match(expanded.leaderboardNote, /after you finish/);
    assert.match(expanded.meta, /r\/example · 2026-12-09 · Streak 3/);
  });

  it('replaces the recap and leaderboard with one line and a button when inline', () => {
    const view = buildView({
      ...base,
      status: 'done',
      progress: finishedProgress(),
      message: 'That is today’s puzzle. The next one starts at 00:00 UTC.',
      lastCorrect: true,
      revealedScore: 2100,
    });
    const inline = surfaceFor(view, 'inline');
    assert.equal(inline.resultLine, 'You scored 5/10 · Streak 3');
    assert.equal(inline.expandLabel, 'See recap & leaderboard');
    assert.equal(inline.notice, '');
    assert.equal(inline.showCards, false);
    assert.equal(inline.showGuessButtons, false);
    assert.equal(inline.banner?.tone, 'good');
    assertInlineHidesLongContent(view);

    const expanded = surfaceFor(view, 'expanded');
    assert.equal(expanded.showRecap, true);
    assert.equal(expanded.showInstallLink, false);
    assert.equal(expanded.showRounds, true);
    assert.equal(expanded.showLeaderboard, true);
    assert.equal(expanded.expandLabel, '');
    assert.equal(expanded.resultLine, '');
    assert.match(expanded.notice, /next one starts/);
    assert.equal(expanded.leaderboardNote, '');
    assert.match(view.recap, /https:\/\/www\.reddit\.com\/r\/example\//);
    assert.equal(view.recap.includes('Title'), false);
    assert.equal(view.showInstallLink, false);

    const moderatorView = buildView({
      ...base,
      status: 'done',
      progress: finishedProgress(),
      message: 'That is today’s puzzle. The next one starts at 00:00 UTC.',
      lastCorrect: true,
      revealedScore: 2100,
      showInstallLink: true,
    });
    assert.equal(surfaceFor(moderatorView, 'inline').showInstallLink, false);
    assert.equal(surfaceFor(moderatorView, 'expanded').showInstallLink, true);
    assert.equal(surfaceFor(moderatorView, 'expanded').showRecap, true);
  });

  it('shows a today-post button on a closed older post when the server verified the URL', () => {
    const view = buildView({
      ...base,
      status: 'closed',
      progress: emptyProgress(),
      message: "This puzzle has closed. Today's Higher or Lower post is ready.",
      todayPostUrl: 'https://www.reddit.com/r/example/comments/today1/higher_or_lower/',
    });
    assert.equal(surfaceFor(view, 'inline').showTodayPost, true);
    assert.equal(surfaceFor(view, 'expanded').showTodayPost, true);
    assert.equal(surfaceFor(view, 'inline').notice, view.message);
    assert.equal(surfaceFor(view, 'inline').showCards, false);
  });

  it('uses the same finished summary when the puzzle has closed', () => {
    const view = buildView({
      ...base,
      status: 'closed',
      progress: finishedProgress(),
      message: 'You finished this puzzle. A new one starts at 00:00 UTC.',
      streak: { streak: 0, best: 0, lastDate: null },
    });
    const inline = surfaceFor(view, 'inline');
    assert.equal(inline.resultLine, 'You scored 5/10 · No streak yet');
    assert.equal(inline.expandLabel, 'See recap & leaderboard');
    assert.equal(inline.scoreLabel, view.date);
    assertInlineHidesLongContent(view);
    assert.equal(surfaceFor(view, 'expanded').showRecap, true);
    assert.equal(surfaceFor(view, 'expanded').showInstallLink, false);
    assert.equal(surfaceFor(view, 'inline').notice, view.message);
    assert.equal(surfaceFor(view, 'inline').showTodayPost, false);
    assert.equal(
      surfaceFor(
        buildView({
          ...base,
          status: 'closed',
          progress: finishedProgress(),
          message: 'You finished this puzzle. A new one starts at 00:00 UTC.',
          streak: { streak: 0, best: 0, lastDate: null },
          showInstallLink: true,
        }),
        'expanded',
      ).showInstallLink,
      true,
    );
  });

  it('shortens the empty state inline and keeps the moderator note for expanded mode', () => {
    const message = notEnoughMessage(0);
    const view = buildView({
      ...base,
      status: 'unavailable',
      puzzle: null,
      progress: null,
      message,
      leaderboard: [],
      yourPlace: null,
    });
    const inline = surfaceFor(view, 'inline');
    assert.equal(inline.notice, 'Not enough posts for today’s puzzle.');
    assert.equal(inline.notice.length < 80, true);
    assert.equal(inline.expandLabel, 'See details');
    assert.equal(inline.showRefresh, true);
    assert.equal(inline.showCards, false);
    assertInlineHidesLongContent(view);

    const expanded = surfaceFor(view, 'expanded');
    assert.equal(expanded.notice, message);
    assert.match(expanded.notice, /all time/);
    assert.equal(expanded.expandLabel, '');
    assert.equal(expanded.showRefresh, true);
  });

  it('shows a login or error without the leaderboard list inline', () => {
    const login = buildView({
      ...base,
      status: 'login',
      puzzle: null,
      progress: null,
      message: 'Log in to play. Everyone in the community gets the same puzzle, and your streak stays on your account.',
    });
    const inline = surfaceFor(login, 'inline');
    assert.equal(inline.notice, login.message);
    assert.equal(inline.expandLabel, 'See leaderboard');
    assert.equal(inline.showLeaderboard, false);
    assert.equal(surfaceFor(login, 'expanded').showLeaderboard, true);

    const error = errorView('Could not load the game. Try again in a minute.', NOW, 'example');
    const broken = surfaceFor(error, 'inline');
    assert.equal(broken.notice, error.message);
    assert.equal(broken.meta, 'r/example');
    assert.equal(broken.meta.includes('Streak'), false);
    assert.equal(broken.showRefresh, true);
    assert.equal(broken.expandLabel, '');
    assertInlineHidesLongContent(error);
  });

  it('labels a practice round inline and keeps the daily explanation for expanded mode', () => {
    const message = practiceMessage(0, false);
    const view = buildView({
      ...base,
      status: 'ready',
      progress: emptyProgress(),
      message,
      leaderboard: [],
      yourPlace: null,
      practice: true,
    });
    const inline = surfaceFor(view, 'inline');
    assert.equal(inline.notice, 'Practice round · made-up sample posts and scores.');
    assert.equal(inline.notice.length < 80, true);
    assert.match(inline.meta, /Practice/);
    assert.equal(inline.meta.includes('Streak'), false);
    assert.equal(inline.showCards, true);
    assert.equal(inline.showGuessButtons, true);
    assert.equal(inline.expandLabel, 'Why no daily puzzle?');
    assert.equal(inline.showReplay, false);
    assert.equal(inline.leaderboardNote, '');
    assertInlineHidesLongContent(view);

    const expanded = surfaceFor(view, 'expanded');
    assert.equal(expanded.notice, 'Practice round · made-up sample posts and scores.');
    assert.equal(expanded.detail, message);
    assert.match(expanded.detail, /0 posts qualified/);
    assert.match(expanded.detail, /needs 11 with different scores/);
    assert.match(expanded.meta, /Practice/);
    assert.equal(expanded.showGuessButtons, true);
    assert.equal(expanded.showQuestion, true);
    assert.equal(expanded.showLeaderboard, false);
    assert.equal(expanded.leaderboardNote, '');
    assert.equal(inline.showCountdown, true);
    assert.equal(inline.detail, '');
  });

  it('hides the countdown on an older practice post', () => {
    const view = buildView({
      ...base,
      status: 'ready',
      progress: emptyProgress(),
      message: practiceMessage(0, false, '2026-12-09'),
      practice: true,
      showCountdown: false,
    });
    assert.equal(surfaceFor(view, 'inline').showCountdown, false);
    assert.equal(surfaceFor(view, 'expanded').showCountdown, false);
    assert.equal(surfaceFor(view, 'inline').showCards, true);
  });

  it('tells a logged-out player to log in before a practice round', () => {
    const view = buildView({
      ...base,
      status: 'login',
      puzzle: null,
      progress: null,
      message: 'Log in to play a practice round. This community does not have enough posts for today’s puzzle.',
      leaderboard: [],
      yourPlace: null,
      practice: true,
    });
    const inline = surfaceFor(view, 'inline');
    assert.match(inline.notice, /log in to play/i);
    assert.match(inline.notice, /Practice round/);
    assert.equal(inline.showGuessButtons, false);
    assert.equal(inline.expandLabel, 'Why no daily puzzle?');
    assert.equal(surfaceFor(view, 'expanded').notice, view.message);
  });

  it('lets a finished practice round be replayed without a streak or leaderboard', () => {
    const view = buildView({
      ...base,
      status: 'done',
      progress: finishedProgress(),
      message: practiceMessage(4, true),
      practice: true,
    });
    const inline = surfaceFor(view, 'inline');
    assert.equal(inline.resultLine, 'Practice score 5/10 · does not count');
    assert.equal(inline.expandLabel, 'See practice recap');
    assert.equal(inline.showReplay, true);
    assert.equal(inline.showLeaderboard, false);
    assertInlineHidesLongContent(view);

    const expanded = surfaceFor(view, 'expanded');
    assert.equal(expanded.showReplay, true);
    assert.equal(expanded.showRecap, true);
    assert.equal(expanded.showInstallLink, false);
    assert.equal(expanded.showRounds, true);
    assert.equal(expanded.showLeaderboard, false);
    assert.match(view.recap, /Practice/);
    assert.match(view.recap, /https:\/\/www\.reddit\.com\/r\/example\//);
    assert.equal(view.recap.includes('Streak'), false);
  });
});

describe('inline entry contract', () => {
  const root = new URL('../../', import.meta.url);
  const config = JSON.parse(readFileSync(new URL('devvit.json', root), 'utf8')) as {
    post: { entrypoints: Record<string, { entry?: string; styles?: { height?: number } }> };
  };
  const css = readFileSync(new URL('src/client/styles.css', root), 'utf8');
  const client = readFileSync(new URL('src/client/main.ts', root), 'utf8');

  it('adds an expanded entry without locking it to the inline height', () => {
    assert.equal(config.post.entrypoints['default']?.entry, 'index.html');
    assert.equal(config.post.entrypoints['default']?.styles?.height, 360);
    assert.equal(config.post.entrypoints['expanded']?.entry, 'expanded.html');
    assert.equal(config.post.entrypoints['expanded']?.styles?.height, undefined);
    const index = readFileSync(new URL('src/client/index.html', root), 'utf8');
    const expanded = readFileSync(new URL('src/client/expanded.html', root), 'utf8');
    assert.match(index, /data-entry="default"/);
    assert.match(index, /mode-inline/);
    assert.match(expanded, /data-entry="expanded"/);
    assert.match(expanded, /mode-expanded/);
    assert.match(index, /Loading the puzzle/);
    assert.match(expanded, /Loading the puzzle/);
    assert.equal(index.includes('today'), false);
    assert.equal(expanded.includes('today'), false);
    assert.match(client, /Loading the puzzle/);
    assert.equal(client.includes('Loading today’s puzzle'), false);
  });

  it('does not trap feed scrolling in the inline stylesheet or client', () => {
    assert.equal(css.includes('overflow: scroll'), false);
    assert.equal(css.includes('touch-action'), false);
    assert.equal(css.includes('overscroll-behavior'), false);
    assert.deepEqual(css.match(/overflow:\s*auto/g), ['overflow: auto']);
    assert.match(css, /\.mode-expanded main[\s\S]*overflow:\s*auto/);
    assert.equal(client.includes('preventDefault'), false);
    assert.equal(client.includes('touchmove'), false);
    assert.match(client, /from '@devvit\/web\/client'/);
    assert.match(client, /requestExpandedMode\(event, EXPANDED_ENTRY/);
    assert.match(client, /details\.open = true/);
    assert.match(client, /practiceCueIcon/);
    assert.match(client, /fitInlineCard/);
    assert.match(client, /INLINE_HEIGHT = 360/);
    assert.match(client, /Copied/);
    assert.match(client, /Could not copy/);
    assert.match(client, /INSTALL_PAGE_URL/);
    assert.match(client, /showInstallLink/);
    assert.match(client, /Copy install link/);
    assert.match(client, /Open install page/);
    assert.match(client, /navigateTo\(INSTALL_PAGE_URL\)/);
    assert.match(client, /Open today's post/);
    assert.match(client, /showTodayPost/);
    assert.match(client, /navigateTo\(url\)/);
    assert.match(client, /fetchGameViewWithRetry/);
    assert.match(client, /Loading the puzzle/);
    assert.match(client, /Could not load the game/);
    const fetchGame = readFileSync(new URL('src/client/fetchGame.ts', root), 'utf8');
    assert.match(fetchGame, /CLIENT_FETCH_BUDGET_MS = 20_000/);
    assert.match(fetchGame, /CLIENT_ATTEMPT_TIMEOUT_MS = 9_000/);
    assert.match(fetchGame, /CLIENT_RETRY_BACKOFF_MS = 500/);
    assert.match(fetchGame, /AbortController/);
    assert.match(fetchGame, /response\.json\(\)/);
    assert.match(client, /mode/);
    assert.match(client, /\/api\/state/);
    assert.equal(client.includes('window.open'), false);
    assert.equal(client.includes('window.location'), false);
    assert.match(css, /-webkit-line-clamp:\s*4/);
    assert.match(css, /display:\s*list-item/);
  });
});
