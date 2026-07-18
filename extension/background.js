// Service worker: relays a nav-key event detected on the Hudl tab to every
// other open tab. Tabs without the bridge content script running (i.e.
// anything that isn't Snap Count) just silently ignore the message.
let lastHudlSignalAt = 0;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'snapcount-hudl-active') {
    return;
  }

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

  if (msg.type === 'snapcount-get-status') {
    sendResponse({ lastHudlSignalAt });
    return true;
  }
});
