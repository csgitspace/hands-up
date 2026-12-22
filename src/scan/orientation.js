// Card orientation -> answer.
//
// Cards print A on top, B right, C bottom, D left when the QR is upright. The student turns the
// card so their answer's letter is on top. The decoder reports the symbol's own corners
// (topLeft/topRight are the finder-pattern corners), so the topLeft->topRight vector tells us how
// far the card has been turned. Image y grows downward, so atan2 gives a clockwise angle.
//
//   rotated clockwise   letter on top
//          0                 A
//         90                 D
//        180                 C
//        270                 B
//
// Verify against a physical card in Phase 0 (the diagnostics page shows the raw angle).

export const ANSWER_BY_ROTATION = Object.freeze({ 0: 'A', 90: 'D', 180: 'C', 270: 'B' });

// For diagnostics only: if the physical test shows B and D reversed, this mapping corrects it.
export const ANSWER_BY_ROTATION_SWAPPED = Object.freeze({ 0: 'A', 90: 'B', 180: 'C', 270: 'D' });

export const DEFAULT_MAX_TILT = 25;

const toDeg = (rad) => (rad * 180) / Math.PI;
const norm360 = (deg) => ((deg % 360) + 360) % 360;
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

/** QR modules per side for a version string/number ("1" -> 21). Defaults to version 1. */
export function modulesForVersion(version) {
  const v = parseInt(version, 10);
  return v >= 1 && v <= 40 ? 17 + 4 * v : 21;
}

/**
 * Geometry of one decoded symbol.
 * @param {{topLeft,topRight,bottomRight,bottomLeft}} pos the symbol's true corners in image pixels
 *   (the decoder worker normalizes zxing's transposed corners for mirrored symbols)
 * @param {number} modules modules per side (21 for version 1)
 */
export function analyzeQuad(pos, modules = 21) {
  const { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl } = pos;

  // A mirrored image flips the handedness of the corners. Undo it (negate x) so rotation is
  // still correct, and report it so the operator can turn off mirroring at the camera.
  const cross = (tr.x - tl.x) * (bl.y - tl.y) - (tr.y - tl.y) * (bl.x - tl.x);
  const mirrored = cross < 0;
  const dx = mirrored ? -(tr.x - tl.x) : tr.x - tl.x;
  const dy = tr.y - tl.y;

  const angle = norm360(toDeg(Math.atan2(dy, dx)));
  const snapped = (Math.round(angle / 90) % 4) * 90;
  let tilt = angle - snapped;
  if (tilt > 180) tilt -= 360;
  if (tilt <= -180) tilt += 360;

  const side = (dist(tl, tr) + dist(tr, br) + dist(br, bl) + dist(bl, tl)) / 4;
  return {
    angle,
    snapped,
    tilt,
    mirrored,
    side,
    ppm: side / modules,
    center: { x: (tl.x + tr.x + br.x + bl.x) / 4, y: (tl.y + tr.y + br.y + bl.y) / 4 },
  };
}

/** The answer letter, or null when the card is tilted too far to trust. */
export function answerFor(analysis, { maxTilt = DEFAULT_MAX_TILT, mapping = ANSWER_BY_ROTATION } = {}) {
  if (Math.abs(analysis.tilt) > maxTilt) return null;
  return mapping[analysis.snapped] || null;
}
