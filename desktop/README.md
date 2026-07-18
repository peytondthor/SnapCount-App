# Snap Count Desktop

A thin Electron wrapper around the Snap Count web app (`../SnapCount-Browser 07:16.html`, loaded directly — there's no separate copy of the app to keep in sync). It adds two things the browser version can't do on its own:

1. **Auto-save straight to disk** — a real data folder instead of browser storage, plus timestamped backups and a native "Save CSV" dialog.
2. **Hudl key sync** — watches for the next/prev keys you press *while Hudl has focus* and uses them to start/stop recording in Snap Count automatically. This is the part that needs a real OS-level permission grant (see below) and can't be tested in a sandboxed CI environment — it needs a human pressing a real key on a real machine.

## Running it

```
cd desktop
npm install
npm start
```

## First launch on macOS

The very first time the app starts, macOS will show a system permission prompt for **Accessibility** (sometimes labeled **Input Monitoring**) access. This is Apple's own security gate for any app that wants to observe keystrokes system-wide — there's no way around showing it, and that's intentional on Apple's part. If you miss it or deny it, go to **System Settings → Privacy & Security → Accessibility** and enable Snap Count manually, then restart the app.

On Windows there's no equivalent permission dialog — the global key hook should just work, though an unsigned build may get a SmartScreen warning on first run.

## Configuring which keys count as "next/prev"

Hudl's own keyboard shortcuts can vary by which Hudl product/view you're in. Defaults are the **Right/Left arrow keys**. To change them, use the **Snap Count → Edit Hudl sync keys…** menu item, which opens `hudl-sync-keys.json` in your file manager. Edit the `keys` array (valid values right now: `ArrowRight`, `ArrowLeft`, `ArrowUp`, `ArrowDown`, `Space`, `PageUp`, `PageDown`) and restart the app.

## Turning it on inside the app

The key hook runs the moment the app launches, but Snap Count only *reacts* to it once you turn on **Hudl key sync** in Snap Count's own Settings (gear icon → Hudl key sync). That toggle is shared with the plain browser version — it's just inert there without this app or the browser extension running underneath it.

## What's verified vs. not

Built and reasoned through carefully, but only partially testable outside a real desktop session:
- ✅ App boots, loads the Snap Count page, and the save/backup/export IPC calls work (verified headlessly).
- ✅ The postMessage bridge contract itself is verified against the app's listener (see the main repo's test notes).
- ⚠️ **Not verified here**: the actual global key hook picking up a real keypress while a real Hudl tab has real focus, and the macOS permission-prompt flow. That needs to be confirmed by hand on an actual Mac and Windows machine — this sandbox has no real desktop session or physical keyboard to test against.

## Packaging a real installer

`npm run dist` uses `electron-builder` with a bare-bones config in `package.json`. As shipped, output is **unsigned** — macOS Gatekeeper and Windows SmartScreen will both flag it. Getting a "no scary warning" install experience needs an Apple Developer account ($99/yr, for notarization) and a Windows code-signing certificate, neither of which is set up here.
