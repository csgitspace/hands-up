// Convert a zxing-wasm ReadResult's corners into the symbol's true corners.
//
// zxing reads a mirrored symbol by transposing it, so its topRight/bottomLeft come back swapped.
// Swapping them back means `position` always holds the real corners, and orientation.js can detect
// a mirrored camera from the geometry alone. Checked against the real decoder in tests/zxing.test.js.

const shift = (p, dx, dy) => ({ x: p.x + dx, y: p.y + dy });

export function symbolCorners(result, dx = 0, dy = 0) {
  const p = result.position;
  const tr = result.isMirrored ? p.bottomLeft : p.topRight;
  const bl = result.isMirrored ? p.topRight : p.bottomLeft;
  return {
    topLeft: shift(p.topLeft, dx, dy),
    topRight: shift(tr, dx, dy),
    bottomRight: shift(p.bottomRight, dx, dy),
    bottomLeft: shift(bl, dx, dy),
  };
}
