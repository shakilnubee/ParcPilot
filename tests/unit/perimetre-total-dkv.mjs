#!/usr/bin/env node
/* PÉRIMÈTRE PRESTATAIRE — FP.estTotalFleet / FP.estCarburantPeage (app.js).
 * Régression réelle : les factures DKV (source=presta-p_dkv, fournisseur « DKV EURO SERVICE »)
 * étaient comptées comme « Total Fleet » → onglet Total Fleet gonflé de +3 618,59 € et DKV présent
 * dans 2 onglets. Désormais :
 *   • estTotalFleet = TotalEnergies SEUL (source presta-total, ou fournisseur TotalEnergies, ou
 *     carburant/péage historique sans prestataire) — JAMAIS DKV/Shell/Ulys.
 *   • estCarburantPeage = vue carburant GLOBALE = Ulys + Total + tout autre prestataire (DKV…),
 *     chaque dépense comptée UNE fois (budget/stats inchangés).
 * node tests/unit/perimetre-total-dkv.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
function extractRange(startMarker, endMarker) {
  const s = app.indexOf(startMarker);
  assert.ok(s > 0, startMarker + ' introuvable');
  const e = app.indexOf(endMarker, s);
  assert.ok(e > s, endMarker + ' introuvable');
  return app.slice(s, e);
}
// Du 1er helper (estUlys) jusqu'AVANT le helper canonique de parse montant.
const block = extractRange('FP.estUlys = (f) =>', '// ⚠️ HELPER CANONIQUE — parse un montant');

// Stub FP : prestataireParFournisseur reconnaît DKV (perso) et TotalEnergies/Ulys (natifs), comme en prod.
function makeFP(societe) {
  const FP = { activeSociete: () => societe || 'PXP' };
  FP.prestataires = () => ([
    { id: 'total', nom: 'TotalEnergies', builtin: true },
    { id: 'ulys', nom: 'Ulys', builtin: true },
    { id: 'p_dkv', nom: 'DKV', builtin: false, statut: 'actif' },
  ]);
  FP.prestataireParFournisseur = (fournisseur) => {
    const hay = String(fournisseur == null ? '' : fournisseur).toLowerCase();
    if (!hay) return null;
    let best = null, bestLen = 0;
    FP.prestataires().forEach((p) => {
      const n = String(p.nom || '').toLowerCase();
      if (!n || n.length < 2 || hay.indexOf(n) === -1) return;
      const score = n.length + (p.builtin ? 0 : 100);
      if (!best || score > bestLen) { best = p; bestLen = score; }
    });
    return best;
  };
  // eslint-disable-next-line no-new-func
  new Function('FP', block)(FP);
  return FP;
}
const FP = makeFP();

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

// ─── Factures représentatives (données réelles PXP) ───
const totalPresta = { source: 'presta-total', fournisseur: 'TotalEnergies', type: 'carburant', montantTTC: 371.95 }; // G1Q00001
const totalNullSrc = { source: null, fournisseur: 'TotalEnergies Marketing France', type: 'carburant' };            // historique Total
const totalPeage = { source: null, fournisseur: 'TotalEnergies', type: 'peage' };
const dkvPresta = { source: 'presta-p_dkv', fournisseur: 'DKV EURO SERVICE GmbH + Co. KG', type: 'carburant', montantTTC: 1311.77 };
const dkvFournSeul = { source: null, fournisseur: 'DKV EURO SERVICE GmbH + Co. KG', type: 'carburant' };
const ulysFac = { source: null, fournisseur: 'Ulys (Vinci Autoroutes)', type: 'peage' };
const garage = { source: null, fournisseur: 'CAR WORLD CONSULTING FRANCE', type: 'reparation' };

console.log('estTotalFleet — TotalEnergies SEUL :');
t('Total presta-total → Total Fleet', () => assert.equal(FP.estTotalFleet(totalPresta), true));
t('Total null-source (fournisseur TotalEnergies) → Total Fleet', () => assert.equal(FP.estTotalFleet(totalNullSrc), true));
t('Total péage historique → Total Fleet', () => assert.equal(FP.estTotalFleet(totalPeage), true));
t('DKV presta-p_dkv → PAS Total Fleet (le bug)', () => assert.equal(FP.estTotalFleet(dkvPresta), false));
t('DKV par fournisseur seul → PAS Total Fleet', () => assert.equal(FP.estTotalFleet(dkvFournSeul), false));
t('Ulys → PAS Total Fleet', () => assert.equal(FP.estTotalFleet(ulysFac), false));
t('Garage (réparation) → PAS Total Fleet', () => assert.equal(FP.estTotalFleet(garage), false));

console.log('estCarburantPeage — vue carburant GLOBALE (chaque dépense une fois) :');
t('Total presta → carburant global', () => assert.equal(FP.estCarburantPeage(totalPresta), true));
t('DKV presta → carburant global (ré-inclus)', () => assert.equal(FP.estCarburantPeage(dkvPresta), true));
t('DKV par fournisseur seul → carburant global', () => assert.equal(FP.estCarburantPeage(dkvFournSeul), true));
t('Ulys → carburant global', () => assert.equal(FP.estCarburantPeage(ulysFac), true));
t('Garage → PAS carburant global', () => assert.equal(FP.estCarburantPeage(garage), false));

// ─── Anti-double-comptage : une facture DKV n'est JAMAIS à la fois Total ET DKV ───
console.log('Anti-double-comptage :');
t('DKV : estTotalFleet=false ET estUlys=false (seul l\'onglet DKV la montre)', () => {
  assert.equal(FP.estTotalFleet(dkvPresta), false);
  assert.equal(FP.estUlys(dkvPresta), false);
});
t('DKV reste bien carburant global (1 seule fois)', () => assert.equal(FP.estCarburantPeage(dkvPresta), true));

console.log(`\n${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
