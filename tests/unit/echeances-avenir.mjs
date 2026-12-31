// Échéances à venir — agrégateur PROSPECTIF FP.echeancesAVenir({data, settings, today, mois}).
// Réunit CT / assurance / restitution LLD (dates exactes) + révision PRÉDITE (rythme km) + dépassement
// forfait km, sur les N prochains mois, groupés par mois. On extrait le vrai FP.echeancesAVenir + stubs.
// Garde-fous : fenêtre respectée, exact vs estimé, dates ISO, aucune date inventée hors horizon.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const FP = {};
FP.normImmat = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
FP.horsFlotte = (v) => ['vendu', 'vendue', 'cede', 'archive'].includes(String((v && v.statut) || '').toLowerCase());
FP.ctIgnored = () => false;
FP.kmSuivi = () => true;
FP.alertesOff = () => false;
FP.num = (n) => String(n);
FP.leasingContrat = (immat) => (FP.normImmat(immat) === 'OFPX101' ? { kmContrat: 60000, debut: '2024-01-01', dureeMois: 36 } : null);
FP.leasingContratDe = FP.leasingContrat;
FP.leasingEcheance = (c) => (c ? '2026-12-20' : null);
FP.revisionInfo = (v) => {
  if (FP.normImmat(v.immat) === 'ZP198DE') {
    // seuil km atteint dans ~45 j au rythme (pace 40 km/j), date-intervalle plus lointaine → km gagne
    return { prochaineDate: new Date('2027-03-01T00:00:00'), joursRestant: 90, prochaineKm: 15000, kmRestant: 1800, pace: 40, niveau: 'warn', hasRev: true };
  }
  return { prochaineDate: null, joursRestant: null, prochaineKm: null, kmRestant: null, pace: 0, niveau: null, hasRev: false };
};
FP.leasingInfo = (v) => {
  if (FP.normImmat(v.immat) === 'OFPX101') {
    return { kmContrat: 60000, kmParcouru: 50000, kmParMoisReel: 2000, projectionFin: 72000, finContrat: '2027-01-01' };
  }
  return null;
};

{ const a = src.indexOf('FP.echeancesAVenir ='); const c = src.indexOf('\n};', a); if (a < 0 || c < 0) { console.error('❌ FP.echeancesAVenir introuvable'); process.exit(1); } new Function('FP', 'window', src.slice(a, c + 3))(FP, undefined); }

const DATA = {
  vehicules: [
    { id: 'v1', immat: 'ZP-198-DE', marque: 'Peugeot', modele: '208', statut: '', prochainCT: '2026-12-14' }, // CT exact + révision prédite
    { id: 'v2', immat: 'ZZ-124-PJ', marque: 'Renault', modele: 'Clio', statut: '' },                            // assurance exacte
    { id: 'v3', immat: 'OF-PX-101', marque: 'MG', modele: 'ZS', statut: '' },                                    // LLD exacte + forfait km
    { id: 'v4', immat: 'FA-999-ZZ', marque: 'Fiat', modele: '500', statut: '', prochainCT: '2027-11-01' },      // CT hors horizon (exclu)
    { id: 'v5', immat: 'VE-000-ND', marque: 'Opel', modele: 'Corsa', statut: 'vendu', prochainCT: '2026-12-10' }, // hors flotte (exclu)
  ],
};
const SETTINGS = { assuranceEcheance: { 'ZZ124PJ': { fin: '2026-12-15' } } };

const R = FP.echeancesAVenir({ data: DATA, settings: SETTINGS, today: '2026-12-01', mois: 6 });

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('périmètre : exclut le véhicule vendu et le CT hors horizon', () => {
  const immats = R.items.map((x) => x.immat);
  assert.ok(!immats.includes('VE-000-ND'), 'vendu ne doit pas apparaître');
  assert.ok(!R.items.some((x) => x.type === 'ct' && x.immat === 'FA-999-ZZ'), 'CT 2027-11 hors fenêtre 6 mois');
});

test('types présents : CT, assurance, LLD, révision, forfait', () => {
  const types = new Set(R.items.map((x) => x.type));
  ['ct', 'assurance', 'lld', 'revision', 'forfait'].forEach((t) => assert.ok(types.has(t), 'manque ' + t));
});

test('CT / assurance / LLD = exact ; révision / forfait = estimé', () => {
  assert.strictEqual(R.items.find((x) => x.type === 'ct').exact, true);
  assert.strictEqual(R.items.find((x) => x.type === 'assurance').exact, true);
  assert.strictEqual(R.items.find((x) => x.type === 'lld').exact, true);
  assert.strictEqual(R.items.find((x) => x.type === 'revision').exact, false);
  assert.strictEqual(R.items.find((x) => x.type === 'forfait').exact, false);
});

test('révision prédite : km gagne (≈ +45 j → janvier 2027), pas la date-intervalle de mars', () => {
  const rev = R.items.find((x) => x.type === 'revision');
  assert.strictEqual(rev.ym, '2027-01', 'révision attendue en janvier, pas ' + rev.ym);
  assert.ok(/km\/mois/.test(rev.detail), 'détail doit mentionner le rythme : ' + rev.detail);
});

test('forfait km : dépassement prévu ~5 mois (mai 2027)', () => {
  const ff = R.items.find((x) => x.type === 'forfait');
  // reste 10000 km / 2000 km/mois = 5 mois → ~2027-05
  assert.strictEqual(ff.ym, '2027-05', 'forfait attendu en mai, pas ' + ff.ym);
});

test('dates ISO + items triés par date croissante', () => {
  R.items.forEach((x) => assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(x.date), 'date non ISO : ' + x.date));
  for (let i = 1; i < R.items.length; i++) assert.ok(R.items[i - 1].date <= R.items[i].date, 'non trié');
});

test('groupes par mois + compteurs cohérents', () => {
  const somme = R.groupes.reduce((s, g) => s + g.items.length, 0);
  assert.strictEqual(somme, R.total, 'somme des groupes = total');
  assert.strictEqual(R.ceMois, R.items.filter((x) => x.ym === '2026-12').length);
  assert.strictEqual(R.revisions, 1);
  assert.strictEqual(R.lld, 1);
  assert.ok(R.groupes[0].ym <= R.groupes[R.groupes.length - 1].ym, 'groupes ordonnés');
});

if (ko) { console.error('\necheances-avenir: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ echeances-avenir : ' + ok + ' assertions OK');
