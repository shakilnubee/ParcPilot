#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — ID DÉTERMINISTE des transactions de conso (FP.consoTxId / consoTxAssignIds, app.js)
// ----------------------------------------------------------------------------
//  Garantit qu'un MÊME relevé importé par deux canaux produit les MÊMES id (→ upsert, zéro doublon),
//  et que deux VRAIES transactions identiques (même carte/jour/produit/montant) gardent des id
//  DIFFÉRENTS (occurrence) → aucune donnée perdue. Bloc extrait tel quel d'app.js.
//  Usage : node tests/unit/conso-tx-id.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<consotxid>\*\/([\s\S]*?)\/\*<\/consotxid>\*\//);
if (!m) { console.error('❌ Bloc <consotxid> introuvable dans app.js'); process.exit(1); }
const FP = {};
new Function('FP', m[1])(FP);

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

// Un relevé Ulys/Total, tel que produit par le parseur.
const releve = () => [
  { facnum: 'K6186444', carte: '0041', dateTx: '2026-11-19', produit: 'Gazole Premier', montantTtc: 172.14 },
  { facnum: 'K6186444', carte: '9573', dateTx: '2026-11-17', produit: 'SP95 E10', montantTtc: 99.54 },
  { facnum: 'K6186444', carte: '0030', dateTx: '2026-11-26', produit: 'Super 98 Sans PL', montantTtc: 91.50 },
];

console.log('\nID déterministe des transactions de conso');

test('idempotence : le même relevé via DEUX canaux → MÊMES id (→ upsert, zéro doublon)', () => {
  const a = FP.consoTxAssignIds(releve()).map(t => t.id);
  // 2e canal : mêmes données mais format différent (snake_case, espaces, casse) → doit donner les MÊMES id
  const canal2 = [
    { facnum: 'K6186444', carte: ' 0041 ', date_tx: '2026-11-19', produit: 'GAZOLE PREMIER', montant_ttc: 172.14 },
    { facnum: 'K6186444', carte: '9573', date_tx: '2026-11-17', produit: 'SP95 E10', montant_ttc: 99.54 },
    { facnum: 'K6186444', carte: '0030', date_tx: '2026-11-26', produit: 'Super 98 Sans PL', montant_ttc: 91.50 },
  ];
  const b = FP.consoTxAssignIds(canal2).map(t => t.id);
  assert.deepEqual(b, a, 'les id doivent être identiques entre canaux');
  assert.ok(a.every(id => /^CTX-k6186444-/.test(id)), 'préfixe canonique CTX-<facture>');
});

test('zéro perte : deux VRAIES transactions identiques → id DIFFÉRENTS (occurrence)', () => {
  const dbl = [
    { facnum: 'F1', carte: '0030', dateTx: '2026-05-10', produit: 'Super', montantTtc: 60 },
    { facnum: 'F1', carte: '0030', dateTx: '2026-05-10', produit: 'Super', montantTtc: 60 }, // 2 pleins réels identiques
  ];
  const ids = FP.consoTxAssignIds(dbl).map(t => t.id);
  assert.notEqual(ids[0], ids[1], 'deux transactions légitimes identiques ne doivent pas être fusionnées');
  assert.equal(new Set(ids).size, 2);
});

test('un montant/carte/produit différent → id différent', () => {
  const r = FP.consoTxAssignIds(releve());
  const ids = new Set(r.map(t => t.id));
  assert.equal(ids.size, 3, 'trois transactions distinctes → trois id');
});

test('entrée vide / non-array → pas d’erreur', () => {
  assert.deepEqual(FP.consoTxAssignIds([]), []);
  assert.deepEqual(FP.consoTxAssignIds(null), []);
  assert.equal(FP.consoTxId(null), '');
});

console.log('\n' + (ko === 0 ? '✅ TOUS LES TESTS PASSENT (' + ok + ')' : '❌ ' + ko + ' échec(s) sur ' + (ok + ko)));
process.exit(ko === 0 ? 0 : 1);
