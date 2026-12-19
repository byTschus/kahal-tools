import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '@prisma/client';
import { HttpError, publicMessage } from './http.js';

test('Interne Fehler erscheinen ohne Details, verständliche Meldungen bleiben', () => {
  const db = new Prisma.PrismaClientInitializationError("Can't reach database server at `localhost:3306` in C:\\Repos\\app\\src\\routes\\auth.ts", '6.19.3');
  assert.doesNotMatch(publicMessage(db), /localhost|Repos|auth\.ts/);
  assert.doesNotMatch(publicMessage(new TypeError("Cannot read properties of undefined (reading 'id')")), /undefined/);
  assert.equal(publicMessage(new HttpError(400, 'Die Adresse wurde nicht gefunden')), 'Die Adresse wurde nicht gefunden');
  assert.equal(publicMessage(new Error('530 Login incorrect.')), '530 Login incorrect.');
});
