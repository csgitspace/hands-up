// Card payloads are short and opaque: "RHQ-023". No names or student IDs, ever.
// The prefix carries the format version: "RHQ" is v1; a future format would use "RHQ2-".
// Every character is in the QR alphanumeric set, so a v1 payload fits a version-1 symbol at any EC level.

export const CARD_MIN = 1;
export const CARD_MAX = 40;

const PAYLOAD_RE = /^RHQ(\d?)-(\d{3})$/;

export function makeCardPayload(number) {
  if (!Number.isInteger(number) || number < CARD_MIN || number > CARD_MAX) {
    throw new RangeError(`card number must be ${CARD_MIN}-${CARD_MAX}`);
  }
  return 'RHQ-' + String(number).padStart(3, '0');
}

/** Returns {format, number} for a Hands Up card payload, or null for anything else. */
export function parseCardPayload(text) {
  const m = PAYLOAD_RE.exec(String(text || '').trim());
  if (!m) return null;
  const format = m[1] ? Number(m[1]) : 1;
  const number = Number(m[2]);
  if (format !== 1 || number < CARD_MIN || number > CARD_MAX) return null;
  return { format, number };
}
