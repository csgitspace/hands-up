# Hands Up — Handoff for Claude Code

**Product name: Hands Up** (shown as "Hands Up" with the Roy-Hart logo lockup, "by Roy-Hart" in small type). Use it in the page titles, app header, card footer, repo name (`hands-up`), and the Apps Script project name.

A Plickers-style classroom response system built by Roy-Hart for Roy-Hart. Teachers build or import multiple-choice questions. Students hold up a printed QR card, rotated so the letter of their answer is on top. A camera scans the room and shows results live.

- **Owner:** Chris Schaus, Technology Integrator, Royalton-Hartland CSD (royhart.org)
- **Build target:** GitHub Pages front end plus an Apps Script backend (hybrid), with a gate to fall back to an all-Apps-Script build
- **Status:** Planning complete, ready to build. Start with Phase 0 (the spike). Do not build UI before the spike passes.

---

## 1. Goals and non-goals

**Goals**
1. A teacher can run a live multiple-choice check in under 60 seconds from "start session" to first question.
2. Students need no device, no login and no account.
3. The classroom panel shows anonymous, graphed results. The teacher's laptop shows who answered what. Panel and teacher views must never leak each other's data (see section 6).
4. Cards are generic (numbers 1–40), printed and laminated once, and reused across every class. Students are assigned to card numbers per class inside the app.
5. Works with up to 30 students per class on the hardware below.
6. Results export as CSV, plus a graphical report (teacher view and an admin overview).

**Non-goals for v1**
- No student-facing devices or apps
- No gradebook or Google Classroom integration (CSV only)
- No open-ended or free-response questions (A–D only; True/False uses A and B)
- No LTI, SSO beyond Google, or parent access

## 2. Real-world environment (decided)

| Item | Decision |
|---|---|
| Classroom display | Cleartouch interactive panel with a Windows PC module, Chrome |
| Teacher device | District laptop, Chrome |
| Camera | HoverCam document camera used as a webcam (USB/UVC), mounted on the panel. Exact model and resolution TBD; Phase 0 measures it |
| Alternate scanner | Teacher's phone (Chrome or Safari) on the school network, opened by link or join code |
| Max class size | 30 |
| Cards | Generic numbers 1–40, laminated (matte), reused across classes |
| Exports | CSV plus on-screen graphical reports |
| Domain | royhart.org Google Workspace |

Scanning may run on the panel PC, the teacher laptop, or a phone, and more than one scanner can be active in a session.

## 3. Architecture (hybrid, default)

```
 Teacher laptop (Chrome)         Panel PC module (Chrome)         Phone (optional)
 /control  (names, controls)     /scan + /present (anonymous)     /scan
        \                                |                         /
         \______ HTTPS (GitHub Pages: static HTML/JS/CSS) ________/
                                 |
                      fetch() JSON over HTTPS
                                 |
                  Apps Script web app (the API)
                  - verifies Google ID tokens (teachers)
                  - verifies session tokens (scan/present devices)
                  - live session state in CacheService
                  - durable data in Google Sheets
                  - roster read from the Roster Sync master Sheet
```

**Why hybrid:** `getUserMedia` (camera) is unreliable inside Apps Script's sandboxed iframe, and GitHub Pages is a normal HTTPS origin where it works. Pages also lets us cache the scanning library and WASM and avoids Apps Script's slow page loads.

**Path A (all Apps Script):** Phase 0 also tests whether the camera works inside an Apps Script HTML Service page. If it does, Chris may prefer the simpler all-Apps-Script build with domain-restricted access and `Session.getActiveUser()`. In that case phones would need a signed-in district Google account. Build the API behind a thin client module (`api.js`) so the transport can be swapped without touching the UI.

