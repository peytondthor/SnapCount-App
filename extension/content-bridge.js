// Runs on the Snap Count tab (file:// or localhost by default — add your
// deployed domain to manifest.json's content_scripts "matches" once Snap
// Count is hosted somewhere real). Two jobs:
//   1. Forward relayed Hudl key events into the page using the same
//      postMessage contract the Electron desktop app uses, so Snap Count's
//      own code doesn't need to know which one is running.
//   2. Answer "is Snap Count open, and is it recording?" on demand, so the
//      status tag on the Hudl page can show live truth.
//
// (2) is pull-based on purpose. Having this tab push its state on a timer
// would be unreliable exactly when it matters: Chrome heavily throttles
// timers in hidden tabs (down to once a minute after ~5 minutes hidden),
// and this tab IS hidden whenever the coach is watching Hudl fullscreen —
// so a pushed heartbeat would stop arriving and the status would go stale.
// Answering a request instead means the value is read fresh at the moment
// it's needed.

// Also injected deliberately into already-open Snap Count tabs after an
// install or update (see background.js), so bail out if a copy is already
// running here rather than doubling up on listeners.
if (window.__snapcountBridgeLoaded) throw new Error('snapcount bridge already loaded');
window.__snapcountBridgeLoaded = true;

// chrome.runtime.sendMessage REJECTS when no listener is awake but THROWS
// synchronously if the extension was reloaded/updated while this page stayed
// open, so both guards are load-bearing.
function send(msg) {
  try { chrome.runtime.sendMessage(msg).catch(() => {}); } catch (e) { /* orphaned content script */ }
}

const pendingStateReqs = {};
let reqSeq = 0;

window.addEventListener('message', (e) => {
  if (e.source !== window) return;
  const d = e.data;
  if (!d || d.source !== 'snapcount-page' || d.type !== 'state') return;
  const cb = d.reqId && pendingStateReqs[d.reqId];
  if (cb) { delete pendingStateReqs[d.reqId]; cb(d.state); }
});

// Ask the page for its current state. Resolves null if the page doesn't
// answer in time — an unanswered request means "can't confirm Snap Count is
// live", which is exactly what the status tag should report.
function requestFreshState() {
  return new Promise((resolve) => {
    const id = 'r' + (++reqSeq);
    let done = false;
    const finish = (v) => { if (!done) { done = true; delete pendingStateReqs[id]; resolve(v); } };
    pendingStateReqs[id] = finish;
    try {
      window.postMessage({ source: 'snapcount-bridge', type: 'state-request', reqId: id }, '*');
    } catch (e) { finish(null); return; }
    setTimeout(() => finish(null), 700);
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === 'snapcount-hudl-navkey') {
    window.postMessage({ source: 'snapcount-hudl-bridge', type: 'navkey', key: msg.key }, '*');
    return;
  }
  if (msg.type === 'snapcount-ping') {
    requestFreshState().then((state) => {
      try { sendResponse({ state }); } catch (e) { /* asker went away */ }
    });
    return true; // keep the channel open for the async answer
  }
});
