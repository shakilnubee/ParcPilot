#!/usr/bin/env node
/* Parseur Ulys — lecture des montants par transaction (FP.ulys.parse) :
 *  (1) PIED DE PAGE légal ASF (« capital de 29 343 640,56 euros ») jamais lu comme un péage ;
 *  (2) PÉAGE : date + montants (HT puis TTC) sur la MÊME ligne → TTC = 2e montant ;
 *  (3) PARKING (INDIGO/SAEMES) : la date ne porte pas le montant, il est sur la ligne PRÉCÉDENTE
 *      → avant, tous les parkings étaient décalés d'un cran (05/06 prenait le montant du 10/06, le
 *      dernier prenait le total). Bugs réels : 29 343 640,56 € et parkings décalés.
 * node tests/unit/ulys-footer.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const s = app.indexOf('FP.ulys = {'); const e = app.indexOf('\n};', s) + 3;
const FP = { txCat: () => 'peage', conducteurParBadgeUlys: () => null };
new Function('FP', app.slice(s, e))(FP);

const FOOTER = 'ASF : 1973 Boulevard de la Défense 92000 Nanterre Société anonyme au capital de 29 343 640,56 euros RCS Nanterre 572 139 996 APE 5221Z id TVA FR 53 572 139 996';
// Texte reconstruit PAR POSITION (comme FP.ulys.pdfToText) : péage = 1 ligne date+montants ;
// parking = « INDIGO » puis « HT TTC » puis la date (montant AVANT la date).
const text = [
  'ULYS   NET A PAYER TTC   11,50 €',
  'Badge n° 250 04 9355500 00007  Eugénie',
  '09/06/2026 09:08 1 15,42 18,50 1 177,6',       // péage → 18,50
  '10/06/2026 09:36 1 6,50 7,80 1 71,0',          // péage → 7,80
  FOOTER,                                          // pied de page au saut de page → ignoré
  '11/06/2026 13:00 1 11,33 13,60 1 123,0',        // péage → 13,60
  'Total 52 consommation(s) 315,60 2752,6',
  'Consommations parking',
  'Parking V Km Obs.***',
  'INDIGO',
  '11,25 13,50 1',                                 // montant du 05/06 (ligne AVANT la date)
  '05/06/2026 17:23 NICE CC ETOILE',               // parking → 13,50
  'INDIGO',
  '2,75 3,30 1',                                   // montant du 15/06
  '15/06/2026 21:26 MARSEILLE EST DORVE',          // parking → 3,30
  'INDIGO',
  '10,00 12,00 1',                                 // montant du 25/06
  '25/06/2026 16:54 NICE CC ETOILE',               // parking → 12,00
  'Total 3 Consommation(s) 28,80',
  'Total Badge 250 04 9355500 00007  55 consommation(s)  344,40 € TTC  2752,6 km',
].join('\n');

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };
const tx = (FP.ulys.parse(text).txConso || []);
const byDate = (d) => tx.filter(x => x.date === d).map(x => x.montant);

t('aucun montant aberrant (footer ASF ignoré)', () => assert.ok(!tx.some(x => x.montant != null && x.montant >= 1000)));
t('péage 09/06 = 18,50 (date+montant même ligne)', () => assert.deepEqual(byDate('2026-06-09'), [18.50]));
t('péage 10/06 = 7,80', () => assert.deepEqual(byDate('2026-06-10'), [7.80]));
t('péage 11/06 = 13,60 (après le footer)', () => assert.deepEqual(byDate('2026-06-11'), [13.60]));
t('parking 05/06 = 13,50 (montant lu sur la ligne précédente, plus de décalage)', () => assert.deepEqual(byDate('2026-06-05'), [13.50]));
t('parking 15/06 = 3,30', () => assert.deepEqual(byDate('2026-06-15'), [3.30]));
t('parking 25/06 = 12,00 (pas le total 28,80)', () => assert.deepEqual(byDate('2026-06-25'), [12.00]));
t('somme parkings = 28,80 € (= total parking du relevé)', () => assert.equal(13.50 + 3.30 + 12.00, 28.80));

console.log(`\n${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
