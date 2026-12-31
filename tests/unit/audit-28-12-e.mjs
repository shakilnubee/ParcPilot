// Réservation : un véhicule déjà pris bloque (FP.conflitsVehicule, source unique du chevauchement). Extrait du vrai app.js, jamais recopié.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'js', 'app.js'), 'utf8');
const ligne = (nom) => { const a = src.indexOf(nom + ' ='); assert(a >= 0, nom + ' introuvable'); return src.slice(a, src.indexOf('\n', a)); };
const bloc = (nom) => { const a = src.indexOf(nom + ' ='); assert(a >= 0, nom + ' introuvable'); return src.slice(a, src.indexOf('\n};', a) + 3); };
const FP = {};
new Function('FP', [ligne('FP.normImmat'), ligne('FP.EMP_RETOUR_INCONNU'), ligne('FP.empEnCours'), bloc('FP.conflitsVehicule'), bloc('FP.conflitTexte')].join('\n'))(FP);

const R = (o) => ({ id: 'R1', vehicule: 'ZZ-901-ZZ', personne: 'Alpha TEST', debut: '2027-01-05', heureDebut: '', fin: '2027-01-07', heureFin: '', ...o });
const E = (o) => ({ id: 'E1', vehicule: 'ZZ-901-ZZ', emprunteur: 'Beta TEST', dateEmprunt: '2027-01-05', heureEmprunt: '09:00', dateRetour: null, heureRetour: '', ...o });
const C = (debut, fin, heureDebut = '', heureFin = '') => ({ debut, fin, heureDebut, heureFin });
const pris = (creneau, sources, immat = 'ZZ-901-ZZ') => FP.conflitsVehicule(immat, creneau, sources).map((c) => c.id);
let n = 0; const ok = (nom, a, b) => { assert.deepStrictEqual(a, b, nom); n++; };