### Deployment note (differs from Chris's usual Apps Script pattern)
Chris's standard is Execute as Me, restricted to royhart.org. **That cannot work in the hybrid**, because cross-origin `fetch` from github.io cannot carry the Google login cookies a domain-restricted web app requires. Instead:
- Deploy as **Execute as: Me** (use a dedicated district service account, not a personal account, as the script owner) and **Who has access: Anyone**.
- Enforce access in code: every request must carry either a verified royhart.org Google ID token (teachers) or a valid session-scoped token (scan/present devices).
- Use Script Properties for configuration (OAuth client ID, allowed domain, spreadsheet IDs, admin emails) so values survive code re-pastes.

### Cross-origin technique
- Client: `fetch(API_URL, {method:'POST', redirect:'follow', headers:{'Content-Type':'text/plain;charset=utf-8'}, body: JSON.stringify(msg)})`. Using text/plain avoids a CORS preflight, which Apps Script cannot answer.
- Server: `doPost(e)` parses `e.postData.contents`, returns `ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON)`.
- Include a `version` and `requestId` in every message. Return `{ok:false, code, message}` for errors, never HTML error pages.

### Teacher authentication
- Google Identity Services on the Pages site produces an ID token.
- Apps Script verifies it via `https://oauth2.googleapis.com/tokeninfo?id_token=...` and checks `aud` equals our client ID, `exp` is in the future, and `hd` (or email domain) equals royhart.org.
- Cache verified tokens in CacheService (keyed by a hash of the token, about 5 minutes) so we do not make a UrlFetch call per request.
- Roles live in a `Config` sheet: `teacher` (default for any royhart.org staff, or a whitelist), `admin` (list of emails).

### Device tokens (no login on the panel or phone)
- When a session starts, the server creates a `scanToken` and a `presentToken` (random 128-bit, scoped to that session, expire at session end or 6 hours).
- The control screen shows "Open scanner" and "Open panel view" as buttons, links, and QR codes, and a short **join code** (4 letters). A `/join` page accepts the code, so a panel PC or phone needs no Google sign-in and no long URL typing.
- Scan tokens can only submit observations and read minimal state. Present tokens can only read anonymous counts and reveal state. Neither can read names, rosters or any other session.

## 4. Live session design

### Roles
- **/control** (teacher, authenticated): owns the session. Open/close question, reveal, next/previous, lock, quick question, end session. Sees names.
- **/scan** (device token): camera plus detection. Shows live video with overlay boxes, card numbers and detected letters. Sends observations to the server.
- **/present** (device token): panel display. Shows the question, the response count ("19 of 28"), and anonymous bar graphs after reveal.

### Observations, not answers
The scanner is deliberately simple. It reports **observations** only: `{card, answer, t, deviceId}` sent only when a card's stable answer changes. The server owns the session state machine and decides what counts, so any number of scanners can feed one session.

### Per-card stability rule (in the scanner)
A card's answer is accepted after the same decode appears in at least 2 consecutive reads (about 0.5 s or more). Once accepted, it persists even if the card leaves the frame. If the student rotates to another answer and that is stable, the last stable answer wins. This avoids flicker while a card is mid-rotation. Tune after Phase 0 measurements.

### Session state machine
`lobby -> question_open -> question_closed -> revealed -> (next question)` then `ended`.
- Observations are accepted only in `question_open` (plus a short grace window, about 1.5 s after close, for network lag, judged by observation timestamp).
- `reveal` is a separate step from `close` so the teacher can discuss before showing correct answers.
- **Quick Question:** ad hoc A–D poll, optional correct answer, not part of a saved set.

### Sync and storage (Apps Script)
- Live state per session in `CacheService.getScriptCache()` under `sess:<id>` (JSON, well under the 100 KB limit for 30 students). Use `LockService.getScriptLock()` with a short `waitLock` for read-modify-write.
- Every state change increments `version`. Clients call `poll({sessionId, sinceVersion})`, and the server returns `{unchanged:true}` (tiny) or the new state for that role.
- Poll cadence: about 2 s while a question is open, about 8 s otherwise, with exponential backoff on errors and a visible "reconnecting" indicator.
- Observations are batched client-side, at most one POST every 1–2 s, containing only changes.
- **Durability:** when a question closes, write its results to Sheets. Cache loss therefore costs at most the open question. On session end, flush everything and write the summary row.
- **Same-browser fast path:** if /scan and /present (or /control) are open in the same browser profile, use `BroadcastChannel` so they update instantly without waiting for a poll. The server remains the source of truth.
- **Swap-out criterion:** if the load test (section 11) misses its targets, move live state only to Firebase Realtime Database (free tier). Keep Apps Script for auth, data and reports. Hide this behind a `SyncTransport` interface (`poll/subscribe`, `submitObservations`, `command`) from day one.

