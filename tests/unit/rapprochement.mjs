#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — Tests du RAPPROCHEMENT COMPTABLE (FP.rapprochement.controlesBase, app.js)
// ============================================================================
//  Vérifie que les contrôles « base » (sans PDF) détectent bien : doublons de n° (TTC identique =
//  dédoublonné / TTC différent = RISQUE), HT+TVA≠TTC dans le périmètre exploitation, factures sans
//  pièce jointe, et l'écart détail prestataire ↔ facture globale. Le bloc est extrait tel quel
//  d'app.js (entre /*<rapprochement>*/ et /*</rapprochement>*/). Zéro dépendance.
//  Usage : node tests/unit/rapprochement.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<rapprochement>\*\/([\s\S]*?)\/\*<\/rapprochement>\*\//);
if (!m) { console.error('❌ Bloc <rapprochement> introuvable dans app.js'); process.exit(1); }

// Stubs des helpers dont dépend le bloc (mêmes règles que l'app) :
const FP = {};
FP.euro = (v) => (Math.round((Number(v) || 0) * 100) / 100).toFixed(2) + ' €';
// Périmètre exploitation = hors achat/cession/leasing/sinistre (copie de FP.coutFactureExploit).
FP.coutFactureExploit = (f) => { const t = String((f && f.type) || '').toLowerCase(); return t !== 'leasing' && t !== 'sinistre' && t !== 'achat' && t !== 'cession'; };
new Function('FP', m[1])(FP);
const controles = FP.rapprochement.controlesBase;

let ok = 0, ko = 0;
const test = (nom, fn) => { try { fn(); ok++; console.log('  ✅ ' + nom); } catch (e) { ko++; console.log('  ❌ ' + nom + '\n     ' + (e.message || e)); } };
const codes = (res) => res.map(r => r.code);
const byCode = (res, c) => res.filter(r => r.code === c);

console.log('\nRapprochement comptable — contrôles base');

test('doublon même n° + TTC DIFFÉRENT → risque de double comptage', () => {
  const res = controles([
    { id: 'A', numeroFacture: 'FA-2026-01', type: 'entretien', montantTTC: 100, montantHT: 83.33, montantTVA: 16.67 },
    { id: 'B', numeroFacture: 'FA 2026 01', type: 'entretien', montantTTC: 150, montantHT: 125, montantTVA: 25 },
  ]);
  const d = byCode(res, 'doublon-ttc-diff');
  assert.equal(d.length, 1, 'un doublon TTC-différent attendu');
  assert.equal(d[0].gravite, 'risque');
  assert.deepEqual(d[0].ids.sort(), ['A', 'B']);
});

test('doublon même n° + MÊME TTC → info (dédoublonné au KPI, ligne à nettoyer)', () => {
  const res = controles([
    { id: 'A', numeroFacture: 'MF02865165', type: 'peage', montantTTC: 1734.36, montantHT: 1445.30, montantTVA: 289.06 },
    { id: 'B', numeroFacture: 'MF02865165', type: 'autre', montantTTC: 1734.36, montantHT: 1399.02, montantTVA: 288.04 },
  ]);
  const d = byCode(res, 'doublon-dedup');
  assert.equal(d.length, 1, 'un doublon dédoublonné attendu');
  assert.equal(d[0].gravite, 'info');
  // La 2e ligne a aussi HT+TVA≠TTC → doit remonter en risque séparé
  assert.equal(byCode(res, 'ht-tva-ttc').length, 1, 'HT+TVA≠TTC de la ligne B attendu');
});

test('n° absent ou trop court (< 4 car.) → jamais fusionné (2 vraies factures)', () => {
  const res = controles([
    { id: 'A', numeroFacture: '24', type: 'entretien', montantTTC: 100, montantHT: 83.33, montantTVA: 16.67 },
    { id: 'B', numeroFacture: '24', type: 'entretien', montantTTC: 100, montantHT: 83.33, montantTVA: 16.67 },
  ]);
  assert.equal(byCode(res, 'doublon-dedup').length, 0);
  assert.equal(byCode(res, 'doublon-ttc-diff').length, 0);
});

