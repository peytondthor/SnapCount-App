const { app, BrowserWindow, ipcMain, dialog, shell, Menu, systemPreferences } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');

const APP_HTML = path.join(__dirname, '..', 'SnapCount-Browser 07:16.html');
const DATA_FILE = () => path.join(app.getPath('userData'), 'snapcount-data.json');
const BACKUP_DIR = () => path.join(app.getPath('userData'), 'backups');
const HUDL_CONFIG_FILE = () => path.join(app.getPath('userData'), 'hudl-sync-keys.json');
const BACKUP_LIMIT = 12;

let mainWindow = null;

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

/* ---- Hudl key sync: global, non-blocking key listener ---- */
const DEFAULT_HUDL_KEYS = ['ArrowRight', 'ArrowLeft'];
let hudlKeys = DEFAULT_HUDL_KEYS.slice();
let uIOhook = null;
let UiohookKey = null;
let hookStarted = false;

async function loadHudlKeyConfig() {
  try {
    const raw = await fs.readFile(HUDL_CONFIG_FILE(), 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.keys) && parsed.keys.length) hudlKeys = parsed.keys;
  } catch (e) {
    // no config yet — write the default so it's easy to find and edit
    await ensureDir(app.getPath('userData'));
    await fs.writeFile(HUDL_CONFIG_FILE(), JSON.stringify({ keys: DEFAULT_HUDL_KEYS }, null, 2), 'utf8').catch(() => {});
  }
}

function keyNameFromCode(code) {
  const map = {
    [UiohookKey.ArrowRight]: 'ArrowRight',
    [UiohookKey.ArrowLeft]: 'ArrowLeft',
    [UiohookKey.ArrowUp]: 'ArrowUp',
    [UiohookKey.ArrowDown]: 'ArrowDown',
    [UiohookKey.Space]: 'Space',
    [UiohookKey.PageDown]: 'PageDown',
    [UiohookKey.PageUp]: 'PageUp',
  };
  return map[code] || null;
}

async function startHudlKeyHook() {
  try {
    ({ uIOhook, UiohookKey } = require('uiohook-napi'));
  } catch (e) {
    console.error('[snapcount] uiohook-napi not available — Hudl key sync disabled:', e.message);
    return;
  }
  if (process.platform === 'darwin') {
    // Proactively trigger the macOS Accessibility / Input Monitoring permission prompt.
    try { systemPreferences.isTrustedAccessibilityClient(true); } catch (e) {}
  }
  await loadHudlKeyConfig();
  // Hudl's own shortcuts use the SAME key for two different things depending
  // on how long it's held: a quick tap of Right/Left moves to the next/prev
  // play, while holding it scrubs fast forward/rewind. uiohook has no
  // built-in "is this a repeat" flag the way DOM KeyboardEvent does, so we
  // track press-start time ourselves and only relay on release, and only if
  // it was released quickly — otherwise every OS auto-repeat tick during a
  // held scrub would spuriously fire a "next play" signal.
  const TAP_MAX_MS = 450;
  const pressedAt = {};
  uIOhook.on('keydown', (e) => {
    const name = keyNameFromCode(e.keycode);
    if (!name || !hudlKeys.includes(name)) return;
    if (pressedAt[name] == null) pressedAt[name] = Date.now();
  });
  uIOhook.on('keyup', (e) => {
    const name = keyNameFromCode(e.keycode);
    if (!name || pressedAt[name] == null) return;
    const heldMs = Date.now() - pressedAt[name];
    delete pressedAt[name];
    if (heldMs > TAP_MAX_MS) return;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('hudl-nav-key', name);
    }
  });
  try {
    uIOhook.start();
    hookStarted = true;
  } catch (e) {
    console.error('[snapcount] Failed to start global key hook:', e.message);
  }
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
          label: 'Edit Hudl sync keys…',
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