### Concurrency budget
Apps Script allows about 30 simultaneous executions per script. A busy period could mean 10 classrooms, each with 1 scanner posting about every 1.5 s plus 2 views polling about every 2 s. Mitigations: tiny `unchanged` responses, adaptive intervals, same-browser fast path, and one coalesced poll per device. Load-test target: **8 simultaneous classrooms of 30 students, p95 observation-to-panel latency under 3 s, no errors** (see Phase 5).

## 5. Scanning engine

### Libraries
- Primary: **zxing-wasm** (multi-symbol QR reading with position data), vendored into the repo (do not depend on a CDN at runtime).
- Acceleration path: `BarcodeDetector` where available (feature-detect; fall back to WASM). Do not assume it exists on Windows desktop Chrome.
- Do **not** use jsQR. It decodes only one code per image.
- Run detection in a **Web Worker**. Keep the UI thread free. Adaptive frame rate based on measured decode time (the PC module's CPU is unknown).

### Capture
- `getUserMedia({video:{deviceId, width:{ideal:3840}, height:{ideal:2160}}})`, then read back the actual resolution and display it on screen (the camera may give less than requested).
- Camera picker, remembered in `localStorage` by `deviceId`. Prefer the HoverCam entry when present.
- Try camera controls via `track.getCapabilities()`: zoom, focus, exposure. Expose them if present.
- **Never mirror the frame sent to the decoder.** A mirrored preview is cosmetic only; a mirrored QR will not decode and would flip orientation.

### Resolution strategy
1. Pass 1: decode the full frame (with `tryHarder`, up to 40 symbols).
2. Pass 2 (if cards are missing): overlapping tile grid (for example 3x2) at native resolution.
3. Later optimization: remember each card's last location and re-scan small regions of interest around known cards more often than the whole frame.

### Orientation to answer
Each card has letters printed on its four edges: A on top, B right, C bottom, D left when the QR is upright. The student holds the card so the letter of their answer is on top. Reading the QR's rotation from its finder-pattern corners gives the answer. Expected mapping (rotation of the card clockwise from upright, **verify with a physical card in Phase 0**):

| Card rotated clockwise | Letter now on top | Answer |
|---|---|---|
| 0 degrees | A | A |
| 90 degrees | D | D |
| 180 degrees | C | C |
| 270 degrees | B | B |

Derive rotation from the symbol's corner positions (or the library's orientation field if it exposes one). Snap to the nearest 90 degrees and tolerate tilt up to about 25 degrees. Beyond that, report low confidence and ignore.

### The hard constraint: pixels per module
Version-1 QR codes are 21x21 modules. Reliable decoding usually needs roughly 3 or more pixels per module. Maximum distance is approximately:

`d_max = (H x w) / (21 x p x 2 x tan(FOV/2))`

where H is horizontal resolution in pixels, w is QR width in inches, p is pixels per module, and FOV is horizontal field of view. Assuming a 60 degree FOV and p = 3 (an optimistic ceiling; real cards held at angles reduce this by about 30%):

| Camera | QR 4 in (Standard) | QR 7 in (Large) |
|---|---|---|
| 1080p (1920 px) | about 8.8 ft | about 15.4 ft |
| 4K (3840 px) | about 17.6 ft | about 30.8 ft |

So a 1080p camera cannot cover a deep classroom with small cards. Phase 0 must measure the HoverCam's real resolution and FOV and the real max distance, then choose the card size. Fallbacks: Large cards, teacher walks the room with a phone as a second scanner, or a narrower lens position where a row of students is scanned at a time.

