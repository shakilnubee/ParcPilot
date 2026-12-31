#!/usr/bin/env node
/* Accord puis refus de l'assureur (décision du propriétaire) : le reste à charge est le coût moins l'argent réellement reçu.
 * Tout est inventé. Lancer : node tests/unit/audit-28-12-q.mjs */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const de = app.indexOf('FP.sinistreStatutOf = '), fin = app.indexOf('// ⚠️ SOURCE UNIQUE — DOSSIERS SINISTRES', de); assert.ok(de > 0 && fin > de);
let R = {}, F = [], ko = 0, grille = 0;
globalThis.window = { FP_DATA: { get factures() { return F; } } };
const FP = new Function('FP', app.slice(de, fin) + '\nreturn FP;')({ settings: { get: () => R, save() {} } });
const t = (n, f) => { try { f(); console.log('  ✅ ' + n); } catch (x) { ko++; console.log('  ❌ ' + n + '\n     ' + x.message); } };
const cas = (statut, d, montants = [1000]) => { F = montants.map((montantTTC, i) => ({ id: 's' + (i + 1), type: 'sinistre', montantTTC })); const k = F.length > 1 ? 'grp_1' : 's1';
  R = { sinistreGroupes: F.length > 1 ? Object.fromEntries(F.map((f) => [f.id, k])) : {}, sinistreStatut: statut ? { [k]: statut } : {}, sinistreAssurance: { [k]: d } }; return FP.sinistreFin(k, F); };
const v = (montant, destinataire) => ({ montant, destinataire }), RECU = [[{}, 0], [{ versements: [v(150)] }, 150], [{ pecGarage: 150 }, 150], [{ versements: [v(150, 'garage')] }, 150], [{ versements: [v(100)], pecGarage: 50 }, 150], [{ versements: [v(1200)] }, 1200]];
const SAISI = [{ pecConfirmee: 400 }, { franchiseAppliquee: 300 }, { pecConfirmee: 400, franchiseAppliquee: 300 }];

