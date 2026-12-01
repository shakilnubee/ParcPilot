#!/usr/bin/env node
/* FP.consoNonControlables (app.js) : rend visibles les transactions que le contrôle « dépenses pendant
 * congés » ne peut PAS vérifier (date manquante / carte non attribuée à la date / conducteur non rattaché).
 * Générique (aucune liste de fournisseurs), dédoublonné, frais exclus. node tests/unit/conso-non-controlables.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const start = app.indexOf('FP.dedupeConsoTx = (list) =>');
const endMark = "|| 'À compléter');";
const end = app.indexOf(endMark, app.indexOf('FP.consoNonControlableLabel')) + endMark.length;
assert.ok(start > 0 && end > start, 'bloc consoNonControlables introuvable');
const block = app.slice(start, end);

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

// Stub FP : cartes reconnues = { 'CARTE-OK': cond 'cx' } ; une carte à périodes non couvertes = 'CARTE-PER'.
function makeFP() {
  const FP = {
    estFraisConso: (t) => (t && (t.categorie === 'frais' || t.produit === 'FRAIS')),
    cartePeriodesGet: (mapKey, sC) => (String(sC) === 'CARTE-PER' ? [{ from: '2026-01-01' }] : []),
    titulaireCarteALaDate: () => null,            // 'CARTE-PER' : aucune période ne couvre la date
    conducteurParCarteTotal: (sC) => (String(sC) === 'CARTE-OK' ? { key: 'cx', name: 'Megane' } : null),
    conducteurParBadgeUlys: () => null,
  };
  // eslint-disable-next-line no-new-func
  new Function('FP', block)(FP);
  return FP;
}
const FP = makeFP();

// 1) date + carte reconnue → CONTRÔLABLE (absente de la liste) — vaut pour tout prestataire (générique)
t('carte reconnue + date → contrôlable (non listée)', () => {
  const r = FP.consoNonControlables([{ id: '1', carte: 'CARTE-OK', dateTx: '2026-11-15', montantTtc: 50, produit: 'SUPER', fournisseur: 'PRESTA-FICTIF' }]);
  assert.equal(r.length, 0);
});
// 2) date + carte inconnue + pas de nom → 'conducteur'
t('carte inconnue + pas de nom → non contrôlable (conducteur)', () => {
  const r = FP.consoNonControlables([{ id: '2', carte: 'ZZZ', dateTx: '2026-11-15', montantTtc: 10, conducteur: 'À identifier' }]);
  assert.equal(r.length, 1); assert.equal(r[0].raison, 'conducteur');
});
// 3) date + pas de carte + VRAI nom → contrôlable (par nom)
t('nom réel (sans carte) → contrôlable', () => {
  const r = FP.consoNonControlables([{ id: '3', dateTx: '2026-11-15', montantTtc: 10, conducteur: 'Charles' }]);
  assert.equal(r.length, 0);
});
// 4) nom sentinelle « — » → 'conducteur'
t('nom « — » → non contrôlable (conducteur)', () => {
  const r = FP.consoNonControlables([{ id: '4', dateTx: '2026-11-15', montantTtc: 10, conducteur: '—' }]);
  assert.equal(r.length, 1); assert.equal(r[0].raison, 'conducteur');
});
// 5) pas de date → 'date'
t('date manquante → non contrôlable (date)', () => {
  const r = FP.consoNonControlables([{ id: '5', carte: 'CARTE-OK', montantTtc: 10, conducteur: 'Megane' }]);
  assert.equal(r.length, 1); assert.equal(r[0].raison, 'date');
});
// 6) carte avec périodes mais aucune ne couvre la date → 'carte-non-attribuee'
t('carte à périodes non couvertes → non contrôlable (carte-non-attribuee)', () => {
  const r = FP.consoNonControlables([{ id: '6', carte: 'CARTE-PER', dateTx: '2026-11-15', montantTtc: 10 }]);
  assert.equal(r.length, 1); assert.equal(r[0].raison, 'carte-non-attribuee');
});
// 7) frais fournisseur → exclu
t('frais (estFraisConso) → exclu de la liste', () => {
  const r = FP.consoNonControlables([{ id: '7', dateTx: '2026-11-15', montantTtc: 5, categorie: 'frais', conducteur: '' }]);
  assert.equal(r.length, 0);
});
// 8) ré-import / doublon exact → 1 seule ligne (pas de doublon)
t('deux transactions identiques → dédoublonnées (1 ligne)', () => {
  const dup = { carte: 'ZZZ', dateTx: '2026-11-15', montantTtc: 10, produit: 'SUPER', facnum: 'F1', conducteur: '' };
  const r = FP.consoNonControlables([{ id: 'a', ...dup }, { id: 'b', ...dup }]);
  assert.equal(r.length, 1);
});
// 9) libellés lisibles
t('libellés des raisons', () => {
  assert.equal(FP.consoNonControlableLabel('date'), 'Date de transaction manquante');
  assert.equal(FP.consoNonControlableLabel('carte-non-attribuee'), 'Carte non rattachée à cette date');
  assert.equal(FP.consoNonControlableLabel('conducteur'), 'Conducteur non rattaché (carte inconnue)');
});
// 10) snake_case (lecture brute Supabase) : date_tx / montant_ttc
t('tolère snake_case date_tx', () => {
  const r = FP.consoNonControlables([{ id: '10', date_tx: '2026-11-15', montant_ttc: 10, conducteur: '' }]);
  assert.equal(r.length, 1); assert.equal(r[0].raison, 'conducteur'); assert.equal(r[0].date, '2026-11-15');
});

console.log(`\n${ok}/${ok + ko} OK`);
process.exit(ko ? 1 : 0);
