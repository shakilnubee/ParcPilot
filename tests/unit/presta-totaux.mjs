#!/usr/bin/env node
/* Lecture des TOTAUX d'un relevé prestataire (app.js) — régressions réelles :
 *  • DKV (autoliquidation TVA 0%) : on lit le montant FACTURÉ (= TTC), JAMAIS la « Valeur de
 *    référence HT » d'avant remise/frais de service (bug « HT 1 291,46 ≠ TTC 1 311,77 »).
 *  • Ulys : HT = somme de TOUTES les bases HT du tableau « Répartition TVA », Y COMPRIS celles à 0 %
 *    (bug « HT 1 800,99 » au lieu de « 1 821,79 », la base à 0 % de 20,80 étant oubliée).
 * node tests/unit/presta-totaux.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
function extractObj(marker) {
  const s = app.indexOf(marker);
  assert.ok(s > 0, marker + ' introuvable');
  const e = app.indexOf('\n};', s) + 3;
  return app.slice(s, e);
}
const dkvBlock = extractObj('FP.dkv = {');
const ulysBlock = extractObj('FP.ulys = {');

// Stub FP minimal (pas de réseau, pas de pdf.js — on fournit le texte « déjà reconstruit »).
function makeFP() {
  const FP = { txCat: () => 'peage', conducteurParBadgeUlys: () => null, _parseDateLue: (d) => d };
  // eslint-disable-next-line no-new-func
  new Function('FP', dkvBlock + '\n' + ulysBlock)(FP);
  return FP;
}
const FP = makeFP();

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

// ─────────────────────────── DKV ───────────────────────────
// Texte reconstruit : 1 transaction + « Relevé des sommes totales » (grand total) + « Statistiques TVA ».
// réf HT = 1 291,46 (avant remise −2,97 + frais +23,28) ; VALEUR TOTALE HT = TTC = 1 311,77.
const DKV_STAT = [
  'Numéro de facture : 26/656641225/001',
  'Date de facturation : 08.12.2026',
  'CARD NO.: 704310.0115104344 VEHICLE: SHAOHUI',
  '01.12.2026 TOTALENERGIES PONTAULT-C 1321049 5069 23200 EURO 98 (SUPER PLUS) 0038 LTR 54,040 2,2659 1,8882 122,45 102,04 -0,54 1,84 103,34 0,00 103,34',
  'Relevé des sommes totales par type de prestation avec 0,00% TVA.',
  '» 1.549,75 1.291,46 -2,97 23,28 1.311,77 0,00 1.311,77',
  'Statistiques TVA :',
  '0,00 % 1.311,77 0,00 1.311,77',
  '» 1.311,77 0,00 1.311,77',
].join('\n');

t('DKV : HT = TTC = 1 311,77 (Statistiques TVA), jamais la réf HT 1 291,46', () => {
  const r = FP.dkv.parse(DKV_STAT);
  assert.equal(r.facture.montantTTC, 1311.77, 'TTC');
  assert.equal(r.facture.montantHT, 1311.77, 'HT facturé');
  assert.equal(r.facture.montantTVA, 0, 'TVA');
  assert.notEqual(r.facture.montantHT, 1291.46, 'ne doit PAS être la valeur de référence HT');
});

// Même facture SANS bloc « Statistiques TVA » → le grand total du « Relevé des sommes » doit donner pareil.
const DKV_NOSTAT = DKV_STAT.split('\n').filter(l => !/Statistiques TVA|^0,00 %|^» 1\.311,77 0,00/.test(l)).join('\n');
t('DKV : repli grand total « Relevé des sommes » = Valeur totale HT (1 311,77), pas réf HT', () => {
  const r = FP.dkv.parse(DKV_NOSTAT);
  assert.equal(r.facture.montantTTC, 1311.77);
  assert.equal(r.facture.montantHT, 1311.77);
});

// ─────────────────────────── Ulys ──────────────────────────
const ULYS = [
  'ULYS PRO',
  'Facture n° MK02654543',
  'Émise le 01/12/2026',
  "Facture de novembre 2026",
  'Répartition TVA Base HT Taux Montant TVA',
  'TVA (code 0) 20,80 0,00 0,00',
  'TVA (code 1) 1800,99 20,00 360,20',
  'NET A PAYER TTC 2181,99 €',
  'Badge n° 250 04 9355500 00001 Pauline',
  '02/11/2026 ASF 12,42 14,90 2,48 24,6',
  'Total Badge 250 04 9355500 00001 1 consommation(s) 14,90 € TTC 24,6 km',
].join('\n');

t('Ulys : HT = somme des bases « Répartition TVA » DONT 0% = 1 821,79 (pas 1 800,99)', () => {
  const r = FP.ulys.parse(ULYS);
  assert.equal(r.ttc, 2181.99, 'TTC');
  assert.equal(r.tva, 360.2, 'TVA');
  assert.equal(r.ht, 1821.79, 'HT (20,80 + 1800,99)');
  assert.notEqual(r.ht, 1800.99, 'ne doit PAS oublier la base à 0% de 20,80');
});

t('Ulys : HT + TVA = TTC (cohérent)', () => {
  const r = FP.ulys.parse(ULYS);
  assert.ok(Math.abs(r.ht + r.tva - r.ttc) < 0.02, 'HT+TVA≈TTC');
});

t('Ulys : adaptateur prestataire → facture + transactions (≥1, pas « 6 » IA)', () => {
  const r = FP.ulys.parsePresta(ULYS);
  assert.equal(r.facture.montantHT, 1821.79);
  assert.equal(r.facture.fournisseur, 'Ulys');
  assert.ok(Array.isArray(r.tx) && r.tx.length >= 1, 'au moins une transaction datée');
  assert.equal(r.tx[0].categorie, 'peage');
});

t('Ulys : détecté comme relevé Ulys (branché sur FP.presta)', () => {
  assert.equal(FP.ulys.detect(ULYS), true);
  assert.equal(FP.ulys.detect('Facture garage Renault 1 234,56 €'), false);
});

console.log(`\n${ko ? '❌' : '✅'} presta-totaux : ${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
