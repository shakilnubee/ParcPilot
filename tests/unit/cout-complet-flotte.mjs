// Coût complet de la flotte — agrégateur PUR FP.coutCompletFlotte(ym, {data, settings}).
// Réunit SANS double comptage : exploitation (réel) + loyers leasing + assurance + TVS (estimés)
// + amendes dues + reste à charge sinistres (réels). Garde-fous : total = réel + estimé (zéro double
// comptage), chaque poste présent, reste à charge sinistre INCONNU jamais ajouté (compté « à déterminer »).
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const FP = {};
FP.normImmat = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
FP.horsFlotte = (v) => ['vendu', 'vendue', 'cede', 'cédé', 'archive'].includes(String((v && v.statut) || '').toLowerCase());
FP.dedupeFactures = (l) => l;
FP.coutFactureExploit = (f) => !['leasing', 'sinistre', 'achat', 'cession'].includes(String((f && f.type) || '').toLowerCase());
FP.coutMois = (data, ym, ded) => (ded || data.factures || []).filter((f) => (f.date || '').slice(0, 7) === ym && FP.coutFactureExploit(f)).reduce((s, f) => s + (Number(f.montantTTC) || 0), 0);
FP.montantDu = (a) => Number(a.montant) || 0;
// Leasing : seul OF-PX-101 est en leasing, loyer mensuel 500. Un 2ᵉ leasing SANS loyer saisi (manquant).
FP.estLeasing = (v) => ['OFPX101', 'ZP198DE'].includes(FP.normImmat(v && v.immat));
FP.leasingInfo = (v) => {
  const k = FP.normImmat(v && v.immat);
  if (k === 'OFPX101') return { loyer: 500 };
  if (k === 'ZP198DE') return { loyer: null };   // leasing sans loyer saisi → manquant, 0 €
  return null;
};
FP.assuranceAnnuelle = () => 2400;                 // ÷ 12 = 200
FP.tvsDetail = (v) => (FP.normImmat(v && v.immat) === 'ZP198DE' ? { applicable: true, total: 1200 } : { applicable: false });  // 1200 ÷ 12 = 100
FP._sinistreEstDevis = (f) => f && f.id === 'sD';  // le devis est exclu
FP.sinistreFin = (k) => (k === 'sA' ? { resteChargePrev: 300 } : { resteChargePrev: null });  // sB = accord sans montant → à déterminer

// vraie part de chaque facture dans le reste à charge
{ const a = src.indexOf('FP.sinistreParts ='); new Function('FP', src.slice(a, src.indexOf('\n};', a) + 3))(FP); }
// vrai FP.coutCompletFlotte
{ const a = src.indexOf('FP.coutCompletFlotte ='); const c = src.indexOf('\n};', a); if (a < 0 || c < 0) { console.error('❌ FP.coutCompletFlotte introuvable'); process.exit(1); } new Function('FP', 'window', src.slice(a, c + 3))(FP, undefined); }

const DATA = {
  vehicules: [
    { id: 'v1', immat: 'OF-PX-101', statut: '' },   // leasing, loyer 500
    { id: 'v2', immat: 'ZP-198-DE', statut: '' },   // leasing sans loyer + TVS 1200/an
    { id: 'v3', immat: 'ZZ-124-PJ', statut: '' },   // ni leasing ni TVS
    { id: 'v4', immat: 'AA-000-ZZ', statut: 'vendu' }, // hors flotte (exclu)
  ],
  factures: [
    // exploitation novembre = 600 + 400 = 1000
    { id: 'fx1', date: '2026-11-03', type: 'entretien', montantTTC: 600 },
    { id: 'fx2', date: '2026-11-08', type: 'carburant', montantTTC: 400 },
    { id: 'fx3', date: '2026-10-10', type: 'entretien', montantTTC: 999 },   // octobre → ignoré
    // sinistres novembre : incident A (reste 300), incident B (à déterminer), devis (exclu)
    { id: 'sA', date: '2026-11-12', type: 'sinistre', montantTTC: 300 },
    { id: 'sB', date: '2026-11-14', type: 'sinistre', montantTTC: 800 },
    { id: 'sD', date: '2026-11-15', type: 'sinistre', montantTTC: 1200 },   // devis → exclu
  ],
  amendes: [
    { id: 'a1', date: '2026-11-04', montant: 45 },   // du mois → compté
    { id: 'a2', date: '2026-10-02', montant: 68 },   // octobre → ignoré
  ],
};
const SETTINGS = { sinistreGroupes: {} };

