const SINGLE_KEY_OPTIONS = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Space', 'PageUp', 'PageDown'];
const KEY_DISPLAY = { ArrowRight: '→ Right', ArrowLeft: '← Left', ArrowUp: '↑ Up', ArrowDown: '↓ Down', Space: 'Spacebar', PageUp: 'Page Up', PageDown: 'Page Down' };
const DEFAULTS = { hudlNextKeys: ['ArrowRight'], hudlPrevKeys: ['ArrowLeft'] };

function displayKeys(keys) {
  return (keys || []).map((k) => KEY_DISPLAY[k] || k).join(' + ');
}

const selNext = document.getElementById('selNext');
const selPrev = document.getElementById('selPrev');
SINGLE_KEY_OPTIONS.forEach((k) => {
  selNext.add(new Option(KEY_DISPLAY[k], k));
  selPrev.add(new Option(KEY_DISPLAY[k], k));
});

function renderCurrent(items) {
  document.getElementById('current').innerHTML =
    'Currently: next = <b>' + displayKeys(items.hudlNextKeys) + '</b>, previous = <b>' + displayKeys(items.hudlPrevKeys) + '</b>';
  // Only reflect a chosen value in the dropdown if it's a single, known key —
  // a captured chord (e.g. Control + Right) can't be represented there.
  const nk = items.hudlNextKeys || [];
  const pk = items.hudlPrevKeys || [];
  if (nk.length === 1 && SINGLE_KEY_OPTIONS.includes(nk[0])) selNext.value = nk[0];
  if (pk.length === 1 && SINGLE_KEY_OPTIONS.includes(pk[0])) selPrev.value = pk[0];
}

chrome.storage.sync.get(DEFAULTS, renderCurrent);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync') chrome.storage.sync.get(DEFAULTS, renderCurrent);
});

selNext.addEventListener('change', () => chrome.storage.sync.set({ hudlNextKeys: [selNext.value] }));
selPrev.addEventListener('change', () => chrome.storage.sync.set({ hudlPrevKeys: [selPrev.value] }));

document.getElementById('openCalibrate').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('calibrate.html') });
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
