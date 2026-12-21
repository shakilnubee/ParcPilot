// Export Phase 2 — regroupement (FP.exportSel.groupBy, helper pur).
//  Vérifie : groupage par dimension, tri alpha (fr) par défaut, tri DÉCROISSANT par clé (mois/année),
//  groupe « vide » pour les lignes sans clé, robustesse (keyOf qui jette), conservation des lignes.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const i0 = src.indexOf('FP.exportSel = {');
const i1 = src.indexOf('\n};', i0);
if (i0 < 0 || i1 < 0) { console.error('❌ FP.exportSel introuvable'); process.exit(1); }
const FP = {};
new Function('FP', src.slice(i0, i1 + 3))(FP);
const G = FP.exportSel.groupBy;

const ROWS = [
  { id: 1, four: 'TotalEnergies', date: '2026-11-03', ttc: 100 },
  { id: 2, four: 'DKV', date: '2026-12-10', ttc: 50 },
  { id: 3, four: 'TotalEnergies', date: '2026-12-01', ttc: 200 },
  { id: 4, four: 'Ulys', date: '2025-07-01', ttc: 30 },
  { id: 5, four: '', date: '', ttc: 0 },
];
let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };
const ids = rows => rows.map(r => r.id).sort((a, b) => a - b);

test('groupe par fournisseur, tri alpha fr', () => {
  const g = G(ROWS, r => r.four || '(sans)');
  assert.deepEqual(g.map(x => x.label), ['(sans)', 'DKV', 'TotalEnergies', 'Ulys']);
  assert.deepEqual(ids(g.find(x => x.label === 'TotalEnergies').rows), [1, 3]);
});
test('toutes les lignes sont conservées (somme des tailles)', () => {
  const g = G(ROWS, r => r.four || '(sans)');
  assert.equal(g.reduce((s, x) => s + x.rows.length, 0), ROWS.length);
});
test('groupe par mois, tri DÉCROISSANT (récent en premier)', () => {
  const g = G(ROWS.filter(r => r.date), r => r.date.slice(0, 7), { labelOf: r => r.date.slice(0, 7), dateDesc: true });
  assert.deepEqual(g.map(x => x.key), ['2026-12', '2026-11', '2025-07']);
});
test('groupe par année, décroissant', () => {
  const g = G(ROWS.filter(r => r.date), r => r.date.slice(0, 4), { dateDesc: true });
  assert.deepEqual(g.map(x => x.key), ['2026', '2025']);
});
test('ligne sans clé → groupe __vide__', () => {
  const g = G(ROWS, r => r.four);
  const v = g.find(x => x.key === '__vide__');
  assert.ok(v && ids(v.rows).indexOf(5) >= 0);
});
test('labelOf utilisé pour l\'affichage', () => {
  const g = G(ROWS, r => r.four || 'x', { labelOf: r => (r.four || 'x').toUpperCase() });
  assert.ok(g.some(x => x.label === 'TOTALENERGIES'));
});
test('keyOf qui jette → ligne en groupe vide, pas de crash', () => {
  const g = G([{ id: 9 }], () => { throw new Error('x'); });
  assert.equal(g.length, 1); assert.equal(g[0].rows.length, 1);
});
test('entrée non-tableau → []', () => assert.deepEqual(G(null, r => r), []));

console.log(ko ? ('❌ ' + ko + ' échec(s), ' + ok + ' OK') : ('✅ export-groupby : ' + ok + ' assertions OK'));
process.exit(ko ? 1 : 0);
