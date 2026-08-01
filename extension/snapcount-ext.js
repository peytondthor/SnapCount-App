// Only loaded by the copy of Snap Count bundled inside the extension
// (snapcount.html). It plays the same role content-bridge.js plays for a
// file:// or localhost copy, but it needs no content script and no host
// permission, because an extension page can always talk to its own extension.
// That is the entire point: this path cannot fail on "Allow access to file
// URLs" the way the downloaded-file path can.
//
// This runs in the same document as the app's own script, so it can call the
// app's functions directly — but it deliberately uses the identical
// postMessage contract instead, so the app behaves the same however it was
// opened, and there is only one code path to reason about.
(function () {
  function tellBackgroundWeExist() {
    try { chrome.runtime.sendMessage({ type: 'snapcount-app-here' }).catch(() => {}); } catch (e) {}
  }
  tellBackgroundWeExist();
  // The service worker is recycled when idle; re-announce on wake-ups so it
  // can always find this tab again.
  setInterval(tellBackgroundWeExist, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tellBackgroundWeExist(); });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === 'snapcount-hudl-navkey') {
      window.postMessage({ source: 'snapcount-hudl-bridge', type: 'navkey', key: msg.key }, '*');
      return;
    }
    if (msg.type === 'snapcount-ping-ext') {
      let state = null;
      try {
        if (typeof snapcountStatusSnapshot === 'function') state = snapcountStatusSnapshot();
      } catch (e) { state = null; }
      sendResponse({ state });
      return true;
    }
  });
})();
