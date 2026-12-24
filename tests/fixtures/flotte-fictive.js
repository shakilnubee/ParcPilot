// FLOTTE FICTIVE — 100 % INVENTÉE (dépôt public) — volumes et formes proches d'un vrai client :
// 58 véhicules, 101 amendes, 450 factures, 58 conducteurs, libellés très longs compris.
// Sert aux tests « fumée » : assets/js/data.js étant VOLONTAIREMENT VIDE (aucune donnée réelle dans un
// fichier public), on lui substitue ce jeu PENDANT LE TEST pour que chaque page soit vérifiée AVEC des données.
// Déterministe : même résultat à chaque exécution (aucun Math.random, aucune date du jour).
// Plaques « Z… » : cette série n'a jamais été attribuée en France → impossible de tomber sur un vrai véhicule.

const VIDE = { vehicules: [], amendes: [], factures: [], conducteurs: [] };

const pad = (n, l) => String(n).padStart(l, '0');
const jour = (annee, i) => `${annee}-${pad(1 + (i * 5) % 12, 2)}-${pad(1 + (i * 7) % 28, 2)}`;
const cycle = (liste, i) => liste[i % liste.length];

const LETTRES = 'ABCDEFGHJKLMNPQRSTVWXYZ';
const plaque = (i) => `Z${LETTRES[i % LETTRES.length]}-${pad(101 + i * 13, 3)}-F${LETTRES[(i * 5) % LETTRES.length]}`;

const MODELES = [['PEUGEOT', '5008'], ['HYUNDAI', 'TUCSON'], ['BYD', 'SEAL U'], ['RENAULT', 'KADJAR'], ['MG', 'HS'], ['DACIA', 'SPRING'], ['MERCEDES BENZ', 'CLASSE C'], ['IVECO', 'DAILY']];
const CARBURANTS = ['Essence / Hybride', 'Essence', 'Électrique', 'Diesel'];
const GROUPES = [['siege'], ['a-vendre'], ['retail'], ['commerciaux'], ['gov'], ['pool'], ['depot'], ['non-classe'], ['depot', 'a-vendre']];
const MOTIFS = ['Stationnement gênant', 'Excès de vitesse inférieur à 20 km/h', 'Non-paiement du stationnement', 'Circulation en sens interdit et franchissement de ligne continue sur voie réservée'];
const FOURNISSEURS = ['Garage Fictif', 'Carrosserie Exemple', 'Pneus Démo', 'Société Exemple de Réparation Automobile et de Dépannage Routier SARL', 'Loueur Fictif'];
const TYPES = ['entretien', 'réparation', 'carburant', 'achat', 'autre', 'sinistre', 'leasing', 'ulys', 'peage', 'entretien', 'entretien', 'réparation'];
const PRENOMS = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliett', 'Kilo', 'Lima', 'Mike', 'November', 'Oscar', 'Papa', 'Quebec', 'Romeo', 'Sierra', 'Tango'];
const DESCRIPTION_LONGUE = 'Révision complète avec vidange, remplacement des filtres et contrôle des points de sécurité ; '.repeat(4).trim();

const nomConducteur = (i) => `${cycle(PRENOMS, i)} TEST${pad(i + 1, 2)}`;

function vehicules(societe) {
  return Array.from({ length: 58 }, (_, i) => {
    const [marque, modele] = cycle(MODELES, i), carburant = cycle(CARBURANTS, i), electrique = carburant === 'Électrique';
    return {
      id: 'V-' + pad(i + 1, 3), immat: plaque(i), marque, modele, categorie: cycle(['SUV', 'SUV', 'SUV', 'Citadine', 'Utilitaire', 'Berline'], i),
      carburant, km: 1200 + i * 2311, dateMiseEnCirculation: jour(2019 + (i % 7), i), chauffeur: i % 4 === 3 ? '' : nomConducteur(i),
      statut: i === 57 ? 'vendu' : (i % 5 === 1 ? 'à vendre' : 'actif'), prochainCT: i % 14 === 13 ? null : jour(2026 + (i % 3), i),
      derniereRevision: i % 4 === 2 ? null : jour(2025 + (i % 2), i), proprietaire: cycle(['SOCIÉTÉ FICTIVE', 'LOUEUR A', 'LOUEUR B', 'SOCIÉTÉ FICTIVE'], i),
      valeurAchat: 9000 + i * 731, commentaire: '', groupes: cycle(GROUPES, i), puissanceFiscale: i % 12 === 11 ? null : 4 + (i % 7),
      co2: electrique ? 0 : (i % 6 === 5 ? null : 95 + (i * 3) % 90), cgFileId: '', cleSiege: i % 2 === 0, cleSalarie: i % 3 !== 0,
      cgOrigSiege: true, cgOrigSalarie: false, changerCG: i % 9 === 0, cgRecue: i % 9 !== 0, assurance: 'ASSUREUR FICTIF', etatDesLieux: i % 5 === 0,
      sanef: i % 8 === 0, critAir: cycle(['oui', 'Oui', 'Non', '-', '1'], i), dateDernierCT: i % 3 ? null : jour(2024, i),
      kmDernierReleve: i % 3 === 2 ? null : 1000 + i * 2300, prixVente: i % 5 === 1 ? 7000 + i * 211 : null, pipelineStatut: i === 6 ? 'publie' : null,
      photoUrl: '', cgUrl: '', antiPollution: i % 15 === 0 ? jour(2027, i) : null, dimensionPneus: i % 3 === 2 ? null : '205/55 R16 91V (avant et arrière)',
      version: i % 2 ? null : 'Finition Exemple 1.5 Hybride rechargeable 180 ch boîte auto', dateChangementPneus: i % 2 ? null : jour(2025, i),
      autonomie: electrique ? '430 km (WLTP)' : null, societe,
    };
  });
}

