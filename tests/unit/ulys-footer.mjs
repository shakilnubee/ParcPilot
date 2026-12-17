#!/usr/bin/env node
/* Parseur Ulys : le PIED DE PAGE légal d'ASF (« capital de 29 343 640,56 euros »), imprimé sur chaque
 * page, ne doit JAMAIS être lu comme un montant de péage. Bug réel : 2 transactions valaient 29 343 640,56 €
 * (le footer tombait dans le segment d'une transaction située à un saut de page).
 * node tests/unit/ulys-footer.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const s = app.indexOf('FP.ulys = {'); const e = app.indexOf('\n};', s) + 3;
const block = app.slice(s, e);
const FP = { txCat: () => 'peage', conducteurParBadgeUlys: () => null };
new Function('FP', block)(FP);

const FOOTER = 'ASF : 1973 Boulevard de la Défense 92000 Nanterre Société anonyme au capital de 29 343 640,56 euros RCS Nanterre 572 139 996 APE 5221Z id TVA FR 53 572 139 996';
// Transaction à un SAUT DE PAGE : la ligne de la conso est coupée, le seul montant du segment est le footer.
const text = [
  'ULYS   NET A PAYER TTC   11,50 €',
  'Badge n° 250 04 9355500 00007  Eugénie',
  '10/06/2026 09:36',
  '250 04 211  A7  AVIGNON-N  1  6,50  7,80  1  71,0',
  '10/06/2026 21:26  MARSEILLE EST DORVE',   // conso en bas de page…
  FOOTER,                                     // …suivie du pied de page : seul « montant » du segment
  'Total Badge 250 04 9355500 00007  2 consommation(s)  11,10 € TTC  104,0 km',
].join('\n');

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };
const r = FP.ulys.parse(text);
const tx = r.txConso || [];
t('1re transaction = 7,80 €', () => assert.equal(tx[0] && tx[0].montant, 7.80));
t('transaction au saut de page : JAMAIS 29 343 640,56 (footer ignoré)', () => { const bad = tx.find(x => x.montant != null && x.montant >= 1000); assert.ok(!bad, 'montant aberrant: ' + (bad && bad.montant)); });
t('la conso du saut de page a un montant nul (footer retiré), pas le capital social', () => { const last = tx[tx.length - 1]; assert.ok(last.montant == null || last.montant < 1000); });
console.log(`\n${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
