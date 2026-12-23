# Hands Up

**by Roy-Hart.** A card-based classroom response system for Royalton-Hartland CSD. Students hold up a printed card turned so their answer (A–D) is on top. The teacher sweeps the room with an iPad, and results show up live. Students need no device and no login.

**Status: Phases 1-4 built (session loop, cards, imports and reports, hardening). Next: Phase 5, load test and pilot.**
- Plan: [docs/Hands-Up-Handoff.md](docs/Hands-Up-Handoff.md)
- Decisions since the plan: [docs/decisions.md](docs/decisions.md)
- Setup and deployment: [docs/setup.md](docs/setup.md)
- Phase 0 findings: [docs/spike-results.md](docs/spike-results.md)

Live site: https://csgitspace.github.io/hands-up/

## Architecture

- **Front end:** static HTML and plain ES modules on GitHub Pages. No build step. All third-party code is vendored in `/vendor`, so the site works without a CDN. The one exception is Google sign-in, which must load from Google.
- **Back end:** an Apps Script web app (`/apps-script`), executing as the district service account with access set to Anyone. Access control is enforced in code:
  - **Teachers:** a Google ID token, checked against the domain and the Roster Sync Staff tab, exchanged for a 6-hour teacher token.
  - **Scanners and panels:** session-scoped device tokens from a join code.

  Calls are `POST` with `Content-Type: text/plain` to avoid a CORS preflight. See [src/api.js](src/api.js).
- **Live sessions:** state in CacheService under the script lock. Clients poll by version, and a BroadcastChannel makes same-browser windows instant. Finished questions are written to Sheets. See [apps-script/session.gs](apps-script/session.gs).
- **Scanning:** zxing-wasm in a Web Worker. Card orientation (from the QR's corner points) gives the answer. See [src/scan/](src/scan/).

This repo is public. **Never commit student data, spreadsheet IDs or emails.** Those live in the Apps Script project's Script Properties and Sheets.

## Layout

```
index.html            teacher app: sign in, classes, question sets, start a session
control.html          teacher control screen for a live session (names, answers, privacy mode)
present.html          classroom panel view (anonymous counts; results after reveal)
scan.html             scanner + remote for the iPad (installable; joins by code or QR)
join.html             join-code landing page (QR links open here)
cards.html            card printer: full set or reprints, optional backs (no sign-in; cards carry no student data)
src/app/              teacher app views, including reports (report-view), admin overview, charts and CSV export
src/live/             control, present and scanner pages; SessionSync polling; join QR codes
src/ui/               shared styles, help topics (help.js) and plain-language error screens (errors.js)
src/scan/             camera, decoder worker, orientation math, stability rule, card payloads, overlay
src/sets/parse.js     paste-in question format
src/cards/            card artwork (fronts and backs, SVG printed at 100%) and print-sheet layout
src/api.js, auth.js   Apps Script client and teacher sign-in
src/config.js         public config (API URL, Google client ID)
apps-script/          Apps Script source, pushed with clasp (api, auth, classes, sets, session, data, roster, import, reports, admin, setup)
tools/dev-server.mjs  local server: the site plus the real .gs code on fake data
tools/gas/            Apps Script stand-ins for Node (tests and dev server)
spike/                Phase 0 tools: test cards, iPad check, sweep trials, diagnostics, API round trip
sw.js                 service worker (network-first; scanners open offline)
vendor/               zxing-wasm 3.1.9 (reader), qrcode-generator 2.0.4
tests/                node:test: scanning math, real-decoder orientation, parser, backend (via tools/gas)
docs/                 handoff, decisions, setup, Phase 0 test plan and results
```

## Develop

```sh
npm run dev    # http://localhost:8080 with fake district data and the real Apps Script code
npm test       # all tests (Node 20+); nothing to install
```

Camera pages need HTTPS or `localhost`.

## Deploy

See [docs/setup.md](docs/setup.md). In short:
- **Front end:** push to `main`.
- **API:** `clasp push --force`, then `clasp create-version`, then `clasp update-deployment <id> -V <n>`.

`.clasp.json` and `apps-script/local-setup.gs` are gitignored. To recreate the clasp binding: `clasp clone <scriptId> --rootDir apps-script`, then restore `apps-script/appsscript.json` from git.
