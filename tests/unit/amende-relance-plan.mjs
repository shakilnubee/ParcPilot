// Moteur de relance groupée — FP.amendeRelancePlan (assets/js/app.js), source unique.
//  Règle (21/12/2026) : un envoi groupé analyse CHAQUE amende via amendeRelanceCible et route vers le bon
//  type ; une amende en attente de désignation ne doit JAMAIS recevoir une demande de paiement.
//  Ce test extrait FP.amendeRelancePlan, stube amendeRelanceCible/amendeStatut, et vérifie la sélection
//  mixte demandée : 2 à payer + 2 en désignation + 1 payée + 1 contestée.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const b = src.indexOf('FP.amendeRelancePlan = ');
const e = src.indexOf('\n};', b);
if (b < 0 || e < 0) { console.error('❌ FP.amendeRelancePlan introuvable'); process.exit(1); }

// FP stub : la cible et le statut sont portés par l'amende de test (contrôle total du classement).
const FP = {
  amendeRelanceCible: (a) => a._cible,
  amendeStatut: (a) => a._statut,
};
new Function('FP', src.slice(b, e + 3))(FP);

// Sélection mixte (prompt) : 2 à payer, 2 en désignation, 1 payée, 1 contestée.
const mixte = [
  { id: 'p1', _cible: 'paiement' }, { id: 'p2', _cible: 'paiement' },
  { id: 'd1', _cible: 'designation' }, { id: 'd2', _cible: 'designation' },
  { id: 'x1', _cible: 'termine', _statut: 'payee' },
  { id: 'x2', _cible: 'termine', _statut: 'contestee' },
];

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✓ ' + n); } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('mode relance : 2 relances paiement + 2 relances désignation + 2 exclues', () => {
  const plan = FP.amendeRelancePlan(mixte, 'relance');
  assert.strictEqual(plan.paiement.length, 2);
  assert.strictEqual(plan.designation.length, 2);
  assert.strictEqual(plan.exclues.length, 2);
  const raisons = plan.exclues.map(x => x.raison).sort();
  assert.deepStrictEqual(raisons, ['contestée', 'déjà payée']);
});

test('mode demande : JAMAIS de paiement sur une amende à désigner (désignation exclue)', () => {
  const plan = FP.amendeRelancePlan(mixte, 'demande');
  assert.strictEqual(plan.paiement.length, 2, '2 vraies demandes de paiement');
  assert.strictEqual(plan.designation.length, 0, 'aucune désignation envoyée en mode demande');
  assert.strictEqual(plan.exclues.length, 4, '2 désignation + payée + contestée exclues');
  assert.ok(plan.exclues.some(x => /désignation/.test(x.raison)), 'motif désignation présent');
});

test('amende ambiguë (aucune démarche) → exclue « à vérifier » dans les deux modes', () => {
  const amb = [{ id: 'a1', _cible: 'ambigu' }];
  assert.strictEqual(FP.amendeRelancePlan(amb, 'relance').exclues.length, 1);
  assert.strictEqual(FP.amendeRelancePlan(amb, 'demande').exclues.length, 1);
  assert.ok(/vérifier/.test(FP.amendeRelancePlan(amb, 'relance').exclues[0].raison));
});

test('liste vide → plan vide (aucun envoi)', () => {
  const plan = FP.amendeRelancePlan([], 'relance');
  assert.strictEqual(plan.paiement.length + plan.designation.length + plan.exclues.length, 0);
});

console.log(`\namende-relance-plan : ${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
