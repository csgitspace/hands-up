import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCardPayload, parseCardPayload } from '../src/scan/payload.js';

test('payloads are zero-padded and opaque', () => {
  assert.equal(makeCardPayload(1), 'RHQ-001');
  assert.equal(makeCardPayload(23), 'RHQ-023');
  assert.equal(makeCardPayload(40), 'RHQ-040');
});

test('out-of-range card numbers are refused', () => {
  assert.throws(() => makeCardPayload(0), RangeError);
  assert.throws(() => makeCardPayload(41), RangeError);
  assert.throws(() => makeCardPayload(2.5), RangeError);
});

test('valid payloads round-trip', () => {
  for (let n = 1; n <= 40; n++) assert.deepEqual(parseCardPayload(makeCardPayload(n)), { format: 1, number: n });
  assert.deepEqual(parseCardPayload('RHQ1-005'), { format: 1, number: 5 });
  assert.deepEqual(parseCardPayload(' RHQ-012 '), { format: 1, number: 12 });
});

test('anything else is ignored', () => {
  for (const s of ['', null, 'RHQ-41', 'RHQ-041', 'RHQ-000', 'RHQ2-001', 'rhq-001', 'https://example.com', 'RHQ-0011']) {
    assert.equal(parseCardPayload(s), null, String(s));
  }
});
