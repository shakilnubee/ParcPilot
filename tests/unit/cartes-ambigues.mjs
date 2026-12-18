#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — DÉTECTION « carte non reliée portant plusieurs noms » (FP.cartesAmbigues, app.js)
// ----------------------------------------------------------------------------
//  Signale (sans jamais fusionner en silence) une carte/badge qui porte DEUX noms différents dans les
//  relevés alors qu'elle n'est reliée à aucune fiche (ex. « CONU » puis « Guangyue » sur la carte 9574).
//  Bloc extrait tel quel (<cartesambigues>).  Usage : node tests/unit/cartes-ambigues.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<cartesambigues>\*\/([\s\S]*?)\/\*<\/cartesambigues>\*\//);
if (!m) { console.error('❌ Bloc <cartesambigues> introuvable dans app.js'); process.exit(1); }
const FP = {};
FP.normCarte = (s) => (s == null ? '' : String(s)).toUpperCase().replace(/[^A-Z0-9]/g, '');
new Function('FP', m[1])(FP);

const jamais = () => false;                 // aucune carte reliée
let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

console.log('\nDétection cartes ambiguës (non reliées, 2 noms)');

test('carte 9574 avec « CONU » et « Guangyue » (non reliée) → signalée', () => {
  const tx = [
    { carte: '9574', conducteur: 'CONU', montantTtc: 100 },
    { carte: '9574', conducteur: 'Guangyue', montantTtc: 50 },
  ];
  const r = FP.cartesAmbigues(tx, jamais);
  assert.equal(r.length, 1);
  assert.equal(r[0].carte, '9574');
  assert.equal(r[0].nbTx, 2);
  assert.equal(r[0].ttc, 150);
  assert.equal(r[0].noms.length, 2);
});

test('même carte reliée à une fiche → NON signalée', () => {
  const tx = [
    { carte: '9574', conducteur: 'CONU', montantTtc: 100 },
    { carte: '9574', conducteur: 'Guangyue', montantTtc: 50 },
  ];
  const r = FP.cartesAmbigues(tx, (c) => c === '9574');   // 9574 est reliée
  assert.equal(r.length, 0);
});

test('un seul nom (variantes de casse/format) → NON signalée', () => {
  const tx = [
    { carte: '0030', conducteur: 'Guerric', montantTtc: 10 },
    { carte: '0030 2', conducteur: 'GUERRIC', montantTtc: 20 },  // même carte nettoyée? non, mais même nom
    { carte: '0030', conducteur: 'Guerric LENOIR', montantTtc: 5 }, // 1er mot = guerric
  ];
  const r = FP.cartesAmbigues(tx, jamais);
  // '0030' : un seul nom normalisé (guerric) → rien ; '00302' : un seul nom (guerric) → rien
  assert.equal(r.length, 0);
});

test('deux cartes ambiguës → triées par TTC décroissant', () => {
  const tx = [
    { carte: 'AAA', conducteur: 'X', montantTtc: 10 },
    { carte: 'AAA', conducteur: 'Y', montantTtc: 10 },
    { carte: 'BBB', conducteur: 'P', montantTtc: 100 },
    { carte: 'BBB', conducteur: 'Q', montantTtc: 100 },
  ];
  const r = FP.cartesAmbigues(tx, jamais);
  assert.equal(r.length, 2);
  assert.equal(r[0].carte, 'BBB');   // 200 > 20
  assert.equal(r[1].carte, 'AAA');
});

test('transactions sans carte → ignorées (pas de faux positif)', () => {
  const tx = [
    { carte: '', conducteur: 'A', montantTtc: 10 },
    { carte: '', conducteur: 'B', montantTtc: 10 },
  ];
  assert.equal(FP.cartesAmbigues(tx, jamais).length, 0);
});

test('entrées vides → []', () => {
  assert.deepEqual(FP.cartesAmbigues([], jamais), []);
  assert.deepEqual(FP.cartesAmbigues(null, jamais), []);
});

console.log('\n' + (ko === 0 ? '✅ TOUS LES TESTS PASSENT (' + ok + ')' : '❌ ' + ko + ' échec(s) sur ' + (ok + ko)));
process.exit(ko === 0 ? 0 : 1);
