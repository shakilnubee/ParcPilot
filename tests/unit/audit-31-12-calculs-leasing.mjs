#!/usr/bin/env node
/* AUDIT DU 31/12 (A07) — Loyers de leasing : le rapport mensuel, Contrats, Budget et l'assistant comptent les MÊMES contrats.
 * Le rapport ne lisait que les forfaits par plaque : un contrat ajouté dans Contrats n'y apparaissait pas.
 * Tout est inventé. Lancer : node tests/unit/audit-31-12-calculs-leasing.mjs */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bout = (d, f = '\n};') => { const a = app.indexOf('\n' + d) + 1, b = app.indexOf(f, a); assert.ok(a > 0 && b > a, d + ' introuvable'); return app.slice(a, b) + (f === '\n};' ? f : '') + '\n'; };
const ligne = (d) => { const a = app.indexOf('\n' + d) + 1; assert.ok(a > 0, d); return app.slice(a, app.indexOf('\n', a)) + '\n'; };
let S = {}; const FP = { settings: { get: () => S }, societeProfil: () => ({}), dedupeFactures: (l) => l, coutMois: () => 0 };
globalThis.window = { FP_DATA: { vehicules: [] } };
new Function('FP', 'const FP_DATA = window.FP_DATA;' + ligne('FP.normImmat = ') + ligne('FP.horsFlotte = ') + ligne('FP.ymLocal = ')
  + bout('FP.coutCompletFlotte = ') + bout('FP.leasingLocaleaseAnnuel = ') + bout('FP.leasingLoueurs = ') + bout('FP.estProprioLeasing = ') + ligne('FP.leasingMensuelFlotte = ')
  + bout('/*<leasing-flotte>*/', '/*</leasing-flotte>*/') + ligne('FP.getLeasingOverrides = ') + bout('FP._leaseMatchKeys = ') + bout('FP.leasingOverride = ') + bout('FP.leasingContrat = ') + bout('FP.estLeasing = ')
  + bout('FP.leasingEcheance = ') + bout('FP.leasingTermine = ') + ligne('FP.leasingActif = ') + bout('FP.leasingLoyerAt = ') + ligne('FP.leasingLoyerCourant = ') + bout('FP.leasingCoutContrat = '))(FP);

const veh = (n, o = {}) => ({ id: 'V' + n, immat: 'ZZ-10' + n + '-ZZ', statut: 'actif', ...o }), P = (n) => 'ZZ-10' + n + '-ZZ';
const lld = (n, o) => ({ id: 'c' + n, immat: P(n), loyerTTC: 310, dureeMois: 12, ...o });
const poser = (contrats, forfaits = {}, reste = {}) => { S = { localeaseContrats: contrats, leasingContrats: forfaits, ...reste }; };
const cas = (contrats, vehs = [veh(1)], factures = []) => { poser(contrats); return (ym) => { const r = FP.leasingMois(ym, { vehicules: vehs, factures }); return [r.nb, r.loyer]; }; };
const poste = (ym, data) => FP.coutCompletFlotte(ym, { data, settings: S }).postes.find((p) => p.key === 'leasing');
let n = 0; const egal = (a, b, m) => { assert.deepEqual(a, b, m + ' (' + process.env.TZ + ')'); n++; };

