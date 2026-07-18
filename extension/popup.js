const DEFAULT_KEYS = ['ArrowRight', 'ArrowLeft'];

function render(keys) {
  document.querySelectorAll('.keyrow input').forEach((cb) => {
    cb.checked = keys.includes(cb.dataset.key);
  });
}

chrome.storage.sync.get({ hudlSyncKeys: DEFAULT_KEYS }, (items) => {
  render(items.hudlSyncKeys && items.hudlSyncKeys.length ? items.hudlSyncKeys : DEFAULT_KEYS);
});

document.querySelectorAll('.keyrow input').forEach((cb) => {
  cb.addEventListener('change', () => {
    const keys = Array.from(document.querySelectorAll('.keyrow input:checked')).map((el) => el.dataset.key);
    chrome.storage.sync.set({ hudlSyncKeys: keys.length ? keys : DEFAULT_KEYS });
  });
});

function refreshStatus() {
  chrome.runtime.sendMessage({ type: 'snapcount-get-status' }, (resp) => {
    const el = document.getElementById('status');
    const text = document.getElementById('statusText');
    if (!resp) return;
    const live = resp.lastHudlSignalAt && Date.now() - resp.lastHudlSignalAt < 8000;
    el.classList.toggle('live', !!live);
    text.textContent = live ? 'Receiving key presses from Hudl' : 'No signal from Hudl yet';
  });
}
refreshStatus();
setInterval(refreshStatus, 1500);
