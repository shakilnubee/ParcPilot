#!/usr/bin/env node
/* Règle PARTAGÉE « carburant incompatible » (app.js) : FP.carburantDeProduit / FP.familleCarburantVeh /
 * FP.carburantCompatibilite + intégration dans FP.totalFleetAnomaliesTx (vehFuelOf injecté).
 * Vérifie : normalisation produit multi-prestataires (Gazole/Diesel/B7/GO/EURO 95…), compatibilité
 * selon le carburant du VÉHICULE, « À vérifier » si véhicule incertain, péage/lavage ignorés,
 * idempotence (mêmes clés au ré-import). Même règle pour Total, DKV et un prestataire fictif.
 *   node tests/unit/carburant-incompatible.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
function sliceFn(name) {
  const start = app.indexOf('FP.' + name + ' = function');
  assert.ok(start > 0, 'FP.' + name + ' introuvable');
  const end = app.indexOf('\n};', start) + 3;
  return app.slice(start, end);
}
const body = ['normCarburant', 'carburantDeProduit', 'familleCarburantVeh', 'carburantCompatibilite',
  'txCat', 'tfSeuils', 'totalFleetAnomaliesTx'].map(sliceFn).join('\n');

const FP = {
  euro: (v) => (v == null ? '—' : Number(v).toFixed(2).replace('.', ',') + ' €'),
  dateNum: (d) => d || '',
  normPrenom: (n) => String(n || '').toLowerCase().trim().split(/\s+/)[0],
  immatFmt: (p) => p,
  settings: { get: () => ({}) },
};
// eslint-disable-next-line no-new-func
new Function('FP', body)(FP);

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

// ── 1) Normalisation du LIBELLÉ produit (même résultat Total / DKV / libellés étrangers) ──
t('produit → diesel : Gazole/Diesel/B7/GO/GNR/Gasolio', () => {
  ['Gazole', 'DIESEL', 'B7', 'GO', 'GNR', 'Gasolio', 'Gazole B7'].forEach(p =>
    assert.equal(FP.carburantDeProduit(p), 'diesel', p));
});
t('produit → essence : SUPER/EURO 95/SP98/E10/Sans plomb/Benzine', () => {
  ['SUPER', 'EURO 95 (SUPER)', 'EURO 98 (SUPER PLUS)', 'SP98', 'E10', 'Sans plomb 95', 'Benzine'].forEach(p =>
    assert.equal(FP.carburantDeProduit(p), 'essence', p));
});
t('produit → additif / gpl / ambigu', () => {
  assert.equal(FP.carburantDeProduit('AdBlue'), 'additif');
  assert.equal(FP.carburantDeProduit('GPL'), 'gpl');
  assert.equal(FP.carburantDeProduit('Lavage premium'), null);
});

// ── 2) Famille carburant d'un VÉHICULE (via normCarburant) ──
t('véhicule : Diesel/Essence/Hybride/Électrique/GPL', () => {
  assert.equal(FP.familleCarburantVeh('Diesel'), 'diesel');
  assert.equal(FP.familleCarburantVeh('Gazole'), 'diesel');
  assert.equal(FP.familleCarburantVeh('Essence'), 'essence');
  assert.equal(FP.familleCarburantVeh('Essence / Hybride'), 'essence');
  assert.equal(FP.familleCarburantVeh('Hybride'), 'essence');
  assert.equal(FP.familleCarburantVeh('Électrique'), 'elec');
  assert.equal(FP.familleCarburantVeh('GPL'), 'gaz');
  assert.equal(FP.familleCarburantVeh(''), null);
});

// ── 3) Verdict de compatibilité (matrice) ──
t('gazole : OK seulement sur un diesel', () => {
  assert.equal(FP.carburantCompatibilite('diesel', 'diesel', 'certain'), 'ok');
  assert.equal(FP.carburantCompatibilite('diesel', 'essence', 'certain'), 'incompatible');
  assert.equal(FP.carburantCompatibilite('diesel', 'elec', 'certain'), 'incompatible');
});
t('essence : OK sur essence/GPL, incompatible sur diesel', () => {
  assert.equal(FP.carburantCompatibilite('essence', 'essence', 'certain'), 'ok');
  assert.equal(FP.carburantCompatibilite('essence', 'gaz', 'certain'), 'ok');
  assert.equal(FP.carburantCompatibilite('essence', 'diesel', 'certain'), 'incompatible');
});
t('véhicule incertain : gazole → vérifier, essence → skip (pas de bruit)', () => {
  assert.equal(FP.carburantCompatibilite('diesel', null, 'inconnu'), 'verifier');
  assert.equal(FP.carburantCompatibilite('diesel', 'essence', 'ambigu'), 'verifier');
  assert.equal(FP.carburantCompatibilite('essence', null, 'inconnu'), 'skip');
  assert.equal(FP.carburantCompatibilite('gpl', 'essence', 'certain'), 'skip');
});

// ── 4) Intégration : MÊME alerte pour Total, DKV, prestataire fictif (vehFuelOf injecté) ──
const mkTx = (o) => Object.assign({ categorie: 'carburant', facnum: 'F1', mois: (o.date_tx || '').slice(0, 7) }, o);
// Carburant du véhicule du conducteur, à la date — simulé (en prod : fiche + affectations).
const VEH = { AHMED: { famille: 'essence' }, DIESELGUY: { famille: 'diesel' }, INCONNU: null };
const resolver = (t2) => { const v = VEH[t2.conducteur]; return v ? { famille: v.famille, plaque: 'AA-123-BB', statut: 'certain' } : { famille: null, plaque: '', statut: 'inconnu' }; };

function alertes(tx) { return FP.totalFleetAnomaliesTx(tx, { vehFuelOf: resolver }).filter(a => a.carbIncompat || a.carbVerif); }

t('gazole sur véhicule essence (Total) → Carburant incompatible', () => {
  const a = alertes([mkTx({ conducteur: 'AHMED', produit: 'Gazole', montant_ttc: 70, date_tx: '2026-11-12', facnum: 'TOTAL-1' })]);
  assert.equal(a.length, 1); assert.ok(a[0].carbIncompat);
  assert.equal(a[0].carbIncompat.vehLbl, 'Essence'); assert.equal(a[0].conducteur, 'AHMED'); assert.equal(a[0].montant, 70);
});
t('MÊME achat via DKV (produit « B7 ») → MÊME alerte', () => {
  const a = alertes([mkTx({ conducteur: 'AHMED', produit: 'B7', montant_ttc: 70, date_tx: '2026-11-12', facnum: 'DKV-1' })]);
  assert.equal(a.length, 1); assert.ok(a[0].carbIncompat);
});
t('MÊME achat via prestataire fictif (produit « DIESEL ») → MÊME alerte', () => {
  const a = alertes([mkTx({ conducteur: 'AHMED', produit: 'DIESEL', montant_ttc: 70, date_tx: '2026-11-12', facnum: 'SHELL-1' })]);
  assert.equal(a.length, 1); assert.ok(a[0].carbIncompat);
});
t('plein COMPATIBLE (essence sur essence) → aucune alerte', () => {
  assert.equal(alertes([mkTx({ conducteur: 'AHMED', produit: 'EURO 95 (SUPER)', montant_ttc: 60, date_tx: '2026-11-13' })]).length, 0);
});
t('gazole sur un VRAI diesel → aucune alerte (changement de comportement voulu)', () => {
  assert.equal(alertes([mkTx({ conducteur: 'DIESELGUY', produit: 'Gazole', montant_ttc: 80, date_tx: '2026-11-14' })]).length, 0);
});
t('gazole sur véhicule NON identifié → « À vérifier »', () => {
  const a = alertes([mkTx({ conducteur: 'INCONNU', produit: 'Gazole', montant_ttc: 50, date_tx: '2026-11-15' })]);
  assert.equal(a.length, 1); assert.ok(a[0].carbVerif);
});
t('péage / lavage ne déclenchent PAS d\'alerte carburant', () => {
  const a = alertes([
    mkTx({ conducteur: 'AHMED', categorie: 'peage', produit: 'Péage A1', montant_ttc: 12, date_tx: '2026-11-16' }),
    mkTx({ conducteur: 'AHMED', categorie: 'lavage', produit: 'Lavage', montant_ttc: 9, date_tx: '2026-11-16' }),
  ]);
  assert.equal(a.length, 0);
});
t('idempotence : même transaction 2× → MÊME clé (1 seule alerte en aval)', () => {
  const tx = mkTx({ conducteur: 'AHMED', produit: 'Gazole', montant_ttc: 70, date_tx: '2026-11-12', facnum: 'DKV-9' });
  const a = alertes([tx, Object.assign({}, tx)]);
  assert.equal(new Set(a.map(x => x.key)).size, 1, 'clé stable → dédupliqué en aval');
});

console.log(`\n${ko ? '❌' : '✅'} carburant-incompatible : ${ok} ok, ${ko} ko\n`);
process.exit(ko ? 1 : 0);
