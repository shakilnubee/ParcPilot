// Contre-audit de la PR 1839, points 1 à 4 et 7 à 9 : la règle, cas par cas (les vrais gestes : tests/audit-28-12-s.spec.js). Noms et plaques inventés.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as S from '../../supabase/functions/_shared/edl-periode.mjs';
const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bloc = (nom, si) => { const a = src.indexOf('\n' + nom + ' = '), b = src.indexOf('\n};', a); if (si && a < 0) return ''; assert(a >= 0 && b > a, nom + ' introuvable'); return src.slice(a, b + 3); };
const ligne = (nom) => { const m = src.match(new RegExp('\\n' + nom.replace('.', '\\.') + ' = .*')); assert(m, nom); return m[0]; };
const uneOuBloc = (nom) => (/\{\s*$/.test(ligne(nom)) ? bloc(nom) : ligne(nom));
const CODE = new Function('FP', 'FP_DATA', 'window', ['FP.normPrenom', 'FP.normNomComplet', 'FP.NON_CHAUFFEURS', 'FP.EMPLACEMENTS', 'FP.estEmplacement', 'FP.conducteursTous', 'FP.condKeyParNom', 'FP.condGroupKey', 'FP.condFicheDeVehicule', 'FP.lienChauffeurVeh', 'FP.conducteurContact', 'FP.periodeCouvre', 'FP.conducteurHistoriqueVeh', 'FP.affectations', 'FP.edlHisto', 'FP.conducteurs', 'FP.kmCollecte', 'FP.kmParConducteur'].map(uneOuBloc).join('\n') + bloc('FP._ficheDuVehicule', 1) + bloc('FP._ficheAuNom', 1));
let ok = 0, ko = 0; const test = (n, f) => { try { f(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + e.message); } };

const J = new Date().toISOString().slice(0, 10), D = (n) => new Date(Date.parse(J) + n * 864e5).toISOString().slice(0, 10), FLOU = { debutAConfirmer: true };
const M = 'Melchior TEST', I = 'Isabeau ESSAI', DP = 'Dépôt';
const P = (conducteur, debut, fin, kmDebut = null, kmFin = null, o = {}) => ({ conducteur, debut, fin, kmDebut, kmFin, ...o });
const C = (key, prenom, nom, o) => ({ key, prenom, name: prenom, nom, tel: '', email: key + '@exemple.test', ...o });
const GENS = [C('melchior-test', 'Melchior', 'TEST'), C('isabeau-essai', 'Isabeau', 'ESSAI')];
const monter = (V1, chauffeur = '', fiches = GENS, km = 50000) => {
  const v = { id: 'V1', immat: 'ZZ-101-ZZ', km, chauffeur, dateMiseEnCirculation: '2020-01-02' }, reglages = { affectations: V1 ? { V1: structuredClone(V1) } : {}, inspections: {} }, data = { vehicules: [v], conducteurs: fiches };
  const FP = { settings: { get: () => structuredClone(reglages), save() {}, origine: () => ({}) }, vehById: () => v, vehByImmat: () => v, kmActuel: (x) => x.km, estLeasing: () => false, notifyError() {}, toast() {}, dateNum: (x) => x, num: String, esc: String, persist: { update() {} }, lienConducteur: (n, l, k) => k, setVehKm: (w, k) => k > w.km && !!(w.km = k) };
  CODE(FP, data, { FP_DATA: data }); const A = FP.affectations; A._sauver = (s) => { reglages.affectations = structuredClone(s.affectations); }; A._autoOk = () => true;
  return { FP, A, v, data, L: () => reglages.affectations.V1 || [], insp: (l) => { reglages.inspections.V1 = l; }, ouvrir() { for (let i = 0; i < 3; i++) { A.ensureCourante(v); A.initDebutsNonLeasing(data); } } };
};
const n = (d) => (d ? Math.round((Date.parse(d) - Date.parse(J)) / 864e5) : null), vu = (x) => x.L().map((p) => [p.conducteur, n(p.debut), n(p.fin), p.kmFin ?? null, !!p.debutAConfirmer]);

// ───── 1. Rien n'est rouvert pour quelqu'un qui a déjà rendu ─────
for (const [cas, V1, nom, fiches] of [
  ['conducteur seul', [P(M, D(-90), J)], M],
  ['restitution antidatée', [P(M, D(-90), D(-60))], M],
  ['restitution antidatée, avant le retour du précédent', [P(I, D(-300), D(-20)), P(M, D(-60), D(-40))], M],
  ['Dépôt', [P(M, D(-90), D(-9)), P(DP, D(-9), J)], DP],
  ['Dépôt écrit autrement', [P(DP, D(-9), J)], 'depot'],
  ['nom abrégé sur le véhicule', [P(M, D(-90), J)], 'Melchior'],
  ['départ « à confirmer », puis rendu', [P(I, D(-90), D(-30)), P(M, null, J, null, null, FLOU)], M],
  ['conducteur renommé : même fiche', [P('Melchior ANCIEN', D(-90), J, null, null, { conducteurKey: 'melchior-test' })], M],
  ['homonymes, prénom seul des deux côtés', [P('Alex', D(-90), J)], 'Alex', [C('alex-a', 'Alex', 'AAA'), C('alex-b', 'Alex', 'BBB')]],
]) test('#1 rien ne se rouvre : ' + cas, () => { const x = monter(V1, nom, fiches), avant = vu(x); x.ouvrir(); assert.deepEqual(vu(x), avant); });
test('#1 on suit toujours un conducteur qui n\'a pas rendu le véhicule', () => {
  let x = monter(null, M); x.ouvrir(); assert.deepEqual(x.L().map((p) => [p.conducteur, p.debut, p.fin]), [[M, '2020-01-02', null]], 'historique vide');
  x = monter([P(M, D(-90), J)], I); x.ouvrir(); assert.deepEqual(vu(x), [[M, -90, 0, null, false], [I, null, null, null, true]], 'un autre');
  x = monter([P('Alex AAA', D(-90), J)], 'Alex BBB', [C('alex-a', 'Alex', 'AAA'), C('alex-b', 'Alex', 'BBB')]); x.ouvrir(); assert.equal(x.L().length, 2, 'homonymes : deux personnes');
  x = monter(null, DP); x.ouvrir(); assert.equal(x.L().length, 1, 'Dépôt : un conducteur comme un autre, une seule période');
});
test('#1 c) nom resté sur le véhicule après la restitution : pas de période « depuis l\'origine », pas d\'ancienne amende', () => {
  const x = monter([P(M, D(-90), D(-10), 10, 40000)], M); x.A.record('V1', I, null, M, 50000); x.v.chauffeur = I;
  assert.deepEqual(vu(x), [[M, -90, -10, 40000, false], [I, null, null, null, true]]); assert.equal(x.FP.conducteurHistoriqueVeh('ZZ', '2021-03-04').statut, 'inconnu');
  const y = monter(null, M); y.A.record('V1', I, J, M, 50000); assert.deepEqual(vu(y), [[M, null, 0, 50000, false], [I, 0, null, null, false]], 'historique vide : la sortie est tracée');
  const z = monter([P(I, D(-90), D(-10))], M); z.A.record('V1', '', J, M, 50000); assert.deepEqual(vu(z)[1], [M, null, 0, 50000, true], 'quelqu\'un avant lui : à confirmer'); assert.equal(z.FP.conducteurHistoriqueVeh('ZZ', D(-50)).nom, I);
});
test('#1 nom resté sur la fiche : une amende d\'après la restitution n\'est pas rabattue sur lui', () => {
  const x = monter([P(M, D(-90), D(-10))], M), h = x.FP.conducteurHistoriqueVeh('ZZ', D(-2)); assert.deepEqual([h.statut, h.rendu], ['inconnu', true]); assert.equal(x.FP.conducteurHistoriqueVeh('ZZ', D(-50)).nom, M);
});

// ───── 2. Une seule personne désignée partout ─────
const ISA = P(I, D(-20), null, 40000), FANTOME = P(M, null, null, null, null, FLOU), ALEX = [C('alex-a', 'Alex', 'AAA'), C('alex-b', 'Alex', 'BBB'), ...GENS], CLE = (k) => ({ conducteurKey: k });
for (const [cas, V1, nom, attendu, fiches] of [
  ['deux ouvertes : celle du conducteur du véhicule', [ISA, FANTOME], I, 'isabeau-essai'],
  ['une seule ouverte, à un autre : le nom du véhicule', [P(M, D(-90), null, 10, null, CLE('melchior-test'))], I, 'isabeau-essai'],
  ['véhicule sans nom : la période', [P(M, D(-90), null)], '—', 'melchior-test'],
  ['Dépôt sans fiche : personne', [P(M, D(-90), null)], DP, null],
  ['Siège : personne', [P(M, D(-90), null)], 'Siège', null],
  ['Dépôt qui a sa fiche : un conducteur comme un autre', [P(M, D(-90), null)], DP, 'depot', [...GENS, C('depot', 'Dépôt', '')]],
  ['prénom porté par deux personnes : la période', [P('Alex BBB', D(-9), null, null, null, CLE('alex-b'))], 'Alex', 'alex-b', ALEX],
  ['deux ouvertes, prénom porté par deux personnes', [P('Alex BBB', D(-9), null, null, null, CLE('alex-b')), FANTOME], 'Alex', 'alex-b', ALEX],
  ['homonymes : le bon', [P('Alex AAA', D(-9), null, null, null, CLE('alex-a'))], 'Alex BBB', 'alex-b', ALEX],
  ['nom introuvable (renommé) : la période', [P('Zoé NOUVEAU', D(-9), null, null, null, CLE('zoe-ancien'))], 'Zoya', 'zoe-ancien', [...GENS, C('zoe-ancien', 'Zoé', 'NOUVEAU')]],
  ['nom de famille = prénom d\'un autre : pas lui', [P('Gaspard ISABEAU', D(-9), null)], 'Gaspard ISABEAU', null],
  ['fiche archivée : ni lui, ni l\'autre', [P(M, D(-90), null)], I, null, [GENS[0], { ...GENS[1], masque: true }]],
]) test('#2 ' + cas, () => {
  const x = monter(V1, nom, fiches), F = x.FP, f = F.condFicheDeVehicule(x.v), k = F.kmCollecte._ficheDe(x.v).fiche;
  assert.deepEqual([f && f.key, k && k.key, F.kmCollecte.emailDe(x.v)], [attendu, attendu, attendu ? attendu + '@exemple.test' : '']);
  if (attendu) assert.deepEqual([F.lienChauffeurVeh(x.v), F.conducteurContact(nom, x.v).email], [attendu, attendu + '@exemple.test']);
});
test('#2 la période du conducteur du véhicule est devant, et c\'est elle qu\'on clôt ; l\'app et le serveur choisissent la même', () => {
  for (const [V1, nom, attendu] of [[[ISA, FANTOME], I, 0], [[FANTOME, ISA], I, 1], [[P(M, D(-90), null, 10), FANTOME], M, 0], [[P(DP, D(-300), null), FANTOME], M, 1], [[P(M, D(-90), null), P(I, D(-60), D(-9)), FANTOME], M, 2], [[P(M, D(-90), null), ISA], '', 1], [[P('Alex AAA', D(-20), null), P('Alex BBB', D(-9), null)], 'Alex AAA', 0]]) {
    const x = monter(V1, nom); assert.deepEqual(x.A.courante('V1'), V1[attendu], nom + ' app');
    const lignes = V1.map((p, i) => ({ conducteur: p.conducteur, debut: p.debut, fin: p.fin, ordre: i, extra: p.debutAConfirmer ? FLOU : {} })); assert.equal(S.trierAffectations(lignes, nom).pick, lignes[attendu], nom + ' serveur');
  }
  const x = monter([ISA, FANTOME], I); x.A.record('V1', 'Zoé TEST', J, I, 50000); assert.deepEqual(vu(x).map((p) => p.slice(0, 3)), [[I, -20, 0], [M, null, null], ['Zoé TEST', 0, null]]);
});

// ───── 3. Km : une seule fois, jamais zéro, jamais plus que le compteur ─────
const kms = (x) => x.L().map((p) => x.A.kmPeriode(x.v, p)), classement = (x) => Object.fromEntries(x.FP.kmParConducteur(x.data).map((c) => [c.nom, c.km]));
for (const [cas, V1, attendu, total] of [
  ['vraie période puis période en trop', [P(M, D(-90), null, 10), FANTOME], [49990, null], { [M]: 49990 }],
  ['l\'inverse', [FANTOME, P(M, D(-90), null, 10)], [null, 49990], { [M]: 49990 }],
  ['deux périodes identiques', [P(M, D(-90), null, 10), P(M, D(-90), null, 10)], [49990, 49990], { [M]: 49990 }],
  ['identiques, km sur la seconde', [P(M, D(-90), null), P(M, D(-90), null, 10)], [null, 49990], { [M]: 49990 }],
  ['deux départs, personne entre', [P(M, D(-90), null, 10), P(M, D(-30), null, 30000)], [49990, null], { [M]: 49990 }],
  ['deux départs, quelqu\'un entre', [P(M, D(-90), null, 10), P(I, D(-60), D(-30), 10000, 30000), P(M, D(-30), null, 30000)], [null, 20000, 20000], { [M]: 20000, [I]: 20000 }],
  ['ses propres km déjà clos', [P(M, D(-90), D(-30), 10, 30000), P(M, D(-90), null, 10), P(M, D(-30), null, 30000)], [29990, null, 20000], { [M]: 49990 }],
  ['identiques et terminées', [P(M, D(-90), J, 10, 50000), P(M, D(-90), J, 10, 50000)], [49990, 49990], { [M]: 49990 }],
  ['une seule période : comme avant', [P(I, D(-90), D(-30), 10, 30000), P(M, D(-30), null, 30000)], [29990, 20000], { [M]: 20000, [I]: 29990 }],
]) test('#3 ' + cas, () => { const x = monter(V1, M), c = classement(x); assert.deepEqual(kms(x), attendu); assert.deepEqual(c, total); assert(Object.values(c).reduce((a, b) => a + b, 0) <= x.v.km, 'jamais plus que le compteur'); });
test('#3 période en double close avec la vraie : son état des lieux de restitution n\'est pas compté deux fois', () => {
  const x = monter([P(M, D(-90), null, 10), P(M, D(-80), null, 10)], M); x.A.cloturerRestitution(x.v, { date: J, km: 50000 }); x.insp([{ date: J, sens: 'Sortie', km: 50000, pour: M }]);
  assert.deepEqual(x.L().map((p) => n(p.fin)), [0, 0]); assert.equal(kms(x).filter((k) => k != null).reduce((a, b) => a + b, 0), 49990);
});

// ───── 7. Clôturer ─────
test('#7 clôturer : le km monte au compteur, une fois le véhicule libéré ; jamais à la baisse', () => {
  const x = monter([P(M, D(-90), null, 10)], M, GENS, 10), vus = [], set = x.FP.setVehKm; x.FP.setVehKm = (v, k) => { vus.push([v.chauffeur, x.L().length]); x.A.ensureCourante(v); return set(v, k); };
  assert.equal(x.A.cloturerRestitution(x.v, { date: J, km: 50000 }).done, true); assert.deepEqual([x.v.km, x.v.chauffeur, vus, vu(x)], [50000, '', [['', 1]], [[M, -90, 0, 50000, false]]]);
  const y = monter([P(M, D(-90), null, 10)], M); y.A.cloturerRestitution(y.v, { date: J, km: 40000 }); assert.equal(y.v.km, 50000);
});
test('clôturer la période en trop d\'un autre : le conducteur actuel reste', () => {
  const x = monter([ISA, FANTOME], I), r = x.A.cloturerRestitution(x.v, { date: J, km: null, periode: x.L()[1] }); assert.deepEqual([r.conducteur, r.resteA, x.v.chauffeur, x.L().map((p) => n(p.fin))], [M, I, I, [null, 0]]);
});

// ───── 8 et 9. Espace conducteur ─────
const LG = (conducteur, debut, fin, extra = {}) => ({ conducteur, debut, fin, extra });
test('#8 rename : la période garde l\'ancien nom, sauf si tout change ; ses états des lieux restent à lui, pas à un homonyme', () => {
  const x = monter([P('Alex ANCIEN', D(-90), null), P('Alex AUTRE', D(-300), D(-90))], 'Alex ANCIEN', [C('alex', 'Alex', 'AUTRE'), C('alex-ancien', 'Alex', 'NOUVEAU')]); x.A.rename('Alex ANCIEN', 'Alex NOUVEAU'); assert.deepEqual(x.L()[0].anciensNoms, ['Alex ANCIEN']);
  assert.deepEqual(x.A._auNomDe(x.L(), 'Alex ANCIEN'), [0]); x.A.rename('Alex NOUVEAU', 'Alex ANCIEN'); assert.deepEqual(x.L()[0].anciensNoms, ['Alex NOUVEAU'], 'corrigé puis remis');
  const y = monter([P(M, D(-90), null)], M); y.A.rename(M, I); assert.equal(y.L()[0].anciensNoms, undefined, 'une autre personne');
});
test('#8 serveur : ancien nom, ou clé de fiche créée avec l\'ancien nom → à lui ; jamais le document d\'un autre', () => {
  const cur = LG('Léa NOUVEAU', D(-90), '', { anciensNoms: ['Léa ANCIEN'] }), bob = LG('Bob TEST', D(-300), D(-90));
  assert.equal(S.edlPour('Léa ANCIEN', D(-90), 'remise', cur, [bob]), true); assert.equal(S.edlPour('Léa ANCIEN', D(-90), 'remise', LG('Léa NOUVEAU', D(-90), '', { conducteurKey: 'lea-ancien' }), [bob]), true);
  for (const nom of ['Léa AUTRE', 'Bob TEST', 'Zoé ANCIEN']) assert.equal(S.edlPour(nom, D(-90), 'remise', cur, [bob]), false, nom);
  assert.equal(S.edlPour('Léa AUTRE', D(-90), 'remise', LG('Léa NOUVEAU', D(-90), '', { anciensNoms: ['Léa'] }), []), false, 'ancien nom = prénom seul');
  assert.equal(S.edlPour('Léa ANCIEN', D(-200), 'remise', cur, [LG('Léa ANCIEN', D(-300), D(-90))]), false, 'une vraie Léa ANCIEN avant elle : sa date tranche');
  assert.deepEqual(S.clesDe(cur), ['leanouveau', 'leaancien']);
});
test('#9 période en double : c\'est la même personne ; deux vraies personnes de même prénom restent séparées', () => {
  const d = D(-20), cert = (cur, h, stamp = d) => S.depotCertain(stamp, D(-10), cur, h);
  assert.equal(cert(LG(M, d, ''), [LG(M, d, null)]), true); assert.equal(cert(LG('Alex', d, ''), [LG('Alex', d, null)]), true, 'prénom seul, mêmes dates');
  assert.equal(cert(LG('Alex', d, ''), [LG('Alex', d, d)]), false, 'pris et rendu le même jour par un autre Alex'); assert.equal(cert(LG('Alex', d, ''), [LG('Alex', D(-90), d)], ''), true);
  assert.equal(cert(LG('Alex', d, '', { conducteurKey: 'alex-a' }), [LG('Alex', d, null, { conducteurKey: 'alex-b' })]), false, 'deux fiches'); assert.equal(cert(LG('Alex', null, ''), [LG('Alex', null, null)], ''), false, 'sans date : on ne sait pas');
  assert.equal(S.edlPour('Alex', D(-5), 'remise', LG('Alex', d, ''), [LG('Alex', d, null)]), true);
});
console.log(`audit-28-12-s : ${ok} réussis, ${ko} en échec`); if (ko) process.exit(1);
