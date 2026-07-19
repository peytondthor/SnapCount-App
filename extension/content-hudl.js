// Runs only on hudl.com. Watches for the keys the coach has configured as
// "next/prev play" and relays them to the extension background worker.
// This never calls preventDefault() or stopPropagation() — Hudl gets the
// keypress exactly as if the extension weren't installed. We're only
// observing, never intercepting.
//
// Hudl's own documented shortcuts (hudl.com/support) use the SAME key for two
// different things depending on how long it's held: a quick tap of Right/Left
// moves to the next/previous play, while HOLDING Right/Left scrubs fast
// forward/rewind. So we can't react on keydown alone — that would also fire
// on every OS auto-repeat event while a coach holds the key to scrub through
// film. We track press duration and only relay a "nav key" signal if the key
// was released quickly (a tap), mirroring how Hudl itself tells the two apart.
(function () {
  const DEFAULT_KEYS = ['ArrowRight', 'ArrowLeft'];
  const KEY_LABEL = { ArrowRight: 'ArrowRight', ArrowLeft: 'ArrowLeft', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ' ': 'Space', PageUp: 'PageUp', PageDown: 'PageDown' };
  const TAP_MAX_MS = 450;
  let watchedKeys = DEFAULT_KEYS;
  const pressedAt = {};

  chrome.storage.sync.get({ hudlSyncKeys: DEFAULT_KEYS }, (items) => {
    watchedKeys = items.hudlSyncKeys && items.hudlSyncKeys.length ? items.hudlSyncKeys : DEFAULT_KEYS;
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.hudlSyncKeys) {
      watchedKeys = changes.hudlSyncKeys.newValue && changes.hudlSyncKeys.newValue.length
        ? changes.hudlSyncKeys.newValue
        : DEFAULT_KEYS;
    }
  });

  document.addEventListener('keydown', (e) => {
    const label = KEY_LABEL[e.key];
    if (!label || !watchedKeys.includes(label)) return;
    if (e.repeat) return; // OS auto-repeat while held — not a fresh press
    if (pressedAt[label] == null) pressedAt[label] = Date.now();
  }, true);

  document.addEventListener('keyup', (e) => {
    const label = KEY_LABEL[e.key];
    if (!label || pressedAt[label] == null) return;
    const heldMs = Date.now() - pressedAt[label];
    delete pressedAt[label];
    if (heldMs > TAP_MAX_MS) return; // held long enough to be a scrub, not a tap
    chrome.runtime.sendMessage({ type: 'snapcount-hudl-navkey', key: label }).catch(() => {});
  }, true);

  // Let the background worker know a Hudl tab is present, for the popup's status display.
  chrome.runtime.sendMessage({ type: 'snapcount-hudl-active' }).catch(() => {});
})();
