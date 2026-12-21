// Push des rappels récurrents (edge task-reminders) — la logique de période `rappelANotifier`
// est un MIROIR de FP.rappelsRecurrents.aTraiter (app.js). On extrait les fonctions pures du
// fichier .ts et on les évalue en Node (comme rappels-recurrents.mjs pour app.js) pour garantir
// que le serveur décide « à notifier » exactement comme le client décide « à faire ».
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'task-reminders', 'index.ts'), 'utf8');
const a = src.indexOf('function _rpIso');
const b = src.indexOf('// Échappement HTML pour');
if (a < 0 || b < 0 || b <= a) { console.error('❌ Bloc rappelANotifier introuvable dans task-reminders/index.ts'); process.exit(1); }
const block = src.slice(a, b);
const rappelANotifier = new Function(block + '\n;return rappelANotifier;')();

// Jour de Paris simulé (comme le serveur : new Date(todayYMD + 'T12:00:00Z')).
const NOW = new Date('2026-12-21T12:00:00Z'); // mois '2026-12'

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('rappel mensuel sans jour → dû (notif ce jour)', () => {
  const s = rappelANotifier({ id: 'km', freq: 'mensuel', actif: true }, NOW, {});
  assert.strictEqual(s.due, true);
  assert.strictEqual(s.periode, '2026-12');
});

test('coché pour la période courante → pas dû', () => {
  const s = rappelANotifier({ id: 'km', freq: 'mensuel', actif: true }, NOW, { km: { '2026-12': '2026-12-10' } });
  assert.strictEqual(s.due, false);
});

test('inactif → pas dû', () => {
  assert.strictEqual(rappelANotifier({ id: 'km', freq: 'mensuel', actif: false }, NOW, {}).due, false);
});

test('échéance le 5 (passée le 21) → dû (push une fois la période ouverte)', () => {
  assert.strictEqual(rappelANotifier({ id: 'km', freq: 'mensuel', actif: true, dateDebut: '2026-06-05' }, NOW, {}).due, true);
});

test('échéance le 25 (pas encore, on est le 21) sans anticipation → pas dû', () => {
  assert.strictEqual(rappelANotifier({ id: 'km', freq: 'mensuel', actif: true, dateDebut: '2026-06-25' }, NOW, {}).due, false);
});

test('anticipation 5 j : échéance le 25, on est le 21 → fenêtre ouverte → dû', () => {
  assert.strictEqual(rappelANotifier({ id: 'km', freq: 'mensuel', actif: true, dateDebut: '2026-06-25', anticipationJours: 5 }, NOW, {}).due, true);
});

test('anticipation 2 j : échéance le 25, on est le 21 → pas encore → pas dû', () => {
  assert.strictEqual(rappelANotifier({ id: 'km', freq: 'mensuel', actif: true, dateDebut: '2026-06-25', anticipationJours: 2 }, NOW, {}).due, false);
});

test('1er rappel dans le futur (dateDebut 2027) → pas démarré → pas dû', () => {
  assert.strictEqual(rappelANotifier({ id: 'x', freq: 'mensuel', actif: true, dateDebut: '2027-03-10' }, NOW, {}).due, false);
});

test('coché pour un AUTRE mois → réapparaît (dû) pour le mois courant', () => {
  assert.strictEqual(rappelANotifier({ id: 'km', freq: 'mensuel', actif: true }, NOW, { km: { '2026-11': '2026-11-10' } }).due, true);
});

if (ko) { console.error('\ntask-reminders-rappel-push: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ task-reminders-rappel-push : ' + ok + ' assertions OK');
