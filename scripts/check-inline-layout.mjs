/**
 * Worst-case inline layout check. Both cards use 300-character titles.
 * Not part of the published Devvit app.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const INLINE_HEIGHT = 360;
const WIDTHS = [360, 700];
const SCENARIOS = ['practice-long-title', 'real-long-title'];
const CLOSED_SCENARIOS = ['older-real', 'older-real-today'];

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/local/bin/google-chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error('Chrome is required for the inline layout check.');
  return found;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
    server.on('error', reject);
  });
}

async function waitForPreview(base) {
  const started = Date.now();
  while (Date.now() - started < 15000) {
    try {
      const response = await fetch(base);
      if (response.ok) return;
    } catch {
      // The preview server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Preview did not start at ${base}`);
}

async function scenario(base, name) {
  const response = await fetch(`${base}/preview/scenario`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!response.ok) throw new Error(`scenario ${name} failed`);
}

async function open(page, base, width) {
  await page.setViewport({ width, height: INLINE_HEIGHT, deviceScaleFactor: 1 });
  await page.goto(`${base}/`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.title');
}

async function guessHigher(page) {
  const before = await page.evaluate(() => document.querySelector('main')?.innerText ?? '');
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find((node) => node.textContent === 'Higher');
    button?.click();
  });
  await page.waitForFunction(
    (prev) => {
      const text = document.querySelector('main')?.innerText ?? '';
      const busy = [...document.querySelectorAll('button')].some((node) => node.disabled);
      return !busy && text !== prev && Boolean(document.querySelector('.banner'));
    },
    {},
    before,
  );
}

async function measure(page) {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    const buttons = [...document.querySelectorAll('button')].map((button) => ({
      text: button.textContent,
      bottom: Math.ceil(button.getBoundingClientRect().bottom),
    }));
    const titles = [...document.querySelectorAll('.title')].map((node) => ({
      length: (node.textContent ?? '').length,
      lines: node instanceof HTMLElement ? node.dataset.lines ?? '' : '',
      height: Math.ceil(node.getBoundingClientRect().height),
    }));
    return {
      height: Math.ceil(Math.max(main?.getBoundingClientRect().height ?? 0, main?.scrollHeight ?? 0)),
      score: document.querySelector('.points')?.textContent ?? '',
      question: document.querySelector('.question')?.textContent ?? '',
      banner: document.querySelector('.banner')?.textContent ?? '',
      marks: document.querySelector('.marks')?.textContent ?? '',
      buttons,
      titles,
    };
  });
}

function assertFit(label, info, midRound) {
  const higher = info.buttons.find((button) => button.text === 'Higher');
  const lower = info.buttons.find((button) => button.text === 'Lower');
  const problems = [];
  if (info.height > INLINE_HEIGHT) problems.push(`content height ${info.height}`);
  if (!higher || higher.bottom > INLINE_HEIGHT) problems.push(`Higher bottom ${higher?.bottom ?? 'missing'}`);
  if (!lower || lower.bottom > INLINE_HEIGHT) problems.push(`Lower bottom ${lower?.bottom ?? 'missing'}`);
  if (info.score.startsWith('Score ') === false) problems.push(`score label ${info.score}`);
  if (info.question !== 'Does the next post have a higher or lower score?') problems.push('missing question');
  if (info.titles.length !== 2 || info.titles.some((title) => title.length !== 300)) {
    problems.push(`title lengths ${info.titles.map((title) => title.length).join(',')}`);
  }
  if (midRound && !info.banner) problems.push('missing banner');
  if (midRound && !info.marks) problems.push('missing marks');
  if (problems.length) throw new Error(`${label}: ${problems.join('; ')}`);
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const preview = spawn(
  process.execPath,
  [
    '--experimental-strip-types',
    '--import',
    './scripts/preview-register.mjs',
    '--no-warnings=ExperimentalWarning',
    'scripts/preview.mjs',
  ],
  {
    cwd: ROOT,
    env: { ...process.env, PREVIEW_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);

let previewOutput = '';
preview.stdout.on('data', (chunk) => {
  previewOutput += chunk.toString();
});
preview.stderr.on('data', (chunk) => {
  previewOutput += chunk.toString();
});

const rows = [];
try {
  await waitForPreview(base);
  const browser = await puppeteer.launch({
    executablePath: chromePath(),
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });
  try {
    const page = await browser.newPage();
    for (const name of SCENARIOS) {
      for (const width of WIDTHS) {
        await scenario(base, name);
        await open(page, base, width);
        const start = await measure(page);
        assertFit(`${name} start ${width}px`, start, false);
        rows.push({ scenario: name, width, phase: 'start', ...start });

        await guessHigher(page);
        const mid = await measure(page);
        assertFit(`${name} mid-round ${width}px`, mid, true);
        rows.push({ scenario: name, width, phase: 'mid-round', ...mid });
      }
    }
    for (const name of CLOSED_SCENARIOS) {
      for (const width of WIDTHS) {
        await scenario(base, name);
        await page.setViewport({ width, height: INLINE_HEIGHT, deviceScaleFactor: 1 });
        await page.goto(`${base}/`, { waitUntil: 'networkidle0' });
        await page.waitForSelector('h1');
        const closed = await measure(page);
        const problems = [];
        if (closed.height > INLINE_HEIGHT) problems.push(`content height ${closed.height}`);
        const openToday = closed.buttons.find((button) => button.text === "Open today's post");
        if (name === 'older-real-today' && (!openToday || openToday.bottom > INLINE_HEIGHT)) {
          problems.push(`Open today's post bottom ${openToday?.bottom ?? 'missing'}`);
        }
        if (name === 'older-real' && openToday) problems.push('unexpected today-post button');
        if (problems.length) throw new Error(`${name} ${width}px: ${problems.join('; ')}`);
        rows.push({ scenario: name, width, phase: 'closed', ...closed });
      }
    }
  } finally {
    await browser.close();
  }
} catch (error) {
  console.error(previewOutput);
  throw error;
} finally {
  preview.kill('SIGTERM');
}

for (const row of rows) {
  const higher = row.buttons.find((button) => button.text === 'Higher');
  const lower = row.buttons.find((button) => button.text === 'Lower');
  if (row.phase === 'closed') {
    const openToday = row.buttons.find((button) => button.text === "Open today's post");
    console.log(
      `${row.scenario} ${row.phase} ${row.width}px: content ${row.height}px, Open today's post ${openToday?.bottom ?? 'none'}`,
    );
    continue;
  }
  console.log(
    `${row.scenario} ${row.phase} ${row.width}px: content ${row.height}px, Higher ${higher?.bottom}px, Lower ${lower?.bottom}px, title lines ${row.titles.map((title) => title.lines).join('/')}`,
  );
}
console.log('inline layout check passed');
