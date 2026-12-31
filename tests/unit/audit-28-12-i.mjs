// Relecture de l'audit du 28/12, points 6, 7, 8, 10 et 11 : une période « début à confirmer » n'est jamais une certitude ; coordonnées et
// salutation quand plusieurs conducteurs ont le même prénom ; réservation dont le créneau ne s'étend pas. Fonctions lues dans app.js.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const ligne = (nom) => { const a = src.indexOf('\n' + nom + ' = '); assert(a >= 0, nom + ' introuvable'); return src.slice(a, src.indexOf('\n', a + 1)); };
const bloc = (nom) => { const a = src.indexOf('\n' + nom + ' = '), b = src.indexOf('\n};', a); assert(a >= 0 && b > a, nom + ' introuvable'); return src.slice(a, b + 3); };
let ok = 0, ko = 0;
const test = (n, f) => { try { f(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + e.message); } };

const cle = (n) => String(n || '').trim().toLowerCase().split(' ')[0];
// periodes = { idVehicule: [périodes] } ; V1 = ZZ-101-ZZ, V2 = ZZ-102-ZZ
const monter = (affectations, { inspections = {}, leasing = false } = {}) => {
  const vehicules = [1, 2].map((n) => ({ id: 'V' + n, immat: 'ZZ-10' + n + '-ZZ', km: 52000, chauffeur: 'Léa TEST' })), reglages = { affectations, inspections };
  const FP = { settings: { get: () => reglages, save() {} }, condGroupKey: cle, normImmat: (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), vehById: (id) => vehicules.find((v) => v.id === id), estLeasing: () => leasing, estEmplacement: () => false, condKeyDeConso: (t) => cle(t.conducteur), conducteurNomUnifie: (n) => n, badgePersonnel: () => false };
  FP.vehByImmat = (p) => vehicules.find((v) => FP.normImmat(v.immat) === FP.normImmat(p)) || null;
  const data = { vehicules };
  const code = (/\nFP\.periodeCouvre = /.test(src) ? bloc('FP.periodeCouvre') : '') + bloc('FP.condDuVehALaDate') + bloc('FP.vehDuConducteurALaDate') + bloc('FP.conducteurHistoriqueVeh') + bloc('FP.consoApresDepart') + bloc('FP.affectations') + bloc('FP.edlHisto') + bloc('FP.kmParConducteur');
  new Function('FP', 'FP_DATA', 'window', code)(FP, data, { FP_DATA: data });
  FP.affectations._sauver = () => {}; FP.affectations._autoOk = () => true;
  return { FP, data, reglages };
};
const P = (conducteur, debut, fin, o) => ({ conducteur, debut, fin, ...o });
const LEA = P('Léa TEST', null, null, { debutAConfirmer: true }), BOB = P('Bob ESSAI', '2026-03-01', '2026-06-30', { kmDebut: 10, kmFin: 50000 }), IM = 'zz101zz';

