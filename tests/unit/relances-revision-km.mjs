// Relances — révision = PREMIER des deux atteint (km OU date), pas seulement la date.
// Non-régression de l'audit V2027 (P1) : avant, FP.relances.entretiens() ne relançait la révision
// QUE si la DATE approchait (v.prochaineRevisionDate <= fenêtre) → un véhicule EN RETARD PAR KM, dont
// la date d'échéance est lointaine, n'apparaissait JAMAIS dans « 📣 Relances » ni dans le rappel auto.
// Correctif : inclusion pilotée par FP.revisionInfo().niveau (danger = km dépassé OU date passée).
// On extrait le vrai bloc FP.relances d'app.js et on stubbe ses dépendances.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

// --- Jeu de données : 3 véhicules ---
const data = {
  vehicules: [
    // (A) RETARD PAR KM, date lointaine → doit être relancé (c'est le cas qui échouait avant le fix)
    { id: 'A', immat: 'ZP-198-DE', chauffeur: 'Bob', prochaineRevisionDate: '2027-07-10' },
    // (B) révision proche (warn) → relancé en 'proche'
    { id: 'B', immat: 'ZZ-124-PJ', chauffeur: 'Alice', prochaineRevisionDate: '2026-12-25' },
    // (C) rien à signaler → exclu
    { id: 'C', immat: 'AA-111-BB', chauffeur: 'Max' },
  ],
};

// --- Stubs des dépendances de FP.relances.entretiens() ---
const FP = {};
FP.notifCfg = () => ({ relanceEntretienJours: 7, revAlerteKm: 1500, revAlerteJours: 30 });
FP.horsFlotte = () => false;
FP.alertesOff = () => false;
FP.ctIgnored = () => true;                 // on neutralise le CT pour n'observer que la révision
FP.rdvGarage = { _map: () => ({}) };       // aucun RDV garage programmé
FP.conducteurContact = () => ({});
FP.joursRestants = (d) => Math.ceil((new Date(d) - new Date('2026-12-22T00:00:00')) / 86400000);
FP.revisionInfo = (v) => {
  if (v.immat === 'ZP-198-DE') return { niveau: 'danger', kmRestant: -2000, joursRestant: 200, prochaineDate: new Date('2027-07-10T00:00:00'), prochaineKm: 15000 };
  if (v.immat === 'ZZ-124-PJ') return { niveau: 'warn', kmRestant: 800, joursRestant: 3, prochaineDate: new Date('2026-12-25T00:00:00'), prochaineKm: 15000 };
  return { niveau: null, kmRestant: null, joursRestant: null, prochaineDate: null, prochaineKm: null };
};

// Extraction du vrai bloc FP.relances = { ... };
const a = src.indexOf('FP.relances = {');
assert.ok(a >= 0, 'FP.relances introuvable dans app.js');
const end = src.indexOf('\n};', a);
assert.ok(end >= 0, 'fin de FP.relances introuvable');
new Function('FP', 'window', 'data', src.slice(a, end + 3))(FP, undefined, data);

const out = FP.relances.entretiens();
const byImmat = Object.fromEntries(out.map(it => [it.immat, it]));

// (A) RETARD PAR KM, date lointaine → PRÉSENT + urgence 'retard' (c'est le bug corrigé)
assert.ok(byImmat['ZP-198-DE'], 'Le véhicule en retard PAR KM doit être relancé même si la date est lointaine');
assert.strictEqual(byImmat['ZP-198-DE'].urgence, 'retard', 'km dépassé → urgence = retard');

// (B) révision proche (warn) → PRÉSENT + urgence 'proche'
assert.ok(byImmat['ZZ-124-PJ'], 'Le véhicule dont la révision approche doit être relancé');
assert.strictEqual(byImmat['ZZ-124-PJ'].urgence, 'proche', 'warn → urgence = proche');

// (C) rien → ABSENT
assert.ok(!byImmat['AA-111-BB'], 'Un véhicule sans échéance de révision ne doit PAS être relancé');

console.log('✓ relances-revision-km : révision relancée au PREMIER des deux (km OU date) atteint');
