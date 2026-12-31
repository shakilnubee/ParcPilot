// DATE DE RESTITUTION AVANT LE DÉPART : la règle commune, et la garde de chaque fonction qui écrit (les vrais gestes : tests/fin-avant-depart.spec.js). Noms inventés.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bloc = (nom) => { const a = src.indexOf('\n' + nom + ' = '), b = src.indexOf('\n};', a); assert(a >= 0 && b > a, nom + ' introuvable'); return src.slice(a, b + 3); };
const ligne = (nom) => { const m = src.match(new RegExp('\\n' + nom.replace('.', '\\.') + ' = .*')); assert(m, nom + ' introuvable'); return m[0]; };
const uneOuBloc = (nom) => (/\{\s*$/.test(ligne(nom)) ? bloc(nom) : ligne(nom));
const CODE = new Function('FP', 'window', ['FP.normPrenom', 'FP.normNomComplet', 'FP.NON_CHAUFFEURS', 'FP.EMPLACEMENTS', 'FP.estEmplacement', 'FP.conducteursTous', 'FP.condKeyParNom', 'FP.condGroupKey', 'FP.periodeCouvre', 'FP.affectations', 'FP.edlHisto', 'FP.EMP_RETOUR_INCONNU', 'FP.empDatesRefusees'].map(uneOuBloc).join('\n') + bloc('FP._lev'));
let ok = 0, ko = 0; const test = (n, f) => { try { f(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + e.message); } };

const J = new Date().toISOString().slice(0, 10), D = (n) => new Date(Date.parse(J) + n * 864e5).toISOString().slice(0, 10), fr = (n) => D(n).split('-').reverse().join('/');
const M = 'Melchior TEST', I = 'Isabeau ESSAI', DP = 'Dépôt', FLOU = { debutAConfirmer: true };
const P = (conducteur, debut, fin, o = {}) => ({ conducteur, debut, fin, kmDebut: 10, kmFin: null, ...o });
const monter = (V1, chauffeur = M) => {
  const v = { id: 'V1', immat: 'ZZ-101-ZZ', km: 500, chauffeur, dateMiseEnCirculation: '2020-01-02' }, reglages = { affectations: { V1: structuredClone(V1) }, inspections: {} }, dits = []; let ecritures = 0;
  const data = { vehicules: [v], conducteurs: [] }, FP = { settings: { get: () => structuredClone(reglages), save(s) { reglages.inspections = structuredClone(s.inspections || {}); }, origine: () => ({}) }, vehById: () => v, kmActuel: (x) => x.km, estLeasing: () => false, notifyError: (m) => dits.push(m), alert: (m) => dits.push(m), toast() {}, dateNum: (x) => x.split('-').reverse().join('/'), num: String, esc: String, persist: { update() {} }, setVehKm: () => false };
  CODE(FP, { FP_DATA: data }); const A = FP.affectations; A._sauver = (s) => { ecritures++; reglages.affectations = structuredClone(s.affectations); }; A._autoOk = () => true;
  return { FP, A, v, dits, L: () => reglages.affectations.V1 || [], ecrits: () => ecritures };
};
const n = (d) => (d ? Math.round((Date.parse(d) - Date.parse(J)) / 864e5) : null), vu = (x) => x.L().map((p) => [p.conducteur, n(p.debut), n(p.fin)]);

test('la règle : avant le départ = refus avec la date et le moyen de corriger ; même jour, après, inconnu = rien', () => {
  const { A } = monter([]), m = A.finAvantDepart(P(M, D(-10), null), D(-11));
  for (const t of [M, fr(-10), fr(-11), '« Corriger les dates / km »', 'carte du conducteur']) assert(m.includes(t), t + ' absent : ' + m);
  for (const [p, f] of [[P(M, D(-10), null), D(-10)], [P(M, D(-10), null), D(5)], [P(M, null, null), '1999-01-01'], [P(M, null, null, FLOU), '1999-01-01'], [P(M, '', null), D(-5)], [P(M, D(-10), null), ''], [P(M, D(-10), null), null], [null, D(-5)]]) assert.equal(A.finAvantDepart(p, f), '');
  assert(A.finAvantDepart(P('', D(-10), null), D(-11)).includes('Le conducteur a reçu'), 'sans nom');
});
test('Clôturer : refusé, rien d\'écrit, le véhicule garde son conducteur ; accepté le jour même', () => {
  const x = monter([P(M, D(-10), null)]), r = x.A.cloturerRestitution(x.v, { date: D(-20) }); assert.deepEqual([r.done, r.raison, x.ecrits(), x.v.chauffeur, vu(x)], [false, 'avant-depart', 0, M, [[M, -10, null]]]); assert(x.dits[0].includes(fr(-10)));
  assert.equal(x.A.cloturerRestitution(x.v, { date: D(-10) }).done, true); assert.deepEqual(vu(x), [[M, -10, -10]]);
  const y = monter([P(M, null, null, FLOU)]); assert.equal(y.A.cloturerRestitution(y.v, { date: '2021-01-01' }).done, true);
});
test('Changer de conducteur : refusé en bloc (ni fin, ni nouvelle période, ni nouveau conducteur)', () => {
  const x = monter([P(M, D(-10), null)]), o = { ancien: M, nouveau: I, debut: D(-20) }; assert(x.A.changer(x.v, { ...o, fin: D(-20) }).includes(fr(-10))); assert.deepEqual([x.ecrits(), x.v.chauffeur, vu(x)], [0, M, [[M, -10, null]]]);
  assert.equal(x.A.changer(x.v, { ...o, fin: D(-10), debut: D(-10) }), ''); assert.deepEqual([x.v.chauffeur, vu(x)], [I, [[M, -10, -10], [I, -10, null]]]);
});
test('Corriger : fin avant le départ et départ après la fin refusés ; les deux ensemble, seul le résultat compte', () => {
  const x = monter([P(M, D(-10), D(-5))]), R = (patch) => !!x.A.setEntry('V1', 0, patch); assert.deepEqual([R({ fin: D(-20) }), R({ debut: D(-1) }), R({ debut: D(-1), fin: D(-2), kmFin: 9 })], [true, true, true]); assert.deepEqual([x.ecrits(), vu(x), x.L()[0].kmFin], [0, [[M, -10, -5]], null]);
  assert.deepEqual([R({ debut: D(-30), fin: D(-20) }), R({ debut: D(-3), fin: D(-3) }), R({ debut: null, fin: D(-90) }), R({ fin: null })], [false, false, false, false]); assert.deepEqual(vu(x), [[M, null, null]]);
});
test('période déjà à l\'envers : km et nom se corrigent, chaque date se répare, une réparation encore fausse est refusée', () => {
  const x = monter([P(M, D(-10), D(-20))], ''), R = (patch) => !!x.A.setEntry('V1', 0, patch), T = { debut: D(-10), fin: D(-20) };
  assert.deepEqual([R({ ...T, kmFin: 400, conducteur: I }), R({ kmFin: 410 }), R({ ...T, fin: D(-19) }), R({ ...T, debut: D(-9) })], [false, false, true, true]); assert.deepEqual([vu(x), x.L()[0].kmFin], [[[I, -10, -20]], 410]);
  assert.equal(R({ ...T, debut: D(-30) }), false); assert.deepEqual(vu(x), [[I, -30, -20]]);
});
test('Ajouter une période à l\'envers : refusé ; même jour et départ inconnu : ajoutée', () => {
  const x = monter([]); assert(x.A.addEntry('V1', M, D(-10), D(-11)).includes('« Début »')); assert.equal(x.ecrits(), 0); assert(!x.A.addEntry('V1', M, D(-10), D(-10))); assert(!x.A.addEntry('V1', M, null, D(-50))); assert.equal(x.L().length, 2);
});
test('les checklists demandent AVANT : seulement si une période va vraiment se fermer', () => {
  const x = monter([P(M, D(-10), null)]), q = (nom, d, ancien = M) => !!x.A.releveRefusee('V1', nom, d, ancien);
  assert.deepEqual([q('', D(-20)), q('—', D(-20)), q(I, D(-20)), q(M, D(-20)), q('', D(-10)), q(I, D(-10)), q('', D(-20), '')], [true, true, true, false, false, false, true]);
  assert.equal(monter([]).A.releveRefusee('V1', I, D(-20), M), '');
});
test('écriture automatique, départ dans le futur : la période se ferme à son départ (jamais avant), le changement se fait, on le dit', () => {
  const x = monter([P(M, D(10), null)]); x.A.record('V1', I, null, M, 500); assert.deepEqual(vu(x), [[M, 10, 10], [I, 0, null]]); assert.equal(x.dits.length, 1); for (const t of [M, fr(10), '« Corriger les dates / km »']) assert(x.dits[0].includes(t), x.dits[0]);
  const y = monter([P(M, D(10), null)]); y.A.record('V1', '', null, M, 500); assert.deepEqual(vu(y), [[M, 10, 10]]);
  const z = monter([P(M, D(-10), null)]); z.A.record('V1', I, null, M, 500); assert.deepEqual([vu(z), z.dits], [[[M, -10, 0], [I, 0, null]], []], 'cas normal : inchangé, rien à dire');
});
test('périodes en double fermées ensemble : aucune à l\'envers, un vrai retour reste ouvert', () => {
  const x = monter([P(M, D(-10), null), P(M, D(-10), null), P(M, D(-2), null)]); x.A.cloturerRestitution(x.v, { date: D(-5), periode: x.L()[0] }); assert.deepEqual(vu(x), [[M, -10, -5], [M, -10, -5], [M, -2, null]]);
  const y = monter([P(M, D(10), null), P(M, D(10), null)]); y.A.record('V1', I, null, M); assert.deepEqual(vu(y), [[M, 10, 10], [M, 10, 10], [I, 0, null]]);
});
test('Régulariser et rouvrir : l\'autre période ouverte, commencée dans le futur, n\'est pas fermée avant son départ', () => {
  const x = monter([P(M, D(-90), D(-40)), P(I, D(5), null), P(DP, D(-3), null)]); x.A.regulariser('V1', { keep: 0, reopenKeep: true }); assert.deepEqual(vu(x), [[M, -90, null], [I, 5, 5], [DP, -3, 0]]);
});
test('état des lieux de restitution daté avant le départ : signalé, sauf s\'il a déjà eu le véhicule avant', () => {
  const x = monter([P(M, D(-90), D(-60)), P(I, D(-60), D(-10)), P(M, D(-10), null)]), q = (nom, d) => x.A.restitutionAvantDepart('V1', nom, d); assert.deepEqual([q(M, D(-70)), q(I, D(-60)), q('Autre NOM', D(-900)), q(M, '')], ['', '', '', '']);
  assert(q(I, D(-70)).includes(fr(-60))); assert(q(M, D(-91)).includes(fr(-90))); assert(q('', D(-91)).includes(fr(-90)), 'sans nom : toutes les périodes'); assert.equal(monter([P(M, null, null, FLOU)]).A.restitutionAvantDepart('V1', M, D(-900)), '');
});
test('emprunt : retour avant l\'emprunt, dans les deux sens ; même jour, retour inconnu, dates inconnues : rien', () => {
  const { FP } = monter([]), E = (dateEmprunt, dateRetour) => ({ emprunteur: M, dateEmprunt, dateRetour }), q = (e, patch) => FP.empDatesRefusees(e, patch);
  const r = q(E(D(-10), null), { dateRetour: D(-11) }), d = q(E(D(-10), D(-8)), { dateEmprunt: D(-7) }); for (const t of [M, fr(-10), fr(-11), '« Modifier »']) assert(r.includes(t), r); for (const t of [fr(-8), fr(-7), '« Retour »']) assert(d.includes(t), d);
  for (const [e, patch] of [[E(D(-10), null), { dateRetour: D(-10) }], [E(D(-10), null), { dateRetour: '1900-01-01' }], [E(D(-10), '1900-01-01'), { dateEmprunt: D(-1) }], [E(null, null), { dateRetour: D(-10) }], [E(D(-10), D(-20)), { heureEmprunt: '10:00' }], [E(D(-10), D(-20)), { dateEmprunt: D(-10), dateRetour: D(-20) }], [E(D(-10), D(-20)), { dateEmprunt: D(-30) }]]) assert.equal(q(e, patch), '', JSON.stringify([e, patch]));
});
test('tirage au sort : aucune suite de gestes ne laisse une période à l\'envers, et une période déjà à l\'envers n\'est jamais changée par un autre geste', () => {
  let g = 7; const h = (k) => { g = (g * 48271) % 2147483647; return g % k; }, jour = () => (h(5) ? D(h(40) - 25) : null), nom = () => [M, I, DP, 'Melchior'][h(4)], envers = (p) => p.debut && p.fin && p.fin < p.debut;
  for (let t = 0; t < 3000; t++) {
    const vieille = h(3) === 0, x = monter([...(vieille ? [P('Ancien CAS', D(-3), D(-9), { id0: 1 })] : []), P(nom(), jour(), null)], nom()), trace = [];
    for (let k = 0; k < 6; k++) {
      const L = x.L(), i = h(L.length || 1), op = h(8), a = [jour(), jour(), nom()], ancien = x.v.chauffeur; if (L[i] && L[i].id0) continue; trace.push([op, i, ...a]);
      if (op === 0) x.A.cloturerRestitution(x.v, { date: a[0] }); else if (op === 1) x.A.changer(x.v, { ancien, fin: a[0] || J, nouveau: a[2], debut: a[1] }); else if (op === 2) x.A.record('V1', h(3) ? a[2] : '', a[0], ancien, 500);
      else if (op === 3) x.A.setEntry('V1', i, { debut: a[0] }); else if (op === 4) x.A.setEntry('V1', i, { fin: a[0] }); else if (op === 5) x.A.addEntry('V1', a[2], a[0], a[1]); else if (op === 6) { x.A.ensureInspection('V1', { sens: h(2) ? 'remise' : 'restitution', date: a[0], km: 500, conducteur: a[2] }); x.A.applyEdlKm('V1', h(2) ? 'remise' : 'restitution', 500, a[0], { conducteur: h(2) ? a[2] : '' }); } else x.A.regulariser('V1', { keep: i, reopenKeep: true });
      const faux = x.L().filter((p) => !p.id0 && envers(p)); assert.equal(faux.length, 0, JSON.stringify([trace, faux])); if (vieille) assert.deepEqual(x.L().filter((p) => p.id0).map((p) => [p.debut, p.fin]), [[D(-3), D(-9)]], JSON.stringify(trace));
    }
  }
});

if (ko) { console.error('❌ fin-avant-depart : ' + ko + ' échec(s) sur ' + (ok + ko)); process.exit(1); }
console.log('✅ fin-avant-depart : ' + ok + ' cas — jamais une restitution avant le départ, sans bloquer le même jour ni un départ inconnu.');
