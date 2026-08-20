// Generates extension/snapcount.html + extension/snapcount-app.js from the
// single source-of-truth app file.
//
// Why a bundled copy exists at all: opening Snap Count as a downloaded file
// (file:///...) requires a per-extension "Allow access to file URLs" toggle
// that is OFF by default and buried in chrome://extensions -> Details, and
// serving it from localhost needs a web server most coaches won't run. Both
// failure modes look identical from the outside: a permanent "Not connected"
// with nothing to click. Opening it as an extension page removes the whole
// problem — an extension page is always reachable by its own extension.
//
// Why the script has to be split out: Manifest V3 forbids inline scripts on
// extension pages, and that restriction cannot be relaxed in the manifest.
// The app is one HTML file with a single large inline <script>, so loading it
// unchanged as an extension page runs NONE of its JavaScript — the markup
// renders and nothing works. This moves that block into its own file, which
// is what the CSP allows. The app source itself is never modified.
//
// Run after changing the app:  node tools/build-extension-app.js
// tests/test-extension.js fails if the generated copies have drifted.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'SnapCount-Browser 07:16.html');
const OUT_HTML = path.join(ROOT, 'extension', 'snapcount.html');
const OUT_JS = path.join(ROOT, 'extension', 'snapcount-app.js');

function generate() {
  const src = fs.readFileSync(SRC, 'utf8');

  // The app has exactly one inline <script> block with no attributes; bail
  // loudly rather than silently mis-building if that ever stops being true.
  const open = '<script>';
  const close = '</script>';
  const start = src.indexOf(open);
  if (start === -1) throw new Error('no inline <script> found in the app file');
  if (src.indexOf(open, start + 1) !== -1) throw new Error('more than one inline <script> — build step needs updating');
  const bodyStart = start + open.length;
  const end = src.indexOf(close, bodyStart);
  if (end === -1) throw new Error('unterminated <script> in the app file');

  const js = src.slice(bodyStart, end);
  let html = src.slice(0, start)
    + '<script src="snapcount-app.js"></script>'
    + src.slice(end + close.length);

  // Drop the webfont request. An extension should carry everything it needs:
  // fetching fonts from Google means the app renders differently on a poor
  // connection, pings a third party every time a coach opens it (which then
  // has to be disclosed in a privacy policy), and is the kind of remote
  // resource Chrome Web Store review looks at closely. The stylesheet already
  // names system fallbacks after each webfont, so this degrades rather than
  // breaks. The hosted website keeps the webfonts — only this build strips it.
  const before = html;
  html = html.replace(/<link[^>]*fonts\.googleapis\.com[^>]*>\s*/g, '')
             .replace(/<link[^>]*fonts\.gstatic\.com[^>]*>\s*/g, '')
             .replace(/@import\s+url\([^)]*fonts\.googleapis\.com[^)]*\);?/g, '');
  if (before === html && /fonts\.googleapis\.com/.test(before)) {
    throw new Error('found a Google Fonts reference but could not strip it — check the build step');
  }

  // snapcount-ext.js must load after the app so the app's functions exist.
  const marker = '</body>';
  const i = html.lastIndexOf(marker);
  if (i === -1) throw new Error('no </body> found in the app file');
  const withBridge = html.slice(0, i) + '<script src="snapcount-ext.js"></script>\n' + html.slice(i);

  return { html: withBridge, js };
}

function write() {
  const { html, js } = generate();
  fs.writeFileSync(OUT_HTML, html);
  fs.writeFileSync(OUT_JS, js);
}

if (require.main === module) {
  write();
  console.log('wrote extension/snapcount.html + extension/snapcount-app.js');
}

module.exports = { generate, write, OUT_HTML, OUT_JS, SRC };