for (const tz of ['Europe/Paris', 'UTC', 'America/Martinique', 'Indian/Reunion']) {
  process.env.TZ = tz; new Date().getTimezoneOffset();

  // Le cas de l'audit : deux forfaits (360 + 300), aussi saisis comme contrats, et un 3e contrat de 250 € au 01/12/2026.
  const data = { vehicules: [veh(1), veh(2), veh(3), veh(4)], factures: [], amendes: [] };
  const f1 = { debut: '2024-12-28', loyer: 360, dureeMois: 36, kmContrat: 60000 }, f2 = { debut: '2024-02-27', loyer: 300, dureeMois: 36, kmContrat: 23500 };
  const trois = [lld(1, { debut: f1.debut, dureeMois: 36, loyerTTC: 360 }), lld(2, { debut: f2.debut, dureeMois: 36, loyerTTC: 300 }), lld(3, { debut: '2026-12-01', fin: '2027-12-01', loyerTTC: 250 })];
  poser(trois, { [P(1)]: f1, [P(2)]: f2 });
  egal([poste('2026-11', data).montant, poste('2026-11', data).note], [660, '2 véhicules en leasing'], 'novembre');
  egal([poste('2026-12', data).montant, poste('2026-12', data).note], [910, '3 véhicules en leasing'], 'décembre');
  egal([poste('2027-11', data).montant, poste('2027-12', data).montant], [610, 313.55], 'les contrats finissent : 27 jours sur 31 à 360 €');
  egal([FP.leasingEnCours(data, '2026-12-31').nb, FP.leasingEnCours(data, '2026-12-31').loyer, FP.leasingEnCours(data, '2026-11-30').aVenir], [3, 910, 1], 'en cours');

  // Début : le 1er (mois plein), en milieu de mois (prorata des jours), contrat futur.
  let m = cas([lld(1, { debut: '2026-12-01' })]); egal([m('2026-11'), m('2026-12'), m('2027-11'), m('2027-12')], [[0, 0], [1, 310], [1, 310], [0, 0]], 'début le 1er');
  m = cas([lld(1, { debut: '2026-12-22' })]); egal([m('2026-11'), m('2026-12'), m('2027-01'), m('2027-12')], [[0, 0], [1, 100], [1, 310], [1, 210]], 'début le 22');
  // Fin saisie en cours de mois, fin saisie la veille de l'anniversaire, heure d'été entre le début et la fin.
  m = cas([lld(1, { debut: '2025-01-01', fin: '2026-12-11' })]); egal([m('2026-11'), m('2026-12'), m('2027-01')], [[1, 310], [1, 110], [0, 0]], 'fin saisie le 11 : ce jour est dû');
  m = cas([lld(1, { debut: '2026-01-01', fin: '2026-12-31' })]); egal([m('2026-12'), m('2027-01')], [[1, 310], [0, 0]], 'fin le 31/12');
  m = cas([lld(1, { debut: '2026-12-01', dureeMois: 6 })]); egal([m('2027-05'), m('2027-06')], [[1, 310], [0, 0]], 'fin au 1er juin');
  // Avenants : prolongation, et nouveau loyer en cours de mois.
  m = cas([lld(1, { debut: '2025-01-01', avenants: [{ date: '2025-12-01', fin: '2027-01-01' }] })]); egal([m('2026-12'), m('2027-01')], [[1, 310], [0, 0]], 'prolongé');
  m = cas([lld(1, { debut: '2026-01-01', dureeMois: 36, avenants: [{ date: '2026-12-22', loyer: 620 }] })]); egal([m('2026-11'), m('2026-12'), m('2027-01')], [[1, 310], [1, 410], [1, 620]], 'nouveau loyer le 22');
  // Contrat renouvelé au 11/12 (deux contrats successifs) : un seul véhicule, chaque jour compté une fois ; contrat ressaisi : une fois.
  m = cas([lld(1, { debut: '2025-12-11' }), lld(1, { id: 'c1b', debut: '2026-12-11', loyerTTC: 620 })]); egal(m('2026-12'), [1, 520], 'renouvelé');
  // Premier contrat fini depuis longtemps, second sans fin proche : c'est le second qui fait foi, quel que soit l'ordre de saisie.
  for (const l of [[lld(1, { debut: '2001-01-01' }), lld(1, { id: 'c1b', debut: '2020-01-01', dureeMois: 1200, loyerTTC: 620 })]]) for (const o of [l, l.slice().reverse()]) { poser(o); egal([FP.leasingLLDde(P(1)).id, FP.leasingCoutContrat(P(1)).loyerMois], ['c1b', 620], 'contrat en cours'); }
  m = cas([lld(1, { debut: '2026-01-01' }), lld(1, { id: 'c1b', debut: '2026-01-01', immat: 'zz101zz' })]); egal(m('2026-06'), [1, 310], 'ressaisi');
  // Sans date : 1re mise en circulation, sinon compté (comme Contrats). Sans loyer : signalé, 0 €. Sans plaque : compté.
  m = cas([lld(1, { debut: '' })], [veh(1, { dateMiseEnCirculation: '2026-06-01' })]); egal([m('2026-05'), m('2026-06')], [[0, 0], [1, 310]], 'mise en circulation');
  m = cas([lld(1, { debut: '' })]); egal(m('2020-01'), [1, 310], 'sans aucune date');
  cas([lld(1, { debut: '2026-01-01', loyerTTC: null })]); egal(poste('2026-06', { vehicules: [veh(1)] }).note, '0 véhicule en leasing · 1 sans loyer saisi', 'sans loyer');
  m = cas([lld(1, { immat: '', debut: '2026-01-01' })]); egal(m('2026-06'), [1, 310], 'sans plaque');
  // Véhicule sorti : exclu, sauf jusqu'à sa date de sortie si elle est enregistrée (les mois passés ne changent pas).
  m = cas([lld(1, { debut: '2026-01-01' })], [veh(1, { statut: 'vendu' })]); egal(m('2026-06'), [0, 0], 'sorti sans date');
  S.vehCession = { V1: { date: '2026-12-11' } }; egal([m('2026-06'), m('2026-12'), m('2027-01')], [[1, 310], [1, 100], [0, 0]], 'sorti le 11/12');
  // Loyer modifié par plaque : il prime. Véhicule d'un loueur sans contrat : médiane des factures de leasing, comme Contrats et Budget.
  poser([lld(1, { debut: '2020-01-01', dureeMois: 1200 })], { ZZ101ZZ: { loyer: 400 } }); egal([FP.leasingMois('2026-06', { vehicules: [veh(1)] }).loyer, FP.leasingLocaleaseAnnuel({ vehicules: [veh(1)] }) / 12], [400, 400], 'loyer par plaque');
  poser([], {}, { loueurs: [{ nom: 'Loueur Test', prop: 'Loueur Test' }] });
  const d2 = { vehicules: [veh(1, { proprietaire: 'Loueur Test' })], factures: [450, 250, 250].map((x, i) => ({ id: 'f' + i, type: 'leasing', vehiculeImmat: 'ZZ101ZZ', date: '2026-0' + (i + 1) + '-05', montantTTC: x })) };
  egal([FP.leasingMois('2026-06', d2).loyer, FP.leasingMensuelFlotte(d2)], [250, 250], 'médiane des factures');
  egal(FP.leasingMois('2026-06', { vehicules: [] }).loyer, 0, 'société vide');
}
console.log('✅ audit-31-12-calculs-leasing : ' + n + ' vérifications OK');
