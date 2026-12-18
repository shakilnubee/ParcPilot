// Moteur d'export universel — filtres MULTI-sélection (FP.exportSel.multiKeep).
//  Vérifie : aucune valeur cochée = toutes les lignes ; une/plusieurs valeurs = OU dans le filtre ;
//  plusieurs filtres = ET entre eux ; robustesse (apply qui jette, filtre non-multi ignoré).
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
// Extraction de l'objet FP.exportSel (bloc marqué par sa méthode multiKeep).
const i0 = src.indexOf('FP.exportSel = {');
const i1 = src.indexOf('\n};', i0);
if (i0 < 0 || i1 < 0) { console.error('❌ FP.exportSel introuvable'); process.exit(1); }
const FP = {};
new Function('FP', src.slice(i0, i1 + 3))(FP);
const MK = FP.exportSel.multiKeep;

const ROWS = [
  { id: 1, cond: 'Pauline', statut: 'payée', an: '2026' },
  { id: 2, cond: 'Guangyue', statut: 'à payer', an: '2026' },
  { id: 3, cond: 'Nicolas', statut: 'payée', an: '2026' },
  { id: 4, cond: 'Pauline', statut: 'payée', an: '2025' },
  { id: 5, cond: 'Akram', statut: 'payée', an: '2026' },
];
const F_COND = { k: 'conducteur', label: 'Conducteur', type: 'multi', apply: (r, vals) => vals.indexOf(r.cond) >= 0 };
const F_STAT = { k: 'statut', label: 'Statut', type: 'multi', apply: (r, vals) => vals.indexOf(r.statut) >= 0 };
const F_AN = { k: 'annee', label: 'Année', type: 'multi', apply: (r, vals) => vals.indexOf(r.an) >= 0 };
const filters = [F_COND, F_STAT, F_AN];

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };
const ids = rows => rows.map(r => r.id).sort((a, b) => a - b);

test('aucune valeur cochée → toutes les lignes', () => assert.deepEqual(ids(MK(ROWS, filters, {})), [1, 2, 3, 4, 5]));
test('1 conducteur → ses lignes (OU)', () => assert.deepEqual(ids(MK(ROWS, filters, { conducteur: new Set(['Pauline']) })), [1, 4]));
test('plusieurs conducteurs → union', () => assert.deepEqual(ids(MK(ROWS, filters, { conducteur: new Set(['Pauline', 'Nicolas']) })), [1, 3, 4]));
test('combinaison ET : conducteurs + année + statut (ton exemple)', () =>
  assert.deepEqual(ids(MK(ROWS, filters, { conducteur: new Set(['Pauline', 'Guangyue', 'Nicolas']), annee: new Set(['2026']), statut: new Set(['payée']) })), [1, 3]));
test('statut seul', () => assert.deepEqual(ids(MK(ROWS, filters, { statut: new Set(['à payer']) })), [2]));
test('année seule', () => assert.deepEqual(ids(MK(ROWS, filters, { annee: new Set(['2025']) })), [4]));
test('Set vide = pas de filtre', () => assert.deepEqual(ids(MK(ROWS, filters, { conducteur: new Set() })), [1, 2, 3, 4, 5]));
test('filtre non-multi ignoré', () => assert.deepEqual(ids(MK(ROWS, [{ k: 'x', type: 'select', apply: () => false }], { x: new Set(['z']) })), [1, 2, 3, 4, 5]));
test('apply qui jette → ligne écartée (pas de crash)', () => { const bad = [{ k: 'b', type: 'multi', apply: () => { throw new Error('x'); } }]; assert.deepEqual(ids(MK(ROWS, bad, { b: new Set(['v']) })), []); });
test('rows non-tableau → []', () => assert.deepEqual(MK(null, filters, {}), []));

console.log(ko ? ('❌ ' + ko + ' échec(s), ' + ok + ' OK') : ('✅ export-multiselect : ' + ok + ' assertions OK'));
process.exit(ko ? 1 : 0);
