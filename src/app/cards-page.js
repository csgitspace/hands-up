// Card printer. Cards are generic (1-40, no student data), so this page needs no sign-in.
// Links from a class page prefill it: cards.html?n=3,17 (reprint) or ?n=1-28&for=Biology.

import { LAYOUTS } from '../cards/card-svg.js';
import { buildSheets, parseCardList, compressNumbers } from '../cards/sheets.js';
import { CARD_MAX } from '../scan/payload.js';
import { bindHelp } from '../ui/help.js';

const $ = (id) => document.getElementById(id);
const KEY = 'handsup.cards';
const params = new URLSearchParams(location.search);
const logoHref = new URL('assets/roy-hart-logo.png', location.href).href;

for (const [key, l] of Object.entries(LAYOUTS)) $('selSize').add(new Option(l.label, key));
$('selSize').value = 'large';
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  if (saved.size && LAYOUTS[saved.size]) $('selSize').value = saved.size;
  if ('backs' in saved) $('chkBacks').checked = saved.backs;
  if ('guides' in saved) $('chkGuides').checked = saved.guides;
} catch { /* defaults */ }
if (params.get('size') && LAYOUTS[params.get('size')]) $('selSize').value = params.get('size');
if (params.get('n')) {
  $('inList').value = params.get('n');
  document.querySelector('input[name=which][value=list]').checked = true;
  const forClass = params.get('for');
  $('heading').textContent = forClass ? `Print cards for ${forClass}` : `Reprint card${/[,-]/.test(params.get('n')) ? 's' : ''} ${params.get('n')}`;
}

function render() {
  const err = $('err');
  err.classList.add('hidden');
  const layoutKey = $('selSize').value;
  const backs = $('chkBacks').checked;
  const guides = $('chkGuides').checked;
  try { localStorage.setItem(KEY, JSON.stringify({ size: layoutKey, backs, guides })); } catch { /* not remembered */ }
  $('tipBacks').classList.toggle('hidden', !backs);

  let numbers;
  try {
    numbers = document.querySelector('input[name=which]:checked').value === 'all'
      ? Array.from({ length: CARD_MAX }, (_, i) => i + 1)
      : parseCardList($('inList').value);
  } catch (e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
    $('sheets').innerHTML = '';
    $('count').textContent = '';
    $('btnPrint').disabled = true;
    return;
  }
  $('btnPrint').disabled = false;
  const out = buildSheets({ layoutKey, numbers, guides, backs, logoHref, label: `${LAYOUTS[layoutKey].label} · cards ${compressNumbers(numbers)}` });
  $('pageSize').textContent = `@page { size: ${out.geo.paper.css}; margin: 0; }`;
  $('sheets').innerHTML = out.pages.join('');
  const n = numbers.length;
  $('count').textContent = `${n} card${n === 1 ? '' : 's'} on ${out.sheets} ${out.geo.paper.label} sheet${out.sheets === 1 ? '' : 's'}` +
    (backs ? ` (${out.pages.length} pages, two-sided)` : '');
}

document.querySelectorAll('input[name=which]').forEach((r) => r.addEventListener('change', render));
$('inList').addEventListener('input', () => { document.querySelector('input[name=which][value=list]').checked = true; render(); });
for (const id of ['selSize', 'chkBacks', 'chkGuides']) $(id).addEventListener('change', render);
$('btnPrint').addEventListener('click', () => window.print());
bindHelp('cards');
render();
