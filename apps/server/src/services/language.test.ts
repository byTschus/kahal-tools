import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countryOf, detectGuestLanguage, tenantLanguage, userLanguage } from './language.js';

const tenant = (country: string | null, timeZone: string, language: string | null = null) => ({ country, timeZone, language });

test('Land aus der IP-Adresse (v4, v6), private Adressen bleiben unbekannt', () => {
  assert.equal(countryOf('84.16.66.164'), 'CH');
  assert.equal(countryOf('::ffff:84.16.66.164'), 'CH');
  assert.equal(countryOf('2001:1600::1'), 'CH');
  assert.equal(countryOf('8.8.8.8'), 'US');
  for (const ip of ['127.0.0.1', '::1', '192.168.1.10', 'unsinn', undefined]) assert.equal(countryOf(ip), null);
});

test('ohne Anmeldung entscheidet das Land, sonst der Browser', () => {
  assert.equal(detectGuestLanguage('84.16.66.164', 'en-US'), 'de');
  assert.equal(detectGuestLanguage('8.8.8.8', 'de-CH'), 'en');
  assert.equal(detectGuestLanguage('127.0.0.1', 'de-CH,de;q=0.9'), 'de');
  assert.equal(detectGuestLanguage('127.0.0.1', 'fr-CH,de;q=0.9'), 'en');
  assert.equal(detectGuestLanguage(undefined, undefined), 'en');
});

test('Sprache der Gemeinde: eigene Wahl, dann Land, dann Zeitzone', () => {
  assert.equal(tenantLanguage(tenant('CH', 'Europe/Zurich')), 'de');
  assert.equal(tenantLanguage(tenant('US', 'Europe/Zurich')), 'en');
  assert.equal(tenantLanguage(tenant(null, 'Europe/Vienna')), 'de');
  assert.equal(tenantLanguage(tenant(null, 'America/Chicago')), 'en');
  assert.equal(tenantLanguage(tenant('CH', 'Europe/Zurich', 'en')), 'en');
  assert.equal(userLanguage({ language: 'en' }, tenant('CH', 'Europe/Zurich')), 'en');
  assert.equal(userLanguage({ language: null }, tenant('DE', 'Europe/Berlin')), 'de');
});
