# Hands Up: Phase 0 spike results

Status: **bench results in; classroom results pending.** Fill in the classroom sections from [spike-test-plan.md](spike-test-plan.md).

## Summary so far

| # | Question | Result |
|---|---|---|
| 1 | Camera inside an Apps Script HTML Service page? | **Blocked.** The hybrid architecture is confirmed (details below). |
| 2 | HoverCam on the PC module: resolution, FOV, controls | Pending (classroom) |
| 3 | 30 cards at 10/15/20/25 ft, both sizes | Bench pass; classroom pending |
| 4 | Orientation → answer mapping | **Verified against the real decoder**; physical card check pending |
| 5 | iPhone and Android on school Wi-Fi | Pending |
| 6 | Decode load on the PC module | Pending (bench: ~22 ms per 1080p frame on a district laptop) |
| 7 | Pages → Apps Script round trip | **Works** from the live site (CORS, redirect, JSON). Median 0.67–0.83 s, 0 errors |

## 1. Camera inside Apps Script (Path A): blocked

Apps Script serves HTML Service pages inside Google's sandbox iframe. That iframe's `allow="…"` attribute grants geolocation, clipboard, fullscreen, MIDI and a few other features, but **not `camera`**. Chrome therefore blocks `getUserMedia` at the Permissions Policy level. Tested 2026-12-21 against the deployed `?page=camera` page in Chrome 159 with permission prompts auto-approved:

```
origin: https://n-…-script.googleusercontent.com
permissionsPolicyAllowsCamera: false
error: NotAllowedError (Permission denied)
```

No user setting or Workspace admin setting can override a parent frame's Permissions Policy. **Decision: hybrid (GitHub Pages front end + Apps Script API).** Confirm with a screenshot from the panel PC (test plan step 8).

## 3–4. Bench results (synthetic cards)

These are automated checks, so they give upper bounds, not classroom numbers.

- **Orientation mapping**, using the real zxing-wasm 3.1.9 decoder on rendered cards: 0° → A, 90° → D, 180° → C, 270° → B. Tilts up to 25° snap correctly, and 35° is rejected as untrustworthy. This matches the handoff's expected table. Covered by `tests/zxing.test.js`.
- **Mirrored cameras:** zxing *does* decode mirrored QR codes, but it reports their corners transposed. The decoder worker normalizes this (`src/scan/zxing-result.js`), so a mirrored camera still gives correct answers, and the diagnostics page warns about it.
- **Multi-card decode:** 30 cards in one 1080p frame, in headless Chrome with a fake camera on a district laptop. 30/30 read, 100% correct within 2 s, ~22 ms per frame, ~14 decodes/s (capped at 15).
- **Module-size floor:** perfectly sharp synthetic cards decode down to 1.6 px/module. Real cameras add blur, noise, perspective and motion, so expect to need about 3 px/module. The classroom trials measure the real floor (the **px/mod** column).

## Card size: the handoff's sizes don't fit on paper

A card needs, from the outside in: printer margin, the A–D letter band, a 4-module white quiet zone, then the 21×21 QR. The largest QR that fits:

| Card | QR symbol | Module | Max distance, 1080p | Max distance, 4K |
|---|---|---|---|---|
| Standard, 2 per Letter (5.0 in card) | 2.90 in | 3.5 mm | ≈ 6.4 ft | ≈ 12.7 ft |
| Large, 1 per Letter (8.0 in card) | 4.92 in | 6.0 mm | ≈ 10.8 ft | ≈ 21.7 ft |
| Tabloid, 1 per 11×17 (10.5 in card) | 6.59 in | 8.0 mm | ≈ 14.5 ft | ≈ 29.0 ft |

Distances use the handoff formula (60° FOV, 3 px/module). Cards held at an angle do about 30% worse. The handoff's "4 in Standard / 7 in Large" assumed QR sizes that can't fit with a spec quiet zone.

**What this means:** the camera's real resolution decides almost everything. If the HoverCam delivers 4K, Large cards should reach a typical classroom's back row. If it delivers only 1080p, no Letter-size QR card reaches past about 11 ft.

### If the classroom trials miss the target

In order of effort:
1. **Tabloid cards** (11×17), if the copy room can print and laminate them.
2. **A second scanner:** the teacher walks the back half of the room with a phone. The architecture already supports several scanners per session.
3. **Switch from QR to a fiducial marker** (an ArUco/AprilTag-style square, as Plickers-type systems use). A 4×4 marker spans about 8 cells including its border, versus 29 for a QR code with its quiet zone. On the same card, each cell is about **3.6 times larger**, which means about 3.6 times the range at the same camera resolution. This would replace the zxing decoder with a vendored marker detector. The rest of the design is unchanged: rotation still gives the answer, and card IDs are still opaque. It's a contained change, but a real one, so decide after the classroom data.

## 2. HoverCam + PC module

| Item | Result |
|---|---|
| Model | |
| Resolution delivered at "4K" request | |
| Frame rate | |
| Controls exposed (zoom/focus/exposure) | |
| Horizontal FOV (measured: width of view at a known distance) | |
| CPU % during 30-card decode | |
| Decode ms per frame (4K / 1080p) | |

Paste **Copy setup info** output here.

## 3. Distance trials (classroom)

Paste **Copy as Markdown** output from the scanner page here.

## 5. Phones

| Phone | Resolution | 30-card trial, front | 30-card trial, back | Round trip median |
|---|---|---|---|---|
| iPhone | | | | |
| Android | | | | |

## 7. API round trip

Run from the live Pages site (real `github.io` origin, headless Chrome on a district laptop, 2026-12-21, 8 requests per test):

| Test | n | Errors | First ms | Min | Median | p95 | Max | Server median |
|---|---|---|---|---|---|---|---|---|
| Ping | 8 | 0 | 1768 | 563 | 830 | 1768 | 1768 | 1 |
| Observation batch (lock + cache write) | 8 | 0 | 1211 | 766 | 804 | 1211 | 1211 | 219 |
| Poll, unchanged | 8 | 0 | 727 | 606 | 667 | 758 | 758 | 39 |
| Parallel burst (8 at once) | 8 | 0 | 1462 | 594 | 802 | 1462 | 1462 | 241 |

CORS, the 302 redirect and the JSON responses all work from the browser, with no preflight. Almost all of the time is Google's network and redirect overhead, not the script. Paste **Run all tests** output from the panel PC, the laptop and a phone here.

**Latency budget note:** observation POST (~0.8 s) + poll interval (2 s) + poll round trip (~0.8 s) puts the worst case near the 3 s target. The same-browser BroadcastChannel path makes the panel instant when scanner and panel share a browser (the normal Cleartouch setup). Phase 5 will tell whether Firebase is needed for live state.

## Recommendation

Hybrid architecture: **decided**. Card size and default camera setup: **pending classroom trials.**
