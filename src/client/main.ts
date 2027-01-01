import { addWebViewModeListener, getWebViewMode, navigateTo, requestExpandedMode } from '@devvit/web/client';
import './styles.css';
import { INSTALL_PAGE_URL } from '../game/recap.ts';
import { safeThumbnail } from '../game/select.ts';
import { formatScore } from '../game/score.ts';
import { EXPANDED_ENTRY, surfaceFor, type Surface, type SurfaceMode } from '../game/surface.ts';
import { formatCountdown } from '../game/time.ts';
import { isGameView, type GameView, type PublicCard } from '../game/view.ts';
import { practiceCueIcon } from './cues.ts';

const root = required('#app');
let timer = 0;
let busy = false;
let mode: SurfaceMode = readMode();
let latest: GameView | null = null;
/** Give up on a hung /api request so the post does not stay on Loading forever. */
const CLIENT_FETCH_TIMEOUT_MS = 8000;

applyMode(mode);
addWebViewModeListener(() => followHostMode());
window.addEventListener('focus', () => followHostMode());
window.addEventListener('resize', () => fitInlineCard());
void load();

function readMode(): SurfaceMode {
  // The expanded entry is only opened from requestExpandedMode. The feed
  // entry follows the host, including when Reddit itself expands that post.
  if (document.documentElement.dataset.entry === 'expanded') return 'expanded';
  try {
    return getWebViewMode() === 'expanded' ? 'expanded' : 'inline';
  } catch {
    return 'inline';
  }
}

function applyMode(next: SurfaceMode): void {
  mode = next;
  document.documentElement.classList.toggle('mode-inline', next === 'inline');
  document.documentElement.classList.toggle('mode-expanded', next === 'expanded');
}

function followHostMode(): void {
  const next = readMode();
  if (next === mode) return;
  applyMode(next);
  // Inline loads skip the moderator check. Refresh when the host expands so a
  // moderator can still receive the install link on the recap.
  if (next === 'expanded') {
    void load();
    return;
  }
  if (latest) render(latest, false);
}

async function load(): Promise<void> {
  renderMessage('Loading the puzzle…');
  try {
    render(await postJson('/api/state', { mode }), false);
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
    render(await postJson('/api/guess', { choice, mode }), true);
  } catch {
    renderMessage('Could not save that guess. Try again in a minute.');
    root.append(button('Refresh', () => void load(), 'secondary'));
  } finally {
    busy = false;
  }
}

async function replay(): Promise<void> {
  if (busy) return;
  busy = true;
  const actions = root.querySelectorAll('button');
  for (const node of actions) node.disabled = true;
  try {
    render(await postJson('/api/practice/replay', { mode }), false);
  } catch {
    renderMessage('Could not start another practice round. Try again in a minute.');
    root.append(button('Refresh', () => void load(), 'secondary'));
  } finally {
    busy = false;
  }
}

function openExpanded(event: MouseEvent): void {
  try {
    requestExpandedMode(event, EXPANDED_ENTRY, { title: 'Higher or Lower' });
  } catch (error) {
    console.error('Could not open the full view', error);
  }
}

async function postJson(path: string, body: unknown): Promise<GameView> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), CLIENT_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const payload: unknown = await response.json();
    if (!isGameView(payload)) throw new Error('unexpected response');
    return payload;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function render(view: GameView, announce: boolean): void {
  window.clearInterval(timer);
  latest = view;
  const surface = surfaceFor(view, mode);
  root.replaceChildren();

  const header = document.createElement('div');
  header.className = 'row';
  const title = document.createElement('h1');
  title.textContent = 'Higher or Lower';
  const score = document.createElement('p');
  score.className = 'points';
  score.textContent = surface.scoreLabel;
  if (view.status === 'ready' || view.status === 'done') {
    score.setAttribute('aria-label', `Score ${view.points} out of ${view.total}`);
  }
  header.append(title, score);
  root.append(header);
  appendMeta(surface, view);

  if (surface.banner) {
    const banner = paragraph(surface.banner.text);
    banner.className = surface.banner.tone === 'good' ? 'banner good' : 'banner bad';
    banner.tabIndex = -1;
    root.append(banner);
    if (announce) banner.focus({ preventScroll: true });
  }

  if (surface.notice) root.append(paragraph(surface.notice, 'notice'));
  if (surface.resultLine) root.append(paragraph(surface.resultLine, 'result'));

  if (surface.showCards && view.anchor && view.challenge) {
    root.append(card('Current', view.anchor, true));
    root.append(card('Next', view.challenge, false));
  }

  if (surface.showQuestion) {
    const question = paragraph(surface.question, 'question muted');
    root.append(question);
  }

  if (surface.progressLine) root.append(paragraph(surface.progressLine, 'marks muted'));

  if (surface.showGuessButtons) {
    const actions = document.createElement('div');
    actions.className = 'actions';
    actions.append(
      button('Higher', () => void guess('higher')),
      button('Lower', () => void guess('lower')),
    );
    root.append(actions);
  }

  if (surface.detail) root.append(paragraph(surface.detail, 'notice'));

  if (surface.showRecap && view.recap) {
    const block = document.createElement('pre');
    block.textContent = view.recap;
    root.append(block);
    const copyStatus = statusLine();
    root.append(button('Copy result', () => void copyText(view.recap, copyStatus, 'Copied. Paste it to share your score.'), 'secondary'));
    root.append(copyStatus);
  }

  if (surface.showRounds) root.append(rounds(view));
  if (surface.leaderboardNote) root.append(paragraph(surface.leaderboardNote, 'muted'));
  if (surface.showLeaderboard) root.append(leaderboard(view));

  if (surface.showReplay) {
    const replayButton = button('Play again', () => void replay(), surface.showGuessButtons ? 'secondary' : undefined);
    replayButton.classList.add('wide');
    root.append(replayButton);
  }

  if (surface.showTodayPost && view.todayPostUrl) {
    const block = document.createElement('div');
    block.className = 'today-post';
    const openToday = button("Open today's post", () => openTodayPost(view.todayPostUrl), 'secondary');
    openToday.classList.add('wide');
    block.append(openToday, paragraph(view.todayPostUrl, 'muted today-url'));
    root.append(block);
  }

  if (surface.showInstallLink) root.append(installLink());

  if (surface.expandLabel) {
    const node = button(surface.expandLabel, openExpanded, surface.showGuessButtons || surface.showReplay ? 'secondary' : undefined);
    node.classList.add('wide');
    root.append(node);
  }

  if (surface.showRefresh) root.append(button('Refresh', () => void load(), 'secondary'));
  fitInlineCard();
}

