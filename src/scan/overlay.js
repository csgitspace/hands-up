// Drawing helpers for scanner overlays. No ctx.roundRect: older iPad Safari (before 16) lacks it.

/** Maps frame pixels to canvas pixels for a <video> shown with object-fit contain or cover. */
export function frameToCanvas(frameW, frameH, canvasW, canvasH, { fit = 'contain', mirror = false } = {}) {
  const scale = fit === 'cover' ? Math.max(canvasW / frameW, canvasH / frameH) : Math.min(canvasW / frameW, canvasH / frameH);
  const ox = (canvasW - frameW * scale) / 2;
  const oy = (canvasH - frameH * scale) / 2;
  const map = (p) => ({ x: ox + (mirror ? frameW - p.x : p.x) * scale, y: oy + p.y * scale });
  return { map, scale };
}

export function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/**
 * Outline one decoded card, dot its top-left corner (which way the decoder thinks is up), and put
 * a label pill at its center. `corners` and `center` are already in canvas pixels.
 */
export function drawCard(ctx, corners, center, label, { color, lineWidth, fontSize }) {
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = color;
  ctx.beginPath();
  corners.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(corners[0].x, corners[0].y, lineWidth * 1.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
  const tw = ctx.measureText(label).width;
  const pad = fontSize * 0.3;
  ctx.fillStyle = 'rgba(18, 13, 27, 0.78)';
  roundRectPath(ctx, center.x - tw / 2 - pad, center.y - fontSize / 2 - pad, tw + pad * 2, fontSize + pad * 2, fontSize * 0.4);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, center.x, center.y);
}

export const COLORS = { ok: '#3ddc84', pending: '#ffc542', bad: '#ff5a4f' };
