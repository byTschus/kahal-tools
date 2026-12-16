import '../lib/testEnv.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { readTable } from './visitorImport.js';

// exceljs läuft mit neueren Unterpaketen als vorgesehen ("overrides" in package.json): Schreiben und Lesen absichern
test('Excel-Datei schreiben (Export) und wieder einlesen (Import)', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Erfassungen');
  ws.addRow(['Datum', 'Saal', 'Bemerkung']);
  ws.addRow([new Date('2026-01-04T00:00:00Z'), 80, 'Tür & Töne']);
  const table = await readTable('besucher.xlsx', Buffer.from(await wb.xlsx.writeBuffer()));
  assert.deepEqual(table[0], ['Datum', 'Saal', 'Bemerkung']);
  assert.equal((table[1][0] as Date).toISOString(), '2026-01-04T00:00:00.000Z');
  assert.deepEqual(table[1].slice(1), [80, 'Tür & Töne']);
});
