// Phase 0: measure Pages -> Apps Script latency for the calls the live loop will make.

import { call } from '../api.js';
import { API_URL } from '../config.js';

const $ = (id) => document.getElementById(id);
const URL_KEY = 'handsup.spike.apiUrl';
const results = [];

try { $('inUrl').value = localStorage.getItem(URL_KEY) || API_URL; } catch { $('inUrl').value = API_URL; }
$('inUrl').addEventListener('change', () => { try { localStorage.setItem(URL_KEY, $('inUrl').value.trim()); } catch { /* not remembered */ } });

const sessionId = 'rt' + Math.random().toString(36).slice(2, 10);
const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
const fmt = (x) => (Number.isFinite(x) ? Math.round(x) : '–');

function log(line) {
  const el = $('log');
  el.textContent += `${new Date().toLocaleTimeString()}  ${line}\n`;
  el.scrollTop = el.scrollHeight;
}

async function timed(action, params) {
  const t0 = performance.now();
  try {
    const res = await call(action, params, { url: $('inUrl').value.trim() });
    return { ms: performance.now() - t0, serverMs: res.serverMs, ok: true, res };
  } catch (err) {
    log(`${action}: ${err.code || err.name} ${err.message}`);
    return { ms: performance.now() - t0, ok: false };
  }
}

function record(name, samples) {
  const good = samples.filter((s) => s.ok);
  const ms = good.map((s) => s.ms);
  const row = {
    name,
    n: samples.length,
    errors: samples.length - good.length,
    first: samples[0] ? samples[0].ms : NaN,
    min: ms.length ? Math.min(...ms) : NaN,
    median: quantile(ms, 0.5),
    p95: quantile(ms, 0.95),
    max: ms.length ? Math.max(...ms) : NaN,
    server: quantile(good.map((s) => s.serverMs), 0.5),
  };
  results.push(row);
  render();
  log(`${name}: median ${fmt(row.median)} ms, p95 ${fmt(row.p95)} ms, ${row.errors} errors`);
}

function render() {
  $('tbl').tBodies[0].innerHTML = results.map((r) =>
    `<tr><td>${r.name}</td><td class="num">${r.n}</td><td class="num">${r.errors ? `<span class="chip bad">${r.errors}</span>` : '0'}</td>` +
    `<td class="num">${fmt(r.first)}</td><td class="num">${fmt(r.min)}</td><td class="num">${fmt(r.median)}</td><td class="num">${fmt(r.p95)}</td>` +
    `<td class="num">${fmt(r.max)}</td><td class="num">${fmt(r.server)}</td></tr>`).join('');
}

const n = () => Math.max(1, Number($('inN').value) || 20);

async function sequential(name, action, paramsFn) {
  log(`${name}: ${n()} requests…`);
  const samples = [];
  for (let i = 0; i < n(); i++) samples.push(await timed(action, paramsFn(i)));
  record(name, samples);
}

const randomBatch = () => Array.from({ length: 3 }, () => ({ card: 1 + Math.floor(Math.random() * 30), answer: 'ABCD'[Math.floor(Math.random() * 4)] }));

const tests = {
  ping: () => sequential('Ping', 'ping', () => ({ payload: 'x'.repeat(200) })),
  observe: () => sequential('Observation batch (lock + cache write)', 'spikeObserve', () => ({ sessionId, observations: randomBatch() })),
  poll: async () => {
    const first = await timed('spikePoll', { sessionId, sinceVersion: -1 });
    const version = first.ok ? first.res.version : 0;
    await sequential('Poll, unchanged', 'spikePoll', () => ({ sessionId, sinceVersion: version }));
  },
  parallel: async () => {
    const k = Math.max(1, Number($('inPar').value) || 8);
    const rounds = Math.max(1, Math.ceil(n() / k));
    log(`Parallel burst: ${k} clients × ${rounds} rounds…`);
    const samples = [];
    for (let r = 0; r < rounds; r++) {
      const batch = await Promise.all(Array.from({ length: k }, (_, i) =>
        i % 2 ? timed('spikePoll', { sessionId, sinceVersion: -1 }) : timed('spikeObserve', { sessionId, observations: randomBatch() })));
      samples.push(...batch);
    }
    record(`Parallel burst (${k} at once)`, samples);
  },
};

function markdown() {
  const head = '| Test | n | Errors | First ms | Min | Median | p95 | Max | Server median |\n|---|---|---|---|---|---|---|---|---|\n';
  return head + results.map((r) => `| ${r.name} | ${r.n} | ${r.errors} | ${fmt(r.first)} | ${fmt(r.min)} | ${fmt(r.median)} | ${fmt(r.p95)} | ${fmt(r.max)} | ${fmt(r.server)} |`).join('\n') +
    `\n\nBrowser: ${navigator.userAgent}`;
}

let busy = false;
async function run(fn) {
  if (busy) return;
  if (!$('inUrl').value.trim()) { log('Enter the API URL first.'); return; }
  busy = true;
  document.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  try { await fn(); } finally {
    busy = false;
    document.querySelectorAll('button').forEach((b) => { b.disabled = false; });
  }
}

$('btnPing').addEventListener('click', () => run(tests.ping));
$('btnObs').addEventListener('click', () => run(tests.observe));
$('btnPoll').addEventListener('click', () => run(tests.poll));
$('btnPar').addEventListener('click', () => run(tests.parallel));
$('btnAll').addEventListener('click', () => run(async () => { for (const t of Object.values(tests)) await t(); }));
$('btnCopy').addEventListener('click', async (e) => {
  const b = e.currentTarget;
  try { await navigator.clipboard.writeText(markdown()); b.textContent = 'Copied'; } catch { b.textContent = 'Copy failed'; }
  setTimeout(() => { b.textContent = 'Copy as Markdown'; }, 1500);
});
