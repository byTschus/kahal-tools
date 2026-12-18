import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateAddress, resolvePublicHost, safeFetch } from './safeFetch.js';

test('private und reservierte Adressen werden erkannt', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '2a00:1450:4001::1']) assert.equal(isPrivateAddress(ip), false, ip);
});

test('interne Ziele und fremde Protokolle werden abgelehnt', async () => {
  for (const url of ['http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/', 'file:///etc/passwd', 'ftp://example.com/', 'http://user:pw@example.com/']) {
    await assert.rejects(safeFetch(url, { what: 'Test', maxBytes: 1000 }), url);
  }
});

test('FTP-Server: interne Ziele werden abgelehnt, geprüft wird die tatsächliche Adresse', async () => {
  for (const host of ['127.0.0.1', '[::1]', 'localhost', '10.0.0.5']) await assert.rejects(resolvePublicHost(host), /nicht erlaubt/, host);
  assert.equal(await resolvePublicHost('8.8.8.8'), '8.8.8.8');
  await assert.rejects(resolvePublicHost('  '), /Adresse fehlt/);
});

