#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — PLAFOND IA PAR SOCIÉTÉ : état d'affichage (FP.iaQuota.etat, app.js)
// ----------------------------------------------------------------------------
//  Garde-fou de coût : compteur mensuel de scans IA par société, alerte à 80 %,
//  coupure (suspendu) à 100 %. Le COMPTAGE/COUPURE est serveur (fp_ia_consommer) ;
//  ce test couvre la LOGIQUE D'ÉTAT partagée (affichage + cohérence des seuils).
//  Bloc extrait tel quel (<iaquota>).  Usage : node tests/unit/ia-quota.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<iaquota>\*\/([\s\S]*?)\/\*<\/iaquota>\*\//);
if (!m) { console.error('❌ Bloc <iaquota> introuvable dans app.js'); process.exit(1); }

function makeFP() {
  const FP = {};
  new Function('FP', m[1])(FP);
  return FP;
}

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };
console.log('\nPlafond IA par société — état d\'affichage (FP.iaQuota.etat)');

test('défaut exposé = 1000', () => {
  const FP = makeFP();
  assert.equal(FP.IA_PLAFOND_DEFAUT, 1000);
});

test('usage normal (300/1000) → OK, pas d\'alerte, pas de coupure', () => {
  const FP = makeFP();
  const e = FP.iaQuota.etat(300, 1000);
  assert.equal(e.pct, 30); assert.equal(e.alerte, false); assert.equal(e.suspendu, false); assert.equal(e.illimite, false);
});

test('seuil 80 % atteint → alerte (mais pas coupé)', () => {
  const FP = makeFP();
  const e = FP.iaQuota.etat(800, 1000);
  assert.equal(e.pct, 80); assert.equal(e.alerte, true); assert.equal(e.suspendu, false);
});

test('juste sous 80 % → pas encore d\'alerte', () => {
  const FP = makeFP();
  const e = FP.iaQuota.etat(799, 1000);
  assert.equal(e.alerte, false); assert.equal(e.suspendu, false);
});

test('plafond atteint (1000/1000) → suspendu (coupé), plus d\'alerte', () => {
  const FP = makeFP();
  const e = FP.iaQuota.etat(1000, 1000);
  assert.equal(e.suspendu, true); assert.equal(e.alerte, false); assert.equal(e.pct, 100);
});

test('au-delà du plafond (1200/1000) → suspendu', () => {
  const FP = makeFP();
  const e = FP.iaQuota.etat(1200, 1000);
  assert.equal(e.suspendu, true);
});

test('plafond 0 ou absent → illimité (jamais de coupure)', () => {
  const FP = makeFP();
  for (const p of [0, null, undefined, NaN, -5]) {
    const e = FP.iaQuota.etat(5000, p);
    assert.equal(e.illimite, true, 'plafond ' + p + ' doit être illimité');
    assert.equal(e.suspendu, false, 'plafond ' + p + ' ne coupe jamais');
    assert.equal(e.pct, null);
  }
});

test('compteur négatif/invalide → ramené à 0, pas de crash', () => {
  const FP = makeFP();
  const e = FP.iaQuota.etat(-10, 1000);
  assert.equal(e.compteur, 0); assert.equal(e.pct, 0); assert.equal(e.suspendu, false);
});

console.log('\n' + (ko === 0 ? '✅ TOUS LES TESTS PASSENT (' + ok + ')' : '❌ ' + ko + ' échec(s) sur ' + (ok + ko)));
process.exit(ko === 0 ? 0 : 1);
