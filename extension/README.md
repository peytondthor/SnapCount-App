# Snap Count — Hudl Key Sync (browser extension)

A Manifest V3 Chrome/Edge extension. Watches for configured "next/prev play" keys while a Hudl tab is open, and relays them to a Snap Count tab in the same browser using the same message contract the Electron desktop app uses (`../desktop/`) — so the reaction logic lives in one place, in Snap Count itself.

## How it works

- `content-hudl.js` runs only on `hudl.com` pages. It listens for keydown events (never calling `preventDefault`, so Hudl always gets the key normally) and messages the background worker when a watched key is pressed.
- `background.js` is the service worker. It relays that message to every other open tab.
- `content-bridge.js` runs on the Snap Count tab (by default: `file://` pages and `http://localhost/*` — see below) and turns the relayed message into a `window.postMessage`, which is exactly what the bridge code already built into `SnapCount-Browser 07:16.html` is listening for.
- `popup.html`/`popup.js` let you pick which keys count, and show a live "receiving signal" indicator.

## Loading it (unpacked, for development/testing)

1. Go to `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this `extension/` folder.
4. Click **Details** on the extension card, and turn on **Allow access to file URLs** — Chrome requires this per-extension, it can't be set from the manifest. This step is what lets `content-bridge.js` run when Snap Count is opened as a local file rather than a hosted page.

## Once Snap Count is actually deployed somewhere

Right now the bridge only activates on `file://` pages and `localhost`, because that's all that exists today. Once the app is hosted at a real domain, add it to two places and reload the extension:

- `manifest.json` → `host_permissions` and the second `content_scripts` block's `matches`.

## Limitations, plainly

- Only works while Hudl is open as a tab in **this same browser**, with the extension installed. It does nothing if Hudl is a native app, or a different browser.
- Only relays to tabs that also have the bridge content script active (i.e. tabs matching the patterns above) — it does not affect or read data from any other open tab.
- Publishing this to the Chrome Web Store for real users means going through their review process; it isn't submitted anywhere yet, this is a local/unpacked build.

## What's verified vs. not

- ✅ `manifest.json` loads cleanly in headless Chromium with no manifest errors (verified in this session).
- ✅ Message-passing shape (`content-hudl.js` → `background.js` → `content-bridge.js` → `postMessage`) matches what Snap Count's own bridge code expects — same contract already verified end-to-end in the main app.
- ⚠️ **Not verified here**: real keydown capture on an actual hudl.com page (this sandbox has no access to a real Hudl account/session to test against), and the "Allow access to file URLs" flow, which needs a human clicking through `chrome://extensions`.
