const { app, BrowserWindow, ipcMain, dialog, shell, Menu, systemPreferences } = require('electron');
const path = require('path');
const fs = require('fs/promises');

const APP_HTML = path.join(__dirname, '..', 'SnapCount-Browser 07:16.html');
const DATA_FILE = () => path.join(app.getPath('userData'), 'snapcount-data.json');
const BACKUP_DIR = () => path.join(app.getPath('userData'), 'backups');
const HUDL_CONFIG_FILE = () => path.join(app.getPath('userData'), 'hudl-sync-keys.json');
const BACKUP_LIMIT = 12;

let mainWindow = null;
let calibrationWindow = null;

/* ---- save / load / backup, mirrors the browser's IndexedDB+localStorage contract ---- */
async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function handleSave(_evt, data) {
  await ensureDir(app.getPath('userData'));
  await fs.writeFile(DATA_FILE(), data, 'utf8');
  return true;
}

async function handleLoad() {
  try {
    return await fs.readFile(DATA_FILE(), 'utf8');
  } catch (e) {
    return null;
  }
}

async function handleBackup(_evt, data) {
  await ensureDir(BACKUP_DIR());
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(BACKUP_DIR(), `backup-${stamp}.json`);
  await fs.writeFile(file, data, 'utf8');
  // trim to the last BACKUP_LIMIT backups
  const files = (await fs.readdir(BACKUP_DIR())).filter(f => f.startsWith('backup-')).sort();
  const excess = files.length - BACKUP_LIMIT;
  for (let i = 0; i < excess; i++) {
    await fs.unlink(path.join(BACKUP_DIR(), files[i])).catch(() => {});
  }
  return true;
}

async function handleListBackups() {
  try {
    await ensureDir(BACKUP_DIR());
    const files = (await fs.readdir(BACKUP_DIR())).filter(f => f.startsWith('backup-'));
    const withTimes = await Promise.all(files.map(async f => {
      const st = await fs.stat(path.join(BACKUP_DIR(), f));
      return { name: f, time: st.mtimeMs };
    }));
    return withTimes.sort((a, b) => b.time - a.time);
  } catch (e) {
    return [];
  }
}

async function handleReadBackup(_evt, id) {
  try {
    return await fs.readFile(path.join(BACKUP_DIR(), id), 'utf8');
  } catch (e) {
    return null;
  }
}

async function handleExportCsv(_evt, fname, csv) {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save CSV for Hudl',
    defaultPath: path.join(app.getPath('documents'), fname),
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  });
  if (result.canceled || !result.filePath) return null;
  await fs.writeFile(result.filePath, csv, 'utf8');
  return result.filePath;
}

function handleReveal() {
  shell.showItemInFolder(DATA_FILE());
}

/* ---- Hudl key sync: global, non-blocking key listener ----
 * Two things this has to handle:
 *  1. Hudl's own remote reportedly sends more than one key at once for its
 *     next/previous buttons (deliberately, to make it hard for cheap
 *     look-alike clickers to substitute for it) — so this matches a whole
 *     combination of simultaneously-held keys, not a single key.
 *  2. Hudl uses the SAME key(s) for two different things depending on hold
 *     duration: a quick tap moves to the next/previous play, holding it
 *     scrubs fast forward/rewind. We only fire on a quick release, tracked
 *     ourselves since uiohook has no built-in repeat/tap-vs-hold concept.
 */
const DEFAULT_HUDL_CONFIG = { next: ['ArrowRight'], previous: ['ArrowLeft'], tapMaxMs: 550 };
let hudlConfig = { ...DEFAULT_HUDL_CONFIG };
let uIOhook = null;
let UiohookKey = null;
let keyNameMap = null; // built once from UiohookKey: numeric code -> friendly name
let hookStarted = false;
let captureTarget = null; // null, or 'next' / 'previous' while a calibration window is capturing

function buildKeyNameMap() {
  const map = {};
  for (const [name, code] of Object.entries(UiohookKey)) map[code] = name;
  return map;
}
function keyNameFromCode(code) {
  const raw = keyNameMap[code] || null;
  if (!raw) return null;
  // Normalize left/right variants of modifiers so a chord matches regardless of which side was pressed.
  if (raw === 'CtrlRight') return 'Ctrl';
  if (raw === 'AltRight') return 'Alt';
  if (raw === 'ShiftRight') return 'Shift';
  if (raw === 'MetaRight') return 'Meta';
  return raw;
}

async function loadHudlKeyConfig() {
  try {
    const raw = await fs.readFile(HUDL_CONFIG_FILE(), 'utf8');
    const parsed = JSON.parse(raw);
    hudlConfig = {
      next: Array.isArray(parsed.next) && parsed.next.length ? parsed.next : DEFAULT_HUDL_CONFIG.next,
      previous: Array.isArray(parsed.previous) && parsed.previous.length ? parsed.previous : DEFAULT_HUDL_CONFIG.previous,
      tapMaxMs: typeof parsed.tapMaxMs === 'number' ? parsed.tapMaxMs : DEFAULT_HUDL_CONFIG.tapMaxMs,
    };
  } catch (e) {
    // no config yet — write the default so it's easy to find and edit
    await ensureDir(app.getPath('userData'));
    await fs.writeFile(HUDL_CONFIG_FILE(), JSON.stringify(DEFAULT_HUDL_CONFIG, null, 2), 'utf8').catch(() => {});
  }
}
async function saveHudlKeyConfig() {
  await ensureDir(app.getPath('userData'));
  await fs.writeFile(HUDL_CONFIG_FILE(), JSON.stringify(hudlConfig, null, 2), 'utf8').catch(() => {});
}

