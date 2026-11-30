#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — Test de la SÉLECTION de lignes à exporter (FP.exportSel, app.js)
// ============================================================================
//  Vérifie les fonctions PURES du centre d'export (choisir les lignes, cocher un
//  groupe entier puis en décocher, présenter les groupes séparément) :
//    • keep        : ne garde que les lignes cochées en mode manuel (toutes sinon)
//    • idsOfGroup  : identifiants d'un groupe (pour cocher/décocher tout un groupe)
//    • groupize    : regroupe les lignes retenues par groupe (1 ligne = 1 section)
//  L'objet FP.exportSel est extrait TEL QUEL d'app.js (stub FP minimal). Zéro dépendance.
//  Usage : node tests/unit/export-selection.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/FP\.exportSel = \{[\s\S]*?\n\};/);
if (!m) { console.error('❌ FP.exportSel introuvable dans app.js'); process.exit(1); }
const FP = {};
// eslint-disable-next-line no-new-func
new Function('FP', m[0])(FP);
const S = FP.exportSel;

// Flotte fictive : 3 véhicules, catégories BCPE (×2) / PXP (×1).
const V = [
  { id: 'V1', immat: 'AA-111-AA', cat: 'BCPE' },
  { id: 'V2', immat: 'BB-222-BB', cat: 'BCPE' },
  { id: 'V3', immat: 'CC-333-CC', cat: 'PXP' },
];
const sel = {
  idOf: v => v.id,
  labelOf: v => v.immat,
  searchText: v => v.immat,
  groups: () => [{ key: 'c:BCPE', label: 'BCPE' }, { key: 'c:PXP', label: 'PXP' }],
  groupOf: v => ['c:' + v.cat],
};

let ok = 0, ko = 0;
const test = (nom, fn) => { try { fn(); ok++; console.log('  ✅ ' + nom); } catch (e) { ko++; console.log('  ❌ ' + nom + '\n     ' + (e.message || e)); } };

test('keep : mode « all » (ou absent) → toutes les lignes', () => {
  assert.equal(S.keep(V, { mode: 'all' }).length, 3);
  assert.equal(S.keep(V, null).length, 3);
});
test('keep : mode manuel → seulement les ids cochés', () => {
  const kept = S.keep(V, { mode: 'manual', ids: new Set(['V1', 'V3']), idOf: sel.idOf });
  assert.deepEqual(kept.map(v => v.id), ['V1', 'V3']);
});
test('keep : sélection vide en manuel → aucune ligne (export désactivé)', () => {
  assert.equal(S.keep(V, { mode: 'manual', ids: new Set(), idOf: sel.idOf }).length, 0);
});
test('idsOfGroup : tous les véhicules de la catégorie BCPE', () => {
  assert.deepEqual(S.idsOfGroup(V, sel, 'c:BCPE').sort(), ['V1', 'V2']);
  assert.deepEqual(S.idsOfGroup(V, sel, 'c:PXP'), ['V3']);
});
test('scénario : cocher BCPE puis décocher une plaque → export des 2 restantes', () => {
  const ids = new Set(S.idsOfGroup(V, sel, 'c:BCPE'));  // coche tout BCPE
  ids.delete('V2');                                      // décoche une plaque
  const kept = S.keep(V, { mode: 'manual', ids, idOf: sel.idOf });
  assert.deepEqual(kept.map(v => v.id), ['V1']);
});
test('groupize : lignes regroupées par groupe, dans l\'ordre déclaré', () => {
  const g = S.groupize(V, sel);
  assert.deepEqual(g.map(x => x.label), ['BCPE', 'PXP']);
  assert.deepEqual(g[0].rows.map(v => v.id), ['V1', 'V2']);
  assert.deepEqual(g[1].rows.map(v => v.id), ['V3']);
});
test('groupize : une ligne sans groupe connu → section « Autres »', () => {
  const V2 = V.concat([{ id: 'V4', immat: 'DD-444-DD', cat: 'INCONNU' }]);
  const g = S.groupize(V2, sel);
  const autres = g.find(x => x.label === 'Autres');
  assert.ok(autres, 'une section « Autres » doit exister');
  assert.deepEqual(autres.rows.map(v => v.id), ['V4']);
});
test('groupize : chaque ligne ne va que dans UN groupe (pas de double comptage)', () => {
  const total = S.groupize(V, sel).reduce((n, g) => n + g.rows.length, 0);
  assert.equal(total, 3);
});

console.log('\n' + (ko ? '❌' : '✅') + ' export-selection : ' + ok + ' ok, ' + ko + ' ko');
process.exit(ko ? 1 : 0);