## 6. Privacy and safety rules (must hold)

1. **Card payloads are opaque:** like `RHQ-023`, never a name or student ID. The mapping from card number to student exists only server-side, per class.
2. **Present endpoints return anonymous counts only.** Never return names, card numbers tied to answers, or the correct answer before reveal. The correct answer is never sent to /scan or /present before the teacher reveals.
3. **Control screen privacy blur:** a toggle that blurs student names and per-student answers, for when the laptop is mirrored to the panel. Default on whenever a second display or screen share is suspected; otherwise a prominent toggle.
4. **No student PII in the Pages repo.** The repo is public. Keep only code and vendored libraries. All IDs, emails and data live in Script Properties and Sheets.
5. **Teachers see only their own classes** (and admins see aggregates). Enforce on the server, not just in the UI.
6. Teacher view displays first name plus last initial by default.
7. Data retention: sessions older than the configured retention (default: end of school year) can be archived or purged by an admin tool.

## 7. Data model (Google Sheets, in one spreadsheet owned by the service account)

Use header rows, a `schemaVersion` in `Config`, and batch `getValues`/`setValues` (never cell-by-cell).

- **Config:** key/value (allowed domain, OAuth client ID, admins, retention, card set IDs).
- **Teachers:** email, name, createdAt, lastLogin, role.
- **Classes:** classId, teacherEmail, name, period, schoolYear, source (`roster`|`manual`), sectionKey (from Roster Sync), archived.
- **ClassStudents:** classId, studentKey, displayName, lastInitial, cardNumber (1–40, unique within a class), active.
- **QuestionSets:** setId, ownerEmail, title, tags, createdAt, updatedAt, shared (`private`|`district`).
- **Questions:** questionId, setId, order, text, A, B, C, D, correct (A–D), imageFileId (optional), tag (optional standard / Portrait of a Graduate), notes.
- **Sessions:** sessionId, classId, setId, teacherEmail, startedAt, endedAt, status, joinCode, summaryJSON (compact per-question and per-student results).
- **Responses:** sessionId, questionId, cardNumber, studentKey, answer, correct (bool), firstSeenAt, finalAt.
- **Audit (optional):** timestamp, actor, action.

**Capacity warning:** Google Sheets caps a spreadsheet at 10 million cells. A year of heavy use (about 20 teachers x 5 sessions a week x 10 questions x 30 students) is on the order of a million rows. Plan for it: store `summaryJSON` in Sessions for reporting, keep `Responses` as the flat long table, and **roll Responses to a new spreadsheet each school year** (`Responses_2026-27` as its own file, ID in Config). Reports read summaryJSON first, and Responses only for CSV export and drill-down.

### Roster integration
- Read rosters from the **Roster Sync master Sheet** (nightly eSchoolData pull, owned by Chris; the sheet ID goes in Script Properties). **Inspect its actual columns first** and map section, teacher email, period and student fields. Do not guess.
- Teachers choose "Create class from my sections". Students come in sorted alphabetically and are auto-assigned card numbers 1..N. The teacher can reassign numbers by drag-and-drop or by seating chart.
- Manual fallback: paste or CSV a list of names. Support adding or removing a student mid-year without disturbing card numbers of others.
- The nightly roster refresh must never reshuffle card numbers. Match on `studentKey`.

## 8. Features by screen

1. **Home:** my classes, my question sets, "Start session", recent sessions.
2. **Class setup:** create from roster or paste; card number assignment; seating-chart view (optional); print a class card list (card number to student) for the teacher's own use.
3. **Question sets:** editor (A–D, mark correct, optional image, optional tag); duplicate; reorder; share with district (read-only copy for others).
4. **Import:** (a) paste text, using format `Question?` newline `A) ...` `B) ...` and `*` before the correct choice; (b) CSV upload; (c) Google Sheet or Google Form by link, requiring the teacher to share the file with the service account first (FormApp can read quiz choices and correct answers; Execute-as-Me means the script can only read what is shared with the owner account). Show a validation preview before saving.
   - Stretch: AI-assisted conversion of pasted notes or a worksheet into questions (needs an API key in Script Properties; decide later).
