// Small UI helpers shared by the teacher pages.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let toastTimer = 0;
export function toast(message, kind = '') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.className = `toast ${kind}`;
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), kind === 'bad' ? 7000 : 3500);
}

/** Run an async action from a button: disables it while running and shows errors as a toast. */
export async function busy(btn, fn, label = 'Working…') {
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try {
    return await fn();
  } catch (err) {
    toast(err.message || String(err), 'bad');
    return undefined;
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

/** Show a modal dialog with the given inner HTML. Returns the <dialog>. */
export function openDialog(html) {
  let d = document.getElementById('dialog');
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'dialog';
    document.body.append(d);
  }
  d.innerHTML = `<div class="dlg">${html}</div>`;
  d.showModal();
  d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
  return d;
}

export function fmtWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return sameDay ? `Today ${time}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}`;
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
