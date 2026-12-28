// Relecture finale de l'audit du 28/12, défauts 1 à 8 — À QUI EST UN ÉTAT DES LIEUX ? La règle est écrite dans FP.edlHisto.periodeDe (app.js) et, pour
// l'espace conducteur, dans supabase/functions/_shared/edl-periode.mjs. Une ligne = un cas. Noms et plaques inventés.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { edlCertain, edlPour } from '../../supabase/functions/_shared/edl-periode.mjs';
const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bloc = (nom) => { const a = src.indexOf('\n' + nom + ' = '), b = src.indexOf('\n};', a); assert(a >= 0 && b > a, nom + ' introuvable'); return src.slice(a, b + 3); };
let ok = 0, ko = 0;
const test = (n, f) => { try { f(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + e.message); } };

const J = new Date().toISOString().slice(0, 10), D = (n) => new Date(Date.parse(J) + n * 864e5).toISOString().slice(0, 10), cle = (n) => String(n || '').trim().toLowerCase();
const monter = (V1, chauffeur = '', leasing = false) => {
  const v = { id: 'V1', immat: 'ZZ-101-ZZ', km: 52000, chauffeur }, reglages = { affectations: { V1: structuredClone(V1) }, inspections: {} }, dits = [];
  const FP = { settings: { get: () => reglages, save() {} }, condGroupKey: cle, vehById: () => v, estLeasing: () => leasing, estEmplacement: () => '', notifyError: (m) => dits.push(m), toast: (m) => dits.push(m), dateNum: (x) => x };
  new Function('FP', 'window', bloc('FP.periodeCouvre') + bloc('FP.affectations') + bloc('FP.edlHisto'))(FP, {}); const A = FP.affectations; A._sauver = () => {}; A._autoOk = () => true;
  return { FP, A, v, dits, reglages, L: () => reglages.affectations.V1, insp: () => reglages.inspections.V1 || [], donner(n, d, ancien, km, o) { A.record('V1', n, d, ancien, km, o); v.chauffeur = n; }, recharger() { for (let i = 0; i < 3; i++) A.initDebutsNonLeasing({ vehicules: [v] }); },
    edl(sens, km, date, conducteur) { A.ensureInspection('V1', { sens, date, km, conducteur }); const r = A.applyEdlKm('V1', sens, km, date, { conducteur }); A.reanchorCurrent('V1'); return r; } };   // comme le bouton « Télécharger » / « Signer »
};
const P = (conducteur, debut, fin, kmDebut = null, kmFin = null, o = {}) => ({ conducteur, debut, fin, kmDebut, kmFin, ...o }), FLOU = { debutAConfirmer: true };
const B = 'Bob ESSAI', L = 'Léa TEST', Z = 'Zoé TEST', DP = 'Dépôt', bob = (fin = null, kmFin = null, o) => P(B, D(-300), fin, 10, kmFin, o), lea = (debut, km = null, o) => P(L, debut, null, km, null, o), LEA = () => lea(null, null, FLOU);
const n = (d) => (d ? Math.round((Date.parse(d) - Date.parse(J)) / 864e5) : null), vu = (x) => x.L().map((p) => [n(p.debut), n(p.fin), p.kmDebut ?? null, p.kmFin ?? null]);

