# Snap Count — Hudl Key Sync (browser extension)

A Manifest V3 Chrome/Edge extension. Watches for configured "next/prev play" keys while a Hudl tab is open, and relays them to a Snap Count tab in the same browser using the same message contract the Electron desktop app uses (`../desktop/`) — so the reaction logic lives in one place, in Snap Count itself.

## How it works

- `content-hudl.js` runs only on `hudl.com` pages. It tracks the full combination of keys held together during each press (not just one key — see "Programming a real Hudl remote" below) and, on release, checks it against your configured Next/Previous combination. Never calls `preventDefault`, so Hudl always gets the keys normally — this only observes. It also ignores anything held longer than `hudlTapMaxMs` (550ms by default), since Hudl uses the same keys for fast-forward/rewind when held.
- `background.js` is the service worker. It relays a matched signal to every other open tab, and relays calibration messages between the Hudl tab and the calibration page.
- `content-bridge.js` runs on the Snap Count tab (by default: `file://` pages and `http://localhost/*` — see below) and turns the relayed message into a `window.postMessage`, which is exactly what the bridge code already built into `SnapCount-Browser 07:16.html` is listening for.
- `popup.html`/`popup.js` let you set a single key manually for each direction, and show a live "receiving signal" indicator.
- **Status tag on the Hudl page.** `content-hudl.js` also draws a small always-visible tag in the top-right corner of hudl.com showing two things in plain words: **Connected / Not connected** (is Snap Count open and listening) and **Recording / Not recording**. It lives on the Hudl page itself because that's the only surface still visible when film is playing fullscreen — Chrome hides its own toolbar (and every extension icon) in fullscreen, and the Snap Count tab isn't on screen either. It's `pointer-events:none` and inside a shadow root, so it can't swallow a click meant for Hudl and can't be restyled by Hudl's CSS. It also moves itself inside whatever element goes fullscreen, and re-adds itself if Hudl's single-page navigation wipes it out. If Hudl sync is switched off inside Snap Count it says **Hudl sync off** rather than "Connected", since a remote press wouldn't do anything in that state.
  - The status is **pulled fresh on demand** (Hudl tab → service worker → Snap Count tab → back), never cached or timestamped. That's deliberate: a pushed heartbeat from the Snap Count tab would stop arriving exactly when it matters, because Chrome throttles timers in hidden tabs down to about once a minute, and that tab *is* hidden whenever film is fullscreen. Pulling also means this indicator can't inherit the stale-timestamp problem the popup's old status had.
- `calibrate.html`/`calibrate.js` — a dedicated tab (opened from the popup) that walks through pressing your actual remote once for Next and once for Previous, and learns exactly what it sends, single key or multi-key combination. It captures the press **on the calibrate page itself or on a Hudl tab** — whichever is focused when you press the button — so there's no required tab-switching dance. It's a separate tab rather than living in the popup because Chrome closes extension popups the instant you click into another tab. An armed capture on a Hudl tab auto-cancels after 30 seconds (or as soon as the other path captures first), so an abandoned calibration can never silently swallow a keystroke later.

## Programming a real Hudl remote

Reportedly, Hudl's own remote sends more than one key at once for its next/previous buttons — deliberately, to make cheap look-alike clickers not work as substitutes. Rather than guess at the combination, open the popup and click **Program my remote automatically**, then follow the two-step flow: click into your Hudl tab, press the button, come back. It works for a simple single-key clicker too, if that's what you have.

## Hosting Snap Count as a website

Coaches reach Snap Count at a web address. When you have a real domain, add it
in **three** places or the remote will quietly do nothing on the live site:

1. `manifest.json` -> `host_permissions`
2. `manifest.json` -> the `content_scripts` entry for `content-bridge.js`
3. `background.js` -> `SNAPCOUNT_SITE_MATCHES`

The `file://` permission was removed deliberately: coaches use the website or
the copy bundled here, so there is no reason to ask for access to everything on
their computer. If someone does still open a downloaded `SnapCount.html`, the
remote will not reach it — tell them to use the website instead.

## Installing it (what to tell a coach)

1. **Unzip the file, and put the folder somewhere it can stay.** Chrome loads
   the extension live from wherever this folder sits, so it can't be deleted or
   moved afterwards. Documents is a good spot; Downloads is a bad one.
2. Open Chrome and type **chrome://extensions** into the address bar. (It won't
   autocomplete like a normal web address — type it and press Enter.)
3. Switch on **Developer mode**, top right. It sounds technical; it only means
   "let me install something that didn't come from the Chrome store".
