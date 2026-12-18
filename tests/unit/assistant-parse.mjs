#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — ASSISTANT IA : parseur langage naturel (FP.assistant._parse, app.js)
// ----------------------------------------------------------------------------
//  Le parseur CLIENT comprend les questions courantes SANS IA (gratuit, privé).
//  On teste la reconnaissance d'intention + l'extraction plaque/période (pures).
//  Bloc extrait tel quel (<assistant-parse>).  Usage : node tests/unit/assistant-parse.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<assistant-parse>\*\/([\s\S]*?)\/\*<\/assistant-parse>\*\//);
if (!m) { console.error('❌ Bloc <assistant-parse> introuvable dans app.js'); process.exit(1); }

const FP = {};
new Function('FP', m[1])(FP);
const A = FP.assistant;

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };
const intent = (q) => { const p = A._parse(q); return p && p.intent; };
console.log('\nAssistant — reconnaissance d\'intention (parseur client)');

test('amendes à payer (variantes)', () => {
  assert.equal(intent('Combien d\'amendes à payer ?'), 'amendes');
  assert.equal(intent('amendes impayées'), 'amendes');
  assert.equal(intent('il reste combien d\'amendes à régler'), 'amendes');
});
test('coût carburant', () => {
  assert.equal(intent('coût carburant ce mois'), 'carburant');
  assert.equal(intent('combien de péages en novembre'), 'carburant');
});
test('CT / contrôle technique', () => {
  assert.equal(intent('quels véhicules ont un CT bientôt'), 'ct');
  assert.equal(intent('contrôle technique à venir'), 'ct');
});
test('révisions', () => {
  assert.equal(intent('révisions à prévoir'), 'revisions');
});
test('taille de la flotte', () => {
  assert.equal(intent('combien de véhicules'), 'flotte');
  assert.equal(intent('taille de la flotte'), 'flotte');
});
test('dépenses du mois', () => {
  assert.equal(intent('coût de la flotte ce mois'), 'cout_mois');
  assert.equal(intent('dépenses totales du mois'), 'cout_mois');
});
test('top conducteur amendes', () => {
  assert.equal(intent('qui a le plus d\'amendes'), 'top_amendes');
});
test('coût d\'un véhicule (plaque) → cout_vehicule + plaque extraite', () => {
  const p = A._parse('coût du GP-795-YL');
  assert.equal(p.intent, 'cout_vehicule');
  assert.equal(A._plaqueRaw('coût du GP-795-YL'), 'GP-795-YL');
});
test('qui conduit (plaque) → qui_conduit', () => {
  assert.equal(intent('qui conduit le HL-724-CD ?'), 'qui_conduit');
});
test('plaque sans tiret / minuscule reconnue', () => {
  assert.ok(A._plaqueRaw('cout du gp795yl'));          // format collé
  assert.equal(intent('qui conduit gp 795 yl'), 'qui_conduit');
});
test('question hors périmètre → null (repli IA)', () => {
  assert.equal(A._parse('raconte-moi une blague'), null);
  assert.equal(A._parse(''), null);
});
test('dernière facture d\'un fournisseur → derniere_facture + fournisseur extrait', () => {
  const p = A._parse('donne moi la dernière facture de Total');
  assert.equal(p.intent, 'derniere_facture');
  assert.equal(p.fournisseur, 'total');
});
test('combien dépensé chez un fournisseur → depense_fournisseur', () => {
  const p = A._parse('combien dépensé chez DKV cette année');
  assert.equal(p.intent, 'depense_fournisseur');
  assert.equal(p.fournisseur, 'dkv');            // « cette année » retiré du nom
});
test('coût des sinistres → sinistres_cout', () => {
  assert.equal(A._parse('coût des sinistres cette année').intent, 'sinistres_cout');
  assert.equal(A._parse('combien m\'ont coûté les sinistres').intent, 'sinistres_cout');
});
test('prime d\'assurance → assurance_prime', () => {
  assert.equal(A._parse('prime d\'assurance annuelle').intent, 'assurance_prime');
  assert.equal(A._parse('combien coûte l\'assurance de la flotte').intent, 'assurance_prime');
});
test('les fournisseurs ne cassent pas amendes/coût (pas de faux positif)', () => {
  assert.equal(A._parse('combien d\'amendes à payer').intent, 'amendes');
  assert.equal(A._parse('coût de la flotte ce mois').intent, 'cout_mois');
});
test('nouvelles intentions présentes au catalogue (pour le repli IA)', () => {
  const ids = A.CATALOGUE.map(c => c.id);
  ['derniere_facture', 'depense_fournisseur', 'sinistres_cout', 'assurance_prime'].forEach(id =>
    assert.ok(ids.includes(id), 'catalogue manque ' + id));
});

console.log('\nAssistant — extraction de période');
const periode = (q, now) => A._periode(A._norm(q), now);
test('« ce mois » → mois courant', () => {
  const r = periode('ce mois', new Date(2026, 10, 15)); // nov 2026
  assert.equal(r.ym, '2026-11');
});
test('« mois dernier » → mois précédent', () => {
  const r = periode('le mois dernier', new Date(2026, 0, 10)); // jan 2026 → déc 2025
  assert.equal(r.ym, '2025-12');
});
test('nom de mois + année explicite', () => {
  const r = periode('en novembre 2026', new Date(2026, 11, 1));
  assert.equal(r.ym, '2026-11');
});
test('nom de mois futur sans année → année précédente', () => {
  const r = periode('en novembre', new Date(2026, 0, 15)); // on est en janvier → novembre = 2025
  assert.equal(r.ym, '2025-11');
});
test('année seule → période annuelle', () => {
  const r = periode('en 2025', new Date(2026, 5, 1));
  assert.equal(r.year, 2025); assert.equal(r.ym, undefined);
});
test('aucune période → null', () => {
  assert.equal(periode('coût carburant', new Date(2026, 5, 1)), null);
});

console.log('\n' + (ko === 0 ? '✅ TOUS LES TESTS PASSENT (' + ok + ')' : '❌ ' + ko + ' échec(s) sur ' + (ok + ko)));
process.exit(ko === 0 ? 0 : 1);