// ───── 6 ─────
test('premier conducteur « à confirmer » : infraction ancienne ou de 2021 → inconnu, jamais lui', () => {
  const { FP } = monter({ V1: [LEA] });
  for (const d of ['2021-01-01', '2026-05-15', '2026-12-28']) { const h = FP.conducteurHistoriqueVeh(IM, d); assert.deepEqual([h.statut, h.key, h.nom, h.aConfirmer], ['inconnu', null, '', true], d); assert.equal(FP.condDuVehALaDate(IM, d), null); assert.equal(FP.vehDuConducteurALaDate('léa', d).statut, 'inconnu'); }
});
test('la période datée de Bob gagne ; véhicule libre → inconnu (l\'ordre des périodes n\'y change rien)', () => {
  for (const L of [[BOB, LEA], [LEA, BOB]]) {
    const { FP } = monter({ V1: L }); const h = FP.conducteurHistoriqueVeh(IM, '2026-05-15');
    assert.deepEqual([h.statut, h.nom], ['certain', 'Bob ESSAI']); assert.equal(h.aConfirmer, undefined); assert.equal(FP.condDuVehALaDate(IM, '2026-05-15'), 'bob');
    assert.equal(FP.conducteurHistoriqueVeh(IM, '2026-08-15').statut, 'inconnu'); assert.equal(FP.condDuVehALaDate(IM, '2026-08-15'), null);
  }
});
test('date renseignée ensuite : tout redevient normal, même si le marqueur est resté', () => {
  const { FP } = monter({ V1: [BOB, { ...LEA, debut: '2026-08-01' }] });
  assert.deepEqual(['2026-05-15', '2026-07-15', '2026-08-15'].map((d) => FP.conducteurHistoriqueVeh(IM, d).nom), ['Bob ESSAI', '', 'Léa TEST']); assert.equal(FP.vehDuConducteurALaDate('léa', '2026-08-15').statut, 'certain');
});
test('ancienne période sans début et SANS marqueur : comportement inchangé', () => {
  const { FP } = monter({ V1: [P('Bob ESSAI', null, '2026-06-30'), P('Léa TEST', '2026-07-01', null)], V2: [P('Zoé TEST', null, null)] });
  assert.equal(FP.conducteurHistoriqueVeh(IM, '2021-01-01').nom, 'Bob ESSAI'); assert.equal(FP.conducteurHistoriqueVeh('ZZ-102-ZZ', '2021-01-01').statut, 'certain'); assert.equal(FP.vehDuConducteurALaDate('zoé', '2021-01-01').plaque, 'ZZ-102-ZZ'); assert.equal(FP.edlHisto.dansPeriode('2021-01-01', P('Zoé TEST', null, null)), true);
});
test('période à confirmer puis terminée : après la fin, ce n\'est pas lui ; avant, on ne sait pas', () => {
  const { FP } = monter({ V1: [{ ...LEA, fin: '2026-09-30' }] }); const h = (d) => FP.conducteurHistoriqueVeh(IM, d);
  assert.deepEqual([h('2026-09-01').statut, h('2026-09-01').aConfirmer, h('2026-10-01').aConfirmer], ['inconnu', true, undefined]);
});
test('véhicule du conducteur : le véhicule daté gagne sur celui « à confirmer »', () => {
  const { FP } = monter({ V1: [P('Léa TEST', '2026-01-01', '2026-06-30')], V2: [LEA] });
  assert.equal(FP.vehDuConducteurALaDate('léa', '2026-05-15').plaque, 'ZZ-101-ZZ'); assert.equal(FP.vehDuConducteurALaDate('léa', '2026-08-15').statut, 'inconnu');
});
test('après départ : jamais accusé si sa période actuelle est « à confirmer » ; après une fin connue, signalé', () => {
  const t = [{ dateTx: '2026-08-15', conducteur: 'Léa TEST', plaque: IM, montantTtc: 60, categorie: 'carburant' }], vieille = P('Léa TEST', '2026-01-01', '2026-02-28');
  assert.equal(monter({ V1: [vieille, LEA] }).FP.consoApresDepart(t).length, 0); assert.equal(monter({ V1: [vieille, { ...LEA, fin: '2026-07-31' }] }).FP.consoApresDepart(t).length, 1);
  // Bob est parti, le véhicule est libre, puis Léa (à confirmer) : le plein avec la carte de Bob reste signalé, il n'est pas mis d'office sur Léa
  assert.equal(monter({ V1: [BOB, LEA] }).FP.consoApresDepart([{ ...t[0], conducteur: 'Bob ESSAI' }]).length, 1);
});
test('états des lieux : celui d\'avant n\'est pas rangé sous le conducteur « à confirmer », et n\'écrit pas dans sa période', () => {
  const doc = (d, s) => ({ type: 'etat-des-lieux', vehiculeId: 'V1', label: 'État des lieux — ' + s + ' — ' + d });
  const { FP, reglages } = monter({ V1: [{ ...BOB }, { ...LEA }] });
  const h = FP.edlHisto.parVehicule({ id: 'V1' }, [doc('2026-06-30', 'restitution'), doc('2021-01-01', 'remise')]), de = (n) => h.periodes.find((p) => p.conducteur.startsWith(n));
  assert.deepEqual([de('Bob').restitution.length, de('Léa').remise.length, h.orphelins.length], [1, 0, 1]);
  assert.equal(FP.edlHisto.parConducteur([{ ...LEA, vehId: 'V1' }], [doc('2021-01-01', 'remise')])[0].remise.length, 0);
  FP.affectations.applyEdlKm('V1', 'restitution', 50010, '2026-06-30'); assert.deepEqual(reglages.affectations.V1.map((p) => p.kmFin), [50010, undefined]);
  FP.affectations.applyEdlKm('V1', 'remise', 50020, '2026-08-01'); const l = reglages.affectations.V1[1]; assert.deepEqual([l.debut, l.kmDebut, l.debutAConfirmer], ['2026-08-01', 50020, undefined]);
});
test('au chargement : un vieil état des lieux d\'avant l\'historique ne devient pas la date du premier conducteur', () => {
  const inspections = { V1: [{ date: '2021-01-01', sens: 'Entrée', km: 15 }] };
  for (const f of [(x) => x.FP.affectations.initDebutsNonLeasing(x.data), (x) => x.FP.affectations.reanchorEdlOnce(x.data), (x) => x.FP.affectations.reanchorCurrent('V1')]) { const x = monter({ V1: [{ ...LEA }] }, { inspections }); f(x); assert.deepEqual([x.reglages.affectations.V1[0].debut, x.reglages.affectations.V1[0].kmDebut], [null, undefined]); }
  // sans le marqueur : comme avant ; et la remise faite après le départ du précédent est bien reprise
  const y = monter({ V1: [P('Léa TEST', null, null)] }, { inspections }); y.FP.affectations.reanchorCurrent('V1'); assert.equal(y.reglages.affectations.V1[0].debut, '2021-01-01');
  const z = monter({ V1: [{ ...BOB }, { ...LEA }] }, { inspections: { V1: [{ date: '2026-08-01', sens: 'Entrée', km: 50020 }] } }); z.FP.affectations.initDebutsNonLeasing(z.data); assert.equal(z.reglages.affectations.V1[1].debut, '2026-08-01');
});