4. Click **Load unpacked**, then pick the folder named **extension** — the one
   *inside* the folder you unzipped, the one containing `manifest.json`. Picking
   the outer folder is the single most common mistake and Chrome's error message
   about it is not helpful.

That's the whole install. A **Getting started** page opens by itself and ticks
off each remaining step as it happens, so nobody has to guess whether something
worked. Everything else — turning the remote on, connecting Snap Count, reviving
film tabs that were already open — happens without being asked for.

## Once Snap Count is actually deployed somewhere

Right now the bridge only activates on `file://` pages and `localhost`, because that's all that exists today. Once the app is hosted at a real domain, add it to two places and reload the extension:

- `manifest.json` → `host_permissions` and the second `content_scripts` block's `matches`.

## Limitations, plainly

- Only works while Hudl is open as a tab in **this same browser**, with the extension installed. It does nothing if Hudl is a native app, or a different browser.
- Only relays to tabs that also have the bridge content script active (i.e. tabs matching the patterns above) — it does not affect or read data from any other open tab.
- Publishing this to the Chrome Web Store for real users means going through their review process; it isn't submitted anywhere yet, this is a local/unpacked build.

## What's verified vs. not

Actually loaded (not just reasoned about) in headless Chromium in this session, with a real domain mapped to a `*.hudl.com` hostname locally so genuine cross-tab messaging could be tested rather than assumed:
- ✅ `manifest.json` loads cleanly with no manifest errors; the service worker registers with a valid extension ID.
- ✅ Full calibration flow: captured a real two-key chord (`Control` + `Right Arrow`, dispatched as genuine `keydown`/`keyup` events) and a real single key, both correctly relayed from the Hudl tab through the background worker to the calibrate page and saved to `chrome.storage.sync`.
- ✅ Live matching against the saved patterns: a quick tap of the exact chord fires the signal; the same key without its chord partner does *not*; the exact chord held for 900ms (simulating a scrub) does *not*; a single-key "previous" still fires correctly.
- ✅ The relayed signal was confirmed to actually reach the Snap Count tab and drive its recording start/stop logic (mocked mic calls, since headless Chromium has no real microphone).
- ✅ The status tag's full state machine, driven against the **real** Snap Count app in a second tab: no Snap Count open → "Not connected"; app opened → "Connected"; recording started → "Recording"; stopped → back to "Not recording"; Hudl sync switched off → "Hudl sync off"; Snap Count tab closed → back to "Not connected". Also verified it renders `pointer-events:none` (can't steal a click from Hudl) and draws exactly one tag on a page containing an iframe.
- ⚠️ **Not verified here**: an actual hudl.com page's real DOM/event behavior (this sandbox has no access to a real Hudl account to test against — the domain mapping only proves the extension's targeting and messaging logic, not anything about Hudl's actual page), and the "Allow access to file URLs" flow, which needs a human clicking through `chrome://extensions`.
- ⚠️ **Not verified here, specific to the status tag**: real fullscreen behaviour on Hudl's own player. The tag re-parents itself into `document.fullscreenElement` when fullscreen changes, which is the standard way to stay visible, but if Hudl fullscreens a bare `<video>` element (which cannot host child elements) nothing can be drawn over it from the page — that would need checking against the real site.

## Opening Snap Count from inside the extension (recommended)

The popup's **Open Snap Count** button opens a copy of the app bundled in the
extension itself (`snapcount.html`). Use this if the extension can't reach
Snap Count, because it removes both of the ways that connection normally
breaks:

- Opening the app as a downloaded file (`file:///…`) does nothing unless
  **Allow access to file URLs** is switched on in `chrome://extensions` →
  Details. That toggle is off by default and easy to miss, and the failure is
  silent — everything just reads "Not connected".
- Serving it from `localhost` needs a web server. (`127.0.0.1` is also
  supported now; Chrome treats it as a different host from `localhost`, and
  it previously wasn't matched at all.)

An extension page needs neither. Note the bundled copy stores its data under
the extension's own origin, so it starts empty rather than showing data saved
by a `file://` or `localhost` copy — move it across with **Download season
backup** → **Upload season backup**.

`extension/snapcount.html` and `extension/snapcount-app.js` are generated —
edit `SnapCount-Browser 07:16.html` and run `node tools/build-extension-app.js`.
The script has to be split out of the HTML because Manifest V3 forbids inline
scripts on extension pages; leaving it inline renders the page but runs none
of its JavaScript. The test suite fails if the generated files drift.
