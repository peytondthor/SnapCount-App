// Shared plumbing for the SnapCount browser tests.
const http = require('http');
const fs = require('fs');
const path = require('path');

function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_PATH, 'playwright', '/opt/node22/lib/node_modules/playwright'].filter(Boolean);
  for (const c of candidates) {
    try { return require(c); } catch (e) {}
  }
  throw new Error('playwright not found — set PLAYWRIGHT_PATH');
}

const APP_FILE = path.join(__dirname, '..', 'SnapCount-Browser 07:16.html');

function serveApp(port) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end(fs.readFileSync(APP_FILE));
    });
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

// Boot a page to the sample game's tagging screen. The guided tour
// auto-opens once on a fresh profile's first visit to the work area, so
// dismiss it there if it appears.
async function bootToSample(page, appUrl) {
  await page.goto(appUrl);
  await bootLoadedPage(page);
}

// Same boot, for a page that is already open (e.g. the copy bundled inside
// the extension, which is opened by clicking a button rather than navigating).
const welcomeShown = () => {
  const e = document.getElementById('welcome');
  return !!e && getComputedStyle(e).display !== 'none';
};

async function bootLoadedPage(page) {
  await page.waitForSelector('#cardOff', { timeout: 15000 });
  // On a fresh profile the welcome overlay covers everything, but it appears
  // asynchronously after boot data loads — waiting a fixed moment and probing
  // visibility races it, so wait for it to settle either way.
  try { await page.waitForFunction(welcomeShown, { timeout: 3000 }); } catch (e) { /* never appeared */ }
  if (await page.evaluate(welcomeShown)) {
    await page.click('#wStart');
    await page.waitForFunction(() => {
      const e = document.getElementById('welcome');
      return !e || getComputedStyle(e).display === 'none';
    }, { timeout: 5000 });
  }
  await page.click('#cardOff'); await page.waitForTimeout(250);
  await page.click('.subcard'); await page.waitForTimeout(700);
  const skip = await page.$('#tourSkip');
  if (skip && await skip.isVisible()) { await skip.click(); await page.waitForTimeout(250); }
  await page.click('#mgateSample'); await page.waitForTimeout(600);
}

async function enableSync(page, rtdbUrl, code) {
  await page.click('#btnSync');
  await page.waitForTimeout(200);
  await page.fill('#syncUrl', rtdbUrl);
  await page.fill('#syncCode', code);
  const cb = await page.$('#syncEnable');
  if (!(await cb.isChecked())) await cb.check();
  await page.click('#syncSave');
  await page.waitForTimeout(300);
  await page.click('#btnSync'); // close panel
}

const EXT_DIR = path.join(__dirname, '..', 'extension');

// Loads the real unpacked extension into a fresh, isolated profile — the
// same mechanism a coach uses via chrome://extensions -> Load unpacked.
// Extensions only load in a headed browser, so this needs an X server
// (tests/run.js wraps extension suites in xvfb-run for that reason).
// extDir defaults to the real extension/ folder; pass a different one (e.g.
// a modified copy) to test an alternate build against the same harness.
async function launchExtension(chromium, userDataDir, extDir, extraArgs) {
  const dir = extDir || EXT_DIR;
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium',
    headless: false,
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, ...(extraArgs || [])],
  });
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  const extId = sw.url().split('/')[2];
  return { ctx, extId, sw };
}

let failures = 0;
function check(name, ok, extra) {
  const mark = ok ? 'PASS' : 'FAIL';
  if (!ok) failures++;
  console.log(`  [${mark}] ${name}${extra !== undefined ? ' — ' + extra : ''}`);
}
function failCount() { return failures; }

async function waitFor(fn, timeoutMs, everyMs) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) return null;
    await new Promise((r) => setTimeout(r, everyMs || 250));
  }
}

module.exports = { loadPlaywright, serveApp, bootToSample, bootLoadedPage, enableSync, check, failCount, waitFor, APP_FILE, EXT_DIR, launchExtension };