// ───── La table : [cas, périodes, sens, km, jour, nom écrit, résultat attendu par période [début, fin, km départ, km fin] ; null = rien ne bouge et on le dit] ─────
const TABLE = [
  // 1. Le nom, quand il désigne une période plausible
  ['relève faite, puis remise de Léa', [bob(J, 49000), lea(J, 49000)], 'remise', 50000, 0, L, [[-300, 0, 10, 49000], [0, null, 50000, null]]],
  ['relève faite, puis restitution de Bob', [bob(J, 49000), lea(J, 49000)], 'restitution', 50000, 0, B, [[-300, 0, 10, 50000], [0, null, 49000, null]]],
  ['#2 pris et rendu le même jour, Bob parti avant', [bob(D(-8), 49000), lea(J, 49500)], 'restitution', 50000, 0, L, [[-300, -8, 10, 49000], [0, null, 49500, 50000]]],
  ['#2 pris et rendu le même jour que la relève', [bob(J, 49000), lea(J, 49000)], 'restitution', 50000, 0, L, [[-300, 0, 10, 49000], [0, null, 49000, 50000]]],
  ['#2 avec un dépôt entre les deux', [bob(D(-8), 49000), P(DP, D(-8), J), lea(J, 49500)], 'restitution', 50000, 0, L, [[-300, -8, 10, 49000], [-8, 0, null, null], [0, null, 49500, 50000]]],
  ['#3 restitution après coup, km de fin automatique', [bob(D(-2), 49000)], 'restitution', 50000, 0, B, [[-300, -2, 10, 50000]]],
  ['#3 idem, véhicule au Dépôt depuis', [bob(D(-2)), P(DP, D(-2), null)], 'restitution', 50000, 0, B, [[-300, -2, 10, 50000], [-2, null, null, null]]],
  ['restitution tardive de Bob, Léa a le véhicule', [bob(D(-8), 49000), lea(D(-8), 50000)], 'restitution', 50010, -6, B, [[-300, -8, 10, 50010], [-8, null, 50000, null]]],
  ['#7 seul conducteur, déjà parti, remise d\'avant son début', [P(B, D(-100), D(-8))], 'remise', 5, -102, B, [[-102, -8, 5, null]]],
  ['remise signée la veille du départ, Bob l\'avait encore : le km, pas la date', [bob(D(-40), 49000), lea(D(-40))], 'remise', 50000, -41, L, [[-300, -40, 10, 49000], [-40, null, 50000, null]]],
  ['remise signée la veille, véhicule libre : km et date', [bob(D(-50), 49000), lea(D(-40))], 'remise', 50000, -41, L, [[-300, -50, 10, 49000], [-41, null, 50000, null]]],
  ['Zoé l\'a eu ce jour-là, Léa après', [bob(J, 49000), P(Z, J, J, 49500), LEA()], 'remise', 50000, 0, L, [[-300, 0, 10, 49000], [0, 0, 49500, null], [0, null, 50000, null]]],
  ['prénom seul sur le document', [bob(D(-9), 49000), lea(D(-9), 49000)], 'restitution', 50000, 0, 'lea', [[-300, -9, 10, 49000], [-9, null, 49000, 50000]]],
  ['Léa revenue : restitution tardive de sa première période', [P(L, D(-300), D(-200), 10, 900), P(B, D(-200), D(-8), 900, 49000), lea(D(-8), 49000)], 'restitution', 950, -198, L, [[-300, -200, 10, 950], [-200, -8, 900, 49000], [-8, null, 49000, null]]],
  ['homonymes, restitution du jour : au premier', [P('Alex', D(-90), J, 10, 49000), P('Alex', null, null, null, null, FLOU)], 'restitution', 50000, 0, 'Alex', [[-90, 0, 10, 50000], [null, null, null, null]]],
  ['homonymes, remise du jour : au second', [P('Alex', D(-90), J, 10, 49000), P('Alex', null, null, null, null, FLOU)], 'remise', 50000, 0, 'Alex', [[-90, 0, 10, 49000], [0, null, 50000, null]]],
  // 1 bis. Le nom d'une personne qui n'a pas (ou plus) le véhicule : jamais au conducteur en place
  ['#1 Léa pas encore affectée, Bob en place', [bob()], 'remise', 50000, 0, L, null],
  ['#1 Léa pas encore affectée, véhicule au Dépôt', [bob(D(-20), 49000), P(DP, D(-20), null, 49000)], 'remise', 50000, 0, L, null],
  ['inconnu, restitution', [bob(D(-9), 49000), lea(D(-9), 49000)], 'restitution', 50000, 0, 'Inconnu DIVERS', null],
  ['inconnu, Léa « à confirmer »', [bob(J, 49000), LEA()], 'remise', 50000, 0, 'Inconnu DIVERS', null],
  ['Bob parti depuis longtemps, Léa a le véhicule', [bob(D(-200), 20000), lea(D(-200), 20000)], 'restitution', 50010, 0, B, null],
  ['remise au nom de Bob, qui vient de rendre', [bob(J, 49000), LEA()], 'remise', 50000, 0, B, null],
  // 2. Sans nom : la date et le sens
  ['relève, remise', [bob(J, 49000), lea(J, 49000)], 'remise', 50000, 0, '', [[-300, 0, 10, 49000], [0, null, 50000, null]]],
  ['relève, restitution', [bob(J, 49000), LEA()], 'restitution', 50000, 0, '', [[-300, 0, 10, 50000], [null, null, null, null]]],
  ['« — » n\'est pas un nom', [bob(J, 49000), lea(J, 49000)], 'remise', 50000, 0, '—', [[-300, 0, 10, 49000], [0, null, 50000, null]]],
  ['#8 Dépôt resté ouvert, Léa « à confirmer »', [P(DP, D(-300), null, 100), LEA()], 'remise', 50000, 0, '', [[-300, null, 100, null], [0, null, 50000, null]]],
  ['#7 seul conducteur, sans nom', [P(B, D(-100), D(-8))], 'remise', 5, -102, '', [[-102, -8, 5, null]]],
  ['#3 sans nom', [bob(D(-2), 49000)], 'restitution', 50000, 0, '', [[-300, -2, 10, 50000]]],
  ['seul conducteur en cours, restitution le jour de son départ', [P(B, J, null, 49000)], 'restitution', 50000, 0, '', [[0, null, 49000, 50000]]],
  ['véhicule rendu : la remise est au prochain', [bob(D(-8), 49000)], 'remise', 50000, 0, '', null],
  // 3. Deux personnes possibles
  ['Zoé l\'a eu ce jour-là, sans nom', [bob(J, 49000), P(Z, J, J, 49500), LEA()], 'remise', 50000, 0, '', null],
  ['Bob ou Léa, restitution entre les deux', [bob(D(-8), 49000), lea(D(-3), 50000)], 'restitution', 50000, -6, '', null],
  // Un km saisi à la main est gardé
  ['km de fin saisi à la main', [bob(D(-2), 49000, { kmFinManuel: true })], 'restitution', 50000, 0, B, [[-300, -2, 10, 49000]]],
  ['km de départ saisi à la main', [P(B, D(-300), null, 10, null, { kmDebutManuel: true })], 'remise', 50000, 0, B, [[-300, null, 10, null]]],
];
for (const [cas, periodes, sens, km, jour, nom, attendu] of TABLE) test(cas, () => {
  const x = monter(periodes, (periodes.find((p) => !p.fin) || {}).conducteur || ''), avant = vu(x), r = x.edl(sens, km, D(jour), nom);
  assert.deepEqual(vu(x), attendu || avant); if (!attendu) { assert.equal(r, null); assert.equal(x.dits.length, 1); } x.recharger(); assert.deepEqual(vu(x), attendu || avant, 'après trois rechargements');
});