test('HT + TVA ≠ TTC (exploitation) → risque ; cohérent → rien', () => {
  const res = controles([
    { id: 'A', numeroFacture: 'G-001', type: 'carburant', montantHT: 100, montantTVA: 20, montantTTC: 130 }, // écart +10
    { id: 'B', numeroFacture: 'G-002', type: 'carburant', montantHT: 100, montantTVA: 20, montantTTC: 120 }, // OK
  ]);
  const e = byCode(res, 'ht-tva-ttc');
  assert.equal(e.length, 1);
  assert.equal(e[0].ids[0], 'A');
  assert.equal(e[0].ecart, -10); // HT+TVA−TTC = 100+20−130
});

test('HT + TVA ≠ TTC IGNORÉ pour un ACHAT (hors périmètre exploitation)', () => {
  const res = controles([
    { id: 'A', numeroFacture: 'ACH-1', type: 'achat', montantHT: 352.46, montantTVA: 77.54, montantTTC: 55030 },
  ]);
  assert.equal(byCode(res, 'ht-tva-ttc').length, 0, 'un achat ne doit pas être flaggé HT/TVA/TTC');
});

test('tolérance 2 cts : écart de 1 ct NON flaggé', () => {
  const res = controles([{ id: 'A', numeroFacture: 'G-003', type: 'entretien', montantHT: 100, montantTVA: 20, montantTTC: 120.01 }]);
  assert.equal(byCode(res, 'ht-tva-ttc').length, 0);
});

test('facture sans PDF (exploitation) → avertissement ; achat sans PDF → ignoré', () => {
  const res = controles([
    { id: 'A', numeroFacture: 'G-010', type: 'entretien', montantTTC: 100, fileId: '' },
    { id: 'B', numeroFacture: 'G-011', type: 'entretien', montantTTC: 100, fileId: 'IMP-xxxx' },
    { id: 'C', numeroFacture: 'G-012', type: 'entretien', montantTTC: 100, fileId: 'https://x/scan.pdf' },
    { id: 'D', numeroFacture: 'ACH-9', type: 'achat', montantTTC: 50000, fileId: '' },
  ]);
  const s = byCode(res, 'sans-pdf');
  assert.deepEqual(s.map(r => r.ids[0]).sort(), ['A', 'B'], 'A et B sans pièce, C a un PDF, D est un achat');
});

test('détail prestataire ↔ global : écart significatif → avertissement', () => {
  const res = controles(
    [{ id: 'U', numeroFacture: 'MK02654543', type: 'ulys', montantTTC: 2181.99, montantHT: 1821.79, montantTVA: 360.20, fileId: 'https://x/u.pdf' }],
    { txByNum: { mk02654543: 2000.00 } } // détail reconstruit = 2000 → écart ~182
  );
  const d = byCode(res, 'detail-global');
  assert.equal(d.length, 1);
  assert.ok(Math.abs(d[0].ecart + 181.99) < 0.02, 'écart ≈ -181,99');
});

test('détail prestataire ↔ global : égal (à l’arrondi) → rien', () => {
  const res = controles(
    [{ id: 'U', numeroFacture: 'MK02654543', type: 'ulys', montantTTC: 2181.99, fileId: 'https://x/u.pdf' }],
    { txByNum: { mk02654543: 2181.99 } }
  );
  assert.equal(byCode(res, 'detail-global').length, 0);
});

test('liste vide / entrée non-array → aucun constat, pas d’erreur', () => {
  assert.deepEqual(controles([]), []);
  assert.deepEqual(controles(null), []);
  assert.deepEqual(controles(undefined), []);
});

console.log('\n' + (ko === 0 ? '✅ TOUS LES TESTS PASSENT (' + ok + ')' : '❌ ' + ko + ' test(s) en échec sur ' + (ok + ko)));
process.exit(ko === 0 ? 0 : 1);
