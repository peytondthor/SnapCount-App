// If this page was opened directly instead of loaded as an installed
// extension, chrome.* APIs don't exist and the very first chrome.runtime
// call below would throw, silently killing the script before any click
// handler attaches. Fail loudly instead — see popup.js for the same fix.
if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
  document.getElementById('app').style.display = 'none';
  document.getElementById('notInstalled').style.display = 'block';
  throw new Error('Snap Count calibrate page opened outside an installed extension context — see #notInstalled for instructions.');
}

const KEY_DISPLAY = { ArrowRight: '→ Right', ArrowLeft: '← Left', ArrowUp: '↑ Up', ArrowDown: '↓ Down', Space: 'Space', PageUp: 'Page Up', PageDown: 'Page Down' };
const KEY_LABEL = {
  ArrowRight: 'ArrowRight', ArrowLeft: 'ArrowLeft', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown',
  ' ': 'Space', PageUp: 'PageUp', PageDown: 'PageDown',
  Control: 'Control', Shift: 'Shift', Alt: 'Alt', Meta: 'Meta',
};

// Captured key names can be arbitrary characters — always render them via
// textContent, never innerHTML.
function renderKeyChips(el, keys) {
  el.textContent = '';
  keys.forEach((k, i) => {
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

const captured = { next: null, previous: null };
let listeningFor = null;

// Mirrors content-hudl.js's CAPTURE_TIMEOUT_MS: if the remote is pressed
// while a Hudl tab has focus, that tab's listener gives up after this long.
// Without a matching timer here, this page would keep showing "Listening…"
// forever with no indication anything went wrong.
const CAPTURE_TIMEOUT_MS = 30000;
const captureTimers = { next: null, previous: null };

function setPanel(name) {
  document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
  document.getElementById('panel' + name.charAt(0).toUpperCase() + name.slice(1)).classList.add('active');
  const bar1 = document.getElementById('bar1');
  const bar2 = document.getElementById('bar2');
  bar1.className = 'step ' + (name === 'next' ? 'active' : 'done');
  bar2.className = 'step ' + (name === 'prev' ? 'active' : (name === 'done' ? 'done' : ''));
}

function applyCapture(target, keys) {
  if (target !== listeningFor) return;
  captured[target] = keys;
  listeningFor = null;
  if (captureTimers[target]) { clearTimeout(captureTimers[target]); captureTimers[target] = null; }
  // Disarm any Hudl tab still holding a pending capture so it can't eat a
  // later keystroke.
  chrome.runtime.sendMessage({ type: 'snapcount-hudl-capture-cancel' }).catch(() => {});
  const ui = target === 'next' ? nextUi : prevUi;
  ui.box.className = 'capturebox got';
  ui.text.textContent = '';
  const cap = document.createElement('span');
  cap.className = 'cap';
  cap.textContent = 'Captured:';
  ui.text.appendChild(cap);
  renderKeyChipsInto(ui.text, keys);
  ui.useBtn.disabled = false;
}

function renderKeyChipsInto(container, keys) {
  keys.forEach((k, i) => {
    if (i > 0) {
      const plus = document.createElement('span');
      plus.className = 'plus';
      plus.textContent = '+';
      container.appendChild(plus);
    }
    const kbd = document.createElement('kbd');
    kbd.textContent = KEY_DISPLAY[k] || k;
    container.appendChild(kbd);
  });
}

function wireStep(target, ids) {
  const box = document.getElementById(ids.box);
  const text = document.getElementById(ids.text);
  const listenBtn = document.getElementById(ids.listen);
  const useBtn = document.getElementById(ids.use);

  listenBtn.addEventListener('click', () => {
    listeningFor = target;
    listenBtn.blur(); // so pressing Space on the remote can't re-click this button
    box.className = 'capturebox listening';
    text.textContent = 'Listening — press the button on your remote now…';
    useBtn.disabled = true;
    chrome.runtime.sendMessage({ type: 'snapcount-hudl-capture-start', target }).catch(() => {});
    if (captureTimers[target]) clearTimeout(captureTimers[target]);
    captureTimers[target] = setTimeout(() => {
      captureTimers[target] = null;
      if (listeningFor !== target) return; // already captured or moved on
      listeningFor = null;
      box.className = 'capturebox';
      text.textContent = "Didn't catch a signal — click Start listening and try again.";
      useBtn.disabled = true;
    }, CAPTURE_TIMEOUT_MS);
  });

  useBtn.addEventListener('click', () => {
    if (target === 'next') setPanel('prev');
    else finish();
  });

  return { box, text, useBtn };
}

const nextUi = wireStep('next', { box: 'captureBoxNext', text: 'captureTextNext', listen: 'listenNext', use: 'useNext' });
const prevUi = wireStep('previous', { box: 'captureBoxPrev', text: 'captureTextPrev', listen: 'listenPrev', use: 'usePrev' });

// Path 1: the remote was pressed while a Hudl tab had focus — its content
// script captured the gesture and reports it here.
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== 'snapcount-hudl-captured') return;
  applyCapture(msg.target, msg.keys);
});

