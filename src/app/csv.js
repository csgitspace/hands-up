// CSV export. Cells that a spreadsheet would treat as a formula (=, +, -, @) are prefixed with an
// apostrophe, since question and student text can contain anything. A BOM keeps Excel on UTF-8.

export function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows) {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export function downloadCsv(fileName, rows) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`﻿${toCsv(rows)}`], { type: 'text/csv;charset=utf-8' }));
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** "Biology · Period 3", 2026-12-22 -> "biology-period-3-2026-12-22" */
export function fileSlug(...parts) {
  return parts.join(' ').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
}
