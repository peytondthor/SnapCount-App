// Service worker: relays messages between the Hudl tab's content script, the
// Snap Count tab's bridge content script, and the popup/calibration pages.
//
// lastHudlSignalAt lives in chrome.storage.session, not a plain variable.
// Chrome can and does terminate this service worker after ~30s of
// inactivity and restart it fresh on the next event — routine during real
// film review, which has natural pauses between plays. A plain variable
// would silently reset to 0 every time that happens, making the popup
// wrongly report "Nothing yet" even though a signal came through recently.
// chrome.storage.session survives worker restarts for the life of the
// browser session, so the status stays accurate.

// Ask every open Snap Count tab what it's doing right now, and hand back the
// first real answer. Returns null when no tab answers — meaning Snap Count
// isn't open (or isn't reachable), which is exactly what the Hudl status tag
// should show. Nothing is cached between calls on purpose: a cached copy is
// what made the old popup status go stale after Chrome recycled this worker.
// The url filter here needs no "tabs" permission — these patterns are
// already declared in host_permissions.
// The copy of Snap Count bundled in this extension is an extension page, not
// a content script, so it is reached by a runtime broadcast rather than
// tabs.sendMessage. Resolves null if no such page is open.
// Where Snap Count lives as a website. localhost entries are for development.
// WHEN YOU HAVE A REAL DOMAIN: add it here AND to host_permissions plus the
// content_scripts matches in manifest.json — all three, or the remote will
// quietly do nothing on the live site.
const SNAPCOUNT_SITE_MATCHES = ['http://localhost/*', 'http://127.0.0.1/*'];

function askBundledApp() {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
    setTimeout(() => finish(null), 700);
    try {
      chrome.runtime.sendMessage({ type: 'snapcount-ping-ext' })
        .then((resp) => finish(resp && resp.state ? resp.state : null))
        .catch(() => finish(null));
    } catch (e) { finish(null); }
  });
}

function askSnapCountTabs() {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
    setTimeout(() => finish(null), 1600);
    // The bundled extension page first: it's the path that can't be broken by
    // a missing file-access toggle, so it's the most likely to answer.
    askBundledApp().then((state) => {
      if (state) { finish(state); return; }
      chrome.tabs.query({ url: SNAPCOUNT_SITE_MATCHES }, (tabs) => {
        if (chrome.runtime.lastError || !tabs || !tabs.length) { finish(null); return; }
        let pending = tabs.length;
        for (const tab of tabs) {
          chrome.tabs.sendMessage(tab.id, { type: 'snapcount-ping' })
            .then((resp) => {
              if (resp && resp.state) finish(resp.state);
              if (--pending === 0) finish(null);
            })
            .catch(() => { if (--pending === 0) finish(null); });
        }
      });
    });
  });
}

// Chrome only injects content scripts when a page loads. Without this, a Hudl
// tab that was already open when the extension was installed or updated sits
// there completely dead — no status tag, no remote — until the coach happens
// to reload it, with nothing on screen explaining why. Injecting into those
// tabs directly removes that step entirely. Both scripts no-op if a copy is
// already running, so this is safe to run on every install and update.
function reviveOpenTabs() {
  const jobs = [
    { files: ['content-hudl.js'], urls: ['*://*.hudl.com/*'], allFrames: true },
    { files: ['content-bridge.js'], urls: SNAPCOUNT_SITE_MATCHES, allFrames: false },
  ];
  for (const job of jobs) {
    chrome.tabs.query({ url: job.urls }, (tabs) => {
      if (chrome.runtime.lastError || !tabs) return;
      for (const tab of tabs) {
        chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: job.allFrames },
          files: job.files,
        }).catch(() => { /* tab closed, or a page we're not allowed into */ });
      }
    });
  }
}

// Opening Snap Count lives here so the popup and the setup page can't drift
// apart — both just ask for it. Reuses the tab if one is already open.
//
// Requests are queued one behind another. Coaches double-click, and looking up
// "is a tab already open?" is asynchronous: without this, several clicks all
// read "nothing open" before any of them has recorded a tab, and each opens its
// own. Six quick clicks used to produce six tabs.
let _openChain = Promise.resolve();
function serialize(fn) {
  _openChain = _openChain.then(fn, fn).catch(() => {});
  return _openChain;
}

// Focus the remembered tab, or open one. Resolves once the tab id is stored, so
// the next queued request sees it.
function openOrFocusTab(storageKey, url) {
  return new Promise((resolve) => {
    const fresh = () => chrome.tabs.create({ url }, (t) => {
      if (t) chrome.storage.session.set({ [storageKey]: t.id }, resolve);
      else resolve();
    });
    chrome.storage.session.get(storageKey, (items) => {
      const id = items[storageKey];
      if (id == null) { fresh(); return; }
      chrome.tabs.update(id, { active: true }, (tab) => {
        // The coach closed it since — open a new one.
        if (chrome.runtime.lastError || !tab) { fresh(); return; }
        if (tab.windowId != null) chrome.windows.update(tab.windowId, { focused: true });
        resolve();
      });
    });
  });
}

