# Hands Up: Phase 0 test plan

Everything runs from **https://csgitspace.github.io/hands-up/**. Allow about half a day in one real classroom, plus 15 minutes with two phones.

The scanner page keeps its trial results in the browser it runs on, so use the same computer for a whole run. When you finish, use **Copy as Markdown** (or **Download CSV**) and **Copy setup info**, and paste both into `docs/spike-results.md`, or just send them to Claude.

## What you need

- The Cleartouch panel's PC module, with the HoverCam mounted where it would normally sit
- One printed, matte-laminated test set per size you want to try (see step 1)
- About 30 students or helpers, or cards taped to chair backs at known distances
- A tape measure
- An iPhone and an Android phone on school Wi-Fi

## 1. Print the cards

Open **Print test cards**. Print each set at **Actual size / 100%** with margins set to **None**, then measure the 1-inch bar on a printed sheet.

| Set | Size | Why |
|---|---|---|
| 1 | Standard (2 per Letter), EC Q, quiet zone 4 | The smallest card we'd consider |
| 2 | Large (1 per Letter), EC Q, quiet zone 4 | Likely default |
| 3 (optional) | Tabloid (11×17), EC Q, quiet zone 4 | Only if Large fails at the back of the room |

> **Card size note:** the handoff's 4 in and 7 in QR sizes don't fit on paper once you add the required white border (quiet zone) and the A–D letters. The card page shows the real QR size for each option: 2.9 in Standard, 4.9 in Large, 6.6 in Tabloid.

## 2. Camera check (PC module + HoverCam)

1. On the panel PC, open **Scanner diagnostics** in Chrome and click **Start camera**. Allow camera access.
2. Pick the HoverCam in **Camera** if it isn't already selected.
3. Set **Ask for** to **4K**. Write down what the **Resolution** tile says the camera actually delivers.
4. Open **Camera controls** and note which controls appear (zoom, focus, exposure).
5. Click **Copy setup info** and save it.

## 3. Orientation check (one card)

Hold one card about 3 ft from the camera, upright with **A on top**. The card table should show **A**. Turn it so **B**, then **C**, then **D** is on top, and confirm each one.

If B and D come out swapped, tick **Swap B/D**, write it down, and keep going. (A swap isn't expected: the mapping already passed against the real decoder in automated tests.)

## 4. Distance trials

For each card size, at each distance (10, 15, 20, 25 ft, and the farthest seat):

1. Set **Distance (ft)**, **Card size**, **Expected cards** (how many are in view) and **Students hold**. Use **Pattern** if students can follow it: card 1 = A, 2 = B, 3 = C, 4 = D, then repeat. That checks all four answers at once.
2. Say "cards up" and press **Space** (or **Start trial**) at the same moment.
3. Let the 10-second trial run. One row is added to **Results**.
4. If many cards are missed, try **Tile pass: Always** and run the trial again. Note it in **Notes**.
5. If a trial looks odd, click **Save frame** and keep the image. Claude can re-run the decoder on it later.

**Pass mark:** **≤ 2 s at 95% or higher** at the farthest seat. The **px/mod** column shows how many camera pixels each QR square gets. It's the number that predicts range.

Also try one trial with the blinds open (window glare) and one with cards held at a slant, so we know the limits.

## 5. Decode load on the PC module

Watch **Decode time** and **Decode rate** during a 30-card trial at 4K. In Windows Task Manager, note the CPU percentage. If the panel gets sluggish, set **CPU budget** to 50% and see whether accuracy holds.

## 6. Phones

On each phone, open the same site over school Wi-Fi, then:
- **Scanner diagnostics**: start the camera (it should pick the rear camera), note the resolution, and run one 30-card trial from the front and one from the back of the room.
- **API round trip**: click **Run all tests**, then **Copy as Markdown**.

## 7. API round trip

On the panel PC and the teacher laptop, open **API round trip** and click **Run all tests**. Copy the results. Target: median under about 1.5 s, and **no errors** in the parallel burst.

## 8. Camera inside Apps Script (Path A)

On the panel PC, open **Camera in Apps Script** from the home page and click **Test camera**. We expect **BLOCKED**: Google's sandbox frame doesn't grant camera access, and we've already confirmed this in Chrome. A screenshot from the panel PC closes it out.
