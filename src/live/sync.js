// Keeps a page in step with a live session. It polls the API (fast while a question is open, a
// little slower otherwise, backing off on errors) and listens on a BroadcastChannel, so windows in
// the same browser (control + panel, scanner + panel) refresh the moment one of them changes
// something. The server stays the source of truth: the channel only ever says "poll now".
//
// This is the SyncTransport seam from the handoff: if Apps Script polling ever proves too slow,
// a Firebase-backed class with the same methods can replace it without touching the pages.

import { call } from '../api.js';

const FATAL = new Set(['FORBIDDEN', 'SESSION_NOT_FOUND', 'AUTH_EXPIRED', 'VERSION_MISMATCH']);

export class SessionSync {
  /**
   * @param {object} o
   * @param {string} o.sessionId
   * @param {object} o.credentials {teacherToken} or {deviceToken}
   * @param {(view: object) => void} o.onView called with each new view
   * @param {(ok: boolean, err?: Error) => void} [o.onConnection] connection state changes
   * @param {(err: Error) => void} [o.onFatal] the session or credentials are gone; polling stops
   * @param {{open: number, idle: number}} [o.intervals] ms
   */
  constructor({ sessionId, credentials, onView, onConnection, onFatal, intervals = { open: 2000, idle: 3000 } }) {
    Object.assign(this, { sessionId, credentials, onView, onConnection, onFatal, intervals });
    this.v = -1;
    this.view = null;
    this.failures = 0;
    this.timer = 0;
    this.inFlight = false;
    this.again = false;
    this.stopped = false;
    try {
      this.channel = new BroadcastChannel(`handsup:${sessionId}`);
      this.channel.onmessage = (e) => { if (e.data && e.data.v > this.v) this.pollNow(); };
    } catch {
      this.channel = null;
    }
    // Catch up at once when the network comes back or the screen wakes, instead of after a backoff.
    this.wake = () => { if (document.visibilityState !== 'hidden') { this.failures = 0; this.pollNow(); } };
    window.addEventListener('online', this.wake);
    document.addEventListener('visibilitychange', this.wake);
  }

  start() { this.pollNow(); }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    if (this.channel) this.channel.close();
    window.removeEventListener('online', this.wake);
    document.removeEventListener('visibilitychange', this.wake);
  }

  async pollNow() {
    clearTimeout(this.timer);
    if (this.stopped) return;
    if (this.inFlight) { this.again = true; return; }
    this.inFlight = true;
    try {
      const r = await call('poll', { ...this.credentials, sessionId: this.sessionId, since: this.v });
      if (this.failures && this.onConnection) this.onConnection(true);
      this.failures = 0;
      if (!r.unchanged) this.apply(r.view);
    } catch (err) {
      if (FATAL.has(err.code)) {
        this.stop();
        if (this.onFatal) this.onFatal(err);
        return;
      }
      this.failures++;
      if (this.onConnection) this.onConnection(false, err);
    } finally {
      this.inFlight = false;
    }
    if (this.again) { this.again = false; this.pollNow(); return; }
    this.schedule();
  }

  schedule() {
    clearTimeout(this.timer);
    if (this.stopped || (this.view && this.view.status === 'ended')) return;
    const base = this.view && this.view.status === 'question_open' ? this.intervals.open : this.intervals.idle;
    const delay = this.failures ? Math.min(15000, 1000 * 2 ** Math.min(4, this.failures - 1)) : base;
    this.timer = setTimeout(() => this.pollNow(), delay);
  }

  apply(view) {
    if (!view || view.v < this.v) return;
    this.v = view.v;
    this.view = view;
    this.onView(view);
  }

  /** Tell other windows in this browser that the session changed. */
  announce(v) {
    if (this.channel) this.channel.postMessage({ v });
  }

  async command(cmd, args) {
    const r = await call('command', { ...this.credentials, sessionId: this.sessionId, cmd, args });
    this.apply(r.view);
    this.announce(r.view.v);
    this.schedule();
    return r;
  }
}
