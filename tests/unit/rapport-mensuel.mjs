// Rapport mensuel — agrégateur PUR FP.rapportMensuel(ym, {data, settings, today}).
// Réunit coûts/échéances/anomalies du mois depuis les données déjà filtrées par société.
// On extrait le vrai FP.rapportMensuel et on stubbe ses helpers canoniques + un jeu de données synthétique.
// Garde-fou clé : AUCUN NaN/undefined dans les KPI, deltas corrects, comptes exacts.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const FP = {};
// stubs des helpers canoniques
FP.normImmat = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
FP.horsFlotte = (v) => ['vendu', 'vendue', 'cede', 'cédé', 'archive'].includes(String((v && v.statut) || '').toLowerCase());
FP.dedupeFactures = (l) => l;
FP.coutFactureExploit = (f) => !['leasing', 'sinistre', 'achat', 'cession'].includes(String((f && f.type) || '').toLowerCase());
FP.estEntretien = (f) => ['entretien', 'reparation'].includes(String((f && f.type) || '').toLowerCase());
FP.coutMois = (data, ym, ded) => (ded || data.factures || []).filter((f) => (f.date || '').slice(0, 7) === ym && FP.coutFactureExploit(f)).reduce((s, f) => s + (Number(f.montantTTC) || 0), 0);
FP.estAPayer = (a) => String((a && a.statut) || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim() === 'a payer';
FP.montantDu = (a) => Number(a.montant) || 0;
FP.ctIgnored = () => false;
FP.leasingContrat = (immat) => (FP.normImmat(immat) === 'OFPX101' ? { kmContrat: 60000, debut: '2023-12-20', dureeMois: 36 } : null);
FP.leasingContratDe = FP.leasingContrat;
FP.leasingEcheance = (c) => (c ? '2026-12-20' : null);   // dans ~19 j depuis le 01/12
FP.euro = (x) => (Math.round(Number(x) || 0)) + ' €';
FP.vehByImmat = (immat) => (DATA.vehicules || []).find((v) => FP.normImmat(v.immat) === FP.normImmat(immat)) || null;
FP.activeSociete = () => 'DEMO';
FP.nomSociete = () => 'Demo Flotte SA';
FP.anomalies = { build: () => ([{ id: 'ANO-x', type: 'facture-anormale', severite: 'red', vehImmat: 'ZP-198-DE', montant: 1850, titre: 'Facture très au-dessus de la moyenne du véhicule' }]) };
FP.ignore = { has: () => false };
FP.joursRestants = (d) => { if (!d) return null; const t = new Date('2026-12-01T00:00:00'); const x = new Date(String(d).slice(0, 10) + 'T00:00:00'); return Math.round((x - t) / 86400000); };

// vrai FP.rapportMensuel
{ const a = src.indexOf('FP.rapportMensuel ='); const c = src.indexOf('\n};', a); if (a < 0 || c < 0) { console.error('❌ FP.rapportMensuel introuvable'); process.exit(1); } new Function('FP', 'window', src.slice(a, c + 3))(FP, undefined); }

// Jeu de données synthétique (société active = DEMO)
const DATA = {
  vehicules: [
    { id: 'v1', immat: 'ZP-198-DE', marque: 'Peugeot', modele: '208', statut: '', prochainCT: '2026-12-20' },  // CT ≤60j
    { id: 'v2', immat: 'ZZ-124-PJ', marque: 'Renault', modele: 'Clio', statut: '', prochainCT: '2027-06-01' }, // CT >60j (exclu)
    { id: 'v3', immat: 'OF-PX-101', marque: 'MG', modele: 'ZS', statut: '' },                                   // LLD fin ≤60j
    { id: 'v4', immat: 'AA-000-ZZ', marque: 'Fiat', modele: '500', statut: 'vendu' },                           // hors flotte
  ],
  conducteurs: [{ key: 'c1' }, { key: 'c2' }, { key: 'c3' }],
  factures: [
    // novembre 2026 — entretien (médiane ~300) + 1 anormale
    { id: 'f1', date: '2026-11-03', type: 'entretien', vehiculeImmat: 'ZP-198-DE', montantTTC: 300 },
    { id: 'f2', date: '2026-11-08', type: 'entretien', vehiculeImmat: 'ZP-198-DE', montantTTC: 310 },
    { id: 'f3', date: '2026-11-12', type: 'entretien', vehiculeImmat: 'ZP-198-DE', montantTTC: 290 },
    { id: 'f4', date: '2026-11-20', type: 'entretien', vehiculeImmat: 'ZP-198-DE', montantTTC: 1850 },
    // novembre — carburant
    { id: 'f5', date: '2026-11-05', type: 'carburant', vehiculeImmat: 'ZP-198-DE', montantTTC: 500 },
    { id: 'f6', date: '2026-11-15', type: 'carburant', vehiculeImmat: 'ZZ-124-PJ', montantTTC: 700, source: 'presta-total' },
    // octobre 2026 — pour les deltas
    { id: 'g1', date: '2026-10-10', type: 'entretien', vehiculeImmat: 'ZP-198-DE', montantTTC: 250 },
    { id: 'g2', date: '2026-10-11', type: 'carburant', vehiculeImmat: 'ZP-198-DE', montantTTC: 400 },
  ],
  amendes: [
    { id: 'a1', date: '2026-11-04', statut: 'à payer', montant: 45 },
    { id: 'a2', date: '2026-11-18', statut: 'payée', montant: 68 },
    { id: 'a3', date: '2026-10-02', statut: 'payée', montant: 35 },
  ],
};
const SETTINGS = {
  societe: { nom: 'Demo Flotte SA' },
  assuranceEcheance: { 'ZZ124PJ': { fin: '2026-12-15' } }, // ≤60j
  vehEntree: { v3: '2026-11-10' },                          // MG ZS entré en novembre
  vehRdvGarage: { k1: { fait: true, faitLe: '2026-11-22' } },
};

const R = FP.rapportMensuel('2026-11', { data: DATA, settings: SETTINGS, today: '2026-12-01' });

let ok = 0, ko = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + name + '\n     ' + (e.message || e)); } };
const finite = (x) => (x === null || (typeof x === 'number' && Number.isFinite(x)));

