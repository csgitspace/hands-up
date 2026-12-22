# Hands Up

**by Roy-Hart.** A card-based classroom response system for Royalton-Hartland CSD. Students hold up a printed card turned so their answer (A–D) is on top. A camera reads the room, and the teacher sees results live. Students need no device and no login.

**Status: Phase 0 (feasibility spike), now testing a handheld iPad sweep scanner.** See [docs/Hands-Up-Handoff.md](docs/Hands-Up-Handoff.md) for the full plan, [docs/decisions.md](docs/decisions.md) for decisions since, [docs/spike-test-plan.md](docs/spike-test-plan.md) for the classroom tests, and [docs/spike-results.md](docs/spike-results.md) for findings.

Live site: https://csgitspace.github.io/hands-up/

## Architecture

- **Front end:** static HTML and plain ES modules on GitHub Pages. No build step. All third-party code is vendored in `/vendor`, so the site works without a CDN.
- **Back end:** an Apps Script web app (`/apps-script`), executing as the district service account with access set to Anyone. Access control is enforced in code. Calls are `POST` with `Content-Type: text/plain` to avoid a CORS preflight. See [src/api.js](src/api.js).
- **Scanning:** zxing-wasm in a Web Worker. Card orientation (from the QR's corner points) gives the answer. See [src/scan/](src/scan/).

This repo is public. **Never commit student data, spreadsheet IDs or emails.** Those live in the Apps Script project's Script Properties and Sheets.

## Layout

```
index.html            landing page (Phase 0: links to the spike tools)
spike/                Phase 0 tools: test cards, iPad check, iPad sweep scanner, diagnostics, API round trip
sw.js                 service worker (network-first; lets the iPad scanner open offline)
src/device-info.js    ES5 device/iPadOS check shared by the iPad pages
src/scan/             camera, decoder worker, orientation math, stability rule, card payloads
src/cards/            card artwork (SVG, printed at 100%)
src/api.js            Apps Script client
src/config.js         public config (API URL)
vendor/               zxing-wasm 3.1.9 (reader), qrcode-generator 2.0.4
apps-script/          Apps Script source (pushed with clasp)
tests/                node:test unit tests, including a real-decoder orientation test
docs/                 handoff, test plan, results
```

## Develop

```sh
npm test          # unit tests (Node 20+); no dependencies to install
npm run serve     # local static server at http://localhost:8080
```

Camera pages need HTTPS or `localhost`.

## Deploy

**Front end:** push to `main`. GitHub Pages serves the repo root.

**Apps Script:** `.clasp.json` is gitignored. Recreate it once with:

```sh
clasp clone <scriptId> --rootDir apps-script   # then restore apps-script/appsscript.json from git
```

Then:

```sh
clasp push --force
clasp create-version "what changed"
clasp update-deployment <deploymentId> -V <version>   # keeps the /exec URL in src/config.js stable
```
