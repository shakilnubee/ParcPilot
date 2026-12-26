#!/usr/bin/env node
/* Rattachement & comptage des sinistres (app.js) — SOURCE UNIQUE FP.sinistresDossiers /
 * FP.sinistreConducteur / FP.sinistresDeConducteur. Règle métier (consigne explicite) :
 *   • 1 dossier = 1 accident, quel que soit le nombre de factures (regroupé par clé de dossier).
 *   • Rattachement par clé STABLE : conducteur CONFIRMÉ, sinon affectation À LA DATE si unique & certaine,
 *     sinon « à vérifier » (non attribué). JAMAIS l'affectation ACTUELLE.
 *   node tests/unit/sinistre-attribution.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const start = app.indexOf('FP.sinistreGroupKey = function');
const end = app.indexOf('FP.factureTypeLabel =');
assert.ok(start > 0 && end > start, 'bloc sinistres introuvable dans app.js');
const src = app.slice(start, end);

// Stubs des dépendances runtime (settings, clé conducteur stable, affectation à la date, reste à charge).
const SETTINGS = {
  sinistreGroupes: { 'S-MULTI-b': 'S-MULTI-a' },      // 2 factures d'un même dossier
  sinistreStage: {},
  sinistreAssurance: {
    'S-DANIEL': { conducteur: 'Daniel BERNIER' },
    'S-AKRAM': { conducteur: 'Akram' },
    'S-ENG': { conducteur: 'Enguerrand' },
    'S-MULTI-a': { conducteur: 'Daniel BERNIER' },
    'S-OLD': {},                                       // pas de conducteur confirmé → affectation à la date
    'S-AMB': {},                                       // pas de confirmé + affectation ambiguë → à vérifier
  },
};
const COND_KEYS = { 'daniel bernier': 'daniel', 'daniel touraine': 'daniel-touraine', 'akram': 'akram', 'enguerrand': 'enguerrand' };
const HIST = {
  'ZD-110-QX|2026-07-10': { statut: 'certain', key: 'daniel-touraine', nom: 'Daniel TOURAINE' },
  'ZN-271-EC|2026-03-02': { statut: 'ambigu', key: null, nom: '' },
};
const FP = {
  settings: { get: () => SETTINGS },
  condGroupKey: (n) => COND_KEYS[String(n || '').trim().toLowerCase()] || String(n || '').trim().toLowerCase(),
  conducteurHistoriqueVeh: (immat, date) => HIST[String(immat) + '|' + String(date).slice(0, 10)] || { statut: 'inconnu', key: null, nom: '' },
  sinistreFin: (key, lines) => ({ resteChargePrev: (lines || []).reduce((a, l) => a + (Number(l.montantTTC) || 0), 0) }),
};
// eslint-disable-next-line no-new-func
new Function('FP', src)(FP);

const F = (id, immat, date, ttc) => ({ id, type: 'sinistre', vehiculeImmat: immat, date, montantTTC: ttc });
const factures = [
  F('S-DANIEL', 'ZL-436-LN', '2026-11-11', 495.05),   // confirmé Daniel BERNIER
  F('S-AKRAM', 'ZL-436-LN', '2026-11-01', 1258.88),   // confirmé Akram
  F('S-ENG', 'ZL-436-LN', '2026-06-16', 1258.88),     // confirmé Enguerrand
  F('S-MULTI-a', 'ZX-303-DY', '2026-05-03', 200),     // dossier à 2 factures (Daniel), …
  F('S-MULTI-b', 'ZX-303-DY', '2026-05-01', 100),     // … même clé de groupe
  F('S-OLD', 'ZD-110-QX', '2026-07-10', 300),         // pas confirmé → affectation à la date = TOURAINE
  F('S-AMB', 'ZN-271-EC', '2026-03-02', 400),         // pas confirmé + affectation ambiguë → à vérifier
  { id: 'NOT-SIN', type: 'entretien', vehiculeImmat: 'ZL-436-LN', date: '2026-01-01', montantTTC: 50 },
];

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

t('1 dossier = 1 accident : 7 factures sinistre (dont 2 d’un même dossier) → 6 dossiers', () => {
  const doss = FP.sinistresDossiers(factures);
  assert.equal(doss.length, 6);                         // S-MULTI compte pour 1, l’entretien exclu
  const multi = doss.find(d => d.key === 'S-MULTI-a');
  assert.ok(multi && multi.nbFactures === 2, 'le dossier à 2 factures = 1 accident, nbFactures=2');
});

t('conducteur CONFIRMÉ → clé stable (Daniel BERNIER → daniel)', () => {
  const d = FP.sinistresDossiers(factures).find(x => x.key === 'S-DANIEL');
  const c = FP.sinistreConducteur(d);
  assert.equal(c.key, 'daniel'); assert.equal(c.statut, 'confirme');
});

t('fiche Daniel (clé daniel) = SES dossiers seulement (11/11 + le dossier multi), pas Akram/Enguerrand', () => {
  const mine = FP.sinistresDeConducteur('daniel', factures).map(d => d.key).sort();
  assert.deepEqual(mine, ['S-DANIEL', 'S-MULTI-a']);
});

t('Akram et Enguerrand ne tombent JAMAIS sur la fiche de Daniel', () => {
  const mine = new Set(FP.sinistresDeConducteur('daniel', factures).map(d => d.key));
  assert.ok(!mine.has('S-AKRAM') && !mine.has('S-ENG'));
});

t('ancien dossier sans conducteur confirmé → affectation À LA DATE (TOURAINE), pas l’actuel', () => {
  const d = FP.sinistresDossiers(factures).find(x => x.key === 'S-OLD');
  const c = FP.sinistreConducteur(d);
  assert.equal(c.key, 'daniel-touraine'); assert.equal(c.statut, 'date');
  assert.deepEqual(FP.sinistresDeConducteur('daniel-touraine', factures).map(d => d.key), ['S-OLD']);
});

t('affectation ambiguë + pas de confirmé → « à vérifier » (non attribué)', () => {
  const d = FP.sinistresDossiers(factures).find(x => x.key === 'S-AMB');
  const c = FP.sinistreConducteur(d);
  assert.equal(c.key, null); assert.equal(c.statut, 'a-verifier');
  // n’apparaît sur la fiche de personne
  assert.equal(FP.sinistresDeConducteur('daniel', factures).some(d => d.key === 'S-AMB'), false);
});

t('montant = reste à charge du dossier (495,05 pour Daniel)', () => {
  const d = FP.sinistresDeConducteur('daniel', factures).find(x => x.key === 'S-DANIEL');
  assert.equal(Math.round(d.resteCharge * 100) / 100, 495.05);
});

console.log(`\n${ko ? '❌' : '✅'} sinistre-attribution : ${ok} ok, ${ko} ko\n`);
process.exit(ko ? 1 : 0);
