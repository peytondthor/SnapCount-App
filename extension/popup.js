// If this page was opened directly (double-clicked, dragged into Chrome,
// bookmarked) instead of loaded as an installed extension, none of the
// chrome.* extension APIs exist — chrome.storage/chrome.runtime/chrome.tabs
// are all undefined outside a real extension context. Without this guard,
// the very first line below throws, the whole script dies silently, and the
// page LOOKS normal (title, buttons, everything styled) but nothing is
// clickable because no click handler ever got attached. Fail loudly instead.
if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
  document.getElementById('app').style.display = 'none';
  document.getElementById('notInstalled').style.display = 'block';
  throw new Error('Snap Count popup opened outside an installed extension context — see #notInstalled for instructions.');
}

const SINGLE_KEY_OPTIONS = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Space', 'PageUp', 'PageDown'];
const KEY_DISPLAY = { ArrowRight: '→ Right', ArrowLeft: '← Left', ArrowUp: '↑ Up', ArrowDown: '↓ Down', Space: 'Space', PageUp: 'Pg Up', PageDown: 'Pg Dn' };
const DEFAULTS = { hudlNextKeys: ['ArrowRight'], hudlPrevKeys: ['ArrowLeft'] };

// Captured key names can be arbitrary characters (a remote could send
// anything) — always render them via textContent, never innerHTML.
function renderKeyChips(el, keys) {
  el.textContent = '';
  (keys || []).forEach((k, i) => {
    if (i > 0) {
      const plus = document.createElement('span');
      plus.className = 'plus';
      plus.textContent = '+';
      el.appendChild(plus);
    }
    const kbd = document.createElement('kbd');
    kbd.textContent = KEY_DISPLAY[k] || k;
    el.appendChild(kbd);
  });
}

const selNext = document.getElementById('selNext');
const selPrev = document.getElementById('selPrev');
[selNext, selPrev].forEach((sel) => {
  SINGLE_KEY_OPTIONS.forEach((k) => sel.add(new Option(KEY_DISPLAY[k], k)));
  const combo = new Option('Programmed combo', '__combo');
  combo.disabled = true;
  combo.hidden = true;
  sel.add(combo);
});

function reflectSelect(sel, keys) {
  if (keys.length === 1 && SINGLE_KEY_OPTIONS.includes(keys[0])) sel.value = keys[0];
  else sel.value = '__combo';
}

function renderCurrent(items) {
  const nk = items.hudlNextKeys && items.hudlNextKeys.length ? items.hudlNextKeys : DEFAULTS.hudlNextKeys;
  const pk = items.hudlPrevKeys && items.hudlPrevKeys.length ? items.hudlPrevKeys : DEFAULTS.hudlPrevKeys;
  renderKeyChips(document.getElementById('mapNext'), nk);
  renderKeyChips(document.getElementById('mapPrev'), pk);
  reflectSelect(selNext, nk);
  reflectSelect(selPrev, pk);
}

chrome.storage.sync.get(DEFAULTS, renderCurrent);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync') chrome.storage.sync.get(DEFAULTS, renderCurrent);
});

selNext.addEventListener('change', () => { if (selNext.value !== '__combo') chrome.storage.sync.set({ hudlNextKeys: [selNext.value] }); });
selPrev.addEventListener('change', () => { if (selPrev.value !== '__combo') chrome.storage.sync.set({ hudlPrevKeys: [selPrev.value] }); });

// Focus an already-open calibration tab instead of piling up a new one every
// time this gets clicked. chrome.tabs.query's url filter needs the "tabs"
// permission (or a matching host permission) to resolve at all — even for
// the extension's own pages — and this extension deliberately doesn't
// request that (see manifest.json). So the tab id is remembered directly
// instead: chrome.tabs.update/create by id need no extra permission.
function openOrFocusCalibrateTab() {
  const url = chrome.runtime.getURL('calibrate.html');
  chrome.storage.session.get('calibrateTabId', (items) => {
    const existingId = items.calibrateTabId;
    if (existingId == null) { createCalibrateTab(url); return; }
    chrome.tabs.update(existingId, { active: true }, (tab) => {
      if (chrome.runtime.lastError || !tab) { createCalibrateTab(url); return; }
      if (tab.windowId != null) chrome.windows.update(tab.windowId, { focused: true });
    });
  });
}
function createCalibrateTab(url) {
  chrome.tabs.create({ url }, (tab) => { chrome.storage.session.set({ calibrateTabId: tab.id }); });
}
document.getElementById('openCalibrate').addEventListener('click', openOrFocusCalibrateTab);

