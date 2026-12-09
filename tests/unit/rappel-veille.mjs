#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — Test du rappel « la veille » (supabase/functions/km-relance)
// ============================================================================
//  Vérifie la fonction PURE buildRappelTargets (rappel-veille.mjs) — la MÊME que
//  l'edge function utilise en production. On prouve :
//   • le BUG CORRIGÉ (Johanna / GT-818-LC) : un véhicule dont vehRdvGarage garde un
//     rdv PASSÉ (pneus fait) reçoit quand même le rappel de sa RÉVISION à venir,
//     lue dans les tâches réelles ;
//   • l'anti-DOUBLON : vehRdvGarage ET tâche « Révision » le même jour = 1 seul mail ;
//     • le GARDE-FOU : jamais de rappel sur une tâche AUTO (révision estimée au km) ;
//   • les exclusions habituelles (sourdine, CT ignoré, fait, hors date, hors garage).
//  Zéro dépendance réseau/Supabase.  Usage : node tests/unit/rappel-veille.mjs
// ============================================================================
import assert from 'node:assert/strict';
import { buildRappelTargets, normMotif } from '../../supabase/functions/km-relance/rappel-veille.mjs';

const DEMAIN = '2026-11-30';
let ok = 0, ko = 0;
const test = (nom, fn) => { try { fn(); ok++; console.log('  ✅ ' + nom); } catch (e) { ko++; console.log('  ❌ ' + nom + '\n     ' + (e.message || e)); } };

// ── BUG RÉEL (Johanna / GT-818-LC) : vehRdvGarage garde le PNEUS passé (24/11, fait),
//    la révision du 30/11 n'existe QUE comme tâche réelle → doit quand même partir. ──
test('Johanna : révision en tâche réelle malgré un vehRdvGarage passé → rappelée', () => {
  const veh = { id: 'V-026', prochain_ct: '2027-07-06' };
  const data = {
    vehRdvGarage: { 'V-026': { date: '2026-11-24', motif: 'Pneus', fait: true } },
    taches: [{ vehiculeId: 'V-026', titre: 'Révision', type: 'rdv', echeance: '2026-11-30', heure: '08:30', fait: false, statut: 'todo', auto: null }],
  };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), ['Révision']);
});

// ── Anti-doublon : les 4 autres véhicules ont RDV garage + tâche le même jour = 1 mail. ──
test('vehRdvGarage « Révision » + tâche « Révision » le même jour → un seul motif', () => {
  const veh = { id: 'V-001', prochain_ct: '' };
  const data = {
    vehRdvGarage: { 'V-001': { date: '2026-11-30', motif: 'Révision', fait: false } },
    taches: [{ vehiculeId: 'V-001', titre: 'Révision', type: 'rdv', echeance: '2026-11-30', fait: false, statut: 'todo' }],
  };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), ['Révision']);
});

// ── BUG RÉEL (GY-719-JY, 09/12/2026) : le MÊME rdv saisi 2× avec des LIBELLÉS DIFFÉRENTS
//    (vehRdvGarage « Maintenance » + tâche « Révision » → EN « Scheduled maintenance ») partait
//    en DEUX e-mails (la dédup par texte de motif ne les rapprochait pas). Désormais : UN SEUL
//    rappel garage par véhicule et par jour (priorité au rdv explicite). ──
test('GY-719-JY : même rdv, libellés différents (« Maintenance » + « Révision ») → UN SEUL rappel', () => {
  const veh = { id: 'V-719', prochain_ct: '' };
  const data = {
    vehRdvGarage: { 'V-719': { date: '2026-11-30', motif: 'Maintenance', fait: false } },
    taches: [{ vehiculeId: 'V-719', titre: 'Révision', type: 'rdv', echeance: '2026-11-30', fait: false, statut: 'todo' }],
  };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), ['Maintenance']);
});

// ── Deux tâches garage le même jour (sans vehRdvGarage) → un seul rappel (même rdv, 1 e-mail). ──
test('Deux tâches garage le même jour → un seul rappel garage', () => {
  const veh = { id: 'V-712', prochain_ct: '' };
  const data = { taches: [
    { vehiculeId: 'V-712', titre: 'Maintenance', type: 'rdv', echeance: '2026-11-30', fait: false, statut: 'todo' },
    { vehiculeId: 'V-712', titre: 'Révision', type: 'rdv', echeance: '2026-11-30', fait: false, statut: 'todo' },
  ] };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), ['Maintenance']);
});

