// Clôture automatique d'une révision à l'IMPORT EN LOT — helper PUR FP.clotureRevisionLot.
//  Règle (synchro inter-modules, symétrie avec l'ajout unitaire) : parmi les factures de CE lot rattachées au
//  véhicule qui comptent comme une révision, on prend la plus récente ; on clôture (via clotureRevisionAuto)
//  SEULEMENT si elle est devenue la dernière révision du véhicule. Un vieux justificatif réimporté ne ferme
//  RIEN (sinon on fermerait à tort un RDV d'un cycle futur). Régression visée : cas V-049 (RDV resté ouvert
//  après un import en lot → l'utilisateur refaisait l'action à la main).
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const a = src.indexOf('FP.clotureRevisionLot =');
const c = src.indexOf('\n};', a);
if (a < 0 || c < 0) { console.error('❌ FP.clotureRevisionLot introuvable'); process.exit(1); }
const FP = {};
new Function('FP', src.slice(a, c + 3))(FP);

// Stubs des dépendances (isolées) ----------------------------------------------------------------
FP.normImmat = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
FP.compteCommeRevision = (r) => !!(r && r.estRev);   // drapeau de test : la facture compte comme révision
let closed = [];                                      // enregistre les appels à clotureRevisionAuto
FP.clotureRevisionAuto = (v, f) => { closed.push({ vehId: v && v.id, date: f && f.date }); };

const run = (v, rows) => { closed = []; const res = FP.clotureRevisionLot(v, rows); return { res, closed: closed.slice() }; };

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('Révision du lot = dernière révision du véhicule → clôture', () => {
  const v = { id: 'V1', immat: 'ZK-614-BJ', derniereRevision: '2026-12-10' };
  const rows = [{ vehiculeImmat: 'ZK614BJ', date: '2026-12-10', estRev: true }];
  const { res, closed } = run(v, rows);
  assert.strictEqual(res && res.date, '2026-12-10');
  assert.strictEqual(closed.length, 1);
  assert.strictEqual(closed[0].vehId, 'V1');
});

test('Vieux justificatif (pas la dernière révision) → ne clôture RIEN', () => {
  const v = { id: 'V1', immat: 'ZK-614-BJ', derniereRevision: '2026-12-10' };  // déjà plus récente ailleurs
  const rows = [{ vehiculeImmat: 'zk 614 bj', date: '2026-06-01', estRev: true }];
  const { res, closed } = run(v, rows);
  assert.strictEqual(res, null);
  assert.strictEqual(closed.length, 0);
});

test('Lot sans facture de révision (carburant seul) → ne clôture RIEN', () => {
  const v = { id: 'V1', immat: 'ZK-614-BJ', derniereRevision: '2026-12-10' };
  const rows = [{ vehiculeImmat: 'ZK614BJ', date: '2026-12-10', estRev: false }];
  const { res, closed } = run(v, rows);
  assert.strictEqual(res, null);
  assert.strictEqual(closed.length, 0);
});

test('Deux révisions dans le lot → clôture sur la PLUS RÉCENTE', () => {
  const v = { id: 'V1', immat: 'ZK-614-BJ', derniereRevision: '2026-12-10' };
  const rows = [
    { vehiculeImmat: 'ZK614BJ', date: '2026-03-01', estRev: true },
    { vehiculeImmat: 'ZK-614-BJ', date: '2026-12-10', estRev: true },
  ];
  const { res, closed } = run(v, rows);
  assert.strictEqual(res && res.date, '2026-12-10');
  assert.strictEqual(closed.length, 1);
  assert.strictEqual(closed[0].date, '2026-12-10');
});

test('Facture d\'un AUTRE véhicule → ignorée (pas de clôture)', () => {
  const v = { id: 'V1', immat: 'ZK-614-BJ', derniereRevision: '2026-12-10' };
  const rows = [{ vehiculeImmat: 'AA-111-BB', date: '2026-12-10', estRev: true }];
  const { res, closed } = run(v, rows);
  assert.strictEqual(res, null);
  assert.strictEqual(closed.length, 0);
});

test('Entrées vides / véhicule nul → null, aucun effet', () => {
  assert.strictEqual(run({ id: 'V1', immat: 'X', derniereRevision: '2026-12-10' }, []).res, null);
  assert.strictEqual(run(null, [{ vehiculeImmat: 'X', date: '2026-12-10', estRev: true }]).res, null);
  assert.strictEqual(run({ id: null, immat: 'X' }, [{ vehiculeImmat: 'X', date: '2026-12-10', estRev: true }]).res, null);
});

if (ko) { console.error('\ncloture-revision-lot: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ cloture-revision-lot : ' + ok + ' assertions OK');
