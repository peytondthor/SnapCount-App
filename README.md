# Snap Count

Voice film tagging for football coaches — tag every play by talking, in your program's own language, then export straight back into Hudl.

## What's in this repo

- **`SnapCount-Browser 07:16.html`** — the app itself. A single self-contained file: open it in any browser and it runs fully offline, autosaving to browser storage. This is the one source of truth for the app's UI and logic — both wrappers below load it directly rather than keeping their own copy.
- **`desktop/`** — an Electron desktop companion. Adds real disk auto-save/backups and **Hudl key sync**: watches your keyboard globally (without blocking Hudl from also getting the key) so pressing Hudl's own next/prev key automatically starts/stops Snap Count's recording. See `desktop/README.md`.
- **`extension/`** — a browser extension that does the same Hudl key sync, but by watching keystrokes on the Hudl tab itself and relaying them to a Snap Count tab in the same browser, instead of a system-wide hook. Lighter to install, but only works when Hudl is open as a tab (not a native app) in a browser with the extension installed. See `extension/README.md`.

## Which one should a coach use?

- Just want to use Snap Count in a browser, no Hudl-key automation? Open the HTML file. Nothing else to install.
- Want hands-off recording synced to Hudl's own next/prev key, and don't mind installing a small desktop app? Use `desktop/`.
- Want the same syncing without a desktop install, and always watch Hudl through a Chrome/Edge tab? Use `extension/`.

Both wrappers talk to the app through the same small bridge already built into the HTML file (Settings → **Hudl key sync**) — turning that on is what makes either wrapper's key-relay actually do something. It's inert with neither installed.
