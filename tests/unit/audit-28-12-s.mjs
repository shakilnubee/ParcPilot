// Contre-audit de la PR 1839, points 1 à 4 et 7 à 9 : la règle, cas par cas (les vrais gestes : tests/audit-28-12-s.spec.js). Noms et plaques inventés.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as S from '../../supabase/functions/_shared/edl-periode.mjs';
const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bloc = (nom, si) => { const a = src.indexOf('\n' + nom + ' = '), b = src.indexOf('\n};', a); if (si && a < 0) return ''; assert(a >= 0 && b > a, nom + ' introuvable'); return src.slice(a, b + 3); };
const ligne = (nom) => { const m = src.match(new RegExp('\\n' + nom.replace('.', '\\.') + ' = .*')); assert(m, nom); return m[0]; };
const uneOuBloc = (nom) => (/\{\s*$/.test(ligne(nom)) ? bloc(nom) : ligne(nom));
const CODE = new Function('FP', 'FP_DATA', 'window', ['FP.normPrenom', 'FP.normNomComplet', 'FP.NON_CHAUFFEURS', 'FP.EMPLACEMENTS', 'FP.estEmplacement', 'FP.conducteursTous', 'FP.condKeyParNom', 'FP.condGroupKey', 'FP.condFicheDeVehicule', 'FP.lienChauffeurVeh', 'FP.conducteurContact', 'FP.periodeCouvre', 'FP.conducteurHistoriqueVeh', 'FP.affectations', 'FP.edlHisto', 'FP.conducteurs', 'FP.kmCollecte', 'FP.kmParConducteur'].map(uneOuBloc).join('\n') + bloc('FP._ficheDuVehicule', 1) + bloc('FP._lev'));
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
test('#8 rename : la période garde l\'ancien nom si c\'est la même personne, et seulement là ; jamais celle d\'un homonyme', () => {
  const x = monter([P('Alex ANCIEN', D(-90), null), P('Alex AUTRE', D(-300), D(-90))], 'Alex ANCIEN', [C('alex', 'Alex', 'AUTRE'), C('alex-ancien', 'Alex', 'NOUVEAU')]), OUI = { memePersonne: true };
  x.A.rename('Alex ANCIEN', 'Alex NOUVEAU', OUI); assert.deepEqual(x.L()[0].anciensNoms, { de: 'Alex NOUVEAU', noms: ['Alex ANCIEN'] }); assert.deepEqual(x.A._auNomDe(x.L(), 'Alex ANCIEN'), [0]);
  x.A.rename('Alex NOUVEAU', 'Àlex-Nouveau', {}); assert.deepEqual(x.L()[0].anciensNoms.noms, ['Alex ANCIEN'], 'accents, tiret : même nom'); x.A.rename('Àlex-Nouveau', 'Alex ANCIEN', OUI); assert.deepEqual(x.L()[0].anciensNoms.noms, ['Àlex-Nouveau'], 'corrigé puis remis');
  const y = monter([P('Alex AAA', D(-90), null)], 'Alex AAA'); y.A.rename('Alex AAA', 'Alex BBB'); assert.equal(y.L()[0].anciensNoms, undefined, 'sans réponse : rien n\'est gardé');
  const z = monter([P('Léa', D(-90), D(-50), null, null, { conducteurKey: 'lea-a' }), P('Léa', D(-50), D(-20), null, null, { conducteurKey: 'lea-b' }), P('Léa', D(-20), null)], 'Léa', [C('lea-a', 'Léa', 'AAA'), C('lea-b', 'Léa', 'BBB')]);
  z.A.rename('Léa', 'Léa NOUVEAU', { ...OUI, key: 'lea-a' }); assert.deepEqual(z.L().map((p) => p.conducteur), ['Léa NOUVEAU', 'Léa', 'Léa']);
});
const AVEC = (noms, de = 'Léa NOUVEAU') => ({ anciensNoms: { de, noms } });
test('#8 serveur : ancien nom confirmé → à lui ; jamais le document d\'un autre, jamais un nom tiré de la clé de fiche', () => {
  const cur = LG('Léa NOUVEAU', D(-90), '', AVEC(['Léa ANCIEN'])), bob = LG('Bob TEST', D(-300), D(-90));
  assert.equal(S.edlPour('Léa ANCIEN', D(-90), 'remise', cur, [bob]), true); assert.deepEqual(S.clesDe(cur), ['leanouveau', 'leaancien']);
  for (const nom of ['Léa AUTRE', 'Bob TEST', 'Zoé ANCIEN']) assert.equal(S.edlPour(nom, D(-90), 'remise', cur, [bob]), false, nom);
  assert.equal(S.edlPour('Léa AUTRE', D(-90), 'remise', LG('Léa NOUVEAU', D(-90), '', AVEC(['Léa'])), []), false, 'ancien nom = prénom seul');
  assert.equal(S.edlPour('Léa ANCIEN', D(-200), 'remise', cur, [LG('Léa ANCIEN', D(-300), D(-90))]), false, 'une vraie Léa ANCIEN avant elle : sa date tranche');
  assert.equal(S.edlPour('Léa ANCIEN', D(-90), 'remise', LG('Léa NOUVEAU', D(-90), '', { conducteurKey: 'lea-ancien' }), []), false, 'fiche réutilisée'); assert.deepEqual(S.clesDe(LG('Marie DE LIMA', D(-9), '', { conducteurKey: 'paul-de-sousa' })), ['mariedelima']);
  assert.equal(S.edlPour('Léa ANCIEN', D(-90), 'remise', LG('Zoé TEST', D(-90), '', AVEC(['Léa ANCIEN'])), []), false, 'période passée à Zoé, par n\'importe quel chemin'); assert.equal(S.edlPour('Marie DUBOIS', D(-9), 'remise', LG('Marie Claire DUBOIS', D(-9), ''), []), false, 'prénom composé');
});

// ───── Relecture de 8fe6dc6b ─────
test('R1 « Corriger » : les anciens noms partent avec la personne, restent si c\'est la même', () => {
  const K = { conducteurKey: 'melchior-test', anciensNoms: { de: M, noms: ['Melchior ANCIEN'] } }, SANS = { anciensNoms: K.anciensNoms }, essai = (o, patch) => { const x = monter([P(M, D(-90), null, 10, null, o)], M); x.A.setEntry('V1', 0, patch); return [x.L()[0].anciensNoms?.noms, x.L()[0].conducteurKey]; };
  for (const o of [K, SANS]) assert.deepEqual(essai(o, { conducteur: I, conducteurKey: 'isabeau-essai' }), [undefined, 'isabeau-essai']);
  assert.deepEqual(essai(K, { conducteur: I, conducteurKey: 'melchior-test' }), [undefined, undefined], 'nom tapé, clé restée de l\'ancien'); assert.deepEqual(essai(SANS, { conducteur: 'Zoé TEST' }), [undefined, undefined]);
  assert.deepEqual(essai(K, { conducteur: 'Melchior', conducteurKey: 'melchior-test' }), [['Melchior ANCIEN'], 'melchior-test']); assert.deepEqual(essai(SANS, { conducteur: 'Melchior', conducteurKey: 'melchior-test' }), [['Melchior ANCIEN'], 'melchior-test']); assert.deepEqual(essai(K, { fin: J }), [['Melchior ANCIEN'], 'melchior-test']);
  const h = monter([P('Alex AAA', D(-9), null, null, null, { anciensNoms: { de: 'Alex AAA', noms: ['Alex VIEUX'] } })], 'Alex AAA', [C('alex-b', 'Alex', 'BBB')]); h.A.setEntry('V1', 0, { conducteur: 'Alex BBB', conducteurKey: 'alex-b' }); assert.equal(h.L()[0].anciensNoms, undefined, 'homonyme');
});
test('R3 rendu puis repris : record ouvre une période, même au même nom ; un homonyme qui a sa fiche est un changement', () => {
  const x = monter([P(M, D(-90), D(-10), 10, 40000)], M); x.A.record('V1', M, D(-2), M, 50000); assert.deepEqual(vu(x).map((p) => p.slice(0, 3)), [[M, -90, -10], [M, -2, null]]); x.A.record('V1', M, J, M, 50000); assert.equal(x.L().length, 2, 'sans doublon');
  const y = monter([P('Alex AAA', D(-90), null, 10)], 'Alex AAA', [C('alex-a', 'Alex', 'AAA'), C('alex-b', 'Alex', 'BBB')]); y.A.record('V1', 'Alex BBB', J, 'Alex AAA', 50000); assert.deepEqual(vu(y).map((p) => p.slice(0, 3)), [['Alex AAA', -90, 0], ['Alex BBB', 0, null]]);
});
test('R4 la fiche d\'un nom : tous les mots, sinon personne', () => {
  const F = [C('jean', 'Jean', 'MARTIN'), C('marie', 'Marie', 'DUBOIS'), C('daniel', 'Daniel', 'BERNIER'), C('alex-a', 'Alex', 'AAA'), C('alex-b', 'Alex', 'BBB'), C('paul', 'Paul', 'DE SOUSA'), C('zoe', 'Zoé', ''), C('helene', 'Hélène', 'NOËL'), C('jp', 'Anne-Lise', 'ROY'), C('parti', 'Gaspard', 'TEST', { masque: true })];
  for (const [periode, veh, attendu] of [['Jean Pierre DURAND', 'Jean Pierre DURAND', null], [null, 'Jean Pierre DURAND', null], ['Jean Pierre DURAND', '', null], [null, 'Marie Claire DUBOIS', null], ['Daniel BERNIER', 'Daniel C', 'daniel']]) {
    const y = monter(periode ? [P(periode, D(-9), null)] : [], veh, F), f = y.FP.condFicheDeVehicule(y.v); assert.deepEqual([f && f.key, y.FP.kmCollecte.emailDe(y.v), y.FP.conducteurContact(veh, y.v).email], [attendu, attendu ? attendu + '@exemple.test' : '', attendu ? attendu + '@exemple.test' : undefined], periode + ' / ' + veh);
  }
  const x = monter([], '', F), cle = (n) => { const c = x.FP.conducteurs.auNom(n); return c ? c.key : null; };
  for (const [nom, attendu] of [['Jean Pierre DURAND', null], ['Jean-Pierre DURAND', null], ['Marie Claire DUBOIS', null], ['Jean Pierre', null], ['Jean', 'jean'], ['MARTIN Jean', 'jean'], ['Daniel C', null], ['Daniel B', 'daniel'], ['Daniel', 'daniel'], ['Alex', null], ['Alex BBB', 'alex-b'], ['Alex CCC', null],
    ['Paul SOUSA', 'paul'], ['paul de sousa', 'paul'], ['Zoé MARTIN', 'zoe'], ['Zoé Anne MARTIN', null], ['helene noel', 'helene'], ['Anne Lise ROY', 'jp'], ['anne-lise', 'jp'], ['Anne ROY', null], ['Gaspard TEST', 'parti'], ['Gaspard', null], ['—', null], ['', null]]) assert.equal(cle(nom), attendu, nom);
});
test('R5 rendre le véhicule ne clôt pas la période d\'un homonyme sans fiche', () => {
  const x = monter([P('Alex AAA', D(-90), null), P('Alex BBB', D(-9), null)], 'Alex AAA', [C('alex-a', 'Alex', 'AAA')]), r = x.A.cloturerRestitution(x.v, { date: J, periode: x.L()[0] }); assert.equal(r.done, true); assert.deepEqual(vu(x).map((p) => p[2]), [0, null]);
});
test('R6 l\'application et le serveur choisissent la même période : 20 000 tirages', () => {
  let g = 7; const h = (n) => (g = (g * 1103515245 + 12345) % 2147483648) % n, un = (l) => l[h(l.length)];
  const NOMS = [M, 'Melchior', 'Melchior T', 'Melchior DE TEST', I, 'Isabeau', 'Alex', 'Alex AAA', 'Alex BBB', 'Alex A', 'Jean Pierre DURAND', 'Jean-Pierre DURAND', 'Jean MARTIN', 'Jean', DP, 'TEST Melchior', 'Àlex aaa'], A = monter([]).A; let doutes = 0;
  for (let k = 0; k < 20000; k++) {
    const L = Array.from({ length: 1 + h(5) }, () => { const d = un([null, D(-90), D(-60), D(-30), D(-30), D(-9)]), p = P(un(NOMS), d, un([null, null, null, D(-20), D(-5)])); if (!d && h(3)) p.debutAConfirmer = true; if (!h(4)) p.conducteurKey = un(['k1', 'k2']); return p; }), nom = un([...NOMS, '', '—', 'Inconnu X']);
    const o = A._ouverte(L, nom), lignes = L.map((p, i) => ({ conducteur: p.conducteur, debut: p.debut, fin: p.fin, ordre: i, extra: { ...(p.debutAConfirmer ? FLOU : {}), ...(p.conducteurKey ? { conducteurKey: p.conducteurKey } : {}) } })), r = S.trierAffectations(lignes, nom); if (r.doute) doutes++;
    if (o) assert.equal(lignes.indexOf(r.pick), L.indexOf(o), nom + ' ' + JSON.stringify(L)); else assert(!r.pick || r.pick.fin);
  }
  assert(doutes > 1000);
});
test('R6 serveur : véhicule au nom d\'un autre, ou deux personnes possibles → doute, l\'espace ne montre rien', () => {
  const d = (l, nom) => S.trierAffectations(l, nom).doute; assert.equal(d([LG(M, D(-9), null)], I), true); assert.equal(d([LG('Alex AAA', D(-9), null), LG('Alex BBB', D(-5), null)], 'Alex'), true); assert.equal(d([LG(M, D(-9), D(-2))], I), true);
  for (const [l, nom] of [[[LG(M, D(-9), null)], ''], [[LG(M, D(-9), null)], 'Melchior'], [[LG(M, D(-9), null), LG(M, D(-9), null)], M], [[LG(M, D(-9), null), LG(I, D(-5), null)], M]]) assert.equal(d(l, nom), false, nom);
});
test('R7 déjà rendu : jamais pris pour un homonyme ; compteur remplacé : les km des deux compteurs', () => {
  const A = C('alex-a', 'Alex', 'AAA'), B = C('alex-b', 'Alex', 'BBB'); for (const [fiches, n] of [[[A, B], 2], [[A], 1], [[], 1]]) { const x = monter([P('Alex AAA', D(-90), D(-9))], 'Alex BBB', fiches); x.ouvrir(); assert.equal(x.L().length, n, 'deux fiches : un autre ; sinon on ne sait pas, rien n\'est rouvert'); }
  const c = monter([P(M, D(-300), D(-200), 10, 40000), P(M, D(-200), null, 0)], M, GENS, 20000); assert.deepEqual(classement(c), { [M]: 59990 });
});
test('R8 clôturer : a) la période d\'un autre ne retire pas le véhicule à Isabeau ; b) il reste une période au conducteur : il garde le véhicule', () => {
  const a = monter([P(M, D(-90), null, 10)], I); assert.equal(a.A.cloturerRestitution(a.v, { date: J, periode: a.L()[0] }).resteA, I); assert.deepEqual([a.v.chauffeur, vu(a)[0][2]], [I, 0]);
  const deux = () => monter([P(M, D(-90), null, 10), P(M, D(-20), null, 40000)], M), b = deux(); assert.equal(b.A.cloturerRestitution(b.v, { date: D(-40), km: 30000, periode: b.L()[0] }).resteA, M); assert.deepEqual([b.v.chauffeur, vu(b).map((p) => p[2])], [M, [-40, null]]);
  const c = deux(); assert.equal(c.A.cloturerRestitution(c.v, { date: J, periode: c.L()[0] }).resteA, ''); assert.deepEqual([c.v.chauffeur, vu(c).map((p) => p[2])], ['', [0, 0]], 'rendu aujourd\'hui : les deux sont closes');
});
// ───── Vérification de 010ce910 ─────
test('V1 seule période ouverte close : le véhicule est libéré, sauf si elle était sûrement à un autre ; aucun fantôme au rechargement', () => {
  const AB = [C('alex-a', 'Alex', 'AAA'), C('alex-b', 'Alex', 'BBB')], LL = [C('lea-1', 'Léa', 'DUPONT'), C('lea-2', 'Léa', 'DUPONT MARTIN')];
  for (const [nom, periode, cle, fiches, garde] of [['Alex', 'Alex BBB', 'alex-b', AB, false], ['Alex', 'Alex BBB', '', AB, false], ['Léa', 'Léa DUPONT MARTIN', 'lea-2', LL, false], ['Léa DUPONT', 'Léa DUPONT MARTIN', '', [LL[1]], false], ['Alex AAA', 'Alex BBB', 'alex-b', AB, true], [I, M, '', [], true]]) {
    const l = [P(periode, D(-90), null, 10, null, cle ? { conducteurKey: cle } : {})]; let x = monter(l, nom, fiches); x.A.cloturerRestitution(x.v, { date: J, periode: x.L()[0] }); assert.equal(x.v.chauffeur, garde ? nom : '', nom + ' / ' + periode); if (!garde) { x.ouvrir(); assert.equal(x.L().length, 1); }
    x = monter(l, nom, fiches); x.A.setEntry('V1', 0, { fin: J }); x.ouvrir(); assert.equal(x.L().length, garde ? 2 : 1, '« Corriger » : ' + nom + ' / ' + periode);
  }
});
test('V2 et V7 nom court = début exact du nom long ; particule en dernier gardée ; « LEGOFF » = « LE GOFF »', () => {
  const A = monter([]).A; for (const [a, b, oui] of [['Jean-Pierre', 'Jean-Pierre DURAND', true], ['Léa DUPONT', 'Léa DUPONT MARTIN', true], ['Marie DUBOIS', 'Marie Claire DUBOIS', false], ['Jean MARTIN', 'Jean Pierre MARTIN', false], ['Kim LE', 'Kim PARK', false], ['Kim LE', 'Kim', true], ['Paul SOUSA', 'Paul DE SOUSA', true], ['Yann LE GOFF', 'Yann LEGOFF', true], ['Yann LE GOFF', 'Yann GOFF', true]]) for (const [x, y] of [[a, b], [b, a]]) { assert.equal(A._compatibles(A._mots(x), A._mots(y)), oui, x + ' / ' + y); assert.equal(S.compatibles(A._mots(x), A._mots(y)), oui, 'serveur ' + x + ' / ' + y); }
  const x = monter([], '', [C('lea-2', 'Léa', 'DUPONT MARTIN'), C('jp', 'Jean-Pierre', 'DURAND'), C('kim', 'Kim', 'PARK')]), f = (n) => x.FP.conducteurs.auNom(n)?.key; assert.deepEqual([f('Léa DUPONT'), f('Jean Pierre'), f('Kim LE')], [undefined, 'jp', undefined], 'écrire à quelqu\'un : tous les mots');
});
test('V2 serveur : un autre conducteur peut porter ce nom court (fiche ou période) → rien', () => {
  const m = (l) => l.map((n) => monter([]).A._mots(n)), jp = LG('Jean-Pierre DURAND', D(-9), null), d = (nom, l, f) => S.trierAffectations(l, nom, m(f)).doute;
  assert.deepEqual([d('Jean-Pierre', [jp], ['Jean-Pierre DURAND', 'Jean MARTIN']), d('Jean-Pierre', [jp], ['Jean-Pierre DURAND', 'Jean-Pierre MARTIN']), d('Jean-Pierre', [jp, LG('Jean-Pierre MARTIN', D(-90), D(-9))], []), d('Léa DUPONT', [LG('Léa DUPONT MARTIN', D(-9), null)], ['Léa DUPONT', 'Léa DUPONT MARTIN'])], [false, true, true, true]);
  const cur = { ...LG('Léa DUPONT MARTIN', D(-9), ''), fiches: m(['Léa DUPONT', 'Léa DUPONT MARTIN']) }; assert.equal(S.edlPour('Léa DUPONT', D(-9), 'remise', cur, []), false); assert.equal(S.edlPour('Léa DUPONT', D(-9), 'remise', { ...cur, fiches: [] }, []), true);
});
test('V4 faute de frappe corrigée : aucune période en plus ; deux fiches, ou deux prénoms : une relève', () => {
  for (const [avant, apres, fiches, n] of [['Melchior TSET', M, GENS, 1], ['Melchior TSET', M, [], 1], ['Melchior', M, GENS, 1], [M, I, GENS, 2], ['Zoé TEST', M, GENS, 2], ['Alex AAA', 'Alex BBB', [C('a', 'Alex', 'AAA'), C('b', 'Alex', 'BBB')], 2]]) { const x = monter([P(avant, D(-90), null, 10)], avant, fiches); x.A.record('V1', apres, null, avant, 50000); assert.equal(x.L().length, n, avant + ' → ' + apres); }
});
test('W1 serveur : fiche sans nom de famille, jamais renommée → il voit son état des lieux ; un autre du même prénom → rien', () => {
  const f = (...l) => l.map(([p, nom]) => Object.assign(monter([]).A._mots(p + ' ' + nom), { sansNom: !nom })), seul = f(['Melchior', '']), deux = f(['Melchior', ''], ['Melchior', 'AUTRE']);
  for (const periode of ['Melchior', M]) { const r = (fi) => { const t = S.trierAffectations([LG(periode, D(-9), null)], 'Melchior', fi); return !t.doute && S.edlPour(M, D(-9), 'remise', { ...t.pick, fiches: fi }, t.autres); }; assert.deepEqual([r(seul), r(deux), r(null)], [true, false, false], periode); }
});
test('W2 faute de frappe corrigée sur le véhicule : la période suit et garde l\'ancien nom ; jamais un autre nom, ni un prénom partagé', () => {
  const r = (avant, fiches) => { const x = monter([P(avant, D(-90), null)], avant, fiches); x.A.record('V1', M, null, avant, 50000); const p = x.L()[0]; return [x.L().length, p.conducteur, x.A._anciens(p)]; };
  assert.deepEqual(r('Melchior TSET', GENS), [1, M, ['Melchior TSET']]); assert.deepEqual(r('Melchior MARTIN', GENS), [1, 'Melchior MARTIN', []]); assert.deepEqual(r('Melchior TSET', [...GENS, C('m2', 'Melchior', 'AUTRE')]).slice(1), ['Melchior TSET', []]); assert.deepEqual(r('Melchior', GENS)[1], 'Melchior');
});
{ const base = (C, V) => ({ from: (t) => { const p = { select: () => p, eq: () => p, maybeSingle: async () => V, then: (ok) => ok(t === 'conducteurs' ? C : V) }; return p; } }), V = { data: { chauffeur: M } }, l = [LG(M, D(-9), null)], F = { data: [{ prenom: 'Melchior', nom: 'TEST' }] }, lire = (C, W = V) => S.affectationEnCours(base(C, W), l, 'V1', 'S');
  const a = await lire(F), b = await lire({ error: {} }), c = await lire({ data: Array(1000).fill({ prenom: 'X', nom: 'Y' }) }), d = await lire(F, { error: {} });
  test('W3 fiches illisibles ou trop nombreuses : le même nom exact suffit, un nom abrégé non ; véhicule illisible → rien', () => { assert.deepEqual([a.doute, b.doute, c.doute, d.doute], [false, false, false, true]); assert.deepEqual([b.fiches, c.fiches], [null, null]); assert.equal(S.edlPour('Melchior', D(-9), 'remise', { ...b.pick, fiches: null }, []), false); });
}
test('V6 espaces, tirets : les anciens noms confirmés restent, même sans réponse', () => {
  const x = monter([P('Yann LE GOFF', D(-90), null, null, null, { anciensNoms: { de: 'Yann LE GOFF', noms: ['Yann MARTIN'] } })], 'Yann LE GOFF'); x.A.rename('Yann LE GOFF', 'Yann LEGOFF'); assert.deepEqual(x.A._anciens(x.L()[0]), ['Yann MARTIN']); assert.equal(S.edlPour('Yann LE GOFF', D(-90), 'remise', { ...x.L()[0], extra: {} }, []), true);
});
test('V3 fiche renommée avant cette version : la remettre à l\'ancien nom puis la corriger (« Oui ») rend les états des lieux', () => {
  const x = monter([P(M, D(-90), null)], 'Melchior NOUVEAU'), oui = { memePersonne: true }; assert.equal(S.trierAffectations([LG(M, D(-90), null)], 'Melchior NOUVEAU').doute, true);
  x.A.rename('Melchior NOUVEAU', M, oui); x.A.rename(M, 'Melchior NOUVEAU', oui); assert.equal(S.trierAffectations([LG('Melchior NOUVEAU', D(-90), null)], 'Melchior NOUVEAU').doute, false); assert.equal(S.edlPour(M, D(-90), 'remise', x.L()[0], []), true);
});
test('#9 période en double : c\'est la même personne ; deux vraies personnes de même prénom restent séparées', () => {
  const d = D(-20), cert = (cur, h, stamp = d) => S.depotCertain(stamp, D(-10), cur, h);
  assert.equal(cert(LG(M, d, ''), [LG(M, d, null)]), true); assert.equal(cert(LG('Alex', d, ''), [LG('Alex', d, null)]), true, 'prénom seul, mêmes dates');
  assert.equal(cert(LG('Alex', d, ''), [LG('Alex', d, d)]), false, 'pris et rendu le même jour par un autre Alex'); assert.equal(cert(LG('Alex', d, ''), [LG('Alex', D(-90), d)], ''), true);
  assert.equal(cert(LG('Alex', d, '', { conducteurKey: 'alex-a' }), [LG('Alex', d, null, { conducteurKey: 'alex-b' })]), false, 'deux fiches'); assert.equal(cert(LG('Alex', null, ''), [LG('Alex', null, null)], ''), false, 'sans date : on ne sait pas');
  assert.equal(S.edlPour('Alex', D(-5), 'remise', LG('Alex', d, ''), [LG('Alex', d, null)]), true);
});
console.log(`audit-28-12-s : ${ok} réussis, ${ko} en échec`); if (ko) process.exit(1);
