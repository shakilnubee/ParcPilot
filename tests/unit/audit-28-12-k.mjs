// 2e relecture de l'audit du 28/12, points 1, 8 et 9 : à qui est le km d'un état des lieux le jour d'une relève, qui a le véhicule quand
// d'anciennes périodes « Dépôt » sont restées ouvertes, et date de début effacée. Fonctions lues dans app.js. Noms et plaques inventés.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bloc = (nom) => { const a = src.indexOf('\n' + nom + ' = '), b = src.indexOf('\n};', a); assert(a >= 0 && b > a, nom + ' introuvable'); return src.slice(a, b + 3); };
let ok = 0, ko = 0;
const test = (n, f) => { try { f(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + e.message); } };

const J = '2026-12-28', HIER = '2026-12-27', cle = (n) => String(n || '').trim().toLowerCase();
const monter = (V1, inspections = []) => {
  const vehicules = [{ id: 'V1', immat: 'ZZ-101-ZZ', km: 50000, chauffeur: 'Léa TEST' }], reglages = { affectations: { V1 }, inspections: { V1: inspections } }, dits = [];
  const FP = { settings: { get: () => reglages, save() {} }, condGroupKey: cle, normPrenom: cle, normImmat: (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), vehById: () => vehicules[0], vehByImmat: () => vehicules[0], estLeasing: () => false, estEmplacement: () => '', notifyError: (m) => dits.push(m), toast: (m) => dits.push(m) };
  new Function('FP', 'FP_DATA', 'window', bloc('FP.periodeCouvre') + bloc('FP.conducteurHistoriqueVeh') + bloc('FP.affectations') + bloc('FP.edlHisto'))(FP, { vehicules }, { FP_DATA: { vehicules } });
  FP.affectations._sauver = () => {}; FP.affectations._autoOk = () => true;
  const A = FP.affectations; return { FP, A, dits, v: vehicules[0], L: () => reglages.affectations.V1, edl(sens, km, date, o) { A.ensureInspection('V1', { sens, date, km }); return A.applyEdlKm('V1', sens, km, date, o); }, recharger() { A.initDebutsNonLeasing({ vehicules }); return this.L(); } };
};
const P = (conducteur, debut, fin, o) => ({ conducteur, debut, fin, ...o }), FLOU = { debutAConfirmer: true };
const LEA = (o) => P('Léa TEST', null, null, { ...FLOU, ...o }), BOB = (fin = J, o) => P('Bob ESSAI', '2026-01-01', fin, { kmDebut: 10, kmFin: 50000, ...o });
const vu = (p) => [p.debut, p.kmDebut ?? null, p.kmFin ?? null, !!p.debutAConfirmer];
const BOB_INTACT = ['2026-01-01', 10, 50000, false];

