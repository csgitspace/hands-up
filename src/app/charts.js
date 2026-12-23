// Small charts for reports, drawn as HTML/SVG with no library. Specs (shared with the dataviz
// method): thin marks (bars <= 24px, 4px rounded data end, square at the baseline; 2px lines;
// 8px markers with a 2px surface ring), hairline solid gridlines, text in text colors (never the
// series color), a legend for 2+ series, and a hover/focus tooltip on every chart. Tooltips only
// enhance: every value is also in a table on the same page. Labels go in with textContent.
//
// Colors (validated: brand purple + orange pass the CVD, normal-vision and contrast checks on white):
export const VIZ = { s1: '#63419a', s2: '#eb6834', grid: '#e1e0d9', axis: '#c3c2b7', muted: '#636263', surface: '#ffffff' };

const NS = 'http://www.w3.org/2000/svg';

// ---------- tooltip ----------
let tip = null;
function tipEl() {
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'viz-tip';
    tip.setAttribute('role', 'tooltip');
    document.body.append(tip);
  }
  return tip;
}

/** Show the tooltip with a strong value line and quieter detail lines: [{text, strong, key}] */
function showTip(lines, x, y) {
  const t = tipEl();
  t.replaceChildren(...lines.map((l) => {
    const row = document.createElement('div');
    if (l.key) {
      const k = document.createElement('span');
      k.className = 'viz-key';
      k.style.background = l.key;
      row.append(k);
    }
    const s = document.createElement(l.strong ? 'strong' : 'span');
    s.textContent = l.text;
    row.append(s);
    return row;
  }));
  t.style.display = 'block';
  const pad = 12;
  const w = t.offsetWidth;
  const h = t.offsetHeight;
  t.style.left = `${Math.min(window.innerWidth - w - 8, x + pad)}px`;
  t.style.top = `${Math.max(8, y - h - pad)}px`;
}
function hideTip() {
  if (tip) tip.style.display = 'none';
}
function anchorOf(el) {
  const r = el.getBoundingClientRect();
  return [r.left + r.width / 2, r.top];
}

function svg(tag, attrs = {}, parent) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (parent) parent.append(el);
  return el;
}

/**
 * Charts are drawn at their container's real width, so text and bar widths stay at their specified
 * pixel sizes instead of being stretched; they redraw when the container is resized.
 */
const drawn = new WeakMap();
function redrawOnResize(el, draw) {
  const known = drawn.get(el);
  if (known) { known.draw = draw; known.width = el.clientWidth; return; }
  const state = { draw, width: el.clientWidth };
  drawn.set(el, state);
  if (typeof ResizeObserver === 'undefined') return;
  new ResizeObserver(() => {
    if (Math.abs(el.clientWidth - state.width) < 16) return;
    state.width = el.clientWidth;
    state.draw();
  }).observe(el);
}
const widthOf = (el) => Math.max(300, Math.round(el.clientWidth || 640));

const fmtPct = (v) => (v === null || v === undefined ? '–' : `${Math.round(v)}%`);

// ---------- horizontal percent bars ----------
/**
 * One series of 0-100% values, one bar per row.
 * rows: [{label, value (0-100 or null), empty: text shown when value is null, tip: [{text, strong}]}]
 */
export function percentBars(el, rows) {
  el.replaceChildren();
  el.classList.add('hbars');
  const axis = document.createElement('div');
  axis.className = 'hb-axis';
  axis.setAttribute('aria-hidden', 'true');
  axis.innerHTML = '<span></span><span class="hb-ticks"><span>0%</span><span>50%</span><span>100%</span></span><span></span>';
  el.append(axis);
  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'hb-row';
    row.tabIndex = 0;
    const label = document.createElement('span');
    label.className = 'hb-label';
    label.textContent = r.label;
    const track = document.createElement('span');
    track.className = 'hb-track';
    const val = document.createElement('span');
    val.className = 'hb-val';
    if (r.value === null || r.value === undefined) {
      val.textContent = r.empty || '–';
      val.classList.add('muted');
    } else {
      const fill = document.createElement('span');
      fill.className = 'hb-fill';
      fill.style.width = `${Math.max(0, Math.min(100, r.value))}%`;
      fill.style.background = VIZ.s1;
      track.append(fill);
      val.textContent = fmtPct(r.value);
    }
    row.append(label, track, val);
    row.setAttribute('aria-label', `${r.label}: ${val.textContent}`);
    const show = (x, y) => showTip(r.tip || [{ text: val.textContent, strong: true }, { text: r.label }], x, y);
    row.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
    row.addEventListener('pointerleave', hideTip);
    row.addEventListener('focus', () => show(...anchorOf(row)));
    row.addEventListener('blur', hideTip);
    el.append(row);
  }
}