// ───── 1. Mis en attente, puis repris quand le véhicule est donné ─────
test('#1 état des lieux de Léa AVANT « Terminer la remise » = même résultat qu\'après, avec ou sans date, leasing compris', () => {
  for (const leasing of [false, true]) for (const [date, o] of [[J, { kmSaisi: true }], [null, { kmSaisi: true }], [null, undefined]]) {
    const x = monter([bob()], B, leasing); x.edl('remise', 50000, J, L); x.donner(L, date, B, 49000, o); const y = monter([bob()], B, leasing); y.donner(L, date, B, 49000, o); y.edl('remise', 50000, J, L);
    assert.deepEqual(vu(x), [[-300, 0, 10, 49000], [0, null, 50000, null]]); assert.deepEqual(vu(x), vu(y)); x.recharger(); assert.deepEqual(vu(x), vu(y)); assert.deepEqual([x.A.kmPeriode(x.v, x.L()[0]), x.A.kmPeriode(x.v, x.L()[1])], [48990, 2000]);
  }
});
test('#1 Dépôt : remise datée de deux jours plus tôt, puis véhicule donné sans date → la relève est ce jour-là', () => {
  const x = monter([bob(D(-20), 49000), P(DP, D(-20), null, 49000)], DP); x.edl('remise', 50000, D(-2), L); x.donner(L, null, DP, null); assert.deepEqual(vu(x), [[-300, -20, 10, 49000], [-20, -2, 49000, null], [-2, null, 50000, null]]);
});
test('#1 jamais repris par un autre, ni trois mois après, ni sur un km saisi pour un autre jour ; le dernier état des lieux compte', () => {
  const x = monter([bob()], B); x.edl('remise', 50000, J, L); x.donner(Z, null, B, 49000); x.recharger(); assert.deepEqual(vu(x)[1], [0, null, 49000, null]);
  const y = monter([bob()], B); y.edl('remise', 30000, D(-90), L); y.donner(L, null, B, 49000); y.recharger(); assert.deepEqual(vu(y), [[-300, 0, 10, 49000], [0, null, 49000, null]]);
  const z = monter([bob()], B); z.edl('remise', 50000, D(-2), L); z.donner(L, J, B, 50100, { kmSaisi: true }); assert.deepEqual(vu(z)[1], [0, null, 50100, null]);
  const t = monter([bob()], B); t.edl('remise', 50000, J, L); t.edl('remise', 50050, J, L); t.donner(L, null, B, null); assert.equal(t.L()[1].kmDebut, 50050);
});
test('deux remises le même jour (Zoé puis Léa) : deux inspections, chacune la sienne', () => {
  const x = monter([bob(J, 49000), P(Z, J, J), LEA()], L); x.edl('remise', 49500, J, Z); x.edl('remise', 50000, J, L); assert.deepEqual(x.insp().map((i) => [i.pour, i.km]), [[L, 50000], [Z, 49500]]); assert.deepEqual(x.L().map((p) => p.kmDebut), [10, 49500, 50000]);
});
test('véhicule sans historique : le nom est gardé, l\'affectation créée au chargement ne prend pas l\'état des lieux d\'un autre', () => {
  const x = monter([], B); x.edl('remise', 50000, J, L); x.recharger(); assert.deepEqual(x.L().map((p) => [p.conducteur, p.kmDebut ?? null]), [[B, null]]);
  const y = monter([], L); y.edl('remise', 50000, J, L); y.recharger(); assert.equal(y.L()[0].kmDebut, 50000);
});

