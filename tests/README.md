# SnapCount test harness

Run everything:

```
node tests/run.js
```

That syntax-checks every `.js` file in `tests/`, `extension/`, and `desktop/`, then runs two headless-browser suites against the real app file (no mocks of the app itself):

- **`test-app.js`** — the locked-functionality regression a solo coach depends on: view switching (Swipe | Grid | Stats, including swipe-exit returning to the chosen view), full-screen swipe with next/prev, O/D/K multi-select filtering, the per-game add-column bar, auto-fill on recording stop, the tag manager with live-updating dropdowns, voice commands ("add [tag] to [column]"), the cover + following-word rule, and single-select duplicate-tag review.
- **`test-sync.js`** — the two-coach live sync scenario using two fully isolated browser profiles and a local fake Firebase server (`fake-rtdb.js`, which emulates the exact REST + SSE dialect the sync engine speaks): Coach A seeds the team, Coach B joins fresh and receives the whole game, a voice tag from A appears on B's screen, a fix from B reaches A **without moving A's cursor, stealing focus, or showing any popup**, then the "Wi-Fi" is killed — B shows a plain reconnect status, keeps working, queues the edit, and everything catches up automatically when the connection returns.

Environment knobs:
- `CHROMIUM_PATH` — browser binary (defaults to `/opt/pw-browsers/chromium`).
- `PLAYWRIGHT_PATH` — where to `require` Playwright from if it isn't resolvable normally.

A note on escaping: test code lives in real `.js` files precisely so regex literals (`/cover/i`, `/\.json$/`…) are written once, verbatim — the double-backslash mangling that bites inline `node -e "..."` shell strings can't happen here.
