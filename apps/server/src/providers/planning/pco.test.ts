import '../../lib/testEnv.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pcoProvider } from './pco.js';

test('Anmeldung bei Planning Center lässt das Konto wählen (Wechsel zwischen Gemeinden)', () => {
  const url = new URL(pcoProvider.getAuthorizeUrl('s1', 'https://tools.example.org/auth/pco/callback', { clientId: 'id', clientSecret: 'x' }));
  assert.equal(url.searchParams.get('prompt'), 'select_account');
  assert.equal(url.searchParams.get('state'), 's1');
});
