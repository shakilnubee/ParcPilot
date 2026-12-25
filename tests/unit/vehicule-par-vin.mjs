// Rattachement véhicule au scan — helper canonique FP.vehiculeDepuisScan (+ FP.vehByVin / FP.normVin).
//  Ordre déterministe : immat exacte → VIN exact → autre (marque+modèle, 1 candidat) → manuel.
//  Contradiction immat/VIN → signalée (jamais rattacher en silence). « lire, jamais deviner ».
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
// On extrait le bloc normImmat … vehiculeDepuisScan (helpers purs, inter-dépendants, sans dépendance externe).
const a = src.indexOf('FP.normImmat =');
const b = src.indexOf('FP.vehiculeDepuisScan =');
const c = src.indexOf('\n};', b);
if (a < 0 || b < 0 || c < 0) { console.error('❌ bloc helpers véhicule introuvable'); process.exit(1); }
const FP = {};
new Function('FP', 'window', src.slice(a, c + 3))(FP, {});

const VS = [
  { id: 'V-001', immat: 'ZZ-124-PJ', vin: 'VF1ABCDE123456789', marque: 'Renault', modele: 'Kadjar', chauffeur: 'Ahmed' },
  { id: 'V-002', immat: 'ZP-198-DE', vin: 'WDB9876543210ABCD', marque: 'BYD', modele: 'Seal' },
  { id: 'V-003', immat: 'ZM-862-PY', vin: '', marque: 'Renault', modele: 'Clio' },
];

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('normVin : MAJ + alphanum, tolérant espaces/tirets', () => {
  assert.strictEqual(FP.normVin(' vf1-abcde 123456789 '), 'VF1ABCDE123456789');
});

test('vehByVin : exact, tolérant au format ; < 11 car. → null', () => {
  assert.strictEqual(FP.vehByVin('vf1 abcde 123456789', VS).id, 'V-001');
  assert.strictEqual(FP.vehByVin('WDB9876543210ABCD', VS).id, 'V-002');
  assert.strictEqual(FP.vehByVin('ABC123', VS), null, 'fragment court → pas de rattachement');
  assert.strictEqual(FP.vehByVin('', VS), null);
});

test('(1) immat exacte prioritaire', () => {
  const r = FP.vehiculeDepuisScan({ immat: 'zz124pj' }, VS);
  assert.strictEqual(r.veh.id, 'V-001'); assert.strictEqual(r.methode, 'immat'); assert.strictEqual(r.contradiction, false);
});

test('(2) VIN exact quand la plaque manque (cas de la capture)', () => {
  const r = FP.vehiculeDepuisScan({ immat: '', vin: 'WDB 9876543210 ABCD' }, VS);
  assert.strictEqual(r.veh.id, 'V-002'); assert.strictEqual(r.methode, 'vin'); assert.strictEqual(r.contradiction, false);
});

test('immat + VIN concordants → immat, pas de contradiction', () => {
  const r = FP.vehiculeDepuisScan({ immat: 'ZZ-124-PJ', vin: 'VF1ABCDE123456789' }, VS);
  assert.strictEqual(r.veh.id, 'V-001'); assert.strictEqual(r.contradiction, false);
});

test('contradiction : immat → A, VIN → B (véhicules différents)', () => {
  const r = FP.vehiculeDepuisScan({ immat: 'ZZ-124-PJ', vin: 'WDB9876543210ABCD' }, VS);
  assert.strictEqual(r.veh.id, 'V-001'); assert.strictEqual(r.methode, 'immat'); assert.strictEqual(r.contradiction, true);
});

test('contradiction : le véhicule trouvé par immat a un VIN qui diffère du VIN lu', () => {
  const r = FP.vehiculeDepuisScan({ immat: 'ZZ-124-PJ', vin: 'ZZZZZZZZZ99999999' }, VS);
  assert.strictEqual(r.veh.id, 'V-001'); assert.strictEqual(r.contradiction, true);
});

test('(3) autre info : marque + modèle → un seul candidat', () => {
  const r = FP.vehiculeDepuisScan({ immat: '', vin: '', marque: 'BYD', modele: 'Seal' }, VS);
  assert.strictEqual(r.veh.id, 'V-002'); assert.strictEqual(r.methode, 'autre');
});

test('(3bis) marque ambiguë (2 Renault) → aucun rattachement auto, candidats listés', () => {
  const r = FP.vehiculeDepuisScan({ marque: 'Renault' }, VS);
  assert.strictEqual(r.veh, null); assert.strictEqual(r.methode, null); assert.ok(r.candidats.length === 2);
});

test('(4) rien → manuel (veh null)', () => {
  const r = FP.vehiculeDepuisScan({ immat: 'XX-999-ZZ' }, VS);
  assert.strictEqual(r.veh, null); assert.strictEqual(r.methode, null);
});

if (ko) { console.error('\nvehicule-par-vin: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ vehicule-par-vin : ' + ok + ' assertions OK');
