#!/usr/bin/env node
/* Un sinistre facturé sur plusieurs mois ou plusieurs années : son reste à charge est partagé, jamais compté deux fois.
 * Tout est inventé. Lancer : node tests/unit/audit-28-12-v.mjs */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bout = (d, f) => { const a = app.indexOf(d), b = app.indexOf(f, a); assert.ok(a >= 0 && b > a, d); return app.slice(a, b); };
let R = {}, F = []; globalThis.window = { FP_DATA: { get factures() { return F; } } };
const FP = new Function('FP', bout('FP.coutCompletFlotte = ', '\n};') + '\n};\n' + bout('FP.dedupeFactures = ', '\n};') + '\n};\n' + bout('FP.sinistreStatutOf = ', '// ⚠️ SOURCE UNIQUE — DOSSIERS SINISTRES') + '\nreturn FP;')({ settings: { get: () => R, save() {} }, leasingMois: () => ({ nb: 0, loyer: 0, partiels: 0, manquants: 0 }) });
const fac = (id, date, montantTTC, o = {}) => ({ id, date, montantTTC, type: 'sinistre', ...o });
const cas = (l, d = {}, statut = 'attente') => { F = l; R = { sinistreGroupes: Object.fromEntries(l.map((f) => [f.id, 'g'])), sinistreStatut: { g: statut }, sinistreAssurance: { g: d } }; };
const mois = (ym) => FP.coutCompletFlotte(ym, { data: { factures: F }, settings: R }).postes.find((p) => p.key === 'sinistres').montant;
const an = (a) => FP.resteChargeSinistre(F.filter((f) => (f.date || '').startsWith(a)));
const centimes = (x) => Math.round(x * 100);

cas([fac('a', '2026-10-05', 600), fac('b', '2026-11-20', 400)]); assert.deepEqual([mois('2026-10'), mois('2026-11'), mois('2026-12')], [600, 400, 0], 'deux mois : chacun sa part');
cas([fac('a', '2026-10-05', 600), fac('b', '2026-11-20', 400)], { franchiseAppliquee: 500 }, 'pec'); assert.deepEqual([mois('2026-10'), mois('2026-11')], [300, 200], 'franchise partagée, pas doublée');
cas([fac('a', '2026-12-05', 600), fac('b', '2027-01-20', 400)], { versements: [{ montant: 300 }] }); assert.deepEqual([an('2026'), an('2027'), FP.resteChargeSinistre(F)], [420, 280, 700], 'deux années : le remboursement n’est déduit qu’une fois');
cas([fac('a', '2026-10-05', 1000)], { versements: [{ montant: 300 }] }); assert.deepEqual([mois('2026-10'), an('2026')], [700, 700], 'une seule facture : inchangé');
cas([fac('a', '2026-10-05', 900, { description: 'Devis carrosserie' }), fac('b', '2026-11-20', 1000)]); assert.deepEqual([mois('2026-10'), mois('2026-11')], [0, 1000], 'un devis ne prend aucune part');
cas([fac('a', '2026-10-05', 900, { description: 'Devis carrosserie' })], { franchiseAppliquee: 500 }, 'pec'); assert.deepEqual([mois('2026-10'), mois('2026-11'), an('2026')], [500, 0, 500], 'devis seul : compté dans son mois comme dans l’année');
cas([fac('a', '2026-10-05', 1000), fac('b', '2026-11-20', 500)], { decisionStatut: 'accord' }); { const r = FP.coutCompletFlotte('2026-11', { data: { factures: F }, settings: R }); assert.deepEqual([r.aDeterminer, r.total], [1, 0], 'accord sans montant : à déterminer, jamais inventé'); }
cas([fac('a', '', 500), fac('b', '2026-11-20', 500)]); assert.equal(mois('2026-11'), 1000, 'une facture sans date ne fait rien perdre');
cas([fac('a', '2026-10-05', 1000, { numeroFacture: 'ZX-1001' }), fac('b', '2026-10-05', 1000, { numeroFacture: 'ZX1001' }), fac('c', '2026-11-05', 1000)]); assert.equal(FP.resteChargeSinistre(FP.dedupeFactures(F).filter((f) => f.date.startsWith('2026-10'))), 1000, 'la même facture enregistrée deux fois ne compte pas');

cas([fac('a', '2025-12-05', 1000, { numeroFacture: 'ZX-2001', description: 'Devis carrosserie' }), fac('b', '2026-01-20', 1000, { numeroFacture: 'ZX-2001' })], { coutEstime: 1000 });
assert.deepEqual([an('2025'), an('2026'), FP.resteChargeSinistre(FP.dedupeFactures(F))], [0, 1000, 1000], 'un devis et sa facture (même n°, même montant) ne sont pas des doublons');

let n = 7; const h = (m) => (n = (n * 1103515245 + 12345) % 2147483648) % m;
for (let i = 0; i < 3000; i++) {
  const l = Array.from({ length: 1 + h(5) }, (_, k) => fac('f' + k, h(12) ? `202${5 + h(3)}-${String(1 + h(12)).padStart(2, '0')}-1${h(9)}` : '', h(6) ? (1 + h(900000)) / 100 : 0));
  cas(l, [{}, { franchiseAppliquee: h(90000) / 100 }, { pecConfirmee: h(300000) / 100 }, { versements: [{ montant: h(200000) / 100 }] }, { decisionStatut: 'refus', versements: [{ montant: h(90000) / 100 }] }][h(5)], ['attente', 'partiel', 'pec'][h(3)]);
  const reste = FP.sinistreFin('g', l).resteChargePrev; if (reste == null) continue; const dit = JSON.stringify([l, R]);
  assert.equal(centimes(FP.resteChargeSinistre(l)), centimes(reste), dit);
  if (!l.some((f) => f.date)) continue;
  assert.equal(centimes(['2025', '2026', '2027'].reduce((t, a) => t + an(a), 0)), centimes(reste), 'années ' + dit);
  assert.equal(centimes([5, 6, 7].flatMap((a) => Array.from({ length: 12 }, (_, m) => mois(`202${a}-${String(m + 1).padStart(2, '0')}`))).reduce((t, x) => t + x, 0)), centimes(reste), 'mois ' + dit);
}
console.log('✅ reste à charge d’un sinistre : compté une seule fois, au centime près, par mois et par année (3 000 dossiers au hasard)');
