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

Defaults are a quick tap of the **Right/Left arrow keys**, which matches Hudl's own documented shortcuts. If you're using a real Hudl remote (or any dedicated clicker), it may send more than one key at once for each button — some remotes are deliberately built that way to prevent cheap look-alike clickers from working as substitutes. Rather than guessing, use **Snap Count → Program Hudl remote…** from the menu: it opens a small window that asks you to press Next, then Previous, on your actual remote, and learns exactly what keys it sent — a single key or a whole combination. Runs system-wide, so you don't need to click into any particular window first; just press the button.

For manual editing instead, **Snap Count → Edit Hudl sync keys file…** opens `hudl-sync-keys.json` directly. Its shape is `{"next": ["ArrowRight"], "previous": ["ArrowLeft"], "tapMaxMs": 550}` — `next`/`previous` are arrays of simultaneously-held keys (one entry for a single key, more for a chord), and `tapMaxMs` is how long a press can last before it's treated as a hold (scrub) instead of a tap. Restart the app after editing by hand.

## Turning it on inside the app

The key hook runs the moment the app launches, but Snap Count only *reacts* to it once you turn on **Hudl key sync** in Snap Count's own Settings (gear icon → Hudl key sync). That toggle is shared with the plain browser version — it's just inert there without this app or the browser extension running underneath it.

## What's verified vs. not

Built and reasoned through carefully, but only partially testable outside a real desktop session:
- ✅ App boots, loads the Snap Count page, and the save/backup/export IPC calls work (verified headlessly).
- ✅ The postMessage bridge contract itself is verified against the app's listener.
- ✅ The chord-matching and tap-vs-hold algorithm in `main.js` (`onHudlKeyDown`/`onHudlKeyUp`) is line-for-line the same logic already fully verified end-to-end on the browser extension side (real chord capture, exact-combination matching, scrub-hold rejection) — same code shape, just driven by `uiohook-napi` events instead of DOM `KeyboardEvent`s. The `uiohook-napi` key-code constants (`UiohookKey.ArrowRight` etc.) it depends on were independently confirmed to match what the code expects.
- ⚠️ **Not verified here**: an actual Electron window launching (this sandbox's network policy blocks GitHub release downloads, which is where Electron's own binary comes from — Electron itself couldn't be installed), a real global keypress being picked up while a real Hudl tab has focus, the calibration window's capture flow end-to-end, and the macOS permission-prompt flow. Those need a human on an actual Mac/Windows machine.

## Packaging a real installer

`npm run dist` uses `electron-builder` with a bare-bones config in `package.json`. As shipped, output is **unsigned** — macOS Gatekeeper and Windows SmartScreen will both flag it. Getting a "no scary warning" install experience needs an Apple Developer account ($99/yr, for notarization) and a Windows code-signing certificate, neither of which is set up here.