// Same reuse-don't-duplicate handling as the calibration tab.
document.getElementById('openApp').addEventListener('click', () => {
  const url = chrome.runtime.getURL('snapcount.html');
  chrome.storage.session.get('appTabId', (items) => {
    const id = items.appTabId;
    if (id == null) { chrome.tabs.create({ url }, (t) => chrome.storage.session.set({ appTabId: t.id })); return; }
    chrome.tabs.update(id, { active: true }, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        chrome.tabs.create({ url }, (t) => chrome.storage.session.set({ appTabId: t.id }));
        return;
      }
      if (tab.windowId != null) chrome.windows.update(tab.windowId, { focused: true });
    });
  });
});

function setStatusRow(rowId, valId, state, text) {
  const row = document.getElementById(rowId);
  row.classList.remove('on', 'warn');
  if (state) row.classList.add(state);
  document.getElementById(valId).textContent = text;
}

// Chrome only injects content scripts when a page loads, so a Hudl tab that
// was already open when this extension was installed or updated has no live
// copy running — no status tag, no key detection, and nothing on screen
// explaining why. Rather than leave a coach guessing, say it plainly here and
// offer the one-click fix.
let hudlTabNeedsReload = false;
function refreshTagStatus() {
  chrome.runtime.sendMessage({ type: 'snapcount-hudl-tag-status' }, (resp) => {
    if (chrome.runtime.lastError || !resp) return;
    const btn = document.getElementById('reloadHudl');
    if (!resp.tabs) {
      hudlTabNeedsReload = false;
      setStatusRow('rowTag', 'valTag', null, 'No Hudl tab');
      btn.style.display = 'none';
      return;
    }
    if (resp.alive) {
      hudlTabNeedsReload = false;
      setStatusRow('rowTag', 'valTag', 'on', 'Showing on Hudl');
      btn.style.display = 'none';
    } else {
      hudlTabNeedsReload = true;
      setStatusRow('rowTag', 'valTag', 'warn', 'Reload Hudl tab');
      btn.style.display = 'block';
    }
  });
}

document.getElementById('reloadHudl').addEventListener('click', () => {
  // Reloading by tab id needs no "tabs" permission — hudl.com is already in
  // host_permissions.
  chrome.tabs.query({ url: ['*://*.hudl.com/*'] }, (tabs) => {
    if (!tabs) return;
    for (const t of tabs) chrome.tabs.reload(t.id);
    setTimeout(refreshTagStatus, 1500);
  });
});

// Is the Snap Count tab actually reachable, and if not, why? Opening Snap
// Count by double-clicking the HTML file is the common case, and Chrome
// requires a per-extension "Allow access to file URLs" toggle for that to
// work at all — a step with no on-screen hint anywhere, which silently
// leaves everything reading "Not connected".
function refreshAppStatus() {
  chrome.runtime.sendMessage({ type: 'snapcount-get-app-state' }, (resp) => {
    if (chrome.runtime.lastError) return;
    const warn = document.getElementById('fileWarn');
    if (resp && resp.state) {
      setStatusRow('rowApp', 'valApp', 'on', resp.state.recording ? 'Recording' : 'Connected');
      warn.style.display = 'none';
      return;
    }
    setStatusRow('rowApp', 'valApp', 'warn', 'Not found');
    // Only blame file access when that's genuinely the blocker.
    try {
      chrome.extension.isAllowedFileSchemeAccess((allowed) => {
        warn.style.display = allowed ? 'none' : 'block';
      });
    } catch (e) { warn.style.display = 'none'; }
  });
}

function refreshStatus() {
  chrome.tabs.query({ url: ['*://*.hudl.com/*'] }, (tabs) => {
    if (tabs && tabs.length) setStatusRow('rowTab', 'valTab', 'on', tabs.length === 1 ? 'Open' : tabs.length + ' open');
    else setStatusRow('rowTab', 'valTab', 'warn', 'Not open');
  });
  refreshTagStatus();
  refreshAppStatus();
  chrome.runtime.sendMessage({ type: 'snapcount-get-status' }, (resp) => {
    if (chrome.runtime.lastError || !resp) return;
    const live = resp.lastHudlSignalAt && Date.now() - resp.lastHudlSignalAt < 8000;
    if (live) setStatusRow('rowSig', 'valSig', 'on', 'Receiving');
    else setStatusRow('rowSig', 'valSig', null, 'Nothing yet');
  });
}
refreshStatus();
setInterval(refreshStatus, 1500);