// Path 2: the remote was pressed right here, with this page focused — capture
// it locally with the same gesture logic the Hudl content script uses, so the
// coach doesn't have to click into another tab first.
const held = new Set();
const gestureMax = new Set();

// Some remotes send key names this list was never taught (vendor media
// keys, etc.) — fall back to the raw key name instead of silently dropping
// the press, so an unusual remote is still captured rather than looking
// like nothing happened at all.
function keyLabelFor(e) {
  if (KEY_LABEL[e.key]) return KEY_LABEL[e.key];
  if (!e.key) return null;
  return e.key.length === 1 ? e.key.toUpperCase() : e.key;
}

document.addEventListener('keydown', (e) => {
  if (!listeningFor) return;
  const label = keyLabelFor(e);
  if (!label) return;
  e.preventDefault();
  if (!e.repeat) {
    held.add(label);
    gestureMax.add(label);
  }
}, true);

document.addEventListener('keyup', (e) => {
  if (!listeningFor) return;
  const label = keyLabelFor(e);
  if (!label) return;
  e.preventDefault();
  held.delete(label);
  if (held.size > 0) return;
  const snapshot = Array.from(gestureMax).sort();
  gestureMax.clear();
  if (!snapshot.length) return;
  applyCapture(listeningFor, snapshot);
}, true);

// A keyup can go missing if focus changes mid-press — don't let a stale
// "held" key poison the next gesture.
window.addEventListener('blur', () => { held.clear(); gestureMax.clear(); }, true);

// Saving can fail — a storage quota error, or the extension being
// reloaded/updated at the exact moment this runs — and chrome.storage.sync.set
// can both throw synchronously (orphaned context) and report failure via
// chrome.runtime.lastError inside its callback. Without handling both, the
// coach could see nothing at all: no success screen, no error, no idea
// whether their remote actually got saved.
function finish() {
  const errEl = document.getElementById('finishErr');
  errEl.style.display = 'none';
  errEl.textContent = '';
  function showError(msg) {
    errEl.textContent = msg + ' Click "Use this & finish" to try again.';
    errEl.style.display = 'block';
  }
  try {
    chrome.storage.sync.set({ hudlNextKeys: captured.next, hudlPrevKeys: captured.previous }, () => {
      if (chrome.runtime.lastError) {
        showError("Couldn't save your remote (" + chrome.runtime.lastError.message + ").");
        return;
      }
      renderKeyChips(document.getElementById('sumNext'), captured.next);
      renderKeyChips(document.getElementById('sumPrev'), captured.previous);
      setPanel('done');
    });
  } catch (e) {
    showError("Couldn't save your remote — the extension may have just updated.");
  }
}

document.getElementById('closeBtn').addEventListener('click', () => window.close());
document.getElementById('redoBtn').addEventListener('click', () => {
  captured.next = null;
  captured.previous = null;
  listeningFor = null;
  ['next', 'previous'].forEach((t) => { if (captureTimers[t]) { clearTimeout(captureTimers[t]); captureTimers[t] = null; } });
  [nextUi, prevUi].forEach((ui) => {
    ui.box.className = 'capturebox';
    ui.text.textContent = 'Not listening yet';
    ui.useBtn.disabled = true;
  });
  setPanel('next');
});

setPanel('next');