// ───── 1 ─────
test('Bob rend, Léa prend le même jour sans date : la remise va à Léa, Bob garde ses 49 990 km', () => {
  for (const o of [undefined, { conducteur: 'Léa TEST' }]) { const x = monter([BOB(), LEA()]); assert.equal(x.edl('remise', 50000, J, o), true); assert.deepEqual(x.L().map(vu), [BOB_INTACT, [J, 50000, null, false]]); assert.equal(x.L()[0].kmDebutManuel, undefined); assert.equal(x.A.kmPeriode(x.v, x.L()[0]), 49990); assert.deepEqual(x.dits, []); }
});
test('par le vrai parcours : véhicule rendu puis donné « Plus tard » (record), et depuis le Dépôt', () => {
  const x = monter([BOB(null, { kmFin: null })]); x.A.record('V1', '', J, 'Bob ESSAI', 50000); x.A.record('V1', 'Léa TEST', null, '', null); x.edl('remise', 50000, J);
  assert.deepEqual(x.L().map((p) => p.kmDebut), [10, 50000]);
  const jour = new Date().toISOString().slice(0, 10), y = monter([P('Bob ESSAI', '2026-01-01', '2026-11-01', { kmDebut: 10, kmFin: 49000 }), P('Dépôt', '2026-11-01', null, { kmDebut: 49000 })]);
  y.A.record('V1', 'Léa TEST', null, 'Dépôt', null); y.A.setEntry('V1', 2, { debut: null }); assert.equal(y.L()[2].debutAConfirmer, true); y.edl('remise', 50000, jour); assert.deepEqual(y.L().map((p) => [p.conducteur, p.kmDebut, p.debut]), [['Bob ESSAI', 10, '2026-01-01'], ['Dépôt', 49000, '2026-11-01'], ['Léa TEST', 50000, jour]]);
});
test('Dépôt vers Léa : dépôt d\'un seul jour, dépôt sans date, dépôt seul avant elle', () => {
  for (const avant of [[BOB(), P('Dépôt', J, J)], [P('Dépôt', null, J)], [P('Dépôt', '2026-02-01', J, { kmDebut: 49000 })]]) { const x = monter([...avant, LEA()]); x.edl('remise', 50000, J, { conducteur: 'Léa TEST' }); assert.deepEqual(vu(x.L().at(-1)), [J, 50000, null, false]); assert.deepEqual(x.L().slice(0, -1).map((p) => p.kmDebut), avant.map((p) => p.kmDebut)); }
});
test('restitution du jour : au conducteur qui rend, jamais à celle qui prend (avec ou sans date, avec un dépôt entre les deux)', () => {
  for (const suite of [[LEA()], [P('Léa TEST', J, null, { kmDebut: 50000 })], [P('Dépôt', J, J), LEA()]]) { const x = monter([BOB(), ...suite]); x.edl('restitution', 50020, J, { conducteur: 'Bob ESSAI' }); assert.deepEqual(x.L().map((p) => p.kmFin ?? null), [50020, ...suite.map(() => null)]); }
});
test('vrai doute : rien n\'est écrit dans une période, on le dit, et le rechargement ne devine pas non plus', () => {
  const doutes = { 'pris et rendu le même jour par un autre': [[BOB(), P('Zoé TEST', J, J, { kmDebut: 50000 }), LEA()], 'remise', J], 'véhicule rendu, personne ne l\'a encore': [[BOB()], 'remise', J], 'rendu depuis longtemps': [[BOB('2026-11-01')], 'remise', J], 'état des lieux d\'avant la relève': [[P('Bob ESSAI', '2026-06-01', HIER, { kmDebut: 10 }), LEA()], 'remise', '2026-05-01'], 'restitution tardive de Bob, Léa l\'a déjà': [[BOB('2026-12-20'), P('Léa TEST', '2026-12-25', null, { kmDebut: 50000 })], 'restitution', '2026-12-22'] };
  for (const [n, [L, sens, d]] of Object.entries(doutes)) { const x = monter(structuredClone(L)); assert.equal(x.edl(sens, 50000, d), null, n); assert.deepEqual(x.L(), L, n); assert.equal(x.dits.length, 1, n); assert.match(x.dits[0], /on ne sait pas à qui/); if (x.L().some((p) => !p.fin)) assert.deepEqual(x.recharger(), L, n + ' (rechargé)'); }
});
test('le nom écrit sur l\'état des lieux tranche ; au nom de quelqu\'un d\'autre : ni km ni date pour celui qui a le véhicule', () => {
  const x = monter([BOB(), P('Zoé TEST', J, J), LEA()]); x.edl('remise', 50000, J, { conducteur: 'Léa TEST' }); assert.deepEqual(vu(x.L()[2]), [J, 50000, null, false]);
  const y = monter([BOB(), LEA()]); assert.equal(y.edl('remise', 50000, J, { conducteur: 'Bob ESSAI' }), null); assert.deepEqual(y.L(), [BOB(), LEA()]);
  const z = monter([BOB(), LEA()]); z.edl('remise', 50000, J, { conducteur: 'Inconnu DIVERS' }); assert.deepEqual(vu(z.L()[1]), [null, null, null, true]); assert.deepEqual(vu(z.recharger()[1]), [null, null, null, true]);
});
test('date non lue sur le document : km gardé, départ toujours « à confirmer », même après rechargement', () => {
  const x = monter([BOB('2026-11-01'), LEA()]); x.edl('remise', 50000, J, { conducteur: 'Léa TEST', dateLue: false }); assert.deepEqual(vu(x.L()[1]), [null, 50000, null, true]); assert.deepEqual(vu(x.recharger()[1]), [null, 50000, null, true]);
});
test('remise faite avant de donner le véhicule : reprise par le conducteur dont le nom est écrit dessus, par personne d\'autre', () => {
  for (const [nom, attendu] of [['', [J, 50000, null, false]], ['Léa TEST', [J, 50000, null, false]], ['Zoé TEST', [null, null, null, true]]]) { const x = monter([BOB()]); assert.equal(x.edl('remise', 50000, J, { conducteur: nom }), null); x.A.record('V1', 'Léa TEST', null, '', null); assert.deepEqual(x.recharger().map(vu), [BOB_INTACT, attendu], nom); }
});
test('un km saisi à la main n\'est jamais remplacé par l\'état des lieux d\'un autre jour ; une valeur automatique l\'est', () => {
  const M = { kmDebut: 49900, kmDebutManuel: true };
  const x = monter([BOB(), LEA(M)]); x.edl('remise', 50000, J); assert.deepEqual(vu(x.L()[1]), [J, 49900, null, false]);
  const y = monter([P('Léa TEST', '2026-11-01', null, M)]); y.edl('remise', 50000, J); assert.deepEqual(vu(y.L()[0]), ['2026-11-01', 49900, null, false]);
  const z = monter([P('Léa TEST', J, null, M)]); z.edl('remise', 50000, J); assert.equal(z.L()[0].kmDebut, 50000, 'même jour : l\'état des lieux signé fait foi');
  const a = monter([P('Léa TEST', '2020-01-02', null, { kmDebut: 6709 })]); a.edl('remise', 0, '2026-01-01'); assert.equal(a.L()[0].kmDebut, 0);
});
test('rechargement : la remise du jour de la relève complète Léa, pas la remise de Zoé qui l\'a eu une journée', () => {
  const insp = [{ date: J, sens: 'Entrée', km: 50000 }];
  assert.deepEqual(vu(monter([BOB(), LEA()], insp).recharger()[1]), [J, 50000, null, false]); assert.deepEqual(vu(monter([BOB(), P('Zoé TEST', J, J), LEA()], insp).recharger()[2]), [null, null, null, true]);
  const x = monter([P('Zoé TEST', J, J)], insp); assert.equal(x.A.ensureCourante(x.v).debut, null);
});
test('km parcourus le jour de la relève : la remise de Léa n\'est pas le départ de Bob, la restitution de Bob n\'est pas l\'arrivée de Léa', () => {
  const x = monter([], [{ date: J, sens: 'Entrée', km: 50000 }, { date: J, sens: 'Sortie', km: 50000 }]); x.v.km = 51000;
  assert.equal(x.A.kmPeriode(x.v, P('Bob ESSAI', '2026-01-01', J, { kmFin: 50000 })), null); assert.equal(x.A.kmPeriode(x.v, P('Léa TEST', J, null)), 1000);
});
test('fiche : la remise du jour est rangée sous Léa « à confirmer », la restitution sous Bob', () => {
  const x = monter([BOB(), LEA()]), doc = (s) => ({ type: 'etat-des-lieux', vehiculeId: 'V1', label: 'État des lieux — ' + s + ' — ' + J }), h = x.FP.edlHisto.parVehicule({ id: 'V1' }, [doc('remise'), doc('restitution')]), de = (n) => h.periodes.find((p) => p.conducteur.startsWith(n));
  assert.deepEqual([de('Bob').remise.length, de('Bob').restitution.length, de('Léa').remise.length, de('Léa').restitution.length], [0, 1, 1, 0]);
});

