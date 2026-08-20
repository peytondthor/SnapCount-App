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

  console.log('APP 6 — recording pauses itself when nothing is happening');
  {
    // Assert against the app's own setting rather than a copy of the number,
    // so changing the threshold can't silently leave this test lying.
    const threshold = await page.evaluate(() => IDLE_PAUSE_MS);
    check('the pause threshold is a single named setting', threshold === 12000, threshold);

    // Headless Chromium has no microphone, so stand in for the mic itself.
    // Everything under test (the timer, the state, the resume path) is real.
    await page.evaluate(() => {
      window.__realStart = startMic; window.__realStop = stopMic;
      startMic = () => { setMic(true); };
      stopMic = () => { setMic(false); };
    });

    await page.evaluate(() => { startMic(); });
    check('starts out recording, not paused',
      await page.evaluate(() => listening === true && idlePaused() === false));

    // Just short of the threshold it must still be running — no early pause.
    await page.waitForTimeout(threshold - 3000);
    check('still recording just before the threshold',
      await page.evaluate(() => listening === true && idlePaused() === false));

    const playsBefore = await page.evaluate(() => JSON.stringify(G().plays));
    const paused = await page.waitForFunction(
      () => listening === false && idlePaused() === true, { timeout: 8000 },
    ).then(() => true).catch(() => false);
    check('pauses on its own after the idle threshold', paused);

    // Nothing already tagged may be disturbed by the pause.
    const intact = await page.evaluate((before) => {
      const now = G().plays, then = JSON.parse(before);
      return now.length === then.length
        && then.every((p, i) => Object.keys(p).every((k) => String(now[i][k] ?? '') === String(p[k] ?? '')));
    }, playsBefore);
    check('pausing did not disturb anything already tagged', intact);

    // A play movement brings recording straight back.
    await page.evaluate(() => { $('next').click(); });
    check('a play movement resumes recording automatically',
      await page.waitForFunction(() => listening === true && idlePaused() === false, { timeout: 5000 })
        .then(() => true).catch(() => false));

    // Boundary: activity landing right at the deadline must never produce a
    // pause-then-instant-resume flicker.
    await page.evaluate((ms) => new Promise((resolve) => {
      window.__flickers = 0;
      let n = 0;
      // Re-arm first so each tick is measured from a known deadline, then
      // land just inside it three times running.
      noteActivity();
      const tick = () => {
        if (idlePaused()) window.__flickers++;
        noteActivity();
        if (++n >= 3) { resolve(); return; }
        setTimeout(tick, ms - 25);
      };
      setTimeout(tick, ms - 25);
    }), threshold);
    check('activity right at the deadline never causes a pause flicker',
      await page.evaluate(() => window.__flickers) === 0);
    check('still recording after repeated deadline-edge activity',
      await page.evaluate(() => listening === true && idlePaused() === false));

    // Talking isn't "activity", but a pause must not land mid-sentence.
    await page.evaluate(() => { _lastVoiceAt = Date.now(); armIdleTimer(30); });
    await page.waitForTimeout(250);
    check('does not cut a coach off mid-sentence',
      await page.evaluate(() => listening === true && idlePaused() === false));
    await page.evaluate(() => { _lastVoiceAt = 0; armIdleTimer(30); });
    check('pauses once the talking stops',
      await page.waitForFunction(() => listening === false && idlePaused() === true, { timeout: 6000 })
        .then(() => true).catch(() => false));

    // Reconnect/status traffic must not read as activity. This is the exact
    // message the extension sends while idle-polling.
    await page.evaluate(() => { startMic(); });
    await page.evaluate(() => {
      window.postMessage({ source: 'snapcount-bridge', type: 'state-request', reqId: 'test' }, '*');
    });
    await page.waitForTimeout(300);
    const armedAfterPoll = await page.evaluate(() => _idleTimer !== null && listening === true);
    check('a status poll does not count as activity', armedAfterPoll);

    await page.evaluate(() => { startMic = window.__realStart; stopMic = window.__realStop; setMic(false); });
  }

  check('no page errors', errors.length === 0, JSON.stringify(errors));

  await browser.close();
  appServer.close();
  process.exit(failCount() ? 1 : 0);
})().catch((e) => { console.error('SUITE CRASH:', e); process.exit(1); });
