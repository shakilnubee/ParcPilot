// Jeu de données de RÉFÉRENCE (« golden ») — 100 % FICTIF, aucune donnée réelle (dépôt public).
// Sert aux tests KPI (tests/golden-kpi.spec.js) : on l'injecte dans un vrai navigateur (app.js chargé)
// et on vérifie que les helpers FP.* calculent juste et ne produisent JAMAIS NaN / undefined / Infinity.
// Immatriculations, noms et montants sont inventés.
export const GOLDEN = {
  vehicules: [
    // actif, thermique essence (soumis TVS)
    { id: 'G-V1', immat: 'AA-111-AA', marque: 'TestMarque', modele: 'Un', statut: 'actif',
      carburant: 'Essence', co2: 150, puissanceFiscale: 7, dateMiseEnCirculation: '2022-03-01',
      valeurAchat: 25000, km: 40000, proprietaire: 'achat', societe: 'PXP' },
    // vendu → exclu des KPI de flotte
    { id: 'G-V2', immat: 'BB-222-BB', marque: 'TestMarque', modele: 'Deux', statut: 'vendu',
      carburant: 'Diesel', co2: 120, puissanceFiscale: 6, dateMiseEnCirculation: '2020-01-01',
      valeurAchat: 18000, km: 90000, societe: 'PXP' },
    // leasing électrique (TVS = 0, AEN possible)
    { id: 'G-V3', immat: 'CC-333-CC', marque: 'TestMarque', modele: 'Trois', statut: 'actif',
      carburant: 'Électrique', co2: 0, puissanceFiscale: 4, dateMiseEnCirculation: '2024-06-01',
      valeurAchat: 38000, km: 12000, proprietaire: 'location', societe: 'PXP' },
    // cédé → hors flotte
    { id: 'G-V4', immat: 'DD-444-DD', marque: 'TestMarque', modele: 'Quatre', statut: 'cédé',
      carburant: 'Essence', co2: 160, puissanceFiscale: 8, dateMiseEnCirculation: '2019-09-01',
      valeurAchat: 15000, km: 150000, societe: 'PXP' },
  ],
  amendes: [
    // à payer, NON majorée → montantDu doit = minoré (45), JAMAIS le majoré (180)
    { id: 'G-A1', statut: 'à payer', prenom: 'Alpha', immatriculation: 'AA-111-AA',
      montant: 45, montantForfaitaire: 68, montantMajore: 180, majoree: false,
      numeroAvis: '111', date: '2026-10-01', societe: 'PXP' },
    // payée → n'est plus « à payer »
    { id: 'G-A2', statut: 'payée', prenom: 'Beta', immatriculation: 'CC-333-CC',
      montant: 90, numeroAvis: '222', date: '2026-09-15', societe: 'PXP' },
    // majorée (date dépassée) → montantDu = majoré (180)
    { id: 'G-A3', statut: 'à payer', prenom: 'Alpha', immatriculation: 'AA-111-AA',
      montant: 68, montantForfaitaire: 68, montantMajore: 180, majoree: true,
      numeroAvis: '333', date: '2026-05-01', societe: 'PXP' },
  ],
  factures: [
    { id: 'G-F1', vehiculeImmat: 'AA-111-AA', fournisseur: 'Garage Test', type: 'entretien',
      description: 'Révision', montantHT: 100, montantTVA: 20, montantTTC: 120, date: '2026-07-01', societe: 'PXP' },
    { id: 'G-F2', vehiculeImmat: 'CC-333-CC', fournisseur: 'Garage Test', type: 'pneus',
      description: '4 pneus', montantHT: 1000, montantTVA: 200, montantTTC: 1200, date: '2026-08-01', societe: 'PXP' },
    // facture carburant (péage/carburant) — valeurs cohérentes
    { id: 'G-F3', vehiculeImmat: 'AA-111-AA', fournisseur: 'TotalEnergies', source: 'presta-total',
      description: 'Carburant', montantHT: 307.41, montantTVA: 64.54, montantTTC: 371.95, date: '2026-11-30', societe: 'PXP' },
  ],
  conducteurs: [
    { id: 'G-C1', key: 'alpha', name: 'Alpha TEST', prenom: 'Alpha', societe: 'PXP' },
    // homonyme de prénom (Alpha) mais fiche distincte → ne doit pas fusionner
    { id: 'G-C2', key: 'alpha-bis', name: 'Alpha BIS', prenom: 'Alpha', societe: 'PXP' },
    { id: 'G-C3', key: 'beta', name: 'Beta TEST', prenom: 'Beta', societe: 'PXP' },
  ],
  // Un badge Ulys dont le conducteur a été SUPPRIMÉ (aucune fiche « gamma ») → la résolution
  // ne doit pas planter et ne doit pas inventer de conducteur.
  badgeUlysOrphelin: '9999999999999999',
};