// ── GARDE-FOU : une tâche AUTO (révision ESTIMÉE au km) ne déclenche JAMAIS de rappel. ──
test('Tâche AUTO (estimation) → aucun rappel', () => {
  const veh = { id: 'V-007', prochain_ct: '' };
  const data = { taches: [{ vehiculeId: 'V-007', titre: 'Révision', type: 'rdv', echeance: '2026-11-30', fait: false, statut: 'todo', auto: true }] };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), []);
});

// ── CT demain + révision réelle demain → les deux motifs (regroupés dans l'ordre). ──
test('CT + révision réelle le même jour → deux motifs', () => {
  const veh = { id: 'V-010', prochain_ct: '2026-11-30' };
  const data = { taches: [{ vehiculeId: 'V-010', titre: 'Révision', type: 'rdv', echeance: '2026-11-30', fait: false, statut: 'todo' }] };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), ['Contrôle technique', 'Révision']);
});

// ── Une tâche sans type rdv mais étiquetée « garage » compte comme un rendez-vous. ──
test('Tâche étiquetée « garage » (hors type rdv) → rappelée', () => {
  const veh = { id: 'V-011', prochain_ct: '' };
  const data = { taches: [{ vehiculeId: 'V-011', titre: 'Pneus', type: 'tache', etiquettes: ['garage'], echeance: '2026-11-30', fait: false, statut: 'todo' }] };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), ['Pneus']);
});

// ── Exclusions ──
test('Véhicule en sourdine (veh:all) → aucun rappel', () => {
  const veh = { id: 'V-020', prochain_ct: '2026-11-30' };
  const data = { ignores: { 'veh:all:V-020': 1 }, taches: [{ vehiculeId: 'V-020', titre: 'Révision', type: 'rdv', echeance: '2026-11-30', fait: false }] };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), []);
});
test('CT ignoré (conf:ct) → CT exclu', () => {
  const veh = { id: 'V-021', prochain_ct: '2026-11-30' };
  const data = { ignores: { 'conf:ct:V-021': 1 } };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), []);
});
test('Tâche déjà faite (fait/statut done) → exclue', () => {
  const veh = { id: 'V-022', prochain_ct: '' };
  const data = { taches: [
    { vehiculeId: 'V-022', titre: 'Révision', type: 'rdv', echeance: '2026-11-30', fait: true },
    { vehiculeId: 'V-022', titre: 'Pneus', type: 'rdv', echeance: '2026-11-30', statut: 'done' },
  ] };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), []);
});
test('Tâche datée un autre jour → exclue', () => {
  const veh = { id: 'V-023', prochain_ct: '' };
  const data = { taches: [{ vehiculeId: 'V-023', titre: 'Révision', type: 'rdv', echeance: '2026-12-15', fait: false }] };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), []);
});
test('Tâche admin (ni type rdv, ni étiquette garage) → exclue', () => {
  const veh = { id: 'V-024', prochain_ct: '' };
  const data = { taches: [{ vehiculeId: 'V-024', titre: 'Appeler assureur', type: 'tache', echeance: '2026-11-30', fait: false }] };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), []);
});
test('vehRdvGarage daté demain mais déjà fait → exclu', () => {
  const veh = { id: 'V-025', prochain_ct: '' };
  const data = { vehRdvGarage: { 'V-025': { date: '2026-11-30', motif: 'Révision', fait: true } } };
  assert.deepEqual(buildRappelTargets(veh, data, DEMAIN), []);
});
test('Aucune donnée / véhicule nul → tableau vide, pas d\'erreur', () => {
  assert.deepEqual(buildRappelTargets(null, null, DEMAIN), []);
  assert.deepEqual(buildRappelTargets({ id: 'V-x' }, {}, DEMAIN), []);
  assert.deepEqual(buildRappelTargets({ id: 'V-x' }, { taches: 'pasuntableau' }, DEMAIN), []);
});
test('normMotif : accents/casse/espaces ignorés pour le dédoublonnage', () => {
  assert.equal(normMotif('Révision'), normMotif('revision'));
  assert.equal(normMotif(' Contrôle  Technique '), 'controletechnique');
});

console.log('\n' + (ko ? '❌' : '✅') + ' rappel-veille : ' + ok + ' ok, ' + ko + ' ko');
process.exit(ko ? 1 : 0);