function sameKeySet(a, b) {
  if (a.length !== b.length) return false;
  return a.every((k) => b.includes(k));
}

const held = new Set();
const gestureMax = new Set();
let gestureStart = null;

function onHudlKeyDown(e) {
  const name = keyNameFromCode(e.keycode);
  if (!name) return;
  if (!held.has(name)) {
    held.add(name);
    gestureMax.add(name);
    if (gestureStart == null) gestureStart = Date.now();
  }
}

function onHudlKeyUp(e) {
  const name = keyNameFromCode(e.keycode);
  if (!name) return;
  held.delete(name);
  if (held.size > 0) return; // gesture isn't over — other keys in the combo are still down

  const snapshot = Array.from(gestureMax).sort();
  const duration = gestureStart != null ? Date.now() - gestureStart : 0;
  gestureMax.clear();
  gestureStart = null;
  if (!snapshot.length) return;

  if (captureTarget) {
    const target = captureTarget;
    captureTarget = null;
    if (calibrationWindow && !calibrationWindow.isDestroyed()) {
      calibrationWindow.webContents.send('hudl-capture-result', { target, keys: snapshot });
    }
    return;
  }

  if (duration > hudlConfig.tapMaxMs) return; // held long enough to be a scrub, not a tap
  let dir = null;
  if (sameKeySet(snapshot, hudlConfig.next)) dir = 'next';
  else if (sameKeySet(snapshot, hudlConfig.previous)) dir = 'previous';
  if (!dir) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('hudl-nav-key', dir);
  }
}

async function startHudlKeyHook() {
  try {
    ({ uIOhook, UiohookKey } = require('uiohook-napi'));
    keyNameMap = buildKeyNameMap();
  } catch (e) {
    console.error('[snapcount] uiohook-napi not available — Hudl key sync disabled:', e.message);
    return;
  }
  if (process.platform === 'darwin') {
    // Proactively trigger the macOS Accessibility / Input Monitoring permission prompt.
    try { systemPreferences.isTrustedAccessibilityClient(true); } catch (e) {}
  }
  await loadHudlKeyConfig();
  uIOhook.on('keydown', onHudlKeyDown);
  uIOhook.on('keyup', onHudlKeyUp);
  try {
    uIOhook.start();
    hookStarted = true;
  } catch (e) {
    console.error('[snapcount] Failed to start global key hook:', e.message);
  }
}

function openCalibrationWindow() {
  if (calibrationWindow && !calibrationWindow.isDestroyed()) {
    calibrationWindow.focus();
    return;
  }
  calibrationWindow = new BrowserWindow({
    width: 560,
    height: 620,
    title: 'Program your Hudl remote',
    webPreferences: {
      preload: path.join(__dirname, 'calibrate-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  calibrationWindow.setMenuBarVisibility(false);
  calibrationWindow.loadFile(path.join(__dirname, 'calibrate.html'));
  calibrationWindow.on('closed', () => {
    calibrationWindow = null;
    captureTarget = null;
  });
}

function buildMenu() {
  const template = [
    {
      label: 'Snap Count',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        {
          label: 'Reveal data folder',
          click: handleReveal,
        },
        {
          label: 'Program Hudl remote…',
          click: openCalibrationWindow,
        },
        {
          label: 'Edit Hudl sync keys file…',
          click: () => {
            shell.showItemInFolder(HUDL_CONFIG_FILE());
          },
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 900,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(APP_HTML);
}

app.whenReady().then(async () => {
  buildMenu();
  createWindow();
  await startHudlKeyHook();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (hookStarted && uIOhook) {
    try { uIOhook.stop(); } catch (e) {}
  }
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('snapcount:save', handleSave);
ipcMain.handle('snapcount:load', handleLoad);
ipcMain.handle('snapcount:backup', handleBackup);
ipcMain.handle('snapcount:listBackups', handleListBackups);
ipcMain.handle('snapcount:readBackup', handleReadBackup);
ipcMain.handle('snapcount:exportCsv', handleExportCsv);
ipcMain.handle('snapcount:reveal', handleReveal);

/* ---- calibration window IPC ---- */
ipcMain.handle('hudl-calibrate:start-capture', (_evt, target) => {
  captureTarget = target;
  held.clear();
  gestureMax.clear();
  gestureStart = null;
});
ipcMain.handle('hudl-calibrate:save', async (_evt, { next, previous }) => {
  hudlConfig = { ...hudlConfig, next, previous };
  await saveHudlKeyConfig();
  return true;
});
