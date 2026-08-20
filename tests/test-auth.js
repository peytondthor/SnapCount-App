// Accounts in the browser: signing up, signing in, staying signed in, and —
// the one that matters most — two real coach accounts proven unable to see
// each other's film.
//
// The HTTP layer is a local stand-in, but behind it is a REAL PostgreSQL with
// the REAL migrations, so isolation is enforced by the actual policies. When
// this suite says Coach B cannot see Coach A's season, that is Postgres
// refusing it.
const http = require('http');
const fs = require('fs');
const { loadPlaywright, check, failCount, waitFor, APP_FILE } = require('./helpers');
const { createFakeSupabase } = require('./fake-supabase');

const APP_PORT = 8810;
const API_PORT = 8811;
const API_URL = 'http://127.0.0.1:' + API_PORT;

// Serves the real app file with the hosted-service configuration injected —
// the same one line a deployed build would carry.
function serveConfiguredApp(port) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let html = fs.readFileSync(APP_FILE, 'utf8');
      const cfg = `<script>window.SNAPCOUNT_CONFIG={url:${JSON.stringify(API_URL)},anonKey:"test-anon-key"};</script>`;
      html = html.replace('</head>', cfg + '</head>');
      res.setHeader('Content-Type', 'text/html');
      res.end(html);
    });
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