test('période ouverte toute seule après un autre conducteur, sans date : « à confirmer », pas « depuis l\'origine »', () => {
  for (const f of [(x) => x.FP.affectations.ensureCourante(x.data.vehicules[0]), (x) => x.FP.affectations.initDebutsNonLeasing(x.data)]) { const x = monter({ V1: [{ ...BOB }] }); f(x); const l = x.reglages.affectations.V1; assert.deepEqual([l.length, l[1].conducteur, l[1].debut, l[1].debutAConfirmer], [2, 'Léa TEST', null, true]); assert.equal(x.FP.conducteurHistoriqueVeh(IM, '2026-05-15').nom, 'Bob ESSAI'); }
});

// ───── 7 ─────
test('leasing : le conducteur « à confirmer » ne reçoit pas tout le compteur, Bob garde le sien', () => {
  const x = monter({ V1: [BOB, LEA] }, { leasing: true, inspections: { V1: [{ date: '2026-03-01', sens: 'Entrée', km: 10 }] } }), v = x.data.vehicules[0];
  assert.equal(x.FP.affectations.kmPeriode(v, LEA), null); x.data.vehicules.pop(); assert.deepEqual(x.FP.kmParConducteur(x.data).map((r) => [r.nom, r.km]), [['Bob ESSAI', 49990]]);
  assert.equal(x.FP.affectations.kmPeriode(v, { ...LEA, kmDebut: 50000 }), 2000, 'km de départ connu : compté');
});
test('leasing : premier conducteur toujours compté depuis 0, même suivi d\'une période « à confirmer » ; seul et « à confirmer » → inconnu', () => {
  const b = P('Bob ESSAI', '2026-03-01', '2026-06-30', { kmFin: 50000 }), x = monter({ V1: [b, LEA], V2: [LEA] }, { leasing: true });
  assert.equal(x.FP.affectations.kmPeriode(x.data.vehicules[0], b), 50000); assert.equal(x.FP.affectations.kmPeriode(x.data.vehicules[1], LEA), null);
  const y = monter({ V1: [P('Bob ESSAI', null, null)] }, { leasing: true }); assert.equal(y.FP.affectations.kmPeriode(y.data.vehicules[0], y.reglages.affectations.V1[0]), 52000, 'sans marqueur : inchangé');
});

