#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — FIABILITÉ d'une facture prestataire (🟢🟠🔴)
//  (FP.fiabiliteFacture, app.js) — rapprochement détail par transaction vs total facture.
// ----------------------------------------------------------------------------
//  Le client doit voir d'un coup d'œil si les chiffres se recoupent, sans refaire le calcul.
//  Bloc extrait tel quel d'app.js (<fiabfacture>).
//  Usage : node tests/unit/fiabilite-facture.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<fiabfacture>\*\/([\s\S]*?)\/\*<\/fiabfacture>\*\//);
if (!m) { console.error('❌ Bloc <fiabfacture> introuvable dans app.js'); process.exit(1); }
const FP = {};
new Function('FP', m[1])(FP);

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

console.log('\nFiabilité facture (🟢🟠🔴)');

test('détail = total → 🟢 Vérifié', () => {
  const r = FP.fiabiliteFacture({ ttc: 1000, detailSum: 1000, nTx: 12 });
  assert.equal(r.niveau, 'ok'); assert.equal(r.emoji, '🟢'); assert.equal(r.label, 'Vérifié');
});

test('petit manque = frais de gestion (≤ 5 %) → 🟢', () => {
  // Ulys : détail 1703.48 + frais 37.60 = 1741.08 → manque 37.60 (2.2 %) toléré
  const r = FP.fiabiliteFacture({ ttc: 1741.08, detailSum: 1703.48, nTx: 40 });
  assert.equal(r.niveau, 'ok'); assert.equal(r.ecart, -37.6);
});

test('détail dépasse la facture → 🔴 Incohérent (doublon probable)', () => {
  const r = FP.fiabiliteFacture({ ttc: 1000, detailSum: 1250, nTx: 24 });
  assert.equal(r.niveau, 'incoherent'); assert.equal(r.emoji, '🔴'); assert.equal(r.ecart, 250);
});

test('manque important (> 5 %) → 🟠 À compléter', () => {
  const r = FP.fiabiliteFacture({ ttc: 1000, detailSum: 600, nTx: 5 });
  assert.equal(r.niveau, 'partiel'); assert.equal(r.emoji, '🟠'); assert.equal(r.label, 'À compléter');
});

test('aucune transaction → 🟠 Sans détail (récapitulatif, non 🔴)', () => {
  const r = FP.fiabiliteFacture({ ttc: 1000, detailSum: 0, nTx: 0 });
  assert.equal(r.niveau, 'sans-detail'); assert.equal(r.emoji, '🟠'); assert.equal(r.label, 'Sans détail');
});

test('tolérance haute = arrondis (quelques centimes au-dessus) reste 🟢', () => {
  const r = FP.fiabiliteFacture({ ttc: 1000, detailSum: 1000.01, nTx: 10 });
  assert.equal(r.niveau, 'ok');
});

test('petite facture : 2 € de manque absolu toléré même si > 5 %', () => {
  // ttc 30 € : 5 % = 1,50 € < 2 € → plancher 2 € s'applique
  const r = FP.fiabiliteFacture({ ttc: 30, detailSum: 28.2, nTx: 2 });
  assert.equal(r.niveau, 'ok');
});

test('entrées vides → sans-detail, pas de crash', () => {
  const r = FP.fiabiliteFacture({});
  assert.equal(r.niveau, 'sans-detail'); assert.equal(r.ttc, 0);
});

console.log('\n' + (ko === 0 ? '✅ TOUS LES TESTS PASSENT (' + ok + ')' : '❌ ' + ko + ' échec(s) sur ' + (ok + ko)));
process.exit(ko === 0 ? 0 : 1);