// Journées
ok('au milieu', pris(C('2027-01-06', '2027-01-06'), { reservations: [R()] }), ['R1']);
ok('englobe', pris(C('2027-01-01', '2027-01-31'), { reservations: [R()] }), ['R1']);
ok('dernier jour, sans heure : la journée entière', pris(C('2027-01-07', '2027-01-09'), { reservations: [R()] }), ['R1']);
ok('la veille', pris(C('2027-01-03', '2027-01-04'), { reservations: [R()] }), []);
ok('le lendemain', pris(C('2027-01-08', '2027-01-08'), { reservations: [R()] }), []);
ok('réservation sans date de fin = un jour', [pris(C('2027-01-05', '2027-01-05'), { reservations: [R({ fin: '' })] }), pris(C('2027-01-06', '2027-01-06'), { reservations: [R({ fin: '' })] })], [['R1'], []]);
// Heures : rendu le matin, pris l'après-midi
const matin = R({ fin: '2027-01-05', heureDebut: '08:00', heureFin: '12:00' });
ok('rendu 12:00, pris 14:00', pris(C('2027-01-05', '2027-01-05', '14:00', '18:00'), { reservations: [matin] }), []);
ok('rendu 12:00, pris 12:00', pris(C('2027-01-05', '2027-01-05', '12:00', '18:00'), { reservations: [matin] }), []);
ok('rendu 12:00, pris 11:59', pris(C('2027-01-05', '2027-01-05', '11:59', '18:00'), { reservations: [matin] }), ['R1']);
ok('mêmes heures', pris(C('2027-01-05', '2027-01-05', '08:00', '12:00'), { reservations: [matin] }), ['R1']);
ok('heure non donnée = journée entière', pris(C('2027-01-05', '2027-01-05'), { reservations: [matin] }), ['R1']);
ok('fin avant le début (vieille saisie) : occupe jusqu\'au soir', pris(C('2027-01-05', '2027-01-05', '20:00', '21:00'), { reservations: [R({ fin: '2027-01-05', heureDebut: '18:00', heureFin: '08:00' })] }), ['R1']);
// Plaque, société, exclusions, statuts
ok('plaque écrite autrement', pris(C('2027-01-06', '2027-01-06'), { reservations: [R({ vehicule: 'zz 901 zz' })] }, 'ZZ901ZZ'), ['R1']);
ok('autre véhicule', pris(C('2027-01-06', '2027-01-06'), { reservations: [R()], emprunts: [E()] }, 'ZZ-902-ZZ'), []);
ok('plaque vide', pris(C('2027-01-06', '2027-01-06'), { reservations: [R({ vehicule: '' })] }, ''), []);
ok('autre société', pris(C('2027-01-06', '2027-01-06'), { emprunts: [E({ societe: 'SOC-A' })], societe: 'SOC-B' }), []);
ok('celle qu\'on modifie', pris(C('2027-01-06', '2027-01-06'), { reservations: [R(), R({ id: 'R2' })], sauf: 'R1' }), ['R2']);
ok('copie de la demande qu\'on accepte', pris(C('2027-01-06', '2027-01-06'), { reservations: [R({ resaId: 'RES-1' })], saufDemande: 'RES-1' }), []);
ok('refusée ou annulée', pris(C('2027-01-06', '2027-01-06'), { reservations: [R({ statut: 'refusee' }), R({ statut: 'annulee' })] }), []);
ok('table : seul un créneau bloqué compte', pris(C('2027-01-06', '2027-01-06'), { blocages: ['bloc', 'en_attente', 'refusee', 'annulee', 'confirmee'].map((statut) => ({ id: statut, statut, immat: 'ZZ901ZZ', debut: new Date(2027, 0, 6, 9).toISOString(), fin: new Date(2027, 0, 6, 12).toISOString() })) }), ['bloc']);
// Demande en ligne : date-heure ISO
ok('demande en ligne', [13, 11].map((h) => FP.conflitsVehicule('ZZ-901-ZZ', { debut: new Date(2027, 0, 5, h).toISOString(), fin: new Date(2027, 0, 5, 18).toISOString() }, { reservations: [matin] }).length), [0, 1]);
// Emprunts
ok('en cours : occupé même longtemps après', pris(C('2027-06-01', '2027-06-02'), { emprunts: [E()] }), ['E1']);
ok('en cours : libre avant son départ', pris(C('2027-01-04', '2027-01-05', '', '09:00'), { emprunts: [E()] }), []);
ok('rendu : libre dès l\'heure de retour', [pris(C('2027-01-06', '2027-01-06', '11:00', '12:00'), { emprunts: [E({ dateRetour: '2027-01-06', heureRetour: '11:00' })] }), pris(C('2027-01-06', '2027-01-06', '10:00', '12:00'), { emprunts: [E({ dateRetour: '2027-01-06', heureRetour: '11:00' })] })], [[], ['E1']]);
ok('rendu sans heure : libre le lendemain', [pris(C('2027-01-06', '2027-01-06', '18:00', '19:00'), { emprunts: [E({ dateRetour: '2027-01-06' })] }), pris(C('2027-01-07', '2027-01-07'), { emprunts: [E({ dateRetour: '2027-01-06' })] })], [['E1'], []]);
ok('rendu à une date inconnue', pris(C('2027-01-06', '2027-01-06'), { emprunts: [E({ dateRetour: '1900-01-01' })] }), []);
// Le message dit qui et quand
const dit = (s, c = C('2027-01-06', '2027-01-06')) => FP.conflitsVehicule('ZZ-901-ZZ', c, s).map(FP.conflitTexte)[0];
ok('texte réservation', dit({ reservations: [R({ heureDebut: '09:00', heureFin: '18:30' })] }), 'Réservé par Alpha TEST du 05/01/2027 à 09:00 au 07/01/2027 à 18:30.');
ok('texte jours', dit({ reservations: [R()] }), 'Réservé par Alpha TEST du 05/01/2027 au 07/01/2027.');
ok('texte journée', dit({ reservations: [R({ debut: '2027-01-06', fin: '2027-01-06' })] }), 'Réservé par Alpha TEST le 06/01/2027 (journée entière).');
ok('texte emprunt en cours', dit({ emprunts: [E()] }), 'Emprunté par Beta TEST depuis le 05/01/2027 à 09:00, pas encore rendu : date de retour inconnue. Enregistre d\'abord son retour.');
ok('texte emprunt rendu sans heure', dit({ emprunts: [E({ dateRetour: '2027-01-06' })] }), 'Emprunté par Beta TEST du 05/01/2027 à 09:00 au 06/01/2027 (heure de retour non indiquée).');
console.log('OK — réservation : ' + n + ' vérifications');