5. **Cards:** printable PDFs, generated client-side from vendored QR code and PDF libraries (no server rendering). See section 9.
6. **Live session:** Control, Scan and Present as in section 4. Control shows a grid ordered by card number with name, status chips (not seen, answered, then green/red after reveal), a "not yet answered" list, a response counter, and keyboard shortcuts (space = next step).
7. **Reports (teacher):** session summary (class % correct, per-question % correct and answer distribution), per-student grid (student x question), item analysis (most-missed questions, common wrong answer), trend over a class's sessions. Export: CSV (wide: student x question; long: raw responses).
8. **Admin overview:** usage by teacher, class and week (sessions run, questions asked, average participation), recent errors, and card-set health notes. Charts: use a vendored Chart.js (or similar).
9. **Scanner diagnostics:** the test-scan screen with resolution, FPS, detected-card count, and a per-card list for checking the camera setup before class.

## 9. Card design spec

- Payload: short and opaque, for example `RHQ-023`, format-versioned. QR version 1 or 2, error correction Q (spike decides), at least a 4-module white quiet zone.
- Letters **A (top), B (right), C (bottom), D (left)** printed large and high-contrast on each edge, with a thin line or arrow so the student can tell which edge is "up" when holding.
- Card number printed large in a corner, readable but small enough not to compete with the QR. Also printed on the back so students can find their own.
- Two sizes: **Standard** (QR at least 4 in, two cards per US Letter sheet) and **Large** (QR at least 7 in, one per sheet). Selectable at print time; the spike decides the default.
- 40 cards per set, with cut guides and crop marks. Print the full set on white matte stock.
- **Matte lamination only.** Glossy lamination causes glare that breaks decoding.
- Colorblind-safe: letters and shapes carry the meaning, not color.
- Provide a "reprint one card" option so a lost or damaged card can be replaced.
- "Hands Up" wordmark and a small "Roy-Hart" mark on the border or back, never touching the QR quiet zone.

## 10. Branding and UI

- Colors: purple `#63419A`, dark `#4A2F78`, lavender `#AC9AC9`, tint `#F3F0F8`, grey `#636263`
- Rounded cards (about 14 px radius), soft purple-tinted shadows, uppercase letter-spaced eyebrow labels, pill buttons, generous whitespace, subtle hover lifts, system sans-serif font stack
- Logo: `https://files.smartsites.parentsquare.com/4898/img_pd_102121_mxvilf.png`
- The **panel view** must be legible from the back of a classroom: very large type, high contrast, no small UI, and no chrome or scrollbars. Use fixed 16:9 scaling.
- Results charts: animated bars, answer letters on bars, count and percent labels, correct answer highlighted only after reveal.
- Large touch targets everywhere: the Cleartouch panel is touch-driven.
- For printed PDFs of reports, Chris's house style is a purple cover band, numbered step circles, tip callouts and purple table headers (WeasyPrint-style if generated server-side).

## 11. Build phases and acceptance criteria

### Phase 0 — Feasibility spike (do this first; timebox about 1 day)
Build the smallest possible scanner page and test with printed cards:
1. Camera in an Apps Script HTML Service page: works or blocked? (Decides Path A vs hybrid.)
2. Camera on GitHub Pages in Chrome on the Windows PC module with the HoverCam: resolution actually delivered, FOV, zoom/focus controls.
3. zxing-wasm multi-QR read: 30 cards in one frame at 10, 15, 20 and 25 ft, for both card sizes. Record detection rate and time per frame in a table.
4. Orientation mapping verified against a physical card (fill in the table in section 5).
5. Phone (iPhone and Android) camera on the Pages URL over the school Wi-Fi.
6. Decode time on the PC module (CPU load, FPS).
7. One Apps Script round-trip from Pages (CORS, redirect, JSON) and measured latency.