const R = FP.coutCompletFlotte('2026-11', { data: DATA, settings: SETTINGS });

let ok = 0, ko = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + name + '\n     ' + (e.message || e)); } };
const poste = (k) => R.postes.find((p) => p.key === k);

test('6 postes présents, montants finis', () => {
  assert.strictEqual(R.postes.length, 6);
  R.postes.forEach((p) => assert.ok(Number.isFinite(p.montant), p.key + ' = ' + p.montant));
});

test('exploitation = 1000 (réel, octobre exclu)', () => {
  assert.strictEqual(poste('exploitation').montant, 1000);
  assert.strictEqual(poste('exploitation').nature, 'reel');
});

test('loyers leasing = 500 (1 véh. ; 1 leasing sans loyer → non compté)', () => {
  assert.strictEqual(poste('leasing').montant, 500);
  assert.strictEqual(poste('leasing').nature, 'estime');
  assert.ok(/sans loyer saisi/.test(poste('leasing').note), 'note leasing : ' + poste('leasing').note);
});

test('assurance = 200 (2400 ÷ 12) et TVS = 100 (1200 ÷ 12), estimés', () => {
  assert.strictEqual(poste('assurance').montant, 200);
  assert.strictEqual(poste('tvs').montant, 100);
  assert.strictEqual(poste('assurance').nature, 'estime');
  assert.strictEqual(poste('tvs').nature, 'estime');
});

test('amendes dues du mois = 45 (octobre exclu)', () => {
  assert.strictEqual(poste('amendes').montant, 45);
  assert.strictEqual(poste('amendes').nature, 'reel');
});

test('reste à charge sinistres = 300 ; l\'incident à déterminer n\'est PAS compté', () => {
  assert.strictEqual(poste('sinistres').montant, 300);  // sA seulement (sB = null, sD = devis)
  assert.strictEqual(R.aDeterminer, 1);                 // sB
  assert.ok(/à déterminer/.test(poste('sinistres').note), 'note sinistres : ' + poste('sinistres').note);
});

test('ZÉRO DOUBLE COMPTAGE : total = réel + estimé = somme des postes', () => {
  // réel = 1000 + 45 + 300 = 1345 ; estimé = 500 + 200 + 100 = 800 ; total = 2145
  assert.strictEqual(R.reel, 1345);
  assert.strictEqual(R.estime, 800);
  assert.strictEqual(R.total, 2145);
  assert.strictEqual(R.total, R.reel + R.estime);
  assert.strictEqual(R.total, Math.round(R.postes.reduce((s, p) => s + p.montant, 0) * 100) / 100);
});

test('scénario vide : flotte sans leasing/assurance/TVS/sinistre → total = exploitation, zéro NaN', () => {
  const D2 = { vehicules: [{ id: 'x', immat: 'ZZ-999-ZZ', statut: '' }], factures: [{ id: 'e', date: '2026-11-01', type: 'entretien', montantTTC: 120 }], amendes: [] };
  const assurSave = FP.assuranceAnnuelle; FP.assuranceAnnuelle = () => 0;   // pas de prime saisie (comme le vrai helper)
  const R2 = FP.coutCompletFlotte('2026-11', { data: D2, settings: {} });
  FP.assuranceAnnuelle = assurSave;
  assert.strictEqual(R2.total, 120);
  assert.strictEqual(R2.reel, 120);
  assert.strictEqual(R2.estime, 0);
  assert.strictEqual(R2.aDeterminer, 0);
  R2.postes.forEach((p) => assert.ok(Number.isFinite(p.montant), p.key));
});

if (ko) { console.error('\ncout-complet-flotte: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ cout-complet-flotte : ' + ok + ' assertions OK');
