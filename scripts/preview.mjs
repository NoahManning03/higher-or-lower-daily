/**
 * Local preview for the built post. Serves dist/client and the real /api
 * handlers, with Reddit and Redis replaced by in-memory fakes.
 * Not included in the published Devvit app.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGuess } from '../src/game/score.ts';
import { errorView } from '../src/game/view.ts';
import { currentView, guessView, replayPractice } from '../src/runtime/play.ts';
import {
  context,
  maxLengthTitle,
  qualifyingPosts,
  redis,
  setCommunity,
  setListingFails,
  setPostReadFails,
  setTodayPost,
  tiedPosts,
} from './preview-fakes.mjs';

const ROOT = fileURLToPath(new URL('../dist/client', import.meta.url));
const PORT = Number(process.env.PREVIEW_PORT ?? 4173);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json',
};

const control = {
  delayMs: 0,
  failNext: false,
};
let maxTitles = false;

function yesterdayUtc() {
  return new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function applyScenario(name) {
  redis.reset();
  setListingFails(false);
  setPostReadFails(false);
  setTodayPost(null);
  control.delayMs = 0;
  control.failNext = false;
  context.userId = 't2_preview1';
  context.postId = undefined;
  context.postData = undefined;
  context.subredditName = 'quietclub';
  maxTitles = name === 'real-long-title' || name === 'practice-long-title';

  if (name === 'practice' || name === 'practice-long-title' || name === 'logged-out' || name === 'older-practice') {
    setCommunity([]);
  } else if (name === 'real-long-title') {
    setCommunity(qualifyingPosts(true));
  } else if (name === 'real-ties') {
    setCommunity(tiedPosts());
  } else {
    setCommunity(qualifyingPosts());
  }

  if (name === 'logged-out') context.userId = undefined;

  if (name === 'older-practice') {
    const date = yesterdayUtc();
    context.postData = { puzzleDate: date };
    await redis.set(`puzzle:${date}:kind`, 'practice:0');
  }

  if (name === 'older-real' || name === 'older-real-today') {
    const date = yesterdayUtc();
    const yesterdayMs = Date.parse(`${date}T12:00:00.000Z`);
    context.postData = { puzzleDate: date };
    const started = await currentView(yesterdayMs);
    if (started.practice || started.status !== 'ready') {
      throw new Error('older-real scenario did not build a real puzzle');
    }
    await guessView('higher', yesterdayMs + 1000);
    if (name === 'older-real-today') {
      const today = new Date().toISOString().slice(0, 10);
      const saved = {
        id: 't3_today1',
        url: 'https://www.reddit.com/r/quietclub/comments/today1/higher_or_lower/',
      };
      await redis.set(`post:${today}`, JSON.stringify(saved));
      setTodayPost({
        id: saved.id,
        date: today,
        title: `Higher or Lower · ${today}`,
        subredditName: 'quietclub',
        permalink: '/r/quietclub/comments/today1/higher_or_lower/',
      });
    }
  }
}

const SHIM = `<script>
window.devvit = window.devvit || {
  webViewMode: 1,
  entrypoints: { expanded: new URL('./expanded.html', location.href).href },
  token: 'preview',
};
document.addEventListener('click', (event) => {
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (!button) return;
  const label = button.textContent || '';
  if (label === 'See practice recap' || label === 'See recap & leaderboard' || label === 'Why no daily puzzle?' || label === 'Leaderboard' || label === 'See leaderboard' || label === 'See details') {
    event.preventDefault();
    location.href = './expanded.html';
  }
}, true);
</script>`;

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function withMaxTitles(view) {
  if (!maxTitles || !view || typeof view !== 'object') return view;
  const next = { ...view };
  if (next.anchor) next.anchor = { ...next.anchor, title: maxLengthTitle('Current post') };
  if (next.challenge) next.challenge = { ...next.challenge, title: maxLengthTitle('Next post') };
  if (Array.isArray(next.rounds)) {
    next.rounds = next.rounds.map((round, index) => ({
      ...round,
      anchorTitle: maxLengthTitle(`Round ${index + 1} current`),
      nextTitle: maxLengthTitle(`Round ${index + 1} next`),
    }));
  }
  return next;
}

async function handleApi(pathname, body) {
  if (control.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, control.delayMs));
  if (control.failNext) {
    control.failNext = false;
    throw new Error('preview forced failure');
  }
  const options = { checkModerators: body?.mode !== 'inline' };
  if (pathname === '/api/state') return withMaxTitles(await currentView(Date.now(), options));
  if (pathname === '/api/guess') {
    const guess = parseGuess(body?.choice);
    if (!guess) return { statusCode: 400, body: errorView('Choose Higher or Lower.', Date.now(), context.subredditName) };
    return withMaxTitles(await guessView(guess, Date.now(), options));
  }
  if (pathname === '/api/practice/replay') return withMaxTitles(await replayPractice(Date.now(), options));
  return null;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);

    if (req.method === 'POST' && url.pathname === '/preview/scenario') {
      const body = JSON.parse((await readBody(req)) || '{}');
      await applyScenario(typeof body.name === 'string' ? body.name : 'practice');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, scenario: body.name ?? 'practice' }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/preview/control') {
      const body = JSON.parse((await readBody(req)) || '{}');
      if (typeof body.delayMs === 'number') control.delayMs = body.delayMs;
      if (body.failNext === true) control.failNext = true;
      if (body.redisDown === true) redis.failReads = true;
      if (body.redisDown === false) redis.failReads = false;
      if (body.listingFails === true) setListingFails(true);
      if (body.listingFails === false) setListingFails(false);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, control }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/preview/redis') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(redis.snapshot()));
      return;
    }

    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      try {
        const result = await handleApi(url.pathname, body);
        if (!result) {
          res.writeHead(404, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'missing' }));
          return;
        }
        if (result.statusCode) {
          res.writeHead(result.statusCode, { 'content-type': 'application/json' });
          res.end(JSON.stringify(result.body));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(result));
      } catch (error) {
        console.error('Preview API failed', error instanceof Error ? error.message : 'unknown');
        const message =
          url.pathname === '/api/guess'
            ? 'Could not save that guess. Try again in a minute.'
            : url.pathname === '/api/practice/replay'
              ? 'Could not start another practice round. Try again in a minute.'
              : 'Could not load the game. Try again in a minute.';
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(errorView(message, Date.now(), context.subredditName)));
      }
      return;
    }

    const file = url.pathname === '/' ? '/index.html' : url.pathname;
    const data = await readFile(join(ROOT, file));
    const type = MIME[extname(file)] ?? 'application/octet-stream';
    if (file.endsWith('.html')) {
      const html = data.toString('utf8').replace('</head>', `${SHIM}</head>`);
      res.writeHead(200, { 'content-type': type });
      res.end(html);
      return;
    }
    res.writeHead(200, { 'content-type': type });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  }
});

await applyScenario('practice');
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview: http://127.0.0.1:${PORT}/`);
  console.log('Scenarios: POST /preview/scenario {"name":"practice"|"practice-long-title"|"real"|"real-long-title"|"real-ties"|"logged-out"|"older-practice"|"older-real"|"older-real-today"}');
});
