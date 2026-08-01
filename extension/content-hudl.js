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
  // This script is normally injected by Chrome on page load, but it is ALSO
  // injected deliberately into already-open Hudl tabs right after the
  // extension is installed or updated (see background.js) — otherwise those
  // tabs sit there doing nothing until the coach thinks to reload them.
  // Bail out if a copy is already running in this frame, so the deliberate
  // injection can never produce two sets of key listeners or two status tags.
  if (window.__snapcountHudlLoaded) return;
  window.__snapcountHudlLoaded = true;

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
      flashOverlay();
      setTimeout(pollAppState, 350); // recording state just changed — refresh promptly
    } else if (setsEqual(snapshot, prevKeys)) {
      send({ type: 'snapcount-hudl-navkey', key: 'previous' });
      flashOverlay();
      setTimeout(pollAppState, 350);
    }
  }, true);

  // If the tab loses focus mid-press, the matching keyup never arrives —
  // without this, that key would look "held" forever and poison every
  // later gesture with stale keys.
  window.addEventListener('blur', clearGesture, true);

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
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
    } else if (msg.type === 'snapcount-hudl-alive') {
      // The popup asking "is a live copy of this script actually running on
      // the Hudl tab, and is the status tag drawn?" — the answer is what
      // tells a coach whether they need to reload the Hudl tab.
      sendResponse({ alive: true, top: IS_TOP, tag: !!(hostEl && hostEl.isConnected) });
      return true;
    }
  });

  // Let the background worker know a Hudl tab is present, for status displays.
  send({ type: 'snapcount-hudl-active' });

  /* ===== Always-visible status tag =========================================
     A coach watching film fullscreen can't see Chrome's toolbar, the
     extension popup, or the Snap Count tab — so the only place a status can
     live and still be glanceable is on the Hudl page itself. Two plain rows:
     is Snap Count connected, and is it recording.

     Deliberate constraints:
       - pointer-events:none, so it can never swallow a click meant for Hudl.
       - Shadow DOM, so Hudl's stylesheets can't restyle it and its styles
         can't leak into Hudl.
       - Top frame only (this script runs in every same-origin frame since
         all_frames:true) so exactly one tag is drawn, and only one frame
         polls.
       - State is pulled fresh from the Snap Count tab each time; nothing is
         cached or timestamped, so it cannot go stale the way the old popup
         status did when Chrome recycled the background worker.
     ======================================================================= */
  const IS_TOP = window.top === window;
  const OVERLAY_ID = 'snapcount-hudl-status';
  const POLL_MS = 4000;
  let hostEl = null, rowConn = null, rowRec = null, txtConn = null, txtRec = null, wrapEl = null;
  let flashTimer = null;

  function setImportant(el, props) {
    for (const k of Object.keys(props)) el.style.setProperty(k, props[k], 'important');
  }

  function buildOverlay() {
    if (!IS_TOP) return null;
    const parent = document.body || document.documentElement;
    if (!parent) return null;
    if (hostEl && hostEl.isConnected) return hostEl;

    hostEl = document.createElement('div');
    hostEl.id = OVERLAY_ID;
    // Inline + !important so Hudl's own CSS can't move, shrink or hide it.
    setImportant(hostEl, {
      position: 'fixed', top: '10px', right: '10px', 'z-index': '2147483647',
      'pointer-events': 'none', margin: '0', padding: '0', width: 'auto', height: 'auto',
      display: 'block', visibility: 'visible', opacity: '1', transform: 'none',
    });

    const sh = hostEl.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = [
      ".w{font:600 12px/1.35 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;",
      'background:rgba(12,20,16,.93);border:1px solid rgba(255,255,255,.15);border-radius:10px;',
      'padding:7px 10px;box-shadow:0 6px 20px -8px rgba(0,0,0,.85);min-width:126px;transition:box-shadow .18s}',
      '.w.flash{box-shadow:0 0 0 2px #F2B500,0 6px 20px -8px rgba(0,0,0,.85)}',
      '.b{font-size:9px;letter-spacing:.13em;text-transform:uppercase;color:#7E8B85;margin-bottom:5px}',
      '.r{display:flex;align-items:center;gap:7px;color:#8A9590;white-space:nowrap}',
      '.r+.r{margin-top:4px}',
      '.d{width:8px;height:8px;border-radius:50%;background:#6C7873;flex:0 0 auto}',
      '.r.on{color:#EAEFEA}.r.on .d{background:#4FB477;box-shadow:0 0 7px rgba(79,180,119,.7)}',
      '.r.warn{color:#F2A341}.r.warn .d{background:#F2A341}',
      '.r.rec{color:#FF6B60}.r.rec .d{background:#FF5A4E;box-shadow:0 0 7px rgba(255,90,78,.75);animation:p 1.2s infinite}',
      '@keyframes p{0%,100%{opacity:1}50%{opacity:.3}}',
      '@media (prefers-reduced-motion:reduce){.r.rec .d{animation:none}}',
    ].join('');

    wrapEl = document.createElement('div');
    wrapEl.className = 'w';
    const brand = document.createElement('div');
    brand.className = 'b';
    brand.textContent = 'Snap Count';
    wrapEl.appendChild(brand);

    function mkRow() {
      const r = document.createElement('div');
      r.className = 'r';
      const d = document.createElement('span');
      d.className = 'd';
      const t = document.createElement('span');
      r.appendChild(d); r.appendChild(t);
      wrapEl.appendChild(r);
      return { row: r, txt: t };
    }
    const a = mkRow(); rowConn = a.row; txtConn = a.txt;
    const b = mkRow(); rowRec = b.row; txtRec = b.txt;

    sh.appendChild(style);
    sh.appendChild(wrapEl);
    parent.appendChild(hostEl);
    render(lastState);
    return hostEl;
  }

  // When Hudl (or the browser) puts something into fullscreen, only that
  // element's subtree is painted — so the tag has to move inside it to stay
  // visible. Not every player allows children (a bare <video> doesn't), hence
  // the try/catch.
  function reparentForFullscreen() {
    if (!IS_TOP || !hostEl) return;
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    const target = fs || document.body || document.documentElement;
    if (!target || hostEl.parentNode === target) return;
    try { target.appendChild(hostEl); } catch (e) { /* can't host children — nothing to do */ }
  }
  document.addEventListener('fullscreenchange', reparentForFullscreen, true);
  document.addEventListener('webkitfullscreenchange', reparentForFullscreen, true);

  function flashOverlay() {
    if (!wrapEl) return;
    wrapEl.classList.add('flash');
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { if (wrapEl) wrapEl.classList.remove('flash'); }, 450);
  }

  let lastState = null;
  // Set once the extension has been reloaded/updated out from under this page.
  // Chrome leaves the old content script running but permanently cut off, so
  // it can never learn anything again — showing "Not connected" forever would
  // be a lie. Say what actually needs doing instead.
  let orphaned = false;
  function render(state) {
    if (!rowConn || !rowRec) return;
    if (orphaned) {
      rowConn.className = 'r warn';
      txtConn.textContent = 'Reload this page';
      rowRec.className = 'r';
      txtRec.textContent = 'Extension was updated';
      return;
    }
    if (!state) {
      rowConn.className = 'r';
      txtConn.textContent = 'Not connected';
      rowRec.className = 'r';
      txtRec.textContent = 'Not recording';
      return;
    }
    if (!state.syncEnabled) {
      // Snap Count is open, but it's ignoring the remote — saying "Connected"
      // here would promise something that won't happen.
      rowConn.className = 'r warn';
      txtConn.textContent = 'Hudl sync off';
    } else {
      rowConn.className = 'r on';
      txtConn.textContent = 'Connected';
    }
    if (state.recording) {
      rowRec.className = 'r rec';
      txtRec.textContent = 'Recording';
    } else if (state.paused) {
      // Recording stopped itself because nothing has happened for a while.
      // The next play movement starts it again — say that, so an idle screen
      // never looks like something is broken.
      rowRec.className = 'r warn';
      txtRec.textContent = 'Paused — no activity';
    } else if (state.micOk === false) {
      // Pressing the remote will never start anything without a mic, so say
      // that instead of an endless, unexplained "Not recording".
      rowRec.className = 'r warn';
      txtRec.textContent = 'No microphone';
    } else if (state.ready === false) {
      rowRec.className = 'r warn';
      txtRec.textContent = 'Open a game first';
    } else {
      rowRec.className = 'r';
      txtRec.textContent = 'Not recording';
    }
  }

  function setAppState(state) {
    lastState = state || null;
    render(lastState);
  }

  function markOrphaned() {
    if (orphaned) return;
    orphaned = true;
    render(null);
  }

  function pollAppState() {
    if (!IS_TOP || orphaned) return;
    // An orphaned content script still has a `chrome` object, but no
    // runtime.id — checking it is cheaper and more reliable than waiting for
    // the sendMessage below to throw.
    try {
      if (!chrome.runtime || !chrome.runtime.id) { markOrphaned(); return; }
      chrome.runtime.sendMessage({ type: 'snapcount-get-app-state' }, (resp) => {
        if (chrome.runtime.lastError || !resp) { setAppState(null); return; }
        setAppState(resp.state);
      });
    } catch (e) {
      markOrphaned();
    }
  }

  if (IS_TOP) {
    const start = () => { buildOverlay(); pollAppState(); };
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });

    // Hudl is a single-page app: navigating around can wipe nodes out of the
    // DOM, so re-add the tag if it goes missing, and keep it inside whatever
    // is currently fullscreen.
    setInterval(() => { buildOverlay(); reparentForFullscreen(); }, 1000);
    setInterval(pollAppState, POLL_MS);
    // Coming back to this tab should show the truth immediately, not up to a
    // poll-interval later.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pollAppState(); });
  }
})();
