// Real-extension regression suite: loads the actual unpacked extension/
// folder into an isolated Chromium profile (the same way a coach does via
// chrome://extensions -> Load unpacked) and drives it directly, rather than
// mocking chrome.* APIs. Grown one bug-fix at a time — see the section
// headers for what each block guards against.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { loadPlaywright, check, failCount, launchExtension, serveApp, bootToSample, bootLoadedPage, waitFor } = require('./helpers');

(async () => {
  const { chromium } = loadPlaywright();

  console.log('EXT 1 — calibration capture times out with a visible message, not a silent hang');
  {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir);
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto(`chrome-extension://${extId}/calibrate.html`);
    await page.waitForTimeout(300);

    await page.click('#listenNext');
    const listeningText = await page.$eval('#captureTextNext', (el) => el.textContent);
    check('shows "Listening..." right after clicking', /Listening/.test(listeningText), listeningText);

    // Real 30-second capture timeout (matches CAPTURE_TIMEOUT_MS in both
    // content-hudl.js and calibrate.js) — wait past it without ever pressing
    // a key, exactly what an abandoned or failed calibration looks like.
    await page.waitForTimeout(31000);
    const afterTimeout = await page.$eval('#captureTextNext', (el) => el.textContent);
    check('shows a friendly timeout message instead of hanging forever', /try again/i.test(afterTimeout), afterTimeout);
    const boxClass = await page.$eval('#captureBoxNext', (el) => el.className);
    check('capture box drops the "listening" pulse state after timeout', !boxClass.includes('listening'), boxClass);
    const useBtnDisabled = await page.$eval('#useNext', (el) => el.disabled);
    check('"Use this" stays disabled after a timeout (nothing was captured)', useBtnDisabled === true);

    // Confirm listening again afterward still works normally (timeout didn't
    // wedge the flow).
    await page.click('#listenNext');
    await page.waitForTimeout(200);
    const relisten = await page.$eval('#captureTextNext', (el) => el.textContent);
    check('clicking Start listening again after a timeout works normally', /Listening/.test(relisten), relisten);
    await page.keyboard.down('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(300);
    const captured = await page.$eval('#useNext', (el) => el.disabled);
    check('a real keypress after re-listening is still captured', captured === false);

    check('no page errors', errs.length === 0, JSON.stringify(errs));
    await ctx.close();
  }

  console.log('EXT 2 — an unusual remote key (not on the hardcoded shortlist) still gets captured');
  {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir);
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto(`chrome-extension://${extId}/calibrate.html`);
    await page.waitForTimeout(300);

    await page.click('#listenNext');
    await page.waitForTimeout(200);
    // 'F13' stands in for a vendor media/remote key this codebase never
    // hardcoded a display name for — the exact shape of the bug: some key
    // outside the KEY_LABEL table and longer than one character.
    await page.evaluate(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F13', bubbles: true, cancelable: true }));
      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'F13', bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(300);
    const useBtnEnabled = await page.$eval('#useNext', (el) => !el.disabled);
    check('an unmapped key is still recognized as a valid capture', useBtnEnabled);
    const capturedText = await page.$eval('#captureTextNext', (el) => el.textContent);
    check('the raw key name shows up somewhere in the capture display', capturedText.includes('F13'), capturedText);

    check('no page errors', errs.length === 0, JSON.stringify(errs));
    await ctx.close();
  }

  console.log('EXT 3 — a failed save on the last calibration step is shown, not silent');
  {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir);
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));

    // Simulate chrome.storage.sync.set reporting failure via
    // chrome.runtime.lastError, the same way a real quota or storage error
    // would surface — before calibrate.js's own script runs.
    await page.addInitScript(() => {
      window.__realSyncSet = chrome.storage.sync.set.bind(chrome.storage.sync);
      window.__failNextSave = true;
      chrome.storage.sync.set = function (items, cb) {
        if (window.__failNextSave) {
          Object.defineProperty(chrome.runtime, 'lastError', { value: { message: 'test-simulated quota error' }, configurable: true });
          try { cb && cb(); } finally { delete chrome.runtime.lastError; }
          return;
        }
        return window.__realSyncSet(items, cb);
      };
    });
    await page.goto(`chrome-extension://${extId}/calibrate.html`);
    await page.waitForTimeout(300);

    // Capture both steps quickly with plain single keys.
    await page.click('#listenNext');
    await page.waitForTimeout(150);
    await page.keyboard.down('ArrowRight'); await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(200);
    await page.click('#useNext');
    await page.waitForTimeout(150);
    await page.click('#listenPrev');
    await page.waitForTimeout(150);
    await page.keyboard.down('ArrowLeft'); await page.keyboard.up('ArrowLeft');
    await page.waitForTimeout(200);
    await page.click('#usePrev'); // this is the save that's rigged to fail
    await page.waitForTimeout(200);

    const errVisible = await page.$eval('#finishErr', (el) => getComputedStyle(el).display !== 'none');
    check('a failed save shows an error message', errVisible);
    const errText = await page.$eval('#finishErr', (el) => el.textContent);
    check('error message names the underlying problem', /test-simulated quota error/.test(errText), errText);
    const donePanelActive = await page.$eval('#panelDone', (el) => el.classList.contains('active'));
    check('does NOT falsely show the success screen', !donePanelActive);
    const usePrevEnabled = await page.$eval('#usePrev', (el) => !el.disabled);
    check('"Use this & finish" stays clickable so the coach can retry', usePrevEnabled);

    // Let the retry actually succeed and confirm the success path still works.
    await page.evaluate(() => { window.__failNextSave = false; });
    await page.click('#usePrev');
    await page.waitForTimeout(300);
    const doneNow = await page.$eval('#panelDone', (el) => el.classList.contains('active'));
    check('retrying after the fix succeeds and shows the success screen', doneNow);

    check('no page errors', errs.length === 0, JSON.stringify(errs));
    await ctx.close();
  }

  console.log('EXT 4 — signal timestamp lives in shared session storage, not a variable tied to one worker instance');
  {
    // Note on what this does and doesn't prove: forcing Chrome to literally
    // kill and relaunch this service worker on demand isn't something
    // Playwright can trigger reliably — chrome.runtime.reload() on an
    // unpacked, CLI-loaded extension left it briefly unreachable in this
    // harness (ERR_BLOCKED_BY_CLIENT), which looks like a quirk of how
    // --load-extension wires up dev extensions, not something that happens
    // to a normally installed one. Rather than fight that, this test proves
    // the actual mechanism the fix relies on: the timestamp is written to
    // chrome.storage.session (which Chrome documents as living outside any
    // single worker instance, for the life of the browser session) and can
    // be read back from a completely separate page/context — i.e. it is not
    // sitting in a JS variable whose lifetime is tied to one execution.
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir);
    const page = await ctx.newPage();
    await page.goto(`chrome-extension://${extId}/popup.html`);
    await page.waitForTimeout(300);

    const sentAt = await page.evaluate(() => {
      const t = Date.now();
      chrome.runtime.sendMessage({ type: 'snapcount-hudl-navkey', key: 'next' });
      return t;
    });
    await page.waitForTimeout(200);
    const viaMessage = await page.evaluate(() => new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'snapcount-get-status' }, (resp) => resolve(resp.lastHudlSignalAt));
    }));
    check('status reflects the signal via the normal message path', viaMessage >= sentAt, viaMessage + ' vs ' + sentAt);

    // Read the same value directly out of chrome.storage.session from an
    // entirely separate page — proving it's sitting in shared, worker-
    // independent storage, not a variable scoped to whichever script handled
    // the message above.
    const page2 = await ctx.newPage();
    await page2.goto(`chrome-extension://${extId}/popup.html`);
    await page2.waitForTimeout(300);
    const viaStorage = await page2.evaluate(() => new Promise((resolve) => {
      chrome.storage.session.get('lastHudlSignalAt', (items) => resolve(items.lastHudlSignalAt));
    }));
    check('the timestamp is readable straight from chrome.storage.session', viaStorage === sentAt || viaStorage === viaMessage, viaStorage);
    check('storage.session value matches what the message API reported (same source of truth)', viaStorage === viaMessage, 'storage=' + viaStorage + ' message=' + viaMessage);

    await ctx.close();
  }

  console.log('EXT 5 — a keypress inside a same-origin iframe on hudl.com is observed (all_frames)');
  {
    // hudl.com itself is unreachable from this environment (network policy
    // blocks it outright), so there's no way to test against Hudl's real
    // page here. This is the closest available substitute: a fake hostname
    // ending in .hudl.com, matching the extension's real *://*.hudl.com/*
    // pattern exactly, mapped to 127.0.0.1 via /etc/hosts, serving a page
    // with a same-origin iframe holding a focusable element — standing in
    // for an embedded video player. Requires root to edit /etc/hosts; skips
    // cleanly if that's not available rather than failing the whole suite.
    const FAKE_HOST = 'sc-test-fixture.hudl.com';
    const PORT = 8791;
    const HOSTS_PATH = '/etc/hosts';
    const FRAME_DIR = path.join(__dirname, 'fixtures', 'hudlframe');

    let canEditHosts = false;
    let originalHosts = null;
    try {
      originalHosts = fs.readFileSync(HOSTS_PATH, 'utf8');
      fs.writeFileSync(HOSTS_PATH, originalHosts); // round-trip write access check
      canEditHosts = true;
    } catch (e) { /* not root / read-only — skip below */ }

    if (!canEditHosts) {
      console.log('  SKIPPED — no write access to /etc/hosts in this environment');
    } else {
      try {
        fs.writeFileSync(HOSTS_PATH, originalHosts + `\n127.0.0.1 ${FAKE_HOST}\n`);
        const server = http.createServer((req, res) => {
          const file = req.url === '/' || req.url === '/top.html' ? 'top.html' : 'frame.html';
          res.setHeader('Content-Type', 'text/html');
          res.end(fs.readFileSync(path.join(FRAME_DIR, file)));
        });
        await new Promise((resolve) => server.listen(PORT, '0.0.0.0', resolve));

        // Build a copy of the extension with all_frames reverted (the exact
        // pre-fix manifest) so "before" exercises real old behavior, not an
        // assumption about it.
        function buildPreFixCopy() {
          const src = path.join(__dirname, '..', 'extension');
          const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-prefix-'));
          for (const f of fs.readdirSync(src)) {
            const s = path.join(src, f);
            const d = path.join(dst, f);
            if (fs.statSync(s).isDirectory()) fs.cpSync(s, d, { recursive: true });
            else fs.copyFileSync(s, d);
          }
          const manifest = JSON.parse(fs.readFileSync(path.join(dst, 'manifest.json'), 'utf8'));
          const hudlEntry = manifest.content_scripts.find((c) => c.js.includes('content-hudl.js'));
          delete hudlEntry.all_frames;
          fs.writeFileSync(path.join(dst, 'manifest.json'), JSON.stringify(manifest, null, 2));
          return dst;
        }

        async function runScenario(extDir) {
          const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-verify-'));
          const { ctx, extId } = await launchExtension(chromium, userDataDir, extDir);
          const page = await ctx.newPage();
          await page.goto(`http://${FAKE_HOST}:${PORT}/top.html`);
          await page.waitForTimeout(400);
          const frame = page.frames().find((f) => f.url().includes('frame.html'));
          if (!frame) throw new Error('iframe never loaded');
          await frame.locator('#target').click();
          await frame.locator('#target').press('ArrowRight'); // default "next" key, quick tap
          await page.waitForTimeout(300);
          const statusPage = await ctx.newPage();
          await statusPage.goto(`chrome-extension://${extId}/popup.html`);
          await statusPage.waitForTimeout(200);
          const resp = await statusPage.evaluate(() => new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: 'snapcount-get-status' }, (r) => resolve(r));
          }));
          const seen = !!(resp && resp.lastHudlSignalAt && Date.now() - resp.lastHudlSignalAt < 5000);
          await ctx.close();
          return seen;
        }

        const preFixDir = buildPreFixCopy();
        const beforeSeen = await runScenario(preFixDir);
        check('pre-fix extension does NOT observe a keypress inside the iframe', beforeSeen === false, 'signalSeen=' + beforeSeen);

        const afterSeen = await runScenario(path.join(__dirname, '..', 'extension'));
        check('fixed extension DOES observe the same keypress inside the iframe', afterSeen === true, 'signalSeen=' + afterSeen);

        server.close();
      } finally {
        fs.writeFileSync(HOSTS_PATH, originalHosts);
      }
    }
  }

  console.log('EXT 6 — tab detection and broadcasting still work without the "tabs" permission');
  {
    // manifest.json used to request the broad "tabs" permission. Nothing in
    // the code actually needs it: querying by hudl.com URL is already
    // covered by the declared host_permissions, and broadcasting to every
    // open tab only ever needs tab ids, which chrome.tabs.query() returns
    // regardless of permissions. This proves both paths still work with
    // that permission removed, rather than just trusting the reasoning.
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'extension', 'manifest.json'), 'utf8'));
    check('"tabs" permission is no longer requested', !(manifest.permissions || []).includes('tabs'), JSON.stringify(manifest.permissions));

    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir);
    const PORT = 8793;
    const server = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end(fs.readFileSync(path.join(__dirname, 'fixtures', 'minimal.html')));
    });
    await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));

    // Two open "Snap Count" tabs (content-bridge.js matches http://localhost/*).
    const tabA = await ctx.newPage();
    await tabA.goto(`http://localhost:${PORT}/`);
    const tabB = await ctx.newPage();
    await tabB.goto(`http://localhost:${PORT}/`);
    await tabA.waitForTimeout(200);

    // Broadcast a navkey from a non-tab extension context (same pattern as
    // a real Hudl-tab signal reaching background.js), and confirm the
    // background worker's chrome.tabs.query({}) broadcast still reaches
    // every other open tab without the "tabs" permission.
    const statusPage = await ctx.newPage();
    await statusPage.goto(`chrome-extension://${extId}/popup.html`);
    await statusPage.evaluate(() => chrome.runtime.sendMessage({ type: 'snapcount-hudl-navkey', key: 'next' }));
    await tabA.waitForTimeout(300);
    const gotA = await tabA.evaluate(() => window.__bridgeMsgs.length > 0);
    const gotB = await tabB.evaluate(() => window.__bridgeMsgs.length > 0);
    check('broadcast reaches tab A without "tabs" permission', gotA);
    check('broadcast reaches tab B without "tabs" permission', gotB);

    server.close();

    // "Hudl tab open" detection in the popup, which filters tabs.query by a
    // hudl.com URL pattern already covered by host_permissions.
    const HOSTS_PATH = '/etc/hosts';
    let originalHosts = null;
    let canEditHosts = false;
    try { originalHosts = fs.readFileSync(HOSTS_PATH, 'utf8'); fs.writeFileSync(HOSTS_PATH, originalHosts); canEditHosts = true; } catch (e) {}
    if (!canEditHosts) {
      console.log('  SKIPPED (Hudl-tab detection check) — no write access to /etc/hosts in this environment');
    } else {
      const FAKE_HOST = 'sc-test-fixture2.hudl.com';
      try {
        fs.writeFileSync(HOSTS_PATH, originalHosts + `\n127.0.0.1 ${FAKE_HOST}\n`);
        const hudlServer = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<html><body>fake hudl tab</body></html>'); });
        await new Promise((resolve) => hudlServer.listen(8794, '0.0.0.0', resolve));
        const hudlTab = await ctx.newPage();
        await hudlTab.goto(`http://${FAKE_HOST}:8794/`);
        await statusPage.reload();
        await statusPage.waitForTimeout(400);
        const tabStatus = await statusPage.$eval('#valTab', (el) => el.textContent);
        check('popup detects the open Hudl-matching tab without "tabs" permission', /Open/.test(tabStatus), tabStatus);
        hudlServer.close();
      } finally {
        fs.writeFileSync(HOSTS_PATH, originalHosts);
      }
    }

    await ctx.close();
  }

  console.log('EXT 7 — "Program my remote" reuses an already-open calibration tab');
  {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir);
    const popup = await ctx.newPage();
    await popup.goto(`chrome-extension://${extId}/popup.html`);
    await popup.waitForTimeout(200);

    function calibrateTabCount() {
      return ctx.pages().filter((p) => p.url().endsWith('/calibrate.html')).length;
    }

    await popup.click('#openCalibrate');
    await popup.waitForTimeout(300);
    check('first click opens exactly one calibration tab', calibrateTabCount() === 1, calibrateTabCount());

    // Switch focus elsewhere, then click again from a fresh popup instance
    // (a real popup closes as soon as you click away from it).
    const decoy = await ctx.newPage();
    await decoy.goto('about:blank');
    const popup2 = await ctx.newPage();
    await popup2.goto(`chrome-extension://${extId}/popup.html`);
    await popup2.waitForTimeout(200);
    await popup2.click('#openCalibrate');
    await popup2.waitForTimeout(300);
    check('clicking again does not open a second calibration tab', calibrateTabCount() === 1, calibrateTabCount());

    // Close the calibration tab, then confirm clicking again recovers by
    // opening a fresh one rather than trying (and failing) to focus a tab
    // that no longer exists.
    const calTab = ctx.pages().find((p) => p.url().endsWith('/calibrate.html'));
    await calTab.close();
    const popup3 = await ctx.newPage();
    await popup3.goto(`chrome-extension://${extId}/popup.html`);
    await popup3.waitForTimeout(200);
    await popup3.click('#openCalibrate');
    await popup3.waitForTimeout(300);
    check('closing the tab and clicking again opens a fresh one (no dead-end)', calibrateTabCount() === 1, calibrateTabCount());

    await ctx.close();
  }

  console.log('EXT 8 — always-visible status tag on the Hudl page (connected / recording)');
  {
    // Needs a hostname the extension actually targets, so /etc/hosts again.
    const FAKE_HOST = 'sc-test-status.hudl.com';
    const HUDL_PORT = 8795;
    const APP_PORT = 8796;
    const HOSTS_PATH = '/etc/hosts';

    let originalHosts = null, canEditHosts = false;
    try { originalHosts = fs.readFileSync(HOSTS_PATH, 'utf8'); fs.writeFileSync(HOSTS_PATH, originalHosts); canEditHosts = true; } catch (e) {}

    if (!canEditHosts) {
      console.log('  SKIPPED — no write access to /etc/hosts in this environment');
    } else {
      let hudlServer = null, appServer = null, ctx = null;
      try {
        fs.writeFileSync(HOSTS_PATH, originalHosts + `\n127.0.0.1 ${FAKE_HOST}\n`);
        hudlServer = http.createServer((req, res) => {
          const file = req.url === '/' || req.url === '/top.html' ? 'top.html' : 'frame.html';
          res.setHeader('Content-Type', 'text/html');
          res.end(fs.readFileSync(path.join(__dirname, 'fixtures', 'hudlframe', file)));
        });
        await new Promise((resolve) => hudlServer.listen(HUDL_PORT, '0.0.0.0', resolve));
        appServer = await serveApp(APP_PORT); // the real Snap Count app

        const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
        ({ ctx } = await launchExtension(chromium, userDataDir));

        const hudl = await ctx.newPage();
        const hudlErrs = [];
        hudl.on('pageerror', (e) => hudlErrs.push(String(e)));
        await hudl.goto(`http://${FAKE_HOST}:${HUDL_PORT}/top.html`);
        await hudl.waitForTimeout(700);

        // Reads the two rows out of the tag's shadow DOM.
        const readTag = () => hudl.evaluate(() => {
          const host = document.getElementById('snapcount-hudl-status');
          if (!host || !host.shadowRoot) return null;
          const rows = [...host.shadowRoot.querySelectorAll('.r')];
          return rows.map((r) => ({ text: r.textContent.trim(), cls: r.className }));
        });

        const initial = await readTag();
        check('status tag is present on the Hudl page', !!initial && initial.length === 2, JSON.stringify(initial));
        check('with no Snap Count open it reads "Not connected"', initial && initial[0].text === 'Not connected', initial && initial[0].text);
        check('with no Snap Count open it reads "Not recording"', initial && initial[1].text === 'Not recording', initial && initial[1].text);

        const blocksClicks = await hudl.evaluate(() => getComputedStyle(document.getElementById('snapcount-hudl-status')).pointerEvents);
        check('tag cannot intercept clicks meant for Hudl', blocksClicks === 'none', blocksClicks);

        const overlayCount = await hudl.evaluate(() => document.querySelectorAll('#snapcount-hudl-status').length);
        check('exactly one tag is drawn even though the page has an iframe', overlayCount === 1, overlayCount);

        // Open the real Snap Count app (content-bridge.js matches localhost)
        // and turn Hudl sync on, the way a coach would in settings.
        const app = await ctx.newPage();
        const appErrs = [];
        app.on('pageerror', (e) => appErrs.push(String(e)));
        await bootToSample(app, `http://localhost:${APP_PORT}/`);
        await app.evaluate(() => { curSettings().hudlSync = true; });

        const connected = await waitFor(async () => {
          const t = await readTag();
          return t && t[0].text === 'Connected' ? t : null;
        }, 12000);
        check('opening Snap Count flips the tag to "Connected"', !!connected, connected && connected[0].text);
        check('"Connected" row is styled as the good state', !!connected && /\bon\b/.test(connected[0].cls), connected && connected[0].cls);
        check('recording row still reads "Not recording"', !!connected && connected[1].text === 'Not recording', connected && connected[1].text);

        // Start recording in the app; the tag should follow within a poll.
        await app.evaluate(() => { listening = true; });
        const recording = await waitFor(async () => {
          const t = await readTag();
          return t && t[1].text === 'Recording' ? t : null;
        }, 12000);
        check('recording in Snap Count shows "Recording" on the Hudl page', !!recording, recording && recording[1].text);
        check('"Recording" row is styled as the recording state', !!recording && /\brec\b/.test(recording[1].cls), recording && recording[1].cls);
        check('connection row stays "Connected" while recording', !!recording && recording[0].text === 'Connected', recording && recording[0].text);

        // Stop recording — must go back, not stick on "Recording".
        await app.evaluate(() => { listening = false; });
        const stopped = await waitFor(async () => {
          const t = await readTag();
          return t && t[1].text === 'Not recording' ? t : null;
        }, 12000);
        check('stopping goes back to "Not recording"', !!stopped, stopped && stopped[1].text);

        // Sync switched off in Snap Count: saying "Connected" would promise
        // something that won't happen, so it must say so plainly instead.
        await app.evaluate(() => { curSettings().hudlSync = false; });
        const syncOff = await waitFor(async () => {
          const t = await readTag();
          return t && /sync off/i.test(t[0].text) ? t : null;
        }, 12000);
        check('turning Hudl sync off is reported, not shown as "Connected"', !!syncOff, syncOff && syncOff[0].text);

        // Closing Snap Count entirely must drop back to "Not connected".
        await app.close();
        const disconnected = await waitFor(async () => {
          const t = await readTag();
          return t && t[0].text === 'Not connected' ? t : null;
        }, 15000);
        check('closing Snap Count drops the tag to "Not connected"', !!disconnected, disconnected && disconnected[0].text);
        check('recording also clears when Snap Count goes away', !!disconnected && disconnected[1].text === 'Not recording', disconnected && disconnected[1].text);

        check('no page errors on the Hudl page', hudlErrs.length === 0, JSON.stringify(hudlErrs));
        check('no page errors in Snap Count', appErrs.length === 0, JSON.stringify(appErrs));
      } finally {
        if (ctx) await ctx.close();
        if (hudlServer) hudlServer.close();
        if (appServer) appServer.close();
        fs.writeFileSync(HOSTS_PATH, originalHosts);
      }
    }
  }

  console.log('EXT 9 — popup says so when a Hudl tab has no live copy of the script');
  {
    // The reported symptom: extension installed, Hudl tab open, but no status
    // tag anywhere and no explanation. Cause: Chrome only injects content
    // scripts when a page LOADS, so a Hudl tab that predates the install (or
    // an extension update) is running nothing. The popup must detect that and
    // say what to do rather than looking fine.
    const FAKE_HOST = 'sc-test-alive.hudl.com';
    const HUDL_PORT = 8798;
    const HOSTS_PATH = '/etc/hosts';
    let originalHosts = null, canEditHosts = false;
    try { originalHosts = fs.readFileSync(HOSTS_PATH, 'utf8'); fs.writeFileSync(HOSTS_PATH, originalHosts); canEditHosts = true; } catch (e) {}

    if (!canEditHosts) {
      console.log('  SKIPPED — no write access to /etc/hosts in this environment');
    } else {
      let hudlServer = null, ctx = null;
      try {
        fs.writeFileSync(HOSTS_PATH, originalHosts + `\n127.0.0.1 ${FAKE_HOST}\n`);
        hudlServer = http.createServer((req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end(fs.readFileSync(path.join(__dirname, 'fixtures', 'hudlframe', req.url === '/frame.html' ? 'frame.html' : 'top.html')));
        });
        await new Promise((r) => hudlServer.listen(HUDL_PORT, '0.0.0.0', r));

        const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
        let extId;
        ({ ctx, extId } = await launchExtension(chromium, userDataDir));

        const popup = await ctx.newPage();
        await popup.goto(`chrome-extension://${extId}/popup.html`);
        await popup.waitForTimeout(600);
        const noTab = await popup.$eval('#valTag', (el) => el.textContent);
        check('with no film open the popup says so in plain words', /No film open/.test(noTab), noTab);

        // A healthy Hudl tab: loaded while the extension was already present.
        const hudl = await ctx.newPage();
        await hudl.goto(`http://${FAKE_HOST}:${HUDL_PORT}/top.html`);
        await hudl.waitForTimeout(1200);
        await popup.reload();
        await popup.waitForTimeout(900);
        const healthy = await popup.$eval('#valTag', (el) => el.textContent);
        check('a properly-loaded Hudl tab reports the display is showing', /Showing on film/.test(healthy), healthy);
        const btnHiddenWhenFine = await popup.$eval('#reloadHudl', (el) => getComputedStyle(el).display === 'none');
        check('no "reload" prompt when everything is working', btnHiddenWhenFine);

        // The broken case — a Hudl tab that exists but has no live script —
        // can't be produced authentically in this harness: every way of
        // opening a *.hudl.com URL here also injects the script, and the one
        // real trigger (reloading the extension under an already-open tab)
        // leaves a CLI-loaded unpacked extension unreachable, as found
        // earlier in this project. So the two states above are verified end
        // to end for real, and this third one stubs only the background's
        // answer, to verify the part that was genuinely untested: that the
        // popup renders that answer as an actionable warning rather than
        // looking fine.
        await hudl.close();
        await popup.reload();
        await popup.waitForTimeout(300);
        await popup.evaluate(() => {
          const real = chrome.runtime.sendMessage.bind(chrome.runtime);
          chrome.runtime.sendMessage = (msg, cb) => {
            if (msg && msg.type === 'snapcount-hudl-tag-status') { cb({ tabs: 1, alive: false }); return; }
            return real(msg, cb);
          };
        });
        await popup.waitForTimeout(1800); // let the 1.5s status poll run
        const broken = await popup.$eval('#valTag', (el) => el.textContent);
        check('a Hudl tab with no live script is reported, not shown as fine', /Needs a refresh/.test(broken), broken);
        const btnShown = await popup.$eval('#reloadHudl', (el) => getComputedStyle(el).display !== 'none');
        check('the one-click "Reload my Hudl tab" fix is offered', btnShown);
        const rowWarn = await popup.$eval('#rowTag', (el) => el.className);
        check('that row is flagged as needing attention', /warn/.test(rowWarn), rowWarn);
      } finally {
        if (ctx) await ctx.close();
        if (hudlServer) hudlServer.close();
        fs.writeFileSync(HOSTS_PATH, originalHosts);
      }
    }
  }

  console.log('EXT 10 — popup diagnoses WHY Snap Count is unreachable, and 127.0.0.1 works');
  {
    const APP_PORT = 8799;
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir);
    const appServer = await serveApp(APP_PORT);
    try {
      const popup = await ctx.newPage();
      await popup.goto(`chrome-extension://${extId}/popup.html`);
      await popup.waitForTimeout(1400);
      const none = await popup.$eval('#valApp', (el) => el.textContent);
      check('with Snap Count closed the popup says so plainly', /Not open/.test(none), none);

      // 127.0.0.1 used to be unmatched by the manifest (Chrome treats it as a
      // different host from "localhost"), so a coach serving the app there got
      // a permanent, unexplained "Not connected".
      const app = await ctx.newPage();
      await bootToSample(app, `http://127.0.0.1:${APP_PORT}/`);
      await app.evaluate(() => { curSettings().hudlSync = true; });
      await popup.reload();
      const found = await waitFor(async () => {
        const t = await popup.$eval('#valApp', (el) => el.textContent);
        return /Connected|Recording/.test(t) ? t : null;
      }, 10000);
      check('Snap Count served on 127.0.0.1 is now reachable', !!found, found);

      const warnHidden = await popup.$eval('#fileWarn', (el) => getComputedStyle(el).display === 'none');
      check('no file-access warning shown when the app is reachable', warnHidden);

      // Recording state should surface in the popup too, not just on Hudl.
      await app.evaluate(() => { listening = true; });
      const rec = await waitFor(async () => {
        const t = await popup.$eval('#valApp', (el) => el.textContent);
        return /Recording/.test(t) ? t : null;
      }, 10000);
      check('popup reflects live recording state', !!rec, rec);
      await app.evaluate(() => { listening = false; });
    } finally {
      await ctx.close();
      appServer.close();
    }
  }

  console.log('EXT 11 — Snap Count bundled in the extension connects with no file access and no server');
  {
    // The point of the bundled copy: opening Snap Count as a downloaded file
    // needs a "Allow access to file URLs" toggle that is off by default, and
    // localhost needs a web server. Both fail as a silent "Not connected".
    // An extension page has neither dependency.
    const { generate, OUT_HTML, OUT_JS } = require('../tools/build-extension-app');
    const built = generate();
    check('generated snapcount.html is in sync with the app source',
      fs.existsSync(OUT_HTML) && fs.readFileSync(OUT_HTML, 'utf8') === built.html,
      'run: node tools/build-extension-app.js');
    check('generated snapcount-app.js is in sync with the app source',
      fs.existsSync(OUT_JS) && fs.readFileSync(OUT_JS, 'utf8') === built.js,
      'run: node tools/build-extension-app.js');
    // Manifest V3 blocks inline scripts on extension pages — if one ever
    // creeps back, the page renders but runs no JavaScript at all.
    check('bundled page has no inline script (MV3 would silently block it)',
      !/<script(?![^>]*\bsrc=)[^>]*>\s*\S/.test(built.html));

    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir);
    try {
      const popup = await ctx.newPage();
      await popup.goto(`chrome-extension://${extId}/popup.html`);
      await popup.waitForTimeout(300);
      await popup.click('#openApp');
      await popup.waitForTimeout(1200);

      const appPage = ctx.pages().find((p) => p.url().endsWith('/snapcount.html'));
      check('"Open Snap Count" opens the bundled app page', !!appPage, appPage && appPage.url());

      const appErrs = [];
      appPage.on('pageerror', (e) => appErrs.push(String(e)));

      // The app's JavaScript must actually be running — MV3 blocks inline
      // scripts on extension pages, which renders the markup but runs none of
      // the code, so check a real app global rather than just the HTML.
      const jsRan = await appPage.waitForFunction(
        () => typeof G === 'function' && typeof curSettings === 'function',
        { timeout: 10000 },
      ).then(() => true).catch(() => false);
      check('the app\'s JavaScript runs on the extension page', jsRan);

      // Boot it the same way a coach would, then switch Hudl sync on.
      await bootLoadedPage(appPage);
      await appPage.evaluate(() => { curSettings().hudlSync = true; });

      await popup.reload();
      const found = await waitFor(async () => {
        const t = await popup.$eval('#valApp', (el) => el.textContent);
        return /Connected|Recording/.test(t) ? t : null;
      }, 10000);
      check('bundled app is reachable with no file permission and no server', !!found, found);

      await appPage.evaluate(() => { listening = true; });
      const rec = await waitFor(async () => {
        const t = await popup.$eval('#valApp', (el) => el.textContent);
        return /Recording/.test(t) ? t : null;
      }, 10000);
      check('recording state from the bundled app is reported', !!rec, rec);
      await appPage.evaluate(() => { listening = false; });

      // Clicking again must focus the existing tab, not stack up copies.
      const popup2 = await ctx.newPage();
      await popup2.goto(`chrome-extension://${extId}/popup.html`);
      await popup2.waitForTimeout(300);
      await popup2.click('#openApp');
      await popup2.waitForTimeout(800);
      const appTabs = ctx.pages().filter((p) => p.url().endsWith('/snapcount.html')).length;
      check('clicking "Open Snap Count" again reuses the same tab', appTabs === 1, appTabs);

      check('no page errors in the bundled app', appErrs.length === 0, JSON.stringify(appErrs));
    } finally {
      await ctx.close();
    }
  }

  console.log('EXT 12 — a Hudl tab open BEFORE the extension arrives is revived automatically');
  {
    // The friction this removes: Chrome only injects content scripts on page
    // load, so a film tab that was already open when the extension was
    // installed or updated used to sit dead until the coach thought to
    // reload it. background.js now injects into those tabs directly.
    const FAKE_HOST = 'sc-test-revive.hudl.com';
    const PORT = 8800;
    const HOSTS_PATH = '/etc/hosts';
    let originalHosts = null, canEditHosts = false;
    try { originalHosts = fs.readFileSync(HOSTS_PATH, 'utf8'); fs.writeFileSync(HOSTS_PATH, originalHosts); canEditHosts = true; } catch (e) {}

    if (!canEditHosts) {
      console.log('  SKIPPED — no write access to /etc/hosts in this environment');
    } else {
      let server = null, ctx = null;
      try {
        fs.writeFileSync(HOSTS_PATH, originalHosts + `\n127.0.0.1 ${FAKE_HOST}\n`);
        server = http.createServer((req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end(fs.readFileSync(path.join(__dirname, 'fixtures', 'hudlframe', req.url === '/frame.html' ? 'frame.html' : 'top.html')));
        });
        await new Promise((r) => server.listen(PORT, '0.0.0.0', r));

        const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
        let extId, sw;
        ({ ctx, extId, sw } = await launchExtension(chromium, userDataDir));
        const hudl = await ctx.newPage();
        await hudl.goto(`http://${FAKE_HOST}:${PORT}/top.html`);
        await hudl.waitForTimeout(1000);

        // Strip the running copy out of the page, so the tab looks exactly
        // like one Chrome never injected into — a dead film tab.
        await hudl.evaluate(() => {
          const el = document.getElementById('snapcount-hudl-status');
          if (el) el.remove();
        });
        const goneNow = await hudl.evaluate(() => !document.getElementById('snapcount-hudl-status'));
        check('setup: the film tab has no on-screen display', goneNow);

        // Fire the same revival the extension runs on install/update.
        await sw.evaluate(() => reviveOpenTabs());
        const revived = await waitFor(
          () => hudl.evaluate(() => !!document.getElementById('snapcount-hudl-status')), 8000);
        check('the film tab is revived with no reload and no coach action', !!revived);

        const single = await hudl.evaluate(() => document.querySelectorAll('#snapcount-hudl-status').length);
        check('reviving does not leave two displays stacked up', single === 1, single);

        // And it must be a working copy, not a dead shell.
        const working = await waitFor(async () => {
          const t = await hudl.evaluate(() => {
            const h = document.getElementById('snapcount-hudl-status');
            if (!h || !h.shadowRoot) return null;
            return h.shadowRoot.querySelector('.r').textContent.trim();
          });
          return t || null;
        }, 8000);
        check('the revived display is live, not a frozen shell', !!working, working);
      } finally {
        if (ctx) await ctx.close();
        if (server) server.close();
        fs.writeFileSync(HOSTS_PATH, originalHosts);
      }
    }
  }

  console.log('EXT 13 — the remote works with no settings hunt, and the setup page ticks itself off');
  {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir);
    try {
      const app = await ctx.newPage();
      await app.goto(`chrome-extension://${extId}/snapcount.html`);
      await bootLoadedPage(app);

      // The friction this removes: hudlSync defaults to false, buried in
      // Settings behind wording a coach has no reason to recognise. Opened
      // from the extension, it must already be on — without that, everything
      // can be installed correctly and the remote still does nothing.
      const onByItself = await app.evaluate(() => curSettings().hudlSync === true);
      check('remote control is already on — no settings hunt', onByItself);

      // An explicit turn-off must be respected, not helpfully undone.
      await app.evaluate(() => {
        const s = curSettings();
        s.hudlSync = false; s.hudlSyncTouched = true;
        applySettings();
      });
      const stayedOff = await app.evaluate(() => curSettings().hudlSync === false);
      check('switching it off by hand is respected, not overridden', stayedOff);
      await app.evaluate(() => { const s = curSettings(); s.hudlSync = true; s.hudlSyncTouched = false; });

      // The setup page must report live truth, ticking rows as they happen.
      const setup = await ctx.newPage();
      await setup.goto(`chrome-extension://${extId}/setup.html`);
      const readSteps = () => setup.evaluate(() => ['App', 'Hudl', 'Remote'].map((k) => ({
        id: k,
        done: document.getElementById('step' + k).classList.contains('done'),
        text: document.getElementById('what' + k).textContent.trim(),
      })));

      const appTicked = await waitFor(async () => {
        const s = await readSteps();
        return s[0].done ? s : null;
      }, 10000);
      check('setup page ticks off "Snap Count is open" by itself', !!appTicked);
      check('it does NOT claim the film step is done when no film is open',
        !!appTicked && appTicked[1].done === false, appTicked && appTicked[1].text);
      check('and it does not claim the remote works before it has been used',
        !!appTicked && appTicked[2].done === false, appTicked && appTicked[2].text);

      const banner = await setup.$eval('#banner', (el) => el.textContent);
      check('does not say "all set" while steps are outstanding', !/all set/i.test(banner), banner.slice(0, 60));

      // Drive a real remote signal through and watch the row tick itself.
      await setup.evaluate(() => chrome.runtime.sendMessage({ type: 'snapcount-hudl-navkey', key: 'next' }));
      const remoteTicked = await waitFor(async () => {
        const s = await readSteps();
        return s[2].done ? s : null;
      }, 10000);
      check('using the remote ticks its row green on its own', !!remoteTicked);

      check('remaining step still honestly shows as outstanding',
        !!remoteTicked && remoteTicked[1].done === false);
    } finally {
      await ctx.close();
    }
  }

  console.log('EXT 14 — the on-screen display shows the auto-pause, and calibration is unaffected');
  {
    const FAKE_HOST = 'sc-test-pause.hudl.com';
    const HUDL_PORT = 8801;
    const HOSTS_PATH = '/etc/hosts';
    let originalHosts = null, canEditHosts = false;
    try { originalHosts = fs.readFileSync(HOSTS_PATH, 'utf8'); fs.writeFileSync(HOSTS_PATH, originalHosts); canEditHosts = true; } catch (e) {}

    if (!canEditHosts) {
      console.log('  SKIPPED — no write access to /etc/hosts in this environment');
    } else {
      let server = null, ctx = null;
      try {
        fs.writeFileSync(HOSTS_PATH, originalHosts + `\n127.0.0.1 ${FAKE_HOST}\n`);
        server = http.createServer((req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end(fs.readFileSync(path.join(__dirname, 'fixtures', 'hudlframe', req.url === '/frame.html' ? 'frame.html' : 'top.html')));
        });
        await new Promise((r) => server.listen(HUDL_PORT, '0.0.0.0', r));

        const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
        let extId;
        ({ ctx, extId } = await launchExtension(chromium, userDataDir));

        const app = await ctx.newPage();
        await app.goto(`chrome-extension://${extId}/snapcount.html`);
        await bootLoadedPage(app);
        await app.evaluate(() => {
          window.__realStart = startMic; window.__realStop = stopMic;
          startMic = () => { setMic(true); };
          stopMic = () => { setMic(false); };
        });

        const hudl = await ctx.newPage();
        await hudl.goto(`http://${FAKE_HOST}:${HUDL_PORT}/top.html`);
        await hudl.waitForTimeout(900);
        const readRec = () => hudl.evaluate(() => {
          const h = document.getElementById('snapcount-hudl-status');
          if (!h || !h.shadowRoot) return null;
          const rows = [...h.shadowRoot.querySelectorAll('.r')];
          return rows[1] ? rows[1].textContent.trim() : null;
        });

        await app.evaluate(() => { startMic(); });
        const showsRec = await waitFor(async () => (await readRec()) === 'Recording' ? true : null, 10000);
        check('display shows Recording while recording', !!showsRec);

        // Force the idle deadline rather than waiting the full 12s.
        await app.evaluate(() => { _lastVoiceAt = 0; armIdleTimer(50); });
        const showsPaused = await waitFor(async () => {
          const t = await readRec();
          return /Paused/.test(t || '') ? t : null;
        }, 10000);
        check('display shows the auto-pause in plain words', !!showsPaused, showsPaused);

        // And it comes back on the next play movement.
        await app.evaluate(() => { $('next').click(); });
        const backToRec = await waitFor(async () => (await readRec()) === 'Recording' ? true : null, 10000);
        check('display returns to Recording once a play moves', !!backToRec);

        // Calibration must not be able to feed the idle timer: a capture sends
        // a different message than a play movement, so a long gap between
        // calibration presses can never resume or keep alive a tagging session.
        await app.evaluate(() => { stopMic(); _idlePaused = true; });
        const cal = await ctx.newPage();
        await cal.goto(`chrome-extension://${extId}/calibrate.html`);
        await cal.waitForTimeout(300);
        await cal.click('#listenNext');
        await cal.waitForTimeout(200);
        await cal.keyboard.down('ArrowRight'); await cal.keyboard.up('ArrowRight');
        await cal.waitForTimeout(600);
        const capturedOk = await cal.$eval('#useNext', (el) => !el.disabled);
        check('calibration still captures a press normally', capturedOk);
        const stillPaused = await app.evaluate(() => idlePaused() === true && listening === false);
        check('a calibration press does not falsely resume recording', stillPaused);

        await app.evaluate(() => { startMic = window.__realStart; stopMic = window.__realStop; setMic(false); });
      } finally {
        if (ctx) await ctx.close();
        if (server) server.close();
        fs.writeFileSync(HOSTS_PATH, originalHosts);
      }
    }
  }


  console.log('EXT 15 — clicking the toolbar button repeatedly opens ONE tab');
  {
    // Coaches double-click. The "is a tab already open?" lookup is async, so
    // before this was serialized six fast clicks produced six tabs.
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir);
    try {
      const popup = await ctx.newPage();
      await popup.goto(`chrome-extension://${extId}/popup.html`);
      await popup.waitForTimeout(300);
      const appTabs = () => ctx.pages().filter((p) => p.url().endsWith('/snapcount.html')).length;
      check('setup: no app tab open yet', appTabs() === 0, appTabs());

      await popup.evaluate(() => { const b = document.getElementById('openApp'); for (let i = 0; i < 6; i++) b.click(); });
      await popup.waitForTimeout(2500);
      check('six rapid clicks open exactly one tab', appTabs() === 1, appTabs());

      // And clicking again later still reuses it rather than adding another.
      await popup.evaluate(() => document.getElementById('openApp').click());
      await popup.waitForTimeout(1200);
      check('a later click still reuses that tab', appTabs() === 1, appTabs());

      // Same protection for the calibration tab.
      const calTabs = () => ctx.pages().filter((p) => p.url().endsWith('/calibrate.html')).length;
      await popup.evaluate(() => { const b = document.getElementById('openCalibrate'); for (let i = 0; i < 5; i++) b.click(); });
      await popup.waitForTimeout(2500);
      check('rapid clicks on "Set up my remote" also open just one', calTabs() === 1, calTabs());
    } finally { await ctx.close(); }
  }

  console.log('EXT 16 — the app never claims to be listening before the mic is live');
  {
    // Chrome shows a permission prompt on first use. The app used to flip
    // straight to "Listening..." while that prompt sat unanswered, so a coach
    // would call a play into a microphone that was never running.
    // A microphone must EXIST for Chrome to bother prompting (the container has
    // no audio hardware, so without a fake device the request fails instantly
    // and the waiting state is never reached). Permission is deliberately NOT
    // pre-granted: the prompt sitting unanswered is precisely the situation
    // being tested — a coach's very first recording.
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir, null,
      ['--use-fake-device-for-media-stream']);
    try {
      const app = await ctx.newPage();
      await app.goto(`chrome-extension://${extId}/snapcount.html`);
      await app.waitForTimeout(1500);

      const during = await app.evaluate(async () => {
        startMic();
        await new Promise((r) => setTimeout(r, 500));
        return { listening, starting: micStarting, label: document.getElementById('talktext').textContent.trim() };
      });
      check('does NOT report itself as recording', during.listening === false, JSON.stringify(during));
      check('shows that it is still getting the microphone', /getting the microphone/i.test(during.label), during.label);
      check('but knows a start is in progress', during.starting === true);

      // A second click must not stack up another recogniser.
      const second = await app.evaluate(async () => {
        startMic();
        await new Promise((r) => setTimeout(r, 200));
        return { listening, starting: micStarting };
      });
      check('clicking again while waiting does not start a second one',
        second.listening === false && second.starting === true, JSON.stringify(second));

      // After a moment it explains what to click.
      await app.waitForTimeout(1400);
      const hint = await app.evaluate(() => document.getElementById('talktext').textContent.trim());
      check('tells the coach to click Allow if the prompt is still waiting', /allow/i.test(hint), hint);

      // Auto-pause must not run against a mic that never started.
      const timerArmed = await app.evaluate(() => _idleTimer !== null);
      check('the inactivity timer is not running for a mic that never started', timerArmed === false);

      // Backing out returns to a clean state.
      await app.evaluate(() => stopMic());
      await app.waitForTimeout(300);
      const after = await app.evaluate(() => ({ listening, starting: micStarting, label: document.getElementById('talktext').textContent.trim() }));
      check('stopping clears the waiting state', after.listening === false && after.starting === false, JSON.stringify(after));
      check('and the button goes back to normal', !/getting the microphone/i.test(after.label), after.label);
    } finally { await ctx.close(); }
  }

  console.log('EXT 17 — setup asks for the microphone up front');
  {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-ext-'));
    const { ctx, extId } = await launchExtension(chromium, userDataDir);
    try {
      const setup = await ctx.newPage();
      await setup.goto(`chrome-extension://${extId}/setup.html`);
      await setup.waitForTimeout(1200);
      const micStep = await setup.evaluate(() => ({
        exists: !!document.getElementById('stepMic'),
        done: document.getElementById('stepMic').classList.contains('done'),
        text: document.getElementById('whatMic').textContent.trim(),
        buttonShown: getComputedStyle(document.getElementById('btnMic')).display !== 'none',
      }));
      check('setup has a microphone step', micStep.exists);
      check('it is not ticked off before permission is given', micStep.done === false);
      check('it explains why in plain words', /voice/i.test(micStep.text) && /once/i.test(micStep.text), micStep.text);
      check('and offers a button to do it', micStep.buttonShown);

      const banner = await setup.$eval('#banner', (el) => el.textContent);
      check('setup does not claim "all set" while the mic is outstanding', !/all set/i.test(banner));
    } finally { await ctx.close(); }
  }

  console.log('EXT 18 — packaging: least privilege and nothing fetched from outside');
  {
    const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'extension', 'manifest.json'), 'utf8'));
    const hosts = m.host_permissions || [];
    check('no longer asks to read all your local files',
      !hosts.some((h) => h.startsWith('file://')), JSON.stringify(hosts));
    check('asks only for storage and scripting',
      JSON.stringify(m.permissions) === JSON.stringify(['storage', 'scripting']), JSON.stringify(m.permissions));
    check('declares an author', !!m.author);
    check('declares the oldest Chrome it works on', !!m.minimum_chrome_version, m.minimum_chrome_version);

    // Everything the extension needs must ship inside it.
    const page = fs.readFileSync(path.join(__dirname, '..', 'extension', 'snapcount.html'), 'utf8');
    // Only things actually fetched count. An xmlns="http://www.w3.org/..."
    // is a namespace name, never requested over the network.
    const fetched = (page.match(/(?:src|href)\s*=\s*["']https?:\/\/[^"']+/gi) || [])
      .filter((u) => !/localhost|127\.0\.0\.1/.test(u));
    check('the bundled app fetches nothing from the internet to render',
      fetched.length === 0, fetched.slice(0, 2).join(' '));
  }

  process.exit(failCount() ? 1 : 0);
})().catch((e) => { console.error('SUITE CRASH:', e); process.exit(1); });
