// Runs only on hudl.com. Watches for the key combination(s) configured as
// "next play" / "previous play" and relays a match to the background worker.
// Never calls preventDefault() or stopPropagation() — Hudl always gets the
// keypress exactly as if the extension weren't installed. We only observe.
//
// Two things this has to handle, both learned the hard way:
//  1. Hudl's own remote reportedly sends more than one key at once for its
//     next/previous buttons (deliberately, to make it hard for cheap
//     look-alike clickers to work) — so matching can't assume a single key.
//     We track the full set of keys held together during a press and match
//     against a configured combination, not a single key.
//  2. Hudl uses the SAME key(s) for two different things depending on hold
//     duration: a quick tap moves to the next/previous play, holding scrubs
//     fast forward/rewind. We only fire on a quick release, never mid-hold.
(function () {
  const DEFAULTS = { hudlNextKeys: ['ArrowRight'], hudlPrevKeys: ['ArrowLeft'], hudlTapMaxMs: 550 };
  const KEY_LABEL = {
    ArrowRight: 'ArrowRight', ArrowLeft: 'ArrowLeft', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown',
    ' ': 'Space', PageUp: 'PageUp', PageDown: 'PageDown',
    Control: 'Control', Shift: 'Shift', Alt: 'Alt', Meta: 'Meta',
  };
  const CAPTURE_TIMEOUT_MS = 30000;
  let cfg = { ...DEFAULTS };
  let capturing = null; // null, or 'next' / 'previous' while a calibration capture is in progress
  let captureTimer = null;

  const held = new Set();
  const gestureMax = new Set();
  let gestureStart = null;

  // chrome.runtime.sendMessage REJECTS when no listener is awake, but it
  // THROWS synchronously when the extension has been reloaded/updated while
  // this page stayed open ("Extension context invalidated") — so both the
  // .catch and the try/catch are load-bearing here.
  function send(msg) {
    try { chrome.runtime.sendMessage(msg).catch(() => {}); } catch (e) { /* orphaned content script */ }
  }

  function clearGesture() {
    held.clear();
    gestureMax.clear();
    gestureStart = null;
  }

  function stopCapture() {
    capturing = null;
    if (captureTimer) { clearTimeout(captureTimer); captureTimer = null; }
  }

  function loadCfg() {
    try {
      chrome.storage.sync.get(DEFAULTS, (items) => { cfg = { ...DEFAULTS, ...items }; });
    } catch (e) { /* orphaned content script */ }
  }
  loadCfg();
  try {
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'sync') loadCfg(); });
  } catch (e) { /* orphaned content script */ }

  // Some remotes send key names this list was never taught (vendor media
  // keys, etc.) — fall back to the raw key name instead of silently
  // dropping the press, so an unusual remote is still captured rather than
  // looking like nothing happened at all.
  function keyLabelFor(e) {
    if (KEY_LABEL[e.key]) return KEY_LABEL[e.key];
    if (!e.key) return null;
    return e.key.length === 1 ? e.key.toUpperCase() : e.key;
  }

  function setsEqual(a, b) {
    if (a.length !== b.length) return false;
    return a.every((k) => b.includes(k));
  }

  document.addEventListener('keydown', (e) => {
    const label = keyLabelFor(e);
    if (!label) return;
    if (!e.repeat) {
      held.add(label);
      gestureMax.add(label);
      if (gestureStart == null) gestureStart = Date.now();
    }
  }, true);

  document.addEventListener('keyup', (e) => {
    const label = keyLabelFor(e);
    if (!label) return;
    held.delete(label);
    if (held.size > 0) return; // gesture isn't over — other keys in the combo are still down

    const snapshot = Array.from(gestureMax).sort();
    const duration = gestureStart != null ? Date.now() - gestureStart : 0;
    gestureMax.clear();
    gestureStart = null;
    if (!snapshot.length) return;

    if (capturing) {
      const target = capturing;
      stopCapture();
      send({ type: 'snapcount-hudl-captured', target, keys: snapshot });
      return;
    }

    if (duration > cfg.hudlTapMaxMs) return; // held long enough to be a scrub, not a tap
    const nextKeys = (cfg.hudlNextKeys || DEFAULTS.hudlNextKeys).slice().sort();
    const prevKeys = (cfg.hudlPrevKeys || DEFAULTS.hudlPrevKeys).slice().sort();
    if (setsEqual(snapshot, nextKeys)) {
      send({ type: 'snapcount-hudl-navkey', key: 'next' });
    } else if (setsEqual(snapshot, prevKeys)) {
      send({ type: 'snapcount-hudl-navkey', key: 'previous' });
    }
  }, true);

  // If the tab loses focus mid-press, the matching keyup never arrives —
  // without this, that key would look "held" forever and poison every
  // later gesture with stale keys.
  window.addEventListener('blur', clearGesture, true);

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === 'snapcount-hudl-capture-start') {
      capturing = msg.target;
      clearGesture();
      if (captureTimer) clearTimeout(captureTimer);
      // Auto-expire so an abandoned calibration can't silently eat the next
      // real keystroke half a film session later.
      captureTimer = setTimeout(stopCapture, CAPTURE_TIMEOUT_MS);
    } else if (msg.type === 'snapcount-hudl-capture-cancel') {
      stopCapture();
    }
  });

  // Let the background worker know a Hudl tab is present, for status displays.
  send({ type: 'snapcount-hudl-active' });
})();
