#!/usr/bin/env node
/* FP.csv.dateParse (app.js) : les dates d'import (Excel/CSV) au format français ou en n° de série Excel
 * deviennent AAAA-MM-JJ ; une date illisible est rendue telle quelle (signalée « à corriger » par l'import),
 * jamais transformée en vide en silence. node tests/unit/import-dates.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const start = app.indexOf('FP.csv = {');
const end = app.indexOf('\n};\n', start) + 4;
assert.ok(start > 0 && end > start, 'bloc FP.csv introuvable');
const FP = {}; new Function('FP', app.slice(start, end))(FP);
const p = FP.csv.dateParse;

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

t('ISO inchangé', () => assert.equal(p('2026-03-15'), '2026-03-15'));
t('ISO avec heure', () => assert.equal(p('2026-03-15T00:00:00'), '2026-03-15'));
t('JJ/MM/AAAA', () => assert.equal(p('15/03/2026'), '2026-03-15'));
t('J/M/AAAA', () => assert.equal(p('5/3/2026'), '2026-03-05'));
t('JJ-MM-AAAA', () => assert.equal(p('15-03-2026'), '2026-03-15'));
t('JJ.MM.AA', () => assert.equal(p('15.03.26'), '2026-03-15'));
t('n° de série Excel', () => assert.equal(p('46096'), '2026-03-15'));
t('vide → vide', () => assert.equal(p(''), ''));
t('« — » (export) → vide', () => assert.equal(p('—'), ''));
t('date impossible rendue telle quelle', () => assert.equal(p('31/02/2026'), '31/02/2026'));
t('texte rendu tel quel', () => assert.equal(p('mars 2026'), 'mars 2026'));
t('isISODate', () => { assert.ok(FP.csv.isISODate('2026-03-15')); assert.ok(!FP.csv.isISODate('15/03/2026')); });

console.log(`\n${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
