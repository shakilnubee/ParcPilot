// Relecture finale de l'audit du 28/12, défauts 1 à 8 — À QUI EST UN ÉTAT DES LIEUX ? La règle est écrite dans FP.edlHisto.periodeDe (app.js) et, pour
// l'espace conducteur, dans supabase/functions/_shared/edl-periode.mjs. Une ligne = un cas. Noms et plaques inventés.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { edlCertain, edlPour } from '../../supabase/functions/_shared/edl-periode.mjs';
const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bloc = (nom) => { const a = src.indexOf('\n' + nom + ' = '), b = src.indexOf('\n};', a); assert(a >= 0 && b > a, nom + ' introuvable'); return src.slice(a, b + 3); };
const CODE = new Function('FP', 'window', bloc('FP.periodeCouvre') + bloc('FP.affectations') + bloc('FP.edlHisto'));
let ok = 0, ko = 0;
const test = (n, f) => { try { f(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + e.message); } };

const J = new Date().toISOString().slice(0, 10), D = (n) => new Date(Date.parse(J) + n * 864e5).toISOString().slice(0, 10), cle = (n) => String(n || '').trim().toLowerCase();
const monter = (V1, chauffeur = '', leasing = false) => {
  const v = { id: 'V1', immat: 'ZZ-101-ZZ', km: 52000, chauffeur }, reglages = { affectations: { V1: structuredClone(V1) }, inspections: {} }, dits = [], fenetre = {};
  const FP = { settings: { get: () => reglages, save() {} }, condGroupKey: cle, vehById: () => v, estLeasing: () => leasing, estEmplacement: () => '', notifyError: (m) => dits.push(m), toast: (m) => dits.push(m), dateNum: (x) => x, num: (x) => String(x), setVehKm: (w, k) => k > w.km && !!(w.km = k) };
  CODE(FP, fenetre); const A = FP.affectations; A._sauver = () => {}; A._autoOk = () => true;
  return { FP, A, v, fenetre, dits, reglages, L: () => reglages.affectations.V1, insp: () => reglages.inspections.V1 || [], donner(n, d, ancien, km, o) { A.record('V1', n, d, ancien, km, o); v.chauffeur = n; }, recharger() { for (let i = 0; i < 3; i++) A.initDebutsNonLeasing({ vehicules: [v] }); },
    edl(sens, km, date, conducteur) { A.ensureInspection('V1', { sens, date, km, conducteur }); const r = A.applyEdlKm('V1', sens, km, date, { conducteur }); A.reanchorCurrent('V1'); return r; } };   // comme le bouton « Télécharger » / « Signer »
};
const P = (conducteur, debut, fin, kmDebut = null, kmFin = null, o = {}) => ({ conducteur, debut, fin, kmDebut, kmFin, ...o }), FLOU = { debutAConfirmer: true };
const B = 'Bob ESSAI', L = 'Léa TEST', Z = 'Zoé TEST', DP = 'Dépôt', bob = (fin = null, kmFin = null, o) => P(B, D(-300), fin, 10, kmFin, o), lea = (debut, km = null, o) => P(L, debut, null, km, null, o), LEA = () => lea(null, null, FLOU);
const n = (d) => (d ? Math.round((Date.parse(d) - Date.parse(J)) / 864e5) : null), vu = (x) => x.L().map((p) => [n(p.debut), n(p.fin), p.kmDebut ?? null, p.kmFin ?? null]);