// ---------- line chart (0-100%) ----------
/**
 * points: [{label, tip}]; series: [{name, color, values: [number|null]}] on one 0-100% axis.
 * A legend is drawn for 2+ series; end labels only when they don't crowd each other.
 */
export function percentLines(el, points, series) {
  el.replaceChildren();
  redrawOnResize(el, () => percentLines(el, points, series));
  const W = widthOf(el);
  const H = 240;
  const P = { l: 42, r: series.length > 1 ? 108 : 48, t: 14, b: 34 }; // room for end labels like "100% answered"
  const n = points.length;
  const x = (i) => P.l + (n === 1 ? (W - P.l - P.r) / 2 : (i * (W - P.l - P.r)) / (n - 1));
  const y = (v) => P.t + (1 - v / 100) * (H - P.t - P.b);

  if (series.length > 1) {
    const legend = document.createElement('div');
    legend.className = 'viz-legend';
    for (const s of series) {
      const item = document.createElement('span');
      const key = document.createElement('span');
      key.className = 'viz-linekey';
      key.style.background = s.color;
      item.append(key, document.createTextNode(s.name));
      legend.append(item);
    }
    el.append(legend);
  }

  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'viz-svg', role: 'img', tabindex: '0', 'aria-label': `${series.map((s) => s.name).join(' and ')} over ${n} sessions. The table below lists every value.` });
  for (const v of [0, 25, 50, 75, 100]) {
    svg('line', { x1: P.l, x2: W - P.r, y1: y(v), y2: y(v), stroke: v === 0 ? VIZ.axis : VIZ.grid, 'stroke-width': 1 }, root);
    const t = svg('text', { x: P.l - 8, y: y(v), 'text-anchor': 'end', 'dominant-baseline': 'central', class: 'viz-tick' }, root);
    t.textContent = `${v}%`;
  }
  const every = Math.max(1, Math.ceil(n / 8));
  points.forEach((p, i) => {
    if (i % every && i !== n - 1) return;
    const t = svg('text', { x: x(i), y: H - P.b + 18, 'text-anchor': 'middle', class: 'viz-tick' }, root);
    t.textContent = p.label;
  });

  const cross = svg('line', { y1: P.t, y2: H - P.b, stroke: VIZ.axis, 'stroke-width': 1, visibility: 'hidden' }, root);
  for (const s of series) {
    // Break the line where a value is missing (a session with no answer key).
    let d = '';
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) return;
      const prev = i > 0 ? s.values[i - 1] : null;
      d += `${prev === null || prev === undefined || i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
    });
    svg('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, root);
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) return;
      svg('circle', { cx: x(i), cy: y(v), r: 4, fill: s.color, stroke: VIZ.surface, 'stroke-width': 2 }, root);
    });
  }
  // End labels, unless two series end within 10 points of each other (then the legend carries it).
  const ends = series.map((s) => ({ s, v: [...s.values].reverse().find((v) => v !== null && v !== undefined), i: s.values.length - 1 - [...s.values].reverse().findIndex((v) => v !== null && v !== undefined) }));
  const crowded = ends.length > 1 && ends.some((a, i) => ends.some((b, j) => i !== j && a.v !== undefined && b.v !== undefined && Math.abs(a.v - b.v) < 10));
  if (!crowded) {
    for (const e of ends) {
      if (e.v === undefined) continue;
      const t = svg('text', { x: x(e.i) + 9, y: y(e.v), 'dominant-baseline': 'central', class: 'viz-endlabel' }, root);
      t.textContent = series.length > 1 ? `${fmtPct(e.v)} ${e.s.name.toLowerCase()}` : fmtPct(e.v);
    }
  }

  // Crosshair: snap to the nearest session.
  const hit = svg('rect', { x: P.l - 10, y: P.t, width: W - P.l - P.r + 20, height: H - P.t - P.b, fill: 'transparent' }, root);
  let current = -1;
  const showAt = (i, cx, cy) => {
    current = i;
    cross.setAttribute('x1', x(i));
    cross.setAttribute('x2', x(i));
    cross.setAttribute('visibility', 'visible');
    showTip([...series.map((s) => ({ text: `${fmtPct(s.values[i])}  ${s.name}`, strong: true, key: s.color })), ...points[i].tip.map((t) => ({ text: t }))], cx, cy);
  };
  const nearest = (clientX) => {
    const box = root.getBoundingClientRect();
    const vx = ((clientX - box.left) / box.width) * W;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(x(i) - vx) < Math.abs(x(best) - vx)) best = i;
    return best;
  };
  hit.addEventListener('pointermove', (e) => showAt(nearest(e.clientX), e.clientX, e.clientY));
  hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); hideTip(); });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = Math.max(0, Math.min(n - 1, (current < 0 ? n : current) + (e.key === 'ArrowRight' ? 1 : -1)));
    const box = root.getBoundingClientRect();
    showAt(i, box.left + (x(i) / W) * box.width, box.top + 20);
  });
  root.addEventListener('blur', () => { cross.setAttribute('visibility', 'hidden'); hideTip(); });
  el.append(root);
}

// ---------- column chart (counts) ----------
function niceMax(v) {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}

/** One series of counts. cols: [{label, value, tip: [text]}]. Labels the tallest and the latest column. */
export function columns(el, cols, { name = 'Sessions' } = {}) {
  el.replaceChildren();
  redrawOnResize(el, () => columns(el, cols, { name }));
  const W = widthOf(el);
  const H = 220;
  const P = { l: 36, r: 12, t: 22, b: 34 };
  const max = niceMax(Math.max(1, ...cols.map((c) => c.value)));
  const slot = (W - P.l - P.r) / cols.length;
  const bw = Math.min(24, slot * 0.6);
  const y = (v) => P.t + (1 - v / max) * (H - P.t - P.b);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'viz-svg', role: 'img', 'aria-label': `${name} per week. The table lists every value.` });
  for (let k = 0; k <= 4; k++) {
    const v = (max / 4) * k;
    svg('line', { x1: P.l, x2: W - P.r, y1: y(v), y2: y(v), stroke: k === 0 ? VIZ.axis : VIZ.grid, 'stroke-width': 1 }, root);
    const t = svg('text', { x: P.l - 8, y: y(v), 'text-anchor': 'end', 'dominant-baseline': 'central', class: 'viz-tick' }, root);
    t.textContent = String(Math.round(v * 10) / 10);
  }
  const tallest = cols.reduce((b, c, i) => (c.value > cols[b].value ? i : b), 0);
  cols.forEach((c, i) => {
    const cx = P.l + slot * (i + 0.5);
    if (c.value > 0) {
      const top = y(c.value);
      const base = y(0);
      const r = Math.min(4, base - top);
      // Rounded data end (top), square at the baseline.
      svg('path', { d: `M${cx - bw / 2} ${base}V${top + r}Q${cx - bw / 2} ${top} ${cx - bw / 2 + r} ${top}H${cx + bw / 2 - r}Q${cx + bw / 2} ${top} ${cx + bw / 2} ${top + r}V${base}Z`, fill: VIZ.s1 }, root);
      if (i === tallest || i === cols.length - 1) {
        const t = svg('text', { x: cx, y: top - 6, 'text-anchor': 'middle', class: 'viz-endlabel' }, root);
        t.textContent = String(c.value);
      }
    }
    if (i % 2 === (cols.length - 1) % 2) { // every other label, always including the latest
      const t = svg('text', { x: cx, y: H - P.b + 18, 'text-anchor': 'middle', class: 'viz-tick' }, root);
      t.textContent = c.label;
    }
    const hitbox = svg('rect', { x: cx - slot / 2, y: P.t, width: slot, height: H - P.t - P.b, fill: 'transparent', tabindex: '0', 'aria-label': `${c.label}: ${c.value}` }, root);
    const show = (ex, ey) => showTip([{ text: `${c.value} ${name.toLowerCase()}`, strong: true }, ...c.tip.map((t) => ({ text: t }))], ex, ey);
    hitbox.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
    hitbox.addEventListener('pointerleave', hideTip);
    hitbox.addEventListener('focus', () => show(...anchorOf(hitbox)));
    hitbox.addEventListener('blur', hideTip);
  });
  el.append(root);
}