// ───── 4. Km parcourus ─────
test('#4 un état des lieux d\'un autre, ou douteux, ne compte dans aucun km parcouru', () => {
  const x = monter([bob(D(-8), 50000, { kmFinManuel: true }), lea(D(-8), 50000)], L); x.edl('restitution', 50010, D(-6), B); assert.deepEqual(x.L().map((p) => x.A.kmPeriode(x.v, p)), [49990, 2000]);
  const y = monter([bob(D(-8), 49000), lea(D(-8))], L); y.edl('remise', 10, D(-6), B); assert.equal(y.A.kmPeriode(y.v, y.L()[1]), null);
  const z = monter([bob(J, 49000), P(Z, J, J), lea(J)], L); z.edl('remise', 50000, J, ''); assert.deepEqual(z.L().map((p) => z.A.kmPeriode(z.v, { ...p })), [48990, null, null]);
  const t = monter([bob(D(-8), 49000), lea(D(-8))], L); t.reglages.inspections.V1 = [{ date: D(-6), sens: 'Entrée', km: 50000 }]; assert.equal(t.A.kmPeriode(t.v, t.L()[1]), 2000, 'ancien relevé sans nom, sans doute : compté comme avant');
});

// ───── 8 et fiche ─────
test('#8 fiche : la remise du jour est rangée sous Léa, pas sous le Dépôt resté ouvert ; un document au nom d\'un autre n\'est pas sous Léa', () => {
  const doc = (jour, nom) => ({ type: 'etat-des-lieux', vehiculeId: 'V1', label: 'État des lieux — remise — ' + D(jour), ...(nom ? { meta: { nom } } : {}) }), h = (x, d) => { const r = x.FP.edlHisto.parVehicule({ id: 'V1' }, [d]); return [r.periodes.filter((p) => p.remise.length).map((p) => p.conducteur).join(), r.orphelins.length]; };
  const x = monter([P(DP, D(-300), null), LEA()]); assert.deepEqual([h(x, doc(0)), h(x, doc(0, Z)), h(x, doc(-300))], [[L, 0], ['', 1], [DP, 0]]);
  const y = monter([bob(D(-8)), lea(D(-8))]); assert.deepEqual([h(y, doc(-3)), h(y, doc(-3, Z))], [[L, 0], ['', 1]]); assert.equal(y.FP.edlHisto.parConducteur([{ ...lea(D(-8)), vehId: 'V1' }], [doc(-3, Z), doc(-3, L), doc(-3)])[0].remise.length, 2);
});

// ───── 5 et 6. Espace conducteur : en cas de doute, rien ─────
const A = (conducteur, debut, fin) => ({ conducteur, debut, fin }), BOB = A(B, '2026-01-01', '2026-12-20'), CUR = A(L, '2026-12-20', ''), ZOE = A(Z, '2026-12-28', '2026-12-28'), CUR28 = A(L, '2026-12-28', '');
for (const [cas, nom, date, sens, cur, autres, attendu] of [
  ['#5 Zoé pris et rendu ce jour-là, sans nom', '', '2026-12-28', 'remise', CUR28, [ZOE], false], ['idem, au nom de Léa', L, '2026-12-28', 'remise', CUR28, [ZOE], true],
  ['#5 restitution de Bob, sans nom', '', '2026-12-22', 'restitution', CUR, [BOB], false], ['#6 au nom de Bob', B, '2026-12-22', 'restitution', CUR, [BOB], false], ['au nom de Léa, rendue le jour même', L, '2026-12-20', 'restitution', CUR, [BOB], true],
  ['sa remise, sans nom', '', '2026-12-20', 'remise', CUR, [BOB], true], ['sa restitution, le jour où elle a rendu', '', '2026-12-26', 'restitution', { ...CUR, fin: '2026-12-26' }, [BOB], true], ['remise du prochain, déjà signée', Z, '2026-12-28', 'remise', CUR, [BOB], false],
  ['seule conductrice', '', '2026-12-22', 'restitution', CUR, [], true], ['prénom seul, date sûre', 'lea', '2026-12-21', 'remise', CUR, [BOB], true], ['homonymes : la date tranche', 'Alex', '2026-05-01', 'remise', A('Alex', '2026-12-20', ''), [A('Alex', '2026-01-01', '2026-12-20')], false],
]) test('espace conducteur — ' + cas, () => { assert.equal(edlPour(nom, date, sens, cur, autres), attendu); if (!nom) assert.equal(edlCertain(date, sens, cur, autres), attendu); });
console.log(`audit-28-12-n : ${ok} réussis, ${ko} en échec`); if (ko) process.exit(1);
