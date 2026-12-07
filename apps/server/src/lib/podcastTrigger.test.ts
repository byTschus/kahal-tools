import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findTriggerText, fmtTime, isTrimmed } from '../lib/podcastTrigger.js';

test('Auslöser-Text ohne und mit Zeiten', () => {
  assert.deepEqual(findTriggerText('Predigt von Kari\n#Podcast', '#podcast'), { found: true });
  assert.deepEqual(findTriggerText('nichts', '#podcast'), { found: false });
  assert.deepEqual(findTriggerText('x #podcast 12:30-55:10 y', '#podcast'), { found: true, range: [750, 3310] });
  assert.deepEqual(findTriggerText('#podcast: 0:12:30 bis 1:02:03', '#podcast'), { found: true, range: [750, 3723] });
  assert.deepEqual(findTriggerText('#podcast 55:10-12:30', '#podcast'), { found: true });
  assert.deepEqual(findTriggerText('egal', ''), { found: false });
});

test('Geschnittenes Video erkennen', () => {
  const b = { actualStart: '2026-12-06T09:00:00Z', actualEnd: '2026-12-06T10:30:00Z' };
  assert.equal(isTrimmed(b, 5400), false);
  assert.equal(isTrimmed(b, 5350), false);
  assert.equal(isTrimmed(b, 2700), true);
  assert.equal(isTrimmed({ actualStart: null, actualEnd: null }, 100), false);
});

test('Zeit formatieren', () => {
  assert.equal(fmtTime(750), '12:30');
  assert.equal(fmtTime(3723), '1:02:03');
});
