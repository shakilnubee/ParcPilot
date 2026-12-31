#!/usr/bin/env node
/* Relecture de l'audit du 28/12 : « Partiellement remboursé » sans montant accordé, argent encore attendu,
 * enseignes de carburant sans prestataire. Fonctions relues dans assets/js/app.js ; plaques et montants inventés. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bloc = (de, a) => { const s = app.indexOf(de), e = app.indexOf(a, s); assert.ok(s > 0 && e > s, de); return app.slice(s, e); };
let ko = 0; const t = (n, f) => { try { f(); console.log('  ✅ ' + n); } catch (x) { ko++; console.log('  ❌ ' + n + '\n     ' + x.message); } };

// ── Sinistres ──
let R = {};
const S = new Function('FP', bloc('FP.sinistreStatutOf = ', '// ⚠️ SOURCE UNIQUE — DOSSIERS SINISTRES') + '\nreturn FP;')({ settings: { get: () => R } });
const F = [{ id: 's1', type: 'sinistre', montantTTC: 1000, vehiculeImmat: 'ZZ-101-ZZ' }];
const cas = (statut, dossier, plus = {}) => { R = { sinistreStatut: statut ? { s1: statut } : {}, sinistreAssurance: { s1: dossier }, ...plus }; return S.sinistreFin('s1', F); };
const v = (...m) => m.map((montant) => ({ montant }));
const couts = (...x) => { const f = cas(...x); return [f.resteChargePrev, S.resteChargeSinistre(F), S.coutSinistre(F[0])]; };

t('partiel, montant accordé inconnu : le reste à charge reste coût − reçu, comme « En attente »', () => {
  assert.deepEqual(couts('attente', { versements: v(150) }), [850, 850, 1000]);
  assert.deepEqual(couts('partiel', { versements: v(150) }), [850, 850, 1000]);
  assert.deepEqual(couts('partiel', {}), [1000, 1000, 1000]);
  assert.deepEqual(couts('partiel', { versements: v(150), franchise: 300 }), [850, 850, 1000], 'une franchise au contrat n’est pas une franchise appliquée');
});
t('partiel : la part versée au garage par l’assureur n’est pas à charge', () => assert.equal(couts('partiel', { versements: [{ montant: 150 }, { montant: 300, destinataire: 'garage' }] })[0], 550));
t('partiel : un montant connu ou une décision garde la priorité', () => {
  assert.deepEqual(couts('partiel', { pecConfirmee: 400, versements: v(150) }), [600, 600, 0]);
  assert.equal(couts('partiel', { franchiseAppliquee: 200, versements: v(150) })[0], 200);
  assert.equal(couts('partiel', { decisionStatut: 'accord', versements: v(150) })[0], null);
  assert.equal(couts('partiel', { decisionStatut: 'refus' })[0], 1000);
});
t('partiel, étape sans objet : reste rangé dans « Réglés »', () => {
  const f = cas('partiel', { versements: v(150) }, { sinistreEtapeIgnore: { s1: { reglements: { date: '2026-12-01' } } } });
  assert.deepEqual([f.enAttente, f.regle], [false, true]);
});
t('attendu : ce qu’on attend encore, 0 si soldé, payé au garage, refusé ou sans objet, inconnu si inconnu', () => {
  assert.equal(cas('', { pecConfirmee: 400, versements: v(150) }).attendu, 250);
  assert.equal(cas('pec', { pecConfirmee: 400 }).attendu, 400);
  assert.equal(cas('rembourse', { pecConfirmee: 400, versements: v(150), solde: true }).attendu, 0);
  assert.equal(cas('paye-garage', { pecConfirmee: 400 }).attendu, 0);
  assert.equal(cas('refuse', { pecConfirmee: 400 }).attendu, 0);
  assert.equal(cas('attente', { pecConfirmee: 400 }, { sinistreEtapeIgnore: { s1: { reglements: {} } } }).attendu, 0);
  assert.equal(cas('attente', {}).attendu, null);
});

// ── Enseignes de carburant ── (société sans aucun prestataire, puis société qui a DKV)
const P = (liste, soc) => { const FP = { activeSociete: () => soc, prestataireParFournisseur: (f) => liste.find((p) => String(f || '').toLowerCase().includes(p.nom.toLowerCase())) || null };
  new Function('FP', bloc('FP.estUlys = (f) =>', '// ⚠️ HELPER CANONIQUE — parse un montant'))(FP); return FP; };
for (const [nom, FP] of [['sans prestataire', P([], 'SOC-A')], ['avec DKV', P([{ id: 'p_dkv', nom: 'DKV' }], 'PXP')]]) {
  const f = (fournisseur, type = 'autre', o = {}) => ({ fournisseur, type, ...o });
  t(nom + ' : Shell, Total Access, Ulys et DKV de type « autre » ou vide = carburant et péages', () => {
    for (const x of ['Shell France', 'STATION SHELL A6', 'Total Access Lyon', ' TOTAL', 'TotalEnergies', 'Ulys', 'DKV Euro Service']) for (const ty of ['autre', 'Autre', '', null]) assert.equal(FP.estCarburantPeage(f(x, ty)), true, x + ' / ' + ty);
  });
  t(nom + ' : mots entiers, et jamais un autre type de facture ni une note de frais', () => {
    for (const x of ['Garage Ulysse', 'Shelley Auto', 'Nettoyage total', 'Totalement Propre', 'Sotatotal', '', null]) assert.equal(FP.estCarburantPeage(f(x)), false, String(x));
    for (const ty of ['entretien', 'achat', 'leasing', 'cession', 'sinistre']) assert.equal(FP.estCarburantPeage(f('Shell France', ty)), false, ty);
    assert.equal(FP.estCarburantPeage(f('Shell', 'note-frais', { source: 'note-frais', categorie: 'repas' })), false);
    assert.equal(FP.estCarburantPeage(f('Shell', 'autre', { source: 'note-frais', categorie: 'lavage' })), false);
  });
  t(nom + ' : ces factures ne sont pas des relevés de carte', () => {
    for (const x of ['Shell France', 'Total Access Lyon']) assert.deepEqual([FP.estTotalFleet(f(x)), FP.estUlys(f(x)), FP.estReleveCarburantPeage(f(x))], [false, false, false], x);
    assert.equal(FP.estReleveCarburantPeage(f('Ulys')), true); assert.equal(FP.estReleveCarburantPeage(f('X', 'carburant')), true); assert.equal(FP.estReleveCarburantPeage(f('X', '', { source: 'presta-p_x' })), true);
    assert.equal(FP.estReleveCarburantPeage(f('TotalEnergies', 'note-frais', { categorie: 'carburant' })), false);
  });
}
if (ko) process.exit(1);
