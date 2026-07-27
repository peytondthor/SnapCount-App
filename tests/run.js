// Test runner: syntax-checks every JS file in the repo, then runs both
// browser suites. Exit code is non-zero if anything fails.
const { execFileSync, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..');
const jsFiles = [];
for (const dir of ['tests', 'extension', 'desktop']) {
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
for (const suite of ['test-app.js', 'test-sync.js']) {
  console.log('\n== ' + suite + ' ==');
  const r = spawnSync(process.execPath, [path.join(__dirname, suite)], { stdio: 'inherit', timeout: 240000 });
  if (r.status !== 0) failed++;
}
process.exit(failed ? 1 : 0);