test('fiche : pris et rendu le même jour par un autre → « non rattaché » ; doublons d\'une même personne ce jour-là → toujours rangé', () => {
  const doc = { type: 'etat-des-lieux', vehiculeId: 'V1', label: 'État des lieux — remise — ' + J }, vus = (L) => { const h = monter(L).FP.edlHisto.parVehicule({ id: 'V1' }, [doc]); return [h.periodes.filter((p) => p.remise.length).length, h.orphelins.length]; };
  assert.deepEqual(vus([BOB(), P('Zoé TEST', J, J), LEA()]), [0, 1]); assert.deepEqual(vus([P('Dépôt', J, J), P('Dépôt', J, J), P('Dépôt', J, null)]), [1, 0]);
});

// ───── 8 ─────
test('périodes « Dépôt » restées ouvertes : le conducteur actuel est Léa « à confirmer », quel que soit l\'ordre', () => {
  const D = [P('Dépôt', '2026-02-01', null), P('Dépôt PXP', '2026-03-01', null)];
  for (const L of [[...D, LEA()], [LEA(), ...D], [D[0], LEA(), D[1]]]) assert.equal(monter(L).A.courante('V1').conducteur, 'Léa TEST');
  const x = monter([LEA(), ...D].map((p) => ({ ...p }))); x.A.record('V1', 'Zoé TEST', J, 'Léa TEST', 50100); assert.deepEqual([x.L()[0].fin, x.A.courante('V1').conducteur], [J, 'Zoé TEST'], 'la relève clôt bien Léa');
  assert.equal(monter([...D, P('Léa TEST', J, null)]).A.courante('V1').conducteur, 'Léa TEST'); assert.equal(monter([...D, P('Léa TEST', '2026-01-05', J)]).A.courante('V1').conducteur, 'Dépôt PXP');
});

// ───── 9 ─────
test('date de début effacée : « à confirmer », et plus aucune vieille amende pour lui ; jamais eu de date : inchangé', () => {
  const x = monter([P('Léa TEST', '2026-05-01', null)]); x.A.setEntry('V1', 0, { debut: null, kmDebut: null }); assert.deepEqual(vu(x.L()[0]), [null, null, null, true]);
  const h = x.FP.conducteurHistoriqueVeh('ZZ-101-ZZ', '2021-03-04'); assert.deepEqual([h.statut, h.nom, h.aConfirmer], ['inconnu', '', true]); assert.equal(x.recharger()[0].debut, null);
  x.A.setEntry('V1', 0, { debut: '2026-05-02' }); assert.deepEqual(vu(x.L()[0]), ['2026-05-02', null, null, false]);
  const y = monter([P('Léa TEST', null, null)]); y.A.setEntry('V1', 0, { debut: null, kmDebut: 12 }); assert.equal(y.L()[0].debutAConfirmer, undefined); assert.equal(y.FP.conducteurHistoriqueVeh('ZZ-101-ZZ', '2021-03-04').nom, 'Léa TEST');
  const z = monter([BOB()]); z.A.setEntry('V1', 0, { debut: '' }); assert.equal(z.L()[0].debutAConfirmer, true, 'période terminée : même règle'); const w = monter([LEA()]); w.A.setEntry('V1', 0, { debut: null }); assert.equal(w.L()[0].debutAConfirmer, true);
});
console.log(`audit-28-12-k : ${ok} réussis, ${ko} en échec`); if (ko) process.exit(1);
