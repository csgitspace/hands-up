// Per-card stability rule.
//
// A card's answer is accepted once the same decode appears in `minReads` consecutive reads of that
// card spanning at least `minMs`. Frames where the card is not seen do not break the streak, so an
// accepted answer persists after the card leaves the frame. A different decode (or an
// untrustworthy null) restarts the streak; when the new answer becomes stable it replaces the old
// one. This keeps a card that is mid-rotation from flickering through other letters.

export const DEFAULT_MIN_READS = 2;
export const DEFAULT_MIN_MS = 250;

export class StabilityTracker {
  constructor({ minReads = DEFAULT_MIN_READS, minMs = DEFAULT_MIN_MS } = {}) {
    this.minReads = minReads;
    this.minMs = minMs;
    this.cards = new Map();
  }

  /**
   * Feed one read of one card.
   * @param {number} card card number
   * @param {string|null} answer decoded letter, or null if the read was not trustworthy
   * @param {number} t timestamp in ms
   * @returns {{card:number, answer:string, previous:string|null, t:number}|null} the change, if the accepted answer changed
   */
  observe(card, answer, t) {
    let s = this.cards.get(card);
    if (!s) {
      s = { candidate: undefined, count: 0, since: t, accepted: null, acceptedAt: null, firstSeen: t, lastSeen: t };
      this.cards.set(card, s);
    }
    s.lastSeen = t;
    if (answer !== s.candidate) {
      s.candidate = answer;
      s.count = 1;
      s.since = t;
    } else {
      s.count++;
    }
    if (s.candidate && s.candidate !== s.accepted && s.count >= this.minReads && t - s.since >= this.minMs) {
      const previous = s.accepted;
      s.accepted = s.candidate;
      s.acceptedAt = t;
      return { card, answer: s.accepted, previous, t };
    }
    return null;
  }

  get(card) {
    return this.cards.get(card) || null;
  }

  /** Map of card number -> accepted answer, for cards that have one. */
  accepted() {
    const out = new Map();
    for (const [card, s] of this.cards) if (s.accepted) out.set(card, s.accepted);
    return out;
  }

  reset() {
    this.cards.clear();
  }
}