// ───── 8 ─────
test('créneau contenu dans l\'ancien : heures, journée entière, fin absente', () => {
  const F = {}; new Function('FP', ligne('FP.creneauContenu'))(F); const a = { debut: '2027-01-10', heureDebut: '09:00', fin: '2027-01-12', heureFin: '' };
  assert.deepEqual([a, { ...a, fin: '2027-01-11' }, { ...a, heureFin: '18:00' }, { ...a, heureDebut: '' }, { ...a, fin: '2027-01-13' }, { ...a, debut: '2027-01-09' }].map((n) => F.creneauContenu(n, a)), [true, true, true, false, false, false]);
  assert.equal(F.creneauContenu({ debut: '2027-01-10', fin: '2027-01-10' }, { debut: '2027-01-10' }), true);
});

// ───── 10 et 11 ─────
const gens = (fiches, duVehicule) => {
  const FP = { NON_CHAUFFEURS: ['Dépôt'], conducteursTous: () => fiches, condFicheDeVehicule: () => duVehicule || null };
  new Function('FP', 'FP_DATA', 'window', ligne('FP.normPrenom') + ligne('FP.normNomComplet') + bloc('FP.conducteurs') + bloc('FP.affectations') + bloc('FP.condKeyParNom') + bloc('FP.condGroupKey') + bloc('FP.prenomAffiche') + bloc('FP._prenomSansNom') + bloc('FP._initialeHomonyme') + bloc('FP.conducteurContact') + (/\nFP\.prenomSeul = /.test(src) ? ligne('FP.prenomSeul') : ''))(FP, { conducteurs: fiches }, { FP_DATA: { conducteurs: fiches } });
  return FP;
};
const C = (key, prenom, nom, o) => ({ key, prenom, name: prenom, nom, tel: '0600-' + key, email: key + '@exemple.test', ...o });
const A = [C('alex', 'Alex', 'DURAND'), C('alex-dupont', 'Alex', 'DUPONT'), C('alex-martin', 'Alex', 'MARTIN'), C('zoe', 'Zoé', 'TEST')];
test('homonymes : la bonne personne par son nom ; un prénom seul ou un nom inconnu → personne, jamais la première fiche', () => {
  const FP = gens(A), m = (n) => FP.conducteurContact(n).email;
  assert.deepEqual(['Alex DURAND', 'Alex DUPONT', 'Alex MARTIN', 'Alex', 'Alex LEROY', 'Zoé', 'Zoé TEST', ''].map(m), ['alex@exemple.test', 'alex-dupont@exemple.test', 'alex-martin@exemple.test', undefined, undefined, 'zoe@exemple.test', 'zoe@exemple.test', undefined]);
});
test('prénom seul : le véhicule dit qui c\'est ; un homonyme archivé ne gêne pas', () => {
  assert.equal(gens(A, A[2]).conducteurContact('Alex', { id: 'V1' }).email, 'alex-martin@exemple.test');
  assert.equal(gens([{ ...A[0], masque: true }, A[1]]).conducteurContact('Alex').email, 'alex-dupont@exemple.test');
});
test('salutation : prénom sans initiale ; l\'écran garde l\'initiale', () => {
  const FP = gens(A); assert.deepEqual(['Alex DUPONT', 'Alex MARTIN', 'Zoé TEST', 'Dépôt', ''].map((x) => FP.prenomSeul(x)), ['Alex', 'Alex', 'Zoé', 'Dépôt', '']); assert.equal(FP.prenomAffiche('Alex MARTIN'), 'Alex M.');
});
console.log(`audit-28-12-i : ${ok} réussis, ${ko} en échec`); if (ko) process.exit(1);
