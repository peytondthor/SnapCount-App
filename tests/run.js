// Test runner: syntax-checks every JS file in the repo, then runs both
// browser suites. Exit code is non-zero if anything fails.
const { execFileSync, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..');
const jsFiles = [];
for (const dir of ['tests', 'extension', 'desktop', 'tools', 'server/billing']) {
  const d = path.join(root, dir);
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d)) if (f.endsWith('.js')) jsFiles.push(path.join(d, f));
}

console.log('== node --check ==');
let bad = 0;
for (const f of jsFiles) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); console.log('  OK  ' + path.relative(root, f)); }
  catch (e) { bad++; console.log('  FAIL ' + path.relative(root, f) + '\n' + e.stderr); }
}
if (bad) process.exit(1);

let failed = 0;
// Runs against a real Postgres in-process (PGlite); skips itself with a note
// if the dependency isn't installed.
for (const suite of ['test-db.js', 'test-billing.js', 'test-auth.js']) {
  console.log('\n== ' + suite + ' ==');
  const r = spawnSync(process.execPath, [path.join(__dirname, suite)], { stdio: 'inherit', timeout: 240000 });
  if (r.status !== 0) failed++;
}

for (const suite of ['test-app.js', 'test-sync.js']) {
  console.log('\n== ' + suite + ' ==');
  const r = spawnSync(process.execPath, [path.join(__dirname, suite)], { stdio: 'inherit', timeout: 240000 });
  if (r.status !== 0) failed++;
}

// Loading a real unpacked extension requires a headed browser, which needs
// an X server — xvfb-run supplies a virtual one so this runs headless-CI
// style. Skip gracefully (not a failure) if xvfb-run isn't on this machine.
const hasXvfb = spawnSync('which', ['xvfb-run'], { stdio: 'pipe' }).status === 0;
if (hasXvfb) {
  console.log('\n== test-extension.js ==');
  const r = spawnSync('xvfb-run', ['-a', process.execPath, path.join(__dirname, 'test-extension.js')], { stdio: 'inherit', timeout: 240000 });
  if (r.status !== 0) failed++;
} else {
  console.log('\n== test-extension.js == SKIPPED (xvfb-run not found — real extension loading needs a headed browser)');
}

process.exit(failed ? 1 : 0);