test('structure de base (mois, société, compteurs)', () => {
  assert.strictEqual(R.ym, '2026-11');
  assert.ok(/^Novembre/.test(R.mois), 'mois = ' + R.mois);
  assert.strictEqual(R.nomSociete, 'Demo Flotte SA');
  assert.strictEqual(R.nbVehicules, 3);   // 4 - 1 vendu
  assert.strictEqual(R.nbConducteurs, 3);
});

test('KPI : aucune valeur NaN/undefined (garde zéro-NaN)', () => {
  Object.keys(R.kpis).forEach((k) => {
    const o = R.kpis[k];
    assert.ok(finite(o.val), k + '.val = ' + o.val);
    assert.ok(finite(o.prev), k + '.prev = ' + o.prev);
    assert.ok(finite(o.delta), k + '.delta = ' + o.delta);
  });
});

test('KPI coût total + delta corrects', () => {
  // nov exploit = 300+310+290+1850+500+700 = 3950 ; oct = 250+400 = 650 → delta = +508 %
  assert.strictEqual(R.kpis.coutTotal.val, 3950);
  assert.strictEqual(R.kpis.coutTotal.prev, 650);
  assert.strictEqual(R.kpis.coutTotal.delta, Math.round((3950 - 650) / 650 * 100));
});

test('KPI carburant (type + source presta) et entretien', () => {
  assert.strictEqual(R.kpis.carburant.val, 1200);    // 500 + 700
  assert.strictEqual(R.kpis.entretien.val, 2750);    // 300+310+290+1850
});

test('amendes reçues du mois comptées (pas celles d\'octobre)', () => {
  assert.strictEqual(R.kpis.amendesRecues.val, 2);   // a1 + a2 (a3 = octobre)
});

test('attention : CT (≤60j), LLD, assurance, anomalie, amende à payer', () => {
  const types = R.attention.map((a) => a.type);
  assert.ok(types.includes('ct'), 'ct manquant : ' + types);
  assert.ok(types.includes('lld'), 'lld manquant : ' + types);
  assert.ok(types.includes('assurance'), 'assurance manquante : ' + types);
  assert.ok(types.includes('anomalie'), 'anomalie manquante : ' + types);
  assert.ok(types.includes('amende'), 'amende manquante : ' + types);
  const ct = R.attention.find((a) => a.type === 'ct');
  assert.strictEqual(ct.items.length, 1);            // seul ZP-198-DE (HL dans 6 mois exclu)
  const am = R.attention.find((a) => a.type === 'amende');
  assert.strictEqual(am.montant, 45);
});

test('faits marquants : véhicule entré + révision clôturée', () => {
  const txt = R.faits.map((f) => f.txt).join(' | ');
  assert.ok(/entr/.test(txt), 'entrée manquante : ' + txt);
  assert.ok(/r.vision/i.test(txt), 'révision manquante : ' + txt);
});

test('comparo 3 mois + statsBrutes (entrée IA sans NaN)', () => {
  assert.strictEqual(R.comparo.length, 3);
  assert.strictEqual(R.comparo[2].ym, '2026-11');
  assert.ok(R.comparo.every((c) => Number.isFinite(c.val)));
  const sb = R.statsBrutes;
  assert.strictEqual(sb.anomalies, 1);
  assert.strictEqual(sb.vehiculesEntres, 1);
  assert.ok(Number.isFinite(sb.coutExploitation) && Number.isFinite(sb.carburant) && Number.isFinite(sb.entretien));
  assert.ok(Number.isFinite(sb.deltaCoutPct) || sb.deltaCoutPct === null, 'deltaCoutPct % explicite');
  assert.ok(Number.isFinite(sb.variationCoutEuro), 'variationCoutEuro en € : ' + sb.variationCoutEuro);
  assert.strictEqual(sb.ctAVenir, 1);
  assert.strictEqual(sb.lldAVenir, 1);
  assert.strictEqual(sb.assurancesAVenir, 1);
});

if (ko) { console.error('\nrapport-mensuel: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ rapport-mensuel : ' + ok + ' assertions OK');