t('refus après un accord : coût moins l’argent reçu, par le bouton comme par le menu, partout le même chiffre', () => {
  for (const s of SAISI) for (const [r, n] of RECU) for (const [statut, d] of [['refuse', { decisionStatut: 'refus' }], ['rembourse', { decisionStatut: 'refus' }], ['partiel', { decisionStatut: 'refus' }], ['attente', { decisionStatut: 'refus' }], ['pec', { decisionStatut: 'refus' }], ['', { decisionStatut: 'refus' }], ['refuse', { refusChoisi: true }]]) {
    const dit = JSON.stringify([statut, s, r, d]), f = cas(statut, { ...s, ...r, ...d }), attendu = Math.max(0, 1000 - n);
    assert.deepEqual([f.refus, f.resteChargePrev, FP.resteChargeSinistre(F), FP.coutSinistre(F[0]), f.attendu, f.enAttente], [true, attendu, attendu, attendu, 0, false], dit);
    if (n < 400) assert.equal(f.suivi, 'refuse', dit);
  }
  assert.equal(cas('refuse', { pecConfirmee: 400 }).resteChargePrev, 1000, 'menu « Refusé », rien reçu, sans décision');
  assert.equal(cas('refuse', { decisionStatut: 'refus', pecConfirmee: 400, solde: true }).resteChargeDef, 1000, 'dossier soldé : le définitif suit');
  assert.equal(cas('refuse', { decisionStatut: 'refus', franchiseAppliquee: 300 }, []).resteChargePrev, null, 'coût inconnu : à déterminer, jamais la franchise');
});
t('sans accord ni franchise : l’argent reçu est déduit de la même façon par les deux chemins', () => {
  for (const [r, n] of RECU) for (const d of [{ decisionStatut: 'refus' }, { refusChoisi: true }]) assert.equal(cas('refuse', { ...r, ...d }).resteChargePrev, Math.max(0, 1000 - n), JSON.stringify([r, d]));
});
t('« Refusé » choisi au menu : même décision, rien à recevoir, comme avec le bouton', () => {
  for (const s of [{}, ...SAISI]) for (const [r] of RECU) {
    const lu = (d) => { const f = cas('refuse', { ...s, ...r, ...d }); return [f.decision, f.attendu, f.suivi, f.resteChargePrev, f.remboursementAttendu, FP.sinistreDecisionLabel(f)]; };
    assert.deepEqual(lu({ refusChoisi: true }), lu({ decisionStatut: 'refus' }), JSON.stringify([s, r])); assert.equal(lu({ refusChoisi: true })[5], 'Refus de prise en charge');
  }
});
t('refus avant d’avoir tout reçu : « Refusé », même enregistré « Remboursé » ou « Partiellement remboursé » avant cette version', () => {
  for (const [statut, d] of [['rembourse', { versements: [v(150)] }], ['paye-garage', { pecGarage: 150 }], ['partiel', { versements: [v(150)] }], ['partiel', {}], ['partiel', { pecConfirmee: 0 }]]) { const f = cas(statut, { decisionStatut: 'refus', ...d }); assert.deepEqual([f.suivi, f.enAttente, f.attendu], ['refuse', false, 0], JSON.stringify([statut, d])); }
  assert.equal(cas('rembourse', { decisionStatut: 'refus', pecConfirmee: 100, versements: [v(33.3), v(33.3), v(33.4)] }).suivi, 'rembourse', 'tout reçu, au centime près');
  assert.equal(cas('rembourse', { decisionStatut: 'refus', pecConfirmee: 0.3, versements: [v(0.1), v(0.1), v(0.1)] }).suivi, 'rembourse', 'arrondi');
  assert.deepEqual(['suivi', 'versementInconnu'].map((k) => cas('rembourse', { decisionStatut: 'refus' })[k]), ['rembourse', true], '« Remboursé » à la main, sans versement ni montant : inchangé');
});
t('dossier de deux factures : les parts font bien le reste à charge du dossier', () => {
  assert.equal(cas('rembourse', { decisionStatut: 'refus', pecConfirmee: 400, versements: [v(150)] }, [600, 400]).resteChargePrev, 850);
  assert.deepEqual(F.map((f) => FP.coutSinistre(f)), [510, 340]);
});
t('refus revenu en accord : ancien calcul ; ancien « Refusé » contredit par un accord ou un versement : inchangé', () => {
  for (const statut of ['refuse', 'attente', 'rembourse']) { const f = cas(statut, { decisionStatut: 'accord', pecConfirmee: 400, versements: [v(150)] }); assert.deepEqual([f.refus, f.resteChargePrev, f.attendu, f.suivi], [false, 600, 250, 'partiel']); }
  assert.equal(cas('refuse', { decisionStatut: 'accord', franchiseAppliquee: 300 }).resteChargePrev, 300);
  const f = cas('refuse', { pecConfirmee: 400, versements: [v(150)] }); assert.deepEqual([f.refus, f.resteChargePrev, f.attendu], [false, 600, 250]);
});
t('grille : hors refus de l’assureur, le reste à charge ne change pas (géré sans assureur compris)', () => {
  // Règle d'avant, recopiée ici exprès : elle sert de témoin.
  const avant = (st, d, e, g) => { const dec = d.decisionStatut || '', p = d.pecConfirmee; if (d.franchiseAppliquee != null) return d.franchiseAppliquee; if (p != null) return 1000 - p;
    if (dec === 'sans-assureur') return 1000; if (dec) return null; if (['pec', 'rembourse', 'paye-garage'].includes(st)) return d.franchise || 0; return Math.max(0, 1000 - e - (st === 'partiel' ? g : 0)); };
  for (const st of ['', 'attente', 'pec', 'partiel', 'rembourse', 'paye-garage', 'refuse']) for (const dec of [undefined, 'accord', 'conditionnel', 'sans-assureur']) for (const p of [undefined, 0, 400]) for (const a of [undefined, 300]) for (const c of [undefined, 200]) for (const e of [0, 150, 400]) for (const g of [0, 50]) for (const solde of [false, true]) {
    if (st === 'refuse' && !dec && !(e || g)) continue;   // un vrai refus : testé plus haut
    const d = JSON.parse(JSON.stringify({ decisionStatut: dec, pecConfirmee: p, franchiseAppliquee: a, franchise: c, versements: e ? [v(e)] : undefined, pecGarage: g || undefined, solde: solde || undefined })), f = cas(st, d); grille++;
    assert.deepEqual([f.refus, f.resteChargePrev], [false, avant(st, d, e, g)], JSON.stringify([st, d]));
  }
  assert.ok(grille > 3000);
});
if (ko) { console.log('\n' + ko + ' échec(s)'); process.exit(1); }
console.log('\n✅ Accord puis refus : tout est bon (' + grille + ' cas témoins).');
