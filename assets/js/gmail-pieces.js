/* ============================================================
   PARC PILOT — TRAITER LES PIÈCES JOINTES D'UN MAIL « À VÉRIFIER »
   Une carte par pièce, chacune indépendante : ce qu'elle est (rubrique, type), à qui elle se rattache (véhicule, conducteur,
   contrat, dossier), ce qui y est lu, où elle sera rangée. Règles :
     • la lecture PROPOSE, l'utilisateur DÉCIDE : un choix fait à la main (`choix`) n'est jamais remplacé par une lecture ;
     • rien n'est enregistré avant son clic ; chaque pièce se range, s'ignore ou s'annule sans toucher aux autres ;
     • choix et avancement vivent dans le mail (gmail_a_verifier.pieces) : ils survivent à une actualisation et se voient partout ;
     • identifiants tirés du mail et de la place de la pièce : la même pièce rangée deux fois ne crée qu'une ligne.
   Réutilise : FP.lireTexte (texte du PDF), FP2 (lecture IA et enregistrement), FP.docTypes, FP.docReview, FP.searchSelect,
   FP.conducteurPicker, FP.mailPieces. Les parcours qui ont leur propre écran (sinistre, leasing, relevé…) s'ouvrent préremplis.
   ============================================================ */
(function () {
  const FP = window.FP = window.FP || {}, T = {}, A = () => window.FP_AVERIFIER;
  const esc = (s) => FP.esc(s), vehs = () => (window.FP_DATA && FP_DATA.vehicules) || [], factures = () => (window.FP_DATA && FP_DATA.factures) || [];
  const dit = (v) => v != null && v !== '';

  // ---- Champs par type : [clé, libellé, genre] — genre : texte | date | euro | nombre ----
  const ASSUR = [['assureur', 'Assureur'], ['numeroPolice', 'N° de contrat'], ['dateDebut', 'Date d’effet', 'date'], ['dateFin', 'Échéance', 'date']];
  const PRIME = ['prime', 'Prime annuelle TTC', 'euro'];
  const FACT = [['fournisseur', 'Fournisseur'], ['numero', 'N° de facture'], ['date', 'Date', 'date'], ['montantHT', 'Montant HT', 'euro'], ['montantTVA', 'TVA', 'euro'], ['montantTTC', 'Montant TTC', 'euro']];
  const CHAMPS = {
    'contrat-assurance': [...ASSUR, PRIME], 'avenant-assurance': [...ASSUR, PRIME], 'avis-echeance-prime': [...ASSUR, PRIME], 'attestation-assurance': ASSUR,
    'facture-assurance': FACT.map(([k, l, g]) => [k, k === 'fournisseur' ? 'Assureur' : k === 'montantTVA' ? 'Taxe d’assurance' : l, g]),
    'facture-entretien': [...FACT, ['km', 'Kilométrage', 'nombre'], ['description', 'Travaux']], 'facture-autre': [...FACT, ['description', 'Objet']], 'note-frais': [...FACT, ['description', 'Objet']],
    'facture-carburant': FACT, 'facture-loyer': FACT,
    'carte-grise': [['marque', 'Marque'], ['modele', 'Modèle'], ['vin', 'N° de série (VIN)'], ['date1', '1re immatriculation', 'date'], ['version', 'Version'], ['energie', 'Énergie'], ['co2', 'CO₂ (g/km)', 'nombre'], ['puissanceFiscale', 'Puissance fiscale', 'nombre'], ['masse', 'Masse en service (kg)', 'nombre'], ['prochainCT', 'Prochain contrôle technique', 'date']],
    'controle-technique': [['date', 'Date du contrôle', 'date'], ['prochainCT', 'Prochain contrôle', 'date'], ['km', 'Kilométrage', 'nombre']],
    'releve-km': [['km', 'Kilométrage', 'nombre'], ['date', 'Date du relevé', 'date']],
    'permis': [['numeroPermis', 'N° de permis'], ['dateDelivrance', 'Délivré le', 'date'], ['dateExpirationTitre', 'Valable jusqu’au', 'date']],
    'carte-identite': [['numeroPiece', 'N° de la pièce'], ['dateExpirationTitre', 'Valable jusqu’au', 'date']], 'titre-sejour': [['numeroPiece', 'N° de la pièce'], ['dateExpirationTitre', 'Valable jusqu’au', 'date']],
    'justificatif-paiement': [], 'avis-amende': [['numeroAvis', 'N° d’avis'], ['dateInfraction', 'Date de l’infraction', 'date'], ['motif', 'Motif'], ['montantMinore', 'Montant minoré', 'euro'], ['montantForfaitaire', 'Montant forfaitaire', 'euro'], ['dateLimiteMinore', 'Minoré jusqu’au', 'date'], ['dateLimiteForfaitaire', 'Forfaitaire jusqu’au', 'date'], ['montantMajore', 'Montant majoré', 'euro'], ['numeroTelepaiement', 'N° de télépaiement'], ['points', 'Points retirés', 'nombre']],
  };
  T.champs = (type) => CHAMPS[type] || [];
  // Type du référentiel → schéma de lecture du scanner. Absent = rien à lire dans ce document, il est seulement rangé.
  const SCAN = { 'contrat-assurance': 'contrat_assurance', 'avenant-assurance': 'contrat_assurance', 'avis-echeance-prime': 'contrat_assurance', 'attestation-assurance': 'attestation_assurance', 'facture-assurance': 'facture_assurance',
    'facture-entretien': 'facture_entretien', 'facture-autre': 'facture_achat', 'note-frais': 'facture_achat', 'facture-carburant': 'facture_carburant', 'facture-loyer': 'facture_achat', 'carte-grise': 'certificat_immatriculation',
    'controle-technique': 'controle_technique', 'permis': 'permis_conduire', 'carte-identite': 'carte_identite', 'titre-sejour': 'carte_identite', 'avis-amende': 'avis_contravention' };
  // Type reconnu par le scanner → type du référentiel (« » = le scanner ne sait pas : c'est à l'utilisateur de dire).
  const DEPUIS_SCAN = { certificat_immatriculation: 'carte-grise', permis_conduire: 'permis', carte_identite: 'carte-identite', contrat_location: 'contrat-leasing', attestation_assurance: 'attestation-assurance', contrat_assurance: 'contrat-assurance',
    avis_echeance_assurance: 'avis-echeance-prime', facture_assurance: 'facture-assurance', controle_technique: 'controle-technique', facture_entretien: 'facture-entretien', devis: 'devis-entretien', facture_carburant: 'facture-carburant', facture_ulys: 'releve-peage',
    facture_achat: 'facture-autre', sinistre: 'constat', rapport_expertise: 'rapport-expertise', prise_en_charge: 'prise-en-charge', etat_des_lieux: 'etat-des-lieux', avis_contravention: 'avis-amende', forfait_post_stationnement: 'avis-amende' };
  const CONDUCTEUR = ['permis', 'carte-identite', 'titre-sejour'], AVEC_CONDUCTEUR = [...CONDUCTEUR, 'avis-amende', 'note-frais'];
  const CONTRAT = ['contrat-assurance', 'avenant-assurance', 'avis-echeance-prime', 'attestation-assurance', 'facture-assurance'];
  // Ces documents n'ont de sens que rattachés à un véhicule.
  const VEHICULE_REQUIS = ['carte-grise', 'controle-technique', 'releve-km', 'rdv-garage', 'contrat-leasing', 'contrat-location', 'avenant-leasing', 'attestation-assurance', 'code-cession', 'etat-des-lieux', 'photo-vehicule', 'facture-achat', 'facture-vente'];
  const TYPE_FACTURE = { 'facture-assurance': 'assurance', 'facture-entretien': 'entretien', 'facture-autre': 'autre', 'note-frais': 'note-frais', 'facture-carburant': 'carburant', 'facture-loyer': 'leasing' };
  const TYPE_DOCUMENT = { 'attestation-assurance': 'assurance' };   // clé déjà utilisée par les fiches véhicule

  // Écran qui finit le travail quand la pièce ne se range pas ici : { ecran, faire(A, host, mail) } ; null = se range ici.
  T.parcours = (type, it) => {
    const d = FP.docTypes.dest(type) || {};
    if (d.module === 'sinistre') return { ecran: 'Sinistres', faire: 'verifierSinistre' };
    if (d.module === 'leasing') return { ecran: 'Contrats', faire: 'verifierLeasing' };
    if (type === 'justificatif-paiement') return { ecran: 'Amendes', faire: 'verifierAmendeJustif' };
    if (type === 'avis-majoration') return { ecran: 'Amendes', faire: 'verifierAmende' };
    if (type === 'rdv-garage') return { ecran: 'Entretiens', faire: 'verifierRdv' };
    if (type === 'releve-carburant' || type === 'releve-peage' || (type === 'facture-carburant' && it && A().prestataireDeFacture(it))) return { ecran: 'Contrôle', faire: 'presta' };
    return null;
  };

  // ---- Ce qui vaut pour une pièce : le choix de l'utilisateur, sinon la lecture, sinon rien ----
  const normPolice = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  T.valeurs = (p, it, freres) => {
    const c = p.choix || {}, l = p.lecture || {}, lus = l.champs || {}, r = { surs: {} };
    const typeLu = FP.docTypes.canon(l.type) || '';
    r.type = c.type === '?' ? '' : dit(c.type) ? c.type : typeLu; r.typeChoisi = dit(c.type) && c.type !== '?'; r.typeSur = r.typeChoisi || (!!typeLu && l.confiance === 'eleve');
    const duMail = !l.immat && !l.inconnue && it && it.dossier_ref && it.dossier_ref.plaque && FP.vehByImmat(it.dossier_ref.plaque);
    const lu = l.immat || (duMail && duMail.immat) || '';
    r.immat = c.immat !== undefined ? c.immat : lu; r.vehChoisi = c.immat !== undefined; r.vehDuMail = !r.vehChoisi && !!duMail;
    r.creer = r.immat === 'creer' && r.type === 'carte-grise' ? l.inconnue || lus.immat || '' : ''; r.veh = r.immat && r.immat !== 'creer' ? FP.vehByImmat(r.immat) : null;
    r.cond = c.cond || ''; r.condTexte = r.cond ? '' : String(c.condTexte || ''); r.dossier = c.dossier || ''; r.presta = c.presta || '';
    r.carteVerte = c.carteVerte !== undefined ? c.carteVerte : (l.sections || []).some((s) => s.type === 'attestation-assurance') && r.type !== 'attestation-assurance';
    r.champs = {}; T.champs(r.type).forEach(([k, , g]) => { const v = c.champs && c.champs[k] !== undefined ? c.champs[k] : dit(lus[k]) ? lus[k] : ''; r.champs[k] = g === 'date' && v && !/^\d{4}-\d{2}-\d{2}$/.test(v) ? FP.dateLue(v) : v; });   // « 12/2026 » n'est pas une date : la case reste à remplir
    r.doute = !!l.doute && !['montantHT', 'montantTVA', 'montantTTC'].some((k) => c.champs && c.champs[k] !== undefined); r.avoir = !!l.avoir;
    if (r.type === 'facture-assurance') { r.champs.numeroPolice = lus.numeroPolice || ''; if (!dit(r.champs.fournisseur)) r.champs.fournisseur = lus.assureur || ''; }
    // Contrat : celui qui porte le même numéro ; sinon celui d'une autre pièce du même mail ; sinon à créer si un numéro est lu.
    if (CONTRAT.includes(r.type)) {
      const n = normPolice(r.champs.numeroPolice || lus.numeroPolice), deja = n && FP.assureursListe().find((a) => normPolice(a.police) === n);
      const frere = r.type === 'facture-assurance' && (freres || []).findIndex((x) => x !== p && ['contrat-assurance', 'avenant-assurance', 'avis-echeance-prime'].includes(dit((x.choix || {}).type) ? x.choix.type : FP.docTypes.canon((x.lecture || {}).type)) && x.etat !== 'ignore' && (x.choix || {}).contrat !== '' && !(x.etat === 'fait' && !(x.resultat || {}).contratId));
      // Rien ne porte ce numéro : le contrat actuel du véhicule ou celui du même assureur, plutôt qu'un deuxième contrat du même nom.
      const nom = FP.norm(r.champs.assureur || ''), pareilNom = (a) => a && a.id && (!nom || FP.norm(a.nom || '') === nom) && (!n || !normPolice(a.police)), L = FP.assureursListe().filter((a) => nom && pareilNom(a)), lien = r.veh && Object.entries(FP.settings.get().assureurVeh || {}).find(([k]) => FP.immatEq(k, r.veh.immat)), duVeh = lien && FP.assureursListe().find((a) => a.id === lien[1]);   // rattaché pour de vrai, pas l'assureur par défaut
      const parVeh = pareilNom(duVeh) ? duVeh : null, connu = deja || parVeh || (L.length === 1 ? L[0] : null); r.contratNote = deja ? 'Même numéro de contrat' : parVeh ? 'Contrat actuel du véhicule' : connu ? 'Même assureur, à vérifier' : ''; r.contratSuppose = c.contrat === undefined && !!connu && !deja && !parVeh;
      r.contrat = c.contrat !== undefined ? c.contrat : deja ? deja.id : r.type === 'facture-assurance' ? (frere >= 0 ? 'piece:' + frere : connu ? connu.id : '') : connu ? connu.id : n || nom ? 'nouveau' : ''; r.sansContrat = c.contrat === '' && r.type !== 'facture-assurance';
    }
    return r;
  };
  // Ce qui empêche de ranger la pièce, en clair ('' = tout est prêt).
  T.manque = (r) => {
    if (!r.type) return 'Choisis le type de document.';
    if (r.condTexte && AVEC_CONDUCTEUR.includes(r.type)) return 'Conducteur « ' + r.condTexte + ' » : choisis-le dans la liste, ou crée-le.';   // jamais enregistré sous un autre nom que celui affiché
    if (VEHICULE_REQUIS.includes(r.type) && !r.veh && !r.creer) return 'Choisis le véhicule.';
    if (CONDUCTEUR.includes(r.type) && !r.cond) return 'Choisis le conducteur.';
    const nb = (k) => dit(r.champs[k]) && montant(r.champs[k]) != null;   // « à voir » n'est pas un montant
    if (TYPE_FACTURE[r.type] && !nb('montantTTC')) return 'Indique le montant TTC.';
    if (TYPE_FACTURE[r.type] && !r.champs.date) return 'Indique la date de la facture.';
    if (r.type === 'avis-amende' && !nb('montantMinore') && !nb('montantForfaitaire')) return 'Indique le montant à payer.';
    if (r.type === 'releve-km' && !nb('km')) return 'Indique le kilométrage.';
    if (r.type.startsWith('releve-') && r.type !== 'releve-km' && !r.presta) return 'Choisis le prestataire.';
    return '';
  };
  // Règle du projet : HT + TVA = TTC à 2 centimes près. Sinon on le dit, et la pièce ne part jamais avec « Enregistrer les N pièces ».
  T.incoherence = (r, it) => {
    const [h, t, n] = ['montantHT', 'montantTVA', 'montantTTC'].map((k) => (dit(r.champs[k]) ? montant(r.champs[k]) : null)); if (!TYPE_FACTURE[r.type]) return '';
    const calcul = h == null || n == null ? '' : t == null ? (Math.abs(h) > Math.abs(n) + .02 ? 'Le HT est plus grand que le TTC. Vérifie les montants sur le document.' : '') : Math.abs(h + t - n) > .021 ? 'HT + TVA ne font pas le TTC : ' + FP.euroPrecis(h) + ' + ' + FP.euroPrecis(t) + ' = ' + FP.euroPrecis(h + t) + ', et non ' + FP.euroPrecis(n) + '. Vérifie les montants sur le document.' : '';
    if (calcul) return calcul;
    if (r.doute) return 'Montants à vérifier sur le document : ' + (dit(r.champs.montantTTC) ? 'le TTC lu n’est pas certain (acompte, avoir, ancien solde ou plusieurs totaux).' : 'le TTC n’a pas été trouvé avec certitude.');
    const recu = Date.parse((it && (it.recu_le || it.cree_le)) || ''), le = Date.parse(r.champs.date || ''), J = (le - recu) / 864e5;
    if (J > 31 || J < -400) return 'La date de la facture (' + FP.date(r.champs.date) + ') est loin de celle du mail. Vérifie-la sur le document.';
    return '';
  };
  // « Ira dans : … » : dit avant le clic où la pièce sera rangée.
  T.destination = (r, it) => {
    if (!r.type) return '';
    const fiche = r.creer ? 'une nouvelle fiche ' + r.creer : r.veh ? 'les documents de la fiche ' + r.veh.immat : 'Factures, onglet Documents (sans véhicule)', p = T.parcours(r.type, it);
    if (p) return p.ecran + ' : le formulaire s’ouvre prérempli, tu vérifies et tu enregistres.';
    if (r.type === 'facture-assurance') return 'Factures, catégorie Assurance' + (r.veh ? ', reliée à ' + r.veh.immat : '') + (r.contrat ? ' et au contrat' : '') + '. ' + (r.veh && !(FP.primeVeh(r.veh) > 0) && !/^piece:/.test(r.contrat || '') ? 'Dans les coûts, c’est la prime annuelle qui compte : ce véhicule n’en a pas encore, ajoute-la dans Contrats.' : 'Comptée une seule fois : la prime du contrat reste la référence pour les coûts.');
    if (r.type === 'note-frais') return 'Factures, onglet Notes de frais.';
    if (TYPE_FACTURE[r.type]) return 'Factures' + (r.veh ? ', reliée à ' + r.veh.immat : '') + '.';
    if (r.type === 'avis-amende') return 'Amendes, à payer.';
    if (CONDUCTEUR.includes(r.type)) { const c = r.cond && FP.conducteurs.list().find((x) => x.key === r.cond); return 'la fiche de ' + (c ? c.name || FP.conducteurs.displayName(c) : 'ce conducteur') + ', partie Documents (visible selon les droits).'; }
    if (r.type === 'resiliation-assurance') return fiche + '. Le contrat n’est pas supprimé : à faire dans Contrats si besoin.';
    if (r.sansContrat) return fiche + ', sans toucher aux contrats.';
    if (CONTRAT.includes(r.type)) return 'Contrats, partie Assurances, et dans ' + fiche + (r.carteVerte ? ' (contrat + carte verte)' : '') + '.';
    if (r.type === 'carte-grise' || r.type === 'controle-technique' || r.type === 'releve-km') return fiche + ', et la fiche est complétée.';
    return fiche + '.';
  };

  // Assureur ou fournisseur DÉJÀ connu de la société, écrit en toutes lettres dans l'EN-TÊTE du document (le nom le plus long l'emporte).
  // Jamais dans les lignes de montants : « Total TTC » n'est pas une facture de « Total ».
  T.nomConnu = (texte, type) => {
    const plat = (x) => ' ' + String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ', lignes = String(texte || '').split('\n').map(plat).filter((l) => l.trim());
    const sansForme = (x) => plat(x).replace(/^ (?:(?:sarl|sas|sasu|sa|eurl|ets|etablissements?|societe|ste|groupe|garage|assurances?|compagnie|cie) )+(?=\S)/, ' ');
    // Le fournisseur se nomme au-dessus du titre « Facture », en DÉBUT de ligne. Plus bas, on trouve le véhicule (« Renault Clio ») et le
    // client ; ailleurs dans la ligne, un partenaire (« Agréé X »), une rue ou une référence.
    const AUTRE = /\b(?:total|ttc|ht|tva|montant|summe|betrag|amount|vehicule|marque|modele|immatriculation|client|facturee? a|livree? a|destinataire|fahrzeug|kunde|kennzeichen|vehicle|customer|bill to|cliente|vehiculo|veicolo|targa|agreee?s?|distribut\w*|partenaires?|reseau|membre|ref|reference|dossier|ancien\w*|reprise|rue|avenue|boulevard|chemin|route|place)\b/;
    const titre = lignes.findIndex((l) => /^ (?:facture|avoir|rechnung|gutschrift|invoice|credit note|factura|fattura)\b/.test(l)), tete = lignes.slice(0, titre > 0 ? Math.min(titre, 12) : 12).filter((l) => !AUTRE.test(l)).map(sansForme);
    const noms = CONTRAT.includes(type) ? FP.assureursListe().map((a) => a.nom) : factures().map((f) => f.fournisseur);
    const marques = new Set(CONTRAT.includes(type) ? [] : vehs().map((v) => plat(v.marque)));   // « Renault » : le fournisseur, ou la voiture réparée ? L'IA lira.
    return [...new Set(noms)].filter((n) => plat(n).length > 4 && !marques.has(plat(n)) && tete.some((l) => l.startsWith(sansForme(n)))).sort((a, b) => b.length - a.length)[0] || '';
  };
  // ---- Lecture : le texte du PDF d'abord (sans IA) ; l'IA seulement pour un scan, une photo, un doute ou un champ essentiel absent ----
  // Coupure passagère du réseau : un second essai, tout seul. Un refus (plafond atteint, document illisible) n'est pas réessayé.
  const insister = async (fn) => { const r = await fn(); if (!r.echec || !/fetch|network|load failed|timeout/i.test(FP._scanLastErr || '')) return r; await new Promise((f) => setTimeout(f, 1500)); return fn(); };
  T.lire = async (file, type) => {
    const pdf = /pdf/i.test(file.type) || /\.pdf$/i.test(file.name), pages = pdf ? await FP._pdfPages(file) : [], L = FP.lireTexte(pages, { vehicules: vehs() });
    L.type = L.type ? FP.docTypes.canon(L.type) : '';   // « facture » tout court se lit comme les autres factures
    if (TYPE_FACTURE[type || L.type]) L.doute = !L.montantsSurs;   // un TTC non prouvé par HT + TVA est relu par l'IA avant d'être donné pour sûr
    const r = { type: type || L.type, confiance: L.confiance, sections: L.sections, langue: L.langue, pages: pages.length, immat: L.plaques[0] || '', autres: L.plaques.slice(1), inconnue: L.inconnue, vin: L.vin, doute: L.doute, avoir: L.avoir, champs: L.champs, le: new Date().toISOString() };
    const qui = CONTRAT.includes(r.type) && r.type !== 'facture-assurance' ? 'assureur' : 'fournisseur', nom = SCAN[r.type] && T.nomConnu(pages[0], r.type); if (nom) r.champs[qui] = nom;
    const utiles = (t) => new Set([...T.champs(t).map(([k]) => k), 'immat', 'vin', 'assureur', 'fournisseur', 'numeroPolice']);
    const incomplet = L.doute ? true : TYPE_FACTURE[r.type] ? r.champs.montantTTC == null || !r.champs.fournisseur || !r.champs.date || !r.champs.numero : CONTRAT.includes(r.type) ? !r.champs.assureur || !r.champs.numeroPolice || (r.type === 'attestation-assurance' && !r.champs.dateFin) : !!SCAN[r.type];
    if (type || !L.type || L.confiance !== 'eleve' || incomplet) {
      try {
        let connu = type || (L.confiance === 'eleve' ? L.type : '');
        if (!connu) { const d = await insister(() => FP2.detecter(file)); if (d.echec) r.echec = true; connu = DEPUIS_SCAN[FP2.normType(d.type)] || ''; if (connu) { r.type = connu; r.confiance = L.type && L.type !== connu ? 'moyen' : d.confiance; } if (d.langue && !r.langue) r.langue = d.langue; if (d.pages && !r.pages) r.pages = d.pages; }
        if (SCAN[connu]) {
          const m = await insister(() => FP2.lire(file, SCAN[connu])), garder = utiles(connu); r.ia = true; if (m.echec) r.echec = true;
          // Montants du texte qui ne tombent pas juste : ceux de l'IA les remplacent s'ils tombent juste, eux.
          // Un total de l'IA n'est cru que s'il est ÉCRIT dans le document, sans total plus grand. (Photo ou scan : pas de texte à comparer.)
          const M3 = ['montantHT', 'montantTVA', 'montantTTC'], ia = M3.map((k) => montant(FP2.val(m, k))), meme = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) < .021, ecrit = (n) => (L.montantsEcrits || []).some((x) => meme(x, n)) && !(L.plusGrandTotal > Math.abs(n) + .021);
          if (L.doute && TYPE_FACTURE[connu] && ia.every((n) => n != null) && Math.abs(ia[0] + ia[1] - ia[2]) < .021) { M3.forEach((k, i) => { r.champs[k] = ia[i]; }); r.doute = !ecrit(ia[2]); }
          else if (L.doute && ia[2] != null) { const lu = r.champs.montantTTC; if (lu == null) r.champs.montantTTC = ia[2]; r.doute = !(ecrit(ia[2]) && (lu == null || meme(montant(lu), ia[2]))); }
          if (!L.doute && TYPE_FACTURE[connu] && dit(r.champs.montantTTC) && ia.every((n) => n != null) && Math.abs(ia[0] + ia[1] - ia[2]) < .021 && Math.abs(Math.abs(r.champs.montantTTC) - Math.abs(ia[2])) > .021) r.doute = true;   // le texte et l'IA ne disent pas la même chose
          (m.champs || []).forEach((c) => { const v = c && FP2.val(m, c.champ); if (dit(v) && garder.has(c.champ) && !dit(r.champs[c.champ])) r.champs[c.champ] = v; });   // le texte du document l'emporte sur l'IA ; on ne garde que ce que la fenêtre montre
          const im = r.champs.immat, vu = FP.vehiculeDepuisScan ? (FP.vehiculeDepuisScan({ immat: im, vin: r.champs.vin }, vehs()) || {}).veh : FP.vehByImmat(im);
          if (!r.immat && vu) r.immat = vu.immat; else if (!r.immat && !r.inconnue && im) r.inconnue = String(im).toUpperCase();
        }
      } catch (e) { console.warn('[pièce de mail : lecture]', e); r.echec = true; }
    }
    if (r.avoir) ['montantHT', 'montantTVA', 'montantTTC'].forEach((k) => { const n = montant(r.champs[k]); if (n > 0) r.champs[k] = -n; });   // argent rendu : en moins
    return r;
  };

  // ---- Enregistrement et annulation. `traces` = ce qui a été créé ou changé, pour pouvoir revenir exactement en arrière ----
  const REGLAGES = ['assureurs', 'assureurVeh', 'assuranceEcheance', 'assurancePrimes', 'condDocs', 'revisionKmRef', 'kmMajDates', 'vehMasse', 'vehRdvGarage', 'revSuivi', 'taches', 'amendeMontants'];
  const carte = (v) => Array.isArray(v) ? Object.fromEntries(v.map((x, i) => [(x && x.id) || String(i), x])) : (v && typeof v === 'object' ? v : {});
  const photo = () => { const s = FP.settings.get(); return Object.fromEntries(REGLAGES.map((k) => [k, JSON.parse(JSON.stringify(carte(s[k])))])); };
  // La base rend les clés d'un objet dans SON ordre : on compare le contenu, pas le texte.
  const range = (v) => (Array.isArray(v) ? v.map(range) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, range(v[k])])) : v === undefined ? null : v), pareil = (a, b) => JSON.stringify(range(a)) === JSON.stringify(range(b));
  function ecarts(avant) {
    const apres = photo(), out = [];
    REGLAGES.forEach((col) => new Set([...Object.keys(avant[col]), ...Object.keys(apres[col])]).forEach((cle) => { if (!pareil(avant[col][cle], apres[col][cle])) out.push({ col, cle, avant: avant[col][cle] === undefined ? null : avant[col][cle], apres: apres[col][cle] === undefined ? null : apres[col][cle] }); }));
    return out;
  }
  const montant = (v) => (typeof v === 'number' ? v : FP.montantLu(v)), empreinte = async (f) => { try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return ''; } };
  const envoyer = async (envoi) => { if (await envoi === false) throw new Error('la base l’a refusé'); };

  // Déjà enregistré ? { texte, table, id } ou null. Facture et amende : règles communes FP.dupe. Document : même fichier, à l'octet près.
  T.doublon = async (r, cle, marque) => {
    const moi = TYPE_FACTURE[r.type] ? factures().find((f) => f.id === 'FA-' + cle) : r.type === 'avis-amende' ? (FP_DATA.amendes || []).find((a) => a.id === 'AM-' + cle) : null;
    if (moi) return { table: TYPE_FACTURE[r.type] ? 'factures' : 'amendes', id: moi.id, elle: true, texte: 'Cette pièce est déjà enregistrée, le mail n’avait pas été mis à jour' };
    if (TYPE_FACTURE[r.type]) {
      const d = FP.dupe.find('factures', { id: 'FA-' + cle, numeroFacture: r.champs.numero, montantTTC: montant(r.champs.montantTTC), fournisseur: r.champs.fournisseur, date: r.champs.date }, factures());
      return d && { table: 'factures', id: d.id, texte: 'Déjà dans Factures : ' + [d.fournisseur, d.numeroFacture && 'n° ' + d.numeroFacture, FP.euroPrecis(d.montantTTC), d.date && FP.date(d.date)].filter(Boolean).join(', ') };
    }
    if (r.type === 'avis-amende') { const d = FP.dupe.find('amendes', { id: 'AM-' + cle, numeroAvis: r.champs.numeroAvis }, (FP_DATA.amendes || [])); return d && { table: 'amendes', id: d.id, texte: 'Déjà dans Amendes : avis n° ' + d.numeroAvis + (d.prenom ? ', ' + d.prenom : '') }; }
    if (!marque || CONDUCTEUR.includes(r.type)) return null;
    try {
      let q = FP.deLaSociete(FP.supabase.from('documents').select('*')); q = r.veh ? q.eq('vehicule_id', r.veh.id) : q.is('vehicule_id', null);
      const R = await q, d = ((R && R.data) || []).find((x) => x.meta && x.meta.empreinte === marque && !String(x.id).startsWith('GD-' + cle));
      return d ? { table: 'documents', id: d.id, texte: 'Ce fichier est déjà rangé' + (r.veh ? ' dans la fiche ' + r.veh.immat : '') + ' : ' + (d.label || 'document') } : null;
    } catch (e) { return null; }
  };

  // Range UNE pièce. ctx : { r (valeurs), file, url (déjà déposé), cle, mail, piece, contratId, forcer, marque }. Renvoie { texte, traces, url, contratId }.
  T.ranger = async (ctx) => {
    const { r, file, cle } = ctx, traces = [], g = Object.assign({}, r.champs), type = r.type, nomType = FP.docTypes.label(type);
    const doc = CONDUCTEUR.includes(type), dossier = doc ? 'conducteurs' : type === 'avis-amende' ? 'avis' : TYPE_FACTURE[type] ? 'factures' : 'documents';
    const url = ctx.url || await FP.uploadScan(file, dossier); if (!url) throw new Error('le fichier n’a pas pu être déposé');
    const avant = photo();   // après le dépôt (le plus long) : ce qui change ensuite vient de cette pièce
    T.champs(type).forEach(([k, , genre]) => { if (genre === 'euro' || genre === 'nombre') g[k] = dit(g[k]) ? montant(g[k]) : null; });
    g.immat = r.creer || (r.veh ? r.veh.immat : ''); let texte = '', contratId = ctx.contratId;
    const document = async (suffixe, t, label) => {
      const l = { id: 'GD-' + cle + suffixe, vehiculeId: r.veh ? r.veh.id : null, type: t, label, url, driveId: null, meta: { origine: r.veh ? 'vehicule' : 'mail', source: 'mail', empreinte: ctx.marque || '' } };
      try { await envoyer(FP.persist.insert('documents', l)); } catch (e) { FP.persist.oublierRefus([l.id]); throw e; } traces.push({ t: 'ligne', table: 'documents', id: l.id });
    };
    const scan = async (o) => {
      const s = await FP2.save({ type_document: SCAN[type], champs: [], _fileUrl: url }, g, Object.assign({ sansDocument: true, doublonVu: true }, o)); if (!s || s.annule || !s.id) throw new Error('rien n’a été enregistré');
      if (s.existing) { if (Object.keys(s.apres || {}).length) traces.push({ t: 'champs', table: s.table, id: s.id, avant: s.avant, apres: s.apres }); } else traces.push({ t: 'ligne', table: s.table, id: s.id });
      return s;
    };
    try {
      if (TYPE_FACTURE[type]) {
        const v = r.veh, C = ['derniereRevision', 'kmDernierReleve', 'km', 'dateChangementPneus'], v0 = v && Object.fromEntries(C.map((k) => [k, v[k] == null ? null : v[k]]));
        const c = contratId && FP.assureursListe().find((a) => a.id === contratId), note = type === 'note-frais';
        const plus = { type: TYPE_FACTURE[type], fileName: file.name || null, mailPiece: ctx.mail.message_id + ':' + ctx.piece.attachmentId, vehiculeImmat: v ? FP.normImmat(v.immat) : null };
        if (type === 'facture-assurance') plus.description = 'Assurance automobile' + (c && c.police ? ', contrat ' + c.police : r.champs.numeroPolice ? ', contrat ' + r.champs.numeroPolice : '');
        if (note) Object.assign(plus, { source: 'note-frais', categorie: FP.categorieNoteFrais([g.description, g.fournisseur].filter(Boolean).join(' ')) || 'autre', conducteur: r.cond ? FP.conducteurNomUnifie('', r.cond) : null });
        await scan({ id: 'FA-' + cle, champs: plus });
        if (v) { const apres = {}; C.forEach((k) => { if (!pareil(v0[k], v[k])) apres[k] = v[k]; }); if (Object.keys(apres).length) traces.push({ t: 'champs', table: 'vehicules', id: v.id, avant: v0, apres }); }
        texte = (note ? 'Notes de frais' : 'Factures' + (type === 'facture-assurance' ? ', catégorie Assurance' : '')) + (v ? ', ' + v.immat : '');
      } else if (type === 'avis-amende') {
        await scan({ id: 'AM-' + cle, champs: r.cond ? { prenom: FP.conducteurNomUnifie('', r.cond) } : null }); texte = 'Amendes' + (r.veh ? ', ' + r.veh.immat : '');
      } else if (doc) {
        const c = FP.conducteurs.list().find((x) => x.key === r.cond); if (!c) throw new Error('conducteur introuvable');
        const vide = !c.permisUrl; if (type === 'permis') await scan({ conducteur: r.cond });
        if (type !== 'permis' || !vide) {   // le premier permis se range sur la fiche elle-même ; les suivants, et les autres pièces, dans ses documents
          const s = FP.settings.get(), L = ((s.condDocs || {})[r.cond] || []).filter((x) => x.id !== 'DC-' + cle);
          s.condDocs = Object.assign({}, s.condDocs, { [r.cond]: [...L, { id: 'DC-' + cle, type, label: nomType, url, date: g.dateExpirationTitre || null, numero: g.numeroPiece || g.numeroPermis || null, createdAt: new Date().toISOString() }] }); FP.settings.save(s);
        }
        texte = 'Fiche de ' + FP.conducteurs.displayName(c) + ', Documents';
      } else if (CONTRAT.includes(type)) {
        const a = r.sansContrat ? null : FP.assuranceApplyScan(Object.assign({}, g, { contratId: r.contrat || undefined }), r.veh); if (a) contratId = a.id;   // « Aucun contrat » : on n'en crée pas
        if (r.veh && dit(g.prime) && !r.sansContrat) {
          const s = FP.settings.get(), P = s.assurancePrimes = Object.assign({}, s.assurancePrimes), k = Object.keys(P).find((x) => FP.immatEq(x, r.veh.immat)) || r.veh.immat;
          if (!P[k] || Math.abs((Number(P[k].ttc) || 0) - g.prime) > 0.005) { P[k] = Object.assign({}, P[k], { ht: null, ttc: g.prime }); FP.settings.save(s); }
        }
        await document('', TYPE_DOCUMENT[type] || type, nomType);
        if (r.carteVerte) await document('-cv', 'assurance', 'Carte verte (même fichier)');
        texte = r.sansContrat ? (r.veh ? 'Fiche ' + r.veh.immat + ', Documents' : 'Factures, Documents') : 'Contrats, Assurances' + (r.veh ? ' + fiche ' + r.veh.immat : '');
      } else {
        if (type === 'carte-grise' || type === 'controle-technique') { await scan(); if (r.creer) r.veh = FP.vehByImmat(r.creer); }
        if (type === 'releve-km') {
          const v = r.veh, v0 = { km: v.km == null ? null : v.km, kmDernierReleve: v.kmDernierReleve == null ? null : v.kmDernierReleve }, m = FP.applyFactureToVehicule({ vehiculeImmat: v.immat, km: g.km, date: g.date || new Date().toISOString().slice(0, 10), type: 'km' }, vehs());
          if (m && m.patch) traces.push({ t: 'champs', table: 'vehicules', id: v.id, avant: v0, apres: m.patch }); else FP.toast('Le relevé est rangé ; le kilométrage de la fiche, plus élevé, n’a pas été baissé.');
        }
        await document('', TYPE_DOCUMENT[type] || type, nomType); texte = r.veh ? 'Fiche ' + r.veh.immat + ', Documents' : 'Factures, Documents';
      }
    } catch (e) { ecarts(avant).forEach((x) => traces.push(Object.assign({ t: 'reglage' }, x))); await T.annuler(traces); throw Object.assign(e, { url }); }   // rangé à moitié = pas rangé
    ecarts(avant).forEach((x) => traces.push(Object.assign({ t: 'reglage' }, x)));
    traces.forEach((x) => { const l = x.t === 'ligne' && ((FP_DATA[x.table]) || []).find((y) => y.id === x.id); if (l) x.copie = JSON.parse(JSON.stringify(l)); });   // pour savoir, à l'annulation, si quelqu'un y a touché
    return { texte, traces, url, contratId };
  };
  // Une fiche créée ici et complétée depuis, ou à laquelle autre chose est rattaché, ne se supprime pas en silence.
  const egal = (a, b) => { const n = (v) => (v == null || v === '' || v === '—' ? null : typeof v === 'object' ? (Object.keys(v).length ? JSON.stringify(range(v)) : null) : isFinite(v) ? String(Number(v)) : String(v)); return n(a) === n(b); };
  T.touche = async (traces) => {
    for (const x of traces || []) {
      const l = x.t === 'ligne' && x.copie && ((FP_DATA[x.table]) || []).find((y) => y.id === x.id); if (!l) continue;
      const nom = x.table === 'vehicules' ? 'Le véhicule ' + l.immat : x.table === 'amendes' ? 'L’amende' : 'La facture', change = [...new Set([...Object.keys(x.copie), ...Object.keys(l)])].some((k) => !/^(?:societe|groupes|rev)$|creat|updat|delet|cree_|maj_/i.test(k) && (k in x.copie || l[k]) && !egal(x.copie[k], l[k]));
      if (change) return nom + ' a été modifié' + (x.table === 'vehicules' ? '' : 'e') + ' depuis. Pour ne rien perdre, rien n’est annulé : corrige directement sa fiche.';
      if (x.table !== 'vehicules') continue;
      const miens = new Set(traces.map((y) => y.id)), F = factures().filter((f) => !miens.has(f.id) && FP.immatEq(f.vehiculeImmat, l.immat)), D = await FP.deLaSociete(FP.supabase.from('documents').select('id')).eq('vehicule_id', l.id); if (D.error) throw D.error;
      const reste = F.length + (D.data || []).filter((d) => !miens.has(d.id)).length; if (reste) return nom + ' a maintenant ' + reste + ' document' + (reste > 1 ? 's' : '') + ' ou facture' + (reste > 1 ? 's' : '') + ' rattaché' + (reste > 1 ? 's' : '') + '. Annule-les d’abord, ou garde la fiche.';
    }
    return '';
  };
  // Défait dans l'ordre inverse. Une valeur que quelqu'un a changée depuis n'est pas touchée.
  T.annuler = async (traces) => {
    let s = null, gardes = 0; const L = (traces || []).slice().reverse();
    for (const x of L) {
      if (x.t === 'ligne') {
        const liste = window.FP_DATA && FP_DATA[x.table], i = Array.isArray(liste) ? liste.findIndex((l) => l.id === x.id) : -1, ligne = i >= 0 ? liste.splice(i, 1)[0] : null;
        await envoyer(FP.persist.delete(x.table, x.id, ligne || undefined));
      } else if (x.t === 'champs') {
        const cle = x.table === 'conducteurs' ? 'key' : 'id', l = ((window.FP_DATA && FP_DATA[x.table]) || []).find((y) => y[cle] === x.id), p = {};
        Object.keys(x.apres).forEach((k) => { if (l && !pareil(l[k], x.apres[k])) gardes++; else p[k] = x.avant[k] === undefined ? null : x.avant[k]; });
        if (Object.keys(p).length) { if (l) Object.assign(l, p); await envoyer(FP.persist.update(x.table, x.id, p)); }
      } else if (x.t === 'reglage') {
        s = s || FP.settings.get(); const v = s[x.col], liste = Array.isArray(v), m = carte(v);
        if (!pareil(m[x.cle], x.apres)) { if (!pareil(m[x.cle], x.avant)) gardes++; continue; }
        if (x.col === 'assureurs' && x.avant === null && Object.values(s.assureurVeh || {}).includes(x.cle) && !L.some((y) => y.col === 'assureurVeh' && y.apres === x.cle && Object.values(s.assureurVeh).filter((z) => z === x.cle).length < 2)) continue;   // contrat repris par un autre véhicule
        if (liste) s[x.col] = x.avant === null ? v.filter((y, i) => ((y && y.id) || String(i)) !== x.cle) : v.map((y, i) => (((y && y.id) || String(i)) === x.cle ? x.avant : y));
        else { s[x.col] = Object.assign({}, v); if (x.avant === null) delete s[x.col][x.cle]; else s[x.col][x.cle] = x.avant; }
      }
    }
    if (s) FP.settings.save(s); return gardes;   // valeurs changées depuis par quelqu'un : laissées telles quelles
  };

  // ====================== LA FENÊTRE ======================
  const LANGUE = { fr: 'français', de: 'allemand', en: 'anglais', es: 'espagnol', it: 'italien' };
  const lib = (s) => String(s || '').charAt(0).toLowerCase() + String(s || '').slice(1), pagesTxt = (L) => (L.length > 1 ? 'pages ' + L[0] + ' à ' + L[L.length - 1] : 'page ' + L[0]);
  // « 6 pages en allemand. Lu : contrat d'assurance (pages 1 à 4) et carte verte (pages 5 et 6), plaque ZZ-AB-123. »
  T.phrase = (l) => {
    if (!l) return ''; const t = (k) => '<b>' + esc(k === 'attestation-assurance' ? 'carte verte' : lib(FP.docTypes.label(k)) || 'document') + '</b>', S = l.sections || [];
    const quoi = S.length > 1 ? S.map((s) => t(s.type) + ' (' + pagesTxt(s.pages) + ')').join(' et ') : FP.docTypes.label(l.type) ? t(l.type) : '';
    const tete = l.pages ? l.pages + ' page' + (l.pages > 1 ? 's' : '') + (LANGUE[l.langue] && l.langue !== 'fr' ? ' en ' + LANGUE[l.langue] : '') + '. ' : LANGUE[l.langue] && l.langue !== 'fr' ? 'En ' + LANGUE[l.langue] + '. ' : '';
    const detail = [(l.champs || {}).montantTTC != null && !/^(contrat|avenant|attestation)/.test(l.type || '') && 'total <b>' + esc(FP.euroPrecis(montant(l.champs.montantTTC))) + '</b>', l.immat && 'plaque <b>' + esc(l.immat) + '</b>'].filter(Boolean).join(', ');
    return tete + (l.avoir ? '<b>Avoir</b> (argent rendu, compté en moins). ' : '') + (quoi ? 'Lu : ' + quoi + (detail ? ', ' + detail : '') + '.' : (l.echec ? 'La lecture automatique n’a pas abouti. ' : 'Document non reconnu. ') + '<b>À toi de choisir le type.</b>' + (detail ? ' Lu : ' + detail + '.' : ''))
      + (l.echec && quoi ? ' <span class="gpj-att">Certaines valeurs n’ont pas pu être lues : complète-les, ou relance la lecture.</span>' : '') + (l.inconnue ? ' <span class="gpj-att">La plaque ' + esc(l.inconnue) + ' n’est pas dans ta flotte : choisis le véhicule.</span>' : '') + (l.autres && l.autres.length ? ' Autres véhicules cités : ' + esc(l.autres.join(', ')) + '.' : '');
  };
  let S = null;   // la fenêtre ouverte (une seule à la fois)
  // Un rangement à la fois, dans l'ordre des clics : deux pièces qui se rangent ensemble mélangeraient ce que chacune a changé.
  let tour = Promise.resolve(), enCours = 0; const chacunSonTour = (fn) => { enCours++; const r = tour.then(fn); tour = r.catch(() => {}).then(() => { enCours--; }); return r; };
  window.addEventListener('beforeunload', (e) => { if (enCours) e.preventDefault(); });
  const valeurs = (i, moi) => T.valeurs((moi || S).P[i], (moi || S).it, (moi || S).P), attendues = () => FP.mailPieces.utiles(S.P), aFaire = () => FP.mailPieces.aTraiter(S.P).map((p) => S.P.indexOf(p));

  T.ouvrir = async (host, it) => {
    if (S) S.fermer(); if (!FP.mailPieces.utiles(it.pieces).length) return;
    style();
    const ov = document.createElement('div'); ov.className = 'gpj'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'gpj-titre');
    const moi = S = { it, host, ov, P: (it.pieces || []).map((p) => Object.assign({}, p, { choix: p.choix && JSON.parse(JSON.stringify(p.choix)) })), etat: {}, menus: {}, minuteries: {} };
    ov.innerHTML = '<div class="gpj-fen"><div class="gpj-tete"><div><h2 id="gpj-titre">Traiter les pièces jointes</h2><div class="gpj-sous">' + esc(A().texte(it.objet || '(sans objet)')) + (it.from_email ? ', de ' + esc(it.from_email) : '') + '</div></div><span class="gpj-soc">Société : ' + esc(FP.activeSociete()) + '</span><button type="button" class="gpj-x" aria-label="Fermer">✕</button></div>'
      + '<div class="gpj-corps">' + S.P.map((p, i) => (attendues().includes(p) ? '<section class="gpj-piece" data-i="' + i + '" aria-label="' + esc(p.filename || 'pièce') + '"></section>' : '')).join('') + '</div><div class="gpj-pied"></div></div>';
    document.body.appendChild(ov);
    S.fermer = () => { Object.keys(moi.minuteries).forEach((i) => garderChoix(moi, +i, true)); Object.values(moi.menus).flat().forEach((m) => m.remove()); ov.remove(); if (S === moi) S = null; if (moi.maj && document.contains(host)) A().paint(host); A().updateTabBadge(); };
    ov.addEventListener('click', (e) => { if (e.target === ov) moi.fermer(); }); ov.querySelector('.gpj-x').addEventListener('click', moi.fermer);
    S.P.forEach((p, i) => attendues().includes(p) && peindre(i)); pied(); ov.querySelector('.gpj-x').focus();
    await Promise.all(aFaire().map((i) => preparer(moi, i)));
  };
  // Charge la pièce et la lit, une seule fois (la lecture est gardée avec le mail).
  async function preparer(moi, i) {
    const p = moi.P[i], e = moi.etat[i] = moi.etat[i] || {}; if (p.analysable === false) { e.illisible = true; if (S === moi) peindre(i); return; }
    const aLire = !p.lecture || p.lecture.echec, n = e.n = (e.n || 0) + 1; e.erreur = ''; e.lit = aLire; if (S === moi) peindre(i);
    try {
      const f = await charger(moi, i); vignette(moi, i, f); e.marque = await empreinte(f);
      if (aLire) { const t = (p.choix || {}).type, lu = await T.lire(f, dit(t) && t !== '?' && SCAN[t] ? t : ''); if (e.n !== n) return; p.lecture = lu; if (!p.lecture.echec) FP.mailPieces.modifier(moi.it.id, (L) => L.map((x) => (x.attachmentId === p.attachmentId && !x.etat ? Object.assign(x, { lecture: p.lecture }) : x))).catch(() => {}); reporter(moi, i); }
    } catch (x) { e.erreur = 'Pièce jointe indisponible : ' + (x.message || x); }
    if (e.n !== n) return; if (S === moi) await verifierDoublon(moi, i); if (e.n !== n) return; e.lit = false; if (S !== moi) return;   // « prête » seulement quand tout est vérifié : sinon la carte se redessine sous la main
    repeindre(i); S.P.forEach((q, j) => { if (j !== i && !q.etat && CONTRAT.includes(valeurs(j).type)) repeindre(j); }); pied();
  }
  async function charger(moi, i) {
    const e = moi.etat[i] = moi.etat[i] || {}, p = moi.P[i]; if (e.file) return e.file;
    const mime = p.mimeType || A().mimeFromName(p.filename), r = await FP.supabase.functions.invoke('gmail-read', { body: { action: 'attachment', messageId: moi.it.message_id, attachmentId: p.attachmentId, societe: FP.activeSociete(), mimeType: mime } });
    const d = r && r.data; if (!d || !d.ok || !d.dataB64) throw new Error((d && d.error) || (r && r.error && r.error.message) || 'réessaie');
    return (e.file = new File([Uint8Array.from(atob(d.dataB64), (c) => c.charCodeAt(0))], p.filename || 'document', { type: d.mimeType || mime || 'application/pdf' }));
  }
  async function vignette(moi, i, f) {
    try {
      const c = document.createElement('canvas'), x = c.getContext('2d'); let w, h, dessin;
      if (/^image\//.test(f.type)) { const b = await createImageBitmap(f); w = b.width; h = b.height; dessin = () => x.drawImage(b, 0, 0, c.width, c.height); }
      else { await FP.ocr.loadScript(FP.ocr.PDFJS_CDN); window.pdfjsLib.GlobalWorkerOptions.workerSrc = FP.ocr.PDFJS_WORKER; const pdf = await window.pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise, pg = await pdf.getPage(1), v = pg.getViewport({ scale: 1 }); w = v.width; h = v.height; dessin = () => pg.render({ canvasContext: x, viewport: pg.getViewport({ scale: c.width / v.width }) }).promise; }
      c.width = 88; c.height = Math.round(88 * h / w); await dessin(); moi.etat[i].vignette = c.toDataURL('image/jpeg', .7); const im = moi.ov.querySelector('[data-i="' + i + '"] .gpj-vign'); if (im) im.style.backgroundImage = 'url(' + moi.etat[i].vignette + ')';
    } catch (e) {}
  }
  const verifierDoublon = async (moi, i) => { const r = T.valeurs(moi.P[i], moi.it, moi.P), e = moi.etat[i]; e.doublon = r.type && !e.fait && !T.parcours(r.type, moi.it) ? await T.doublon(r, cle(moi, i), e.marque) : null; };
  const cle = (moi, i) => String(moi.it.message_id || moi.it.id) + '-' + i;
  // La liste derrière la fenêtre affiche la même chose.
  const reporter = (moi, i) => { moi.maj = true; if (moi.it.pieces) moi.it.pieces[i] = Object.assign({}, moi.P[i]); };
  // Le choix est gardé avec le mail une demi-seconde après la dernière frappe (et tout de suite à la fermeture).
  function garderChoix(moi, i, tout) {
    clearTimeout(moi.minuteries[i]); const p = moi.P[i], ecrire = () => { delete moi.minuteries[i]; reporter(moi, i); FP.mailPieces.modifier(moi.it.id, (L) => L.map((x) => (x.attachmentId === p.attachmentId && !x.etat ? Object.assign(x, { choix: p.choix }) : x))).catch(() => FP.notifyError('Ton choix n’a pas pu être gardé. Vérifie ta connexion.')); };
    if (tout) ecrire(); else moi.minuteries[i] = setTimeout(ecrire, 500);
  }

  const champ = (id, l, dedans, note, moi) => '<div class="gpj-ch' + (moi ? ' moi' : '') + '"><label for="' + id + '">' + esc(l) + '</label>' + dedans + (note ? '<small>' + esc(note) + '</small>' : '') + '</div>';
  const options = (L, v) => L.map(([k, t]) => '<option value="' + esc(k) + '"' + (String(k) === String(v || '') ? ' selected' : '') + '>' + esc(t) + '</option>').join('');
  const nomVeh = (v) => [v.immat, [v.marque, v.modele].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  // Le bas d'une carte (avertissements, destination, boutons) : mis à jour SANS rien recréer, pour ne jamais voler le curseur ni un clic.
  function bas(i) {
    const p = S.P[i], e = S.etat[i] || {}, el = S.ov.querySelector('.gpj-piece[data-i="' + i + '"]'); if (!el || p.etat || !el.querySelector('.gpj-va')) return;
    el.querySelectorAll('.gpj-gr,.gpj-ignorer,.gpj-meme').forEach((x) => { x.inert = !!(e.occupe || e.fait); x.style.opacity = x.inert ? '.55' : ''; });   // en cours : plus rien ne bouge, ce qui part est ce qu'on voit
    const r = valeurs(i), P = r.type && T.parcours(r.type, S.it), manque = T.manque(r), faux = !P && T.incoherence(r, S.it), d = !P && e.doublon, q = (c) => el.querySelector(c), mettre = (c, t) => { const x = q(c); x.style.display = t ? '' : 'none'; if (x.textContent !== (t || '')) x.innerHTML = '<b>' + esc(t || '') + '</b>'; };
    const ferme = P && p.analysable === false && P.ecran !== 'Sinistres' ? 'Ce format ne s’ouvre pas dans ' + P.ecran + '. Enregistre le document en PDF, ou choisis un autre type.' : '', pasPret = ferme || (manque && !(P && P.faire === 'presta' && e.presta) ? manque : '');
    mettre('.gpj-faux', faux); mettre('.gpj-deja', d ? d.texte + '.' : '');
    if (d && d.table === 'factures') q('.gpj-deja').insertAdjacentHTML('beforeend', ' <a href="' + FP._pagePrefix() + 'factures.html?facture=' + encodeURIComponent(d.id) + '" target="_blank" rel="noopener" style="text-decoration:underline;color:inherit">Voir la facture ↗</a>');
    q('.gpj-va').classList.toggle('att', !!pasPret); q('.gpj-va').innerHTML = pasPret ? esc(pasPret) : '<b>Ira dans :</b> ' + esc(T.destination(r, S.it));
    q('.gpj-meme').style.display = d ? '' : 'none'; const ok = q('.gpj-ok'), t = e.occupe ? 'Enregistrement…' : P ? 'Continuer dans ' + P.ecran : (d && !d.elle) || faux ? 'Enregistrer quand même' : 'Enregistrer cette pièce'; ok.disabled = !!(pasPret || e.lit || e.occupe || (d && d.elle)); if (ok.textContent !== t) ok.textContent = t;
    const cs = q('select[data-c="contrat"]'); if (cs && document.activeElement !== cs && cs.value !== r.contrat) cs.value = r.contrat;
  }
  // Une carte où l'on est en train d'écrire n'est pas redessinée : seul le bas change, le reste attend qu'on en sorte.
  const ecrit = (el) => { const a = document.activeElement; return !!a && el.contains(a) && /^(?:INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.type !== 'checkbox'; };
  function repeindre(i) {
    const el = S.ov.querySelector('.gpj-piece[data-i="' + i + '"]'); if (!el) return; if (S.P[i].etat || !ecrit(el)) return peindre(i); bas(i); if (el.dataset.attend) return; el.dataset.attend = '1';
    const moi = S, voir = () => setTimeout(() => { if (S !== moi || !document.contains(el)) return el.removeEventListener('focusout', voir); if (ecrit(el)) return; el.removeEventListener('focusout', voir); delete el.dataset.attend; peindre(i); }, 250); el.addEventListener('focusout', voir);
  }
  function peindre(i) {
    const p = S.P[i], e = S.etat[i] = S.etat[i] || {}, el = S.ov.querySelector('.gpj-piece[data-i="' + i + '"]'); if (!el) return;
    (S.menus[i] || []).forEach((m) => m.remove()); S.menus[i] = [];
    const actif = el.contains(document.activeElement) && document.activeElement.dataset.c, ou = actif && [document.activeElement.selectionStart, document.activeElement.selectionEnd];
    const vign = '<div class="gpj-vign"' + (e.vignette ? ' style="background-image:url(' + e.vignette + ')"' : '') + '></div>', nom = '<div class="gpj-nom">' + esc(p.filename || 'pièce jointe') + '</div>';
    el.classList.toggle('fait', !!p.etat);
    if (p.etat) {
      const R = p.resultat || {};
      el.innerHTML = '<div class="gpj-pt">' + vign + '<div class="gpj-txt">' + nom + '<div class="gpj-lu">' + (p.etat === 'fait' ? '✓ ' + esc(R.texte ? 'Rangée : ' + R.texte : 'Enregistrée') : 'Ignorée : rien n’a été enregistré.') + '</div></div>' + '<button type="button" class="btn btn-outline gpj-annuler">' + (R.traces ? 'Annuler' : 'Reprendre') + '</button>' + '</div>';
      const b = el.querySelector('.gpj-annuler'); if (b) b.addEventListener('click', () => annuler(i, b)); return;
    }
    const r = valeurs(i), l = p.lecture || {}, id = (k) => 'gpj-' + i + '-' + k, P = r.type && T.parcours(r.type, S.it), fam = r.type ? FP.docTypes.get(r.type).family : (p.choix || {}).famille || '', C = p.choix || {};
    let ch = champ(id('fam'), 'Rubrique', '<select id="' + id('fam') + '" class="gpj-v" data-c="fam">' + options([['', 'Choisir une rubrique'], ...FP.DOC_TYPES.map((f) => [f.f, f.ic + ' ' + f.label])], fam) + '</select>')
      + champ(id('type'), 'Type de document', '<select id="' + id('type') + '" class="gpj-type" data-c="type">' + FP.docTypes.optionsHtml(r.type, !r.type && fam ? [fam] : null) + '</select>', r.typeChoisi ? 'Choisi par toi : ne sera plus modifié' : r.type && !r.typeSur ? 'À vérifier : la lecture n’est pas certaine' : '', r.typeChoisi);
    if (r.type && !CONDUCTEUR.includes(r.type)) {
      const V = vehs().slice().sort((a, b) => (FP.estVendu(a) ? 1 : 0) - (FP.estVendu(b) ? 1 : 0) || String(a.immat).localeCompare(String(b.immat)));
      ch += champ(id('veh'), 'Véhicule', '<select id="' + id('veh') + '" class="gpj-v" data-c="immat">' + options([['', VEHICULE_REQUIS.includes(r.type) ? 'Choisir un véhicule' : 'Aucun véhicule'], ...(r.type === 'carte-grise' && l.inconnue ? [['creer', '➕ Créer le véhicule ' + l.inconnue]] : []), ...V.map((v) => [v.immat, nomVeh(v) + (FP.estVendu(v) ? ' (vendu)' : '')])], r.creer ? 'creer' : r.veh ? r.veh.immat : '') + '</select>',
        r.vehChoisi ? 'Choisi par toi' : r.vehDuMail ? 'Cité dans le mail, pas dans le document : à vérifier' : r.veh ? 'Trouvé dans le document' : l.inconnue ? 'Plaque lue, absente de la flotte : ' + l.inconnue : '', r.vehChoisi);
    }
    if (AVEC_CONDUCTEUR.includes(r.type)) { const c = r.cond && FP.conducteurs.list().find((x) => x.key === r.cond); ch += champ(id('cond'), 'Conducteur', '<input id="' + id('cond') + '" class="gpj-v" data-c="cond" type="text" placeholder="Choisir ou créer" value="' + esc(c ? FP.conducteurs.displayName(c) : r.condTexte) + '">', CONDUCTEUR.includes(r.type) && !c ? 'À choisir : le nom n’est jamais deviné' : !c && !r.condTexte && r.type === 'avis-amende' && r.veh && r.veh.chauffeur ? 'Laissé vide : ' + r.veh.chauffeur + ', conducteur de ce véhicule' : ''); }
    if (CONTRAT.includes(r.type)) {
      const freres = S.P.map((q, j) => [j, q]).filter(([j, q]) => j !== i && q.etat !== 'ignore' && ['contrat-assurance', 'avenant-assurance', 'avis-echeance-prime'].includes(T.valeurs(q, S.it, S.P).type));
      const L = [['', 'Aucun contrat'], ...(r.type === 'facture-assurance' ? freres.map(([j, q]) => ['piece:' + j, 'Celui de la pièce ' + (q.filename || j + 1)]) : [['nouveau', '➕ Nouveau contrat']]), ...FP.assureursListe().map((a) => [a.id, [a.police, a.nom].filter(Boolean).join(', ')])];
      ch += champ(id('contrat'), 'Contrat concerné', '<select id="' + id('contrat') + '" class="gpj-v" data-c="contrat">' + options(L, r.contrat) + '</select>', C.contrat !== undefined ? 'Choisi par toi' : r.contrat && r.contrat !== 'nouveau' && !r.contrat.startsWith('piece:') ? r.contratNote : '');
    }
    if (P && P.ecran === 'Sinistres') {
      const D = FP.sinistresDossiers(factures()).filter((d) => !r.veh || FP.immatEq(d.immat, r.veh.immat)), seul = D.length === 1 && r.veh ? D[0].key : '', du = (k) => (D.some((d) => d.key === k) ? k : ''), v = C.dossier !== undefined ? du(C.dossier) : du((S.it.dossier_ref || {}).sinistreKey) || seul; e.dossier = v;   // jamais le dossier d'un autre véhicule que celui choisi
      ch += champ(id('dossier'), 'Dossier sinistre', '<select id="' + id('dossier') + '" class="gpj-v" data-c="dossier">' + options([['', 'À choisir dans Sinistres'], ...D.map((d) => [d.key, [d.immat, d.date && FP.date(d.date), String((d.rep || {}).description || '').slice(0, 40)].filter(Boolean).join(', ')])], v) + '</select>', !r.dossier && seul ? 'Seul dossier de ce véhicule' : '');
    }
    if (P && P.faire === 'presta') { const L = FP.prestatairesImportables(), a = A().prestataireDeFacture(S.it); e.presta = r.presta || (a && a.id) || ''; ch += champ(id('presta'), 'Prestataire', '<select id="' + id('presta') + '" class="gpj-v" data-c="presta">' + options([['', 'Choisir un prestataire'], ...L.map((x) => [x.id, x.nom])], e.presta) + '</select>', e.presta ? '' : FP.canManageSociete() ? 'Pas dans la liste ? Ajoute-le ou réactive-le dans Contrôle, Cartes & badges.' : 'Pas dans la liste ? Demande à ton administrateur de l’ajouter.'); }
    if (!P) T.champs(r.type).forEach(([k, t, g]) => {
      const v = r.champs[k], prime = k === 'prime' && r.veh ? FP.primeVeh(r.veh) : 0; if (r.sansContrat || (['prime', 'dateDebut', 'dateFin'].includes(k) && CONTRAT.includes(r.type) && !r.veh)) return;   // ces valeurs appartiennent au véhicule : sans lui, rien ne les garderait
      ch += champ(id(k), t, '<input id="' + id(k) + '" class="gpj-v" data-c="ch" data-k="' + k + '" type="' + (g === 'date' ? 'date' : 'text') + '"' + (g === 'euro' || g === 'nombre' ? ' inputmode="decimal"' : '') + ' value="' + esc(g === 'euro' && typeof v === 'number' ? v.toFixed(2).replace('.', ',') : v == null ? '' : v) + '">', prime > 0 && Math.abs(prime - (montant(v) || 0)) > .005 && dit(v) ? 'Remplacera ' + FP.euroPrecis(prime) : k === 'prime' && !dit(v) && l.doute ? 'Pas trouvée avec certitude (montant hors taxes, mensuel, ou plusieurs montants)' : '');
    });
    if (CONTRAT.includes(r.type) && !['attestation-assurance', 'facture-assurance'].includes(r.type)) ch += '<label class="gpj-case"><input type="checkbox" data-c="carteVerte"' + (r.carteVerte ? ' checked' : '') + '> Ce fichier contient aussi la carte verte</label>';
    el.innerHTML = '<div class="gpj-pt">' + vign + '<div class="gpj-txt">' + nom + '<div class="gpj-lu">' + (e.lit ? '<span class="gpj-lit">Lecture du document…</span>' : e.erreur ? '<span class="gpj-att">' + esc(e.erreur) + '</span>' : e.illisible ? 'Ce format ne se lit pas automatiquement. <b>À toi de choisir le type.</b>' : T.phrase(p.lecture)) + '</div></div>' + (l.echec && !e.lit ? '<button type="button" class="btn btn-outline gpj-relire">↻ Relire</button>' : '') + '<button type="button" class="btn btn-outline gpj-ouvrir">👁 Ouvrir</button></div>'
      + '<div class="gpj-gr">' + ch + '</div><div class="gpj-ira att gpj-faux"></div><div class="gpj-ira att gpj-deja"></div><div class="gpj-ira gpj-va"></div>'
      + '<div class="gpj-pp"><button type="button" class="btn btn-outline gpj-ignorer">Ignorer cette pièce</button><button type="button" class="btn btn-outline gpj-meme">C’est la même : ne rien créer</button><button type="button" class="btn btn-dark gpj-ok"></button></div>'; bas(i);
    // ---- branchements ----
    const avantMenus = new Set(document.body.children), change = (k, v, relire) => { p.choix = Object.assign({}, p.choix, { [k]: v }, k === 'cond' ? { condTexte: '' } : {}); garderChoix(S, i); if (relire) return relireSelonType(S, i); const moi = S; verifierDoublon(moi, i).then(() => { if (S === moi) { peindre(i); freresAssurance(i); pied(); } }); };
    const fs = el.querySelector('[data-c="fam"]'); fs.addEventListener('change', () => { const L = fs.value ? FP.DOC_TYPES.find((f) => f.f === fs.value).types : []; p.choix = Object.assign({}, p.choix, { famille: fs.value, type: L.length === 1 ? L[0].k : '?' }); garderChoix(S, i); if (L.length === 1) relireSelonType(S, i); else { peindre(i); pied(); } });
    const ts = el.querySelector('[data-c="type"]'); FP.docTypePicker(ts); ts.addEventListener('change', () => { if (ts.value) change('type', ts.value, true); });
    const vs = el.querySelector('[data-c="immat"]'); if (vs) { FP.searchSelect(vs, { placeholder: 'Chercher un véhicule' }); vs.addEventListener('change', () => change('immat', vs.value)); }
    const cs = el.querySelector('[data-c="cond"]'); if (cs) { FP.conducteurPicker(cs, { onPick: (c) => change('cond', c.key) }); 
      // Le texte affiché et la personne choisie disent toujours la même chose, à chaque frappe : un nom reconnu est pris tout de suite,
      // un nom inconnu attend qu'on le crée ou qu'on le choisisse.
      cs.addEventListener('input', () => { const v = cs.value.trim(), n = FP.normNomComplet(v), c = v ? FP.conducteurs.list().filter((x) => [x.name, [x.prenom, x.nom].filter(Boolean).join(' '), FP.conducteurs.displayName(x)].some((y) => FP.normNomComplet(y) === n)) : [], seul = c.length === 1 ? c[0] : null; p.choix = Object.assign({}, p.choix, { cond: seul ? seul.key : '', condTexte: seul ? '' : v }); garderChoix(S, i); bas(i); pied(); }); }
    ['contrat', 'dossier', 'presta'].forEach((k) => { const s = el.querySelector('[data-c="' + k + '"]'); if (s) s.addEventListener('change', () => change(k, s.value)); });
    const cv = el.querySelector('[data-c="carteVerte"]'); if (cv) cv.addEventListener('change', () => change('carteVerte', cv.checked));
    el.querySelectorAll('[data-c="ch"]').forEach((x) => { const k = x.dataset.k; x.addEventListener('input', () => { p.choix = Object.assign({}, p.choix, { champs: Object.assign({}, (p.choix || {}).champs, { [k]: x.value }) }); garderChoix(S, i); bas(i); }); x.addEventListener('change', () => { const moi = S; verifierDoublon(moi, i).then(() => { if (S === moi) { bas(i); freresAssurance(i); pied(); } }); }); });
    S.menus[i] = [...document.body.children].filter((x) => !avantMenus.has(x) && /fp-(jsmenu|dtp-menu)/.test(x.className));
    const re = el.querySelector('.gpj-relire'); if (re) re.addEventListener('click', () => preparer(S, i));
    el.querySelector('.gpj-ouvrir').addEventListener('click', () => ouvrirFichier(i));
    el.querySelector('.gpj-ignorer').addEventListener('click', () => conclure(S, i, { etat: 'ignore', resultat: { le: new Date().toISOString() } }));
    const me = el.querySelector('.gpj-meme'); if (me) me.addEventListener('click', () => conclure(S, i, { etat: 'fait', resultat: { le: new Date().toISOString(), texte: 'déjà enregistrée, rien de créé', traces: [] } }).then((ok) => ok && fini()));
    el.querySelector('.gpj-ok').addEventListener('click', async () => { const moi = S; if (P) continuer(i, P); else if (await enregistrer(moi, i) && S === moi) fini(); });
    if (actif) { const x = [...el.querySelectorAll('[data-c]')].find((y) => y.dataset.c === actif && y.id === id(y.dataset.k || actif === 'immat' && 'veh' || actif)); if (x && x.type !== 'hidden' && x.offsetParent) { x.focus(); try { x.setSelectionRange(ou[0], ou[1]); } catch (z) {} } }
  }
  const freresAssurance = (i) => S.P.forEach((q, j) => { if (j !== i && !q.etat && valeurs(j).type === 'facture-assurance') repeindre(j); });
  // Nouveau type choisi à la main : on relit le document pour CE type si rien n'y répond encore (le choix, lui, ne bouge pas).
  async function relireSelonType(moi, i) {
    const p = moi.P[i], e = moi.etat[i], t = p.choix.type, C = T.champs(t), l = p.lecture || {}, n = e.n = (e.n || 0) + 1; if (!p.lecture && !e.file) return preparer(moi, i);
    if (SCAN[t] && e.file && l.relu !== t && C.filter(([k]) => dit((l.champs || {})[k])).length < Math.min(2, C.length)) {
      e.lit = true; peindre(i); pied(); const lu = await T.lire(e.file, t); if (e.n !== n) return;   // un choix plus récent a pris la main
      p.lecture = Object.assign({}, l, { champs: Object.assign({}, lu.champs, l.champs), immat: l.immat || lu.immat, inconnue: l.inconnue || lu.inconnue, relu: t }); reporter(moi, i);
      FP.mailPieces.modifier(moi.it.id, (L) => L.map((x) => (x.attachmentId === p.attachmentId && !x.etat ? Object.assign(x, { lecture: p.lecture }) : x))).catch(() => {});
    }
    await verifierDoublon(moi, i); if (e.n !== n) return; e.lit = false; if (S !== moi) return; peindre(i); freresAssurance(i); pied();
  }
  async function ouvrirFichier(i) {
    const p = S.P[i]; if (p.analysable === false) return A().openPdf(S.it, i);
    const ov = FP.docReview.openOverlay(null, { label: '📄 ' + (p.filename || 'document'), title: p.filename, filename: p.filename, showName: false });
    try { ov.setFile(await charger(S, i)); } catch (e) { ov.setError('Impossible d’ouvrir le document : ' + (e.message || e)); }
  }
  // Pièces prêtes à partir ensemble : type sûr ou choisi, véhicule sûr, rien ne manque, pas de doublon, pas d'autre écran.
  const prete = (i, moi) => { moi = moi || S; const r = valeurs(i, moi), e = moi.etat[i] || {}; return r.typeSur && !r.vehDuMail && !r.contratSuppose && !(TYPE_FACTURE[r.type] && !dit(r.champs.fournisseur)) && !(r.type === 'attestation-assurance' && !dit(r.champs.dateFin)) && !T.manque(r) && !T.incoherence(r, moi.it) && !e.doublon && !e.lit && !e.erreur && !e.occupe && !T.parcours(r.type, moi.it); };
  // Le pied est mis à jour sans recréer ses boutons : un clic fait juste après une saisie doit compter.
  function pied() {
    const el = S.ov.querySelector('.gpj-pied'), moi = S;
    if (!el.firstChild) {
      el.innerHTML = '<div class="gpj-sous"></div><button type="button" class="btn btn-outline gpj-fermer">Fermer</button><button type="button" class="btn btn-primary gpj-tout"></button>'; el.querySelector('.gpj-fermer').addEventListener('click', moi.fermer);
      el.querySelector('.gpj-tout').addEventListener('click', async () => {
        if (moi.groupe) return; moi.groupe = true; pied(); const o = (i) => (valeurs(i, moi).type === 'facture-assurance' ? 1 : 0);   // le contrat d'abord : sa facture s'y rattache
        for (const i of aFaire().filter((k) => prete(k)).sort((x, y) => o(x) - o(y))) await enregistrer(moi, i, true); moi.groupe = false; if (S === moi) { pied(); fini(); }
      });
    }
    const F = aFaire(), n = F.filter((i) => prete(i)).length, total = attendues().length, faits = total - F.length, sous = el.querySelector('.gpj-sous'), b = el.querySelector('.gpj-tout');
    sous.textContent = faits ? faits + ' pièce' + (faits > 1 ? 's' : '') + ' sur ' + total + ' traitée' + (faits > 1 ? 's' : '') + '. Le mail reste dans « À vérifier » jusqu’à la dernière.' : 'Rien n’est enregistré avant ton clic.';
    b.style.display = n > 1 || moi.groupe ? '' : 'none'; b.disabled = !!moi.groupe; const t = moi.groupe ? 'Enregistrement…' : 'Enregistrer les ' + n + ' pièces'; if (b.textContent !== t) b.textContent = t;
  }
  // `moi` = la fenêtre d'où vient le clic. Elle peut être fermée, ou une autre ouverte sur un autre mail, avant la fin : on ne relit jamais S.
  async function enregistrer(moi, i, groupe) {
    if (groupe && !prete(i, moi)) return false;   // modifiée pendant que les autres partaient : elle attend un clic à elle
    const p = moi.P[i], e = moi.etat[i], vue = () => { if (S === moi) { peindre(i); pied(); } }; if (e.occupe || p.etat) return false;
    e.occupe = true; clearTimeout(moi.minuteries[i]); delete moi.minuteries[i]; vue();
    return chacunSonTour(async () => {
      try {
        if (p.etat || await ailleurs(moi, i)) { e.occupe = false; vue(); return false; }
        const non = T.manque(valeurs(i, moi)); if (non) throw new Error(non.replace(/\.$/, '').toLowerCase());
        // La même facture peut être jointe deux fois au même mail : le doublon se revérifie au moment d'enregistrer, et se montre.
        if (!e.doublon) { await verifierDoublon(moi, i); if (e.doublon) { e.occupe = false; vue(); if (S !== moi) FP.notifyError('« ' + (p.filename || 'La pièce') + ' » n’a pas été enregistrée : ' + e.doublon.texte + '.'); return false; } }
        const r = valeurs(i, moi), m = /^piece:(\d+)$/.exec(r.contrat || ''), contratId = m ? ((moi.P[m[1]].resultat || {}).contratId || '') : r.contrat && r.contrat !== 'nouveau' ? r.contrat : '';
        if (m && !contratId) throw new Error('enregistre d’abord le contrat (pièce ' + (moi.P[m[1]].filename || +m[1] + 1) + '), ou choisis-en un autre');
        // Rangée au coup d'avant, mais le mail n'avait pas pu être noté : on ne refait que la note, avec de quoi annuler.
        const fait = e.fait || await T.ranger({ r, file: await charger(moi, i), url: p.url, cle: cle(moi, i), mail: moi.it, piece: p, contratId, marque: e.marque }); p.url = fait.url; e.fait = fait;
        const ok = await conclure(moi, i, { etat: 'fait', url: fait.url, choix: p.choix, resultat: { le: new Date().toISOString(), texte: fait.texte, traces: fait.traces, contratId: fait.contratId || null } }); if (ok) delete e.fait; e.occupe = false; if (!ok) vue(); return ok;
      } catch (x) { if (x.url) p.url = x.url; e.occupe = false; vue(); FP.notifyError('« ' + (p.filename || 'La pièce') + ' » n’a pas été enregistrée : ' + (x.message || x) + '.'); return false; }
    });
  }
  // Un collègue, ou un autre onglet, a déjà traité cette pièce : on le montre et on n'écrit rien.
  async function ailleurs(moi, i) {
    const p = moi.P[i], x = (await FP.mailPieces.lire(moi.it.id)).find((y) => y.attachmentId === p.attachmentId); if (!x || !x.etat || p.etat) return false;
    Object.assign(p, { etat: x.etat, resultat: x.resultat }); reporter(moi, i); FP.toast('« ' + (p.filename || 'Cette pièce') + ' » a déjà été traitée depuis un autre écran.'); return true;
  }
  // Note l'avancement dans le mail. Le statut (« à vérifier » / traité) en découle.
  async function conclure(moi, i, quoi) {
    const p = moi.P[i], vue = () => { if (S === moi) { peindre(i); freresAssurance(i); pied(); } };
    if (quoi.etat === 'ignore' && (moi.etat[i] || {}).occupe) return false;
    try {
      if (quoi.etat === 'ignore' && await ailleurs(moi, i)) { vue(); return false; }
      const { statut } = await FP.mailPieces.modifier(moi.it.id, (L) => L.map((x) => { if (x.attachmentId === p.attachmentId) { if (x.etat && quoi.etat) throw new Error('déjà traitée depuis un autre écran'); Object.assign(x, quoi); if (!x.etat) { delete x.etat; delete x.resultat; } } return x; }), true);
      Object.assign(p, quoi); if (!p.etat) { delete p.etat; delete p.resultat; } moi.it.statut = statut; reporter(moi, i); vue(); if (S === moi && quoi.etat === 'ignore') fini();
      if (!S && document.contains(moi.host) && moi.host.querySelector('.gav-go,.gav-empty')) { A().paint(moi.host); A().updateTabBadge(); }   // fenêtre fermée entre-temps : la liste, elle, se met à jour
      return true;
    } catch (x) { FP.notifyError(quoi.etat === 'fait' ? 'La pièce est rangée, mais le mail n’a pas pu être mis à jour. Réessaie : rien ne sera créé en double.' : 'Le mail n’a pas pu être mis à jour. Réessaie.'); if (S === moi) peindre(i); return false; }
  }
  async function annuler(i, b) {
    const moi = S, p = moi.P[i], R = p.resultat || {}; b.disabled = true;
    try { const non = await T.touche(R.traces); if (non) { b.disabled = false; return FP.alert(non); } } catch (x) { b.disabled = false; return FP.notifyError('Impossible de vérifier ce qui a changé depuis. Réessaie.'); }
    if (R.traces && !(await FP.confirm('Annuler le rangement de « ' + (p.filename || 'cette pièce') + ' » ? Ce qui a été créé est retiré, et les fiches retrouvent leurs valeurs d’avant.', { okText: 'Annuler le rangement', cancelText: 'Garder' }))) { b.disabled = false; return; }
    if (p.etat === 'fait' && !R.traces && !(await FP.confirm('Cette pièce a été enregistrée depuis un autre écran. La reprendre ici ne supprime pas ce qui existe déjà : supprime-le d’abord si tu veux la refaire.', { okText: 'Reprendre', cancelText: 'Laisser' }))) { b.disabled = false; return; }
    try { const n = await chacunSonTour(() => T.annuler(R.traces)); if (n) FP.alert(n + ' valeur' + (n > 1 ? 's ont' : ' a') + ' été changée' + (n > 1 ? 's' : '') + ' depuis ce rangement : ' + (n > 1 ? 'elles sont gardées' : 'elle est gardée') + '. Le reste est annulé.'); } catch (x) { FP.notifyError('L’annulation n’est pas allée au bout : ' + (x.message || x) + '.'); b.disabled = false; return; }
    if (await conclure(moi, i, { etat: null, resultat: null, choix: p.choix || null })) preparer(moi, i);   // la saisie faite à la main revient aussi dans le mail
  }
  function fini() { if (!S || aFaire().length) return; const it = S.it, n = S.P.filter((p) => p.etat === 'fait').length; FP.toast(n ? '✓ Mail traité : ' + n + ' pièce' + (n > 1 ? 's rangées' : ' rangée') + '.' : 'Mail traité : aucune pièce gardée.'); const h = S.host; S.fermer(); A()._after(h, it.id, it.statut); if (h.getBoundingClientRect().bottom < innerHeight / 2) h.scrollIntoView({ block: 'start' }); }
  // Les parcours qui ont leur propre écran : on leur passe CETTE pièce, avec les choix faits ici. Ils notent l'avancement en rentrant.
  function continuer(i, P) {
    const p = S.P[i], r = valeurs(i), e = S.etat[i], M = A(), ref = Object.assign({}, S.it.dossier_ref, { plaque: r.veh ? FP.normImmat(r.veh.immat) : '' }); garderChoix(S, i, true);
    if (P.ecran === 'Sinistres') ref.sinistreKey = e.dossier || ''; if (P.faire === 'verifierAmende') { delete ref.numeroAvis; delete ref.dossierId; }
    const mail = Object.assign({}, S.it, { seule: true, pieces: [Object.assign({}, p, { type: r.type, selected: true })], dossier_ref: ref, payload: Object.assign({}, S.it.payload, { avisProgress: null, facProgress: null }) }), garde = M._pieceSel[mail.id]; M._pieceSel[mail.id] = 0;
    if (P.faire === 'presta') M.verifierFacturePrestataire(S.host, mail, { id: e.presta }); else M[P.faire](S.host, mail);
    if (garde === undefined) delete M._pieceSel[mail.id]; else M._pieceSel[mail.id] = garde;
  }

  function style() {
    if (document.getElementById('gpj-style')) return; const s = document.createElement('style'); s.id = 'gpj-style';
    s.textContent = `.gpj{position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:20px}
.gpj *{box-sizing:border-box}.gpj-fen{background:var(--fp-surface,#fff);color:var(--fp-text,#111A2B);border-radius:16px;width:100%;max-width:960px;max-height:94vh;max-height:94dvh;box-shadow:0 30px 80px -20px rgba(15,30,61,.5);display:flex;flex-direction:column;overflow:hidden}
.gpj-tete{display:flex;align-items:flex-start;gap:12px;padding:16px 22px 13px;border-bottom:1px solid var(--fp-border,#E3E8F0)}.gpj-tete>div{min-width:0;flex:1}.gpj-tete h2{font-weight:800;font-size:1.1rem;margin:0}.gpj-sous{font-size:.82rem;color:var(--fp-muted,#5A6577);margin-top:3px;overflow-wrap:anywhere}
.gpj-soc{font-size:.76rem;font-weight:700;background:var(--fp-primary,#0B1220);color:#fff;border-radius:99px;padding:5px 12px;white-space:nowrap}.gpj-x{border:0;background:var(--fp-bg,#EEF1F6);color:inherit;width:36px;height:36px;border-radius:50%;font-size:1rem;flex:none;cursor:pointer}
.gpj-corps{padding:16px 22px;display:flex;flex-direction:column;gap:14px;background:var(--fp-bg,#F7F9FC);overflow:auto;flex:1}.gpj-piece{background:var(--fp-surface,#fff);border:1px solid var(--fp-border,#E3E8F0);border-radius:14px;flex:none}
.gpj-pt{display:flex;align-items:center;gap:12px;padding:13px 16px}.gpj-vign{width:40px;height:50px;border:1px solid var(--fp-border,#E3E8F0);border-radius:6px;background:var(--fp-bg,#EEF1F6) center top/cover no-repeat;flex:none}.gpj-txt{flex:1;min-width:0}.gpj-nom{font-weight:700;font-size:.9rem;overflow-wrap:anywhere}
.gpj-lu{font-size:.82rem;color:var(--fp-muted,#5A6577);margin-top:2px;line-height:1.45}.gpj-lu b{color:var(--fp-text,#111A2B)}.gpj-lu b:last-of-type{white-space:nowrap}.gpj-att{color:#B45309;font-weight:600}.gpj-lit{animation:gpj-l 1.2s ease-in-out infinite alternate}@keyframes gpj-l{to{opacity:.45}}@media(prefers-reduced-motion:reduce){.gpj-lit{animation:none}}
.gpj .btn{white-space:nowrap;justify-content:center;text-align:center}.gpj select.gpj-v{padding-right:34px!important;text-overflow:ellipsis}.gpj .btn:disabled{opacity:.5;cursor:default}.gpj-gr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 14px;padding:14px 16px;border-top:1px solid var(--fp-border,#E3E8F0)}
.gpj-ch{min-width:0}.gpj-ch label{display:block;font-size:.78rem;font-weight:600;color:var(--fp-muted,#5A6577);margin-bottom:4px}.gpj-ch small{display:block;font-size:.75rem;color:var(--fp-muted,#5A6577);margin-top:4px;line-height:1.35}
.gpj .gpj-v,.gpj .fp-dtp-trig{width:100%!important;max-width:none!important;height:42px;border:1px solid var(--fp-border,#CBD5E1)!important;border-radius:10px!important;padding:8px 11px!important;font-size:.88rem;background-color:var(--fp-surface,#fff)!important;color:var(--fp-text,#111A2B);font-weight:500}.gpj .gpj-v:focus-visible,.gpj .fp-dtp-trig:focus-visible{outline:2px solid var(--fp-accent,#F97316);outline-offset:1px}
.gpj-ch.moi .gpj-v,.gpj-ch.moi .fp-dtp-trig{border-color:var(--fp-accent,#F97316)!important;background-color:var(--fp-accent-soft,#FFF3EA)!important}.gpj-case{grid-column:1/-1;display:flex;gap:9px;align-items:center;font-size:.85rem;cursor:pointer}.gpj-case input{width:18px;height:18px;accent-color:var(--fp-accent,#F97316)}
.gpj-ira{margin:0 16px 12px;padding:10px 13px;border-radius:10px;background:#EFF6FF;color:#1E3A8A;font-size:.83rem;line-height:1.5}.gpj-ira.att{background:#FEF3C7;color:#92400E}.gpj-pp{display:flex;justify-content:flex-end;gap:9px;padding:0 16px 14px;flex-wrap:wrap}
.gpj-piece.fait{background:#F0FDF4;border-color:#BBF7D0}.gpj-piece.fait .gpj-nom{color:#14532D}.gpj-piece.fait .gpj-lu{color:#166534}.gpj-pied{display:flex;align-items:center;gap:10px;padding:13px 22px;border-top:1px solid var(--fp-border,#E3E8F0)}.gpj-pied .gpj-sous{margin:0 auto 0 0}
@media(max-width:640px){.gpj{padding:0;align-items:stretch}.gpj-fen{border-radius:0;max-height:none;height:100vh;height:100dvh}.gpj-tete{padding:calc(12px + env(safe-area-inset-top,0px)) 16px 12px;flex-wrap:wrap}.gpj-tete>div{flex:1 1 calc(100% - 60px);order:1}.gpj-x{order:2;width:44px;height:44px}.gpj-soc{order:3}.gpj-corps{padding:14px 16px}.gpj-gr{grid-template-columns:1fr}.gpj .gpj-v,.gpj .fp-dtp-trig{height:46px;font-size:16px}
.gpj-pt{flex-wrap:wrap}.gpj-pt .btn{width:100%;min-height:44px}.gpj-pp .btn{flex:1 1 100%;min-height:46px}.gpj-pp .gpj-ok{order:-1}.gpj-pied{padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px));flex-wrap:wrap}.gpj-pied .gpj-sous{flex:1 1 100%}.gpj-pied .btn{flex:1;min-height:46px}}`;
    document.head.appendChild(s);
  }

  FP.traiterPieces = T;
})();
