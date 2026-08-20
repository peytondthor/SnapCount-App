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

// Opening tabs is handled in one place, in the background worker, where the
// requests are queued. Doing it here meant several fast clicks each opened
// their own tab, because the "is one already open?" lookup is asynchronous.
document.getElementById('openCalibrate').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'snapcount-open-calibrate' });
});

// Opening (or re-focusing) Snap Count is handled in one place, in the
// background worker, so the popup and the setup page can't behave differently.
document.getElementById('openApp').addEventListener('click', () => {
  // No explicit window.close() — Chrome closes the popup on its own as soon
  // as the new tab takes focus.
  chrome.runtime.sendMessage({ type: 'snapcount-open-app' });
});

document.getElementById('openSetup').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'snapcount-open-setup' });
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
      setStatusRow('rowTag', 'valTag', null, 'No film open');
      btn.style.display = 'none';
      return;
    }
    if (resp.alive) {
      hudlTabNeedsReload = false;
      setStatusRow('rowTag', 'valTag', 'on', 'Showing on film');
      btn.style.display = 'none';
    } else {
      hudlTabNeedsReload = true;
      setStatusRow('rowTag', 'valTag', 'warn', 'Needs a refresh');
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

// Is Snap Count reachable? The bundled copy always is, so if nothing answers
// the coach simply hasn't opened it — point them at the button rather than
// leaving a bare "Not open".
function refreshAppStatus() {
  chrome.runtime.sendMessage({ type: 'snapcount-get-app-state' }, (resp) => {
    if (chrome.runtime.lastError) return;
    const hint = document.getElementById('fileWarn');
    if (resp && resp.state) {
      setStatusRow('rowApp', 'valApp', 'on', resp.state.recording ? 'Recording' : 'Connected');
      hint.style.display = 'none';
      return;
    }
    setStatusRow('rowApp', 'valApp', 'warn', 'Not open');
    hint.style.display = 'block';
  });
}

function refreshStatus() {
  chrome.tabs.query({ url: ['*://*.hudl.com/*'] }, (tabs) => {
    if (tabs && tabs.length) setStatusRow('rowTab', 'valTab', 'on', 'Open');
    else setStatusRow('rowTab', 'valTab', 'warn', 'Not open yet');
  });
  refreshTagStatus();
  refreshAppStatus();
  chrome.runtime.sendMessage({ type: 'snapcount-get-status' }, (resp) => {
    if (chrome.runtime.lastError || !resp) return;
    const live = resp.lastHudlSignalAt && Date.now() - resp.lastHudlSignalAt < 8000;
    if (live) setStatusRow('rowSig', 'valSig', 'on', 'Working');
    else setStatusRow('rowSig', 'valSig', null, 'Not used yet');
  });
}
refreshStatus();
setInterval(refreshStatus, 1500);
