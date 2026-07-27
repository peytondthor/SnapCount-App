// Locked-functionality regression: every feature on the do-not-break list,
// run with sync off (the default), exactly as a solo coach would use the app.
const { loadPlaywright, serveApp, bootToSample, check, failCount } = require('./helpers');

const APP_PORT = 8124;

(async () => {
  const { chromium } = loadPlaywright();
  const appServer = await serveApp(APP_PORT);
  const appUrl = 'http://127.0.0.1:' + APP_PORT + '/';
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept('BLITZ'));

  await bootToSample(page, appUrl);

  console.log('APP 1 — view switching');
  const gridDefault = await page.$eval('#gridWrap', (el) => el.style.display !== 'none');
  await page.click('#vswStats'); await page.waitForTimeout(300);
  const statsShows = await page.$eval('#statsWrap', (el) => el.style.display !== 'none');
  await page.click('#vswSwipe'); await page.waitForTimeout(400);
  const swipeOpens = await page.evaluate(() => document.body.classList.contains('swipemode'));
  await page.click('#swExit'); await page.waitForTimeout(400);
  const backToStats = await page.$eval('#statsWrap', (el) => el.style.display !== 'none');
  check('grid is the default view', gridDefault);
  check('stats view swaps in', statsShows);
  check('swipe opens full-screen', swipeOpens);
  check('exiting swipe returns to chosen view', backToStats);
  await page.click('#vswGrid'); await page.waitForTimeout(300);

  console.log('APP 2 — swipe mode details');
  await page.click('#vswSwipe'); await page.waitForTimeout(400);
  await page.click('#swNext'); await page.waitForTimeout(200);
  const afterNext = await page.$eval('.swcount b', (el) => el.textContent);
  check('next/prev navigation', afterNext === '2', afterNext);
  const dBefore = await page.$eval('[data-swodk="D"]', (el) => el.classList.contains('on'));
  await page.click('[data-swodk="D"]'); await page.waitForTimeout(200);
  const dAfter = await page.$eval('[data-swodk="D"]', (el) => el.classList.contains('on'));
  const oStill = await page.$eval('[data-swodk="O"]', (el) => el.classList.contains('on'));
  await page.click('[data-swodk="D"]'); await page.waitForTimeout(200);
  check('O/D/K multi-select (D toggles, O stays)', dBefore && !dAfter && oStill);
  await page.click('#swAddBtn'); await page.waitForTimeout(200);
  await page.selectOption('#swAddSel', '__new'); await page.waitForTimeout(400);
  const hasBlitz = await page.evaluate(() => [...document.querySelectorAll('.swlabel')].some((el) => el.textContent.trim() === 'BLITZ'));
  check('per-game add-column bar', hasBlitz);
  await page.evaluate(() => { const g = G(), m = M(); g.plays[g.cursor][m.obj.result] = ''; renderSwipe(); });
  await page.waitForTimeout(200);
  const pB = await page.$eval('.swcount b', (el) => el.textContent);
  await page.evaluate(() => { voiceBuf = 'sacked'; finishVoice(); });
  await page.waitForTimeout(500);
  const pA = await page.$eval('.swcount b', (el) => el.textContent);
  check('auto-fill on recording stop advances', Number(pA) === Number(pB) + 1, pB + ' -> ' + pA);
  await page.click('#swExit'); await page.waitForTimeout(300);

  console.log('APP 3 — manage your tags');
  await page.evaluate(() => { document.querySelector('details.setup').open = true; });
  await page.waitForTimeout(200);
  const gridCols = await page.$eval('#cols', (el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  check('tag manager renders multi-column', gridCols >= 3, gridCols + ' columns');
  await page.fill('.tagaddinput[data-col="COVERAGE"]', 'Cover 6');
  await page.click('.tagaddbtn[data-col="COVERAGE"]');
  await page.waitForTimeout(300);
  await page.click('#vswSwipe'); await page.waitForTimeout(400);
  const dropHas = await page.evaluate(() => { const s = document.querySelector('.swselect[data-col="COVERAGE"]'); return s ? [...s.options].some((o) => o.value === 'Cover 6') : null; });
  check('new tag live in swipe dropdown', dropHas === true);
  await page.click('#swExit'); await page.waitForTimeout(300);

  console.log('APP 4 — voice commands');
  await page.fill('#utter', 'add cover 8 to coverage');
  await page.click('#logbtn'); await page.waitForTimeout(400);
  const hasC8 = await page.evaluate(() => (M().known['COVERAGE'] || []).includes('Cover 8'));
  check('"add [tag] to [column]"', hasC8);
  await page.evaluate(() => { const g = G(), m = M(); const cc = m.columns.find((c) => /cover/i.test(c.name)); g.plays[g.cursor][cc.name] = ''; renderBody(); renderObj(); });
  await page.fill('#utter', 'cover 3 robber');
  await page.click('#logbtn'); await page.waitForTimeout(500);
  const cov = await page.evaluate(() => { const g = G(), m = M(); const cc = m.columns.find((c) => /cover/i.test(c.name)); return g.plays[g.cursor][cc.name] || (g.cursor > 0 ? g.plays[g.cursor - 1][cc.name] : ''); });
  check('cover + following-word rule', cov === 'Cover 3', cov);

  console.log('APP 5 — duplicate-tag review (single-select)');
  await page.evaluate(() => { addKnownTag('PLAY TYPE', 'Cover 6'); openDupReview(true); });
  await page.waitForTimeout(400);
  const modal = (await page.$('.modalcard')) !== null;
  const dc = await page.$$('.dupcol'); if (dc.length) { await dc[0].click(); await page.waitForTimeout(150); }
  const sel = await page.$$eval('.dupcol.sel', (els) => els.length);
  const go = await page.$('.modalbtns .go'); if (go) { await go.click(); await page.waitForTimeout(300); }
  const gone = (await page.$('.modalwrap')) === null;
  check('modal opens, one column selectable, resolves', modal && sel === 1 && gone);

  check('no page errors', errors.length === 0, JSON.stringify(errors));

  await browser.close();
  appServer.close();
  process.exit(failCount() ? 1 : 0);
})().catch((e) => { console.error('SUITE CRASH:', e); process.exit(1); });
