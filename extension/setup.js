// The setup page checks its own steps and ticks them off as they become true,
// so a coach never has to wonder whether something worked. It only ever
// reports what is actually happening right now — every value comes from a
// live check, never a "we already did this once" flag.
if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
  document.body.textContent = 'Open this from the Snap Count button next to your address bar.';
  throw new Error('setup page opened outside an installed extension context');
}

const $ = (id) => document.getElementById(id);

function setStep(id, state, text) {
  const step = $('step' + id);
  const mark = $('mark' + id);
  const what = $('what' + id);
  step.classList.remove('done', 'wait');
  if (state === 'done') {
    step.classList.add('done');
    mark.textContent = '✓';
  } else {
    if (state === 'wait') step.classList.add('wait');
    mark.textContent = mark.dataset.n || mark.textContent;
  }
  if (text) what.textContent = text;
}
['App', 'Mic', 'Hudl', 'Remote'].forEach((k, i) => { $('mark' + k).dataset.n = String(i + 1); });

function ask(msg) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    setTimeout(() => finish(null), 2500);
    try {
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError) { finish(null); return; }
        finish(resp);
      });
    } catch (e) { finish(null); }
  });
}

let appOpen = false;
let hudlOpen = false;
let micGranted = false;

// Asking here rather than in the app is deliberate. The setup page and Snap
// Count share the same address, so permission granted here covers both — and a
// coach gets the browser's microphone prompt now, calmly, instead of it
// appearing for the first time mid-play when they press the remote.
async function refreshMic() {
  let state = 'prompt';
  try { state = (await navigator.permissions.query({ name: 'microphone' })).state; }
  catch (e) { state = 'unknown'; }
  micGranted = state === 'granted';
  const btn = $('btnMic');
  if (micGranted) {
    setStep('Mic', 'done', 'Your microphone is ready.');
    btn.style.display = 'none';
  } else if (state === 'denied') {
    setStep('Mic', 'wait', 'Your browser is blocking the microphone for Snap Count. Click the microphone icon in the address bar above and choose Allow, then come back here.');
    btn.style.display = 'none';
  } else {
    setStep('Mic', 'wait', 'Snap Count tags plays from your voice, so it needs permission to use your microphone. You only do this once.');
    btn.style.display = '';
  }
}

$('btnMic').addEventListener('click', async () => {
  const btn = $('btnMic');
  btn.disabled = true; btn.textContent = 'Waiting for you to choose Allow…';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop()); // we only needed the permission
    micGranted = true;
    setStep('Mic', 'done', 'Your microphone is ready.');
    btn.style.display = 'none';
  } catch (e) {
    const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    setStep('Mic', 'wait', denied
      ? 'That came back blocked. Click the microphone icon in the address bar above, choose Allow, then try again.'
      : 'No microphone was found. Plug one in (or check your headset) and try again.');
    btn.disabled = false; btn.textContent = 'Try again';
  }
});

async function refresh() {
  const [appResp, tagResp, sigResp] = await Promise.all([
    ask({ type: 'snapcount-get-app-state' }),
    ask({ type: 'snapcount-hudl-tag-status' }),
    ask({ type: 'snapcount-get-status' }),
  ]);

  // 1 — Snap Count open
  const state = appResp && appResp.state;
  appOpen = !!state;
  if (!appOpen) {
    setStep('App', 'wait', 'This is where your plays get tagged.');
    $('btnApp').textContent = 'Open Snap Count';
  } else if (state.syncEnabled === false) {
    // Should not normally happen — Snap Count switches this on by itself when
    // opened from here — but say something useful rather than sitting silent.
    setStep('App', 'wait', 'Snap Count is open, but it\'s set to ignore your remote. Open its settings and switch on "Start recording from my remote".');
  } else {
    setStep('App', 'done', 'Snap Count is open and listening for your remote.');
    $('btnApp').textContent = 'Go to Snap Count';
  }

  await refreshMic();

  // 3 — Hudl open
  hudlOpen = !!(tagResp && tagResp.tabs);
  if (!hudlOpen) {
    setStep('Hudl', 'wait', 'Open Hudl in another tab and pull up the game you\'re breaking down.');
  } else if (!tagResp.alive) {
    // A Hudl tab that was open before Snap Count was installed. We re-open
    // those automatically now, so this is a rare leftover case.
    setStep('Hudl', 'wait', 'Your Hudl tab needs a quick refresh before it can talk to Snap Count.');
  } else {
    setStep('Hudl', 'done', 'Your film is open and connected.');
  }

  // 4 — remote seen. Only meaningful once there is a Hudl tab to press it on.
  const seenAt = sigResp && sigResp.lastHudlSignalAt;
  const everSeen = !!seenAt;
  if (everSeen) {
    setStep('Remote', 'done', 'Your remote is working — that\'s everything.');
  } else if (!hudlOpen) {
    setStep('Remote', null, 'Once your film is open, press the next-play button on your remote.');
  } else {
    setStep('Remote', 'wait', 'Press the next-play button on your remote now. This turns green the moment we see it.');
  }

  const allDone = appOpen && micGranted && hudlOpen && everSeen;
  const banner = $('banner');
  banner.classList.toggle('done', allDone);
  banner.innerHTML = allDone
    ? '<b>You\'re all set.</b> Press your remote to start and stop recording as you go through film. You can close this page.'
    : 'Leave this page open while you get going. It watches for each step and updates on its own.';
}

$('btnApp').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'snapcount-open-app' });
});
$('btnHudl').addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://www.hudl.com/' });
});
$('btnCal').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'snapcount-open-calibrate' });
});

refresh();
setInterval(refresh, 1500);
