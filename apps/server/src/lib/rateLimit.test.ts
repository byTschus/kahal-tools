import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter } from './rateLimit.js';

test('Ratenlimit sperrt nach max Versuchen pro Schlüssel', () => {
  const hit = createLimiter({ max: 3, windowMs: 60_000 });
  assert.deepEqual([hit('a'), hit('a'), hit('a'), hit('a')], [false, false, false, true]);
  assert.equal(hit('b'), false);
});
