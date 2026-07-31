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
    return;
  }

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
});
