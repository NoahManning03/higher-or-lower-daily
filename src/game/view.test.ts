import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { practicePuzzle } from './practice.ts';
import { applyGuess, emptyProgress, judge } from './score.ts';
import type { Puzzle } from './select.ts';
import { buildView, notEnoughMessage, practiceMessage } from './view.ts';

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);

function puzzle(): Puzzle {
  return {
    date: '2026-12-09',
    subreddit: 'example',
    posts: Array.from({ length: 11 }, (_item, index) => ({
      id: `t3_${index}`,
      title: `Title ${index}`,
      score: 1000 + index * 111,
      permalink: `/r/example/comments/${index}/`,
      thumbnailUrl: index % 2 === 0 ? 'https://i.redd.it/a.png' : null,
    })),
  };
}

const base = {
  puzzle: puzzle(),
  streak: { streak: 2, best: 4, lastDate: '2026-12-08' },
  nowMs: NOW,
  message: '',
  leaderboard: [],
  yourPlace: null,
  lastCorrect: null,
  revealedScore: null,
  subreddit: 'r/example',
  date: '2026-12-09',
};

describe('buildView', () => {
  it('shows the anchor score and hides the next score during play', () => {
    const view = buildView({ ...base, status: 'ready', progress: emptyProgress() });
    assert.equal(view.status, 'ready');
    assert.equal(view.round, 1);
    assert.equal(view.anchor?.score, 1000);
    assert.equal(view.challenge?.title, 'Title 1');
    assert.equal(view.challenge?.score, null);
    assert.equal(view.anchor?.cue, null);
    assert.equal(view.challenge?.cue, null);
    assert.equal(JSON.stringify(view).includes('1111'), false);
    assert.equal(view.rounds.length, 0);
    assert.equal(view.recap, '');
    assert.equal(view.showInstallLink, false);
    assert.equal(buildView({ ...base, status: 'ready', progress: emptyProgress(), showInstallLink: true }).showInstallLink, false);
  });

  it('reveals every judged pair only after the puzzle is finished', () => {
    let progress = emptyProgress();
    const posts = puzzle().posts;
    for (let index = 0; index < 10; index++) {
      const anchor = posts[index];
      const next = posts[index + 1];
      if (!anchor || !next) break;
      progress = applyGuess(progress, judge(anchor.score, next.score, 'higher'));
    }
    const done = buildView({ ...base, status: 'done', progress });
    assert.equal(done.points, 10);
    assert.equal(done.rounds.length, 10);
    assert.match(done.recap, /10\/10/);
    assert.match(done.recap, /https:\/\/www\.reddit\.com\/r\/example\//);
    assert.equal(done.recap.includes('Title'), false);
    assert.equal(done.recap.includes('1111'), false);
    assert.equal(done.showInstallLink, false);
    assert.equal(done.anchor, null);

    const moderatorDone = buildView({ ...base, status: 'done', progress, showInstallLink: true });
    assert.equal(moderatorDone.showInstallLink, true);
    assert.equal(moderatorDone.recap, done.recap);

    const closed = buildView({ ...base, status: 'closed', progress: emptyProgress(), message: 'Closed' });
    assert.equal(closed.rounds.length, 0);
    assert.equal(JSON.stringify(closed).includes('1111'), false);
    assert.equal(closed.todayPostUrl, '');
    assert.equal(
      buildView({
        ...base,
        status: 'closed',
        progress: emptyProgress(),
        message: 'Closed',
        todayPostUrl: 'https://www.reddit.com/r/example/comments/today1/higher_or_lower/',
      }).todayPostUrl,
      'https://www.reddit.com/r/example/comments/today1/higher_or_lower/',
    );
    assert.equal(
      buildView({
        ...base,
        status: 'ready',
        progress: emptyProgress(),
        todayPostUrl: 'https://www.reddit.com/r/example/comments/today1/higher_or_lower/',
      }).todayPostUrl,
      '',
    );
    assert.match(notEnoughMessage(2), /2 posts qualified/);
    assert.match(notEnoughMessage(2), /all time/);
    assert.match(notEnoughMessage(2, '2026-12-09'), /puzzle on 2026-12-09/);
    assert.equal(notEnoughMessage(2, '2026-12-09').includes("today's"), false);
  });

  it('labels a practice view and keeps the daily explanation', () => {
    const view = buildView({
      ...base,
      status: 'ready',
      progress: emptyProgress(),
      practice: true,
      message: practiceMessage(0, false),
    });
    assert.equal(view.practice, true);
    assert.equal(view.streak, 0);
    assert.equal(view.leaderboard.length, 0);
    assert.match(view.message, /practice round/i);
    assert.match(view.message, /made-up sample posts/);
    assert.match(view.message, /0 posts qualified/);
    assert.equal(view.anchor?.title, 'Title 0');
    assert.equal(view.anchor?.cue, null);
    assert.equal(view.showCountdown, true);

    const sample = buildView({
      ...base,
      puzzle: practicePuzzle('2026-12-09', 'example'),
      status: 'ready',
      progress: emptyProgress(),
      practice: true,
      message: practiceMessage(0, false),
    });
    assert.equal(sample.anchor?.cue, 'bakery');
    assert.equal(sample.challenge?.cue, 'boat');
    assert.equal(sample.anchor?.thumbnailUrl, null);
    assert.equal(sample.recap, '');
    assert.equal(JSON.stringify(sample).includes('reddit.com'), false);
  });

  it('adds a community link to a finished practice recap without titles or scores from the samples', () => {
    let progress = emptyProgress();
    const posts = practicePuzzle('2026-12-09', 'example').posts;
    for (let index = 0; index < 10; index++) {
      const anchor = posts[index];
      const next = posts[index + 1];
      if (!anchor || !next) break;
      progress = applyGuess(progress, judge(anchor.score, next.score, 'higher'));
    }
    const done = buildView({
      ...base,
      puzzle: practicePuzzle('2026-12-09', 'example'),
      status: 'done',
      progress,
      practice: true,
    });
    assert.match(done.recap, /Practice/);
    assert.match(done.recap, /https:\/\/www\.reddit\.com\/r\/example\//);
    assert.equal(done.recap.includes('bakery'), false);
    assert.equal(done.recap.includes('Streak'), false);
  });

  it('uses older-post practice wording and hides the countdown', () => {
    const view = buildView({
      ...base,
      status: 'ready',
      progress: emptyProgress(),
      practice: true,
      showCountdown: false,
      message: practiceMessage(0, false, '2026-12-09'),
    });
    assert.equal(view.showCountdown, false);
    assert.match(view.message, /puzzle on 2026-12-09/);
    assert.equal(view.message.includes("today's"), false);
  });
});
