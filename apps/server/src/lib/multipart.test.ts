import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectImageType } from './multipart.js';

const pad = (b: number[]) => Buffer.concat([Buffer.from(b), Buffer.alloc(16)]);

test('Bildtyp anhand des Inhalts', () => {
  assert.equal(detectImageType(pad([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(detectImageType(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png');
  assert.equal(detectImageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'binary')), 'image/webp');
  assert.equal(detectImageType(Buffer.from('\0\0\0\x18ftypheic\0\0\0\0', 'binary')), 'image/heic');
});

test('Andere Dateien werden abgelehnt', () => {
  assert.equal(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectImageType(Buffer.from('%PDF-1.7 aaaaaaaaaaaa')), null);
  assert.equal(detectImageType(Buffer.from('<html><script>alert(1)</script>')), null);
  assert.equal(detectImageType(Buffer.from([0xff, 0xd8])), null);
});
