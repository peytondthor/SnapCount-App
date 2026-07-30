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
  await page.waitForTimeout(400);
  const start = await page.$('#wStart'); if (start) { await start.click(); await page.waitForTimeout(250); }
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

module.exports = { loadPlaywright, serveApp, bootToSample, enableSync, check, failCount, waitFor, APP_FILE };
