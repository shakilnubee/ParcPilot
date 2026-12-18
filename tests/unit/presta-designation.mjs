#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — DÉSIGNATION + PÉRIODE canoniques des factures prestataires
//  (FP.prestaFactureDesc / prestaFacturePeriode / moisLabelFr, app.js)
// ----------------------------------------------------------------------------
//  Garantit un libellé HOMOGÈNE quel que soit le canal d'import (fini « Péages Ulys (télépéage) »
//  vs « Péages Ulys — Octobre 2026 »). Bloc extrait tel quel d'app.js (<prestadesc>).
//  Usage : node tests/unit/presta-designation.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<prestadesc>\*\/([\s\S]*?)\/\*<\/prestadesc>\*\//);
if (!m) { console.error('❌ Bloc <prestadesc> introuvable dans app.js'); process.exit(1); }
const FP = {};
new Function('FP', m[1])(FP);

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

console.log('\nDésignation & période canoniques (prestataires)');

test('Ulys (péage) → « Péages Ulys — Novembre 2026 »', () => {
  assert.equal(FP.prestaFactureDesc({ prestaNom: 'Ulys', categorie: 'peage', mois: '2026-11' }), 'Péages Ulys — Novembre 2026');
});

test('un télépéage reconnu même sans catégorie explicite', () => {
  assert.equal(FP.prestaFactureDesc({ prestaNom: 'Ulys', mois: '2026-10' }), 'Péages Ulys — Octobre 2026');
});

test('carburant (TotalEnergies) → « Carburant & services flotte — TotalEnergies — Mois »', () => {
  assert.equal(FP.prestaFactureDesc({ prestaNom: 'TotalEnergies', categorie: 'carburant', mois: '2026-11' }), 'Carburant & services flotte — TotalEnergies — Novembre 2026');
});

test('autre prestataire péage (générique) garde son nom', () => {
  assert.equal(FP.prestaFactureDesc({ prestaNom: 'Eurotoll', categorie: 'peage', mois: '2026-09' }), 'Péages Eurotoll — Septembre 2026');
});

test('date de période = 1er du mois de consommation', () => {
  assert.equal(FP.prestaFacturePeriode('2026-11'), '2026-11-01');
  assert.equal(FP.prestaFacturePeriode(''), null);
});

test('moisLabelFr robuste', () => {
  assert.equal(FP.moisLabelFr('2026-01'), 'Janvier 2026');
  assert.equal(FP.moisLabelFr('2026-12'), 'Décembre 2026');
  assert.equal(FP.moisLabelFr(''), '');
});

test('mois absent → libellé sans période (pas de « — undefined »)', () => {
  assert.equal(FP.prestaFactureDesc({ prestaNom: 'Ulys', categorie: 'peage' }), 'Péages Ulys');
});

console.log('\n' + (ko === 0 ? '✅ TOUS LES TESTS PASSENT (' + ok + ')' : '❌ ' + ko + ' échec(s) sur ' + (ok + ko)));
process.exit(ko === 0 ? 0 : 1);
