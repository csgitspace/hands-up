# Hands Up: decision log

Decisions made after the [handoff](Hands-Up-Handoff.md). Where they conflict, these override the handoff.

| Date | Decision | Why |
|---|---|---|
| 2026-12-21 | Script and spreadsheets are owned by the district's generic service account, not a personal account. | Survives staff changes (handoff §14.2). |
| 2026-12-21 | **Teacher sign-in:** only emails in Roster Sync's Staff tab, plus a manual allow-list in Config. | Students may share the royhart.org domain, so "any royhart.org account" would let students into teacher screens. |
| 2026-12-21 | **Question sets:** private by default; a teacher can publish a read-only copy to the district for others to duplicate. | Handoff §14.6. |
| 2026-12-21 | **Retention:** purge per-student response detail at the end of each school year; keep session summaries. | Handoff §14.7. Keeps trend reports, limits stored student data. |
| 2026-12-21 | Roster source: the Roster Sync master Sheet's **Roster** tab (StudentID, names, ClassCode, Period, TeacherEmail(s), ClassID). | Already synced nightly; the ID lives in Script Properties, not this repo. |
| 2026-12-22 | **Hybrid architecture confirmed.** | The camera is blocked inside Apps Script pages (no `camera` in Google's sandbox iframe policy). Verified in Chrome and on the classroom panel. |
| 2026-12-22 | **Primary scanner: a dedicated iPad swept around the room**, installed as a Home Screen web app. A fixed camera (HoverCam) stays optional as a second scanner. | The HoverCam read cards very well, but a fixed view can't cover a whole class. |
| 2026-12-22 | **iPad role: scanner + remote.** It sweeps, and can Close / Reveal / Next using its session device token. It never shows student names and needs no Google sign-in. | The teacher shouldn't have to walk back to the laptop. Shared iPads stay free of names. |
| 2026-12-22 | **The iPad overlay shows card number + answer letter.** | Chris accepted that students next to the teacher can see answers on the iPad. The panel still shows only anonymous counts. |
| 2026-12-22 | Next step: an iPad sweep spike before Phase 1. | Prove the older iPads keep up before Phase 1 depends on them. |
| 2026-12-22 | The oldest dedicated iPad ran the sweep scanner well. **No iPadOS compatibility build is needed.** | Chris's test, after an iPhone test also went well. |
| 2026-12-22 | **Large cards (1 per Letter sheet) are the default.** Standard is untested and stays an option. | Large worked in Chris's sweep test. |
| 2026-12-22 | Class creation from the Roster Sync sheet moves into Phase 1 (from Phase 2). | Testing with a real class shouldn't mean typing 30 names. |
| 2026-12-22 | A letter the question doesn't offer (C or D on a True/False question) is **ignored**, so the student shows as "not yet answered". | A card held the wrong way should be visible to the teacher, not quietly counted. |
| 2026-12-22 | Teachers get a 6-hour Hands Up token after one Google sign-in check. Scanners check in every 10 s. The panel polls every 3 s between questions (2 s while one is open). | A class period never outlives sign-in; the teacher sees the iPad connect; the panel keeps up when the question changes. |
| 2026-12-23 | **A teacher's sections come from class IDs** (Staff-tab IDs → teacher rows in Enrollments → ClassIDs → students on the Roster tab), not the Roster tab's TeacherEmail(s) column. | That column is blank on every row of the real roster sheet. Chris asked to match by class ID. |
| 2026-12-23 | **Phase 2 cards print from the browser** (`cards.html`): Large by default, any card numbers (a full set or a reprint), optional backs for two-sided printing ("flip on long edge"). Print to PDF for the copy room. | Already proven to print at exact size, and no PDF library to vendor. |
| 2026-12-23 | **Card backs** show the card number large and the A–D letters on the same physical edges as the front (so B and D swap sides as seen from behind). | The student holding the card sees their answer on top, and finds their own card by number. |
| 2026-12-23 | **Card numbers are changed by click-to-swap** (or by typing a number) on the class page. No seating chart for now. | Covers the usual case and works on touch screens. The seating chart is optional in the handoff; add it if teachers ask. |
