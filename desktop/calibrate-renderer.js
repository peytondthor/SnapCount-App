const KEY_DISPLAY = { ArrowRight: '→ Right', ArrowLeft: '← Left', ArrowUp: '↑ Up', ArrowDown: '↓ Down', Space: 'Spacebar', PageUp: 'Page Up', PageDown: 'Page Down' };
function displayKeys(keys) {
  return keys.map((k) => KEY_DISPLAY[k] || k).join(' + ');
}

const captured = { next: null, previous: null };
let listeningFor = null;

function setPanel(name) {
  document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
  document.getElementById('panel' + name.charAt(0).toUpperCase() + name.slice(1)).classList.add('active');
  document.getElementById('bar1').className = 'step' + (name === 'next' ? ' active' : (name !== 'next' ? ' done' : ''));
  document.getElementById('bar2').className = 'step' + (name === 'prev' ? ' active' : (name === 'done' ? ' done' : ''));
}

function wireStep(target, ids) {
  const box = document.getElementById(ids.box);
  const text = document.getElementById(ids.text);
  const listenBtn = document.getElementById(ids.listen);
  const useBtn = document.getElementById(ids.use);

  listenBtn.addEventListener('click', () => {
    listeningFor = target;
    box.className = 'capturebox listening';
    text.textContent = 'Listening — press the button on your remote now…';
    useBtn.disabled = true;
    window.hudlCalibrate.startCapture(target);
  });

  useBtn.addEventListener('click', () => {
    if (target === 'next') setPanel('prev');
    else finish();
  });

  return { box, text, useBtn };
}

const nextUi = wireStep('next', { box: 'captureBoxNext', text: 'captureTextNext', listen: 'listenNext', use: 'useNext' });
const prevUi = wireStep('previous', { box: 'captureBoxPrev', text: 'captureTextPrev', listen: 'listenPrev', use: 'usePrev' });

window.hudlCalibrate.onResult(({ target, keys }) => {
  if (target !== listeningFor) return;
  captured[target] = keys;
  listeningFor = null;
  const ui = target === 'next' ? nextUi : prevUi;
  ui.box.className = 'capturebox got';
  ui.text.innerHTML = 'Captured: <span class="keys">' + displayKeys(keys) + '</span>';
  ui.useBtn.disabled = false;
});

function finish() {
  window.hudlCalibrate.save(captured.next, captured.previous).then(() => {
    document.getElementById('summary').innerHTML =
      'Next play: <b>' + displayKeys(captured.next) + '</b><br>Previous play: <b>' + displayKeys(captured.previous) + '</b>';
    setPanel('done');
  });
}

document.getElementById('closeBtn').addEventListener('click', () => window.close());
document.getElementById('redoBtn').addEventListener('click', () => {
  captured.next = null;
  captured.previous = null;
  listeningFor = null;
  [nextUi, prevUi].forEach((ui) => {
    ui.box.className = 'capturebox';
    ui.text.textContent = 'Not listening yet';
    ui.useBtn.disabled = true;
  });
  setPanel('next');
});

setPanel('next');
