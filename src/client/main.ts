import './styles.css';
import { safeThumbnail } from '../game/select.ts';
import { formatScore } from '../game/score.ts';
import { formatCountdown } from '../game/time.ts';
import { isGameView, type GameView, type PublicCard } from '../game/view.ts';

const root = required('#app');
let timer = 0;
let busy = false;

void load();

async function load(): Promise<void> {
  renderMessage('Loading today’s puzzle…');
  try {
    render(await postJson('/api/state', {}), false);
  } catch {
    renderMessage('Could not load the game. Try again in a minute.');
    root.append(button('Refresh', () => void load(), 'secondary'));
  }
}

async function guess(choice: 'higher' | 'lower'): Promise<void> {
  if (busy) return;
  busy = true;
  const actions = root.querySelectorAll('button');
  for (const node of actions) node.disabled = true;
  try {
    render(await postJson('/api/guess', { choice }), true);
  } catch {
    renderMessage('Could not save that guess. Try again in a minute.');
    root.append(button('Refresh', () => void load(), 'secondary'));
  } finally {
    busy = false;
  }
}

async function postJson(path: string, body: unknown): Promise<GameView> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload: unknown = await response.json();
  if (!isGameView(payload)) throw new Error('unexpected response');
  return payload;
}

function render(view: GameView, announce: boolean): void {
  window.clearInterval(timer);
  root.replaceChildren();
  const header = document.createElement('div');
  header.className = 'row';
  const title = document.createElement('h1');
  title.textContent = 'Higher or Lower';
  const score = document.createElement('p');
  score.textContent = view.status === 'ready' || view.status === 'done' ? `${view.points}/${view.total}` : view.date;
  header.append(title, score);
  root.append(header);

  const meta = document.createElement('p');
  meta.className = 'muted';
  const countdown = document.createElement('span');
  meta.append(document.createTextNode(metaLine(view)), document.createTextNode(' · '), countdown);
  root.append(meta);
  const started = Date.now();
  const paintCountdown = (): void => {
    countdown.textContent = `Next puzzle ${formatCountdown(Math.max(0, view.countdownMs - (Date.now() - started)))}`;
  };
  paintCountdown();
  timer = window.setInterval(paintCountdown, 1000);

  if (view.message) {
    const message = paragraph(view.message);
    root.append(message);
  }

  if (view.lastCorrect !== null && view.revealedScore !== null) {
    const banner = paragraph(
      view.lastCorrect
        ? `Correct. The score was ${formatScore(view.revealedScore)}.`
        : `Not quite. The score was ${formatScore(view.revealedScore)}.`,
    );
    banner.className = view.lastCorrect ? 'banner good' : 'banner bad';
    banner.tabIndex = -1;
    root.append(banner);
    if (announce) banner.focus();
  }

  if (view.status === 'ready' && view.anchor && view.challenge) {
    root.append(card('Current', view.anchor, true));
    root.append(card('Next', view.challenge, false));
    const question = paragraph('Does the next post have a higher or lower score?');
    question.className = 'muted';
    root.append(question);
    if (view.results.length > 0) root.append(paragraph(resultLine(view.results)));
    const actions = document.createElement('div');
    actions.className = 'actions';
    actions.append(
      button('Higher', () => void guess('higher')),
      button('Lower', () => void guess('lower')),
    );
    root.append(actions);
  }

  if (view.recap) {
    const block = document.createElement('pre');
    block.textContent = view.recap;
    root.append(block);
    root.append(button('Copy result', () => void copyResult(view.recap), 'secondary'));
  }

  if (view.rounds.length > 0) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Posts and scores';
    details.append(summary);
    const list = document.createElement('ol');
    for (const round of view.rounds) {
      const item = document.createElement('li');
      const mark = round.result === 'correct' ? 'Right' : 'Wrong';
      item.textContent = `${mark}. ${round.anchorTitle} (${formatScore(round.anchorScore)}) vs ${round.nextTitle} (${formatScore(round.nextScore)})`;
      list.append(item);
    }
    details.append(list);
    root.append(details);
  }

  if (view.leaderboard.length > 0 || view.yourPlace !== null) {
    const heading = paragraph('Today');
    heading.className = 'muted';
    root.append(heading);
    if (view.yourPlace !== null) root.append(paragraph(`Your place: ${view.yourPlace}`));
    if (view.leaderboard.length > 0) {
      const list = document.createElement('ol');
      for (const row of view.leaderboard) {
        const item = document.createElement('li');
        item.textContent = `${row.label} · ${row.points}/${view.total}`;
        if (row.you) item.className = 'you';
        list.append(item);
      }
      root.append(list);
    }
  }

  if (view.status === 'error' || view.status === 'unavailable') {
    root.append(button('Refresh', () => void load(), 'secondary'));
  }
}

function metaLine(view: GameView): string {
  const where = view.subreddit ? `r/${view.subreddit}` : 'This community';
  const streak = view.streak > 0 ? `Streak ${view.streak}` : 'No streak yet';
  return `${where} · ${view.date} · ${streak}`;
}

function resultLine(results: GameView['results']): string {
  const right = results.filter((result) => result === 'correct').length;
  return `${results.map((result) => (result === 'correct' ? '✓' : '✗')).join(' ')} · ${right} right`;
}

function card(label: string, post: PublicCard, showScore: boolean): HTMLElement {
  const section = document.createElement('section');
  section.className = 'card';
  section.setAttribute('aria-label', label);
  const thumbnail = safeThumbnail(post.thumbnailUrl, false);
  if (thumbnail) {
    const image = document.createElement('img');
    image.alt = '';
    image.src = thumbnail;
    image.addEventListener('error', () => image.remove());
    section.append(image);
  }
  const text = document.createElement('div');
  const name = paragraph(post.title);
  name.className = 'title';
  const score = paragraph(showScore && post.score !== null ? formatScore(post.score) : 'Hidden');
  score.className = 'score';
  text.append(name, score);
  section.append(text);
  return section;
}

async function copyResult(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // The result is already on screen, so a failed copy still leaves it readable.
  }
}

function renderMessage(text: string): void {
  window.clearInterval(timer);
  root.replaceChildren(paragraph(text));
}

function paragraph(text: string): HTMLParagraphElement {
  const node = document.createElement('p');
  node.textContent = text;
  return node;
}

function button(label: string, onClick: () => void, kind?: 'secondary'): HTMLButtonElement {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = label;
  if (kind) node.className = kind;
  node.addEventListener('click', onClick);
  return node;
}

function required(selector: string): HTMLElement {
  const node = document.querySelector(selector);
  if (!(node instanceof HTMLElement)) throw new Error(`Missing ${selector}`);
  return node;
}