(async () => {
  let api;
  try { api = await createFakeSupabase(); }
  catch (e) { console.log('  SKIPPED — ' + e.message); process.exit(0); }
  await api.listen(API_PORT);
  const appServer = await serveConfiguredApp(APP_PORT);
  const appUrl = 'http://127.0.0.1:' + APP_PORT + '/';

  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });

  // Each coach gets a fully separate browser profile — separate storage,
  // separate session — the way two different people would be.
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  // The app pulls webfonts from Google. That host is unreachable here, and a
  // hanging stylesheet request delays <body> long enough to break the reload
  // that signing out performs. Blocking it keeps the test measuring the app
  // rather than the network — fonts are irrelevant to everything under test.
  for (const ctx of [ctxA, ctxB]) {
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  }

  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  const errsA = []; const errsB = [];
  pageA.on('pageerror', (e) => errsA.push(String(e)));
  pageB.on('pageerror', (e) => errsB.push(String(e)));

  const signUp = async (page, email, pass, team, kind) => {
    await page.fill('#authEmail', email);
    await page.fill('#authPass', pass);
    if (team != null) await page.fill('#authTeam', team);
    if (kind) await page.selectOption('#authKind', kind);
    await page.click('#authGo');
  };

  console.log('AUTH 1 — the app asks for a sign-in before showing anything');
  {
    await pageA.goto(appUrl);
    await pageA.waitForTimeout(600);
    const authVisible = await pageA.$eval('#authScreen', (el) => getComputedStyle(el).display !== 'none');
    check('sign-in screen is shown', authVisible);
    // Hit-test rather than trusting styles: what actually receives a click in
    // the middle of the screen must be the sign-in screen, not the tool behind
    // it. (An overlay that merely looks like it covers has bitten this app
    // before, in the opposite direction.)
    const onTop = await pageA.evaluate(() => {
      const el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      return !!(el && el.closest('#authScreen'));
    });
    check('the coaching tool cannot be clicked before signing in', onTop);
  }

  console.log('AUTH 2 — creating an account');
  {
    await pageA.click('#authSwitch'); // switch to "create an account"
    await pageA.waitForTimeout(150);
    const label = await pageA.$eval('#authGo', (el) => el.textContent);
    check('the button changes to creating an account', /create/i.test(label), label);

    // A password the service will refuse, to prove the message is plain.
    await signUp(pageA, 'coach.a@example.com', 'short', 'A Team', 'solo');
    await pageA.waitForTimeout(500);
    const short = await pageA.$eval('#authMsg', (el) => el.textContent);
    check('a too-short password is explained in plain words', /at least 8/i.test(short), short);
    check('and never shows raw server wording', !/422|msg|error_description/i.test(short));

    await pageA.fill('#authPass', 'goodpassword1');
    await pageA.click('#authGo');
    const inApp = await waitFor(async () => {
      const hidden = await pageA.$eval('#authScreen', (el) => getComputedStyle(el).display === 'none');
      return hidden ? true : null;
    }, 10000);
    check('a valid signup gets the coach into the app', !!inApp);
    const orgMade = await api.query("select name, kind, subscription_status as s from public.orgs where name='A Team'");
    check('their team is created', orgMade.rows.length === 1, JSON.stringify(orgMade.rows[0] || {}));
    check('and starts unpaid', orgMade.rows[0].s === 'none', orgMade.rows[0].s);
  }

  console.log('AUTH 3 — signing up twice with the same email is refused clearly');
  {
    await pageB.goto(appUrl);
    await pageB.waitForTimeout(600);
    await pageB.click('#authSwitch');
    await pageB.waitForTimeout(150);
    await signUp(pageB, 'coach.a@example.com', 'goodpassword1', 'Duplicate', 'solo');
    await pageB.waitForTimeout(600);
    const msg = await pageB.$eval('#authMsg', (el) => el.textContent);
    check('a duplicate email is explained, and points to signing in',
      /already/i.test(msg) && /sign(ing)? in/i.test(msg), msg);
  }

  console.log('AUTH 4 — wrong password is refused without revealing anything');
  {
    await pageB.click('#authSwitch'); // back to sign in
    await pageB.waitForTimeout(150);
    await pageB.fill('#authEmail', 'coach.a@example.com');
    await pageB.fill('#authPass', 'not-the-password');
    await pageB.click('#authGo');
    await pageB.waitForTimeout(600);
    const wrong = await pageB.$eval('#authMsg', (el) => el.textContent);
    check('a wrong password is refused', /don.t match/i.test(wrong), wrong);

    // An address with no account must give the SAME answer, so this cannot be
    // used to find out who has an account.
    await pageB.fill('#authEmail', 'nobody@example.com');
    await pageB.fill('#authPass', 'not-the-password');
    await pageB.click('#authGo');
    await pageB.waitForTimeout(600);
    const unknown = await pageB.$eval('#authMsg', (el) => el.textContent);
    check('an unknown email gives the identical answer', unknown === wrong, unknown);
  }

  console.log('AUTH 5 — two coaches cannot see each other\'s film');
  {
    // Coach A subscribes and tags something.
    await api.exec("update public.orgs set subscription_status='active' where name='A Team'");
    await pageA.evaluate(() => { coaches[activeCoach].name = 'SECRET-A-PLAYBOOK'; });
    await pageA.evaluate(() => doSave());
    const savedA = await waitFor(async () => {
      const r = await api.query("select data from public.season_data");
      return r.rows.length ? r.rows : null;
    }, 8000);
    check('Coach A\'s work reaches the server', !!savedA);
    check('and it contains their data', JSON.stringify(savedA[0].data).includes('SECRET-A-PLAYBOOK'));

    // Coach B makes a separate account.
    await pageB.click('#authSwitch');
    await pageB.waitForTimeout(150);
    await signUp(pageB, 'coach.b@example.com', 'goodpassword2', 'B Team', 'solo');
    const bIn = await waitFor(async () => {
      const hidden = await pageB.$eval('#authScreen', (el) => getComputedStyle(el).display === 'none');
      return hidden ? true : null;
    }, 10000);
    check('Coach B gets their own account', !!bIn);

    // The whole point.
    const bSees = await pageB.evaluate(() => JSON.stringify(coaches));
    check('Coach B cannot see Coach A\'s playbook', !bSees.includes('SECRET-A-PLAYBOOK'));

    // Directly asking the server as Coach B returns nothing of Coach A's.
    const bLoad = await pageB.evaluate(async () => {
      const r = await acctRpc('sc_load');
      return JSON.stringify(r.body || {});
    });
    check('asking the server directly as Coach B returns none of it', !bLoad.includes('SECRET-A-PLAYBOOK'));
    check('and Coach B gets their own team back instead', /B Team/.test(bLoad), bLoad.slice(0, 120));
  }

  console.log('AUTH 6 — staying signed in across a restart');
  {
    const page2 = await ctxA.newPage();
    await page2.goto(appUrl);
    const straightIn = await waitFor(async () => {
      const hidden = await page2.$eval('#authScreen', (el) => getComputedStyle(el).display === 'none');
      return hidden ? true : null;
    }, 10000);
    check('a returning coach is not asked to sign in again', !!straightIn);
    const restored = await page2.evaluate(() => JSON.stringify(coaches));
    check('and their work comes back', restored.includes('SECRET-A-PLAYBOOK'));
    await page2.close();
  }

  console.log('AUTH 7 — subscription problems stop saving but never reading');
  {
    await api.exec("update public.orgs set subscription_status='past_due' where name='A Team'");
    await pageA.reload();
    await waitFor(async () => {
      const hidden = await pageA.$eval('#authScreen', (el) => getComputedStyle(el).display === 'none');
      return hidden ? true : null;
    }, 10000);

    const stillThere = await pageA.evaluate(() => JSON.stringify(coaches));
    check('their existing film still loads after a failed payment', stillThere.includes('SECRET-A-PLAYBOOK'));

    const banner = await waitFor(async () => {
      const b = await pageA.$('#subBanner');
      if (!b) return null;
      const vis = await b.evaluate((el) => getComputedStyle(el).display !== 'none');
      return vis ? b.evaluate((el) => el.textContent) : null;
    }, 6000);
    check('a plain message explains the payment problem', !!banner && /payment/i.test(banner), banner && banner.slice(0, 80));
    check('and reassures them their work is safe', !!banner && /safe/i.test(banner));

    // A save must be refused by the server, and said so — not silently dropped.
    await pageA.evaluate(() => { coaches[activeCoach].name = 'SHOULD-NOT-SAVE'; });
    await pageA.evaluate(() => doSave());
    await pageA.waitForTimeout(900);
    const onServer = await api.query('select data from public.season_data');
    check('the refused change never reaches the server',
      !JSON.stringify(onServer.rows[0].data).includes('SHOULD-NOT-SAVE'));
    const status = await pageA.$eval('#saveStatus', (el) => el.textContent);
    check('and the coach is told, rather than it failing silently',
      /subscription/i.test(status) || /aren.t being saved/i.test(status), status);

    // Paying again restores writing.
    await api.exec("update public.orgs set subscription_status='active' where name='A Team'");
    await pageA.reload();
    await waitFor(async () => pageA.$eval('#authScreen', (el) => getComputedStyle(el).display === 'none').then((h) => h || null), 10000);
    await pageA.evaluate(() => { coaches[activeCoach].name = 'PAID-AGAIN'; });
    await pageA.evaluate(() => doSave());
    const restored = await waitFor(async () => {
      const r = await api.query('select data from public.season_data');
      return JSON.stringify(r.rows[0].data).includes('PAID-AGAIN') ? true : null;
    }, 8000);
    check('paying again lets work save immediately', !!restored);
  }

  console.log('AUTH 8 — signing out clears the account from this browser');
  {
    // Signing out reloads the page, so anything evaluated across that moment
    // races the navigation. Trigger it without awaiting, then wait for the
    // fresh page before asking it anything.
    pageA.evaluate(() => acctSignOut()).catch(() => {});
    await pageA.waitForLoadState('load').catch(() => {});
    const askedAgain = await waitFor(async () => {
      try {
        const vis = await pageA.$eval('#authScreen', (e) => getComputedStyle(e).display !== 'none');
        return vis || null;
      } catch (e) { return null; } // mid-navigation
    }, 10000);
    check('signing out returns to the sign-in screen', !!askedAgain);
    const leftBehind = await pageA.evaluate(() => localStorage.getItem('snapcount_session_v1'));
    check('no session is left behind in the browser', !leftBehind, String(leftBehind));
    const dataLeft = await pageA.evaluate(() => localStorage.getItem('snapcount_v1'));
    check('and no film is left cached for the next person on this computer', !dataLeft);
  }

  console.log('AUTH 9 — a server problem never loses the coach\'s work');
  {
    await pageB.evaluate(() => { coaches[activeCoach].name = 'OFFLINE-WORK'; });
    api.setFailNextSave(true);
    await pageB.evaluate(() => doSave());
    await pageB.waitForTimeout(800);
    const kept = await pageB.evaluate(() => new Promise((res) => {
      const rq = indexedDB.open('snapcount', 1);
      rq.onsuccess = () => {
        const g = rq.result.transaction('kv', 'readonly').objectStore('kv').get('snapcount_v1');
        g.onsuccess = () => res(String(g.result || ''));
        g.onerror = () => res('');
      };
      rq.onerror = () => res('');
    }));
    check('work is still kept on this computer when the server fails', kept.includes('OFFLINE-WORK'));
    const msg = await pageB.$eval('#saveStatus', (el) => el.textContent);
    check('and the coach is told something went wrong', /wrong|try again|reach/i.test(msg), msg);
    api.setFailNextSave(false);
  }

  check('no page errors for Coach A', errsA.length === 0, JSON.stringify(errsA.slice(0, 2)));
  check('no page errors for Coach B', errsB.length === 0, JSON.stringify(errsB.slice(0, 2)));

  await browser.close();
  appServer.close();
  api.close();
  process.exit(failCount() ? 1 : 0);
})().catch((e) => { console.error('SUITE CRASH:', e); process.exit(1); });
