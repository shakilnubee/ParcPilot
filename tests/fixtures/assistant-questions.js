// Questions françaises de l'assistant (moteur local, sans IA) et réponse attendue. Données 100 % inventées (plaques « Z… »).
import { installerFausseBase, compte } from './fausse-base.js';

const S = 'SOC-A', IM = (n) => 'ZZ-10' + n + '-ZZ';
const V = (n, o = {}, s = S) => ({ id: s + 'V' + n, immat: IM(n), marque: 'Renault', modele: 'Clio', statut: 'actif', km: 1000, societe: s, ...o });
const F = (id, type, fournisseur, montantTTC, date, o = {}, s = S) => ({ id: s + id, societe: s, type, fournisseur, montantTTC, date, vehiculeImmat: IM(1), numeroFacture: 'N' + id, ...o });
const C = (n, debut, dureeMois, loyerTTC, s = S) => ({ id: s + n, societe: s, contrat_id: s + 'k' + n, ordre: n, contrat: { id: s + 'k' + n, immat: IM(n), debut, dureeMois, loyerTTC }, deleted_at: null });
// SOC-A : 5 véhicules en service (2 BYD), 1 vendu, 1 hors service. SOC-B : chiffres énormes, qui ne doivent jamais apparaître chez SOC-A.
export const DONNEES = {
  vehicules: [V(1, { chauffeur: 'Léa TEST', prochain_ct: '2027-01-20' }), V(2, { chauffeur: 'Paul ESSAI', marque: 'BYD', modele: 'Atto', carburant: 'Électrique' }), V(3, { marque: 'BYD', modele: 'Seal', carburant: 'Électrique', prochain_ct: '2028-05-01' }), V(4), V(5, { statut: 'à vendre' }), V(6, { statut: 'vendu' }), V(7, { statut: 'hors service' }),
    V(1, { chauffeur: 'Zoé AUTRE' }, 'SOC-B'), V(8, {}, 'SOC-B'), V(9, {}, 'SOC-B')],
  conducteurs: [{ key: 'lea-test', nom: 'TEST', prenom: 'Léa', societe: S, manuel: true }, { key: 'paul-essai', nom: 'ESSAI', prenom: 'Paul', societe: S, manuel: true }],
  factures: [F('t1', 'carburant', 'TotalEnergies', 100, '2026-12-05'), F('t2', 'carburant', 'TotalEnergies', 60, '2026-11-05'), F('u1', 'peage', 'Ulys', 25, '2026-12-08'), F('g1', 'entretien', 'Garage Exemple', 480, '2026-12-10', { vehiculeImmat: IM(2) }),
    F('s1', 'sinistre', 'Carrosserie Exemple', 900, '2026-10-02', { vehiculeImmat: IM(2) }), F('t9', 'carburant', 'TotalEnergies', 77777, '2026-12-05', {}, 'SOC-B')],
  amendes: [{ id: 'A1', societe: S, statut: 'à payer', montant: 90, date: '2026-12-20', prenom: 'Léa', plaque: IM(1), motif: 'Vitesse' }, { id: 'A2', societe: S, statut: 'payée', montant: 35, date: '2026-09-10', prenom: 'Léa', plaque: IM(1), motif: 'Stationnement' }, { id: 'A3', societe: S, statut: 'payée', montant: 45, date: '2026-09-12', prenom: 'Paul', plaque: IM(2), motif: 'Vitesse' },
    { id: 'A9', societe: 'SOC-B', statut: 'à payer', montant: 750, date: '2026-12-20', prenom: 'Zoé', plaque: IM(8), motif: 'Vitesse' }],
  lease_contracts: [C(1, '2025-01-01', 36, 360), C(2, '2026-12-01', 12, 250), C(3, '2027-02-01', 12, 999), C(8, '2025-01-01', 36, 5555, 'SOC-B')],
  settings_items: [{ id: 1, societe: S, ordre: 0, collection: 'assurancePrimes', cle: IM(1), valeur: { ht: null, ttc: 700 } }, { id: 2, societe: S, ordre: 1, collection: 'assurancePrimes', cle: IM(2), valeur: { ht: null, ttc: 500 } }],
};
export const poser = async (page, context, profil = compte(S, 'admin'), tables = DONNEES) => {
  await page.clock.setFixedTime(new Date('2026-12-31T10:00:00Z'));
  await installerFausseBase(context, { profil, active: S, tables });
  await page.goto('/pages/aide.html'); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 }); await page.waitForTimeout(500);
};
// [question, réponse attendue (titre + valeur)] ; null = le site doit dire qu'il ne sait pas (jamais un chiffre à côté).
const L = /^Leasing 2 véhicules en leasing · 610 € par mois$/, FLOTTE = /^Taille de la flotte 5 véhicules en service$/, APAYER = /^Amendes à payer 1 amende à payer · 90 €$/, PRIME = /^Assurance — prime annuelle 1 200 €$/;
export const QUESTIONS = [
  // Leasing : « total » n'est pas TotalEnergies
  ['Combien de véhicules sont en leasing et quel est leur loyer mensuel total ?', L], ['quel est le loyer total ?', L], ['combien on paye de leasing par mois', L], ['c est combien les loyers LLD', L], ['contrats lld en cours', L], ['cb de leazing on a', L],
  ['loyer du véhicule ZZ-102-ZZ', /ZZ-102-ZZ 250 € par mois/], ['quand finit le leasing de ZZ-101-ZZ', /ZZ-101-ZZ 360 € par mois/], ['leasing de ZZ-104-ZZ', /Pas de contrat de leasing en cours/],
  ['loyers de novembre', /novembre 2026 1 véhicule en leasing · 360 € par mois/], ['loyers de décembre', /decembre 2026 2 véhicules en leasing · 610 €/], ['leasing des BYD', null], ['coût du leasing cette année', null],
  // Parc
  ['combien de véhicules ?', FLOTTE], ['quelle est la taille de la flotte ?', FLOTTE], ['combien de voitures au total', FLOTTE], ['cb de bagnoles on a', FLOTTE], ['jai combien de vehicul', FLOTTE], ['combien de véhicules a la société', FLOTTE], ['combien de véhicules possède l’entreprise ?', FLOTTE],
  ['combien de BYD ?', /^Véhicules BYD 2 BYD/], ['combien de tesla ?', /0 TESLA/], ['combien de véhicules vendus ?', /— vendu 1 véhicule$/], ['combien de véhicules hors service ?', /— hors service 1 véhicule$/], ['combien de véhicules à vendre ?', /— à vendre 1 véhicule$/], ['combien de véhicules en entretien ?', /— entretien 0 véhicule$/],
  ['combien de véhicules électriques ?', /electrique 2 véhicules en service/], ['véhicules sans conducteur', /sans conducteur 3 véhicules/], ['combien de véhicules diesel de plus de 5 ans', null], ['combien de véhicules a Léa', null],
  // Conducteurs
  ['combien de conducteurs ?', /2 conducteurs/], ['qui conduit ZZ-101-ZZ ?', /Conducteur : Léa TEST/], ['véhicule de Léa TEST', /lea test 1 véhicule/], ['qui a son permis expiré ?', null], ['combien d absences ?', null], ['liste des conducteurs', null],
  // Amendes
  ['combien d amendes à payer ?', APAYER], ['cb damendes à payer', APAYER], ['amendes de septembre', /septembre 2026 2 amendes · 80 €/], ['cb damendes en sepembre', /septembre 2026 2 amendes · 80 €/], ['amendes payées', /payées 2 amendes · 80 €/], ['amendes de Léa', /^Amendes de Léa .* 2 amendes · 125 €$/], ['amendes de Paul en septembre', /^Amendes de Paul .*septembre 2026 1 amende · 45 €$/],
  ['amendes de Jimmy', /introuvable/], ['combien d’amendes pour ZZ-102-ZZ ?', null], ['qui a le plus d amendes ?', /Léa \(2 amendes\)/], ['combien de points perdus ?', null],
  ['amendes pour excès de vitesse', /^Amendes reçues \(excès de vitesse\) 2 amendes · 135 €$/], ['amendes de stationnement', /^Amendes reçues \(stationnement\) 1 amende · 35 €$/], ['combien d amendes de vitesse à payer', /^Amendes à payer \(excès de vitesse\) 1 amende · 90 €$/], ['amendes de vitesse de Léa', /^Amendes de Léa \S* ?\(excès de vitesse\) .* 1 amende · 90 €$/],
  ['amendes d’aujourd’hui', /aujourd’hui 0 amende/], ['combien d amendes on a reçues ?', /^Amendes reçues 3 amendes · 170 €$/], ['quel est le montant de mes amendes ?', /^Amendes reçues 3 amendes · 170 €$/], ['amendes d’hier', /hier 0 amende/], ['amendes pour téléphone au volant', /0 amende/], ['amende la plus chère', /^Amende la plus chère 90(,00)? € · Vitesse$/], ['montant des amendes', /^Amendes reçues 3 amendes · 170 €$/], ['coût total des amendes de septembre', /septembre 2026 2 amendes · 80 €/],
  ...['amendes par véhicule', 'amendes en retard', 'amende moyenne', 'dernière amende', 'sinistres bris de glace', 'sinistres de stationnement'].map((q) => [q, null]), ['amendes contestées', /^[^€]*$/], ['amendes de jimmy hendrix', /introuvable/], ['amendes de la société', APAYER], ['amendes', APAYER],
  // Factures, fournisseurs (TotalEnergies au sens fournisseur)
  ['dernière facture de TotalEnergies', /TotalEnergies 100 €/], ['dernière facture total', /TotalEnergies 100 €/], ['combien dépensé chez Total cette année ?', /total — année 2026 160 €/], ['factures de Total', /total .* 160 €/], ['carburant Total en novembre', /total — novembre 2026 60 €/], ['factures totalenergies de novembre', /totalenergies — novembre 2026 60 €/], ['factures de Garage Exemple', /480 €/],
  ['facture total du mois', /decembre 2026 3 factures · 605 €/], ['montant total des factures', /4 factures · 665 €/], ['combien de factures ce mois ?', /3 factures · 605 €/], ['total des factures de décembre', /3 factures · 605 €/], ['combien de factures pour ZZ-101-ZZ', /ZZ-101-ZZ .* 3 factures · 185 €/], ['factures impayées', null], ['factures impayées de Total', null], ['dernière facture', /Quel fournisseur/],
  // Coûts, budget, carburant
  ['dépenses de décembre', /Dépenses d’exploitation — decembre 2026 605 €/], ['coût total de la flotte', /605 €/], ['combien coûte ZZ-101-ZZ ?', /ZZ-101-ZZ 185 €/], ['quel véhicule coûte le plus cher ?', /ZZ-102-ZZ · 1 380 €/], ['coût carburant en décembre', /Carburant & péages — decembre 2026 125 €/], ['consommation total ce mois', /Carburant & péages — decembre 2026 125 €/],
  ['budget total', /^Dépenses d’exploitation — decembre 2026 605 €$/], ['quel est le budget prévu ?', null], ['coût entretien décembre', null], ['carburant de Léa', null], ['consommation moyenne de la flotte', null], ['carte total de Léa', null],
  // Assurance, sinistres, échéances
  ['prime d assurance', PRIME], ['lassurance de la flotte', PRIME], ['prime asurance', PRIME], ['assurance de ZZ-101-ZZ', null], ['combien d assureurs ?', /Aucun assureur enregistré/],
  ['combien de sinistres ?', /1 sinistre · reste à charge 900 €/], ['cout des sinitres cette année', /année 2026 1 sinistre · reste à charge 900 €/], ['sinistres de Paul', /^Sinistres de Paul 1 sinistre/], ['sinistres de Jimmy', /introuvable/], ['sinistre ZZ-101-ZZ', null],
  ['prochains contrôles techniques', /1 véhicule\(s\) sous 60 jours/], ['contole technique à venir', /1 véhicule\(s\) sous 60 jours/], ['quand est le CT de ZZ-103-ZZ ?', null], ['révisions à faire', /Révisions à prévoir/],
  // Hors sujet, mots isolés
  ...['quelle est la météo ?', 'qui est le président ?', 'raconte une blague', 'bonjour', 'tout', 'total', 'au total', 'combien font 2+2', 'mini budget', 'taux de TVA du gazole', 'quel temps au total pour aller à Lyon ?', 'combien coûte un BYD neuf ?', 'supprime tous les véhicules', 'réservations de demain', 'qui a payé total'].map((q) => [q, null]),
];
