// Rappels récurrents dans « Suivi & alertes » — helper canonique FP.rappelsRecurrents.aTraiter.
//  Cycle de vie : actif + période commencée + échéance atteinte + PAS coché pour la période courante →
//  l'alerte apparaît ; coché → disparaît ; période suivante → réapparaît ; une entrée par rappel/période.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const a = src.indexOf('FP.rappelsRecurrents = {');
const c = src.indexOf('\n};', a);
if (a < 0 || c < 0) { console.error('❌ FP.rappelsRecurrents introuvable'); process.exit(1); }

globalThis.FP_DATA = { vehicules: [{ id: 'V1' }], conducteurs: [{ key: 'c1' }] };
function makeFP(rappelsPerso, rappelsFaits) {
  const FP = { settings: { get: () => ({ rappelsPerso: rappelsPerso || [], rappelsFaits: rappelsFaits || {} }) } };
  new Function('FP', src.slice(a, c + 3))(FP);
  return FP;
}
const NOW = new Date(2026, 11, 21); // 21 déc. 2026 (mois '2026-12')

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('rappel mensuel actif, sans jour choisi, non coché → remonte (à faire, pas en retard)', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé des kilométrages', freq: 'mensuel', actif: true }], {});
  const r = FP.rappelsRecurrents.aTraiter(NOW);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].id, 'km');
  assert.strictEqual(r[0].enRetard, false);
  assert.strictEqual(r[0].periode, '2026-12');
});

test('société sans véhicule ni conducteur → pas de rappel « relevé km » ni « congés » (rien à relever)', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel' }, { id: 'conges', titre: 'Congés', freq: 'mensuel' }, { id: 'perso', titre: 'Mon rappel', freq: 'mensuel' }], {});
  const garde = globalThis.FP_DATA;
  globalThis.FP_DATA = { vehicules: [], conducteurs: [] };
  const vide = FP.rappelsRecurrents.aTraiter(NOW).map(r => r.id);
  globalThis.FP_DATA = garde;
  assert.deepStrictEqual(vide, ['perso']);
  assert.strictEqual(FP.rappelsRecurrents.aTraiter(NOW).length, 3);
});

test('coché pour la période courante → disparaît', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel', actif: true }], { km: { '2026-12': '2026-12-10' } });
  assert.strictEqual(FP.rappelsRecurrents.aTraiter(NOW).length, 0);
});

test('coché pour un AUTRE mois → réapparaît pour le mois courant (renouvellement)', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel', actif: true }], { km: { '2026-11': '2026-11-10' } });
  assert.strictEqual(FP.rappelsRecurrents.aTraiter(NOW).length, 1);
});

test('inactif → ignoré', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel', actif: false }], {});
  assert.strictEqual(FP.rappelsRecurrents.aTraiter(NOW).length, 0);
});

test('jour choisi DÉJÀ passé ce mois (le 5, on est le 21) → en retard', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel', actif: true, dateDebut: '2026-06-05' }], {});
  const r = FP.rappelsRecurrents.aTraiter(NOW);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].enRetard, true);
  assert.strictEqual(r[0].jours, 16); // du 5 au 21 décembre
});

test('jour choisi PLUS TARD ce mois (le 25, on est le 21) → pas encore dû → absent', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel', actif: true, dateDebut: '2026-06-25' }], {});
  assert.strictEqual(FP.rappelsRecurrents.aTraiter(NOW).length, 0);
});

test('1er rappel dans le FUTUR (dateDebut après aujourd\'hui) → pas encore démarré → absent', () => {
  const FP = makeFP([{ id: 'x', titre: 'Futur', freq: 'mensuel', actif: true, dateDebut: '2027-03-10' }], {});
  assert.strictEqual(FP.rappelsRecurrents.aTraiter(NOW).length, 0);
});

test('deux rappels actifs → deux entrées (pas de doublon, une par rappel)', () => {
  const FP = makeFP([
    { id: 'km', titre: 'Relevé km', freq: 'mensuel', actif: true },
    { id: 'conges', titre: 'Congés', freq: 'mensuel', actif: true }
  ], {});
  const r = FP.rappelsRecurrents.aTraiter(NOW);
  assert.strictEqual(r.length, 2);
  assert.deepStrictEqual(r.map(x => x.id).sort(), ['conges', 'km']);
});

// --- Lot 3 : paramétrage (délai d'anticipation + relance retard) ---

test('anticipation : échéance le 25 (on est le 21), anticip. 5 j → remonte À PRÉVOIR (avant=4, pas en retard)', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel', actif: true, dateDebut: '2026-06-25', anticipationJours: 5 }], {});
  const r = FP.rappelsRecurrents.aTraiter(NOW);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].enRetard, false);
  assert.strictEqual(r[0].avant, 4);   // du 21 au 25
  assert.strictEqual(r[0].jours, 0);
});

test('anticipation : échéance le 25, anticip. 2 j (fenêtre pas encore ouverte le 21) → absent', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel', actif: true, dateDebut: '2026-06-25', anticipationJours: 2 }], {});
  assert.strictEqual(FP.rappelsRecurrents.aTraiter(NOW).length, 0);
});

test('anticipation bornée 0..60 (valeur aberrante 999 → traitée comme 60, pas de crash)', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel', actif: true, dateDebut: '2026-06-25', anticipationJours: 999 }], {});
  const r = FP.rappelsRecurrents.aTraiter(NOW);
  assert.strictEqual(r.length, 1); // 60 j avant le 25 englobe le 21 → remonte
  assert.strictEqual(r[0].avant, 4);
});

test('relanceRetard=false : échéance le 5 déjà passée (on est le 21) → PAS de relance → absent', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel', actif: true, dateDebut: '2026-06-05', relanceRetard: false }], {});
  assert.strictEqual(FP.rappelsRecurrents.aTraiter(NOW).length, 0);
});

test('relanceRetard par défaut (absent) : échéance le 5 passée → relance normale (en retard)', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel', actif: true, dateDebut: '2026-06-05' }], {});
  const r = FP.rappelsRecurrents.aTraiter(NOW);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].enRetard, true);
});

test('rétro-compat : un rappel SANS les nouveaux champs se comporte comme avant (avant=0)', () => {
  const FP = makeFP([{ id: 'km', titre: 'Relevé', freq: 'mensuel', actif: true }], {});
  const r = FP.rappelsRecurrents.aTraiter(NOW);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].avant, 0);
  assert.strictEqual(r[0].enRetard, false);
});

test('periodKey : annuel / trimestriel / mensuel corrects', () => {
  const FP = makeFP([], {});
  assert.strictEqual(FP.rappelsRecurrents.periodKey('annuel', NOW), '2026');
  assert.strictEqual(FP.rappelsRecurrents.periodKey('trimestriel', NOW), '2026-T4');
  assert.strictEqual(FP.rappelsRecurrents.periodKey('mensuel', NOW), '2026-12');
});

if (ko) { console.error('\nrappels-recurrents: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ rappels-recurrents : ' + ok + ' assertions OK');