/** Inline post height from devvit.json. The feed card must stay inside this. */
const INLINE_HEIGHT = 360;
const TITLE_LINE_STEPS = [4, 3, 2, 1] as const;

/**
 * Show as many title lines as fit. Start from the four-line clamp, then
 * drop a line at a time until the inline card is back within 360px.
 */
function fitInlineCard(): void {
  const titles = [...root.querySelectorAll('.title')].filter((node): node is HTMLElement => node instanceof HTMLElement);
  if (mode !== 'inline') {
    for (const title of titles) {
      title.style.removeProperty('-webkit-line-clamp');
      delete title.dataset.lines;
    }
    return;
  }
  if (titles.length === 0) return;
  for (const lines of TITLE_LINE_STEPS) {
    for (const title of titles) {
      title.style.webkitLineClamp = String(lines);
      title.dataset.lines = String(lines);
    }
    const height = Math.ceil(Math.max(root.getBoundingClientRect().height, root.scrollHeight));
    if (height <= INLINE_HEIGHT) return;
  }
}

function appendMeta(surface: Surface, view: GameView): void {
  const meta = document.createElement('p');
  meta.className = 'meta muted';
  if (!surface.showCountdown) {
    meta.textContent = surface.meta;
    root.append(meta);
    return;
  }
  const countdown = document.createElement('span');
  if (surface.mode === 'inline') {
    meta.append(countdown, document.createTextNode(` · ${surface.meta}`));
  } else {
    meta.append(document.createTextNode(`${surface.meta} · Next puzzle `), countdown);
  }
  root.append(meta);
  const started = Date.now();
  const paint = (): void => {
    countdown.textContent = formatCountdown(Math.max(0, view.countdownMs - (Date.now() - started)));
  };
  paint();
  timer = window.setInterval(paint, 1000);
}

function rounds(view: GameView): HTMLElement {
  const details = document.createElement('details');
  details.open = true;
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
  return details;
}

function leaderboard(view: GameView): HTMLElement {
  const block = document.createElement('div');
  const heading = paragraph('Today', 'muted');
  block.append(heading);
  if (view.yourPlace !== null) block.append(paragraph(`Your place: ${view.yourPlace}`));
  if (view.leaderboard.length > 0) {
    const list = document.createElement('ol');
    for (const row of view.leaderboard) {
      const item = document.createElement('li');
      item.textContent = `${row.label} · ${row.points}/${view.total}`;
      if (row.you) item.className = 'you';
      list.append(item);
    }
    block.append(list);
  }
  return block;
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
  } else if (post.cue) {
    section.append(practiceCueIcon(post.cue));
  }
  const text = document.createElement('div');
  const name = paragraph(post.title, 'title');
  const scoreText = showScore && post.score !== null ? formatScore(post.score) : 'Hidden';
  const score = paragraph(`${label} · ${scoreText}`, 'score');
  text.append(name, score);
  section.append(text);
  return section;
}

function installLink(): HTMLElement {
  const block = document.createElement('div');
  block.className = 'install';
  block.append(paragraph('Moderators: install Higher or Lower in another community.', 'muted'));
  const url = document.createElement('p');
  url.className = 'install-url';
  url.textContent = INSTALL_PAGE_URL;
  block.append(url);
  const copyStatus = statusLine();
  const open = button('Open install page', () => openInstallPage(copyStatus), 'secondary');
  block.append(
    open,
    button('Copy install link', () => void copyText(INSTALL_PAGE_URL, copyStatus, 'Copied the install page URL.'), 'secondary'),
    copyStatus,
  );
  return block;
}

function openInstallPage(status: HTMLElement): void {
  try {
    navigateTo(INSTALL_PAGE_URL);
  } catch {
    status.textContent = 'Could not open the install page. Copy the URL instead.';
    status.className = 'copy-status bad';
  }
}

function openTodayPost(url: string): void {
  try {
    navigateTo(url);
  } catch (error) {
    console.error('Could not open today\'s post', error);
  }
}

function statusLine(): HTMLParagraphElement {
  const node = paragraph('', 'copy-status');
  node.setAttribute('role', 'status');
  node.setAttribute('aria-live', 'polite');
  return node;
}

async function copyText(text: string, status: HTMLElement, success: string): Promise<void> {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(text);
    status.textContent = success;
    status.className = 'copy-status good';
  } catch {
    status.textContent = 'Could not copy. Select the text and copy it yourself.';
    status.className = 'copy-status bad';
  }
}

function renderMessage(text: string): void {
  window.clearInterval(timer);
  root.replaceChildren(paragraph(text));
}

function paragraph(text: string, className?: string): HTMLParagraphElement {
  const node = document.createElement('p');
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label: string, onClick: (event: MouseEvent) => void, kind?: 'secondary'): HTMLButtonElement {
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