function amendes(societe, vehs) {
  return Array.from({ length: 101 }, (_, i) => {
    const majoree = i === 40, date = jour(2025 + (i % 2), i);
    return {
      id: 'A-' + pad(i + 1, 4), date, annee: date.slice(0, 4), prenom: cycle(PRENOMS, i), vehiculeImmat: vehs[i % vehs.length].immat,
      numeroAvis: '9' + pad(i * 7919, 9), motif: cycle(MOTIFS, i), montant: cycle([35, 45, 68, 90, 135], i), retraitPoints: i % 6 === 0,
      statut: i % 17 === 0 ? 'à payer' : (i % 23 === 0 ? 'contestée' : (i % 13 === 0 ? 'désignée' : 'payée')), commentaire: '', points: i % 6 === 0 ? 1 + (i % 4) : 0,
      avisUrl: '', justifUrl: '', archived: i % 5 !== 0, numeroTelepaiement: i % 5 ? '3330000000' + pad(i, 4) : '', cle: i % 5 ? pad(i % 97, 2) : '',
      societe, majoree, montantMajore: majoree ? 180 : null, dateMajoration: majoree ? '2026-09-01' : null, numeroAvisMajore: majoree ? '9000000040' : null,
    };
  });
}

function factures(societe, vehs) {
  return Array.from({ length: 450 }, (_, i) => {
    const ht = Math.round((40 + (i * 37) % 1900) * 100) / 100, tva = Math.round(ht * 20) / 100;
    return {
      id: 'F-' + pad(i + 1, 5), date: jour(2024 + (i % 3), i), vehiculeImmat: i % 7 === 6 ? '' : vehs[i % vehs.length].immat, fournisseur: cycle(FOURNISSEURS, i),
      numeroFacture: 'FA-TEST-' + pad(i + 1, 5), description: i % 25 === 0 ? DESCRIPTION_LONGUE : 'Prestation de test', type: cycle(TYPES, i),
      montantHT: ht, montantTVA: tva, montantTTC: Math.round((ht + tva) * 100) / 100, km: i % 4 === 3 ? null : 900 + i * 173, fileId: '', fileName: 'facture-test-' + pad(i + 1, 5) + '.pdf', societe,
    };
  });
}

function conducteurs(societe) {
  return Array.from({ length: 58 }, (_, i) => {
    const [prenom, nom] = nomConducteur(i).split(' ');
    return { key: `${prenom}-${nom}`.toLowerCase(), name: `${prenom} ${nom}`, prenom, nom, poste: i % 5 ? '' : 'Commercial', note: null, masque: i % 10 === 9, manuel: i % 8 !== 7, societe };
  });
}

/** Jeu complet pour une société donnée (nouveaux objets à chaque appel). */
export function flotteFictive(societe = 'PXP') {
  const vehs = vehicules(societe);
  return { vehicules: vehs, amendes: amendes(societe, vehs), factures: factures(societe, vehs), conducteurs: conducteurs(societe) };
}

/** Sert la flotte fictive à la place du data.js vide, pour une page Playwright. */
export async function servirFlotteFictive(page, donnees = flotteFictive()) {
  await page.route('**/assets/js/data.js*', (r) => r.fulfill({
    contentType: 'application/javascript; charset=utf-8',
    body: 'window.FP_DATA = ' + JSON.stringify({ ...VIDE, ...donnees }) + ';',
  }));
}