function openOrFocusAppTab() {
  return serialize(() => openOrFocusTab('appTabId', chrome.runtime.getURL('snapcount.html')));
}
function openOrFocusCalibrateTab() {
  return serialize(() => openOrFocusTab('calibrateTabId', chrome.runtime.getURL('calibrate.html')));
}
function openOrFocusSetupTab() {
  return serialize(() => openOrFocusTab('setupTabId', chrome.runtime.getURL('setup.html')));
}

chrome.runtime.onInstalled.addListener((details) => {
  reviveOpenTabs();
  // Walk a brand-new coach through the rest, instead of leaving them on a
  // Chrome page with no idea what happens next.
  if (details && details.reason === 'install') {
    openOrFocusSetupTab();
  }
});

// Is a live copy of content-hudl.js actually running on a Hudl tab? A tab
// that was already open when the extension was installed or updated never
// received the script (Chrome only injects on page load), and an orphaned
// copy can't answer — either way the fix is "reload the Hudl tab", and this
// is what lets the popup say so instead of leaving the coach guessing.
function askHudlTabsAlive() {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
    setTimeout(() => finish({ tabs: 0, alive: false }), 1200);
    chrome.tabs.query({ url: ['*://*.hudl.com/*'] }, (tabs) => {
      if (chrome.runtime.lastError || !tabs || !tabs.length) { finish({ tabs: 0, alive: false }); return; }
      let pending = tabs.length;
      for (const tab of tabs) {
        chrome.tabs.sendMessage(tab.id, { type: 'snapcount-hudl-alive' })
          .then((resp) => {
            if (resp && resp.alive) finish({ tabs: tabs.length, alive: true, tag: !!resp.tag });
            if (--pending === 0) finish({ tabs: tabs.length, alive: false });
          })
          .catch(() => { if (--pending === 0) finish({ tabs: tabs.length, alive: false }); });
      }
    });
  });
}

function forwardToHudlTabs(msg) {
  chrome.tabs.query({ url: ['*://*.hudl.com/*'] }, (tabs) => {
    for (const tab of tabs) {
      chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
    }
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'snapcount-hudl-active') {
    return;
  }

  // A completed nav-key match on the Hudl tab — relay to every other tab
  // (only Snap Count tabs, running the bridge content script, will act on it).
  if (msg.type === 'snapcount-hudl-navkey') {
    chrome.storage.session.set({ lastHudlSignalAt: Date.now() });
    chrome.tabs.query({}, (tabs) => {
      for (const tab of tabs) {
        if (sender.tab && tab.id === sender.tab.id) continue;
        chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
      }
    });
    // Content-script tabs are covered above; the bundled Snap Count page is
    // an extension page and only hears runtime broadcasts.
    try { chrome.runtime.sendMessage(msg).catch(() => {}); } catch (e) {}
    return;
  }

  // The bundled Snap Count page announcing itself. Nothing to store — the
  // broadcast in askBundledApp() finds it directly — but swallow it here so
  // it doesn't fall through to another branch.
  if (msg.type === 'snapcount-app-here') {
    return;
  }

  if (msg.type === 'snapcount-open-app') { openOrFocusAppTab(); return; }
  if (msg.type === 'snapcount-open-calibrate') { openOrFocusCalibrateTab(); return; }
  if (msg.type === 'snapcount-open-setup') { openOrFocusSetupTab(); return; }

  // Calibration: the calibrate page asks us to arm (or disarm) capture mode
  // in every Hudl tab's content script.
  if (msg.type === 'snapcount-hudl-capture-start' || msg.type === 'snapcount-hudl-capture-cancel') {
    forwardToHudlTabs(msg);
    return;
  }

  // Calibration: a Hudl tab reports what it captured. Extension pages (the
  // calibrate tab) already receive content-script messages directly; this
  // re-broadcast just covers the case where the direct delivery raced a
  // service-worker wake-up. Duplicate delivery is harmless — the calibrate
  // page ignores a capture for a step it isn't listening on.
  if (msg.type === 'snapcount-hudl-captured') {
    chrome.runtime.sendMessage(msg).catch(() => {});
    return;
  }

  if (msg.type === 'snapcount-get-status') {
    chrome.storage.session.get('lastHudlSignalAt', (items) => {
      sendResponse({ lastHudlSignalAt: items.lastHudlSignalAt || 0 });
    });
    return true;
  }

  // The Hudl page's status tag asking what Snap Count is doing right now.
  if (msg.type === 'snapcount-get-app-state') {
    askSnapCountTabs().then((state) => {
      try { sendResponse({ state }); } catch (e) { /* asker went away */ }
    });
    return true;
  }

  // The popup asking whether the status tag is actually live on the Hudl tab.
  if (msg.type === 'snapcount-hudl-tag-status') {
    askHudlTabsAlive().then((r) => {
      try { sendResponse(r); } catch (e) { /* asker went away */ }
    });
    return true;
  }
});
