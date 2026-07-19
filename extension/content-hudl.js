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
  let cfg = { ...DEFAULTS };
  let capturing = null; // null, or 'next' / 'previous' while a calibration capture is in progress

  const held = new Set();
  const gestureMax = new Set();
  let gestureStart = null;

  function loadCfg() {
    chrome.storage.sync.get(DEFAULTS, (items) => { cfg = { ...DEFAULTS, ...items }; });
  }
  loadCfg();
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'sync') loadCfg(); });

  function keyLabelFor(e) {
    return KEY_LABEL[e.key] || (e.key && e.key.length === 1 ? e.key.toUpperCase() : null);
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
      capturing = null;
      chrome.runtime.sendMessage({ type: 'snapcount-hudl-captured', target, keys: snapshot }).catch(() => {});
      return;
    }

    if (duration > cfg.hudlTapMaxMs) return; // held long enough to be a scrub, not a tap
    const nextKeys = (cfg.hudlNextKeys || DEFAULTS.hudlNextKeys).slice().sort();
    const prevKeys = (cfg.hudlPrevKeys || DEFAULTS.hudlPrevKeys).slice().sort();
    if (setsEqual(snapshot, nextKeys)) {
      chrome.runtime.sendMessage({ type: 'snapcount-hudl-navkey', key: 'next' }).catch(() => {});
    } else if (setsEqual(snapshot, prevKeys)) {
      chrome.runtime.sendMessage({ type: 'snapcount-hudl-navkey', key: 'previous' }).catch(() => {});
    }
  }, true);

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'snapcount-hudl-capture-start') {
      capturing = msg.target;
      held.clear();
      gestureMax.clear();
      gestureStart = null;
    }
  });

  // Let the background worker know a Hudl tab is present, for status displays.
  chrome.runtime.sendMessage({ type: 'snapcount-hudl-active' }).catch(() => {});
})();