// ───── La table : [cas, périodes, sens, km, jour, nom écrit, résultat attendu par période [début, fin, km départ, km fin] ; null = rien ne bouge et on le dit] ─────
const TABLE = [
  // 1. Le nom, quand il désigne une période plausible
  ['relève faite, puis remise de Léa', [bob(J, 49000), lea(J, 49000)], 'remise', 50000, 0, L, [[-300, 0, 10, 49000], [0, null, 50000, null]]],
  ['relève faite, puis restitution de Bob', [bob(J, 49000), lea(J, 49000)], 'restitution', 50000, 0, B, [[-300, 0, 10, 50000], [0, null, 50000, null]]],
  ['#2 pris et rendu le même jour, Bob parti avant', [bob(D(-8), 49000), lea(J, 49500)], 'restitution', 50000, 0, L, [[-300, -8, 10, 49000], [0, null, 49500, 50000]]],
  ['#2 pris et rendu le même jour que la relève', [bob(J, 49000), lea(J, 49000)], 'restitution', 50000, 0, L, [[-300, 0, 10, 49000], [0, null, 49000, 50000]]],
  ['#2 avec un dépôt entre les deux', [bob(D(-8), 49000), P(DP, D(-8), J), lea(J, 49500)], 'restitution', 50000, 0, L, [[-300, -8, 10, 49000], [-8, 0, null, null], [0, null, 49500, 50000]]],
  ['#3 restitution après coup, km de fin automatique', [bob(D(-2), 49000)], 'restitution', 50000, 0, B, [[-300, -2, 10, 50000]]],
  ['#3 idem, véhicule au Dépôt depuis', [bob(D(-2)), P(DP, D(-2), null)], 'restitution', 50000, 0, B, [[-300, -2, 10, 50000], [-2, null, null, null]]],
  ['restitution tardive de Bob, km sous le départ de Léa', [bob(D(-8), 49000), lea(D(-8), 50000)], 'restitution', 49900, -6, B, [[-300, -8, 10, 49900], [-8, null, 50000, null]]],
  ['restitution tardive de Bob, km AU-DESSUS du départ de Léa : rien n\'est remplacé, et on le dit', [bob(D(-8), 49000), lea(D(-8), 50000)], 'restitution', 51000, -6, B, [[-300, -8, 10, 49000], [-8, null, 50000, null]], 'Km de fin de Bob ESSAI non enregistré : 51000 km, c\'est plus que le départ de Léa TEST : 50000 km.'],
  ['idem, km de fin inconnu : pas repris non plus par le calcul', [bob(D(-8)), lea(D(-8), 50000)], 'restitution', 51000, -6, B, [[-300, -8, 10, null], [-8, null, 50000, null]], 'non enregistré'],
  ['relève, restitution de Bob, km de départ de Léa saisi à la main', [bob(J, 49000), lea(J, 49000, { kmDebutManuel: true })], 'restitution', 50000, 0, B, [[-300, 0, 10, 49000], [0, null, 49000, null]], 'non enregistré'],
  ['remise de Léa sous le km de fin automatique de Bob : il suit', [bob(J, 51500), lea(J, 51500)], 'remise', 50000, -10, L, [[-300, 0, 10, 50000], [0, null, 50000, null]], 'Km de fin mis au même chiffre'],
  ['idem, km de fin saisi à la main', [bob(J, 51500, { kmFinManuel: true }), lea(J, 51500)], 'remise', 50000, 0, L, [[-300, 0, 10, 51500], [0, null, 51500, null]], 'non enregistré'],
  ['#7 seul conducteur, déjà parti, remise d\'avant son début', [P(B, D(-100), D(-8))], 'remise', 5, -102, B, [[-102, -8, 5, null]]],
  ['remise signée la veille du départ, Bob l\'avait encore : le km, pas la date', [bob(D(-40), 49000), lea(D(-40))], 'remise', 50000, -41, L, [[-300, -40, 10, 49000], [-40, null, 50000, null]]],
  ['remise signée la veille, véhicule libre : km et date', [bob(D(-50), 49000), lea(D(-40))], 'remise', 50000, -41, L, [[-300, -50, 10, 49000], [-41, null, 50000, null]]],
  ['Zoé l\'a eu ce jour-là, Léa après', [bob(J, 49000), P(Z, J, J, 49500), LEA()], 'remise', 50000, 0, L, [[-300, 0, 10, 49000], [0, 0, 49500, null], [0, null, 50000, null]]],
  ['prénom seul sur le document', [bob(D(-9), 49000), lea(D(-9), 49000)], 'restitution', 50000, 0, 'lea', [[-300, -9, 10, 49000], [-9, null, 49000, 50000]]],
  ['Léa revenue : restitution tardive de sa première période', [P(L, D(-300), D(-200), 10, 900), P(B, D(-200), D(-8), 900, 49000), lea(D(-8), 49000)], 'restitution', 890, -198, L, [[-300, -200, 10, 890], [-200, -8, 900, 49000], [-8, null, 49000, null]]],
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
for (const [cas, periodes, sens, km, jour, nom, attendu, dit] of TABLE) test(cas, () => {
  const x = monter(periodes, (periodes.find((p) => !p.fin) || {}).conducteur || ''), avant = vu(x), r = x.edl(sens, km, D(jour), nom);
  assert.deepEqual(vu(x), attendu || avant); if (!attendu) { assert.equal(r, null); assert.equal(x.dits.length, 1); } if (dit) assert(x.dits.length === 1 && x.dits[0].includes(dit), x.dits.join()); x.recharger(); assert.deepEqual(vu(x), attendu || avant, 'après trois rechargements');
});

const PROPOSE = { kmSaisi: true, kmPropose: true };   // formulaire validé sans toucher au km proposé
// ───── 1. Mis en attente, puis repris quand le véhicule est donné ─────
test('#1 état des lieux de Léa AVANT « Terminer la remise » = même résultat qu\'après, avec ou sans date, leasing compris', () => {
  for (const leasing of [false, true]) for (const [date, o] of [[J, PROPOSE], [null, PROPOSE], [null, undefined]]) {
    const x = monter([bob()], B, leasing); x.edl('remise', 50000, J, L); x.donner(L, date, B, 49000, o); const y = monter([bob()], B, leasing); y.donner(L, date, B, 49000, o); y.edl('remise', 50000, J, L);
    assert.deepEqual(vu(x), [[-300, 0, 10, 49000], [0, null, 50000, null]]); assert.deepEqual(vu(x), vu(y)); x.recharger(); assert.deepEqual(vu(x), vu(y)); assert.deepEqual([x.A.kmPeriode(x.v, x.L()[0]), x.A.kmPeriode(x.v, x.L()[1])], [48990, 2000]);
  }
});
test('#1 Dépôt : remise datée de deux jours plus tôt, puis véhicule donné sans date → la relève est ce jour-là', () => {
  const x = monter([bob(D(-20), 49000), P(DP, D(-20), null, 49000)], DP); x.edl('remise', 50000, D(-2), L); x.donner(L, null, DP, null); assert.deepEqual(vu(x), [[-300, -20, 10, 49000], [-20, -2, 49000, 50000], [-2, null, 50000, null]]);
});
test('#1 jamais repris par un autre, ni trois mois après, ni sur un km saisi pour un autre jour ; le dernier état des lieux compte', () => {
  const x = monter([bob()], B); x.edl('remise', 50000, J, L); x.donner(Z, null, B, 49000); x.recharger(); assert.deepEqual(vu(x)[1], [0, null, 49000, null]);
  const y = monter([bob()], B); y.edl('remise', 30000, D(-90), L); y.donner(L, null, B, 49000); y.recharger(); assert.deepEqual(vu(y), [[-300, 0, 10, 49000], [0, null, 49000, null]]);
  const z = monter([bob()], B); z.edl('remise', 50000, D(-2), L); z.donner(L, J, B, 50100, { kmSaisi: true }); assert.deepEqual(vu(z)[1], [0, null, 50100, null]);
  const t = monter([bob()], B); t.edl('remise', 50000, J, L); t.edl('remise', 50050, J, L); t.donner(L, null, B, null); assert.equal(t.L()[1].kmDebut, 50050);
});
test('km proposé et date différente : le km signé passe devant ; km tapé : il est gardé, même le même jour', () => {
  for (const date of [D(-2), J, null]) for (const [o, km] of [[PROPOSE, 50000], [{ kmSaisi: true }, 49900]]) { const x = monter([bob()], B); x.edl('remise', 50000, J, L); x.donner(L, date, B, 49900, o); x.recharger(); assert.equal(x.L()[1].kmDebut, km); }
});
test('relève ramenée au jour de la remise signée : le km de fin suit, sauf saisi à la main', () => {
  const x = monter([bob()], B); x.edl('remise', 50000, D(-10), L); x.donner(L, null, B, 51500); x.recharger(); assert.deepEqual(vu(x), [[-300, -10, 10, 50000], [-10, null, 50000, null]]); assert.deepEqual(x.L().map((p) => x.A.kmPeriode(x.v, p)), [49990, 2000]);
  const y = monter([bob(null, 51000, { kmFinManuel: true })], B); y.edl('remise', 50000, D(-10), L); y.donner(L, null, B, 51500); assert.deepEqual(vu(y), [[-300, -10, 10, 51000], [-10, null, 51500, null]]); assert.match(y.dits.at(-1), /non enregistré/);
});
test('km mal tapé puis état des lieux refait : le voisin suit aussi la correction', () => {
  const x = monter([bob(J, 49000), lea(J, 49000)], L); x.edl('remise', 5000, J, L); x.edl('remise', 50000, J, L); assert.deepEqual(vu(x), [[-300, 0, 10, 50000], [0, null, 50000, null]]);
});
test('INVARIANT : quelle que soit la suite d\'actions, la somme des km des périodes ne dépasse jamais le compteur, rechargements compris', () => {
  const noms = [B, L, ''], ops = []; for (const j of [-10, 0]) for (const qui of noms) for (const sens of ['remise', 'restitution']) for (const ecart of [-700, 900]) ops.push([`${sens} ${qui || 'sans nom'} J${j} ${ecart}`, (x) => x.edl(sens, x.v.km + ecart, D(j), qui)]);
  for (const qui of [B, L, DP]) for (const [t, d, o] of [['sans date'], ['sans date, proposé', null, PROPOSE], ['J', J, PROPOSE], ['J-5', D(-5), PROPOSE]]) ops.push([`donné à ${qui} ${t}`, (x) => x.donner(qui, d, x.v.chauffeur, x.v.km, o)]);
  ops.push(['roule', (x) => { x.v.km += 1500; }]);
  const DEPARTS = [[[bob()], B], [[bob(D(-20), 49000), P(DP, D(-20), null, 49000)], DP], [[bob(D(-20), 49900), lea(D(-20), 50000)], L], [[bob(D(-20)), lea(D(-20))], L], [[bob(J, 49000), P(Z, J, J, 49500), LEA()], L], [[P(DP, D(-300), null, 100), LEA()], L], [[bob(D(-8), 49000)], '']];
  let n = 0; const fautes = [];
  for (const [per, ch] of DEPARTS) for (const a of ops) for (const b of ops) for (const c of process.env.GRILLE ? ops : [ops.at(-1), ops[(n * 7) % ops.length]]) {   // GRILLE=1 : toutes les suites de trois actions (long)
    const x = monter(per, ch), suite = [a, b, c]; n++;
    for (const [i, [, f]] of suite.entries()) { f(x); const somme = () => x.L().reduce((t, p) => t + (x.A.kmPeriode(x.v, p) || 0), 0); let s = somme(); if (s <= x.v.km && i === 2) { x.recharger(); s = somme(); } if (s > x.v.km) { fautes.push(suite.slice(0, i + 1).map((o) => o[0]).join(' > ') + ` : ${s} > ${x.v.km} ` + JSON.stringify(vu(x))); break; } }
  }
  assert(n > 15000); assert.equal(fautes.length, 0, fautes.length + ' sur ' + n + '\n' + [...new Set(fautes)].sort((a, b) => a.length - b.length).slice(0, 8).join('\n'));
});
test('VITESSE : les fiches ne sont pas relues à chaque état des lieux, et un changement de fiche est vu aussitôt', () => {
  const fiches = [{ key: 'bob', prenom: 'Bob' }, { key: 'lea', prenom: 'Léa' }]; let lectures = 0;
  const x = monter([bob(D(-200)), lea(D(-200)), P(Z, null, null, null, null, FLOU)], Z), F = x.FP; F.condGroupKey = (n) => { lectures++; return (fiches.find((f) => cle(n).startsWith(cle(f.prenom))) || {}).key || cle(n); }; x.fenetre.FP_DATA = { conducteurs: fiches };
  const y = monter([bob(D(-200)), lea(D(-200))], L), sansNom = [D(-300), D(-250), D(-200), D(-90)].map((date) => ({ date, sens: 'Entrée', km: 5 })); let lu = 0; y.FP.condGroupKey = (n) => { lu++; return cle(n); };
  y.reglages.inspections.V1 = sansNom; y.L().forEach((p) => y.A.kmPeriode(y.v, p)); y.recharger(); assert.equal(lu, 0, 'sans nom, une seule période possible : aucune recherche de fiche');
  x.reglages.inspections.V1 = [...sansNom, ...sansNom.map((i) => ({ ...i, sens: 'Sortie', pour: L }))]; for (let i = 0; i < 20; i++) { x.L().forEach((p) => x.A.kmPeriode(x.v, p)); x.recharger(); } assert(lectures <= 3, lectures + ' recherches pour 3 noms');
  for (const change of [() => { fiches[1].key = 'lea-2'; }, () => { fiches.splice(1, 1); }, () => { fiches.push({ key: 'max', prenom: 'Max' }, { key: 'lea-3', prenom: 'Léa' }); }, () => { fiches[2].masque = true; }]) { change(); const avant = lectures; x.A._cle(L); x.A._cle(L); assert.equal(lectures, avant + 1); assert.equal(x.A._cle(L), F.condGroupKey(L)); }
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
  ['seule conductrice', '', '2026-12-22', 'restitution', CUR, [], true], ['seule, deux périodes', '', '2026-12-22', 'restitution', CUR, [A(L, '2026-01-01', '2026-12-20')], true], ['deux « Léa » sans nom de famille : on ne sait pas', '', '2026-12-22', 'restitution', A('Léa', '2026-12-20', ''), [A('Léa', '2026-01-01', '2026-12-20')], false],
  ['prénom seul, aucun autre', 'Léa', '2026-12-22', 'restitution', CUR, [BOB], true], ['prénom seul, une autre Léa l\'a eu', 'Léa', '2026-12-22', 'restitution', CUR, [A('Léa AUTRE', '2026-01-01', '2026-12-20')], false], ['nom complet, fiche au prénom seul', L, '2026-12-22', 'restitution', A('Léa', '2026-12-20', ''), [BOB], false], ['prénom seul, date sûre', 'lea', '2026-12-21', 'remise', CUR, [BOB], true], ['homonymes : la date tranche', 'Alex', '2026-05-01', 'remise', A('Alex', '2026-12-20', ''), [A('Alex', '2026-01-01', '2026-12-20')], false],
]) test('espace conducteur — ' + cas, () => { assert.equal(edlPour(nom, date, sens, cur, autres), attendu); if (!nom) assert.equal(edlCertain(date, sens, cur, autres), attendu); });
console.log(`audit-28-12-n : ${ok} réussis, ${ko} en échec`); if (ko) process.exit(1);
