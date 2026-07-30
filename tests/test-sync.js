// Two-coach live sync suite: Coach A tags film on one browser profile while
// Coach B watches and fixes tags from a second, fully isolated profile, both
// talking to a local fake Firebase RTDB. Covers connect, live tag flow both
// directions, Coach A non-disruption, dead-Wi-Fi reconnect, and offline
// catch-up.
const { loadPlaywright, serveApp, bootToSample, enableSync, check, failCount, waitFor } = require('./helpers');
const { createFakeRtdb } = require('./fake-rtdb');

const APP_PORT = 8123;
const RTDB_PORT = 9871;
const RTDB_URL = 'http://127.0.0.1:' + RTDB_PORT;
const CODE = 'test-team';

(async () => {
  const { chromium } = loadPlaywright();
  const appServer = await serveApp(APP_PORT);
  const rtdb = createFakeRtdb();
  await new Promise((r) => rtdb.listen(RTDB_PORT, '127.0.0.1', r));
  const appUrl = 'http://127.0.0.1:' + APP_PORT + '/';

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 950 } });
  const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  const errsA = [], errsB = [];
  pageA.on('pageerror', (e) => errsA.push(String(e)));
  pageB.on('pageerror', (e) => errsB.push(String(e)));

  console.log('SYNC 1 — Coach A connects and seeds the team');
  await bootToSample(pageA, appUrl);
  await enableSync(pageA, RTDB_URL, CODE);
  const seeded = await waitFor(async () => {
    const r = await fetch('http://127.0.0.1:' + RTDB_PORT + '/__tree');
    const t = await r.json();
    return t.snapcount && t.snapcount[CODE] && t.snapcount[CODE].state ? t.snapcount[CODE].state : null;
  }, 6000);
  check('snapshot lands on the server', !!seeded);
  const badgeA = await pageA.$eval('#syncBadge', (el) => el.textContent);
  check('Coach A status is plain language', /Connected|Catching up/.test(badgeA), badgeA);

  console.log('SYNC 2 — Coach B joins fresh and receives the whole game');
  await pageB.goto(appUrl);
  await pageB.waitForTimeout(400);
  const bStart = await pageB.$('#wStart'); if (bStart && await bStart.isVisible()) { await bStart.click(); await pageB.waitForTimeout(250); }
  const bSkip = await pageB.$('#tourSkip'); if (bSkip && await bSkip.isVisible()) { await bSkip.click(); await pageB.waitForTimeout(250); }
  await enableSync(pageB, RTDB_URL, CODE);
  const bGot = await waitFor(() => pageB.evaluate(() => {
    const ids = Object.keys(coaches);
    for (const id of ids) {
      for (const cat of Object.keys(coaches[id].P || {})) {
        for (const g of coaches[id].P[cat].games || []) if ((g.plays || []).length) return g.plays.length;
      }
    }
    return 0;
  }), 8000);
  check('Coach B received the plays', bGot === 26, 'plays=' + bGot);
  await pageB.click('#cardOff'); await pageB.waitForTimeout(300);
  await pageB.click('.subcard'); await pageB.waitForTimeout(400);
  const bOnGame = await pageB.evaluate(() => !!(G() && G().uploaded && G().plays.length === 26));
  check('Coach B lands straight on the shared game (no setup gates)', bOnGame);
  const badgeB = await pageB.$eval('#syncBadge', (el) => el.textContent);
  check('Coach B status is plain language', /Connected|Live/.test(badgeB), badgeB);

  console.log('SYNC 3 — Coach A tags by voice; Coach B sees it live');
  const uidTagged = await pageA.evaluate(() => {
    const g = G(), m = M();
    const cc = m.columns.find((c) => /cover/i.test(c.name));
    g.plays[g.cursor][cc.name] = '';
    const uid = g.plays[g.cursor]._uid;
    voiceBuf = 'cover 2';
    finishVoice();
    return uid;
  });
  const bSees = await waitFor(() => pageB.evaluate((uid) => {
    const g = G(), m = M();
    const cc = m.columns.find((c) => /cover/i.test(c.name));
    const p = g.plays.find((x) => x._uid === uid);
    return p && p[cc.name] === 'Cover 2';
  }, uidTagged), 8000);
  check('tag arrives on Coach B within seconds', !!bSees);
  const bDom = await pageB.evaluate((uid) => {
    const g = G(), m = M();
    const cc = m.columns.find((c) => /cover/i.test(c.name));
    const idx = g.plays.findIndex((x) => x._uid === uid);
    const inp = [...document.querySelectorAll('#body input[data-c]')].find((i) => +i.dataset.ri === idx && i.dataset.c === cc.name);
    return inp ? inp.value : null;
  }, uidTagged);
  check('tag is visible in Coach B grid on screen', bDom === 'Cover 2', bDom);

  console.log('SYNC 4 — Coach B fixes a tag; Coach A is not disturbed');
  await pageA.focus('#utter');
  const aBefore = await pageA.evaluate(() => ({ cursor: G().cursor, focused: document.activeElement && document.activeElement.id }));
  const fixUid = await pageB.evaluate(() => {
    const g = G(), m = M();
    const cc = m.columns.find((c) => /cover/i.test(c.name));
    const idx = 4;
    const inp = [...document.querySelectorAll('#body input[data-c]')].find((i) => +i.dataset.ri === idx && i.dataset.c === cc.name);
    inp.value = 'Quarters';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return g.plays[idx]._uid;
  });
  const aGotFix = await waitFor(() => pageA.evaluate((uid) => {
    const g = G(), m = M();
    const cc = m.columns.find((c) => /cover/i.test(c.name));
    const p = g.plays.find((x) => x._uid === uid);
    return p && p[cc.name] === 'Quarters';
  }, fixUid), 8000);
  check('Coach B fix reaches Coach A', !!aGotFix);
  const aAfter = await pageA.evaluate(() => ({
    cursor: G().cursor,
    focused: document.activeElement && document.activeElement.id,
    toast: document.getElementById('toast') ? document.getElementById('toast').textContent : '',
  }));
  check('Coach A cursor did not move', aAfter.cursor === aBefore.cursor, aBefore.cursor + ' -> ' + aAfter.cursor);
  check('Coach A keeps keyboard focus', aAfter.focused === 'utter', aAfter.focused);
  check('no sync popup shown to Coach A', !/Synced/.test(aAfter.toast), JSON.stringify(aAfter.toast));

  console.log('SYNC 5 — Wi-Fi drops: reconnect + catch-up without losing the edit');
  await fetch('http://127.0.0.1:' + RTDB_PORT + '/__down', { method: 'POST' });
  const bDownStatus = await waitFor(async () => {
    const t = await pageB.$eval('#syncBadge', (el) => el.textContent);
    return /Reconnecting|Offline/.test(t) ? t : null;
  }, 10000);
  check('Coach B shows a plain reconnect status', !!bDownStatus, bDownStatus);
  const offlineUid = await pageB.evaluate(() => {
    const g = G(), m = M();
    const rc = m.columns.find((c) => /result/i.test(c.name));
    const idx = 6;
    const inp = [...document.querySelectorAll('#body input[data-c]')].find((i) => +i.dataset.ri === idx && i.dataset.c === rc.name);
    inp.value = 'TD';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return g.plays[idx]._uid;
  });
  const bQueued = await waitFor(() => pageB.evaluate(() => _pending.length > 0), 5000);
  check('offline edit is queued, not lost', !!bQueued);
  await fetch('http://127.0.0.1:' + RTDB_PORT + '/__up', { method: 'POST' });
  const aCaughtUp = await waitFor(() => pageA.evaluate((uid) => {
    const g = G(), m = M();
    const rc = m.columns.find((c) => /result/i.test(c.name));
    const p = g.plays.find((x) => x._uid === uid);
    return p && p[rc.name] === 'TD';
  }, offlineUid), 15000);
  check('queued edit reaches Coach A after reconnect', !!aCaughtUp);
  const bBack = await waitFor(async () => {
    const t = await pageB.$eval('#syncBadge', (el) => el.textContent);
    return /Connected|Live/.test(t) ? t : null;
  }, 15000);
  check('Coach B back to Connected', !!bBack, bBack);
  const bDrained = await waitFor(() => pageB.evaluate(() => _pending.length === 0), 8000);
  check('offline queue drained', !!bDrained);

  console.log('SYNC 6 — Coach A voice features still work with sync on');
  await pageA.fill('#utter', 'add cover 9 to coverage');
  await pageA.click('#logbtn');
  await pageA.waitForTimeout(400);
  const hasC9 = await pageA.evaluate(() => (M().known['COVERAGE'] || []).includes('Cover 9'));
  check('"add [tag] to [column]" voice command', hasC9);
  await pageA.evaluate(() => { const g = G(), m = M(); const cc = m.columns.find((c) => /cover/i.test(c.name)); g.plays[g.cursor][cc.name] = ''; renderBody(); renderObj(); });
  await pageA.fill('#utter', 'cover 3 robber');
  await pageA.click('#logbtn');
  await pageA.waitForTimeout(500);
  const covRule = await pageA.evaluate(() => { const g = G(), m = M(); const cc = m.columns.find((c) => /cover/i.test(c.name)); return g.plays[g.cursor][cc.name] || (g.cursor > 0 ? g.plays[g.cursor - 1][cc.name] : ''); });
  check('cover + following-word rule', covRule === 'Cover 3', covRule);

  check('no page errors on Coach A', errsA.length === 0, JSON.stringify(errsA));
  check('no page errors on Coach B', errsB.length === 0, JSON.stringify(errsB));

  await browser.close();
  appServer.close();
  rtdb.close();
  process.exit(failCount() ? 1 : 0);
})().catch((e) => { console.error('SUITE CRASH:', e); process.exit(1); });
