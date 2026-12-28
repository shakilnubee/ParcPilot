/* Sinistre remboursé en partie : l'état et le reste à recevoir se déduisent des montants (FP.sinistreFin).
   Le reste à charge ne bouge pas. Lancer : node tests/unit/audit-28-12-a.mjs */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync('assets/js/app.js', 'utf8');
const a = src.indexOf('FP.sinistreStatutOf = '), b = src.indexOf('// ⚠️ SOURCE UNIQUE — DOSSIERS SINISTRES', a);
assert.ok(a > 0 && b > a);
let R = {};
const FP = new Function('FP', src.slice(a, b) + '\nreturn FP;')({ settings: { get: () => R } });
const F = [{ id: 's1', type: 'sinistre', montantTTC: 1000, vehiculeImmat: 'ZZ-101-ZZ' }];
const cas = (statut, dossier, plus = {}) => { R = { sinistreStatut: statut ? { s1: statut } : {}, sinistreAssurance: { s1: dossier }, ...plus }; return FP.sinistreFin('s1', F); };
const v = (...m) => m.map((montant) => ({ montant }));
let n = 0; const t = (nom, f) => { f(); n++; console.log('  ✓ ' + nom); };

t('400 € accordés, 150 € reçus : partiel, reste 250 €, même enregistré « Remboursé »', () => {
  for (const s of ['', 'attente', 'pec', 'partiel', 'rembourse', 'paye-garage']) {
    const f = cas(s, { pecConfirmee: 400, versements: v(150) });
    assert.deepEqual([f.suivi, f.resteARecevoir, f.enAttente, f.regle, f.remboursementComplet], ['partiel', 250, true, false, false], s);
    assert.equal(FP.sinistresARecevoir(F).total, 250);
  }
  assert.equal(cas('rembourse', { pecConfirmee: 400, rembourse: 150 }).suivi, 'partiel', 'ancien champ unique');
});
t('solde complet → Remboursé ; « Remboursé » à la main sans versement le reste (décision du propriétaire, relecture 2 point 3)', () => {
  const f = cas('partiel', { pecConfirmee: 400, versements: v(150, 250) });
  assert.deepEqual([f.suivi, f.resteARecevoir, f.enAttente, f.regle], ['rembourse', 0, false, true]);
  assert.equal(FP.sinistresARecevoir(F).total, 0);
  assert.deepEqual([cas('rembourse', { pecConfirmee: 400 }).suivi, FP.sinistresARecevoir(F).total], ['rembourse', 0]);
  assert.equal(cas('attente', { pecConfirmee: 400 }).suivi, 'attente');
  assert.equal(cas('rembourse', { pecConfirmee: 0.3, versements: v(0.1, 0.2) }).suivi, 'rembourse', 'arrondi');
});
t('montant accordé inconnu : statut gardé, montant « à déterminer », jamais inventé', () => {
  assert.equal(cas('rembourse', { versements: v(150) }).suivi, 'rembourse');
  assert.equal(cas('partiel', { versements: v(150) }).enAttente, true);
  cas('attente', {}); const r = FP.sinistresARecevoir(F); assert.deepEqual([r.total, r.inconnus], [null, 1]);
});
t('garage, refus, soldé, étape sans objet', () => {
  assert.equal(cas('attente', { pecConfirmee: 400, pecGarage: 400 }).suivi, 'paye-garage');
  assert.equal(cas('paye-garage', { pecConfirmee: 400 }).enAttente, false);
  assert.deepEqual([cas('refuse', { pecConfirmee: 400 }).suivi, FP.sinistresARecevoir(F).total], ['refuse', 0]);
  assert.deepEqual([cas('rembourse', { pecConfirmee: 400, versements: v(150), solde: true }).suivi, FP.sinistresARecevoir(F).total], ['rembourse', 0]);
  assert.equal(cas('attente', { pecConfirmee: 400 }, { sinistreEtapeIgnore: { s1: { reglements: { date: '2026-12-01' } } } }).enAttente, false);
});
t('prise en charge pas encore versée : compte dans ce qui reste à recevoir', () => {
  const f = cas('pec', { pecConfirmee: 700 }); assert.deepEqual([f.suivi, f.enAttente, FP.sinistresARecevoir(F).total], ['pec', true, 700]);
  assert.equal(cas('pec', {}).regle, true, 'montant inconnu : comme avant');
});
t('reste à charge inchangé (valeurs relevées avant la correction)', () => {
  const rc = (...x) => { const f = cas(...x); return [f.resteChargePrev, FP.resteChargeSinistre(F), FP.coutSinistre(F[0])]; };
  assert.deepEqual(rc('rembourse', { pecConfirmee: 400, versements: v(150) }), [600, 600, 0]);
  assert.deepEqual(rc('attente', { pecConfirmee: 400, versements: v(150) }), [600, 600, 1000]);
  assert.deepEqual(rc('rembourse', { versements: v(150) }), [0, 0, 0]);
  assert.deepEqual(rc('attente', { versements: v(150) }), [850, 850, 1000]);
  assert.deepEqual(rc('pec', { franchise: 300 }), [300, 300, 0]);
  assert.deepEqual(rc('partiel', { pecConfirmee: 400, versements: v(150) }), [600, 600, 0]);   // nouvel état = comme « Remboursé »
});
t('incident à plusieurs factures : compté une fois ; statut posé sur une facture retrouvé', () => {
  R = { sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' }, sinistreStatut: { s2: 'attente' }, sinistreAssurance: { grp_1: { pecConfirmee: 400, versements: v(150) } } };
  const r = FP.sinistresARecevoir([...F, { id: 's2', type: 'sinistre', montantTTC: 200 }]); assert.deepEqual([r.dossiers.length, r.total], [1, 250]);
  delete R.sinistreAssurance; assert.equal(FP.sinistreFin('grp_1', [...F, { id: 's2', type: 'sinistre' }]).suivi, 'attente');
});
console.log(n + ' vérifications OK');
