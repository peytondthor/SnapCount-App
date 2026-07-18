// Runs only on hudl.com. Watches for the keys the coach has configured as
// "next/prev play" and relays them to the extension background worker.
// This never calls preventDefault() or stopPropagation() — Hudl gets the
// keypress exactly as if the extension weren't installed. We're only
// observing, never intercepting.
(function () {
  const DEFAULT_KEYS = ['ArrowRight', 'ArrowLeft'];
  const KEY_LABEL = { ArrowRight: 'ArrowRight', ArrowLeft: 'ArrowLeft', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ' ': 'Space' };
  let watchedKeys = DEFAULT_KEYS;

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
    chrome.runtime.sendMessage({ type: 'snapcount-hudl-navkey', key: label }).catch(() => {});
  }, true);

  // Let the background worker know a Hudl tab is present, for the popup's status display.
  chrome.runtime.sendMessage({ type: 'snapcount-hudl-active' }).catch(() => {});
})();
