// Service worker: relays messages between the Hudl tab's content script, the
// Snap Count tab's bridge content script, and the popup/calibration page.
let lastHudlSignalAt = 0;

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
    lastHudlSignalAt = Date.now();
    chrome.tabs.query({}, (tabs) => {
      for (const tab of tabs) {
        if (sender.tab && tab.id === sender.tab.id) continue;
        chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
      }
    });
    return;
  }

  // Calibration: the calibrate page asks us to put the Hudl tab's content
  // script into capture mode for one gesture.
  if (msg.type === 'snapcount-hudl-capture-start') {
    forwardToHudlTabs({ type: 'snapcount-hudl-capture-start', target: msg.target });
    return;
  }

  // Calibration: the Hudl tab reports back what it captured. Broadcast to
  // the extension's own pages (the calibrate tab is listening for this).
  if (msg.type === 'snapcount-hudl-captured') {
    chrome.runtime.sendMessage(msg).catch(() => {});
    return;
  }

  if (msg.type === 'snapcount-get-status') {
    sendResponse({ lastHudlSignalAt });
    return true;
  }
});
