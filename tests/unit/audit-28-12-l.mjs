#!/usr/bin/env node
/* Relecture 2 de l'audit du 28/12, sinistres : refus puis accord, « Remboursé » sans versement, dossier mis de côté.
 * Fonctions relues dans assets/js/app.js ; plaques et montants inventés. Lancer : node tests/unit/audit-28-12-l.mjs */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const de = app.indexOf('FP.sinistreStatutOf = '), fin = app.indexOf('// ⚠️ SOURCE UNIQUE — DOSSIERS SINISTRES', de); assert.ok(de > 0 && fin > de);
let R = {}, ko = 0;
const FP = new Function('FP', app.slice(de, fin) + '\nreturn FP;')({ settings: { get: () => R } });
const t = (n, f) => { try { f(); console.log('  ✅ ' + n); } catch (x) { ko++; console.log('  ❌ ' + n + '\n     ' + x.message); } };
const F = [{ id: 's1', type: 'sinistre', montantTTC: 1000, vehiculeImmat: 'ZZ-101-ZZ' }], v = (...m) => m.map((montant) => ({ montant }));
const cas = (statut, dossier, plus = {}) => { R = { sinistreStatut: statut ? { s1: statut } : {}, sinistreAssurance: { s1: dossier }, ...plus }; return FP.sinistreFin('s1', F); };
const etat = (...x) => { const f = cas(...x); return [f.suivi, f.enAttente, f.attendu, FP.sinistresARecevoir(F).total]; };

t('2. refusé puis accordé (statut « refuse » déjà enregistré) : 400 accordés, 150 reçus, 250 attendus', () => {
  for (const d of ['accord', 'confirme', 'conditionnel']) assert.deepEqual(etat('refuse', { decisionStatut: d, pecConfirmee: 400, versements: v(150) }), ['partiel', true, 250, 250], d);
  assert.deepEqual(etat('refuse', { decisionStatut: 'accord', pecConfirmee: 400 }), ['attente', true, 400, 400]);
  assert.deepEqual(etat('refuse', { decisionStatut: 'accord', pecConfirmee: 400, versements: v(150, 250) }), ['rembourse', false, 0, 0]);
  assert.deepEqual(etat('refuse', { decisionStatut: 'accord' }).slice(0, 3), ['attente', true, null], 'montant pas encore connu');
  assert.deepEqual(etat('refuse', { decisionStatut: 'accord', pecConfirmee: 400, pecGarage: 400 }), ['paye-garage', false, 0, 0]);
});
t('2. sans décision enregistrée, de l’argent reçu contredit le refus', () => {
  assert.deepEqual(etat('refuse', { pecConfirmee: 400, versements: v(150) }), ['partiel', true, 250, 250]);
  assert.equal(etat('refuse', { versements: v(150) })[0], 'rembourse');
});
t('2. un vrai refus reste refusé, même après un ancien versement ou une ancienne prise en charge', () => {
  for (const d of [{}, { decisionStatut: 'refus' }, { decisionStatut: 'sans-assureur' }, { decisionStatut: 'refus', pecConfirmee: 400 }, { decisionStatut: 'refus', pecConfirmee: 400, versements: v(150) }]) {
    const e = etat('refuse', d); assert.deepEqual([e[0], e[1], e[3]], ['refuse', false, 0], JSON.stringify(d));
  }
  assert.deepEqual(etat('pec', { decisionStatut: 'refus' }), ['refuse', false, 0, 0], 'accord puis refus');
});
t('3. « Remboursé » à la main sans versement : reste remboursé, rien d’attendu, versement non renseigné, même clôturé', () => {
  for (const d of [{}, { pecConfirmee: 400 }, { decisionStatut: 'accord', pecConfirmee: 400 }, { pecConfirmee: 400, dateCloture: '2026-05-01' }, { pecConfirmee: 400, versements: [] }]) {
    const e = etat('rembourse', d), f = cas('rembourse', d); assert.deepEqual([...e, f.regle, f.versementInconnu, FP.sinistreSuiviLabel(f)], ['rembourse', false, 0, 0, true, true, 'Remboursé (versement non renseigné)'], JSON.stringify(d));
  }
  const p = cas('rembourse', { pecConfirmee: 400, versements: v(150) }); assert.deepEqual([p.suivi, p.attendu, p.versementInconnu, FP.sinistreSuiviLabel(p)], ['partiel', 250, false, 'Partiellement remboursé']);
  assert.equal(cas('rembourse', { pecConfirmee: 400, versements: v(400) }).versementInconnu, false);
});
t('3. reste à charge identique à la version en ligne (valeurs relevées sur origin/main)', () => {
  const rc = (...x) => { const f = cas(...x); return [f.resteChargePrev, FP.resteChargeSinistre(F), FP.coutSinistre(F[0])]; };
  assert.deepEqual(rc('rembourse', {}), [0, 0, 0]);
  assert.deepEqual(rc('rembourse', { franchise: 300 }), [300, 300, 0]);
  assert.deepEqual(rc('rembourse', { pecConfirmee: 400 }), [600, 600, 0]);
  assert.deepEqual(rc('rembourse', { franchiseAppliquee: 200, dateCloture: '2026-05-01' }), [200, 200, 0]);
  assert.deepEqual(rc('refuse', { decisionStatut: 'accord', pecConfirmee: 400, versements: v(150) }), [600, 600, 1000]);
  assert.deepEqual(rc('refuse', { decisionStatut: 'refus' }), [1000, 1000, 1000]);
});
t('5. le statut d’un dossier mis de côté ne s’applique pas à l’incident', () => {
  const G = [...F, { id: 's2', type: 'sinistre', montantTTC: 200 }];
  R = { sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' }, sinistreStatut: { s2: 'refuse' }, sinistreAssurance: { grp_1: { pecConfirmee: 400, versements: v(150) }, s2: { decisionStatut: 'refus' } } };
  assert.deepEqual([FP.sinistreFin('grp_1', G).statutBrut, FP.sinistresARecevoir(G).total, FP.sinistreStatutOf(G[1])], ['', 250, '']);
  delete R.sinistreAssurance.s2; assert.equal(FP.sinistreStatutOf(G[1]), 'refuse', 'statut posé sur une facture, sans dossier à elle : inchangé');
});
if (ko) process.exit(1);
