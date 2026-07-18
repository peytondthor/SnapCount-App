// Runs on the Snap Count tab (file:// or localhost by default — add your
// deployed domain to manifest.json's content_scripts "matches" once Snap
// Count is hosted somewhere real). Forwards relayed Hudl key events into
// the page using the same postMessage contract the Electron desktop app
// uses, so Snap Count's own code doesn't need to know which one is running.
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'snapcount-hudl-navkey') {
    window.postMessage({ source: 'snapcount-hudl-bridge', type: 'navkey', key: msg.key }, '*');
  }
});