**Exit criteria:** at least 95% of cards correctly read (card and answer) at the farthest seat in a real room within 2 seconds of being held up, or a documented card size and camera position that achieves it. Write results to `docs/spike-results.md` and recommend the final card size and architecture. Stop and report before Phase 1 if this fails.

### Phase 1 — Core session loop
Auth, classes, question sets (manual entry), sessions, scanner, control, present, token pairing, and join code. **Done when** a real teacher can run a 10-question session with a real class end to end.

### Phase 2 — Cards and rosters
Card PDF generator (both sizes), roster import from the master Sheet, card number assignment UI, reprint-one-card.

### Phase 3 — Import and reports
Paste/CSV/Sheet/Form import with preview; session reports, CSV export, and the admin overview.

### Phase 4 — Hardening
Reconnect and offline-tolerant scanner queue, privacy blur, quick question, lock/reopen question, error screens, and accessibility pass.

### Phase 5 — Load test and pilot
Simulate 8 concurrent classrooms of 30 (scripted clients posting observations and polling). **Targets:** p95 observation-to-panel under 3 s and zero errors. If missed, apply the Firebase swap for live state. Then run the pilot (section 12).

## 12. Rollout plan (practical)

1. **Pilot:** 2–3 teachers with different room layouts, for 2 weeks. Chris observes at least one session per room.
2. **Print once:** one master set of 40 cards printed on matte stock and laminated per pilot room; spare sets for the building.
3. **Classroom setup checklist** (one-page quick reference): camera mounted high and centered; cards held at chest height, flat to the camera; avoid window glare behind students; matte-laminated cards only; test-scan before the bell; seat students by card number for the first week.
4. **Teacher quick start sheet** (one page, with screenshots): log in, create class, pick or import a set, start session, run a question, reveal, and read the report.
5. **Training:** a 10-minute demo in a staff meeting, then office hours. Include an invite to Chris's app-building course in the staff announcement.
6. **Student routine:** a 2-minute "card practice" activity on day one (hold up your card for A, B, C, D, and practice raising and lowering).
7. **Support playbook:** short troubleshooting list (card not seen, glare, wrong camera selected, panel PC can't reach the site, reconnecting banner).

## 13. Repo and engineering guidance

- Repo layout: `/` (Pages site), `/src` (ES modules), `/vendor` (zxing-wasm, QR generator, PDF library, Chart.js), `/apps-script` (the `.gs` files and `appsscript.json`), `/docs` (this handoff, spike results, teacher quick start).
- Keep the front end **no-build** (plain ES modules) unless a build step clearly pays for itself. If one is added, use Vite and a GitHub Actions deploy.
- Pin and vendor all third-party libraries. Pages must work if a CDN is down.
- Apps Script: keep an `api.gs` router (`action` to handler), a `auth.gs`, a `session.gs` (cache and lock logic), a `data.gs` (Sheets I/O with batch ops) and a `roster.gs`. Add `clasp` for deployment if Chris wants it.
- Version the API (`apiVersion` in every request). The client shows "please refresh" if versions mismatch.
- Log errors to an `Errors` sheet (sampled) for the admin overview.
- Tests: pure-function unit tests for orientation math, stability rule, and the session state machine; a scripted load-test client for Phase 5.
- Accessibility: keyboard operable control screen, visible focus, and alt text for question images.

## 14. Open items for Chris (answer when convenient)

1. Exact HoverCam model(s), and whether any teachers have a different camera.
2. Which Google account should own the script and spreadsheets (a dedicated district service account is recommended).
3. The Roster Sync master Sheet ID, and whether it has teacher email and section or period for each student.
4. The Google OAuth client ID (from the "royhart district integrations" Google Cloud project) for sign-in, and the allowed GitHub Pages URL as an authorized origin.
5. Who counts as an admin for the overview report.
6. Whether question sets should be shareable district-wide in v1, or private only.
7. Data retention preference (default proposed: purge response detail at the end of the school year, keep summaries).
