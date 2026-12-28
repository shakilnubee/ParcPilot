/* ============================================================================
 *  Parc Pilot — MOTEUR DE TRI des e-mails Gmail (SOURCE UNIQUE, Deno + Node)
 * ============================================================================
 *  ES module PUR et déterministe (ni réseau, ni DOM, ni IA, ni écriture).
 *  Utilisé côté SERVEUR par la fonction cron `gmail-actions` (Deno) ET testé en
 *  Node (tests/unit/gmail-triage.mjs). Une seule implémentation = pas de drift.
 *
 *  classify(msg, ctx) → { domaine, action, refs, statutRdv, confidence, besoinIA,
 *                         bloque, motif, pieces } — PROPOSE, ne modifie rien.
 *  buildProposal(msg, decision, societe) → ligne gmail_a_verifier (pure).
 *  cleIdempotence / dejaTraite → décision d'idempotence (stockage = table gmail_traites).
 *
 *  Règles : RH/hors-flotte écarté avant IA ; ancre de fil déterministe
 *  (<pp-amende-ID@…>) sans stockage ; plaque seule ↔ plusieurs dossiers → à vérifier ;
 *  indemnisation/remboursement sinistre → toujours à vérifier ; libellé « Parc Pilot »
 *  = signal (jamais écarté, même archivé) ; idempotence par messageId.
 * ========================================================================== */

export const T = {};

// Identifiant d'une ligne tel que l'application le connaît : la base ajoute « @société » aux identifiants fabriqués (conducteurs, factures, consommations)
// des sociétés autres que la première ; les réglages (dossiers, congés, cartes…) sont rangés SANS ce suffixe.
export const cleSeule = (k, soc) => { const s = String(k || ''), x = '@' + soc; return s.endsWith(x) ? s.slice(0, -x.length) : s; };

// DOSSIERS SINISTRES d'une société, pour rattacher un mail par référence assureur ou par plaque (même règle que le site) : une facture « sinistre » = un
// sinistre ; clé du dossier = sinistreGroupes[facture] ou la facture ; référence = sinistreAssurance[clé].numeroDossier.
T.dossiersSinistres = (factures, reglages, soc) => {
  const objet = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {}), d = objet(reglages), grp = objet(d.sinistreGroupes), assur = objet(d.sinistreAssurance), vus = new Set(), out = [];
  (factures || []).forEach((f) => {
    const id = cleSeule(f && f.id, soc), key = String(grp[id] || id); if (!key || vus.has(key)) return;
    vus.add(key); out.push({ key, plaque: String(f.vehicule_immat || ''), refAssureur: String(objet(assur[key]).numeroDossier || '') });
  });
  return out;
};

T.norm = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
T.normImmat = (s) => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
T.normAvis = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');

// Règle écrite en plusieurs morceaux (une ligne par langue) : `ou(/français/, /allemand/, …)` = l'un OU l'autre.
const ou = (...L) => new RegExp(L.map((x) => '(?:' + x.source + ')').join('|'), 'i');

T.RE_HORSFLOTTE = /(bulletin de paie|fiche de paie|\bpaie\b|ressources humaines|\brh\b|cong[eé]s?\b|arret maladie|arr[eê]t maladie|mutuelle|urssaf|note de service|newsletter|desabonn|se d[eé]sabonner|unsubscribe|promotion|solde[s]? d|black friday)/i;
T.RE_AMENDE = ou(/(contravention|amende|avis de contravention|\bantai\b|stationnement|forfait post-stationnement|\bfps\b|exc[eè]s de vitesse|infraction|t[eé]l[eé]paiement)/,
  /bu[sß]{1,2}geldbescheid|verwarnungsgeld|penalty charge notice|denuncia de tr[aá]fico|verbale di (?:accertamento|contestazione)/);
T.RE_MAINT = /(rendez-?vous|\brdv\b|r[eé]vision|vidange|entretien|garage|carrosserie|pneus?|contr[oô]le technique|r[eé]paration|atelier|m[eé]canic)/i;
// ⚠️ « assurance » / « assureur » ne sont PLUS des signaux de SINISTRE (régression vécue : un CONTRAT
// d'assurance était classé « Sinistre »). Un sinistre se reconnaît à ses termes propres (sinistre,
// expertise, constat, accident, prise en charge, indemnisation). Les documents d'assurance ont leur
// PROPRE domaine via T.RE_ASSURANCE ci-dessous.
T.RE_SINISTRE = ou(/(sinistre|expertise|\bexpert\b|indemnisation|indemnit[eé]|prise en charge|\bconstat\b|accident)/,
  /schaden(?:s?meldung|s?anzeige|s?nummer|s?regulierung|gutachten)|unfallbericht|unfallschaden/,
  /claim (?:number|form|ref)|accident (?:report|statement)/,
  /\bsiniestro\b|parte de accidente/,
  /\bsinistro\b|\bperizia\b/);
// Documents d'ASSURANCE (contrat, attestation, police, prime, avenant, échéance, renouvellement,
// résiliation, conditions générales/particulières, carte verte) — distincts d'un SINISTRE. Volontairement
// SANS « franchise » seul (ambigu). La nature précise (contrat / attestation / prime / avenant) est
// confirmée à la lecture du document ; ici on route seulement vers le bon DOMAINE.
T.RE_ASSURANCE = ou(/(relev[eé] d['’ ]?informations?|attestation d['’ ]?assur|carte verte|contrat d['’ ]?assur|police d['’ ]?assur|n[°o]\s*de police|num[eé]ro de police|avenant|prime (?:annuelle|d['’ ]?assur|ttc|h\.?t)|[eé]ch[eé]ance (?:annuelle|de (?:prime|cotisation)|du contrat)|cotisation (?:annuelle|d['’ ]?assur)|renouvellement (?:de (?:votre|la|l['’ ]) (?:police|assurance|cotisation)|du contrat|de contrat)|conditions (?:g[eé]n[eé]rales|particuli[eè]res)|r[eé]siliation (?:du contrat|de (?:votre|la) (?:police|assurance))|contrat (?:auto|flotte|automobile)|assurance (?:auto|automobile|flotte|du (?:v[eé]hicule|parc)))/,
  /assurance (?:auto\b|automobile|v[eé]hicule|flotte)/,
  /kfz-?versicherung|versicherungs(?:schein|vertrag|best[aä]tigung|nachweis|karte|police|beitrag)|gr[uü]ne karte|beitragsrechnung/,
  /insurance (?:policy|certificate|premium|renewal|invoice)|(?:car|motor|vehicle|fleet) insurance/,
  /\bp[oó]liza\b|seguro (?:de(?:l)? )?(?:autom[oó]vil|coche|veh[ií]culo)|carta verde/,
  /\bpolizza\b|assicurazione (?:auto|(?:del )?veicolo)/);
T.RE_ASSURANCE_NOMMEE = /relev[eé] d['’ ]?informations?|assur(?:ance|eur)|carte verte|gr[uü]ne karte|versicherung|beitragsrechnung|insurance|\bseguro\b|carta verde|assicurazione|p[oó]li[zc][ae]|polizza/i;
// Contrat de LEASING / location longue durée (distinct de l'assurance) — termes spécifiques + loueurs connus.
// « loyer » seul est trop faible (immobilier) : on exige un signal leasing (LLD/LOA/loueur/restitution/marque).
T.RE_LEASING = ou(/(leasing|\bLLD\b|\bLOA\b|location longue dur[eé]e|location avec option d['’ ]?achat|\bloueur\b|restitution (?:du|de votre|de la) (?:v[eé]hicule|voiture)|contrat de (?:location|leasing)|offre de (?:location|leasing)|\bAyvens\b|\bArval\b|\bALD\b|Lease ?Plan|Localease|\bTEMSYS\b|\bAthlon\b|Alphabet Lease|\bLeasys\b)/,
  /leasingvertrag|leasingrate|lease agreement|contrato de renting|noleggio a lungo termine/);
// DOCUMENT ADMINISTRATIF de véhicule (carte grise, certificat de cession) à archiver dans la fiche.
// Volontairement RESTREINT (pas « état des lieux » seul, ambigu immobilier) : géré par le menu de type.
T.RE_VEHDOC = ou(/(carte grise|certificat d['’ ]?immatriculation|certificat de cession|code de cession|d[eé]claration de cession|c[eé]der (?:le|votre|un) v[eé]hicule)/,
  /zulassungsbescheinigung|fahrzeugschein|fahrzeugbrief|registration (?:certificate|document)|permiso de circulaci[oó]n|carta di circolazione/);
// DOCUMENT CONDUCTEUR (permis, carte d'identité, titre de séjour, visite médicale) à classer dans une
// fiche conducteur. Restreint à des libellés spécifiques (pas « carte » seule).
T.RE_CONDDOC = ou(/(permis de conduire|carte d['’ ]?identit[eé]|pi[eè]ce d['’ ]?identit[eé]|titre de s[eé]jour|carte de s[eé]jour|visite m[eé]dicale)/,
  /f[uü]hrerschein|driving licen[cs]e|personalausweis|permiso de conducir|patente di guida/);
T.RE_PAIEMENT = /(paiement|pay[eé]e?\b|r[eè]glement|r[eé]gl[eé]|re[çc]u\b|justificatif|quittance|acquitt|ticket de paiement|preuve de paiement)/i;
// DEMANDE de paiement (l'amende reste À PAYER) → la pièce jointe est l'AVIS, pas une preuve de paiement.
// Prime sur RE_PAIEMENT : « à régler », « merci d'effectuer le règlement », « transmettre le justificatif »,
// « avis de paiement » (titre FPS)… NE PAS confondre avec un paiement RÉELLEMENT effectué.
T.RE_A_REGLER = /(à r[eé]gler|a r[eé]gler|à payer|a payer|reste à payer|merci d'en effectuer|effectuer le r[eè]glement|proc[eé]der au r[eè]glement|veuillez (?:r[eé]gler|payer|proc[eé]der)|montant (?:d[ûu]|à r[eé]gler|à payer)|contravention à r[eé]gler|avis de paiement|avis de contravention|transmettre (?:le|votre) justificatif|à nous (?:transmettre|faire parvenir) (?:le|votre) justificatif)/i;
T.RE_FACTURE = ou(/(facture|facturation|\bavoir\b|note de d[eé]bit|\binvoice\b)/,
  /\w*rechnung(?:en|s-?(?:nummer|nr))?\b|\bfactura\b|\bfattura\b/);
// ⚠️ FACTURE À VENIR (pas une vraie facture) : une mention d'une facture FUTURE ne doit PAS déclencher le
// parcours Factures (bug Verspieren 02/12 : « nous vous invitons à libeller la future facture des réparations »).
// Ne matche QUE le futur/intention — jamais « facture de réparation » (facture réelle, cf. test O4).
T.RE_FACTURE_FUTURE = /(future facture|facture (?:à|a) venir|prochaine facture|libeller (?:la|une|votre|notre) (?:future )?facture|facture (?:sera|vous sera|vous parviendra|suivra|à suivre)|[eé]tablir(?:ons|a)? (?:la|une|votre) facture)/i;
// Signaux d'une facture RÉELLE (au-delà du mot générique) : n° de facture, « ci-joint la facture », montant TTC…
T.RE_FACTURE_REELLE = ou(/(facture\s*n[°o]|facture\s+(?:jointe|ci-?jointe|acquitt|re[çc]ue|du mois|du \d)|(?:ci-?joint|voici|trouvez)\s+(?:la|votre|notre)\s+facture|votre facture (?:ci|est|du|n)|montant (?:ttc|de la facture)|\bfacture\s+acquitt)/,
  /rechnungs-?(?:nummer|nr)|(?:anbei|beigef[uü]gt|im anhang)[^.]{0,60}rechnung|please find (?:attached|enclosed)[^.]{0,60}invoice|invoice (?:number|no\b)|(?:adjunt|allegat)[^.]{0,60}(?:factura|fattura)/);
// ⚠️ SINISTRE FORT : un signal sinistre SPÉCIFIQUE (prise en charge, expertise, constat, indemnisation, le
// mot « sinistre ») PRIME sur « facture » → une prise en charge d'assurance ne part JAMAIS en saisie de facture.
// (On exclut « assurance »/« franchise » seuls, trop faibles, qui peuvent apparaître sur une vraie facture.)
T.RE_SINISTRE_FORT = ou(/(sinistre|prise en charge|\bpec\b|expertise|\bexpert\b|\bconstat\b|indemnisation|indemnit[eé]|[eé]tat estimatif|r[eé]paration[s]? (?:à|a) pr[eé]voir)/,
  /schaden(?:s?meldung|s?anzeige|s?nummer|s?regulierung|gutachten)|unfallbericht|unfallschaden/,
  /claim (?:number|form|ref)|accident (?:report|statement)/,
  /\bsiniestro\b|parte de accidente/,
  /\bsinistro\b|\bperizia\b/);
// Un contrat d'assurance dit toujours quoi faire « en cas de sinistre » : ce n'est PAS un sinistre. Ces tournures sont retirées du
// texte avant d'y chercher un sinistre. « Déclaration de sinistre » et « je déclare un accident », eux, sont de VRAIS sinistres : ne
// jamais les ajouter ici. Ce retrait ne sert qu'à choisir la RUBRIQUE : dès qu'un mail parle de sinistre, même « en cas de », il reste
// proposé (voir actionTheme et la fin de T.classify), sinon personne ne le verrait.
T.RE_SINISTRE_HYPOTHESE = new RegExp([/en cas d[e'’] ?(?:un |votre |tout )?(?:sinistres?|accidents?)/, /garanties? (?:sinistres?|accidents?)/, /relev[eé] d['’ ]?informations?(?: sinistres?)?/, /(?:im|bei|f[uü]r den) (?:einem |einen )?(?:schaden(?:s?fall)?|unfall)/,
  /in (?:the )?(?:event|case) of (?:an? |any )?(?:accident|claim|loss|damage)/, /en caso de (?:siniestro|accidente)/, /in caso di (?:sinistro|incidente)/].map((x) => x.source).join('|'), 'gi');
// Quelqu'un DÉCLARE un accident, parfois depuis son adresse personnelle et sans citer de voiture : toujours proposé. Sauf accident du
// travail, de santé, d'habitation, ou simple article qui en parle.
T.RE_ACCIDENT_DECLARE = /constat amiable|(?:je|j['’ ]|nous|on)[^.!?\n]{0,25}(?:d[eé]clar|signal|inform)[^.!?\n]{0,40}(?:accident|sinistre|accrochage|collision)|(?:j['’ ]ai|on a|nous avons|je viens d['’ ]|a|avoir) (?:eu|subi) (?:un|une) (?:petit |l[eé]ger |gros )?(?:accident|accrochage|collision|carambolage)|on m['’ ]est rentr[eé] dedans|d[eé]claration d['’ e] ?(?:accident|sinistre)/i;
T.RE_ACCIDENT_AUTRE = /accident (?:du|de|au) travail|\bAT\b|arr[eê]t maladie|habitation|logement|appartement|d[eé]g[aâ]ts? des eaux|incendie|cambriol|\bski\b|scolaire|domestique|t[eé]l[eé]phone|ordinateur|colis/i;
// Référence de dossier type assureur (ex. « N°AGH 10000001 », « dossier 2026-00123 ») — 6 chiffres ou plus.
T.RE_REF_DOSSIER = /\b(?:n[°o]\s*)?([A-Z]{2,4}\s?\d{6,}|\d{4}[-\/]?\d{4,})\b/i;
// Mails CLAIREMENT hors flotte (bâtiment, commission de sécurité, informatique) : écartés si aucun
// indice fiable ne les rattache à la flotte. Ces termes priment sur un mot générique (« intervention »…).
T.RE_BATIMENT_IT = /(commission de s[eé]curit[eé]|[eé]tablissement recevant du public|\bb[aâ]timent\b|\bimmeuble\b|\blocaux\b|\bbureaux\b|incendie|extincteur|\bSSI\b|ascenseur|climatisation|plomberie|informatique|serveur informatique|\blogiciel\b|licence logiciel|helpdesk|imprimante|t[eé]l[eé]phonie|standard t[eé]l[eé]phonique)/i;
// Termes SPÉCIFIQUES à l'automobile : un seul suffit comme indice fiable (contrairement aux mots génériques).
T.RE_FLOTTE_SPEC = ou(/(contravention|\bantai\b|forfait post-stationnement|\bfps\b|exc[eè]s de vitesse|carte grise|certificat d'immatriculation|immatricul|carte verte|\bconstat\b|t[eé]l[eé]p[eé]age|\bulys\b|crit'?\s?air|num[eé]ro de police|\bleasing\b|\blld\b|\bloa\b|contr[oô]le technique|proc[eè]s-verbal|pneumatique|\bpneus?\b|carrosserie|pare-brise|bris de glace|\bvidange\b|\bVIN\b)/,
  /\bkfz\b|kennzeichen|zulassungsbescheinigung|fahrzeugschein|hauptuntersuchung|f[uü]hrerschein/,
  /number plate|vehicle registration|(?:matr[ií]cula|targa)\s*(?:del? (?:veh[ií]culo|coche|veicolo))?\s*[:.]?\s*(?=[A-Z0-9 -]{0,9}\d)[A-Z0-9]{1,4}[ -]?[A-Z0-9]{2,4}/,
  /assurance (?:auto\b|automobile)|(?:car|motor|vehicle|fleet) insurance|seguro (?:de(?:l)? )?(?:autom[oó]vil|coche|veh[ií]culo)|assicurazione auto/);
// Contexte automobile (plus large que les mots génériques « facture/maintenance ») : compte comme un
// indice additionnel → un vrai mail de garage pour « votre véhicule » (sans plaque) reste retenu.
T.RE_AUTO_CONTEXT = ou(/(v[eé]hicule|voiture|automobile|\bauto\b|\bflotte\b|conducteur|chauffeur|motorisation|berline|utilitaire|\bSUV\b|concession|\bgarage\b)/,
  /(?<!zustell|liefer)fahrzeug|(?<!delivery )\bvehicles?\b|veh[ií]culo|veicolo/);
// Fournisseur/produit CARBURANT · PÉAGE · RECHARGE (flotte sans plaque : DKV, carte carburant, télépéage,
// borne de recharge…). Indice flotte FORT. Le NOM du fournisseur seul ne suffit pas — on exige un terme de
// carburant/péage/recharge (ex. « TotalEnergies » n'est PAS ici ; « carte carburant »/« DKV »/« Ulys » oui).
T.RE_CARB_PEAGE = /(\bdkv|euro\s*service|carte[s]? carburant|carte[s]? gr\b|\bgr[\s-]?card\b|\bas\s?24\b|t[eé]l[eé]p[eé]age|\bulys\b|eurotoll|\bsanef\b|badge[s]? (?:de )?p[eé]age|borne[s]? de recharge|recharge [eé]lectrique|\birve\b|point[s]? de charge|station[- ]service|\bcarburant\b|\bgazole\b|\bgnr\b|sans[- ]plomb|\bsp\s?9[58]\b)/i;
// Électricité / gaz / boutique (NON flotte) : une facture d'énergie de local/magasin (ex. TotalEnergies
// électricité d'une boutique) est écartée SAUF si un indice carburant/péage/recharge est présent.
T.RE_ELEC_BOUTIQUE = /([eé]lectricit[eé]|\bkwh\b|\bmwh\b|m[eé]gawatt|gaz naturel|abonnement [eé]lectricit|\bboutique\b|\bmagasin\b|point de vente|[eé]clairage|compteur (?:linky|[eé]lectrique)|tarif bleu|heures creuses)/i;
// Télécom / internet / mobile (NON flotte) : fibre, box internet, abonnement internet/mobile, wifi,
// répéteur, décodeur, opérateur… Écarté même sous le libellé surveillé (sauf indice flotte FORT). On
// s'ancre sur des termes télécom NON ambigus (jamais le seul nom d'opérateur, qui peut être une couleur
// « orange » : on exige « compte orange »/« activez votre compte … »). Couvre les faux positifs du 14/12
// (« RDV Fibre », « Activez votre compte Orange », « Confirmation de commande Internet »).
T.RE_TELECOM = /(\bfibre\b|box\s*internet|\blivebox\b|\bfreebox\b|\bbbox\b|\badsl\b|\bvdsl\b|wi-?fi|r[eé]p[eé]teur|d[eé]codeur|abonnement (?:internet|mobile|t[eé]l[eé]phonique|t[eé]l[eé]com|fibre|box)|forfait mobile|op[eé]rateur (?:mobile|internet|t[eé]l[eé]com)|ligne (?:internet|t[eé]l[eé]phonique|fixe)|internet (?:tr[eè]s haut d[eé]bit|haut d[eé]bit|fibre)|commande internet|activez votre compte|compte (?:orange|sfr|bouygues)\b|r[eé]seau (?:mobile|wifi|4g|5g))/i;
// Maintenance AUTO-SPÉCIFIQUE (exclut le « rdv »/« rendez-vous » GÉNÉRIQUE, trop faible seul pour établir
// un lien flotte) : sert à corroborer un expéditeur connu / router vers Maintenance. Un simple « RDV » sans
// aucun terme auto (ni « véhicule/garage », ni plaque) ne doit PLUS suffire (faux positif « RDV Fibre »).
T.RE_MAINT_SPEC = /(r[eé]vision|vidange|entretien|garage|carrosserie|pneus?|contr[oô]le technique|r[eé]paration|atelier|m[eé]canic)/i;
// Plaque au FORMAT SIV (AA-123-BB), même si le véhicule n'est pas (encore) reconnu dans la flotte.
T.RE_IMMAT_FORMAT = /\b[A-Z]{2}[-\s]?\d{3}[-\s]?[A-Z]{2}\b/;
// Mots GÉNÉRIQUES (jamais suffisants seuls) : regroupés pour le comptage d'indices.
T.MOTS_GENERIQUES = [T.RE_FACTURE, T.RE_MAINT, T.RE_SINISTRE, T.RE_AMENDE];
T.RE_RDV_CONFIRME = /(confirm|bien not[eé]|c'est not[eé]|enregistr[eé]|valid[eé]|nous vous attendons|rendez-?vous (?:fix|pris))/i;
T.RE_RDV_REPORTE = /(report|d[eé]cal|repouss|nouvelle date|changement de date|d[eé]placer le rendez)/i;
T.RE_RDV_ANNULE = /(annul|supprim(?:er|[eé]) le rendez)/i;
T.RE_RDV_PROPOSE = /(proposer?|je vous propose|seriez-vous|disponible le|cr[eé]neau|possible le|peut-on|que diriez-vous)/i;
T.RE_INDEMN = /(indemnisation|indemnit[eé]|proposition (?:d'|de l')indemn|offre d'indemn|remboursement|nous vous rembours|vous sera vers)/i;

T.RE_ANCRE = /pp-(amende|sinistre|entretien|intervention|relance)-([a-z0-9_.-]+)@/ig;
T.ancresDuFil = (headers) => {
  headers = headers || {};
  const refs = String(headers.references || headers.References || '') + ' ' +
               String(headers.inReplyTo || headers['In-Reply-To'] || '');
  const out = []; let m; T.RE_ANCRE.lastIndex = 0;
  while ((m = T.RE_ANCRE.exec(refs))) out.push({ type: m[1], id: m[2] });
  return out;
};

T.cleIdempotence = (messageId, action) => 'gmail:' + String(messageId || '') + (action ? ':' + action : '');
T.dejaTraite = (messageId, action, ledger) => {
  const key = T.cleIdempotence(messageId, action);
  if (!ledger) return false;
  if (typeof ledger.has === 'function') return ledger.has(key) || ledger.has(T.cleIdempotence(messageId, null));
  return !!ledger[key] || !!ledger[T.cleIdempotence(messageId, null)];
};

T.plaquesTrouvees = (texte, vehicules) => {
  // Plaque ENTIÈRE, espaces et tirets libres (tirets longs de Word compris) : « ZK4021 » n'est pas dans « Scan_ZK4021887.pdf » (numéro
  // de document). Une plaque française (AA-123-AA) peut être collée à un mot, une date ou un
  // département (« FactureZA123BC.pdf », « ZA123BC75 »).
  const hay = String(texte || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const res = [];
  (vehicules || []).forEach((v) => {
    const p = T.normImmat(v && (v.immat || v.plaque));
    const fr = /^[A-Z]{2}\d{3}[A-Z]{2}$/.test(p), corps = p.split('').join('[\\s.·/_\\u2010-\\u2015\\u2212-]{0,3}');
    if (p && p.length >= 5 && new RegExp(fr ? '(?:(?<!\\d)|(?<=20\\d{6})|(?<=(?<!\\d)[0-3]\\d[01]\\d20\\d{2}))' + corps + '(?=\\D|$|\\d{2}(?!\\d)|\\d\\.[A-Z]{3,4}(?![A-Z0-9])|20\\d{6}|[0-3]\\d[01]\\d20\\d{2}(?!\\d))' : '(?:(?<![A-Z0-9])|(?<=(?:FACTURE|RECHNUNG|INVOICE|FATTURA|FACTURA|SCAN|CONTRAT|VERTRAG)))' + corps + '(?![A-Z0-9])').test(hay)) res.push(p);
  });
  return res.filter((p, i, a) => a.indexOf(p) === i);
};

T.avisTrouve = (texte, amendes) => {
  const hay = T.normAvis(texte);
  let found = null;
  (amendes || []).forEach((a) => {
    const n = T.normAvis(a && a.numeroAvis);
    if (n && n.length >= 8 && hay.indexOf(n) !== -1) found = a.numeroAvis;
  });
  return found;
};

// Type SUGGÉRÉ d'une pièce jointe d'après son NOM (par pièce, pas par mail) : un même mail peut porter un
// devis, une prise en charge ET une vraie facture. Sert à pré-cocher le bon type dans « Corriger le rattachement ».
T.typePiece = (filename) => {
  const n = T.norm(filename).replace(/[_.-]+/g, ' ');   // « constat_amiable_signe.pdf » se lit comme « constat amiable signe »
  if (!n) return null;
  if (/\bdevis\b|\bquote\b|chiffrage|estimation|\bproforma\b|kostenvoranschlag|presupuesto|preventivo/.test(n)) return 'devis';
  if (/prise en charge|\bpec\b|\bead\b|accord (?:de )?prise|bon de prise|garantie (?:accord|ok)/.test(n)) return 'prise_en_charge';
  if (/\bconstat\b|amiable|unfallbericht|schaden(?:s?meldung|s?anzeige)|accident report/.test(n)) return 'constat';
  if (/factur|invoice|\bfac\b|avoir|rechnung|fattura/.test(n)) return 'facture';
  if (/carte ?grise|certificat (?:d ?)?.?immat|\bcg\b|\bci\b|zulassungsbescheinigung|fahrzeugschein/.test(n)) return 'carte_grise';
  if (/avis|contravention|amende|antai|\bfps\b|bussgeld/.test(n)) return 'avis_amende';
  if (/attestation.?assur|carte ?verte|versicherungs(?:karte|bestatigung)|grune karte|insurance certificate/.test(n)) return 'assurance';
  if (/versicherungs(?:schein|vertrag|police)|insurance policy|\bpoliza\b|\bpolizza\b|(?:contrat|police).{0,4}assur/.test(n)) return 'contrat-assurance';
  if (/assurance/.test(n)) return 'assurance';
  if (/permis|fuhrerschein|driving licen/.test(n)) return 'permis';
  return null;
};

// ── PIÈCES JOINTES — DÉTECTION UNIVERSELLE (jamais limitée au PDF) ──────────────────────────────────
//  Catégorie d'une pièce d'après son mimeType ET son extension : 'pdf' | 'image' | 'office' | 'archive' | 'other'.
T.pieceKind = (mimeType, filename) => {
  const mt = String(mimeType || '').toLowerCase();
  const n = String(filename || '').toLowerCase();
  const ext = (n.match(/\.([a-z0-9]+)$/) || ['', ''])[1];
  if (mt === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (/^image\//.test(mt) || /^(jpe?g|png|webp|gif|heic|heif|tiff?|bmp)$/.test(ext)) return 'image';
  if (/word|excel|spreadsheet|officedocument|msword|ms-excel|opendocument/.test(mt) || /^(docx?|xlsx?|pptx?|odt|ods|rtf|csv)$/.test(ext)) return 'office';
  if (/zip|compressed|x-rar|x-7z-compressed|x-tar/.test(mt) || /^(zip|rar|7z|tar|gz)$/.test(ext)) return 'archive';
  return 'other';
};
// Lisible AUTOMATIQUEMENT par le scanner (OCR multimodal scan-doc) ? PDF + images raster standard OUI ;
//  HEIC/HEIF/TIFF (non acceptés par les modèles de vision) et Office/Archive NON → affichés, lecture auto indisponible.
T.pieceAnalysable = (kind, mimeType, filename) => {
  if (kind === 'pdf') return true;
  if (kind === 'image') {
    const mt = String(mimeType || '').toLowerCase(); const n = String(filename || '').toLowerCase();
    if (/heic|heif|tiff?/.test(mt) || /\.(heic|heif|tiff?)$/.test(n)) return false;
    return true;
  }
  return false;
};
// COLLECTEUR UNIQUE de pièces jointes (source de vérité partagée gmail-read + gmail-actions).
//  Collecte TOUTE pièce portant un body.attachmentId + un filename, quel que soit le format — PDF, image
//  (JPG/PNG/WEBP/HEIC/TIFF…), Word/Excel, ZIP. Les images INLINE minuscules (logos/signatures/pixels de
//  suivi, Content-Disposition inline + < 25 Ko) sont écartées pour ne pas polluer la file ; une vraie pièce
//  (attachment) est toujours gardée. Les logos/signatures inline n'ont généralement pas de filename → absents ici.
T.collectPieces = (payload, out) => {
  out = out || [];
  if (!payload || typeof payload !== 'object') return out;
  const fn = String(payload.filename || '');
  const mt = String(payload.mimeType || '');
  const attId = payload.body && payload.body.attachmentId ? String(payload.body.attachmentId) : '';
  if (attId && fn) {
    const kind = T.pieceKind(mt, fn);
    const size = Number((payload.body && payload.body.size) || 0);
    const cd = (Array.isArray(payload.headers) ? payload.headers : [])
      .find((h) => String(h && h.name || '').toLowerCase() === 'content-disposition');
    const inline = /inline/i.test(String(cd && cd.value || ''));
    const tinyInlineImg = kind === 'image' && inline && size > 0 && size < 25000;
    // Format inconnu (facture électronique .xml.p7m…) : montré quand même. Seuls les accessoires d'un mail (signature, invitation, contact) sont sautés.
    const accessoire = kind === 'other' && (/\.(?:ics|vcs|vcf|p7s|asc|sig|html?|txt|dat)$|^smime\.p7m$/i.test(fn) || /calendar|pkcs7-signature|pgp-|^text\/(?:plain|html)/i.test(mt));
    if (!accessoire && !tinyInlineImg) {
      out.push({ filename: fn, attachmentId: attId, size, mimeType: mt, kind,
        analysable: T.pieceAnalysable(kind, mt, fn), inline });
    }
  }
  const parts = Array.isArray(payload.parts) ? payload.parts : [];
  for (const p of parts) T.collectPieces(p, out);
  return out;
};

// Dossiers sinistres dont la RÉFÉRENCE ASSUREUR (ou la clé) apparaît dans le texte du mail. Prioritaire sur la
// plaque : « N°AGH 10000001 » identifie un dossier précis même si la plaque porte plusieurs sinistres.
T.refSinistreTrouve = (texte, sinistres) => {
  const hay = T.normAvis(texte); // minuscule + alphanum (tolère espaces/tirets dans la réf)
  const out = [];
  (sinistres || []).forEach((s) => {
    const cands = [s && s.refAssureur, s && s.numeroSinistre, s && s.numeroDossier, s && s.ref, s && s.reference];
    for (const c of cands) {
      const n = T.normAvis(c);
      if (n && n.length >= 6 && hay.indexOf(n) !== -1) { out.push(s); break; }
    }
  });
  return out.filter((s, i, a) => a.indexOf(s) === i);
};

// Expéditeur connu de la société ? (liste d'e-mails ou de domaines fournie par le serveur :
// e-mails des conducteurs, fournisseurs/garages/assureurs déjà enregistrés). Compare l'adresse et le domaine.
T.senderConnu = (fromEmail, known) => {
  const e = String(fromEmail || '').toLowerCase().trim();
  if (!e || !known || !known.length) return false;
  const dom = e.indexOf('@') >= 0 ? e.slice(e.indexOf('@') + 1) : '';
  return known.some((k) => {
    const kk = String(k || '').toLowerCase().trim();
    if (!kk) return false;
    return kk === e || (kk.indexOf('@') < 0 && dom && (dom === kk || dom.endsWith('.' + kk)));
  });
};

T.classifyMaintenance = (out, texte, plaques, ctx, pieces, extra) => {
  extra = extra || {};
  let statut = null;
  if (T.RE_RDV_ANNULE.test(texte)) statut = 'annule';
  else if (T.RE_RDV_REPORTE.test(texte)) statut = 'reporte';
  else if (T.RE_RDV_CONFIRME.test(texte)) statut = 'confirme';
  const proposition = !statut && T.RE_RDV_PROPOSE.test(texte);
  const plaqueUnique = plaques.length === 1;
  if (plaques.length > 1) {
    return out({ domaine: 'maintenance', action: 'a_verifier', confidence: 'faible', bloque: true, motif: 'Plusieurs véhicules cités — dossier à préciser' });
  }
  if (proposition || !statut) {
    return out({ domaine: 'maintenance', action: 'a_verifier', statutRdv: null, refs: { fil: extra.fil || null },
      confidence: plaqueUnique ? 'moyenne' : 'faible', besoinIA: !plaqueUnique, bloque: true,
      motif: proposition ? 'Proposition de créneau — à confirmer' : 'RDV garage — statut à préciser' });
  }
  return out({ domaine: 'maintenance', action: 'rdv_update', statutRdv: statut, refs: { fil: extra.fil || null },
    confidence: plaqueUnique ? 'haute' : 'moyenne', bloque: !plaqueUnique,
    motif: 'RDV ' + statut + (plaqueUnique ? '' : ' — véhicule à confirmer') });
};

T.classify = (msg, ctx) => {
  msg = msg || {}; ctx = ctx || {};
  const sujet = String(msg.subject || '');
  // On inclut le NOM DES PIÈCES JOINTES dans le texte analysé : un mail court (« Voici votre facture »)
  // peut ne porter l'indice (plaque, « facture », n° de facture) que dans le nom du PDF.
  const noms = (msg.pdfs || []).map((p) => String(p.filename || '')).join('  ');
  const texte = [sujet, msg.snippet || '', msg.bodyText || '', msg.from || '', noms, noms.replace(/[_.]+/g, ' ')].join('  ');   // « constat_amiable.pdf » : \b ne voit pas le mot derrière un tiret bas
  const hasPdf = !!(msg.hasPdf || (msg.pdfs && msg.pdfs.length));
  // Chaque pièce porte son TYPE suggéré (devis / prise en charge / facture / constat…) — lu pièce par pièce.
  const pieces = (msg.pdfs || []).map((p) => {
    const kind = p.kind || T.pieceKind(p.mimeType, p.filename);
    return { filename: p.filename, attachmentId: p.attachmentId, type: T.typePiece(p.filename),
      mimeType: p.mimeType || '', kind, size: Number(p.size) || 0,
      analysable: (typeof p.analysable === 'boolean' ? p.analysable : T.pieceAnalysable(kind, p.mimeType, p.filename)) };
  });
  const ancres = T.ancresDuFil(msg.headers);
  const plaques = T.plaquesTrouvees(texte, ctx.vehicules);
  const numeroAvis = T.avisTrouve(texte, ctx.amendes);

  const out = (o) => {
    o.refs = o.refs || {};
    o.refs.plaque = o.refs.plaque || (plaques[0] || null);
    o.refs.ancres = ancres;
    o.pieces = pieces;
    o.confidence = o.confidence || 'moyenne';
    o.besoinIA = !!o.besoinIA;
    o.bloque = !!o.bloque;
    return o;
  };

  // ⚠️ E-MAIL SORTANT PARC PILOT (copie reçue dans la boîte connectée) → EXCLU avant toute classification.
  // Le serveur positionne `msg.ppOutgoing` par MESSAGE (en-tête X-Parc-Pilot-Sent / journal des envois) — jamais
  // sur la seule adresse/objet/fil. Une VRAIE réponse d'un salarié dans le fil (nouveau message, sans cet en-tête)
  // ou un mail envoyé à la main depuis la même adresse reste, lui, éligible aux règles normales.
  if (msg.ppOutgoing) {
    return out({ domaine: 'horsflotte', action: 'ignore', confidence: 'haute', besoinIA: false,
      motif: 'E-mail envoyé par Parc Pilot (copie) — exclu de la file' });
  }
  // Exclusion PRIORITAIRE des onglets Gmail « Promotions » et « Réseaux sociaux » : même si le mail
  // porte le libellé surveillé, il est écarté (règle valable AUSSI au test « Tester la configuration »).
  const cats = (msg.labels || []).map((l) => String(l).toUpperCase());
  if (cats.indexOf('CATEGORY_PROMOTIONS') !== -1 || cats.indexOf('CATEGORY_SOCIAL') !== -1) {
    return out({ domaine: 'horsflotte', action: 'ignore', confidence: 'haute', besoinIA: false, motif: 'Onglet Promotions / Réseaux sociaux — exclu' });
  }
  // « force » = mail signalé par le LIBELLÉ surveillé (nom propre à CHAQUE société). On le détecte par
  // l'ID de libellé fourni par le serveur (ctx.watchLabelId, dans msg.labels) OU le drapeau msg.viaLibelle.
  // (Repli historique sur un libellé nommé « Parc Pilot » conservé pour compatibilité.)
  const wId = ctx.watchLabelId ? String(ctx.watchLabelId).toUpperCase() : '';
  const force = !!(msg.viaLibelle || (wId && cats.indexOf(wId) !== -1) ||
    (msg.labels && msg.labels.some((l) => /parc[\s_-]?pilot/i.test(String(l)))));

  // ── ULYS / VINCI AUTOROUTES (télépéage) ──────────────────────────────────────────────────────────
  //  Les factures/relevés Ulys n'ont PAS de plaque dans le mail → sans règle dédiée, le garde « lien
  //  flotte » les écarte (« Pas de lien flotte fiable »). On les reconnaît par l'EXPÉDITEUR (domaine
  //  ulys.com / vinci-autoroutes.com) OU une mention « Ulys » / « Vinci Autoroutes » dans l'objet/expéditeur.
  //  ⚠️ L'objet d'une facture Ulys est souvent réduit à « ULYS » et le corps ne contient PAS toujours le mot
  //  « facture » (le n° MK… et les montants sont dans le PDF). On ne doit donc PAS exiger « facture/relevé/
  //  péage » dans le TEXTE : un EXPÉDITEUR/OBJET Ulys + une PIÈCE PDF suffisent → domaine 'facture' (le PDF
  //  remonte dans « À vérifier » et se rattache à la facture Ulys déjà créée par l'API ; le lecteur lit ensuite
  //  le n° MK… et la période dans le PDF). Si le mot facture/relevé/péage est présent, confiance « haute »,
  //  sinon « moyenne » (nature très probable, à confirmer à l'ouverture du PDF). ⚠️ Placé APRÈS l'exclusion
  //  Promotions/Réseaux sociaux (une pub Ulys reste écartée) et après le filtre e-mail sortant PP.
  const _ulysFrom = String(msg.from || msg.fromEmail || '');
  const _ulysSender = /@([a-z0-9.-]+\.)?(ulys|vinci-autoroutes)\.(com|fr)\b/i.test(_ulysFrom)
    || /\bulys\b|vinci[\s-]*autoroutes/i.test(sujet) || /\bulys\b|vinci[\s-]*autoroutes/i.test(_ulysFrom);
  if (hasPdf && _ulysSender) {
    const _ulysFort = /factur|invoice|relev[ée]|t[ée]l[ée]p[ée]age|p[ée]age/i.test(texte);
    return out({ domaine: 'facture', action: 'facture_saisir', confidence: _ulysFort ? 'haute' : 'moyenne', besoinIA: false, bloque: false,
      refs: { fournisseur: 'Ulys', plaque: plaques[0] || null },
      motif: _ulysFort ? 'Facture / relevé Ulys (télépéage) — à rattacher à la facture Ulys'
        : 'Pièce Ulys (télépéage) avec PDF — à rattacher à la facture Ulys (n° et période lus dans le PDF)' });
  }
  // ── TOTALENERGIES — FACTURE CARBURANT DE FLOTTE (carte GR / Total Fleet) ────────────────────────────
  //  Comme Ulys : ces factures arrivent souvent d'un collègue INTERNE, sujet générique (« Factures Total »),
  //  SANS plaque dans le mail → le garde « lien flotte » les écarterait (« Pas de lien flotte fiable »). Le
  //  marqueur FIABLE est le NOM du PDF TotalEnergies Fleet : « TF<compte>_<AAAAMMJJ>FAC<n°>_<réf>_OC.pdf »
  //  (présent sur TOUTES les factures carburant Total déjà en base — n'importe quel compte/société, donc
  //  générique, jamais une société précise). On NE se base PAS sur le mot « Total » seul : une facture
  //  d'ÉLECTRICITÉ / gaz TotalEnergies ne porte PAS ce format et reste écartée. À défaut du nom, on accepte
  //  un texte FLOTTE-carburant explicite (Total Fleet, carte GR…), hors contexte électricité. hasPdf requis.
  //  Le lecteur confirme ensuite via le parseur Total (parcours prestataire), comme Ulys/DKV.
  const _totalFuelPdf = (msg.pdfs || []).some((p) => /\bTF\d{5,}_\d{6,}FAC\d+_[A-Z0-9]+_OC\.pdf\b/i.test(String(p.filename || '')));
  const _totalFuelText = /total\s*fleet|totalenergies\s*(?:fleet|cards?|carburant|marketing\s*services)|carte\s*gr\b|\bGR\s*card\b/i.test(texte)
    && !/\bkwh\b|point de livraison|\bpdl\b|puissance souscrite|\b[eé]lectricit[eé]\b|gaz naturel/i.test(texte);
  if (hasPdf && (_totalFuelPdf || _totalFuelText)) {
    return out({ domaine: 'facture', action: 'facture_saisir', confidence: _totalFuelPdf ? 'haute' : 'moyenne', besoinIA: false, bloque: false,
      refs: { fournisseur: 'TotalEnergies', plaque: plaques[0] || null },
      motif: _totalFuelPdf ? 'Facture carburant TotalEnergies (Total Fleet) — à vérifier / rattacher'
        : 'Pièce TotalEnergies (carburant flotte) avec PDF — à vérifier' });
  }
  // ---- Signaux de LIEN FLOTTE (source unique de la décision « retenir / écarter ») ----
  const RE_FACT = T.RE_FACTURE.test(texte);
  // FACTURE RÉELLE (≠ mention d'une facture à venir) : on écarte le parcours Factures quand le SEUL signal
  // « facture » est une facture FUTURE, sauf si une pièce est nommée « facture » ou qu'un signal fort (n° de
  // facture, « ci-joint la facture », montant TTC) est présent. Garde le lien flotte via RE_FACT (large).
  const factureAttach = (msg.pdfs || []).some((p) => /factur|invoice/i.test(String(p.filename || '')));
  const factFuture = T.RE_FACTURE_FUTURE.test(texte);
  const factureReelle = RE_FACT && (factureAttach || !factFuture || T.RE_FACTURE_REELLE.test(texte));
  // SINISTRE FORT (prise en charge / expertise / constat / indemnisation / « sinistre ») → PRIME sur facture.
  const texteSin = texte.replace(T.RE_SINISTRE_HYPOTHESE, ' ');
  const sinistreFort = T.RE_SINISTRE_FORT.test(texteSin);
  const autoCtx = T.RE_AUTO_CONTEXT.test(texte);
  // RE_CONDDOC (permis / identité / séjour) établit un lien flotte : un document conducteur n'a pas de
  // plaque mais concerne bien un collaborateur du parc → sinon la garde « lien flotte » l'écarterait.
  const fleetSpec = T.RE_FLOTTE_SPEC.test(texte) || T.RE_IMMAT_FORMAT.test(texte) || T.RE_CARB_PEAGE.test(texte) || T.RE_CONDDOC.test(texte);
  const actionTheme = T.RE_MAINT.test(texte) || T.RE_SINISTRE.test(texte) || T.RE_AMENDE.test(texte) || T.RE_ASSURANCE.test(texte) || T.RE_LEASING.test(texte) || T.RE_VEHDOC.test(texte) || T.RE_CONDDOC.test(texte);
  // Thème AUTO-SPÉCIFIQUE (sans le « rdv »/« rendez-vous » générique) : seul celui-ci corrobore un
  // EXPÉDITEUR CONNU. Un « RDV » générique d'un collègue interne ne vaut plus « lien flotte » (faux positif
  // « RDV Fibre »/« compte Orange » du 14/12 : expéditeur interne + mot générique ≠ flotte).
  const actionThemeSpec = T.RE_MAINT_SPEC.test(texte) || T.RE_SINISTRE.test(texte) || T.RE_AMENDE.test(texte) || T.RE_ASSURANCE.test(texte) || T.RE_LEASING.test(texte) || T.RE_VEHDOC.test(texte) || T.RE_CONDDOC.test(texte);
  const senderKnown = !!(ctx.knownSenders && msg.fromEmail && T.senderConnu(msg.fromEmail, ctx.knownSenders));
  const refFlotteForte = ancres.length || numeroAvis || plaques.length;
  const lienFlotteFort = !!(refFlotteForte || fleetSpec);
  // ⚠️ RÈGLE GÉNÉRALE (faux positif « factures orange », 27/11/2026) : « facture » + PDF + expéditeur
  //  INTERNE ne suffisent PAS. Le domaine interne (ex. @projectxparis.fr) est partagé par ~50 conducteurs
  //  → un « expéditeur connu » ne compte QUE corroboré par du contexte auto / un terme flotte, jamais seul.
  //  Un lien flotte est établi par : une référence FORTE (fil PP, n° d'avis, plaque reconnue, plaque format
  //  SIV, terme spécifique auto, carburant/péage) ; OU du contexte auto corroboré par un thème métier
  //  (facture/maintenance/sinistre/amende) ; OU un expéditeur connu corroboré de la même façon.
  const lienFlotte = lienFlotteFort
    || (autoCtx && (RE_FACT || actionTheme))
    || (senderKnown && (autoCtx || fleetSpec || actionThemeSpec));   // expéditeur connu : thème AUTO-spécifique (plus « rdv » seul)

  // RH / newsletter / promo clairement hors flotte → écarté MÊME avec le libellé (tant qu'aucun lien fort).
  if (!lienFlotteFort && T.RE_HORSFLOTTE.test(texte) &&
      !T.RE_AMENDE.test(texte) && !T.RE_MAINT.test(texte) && !T.RE_SINISTRE.test(texte) && !T.RE_ASSURANCE.test(texte) && !T.RE_LEASING.test(texte) && !T.RE_VEHDOC.test(texte) && !T.RE_CONDDOC.test(texte) && !RE_FACT) {
    return out({ domaine: 'horsflotte', action: 'ignore', confidence: 'haute', besoinIA: false, motif: 'RH / hors flotte' });
  }

  // ====================================================================================
  //  GARDE « LIEN FLOTTE FIABLE » (avant toute classification par mot-clé, avant toute IA)
  // ------------------------------------------------------------------------------------
  //  Un mail n'est RETENU (ni entrée créée, ni PDF présélectionné) que si un LIEN FLOTTE fiable est
  //  établi (voir `lienFlotte`). Un simple mot générique (« facture », « maintenance »…), un PDF, un nom
  //  de société OU un expéditeur interne ne suffisent JAMAIS → écarte Crèche X / SCI / restaurant /
  //  « factures orange » et les mails bâtiment / commission de sécurité / informatique. Le libellé
  //  surveillé (force) SOUMET le mail au tri mais ne crée PAS d'entrée actionnable sans lien flotte
  //  (il retombe en « nature à préciser », cf. bas de fonction) ; un mail CLAIREMENT hors flotte reste
  //  écarté même sous le libellé (exclusions dures ci-dessous).
  if (!lienFlotteFort) {
    // Bâtiment / commission de sécurité / informatique → écarté, même sous le libellé.
    if (T.RE_BATIMENT_IT.test(texte)) {
      return out({ domaine: 'horsflotte', action: 'ignore', confidence: 'haute', besoinIA: false,
        motif: 'Bâtiment / commission de sécurité / informatique — hors flotte' });
    }
    // Facture d'ÉLECTRICITÉ / gaz / boutique (local, magasin) sans carburant/péage → écarté, même libellé.
    if (T.RE_ELEC_BOUTIQUE.test(texte) && !T.RE_CARB_PEAGE.test(texte) && !T.RE_FLOTTE_SPEC.test(texte)) {
      return out({ domaine: 'horsflotte', action: 'ignore', confidence: 'haute', besoinIA: false,
        motif: 'Facture électricité / gaz / boutique (hors carburant-péage) — hors flotte' });
    }
    // TÉLÉCOM / INTERNET / MOBILE (fibre, box, abonnement, opérateur, wifi, décodeur…) → écarté, même sous
    // le libellé. Un mot générique (« RDV », « facture », « commande ») sur un contenu télécom ne crée PAS
    // de lien flotte. (Un carburant/péage ou un indice flotte fort désamorce l'exclusion.)
    if (T.RE_TELECOM.test(texte) && !T.RE_CARB_PEAGE.test(texte)) {
      return out({ domaine: 'horsflotte', action: 'ignore', confidence: 'haute', besoinIA: false,
        motif: 'Télécom / internet / mobile (fibre, box, opérateur) — hors flotte' });
    }
    // Pas de lien flotte établi ET pas de libellé de revue → écarté (règle GÉNÉRALE, pas une liste de mots).
    if (!force && !lienFlotte && T.RE_ACCIDENT_DECLARE.test(texte) && !T.RE_ACCIDENT_AUTRE.test(texte)) {
      return out({ domaine: 'inconnu', action: 'a_verifier', confidence: 'faible', besoinIA: true, bloque: true, motif: 'Le mail déclare un accident \u2014 nature à préciser' });
    }
    if (!force && !lienFlotte) {
      return out({ domaine: 'inconnu', action: 'ignore', confidence: 'faible', besoinIA: false,
        motif: 'Pas de lien flotte fiable (mot générique / expéditeur interne seul) — écarté' });
    }
    // Ici : soit un lien flotte (faible) est établi, soit le libellé de revue force la soumission → on
    //  poursuit vers les branches, TOUJOURS « à vérifier » (jamais d'action auto sans lien fort).
  }

  if (ancres.length) {
    const anc = ancres[ancres.length - 1];
    if (anc.type === 'amende') {
      // « payée » UNIQUEMENT si un PAIEMENT EST RÉELLEMENT PROUVÉ (reçu/justificatif), PAS une simple
      // DEMANDE de règlement ni un PDF joint (qui est souvent l'AVIS lui-même). Appartenir à un fil PP
      // ne suffit pas → une demande « à régler » reste « à vérifier » (ouvrir l'amende / vérifier l'avis).
      const payeA = T.RE_PAIEMENT.test(texte) && !T.RE_A_REGLER.test(texte);
      return out({ domaine: 'amende', action: payeA ? 'amende_payee' : 'a_verifier', refs: { numeroAvis, dossierId: anc.id },
        confidence: 'haute', bloque: !payeA, motif: payeA ? 'Justificatif de paiement (fil PP)' : 'Avis / réponse sur l’amende — à vérifier (pas un paiement prouvé)' });
    }
    if (anc.type === 'sinistre') {
      const indemn = T.RE_INDEMN.test(texte);
      return out({ domaine: 'sinistre', action: indemn ? 'a_verifier' : 'sinistre_piece', refs: { sinistreKey: anc.id },
        confidence: 'haute', bloque: indemn, motif: indemn ? 'Indemnisation / remboursement annoncé — à valider' : 'Pièce/réponse assureur à rattacher (fil PP)' });
    }
    if (anc.type === 'entretien' || anc.type === 'intervention') return T.classifyMaintenance(out, texte, plaques, ctx, pieces, { fil: anc.id });
    if (anc.type === 'relance') return out({ domaine: 'relance', action: 'a_verifier', refs: { dossierId: anc.id }, confidence: 'haute', bloque: true, motif: 'Réponse à une relance PP' });
  }

  if (numeroAvis && (T.RE_AMENDE.test(texte) || hasPdf || T.RE_PAIEMENT.test(texte))) {
    // « payée » seulement si un paiement est PROUVÉ (reçu/justificatif) et que ce n'est PAS une demande
    // « à régler ». Un PDF joint (l'avis) ne vaut jamais preuve de paiement.
    const paye = T.RE_PAIEMENT.test(texte) && !T.RE_A_REGLER.test(texte);
    return out({ domaine: 'amende', action: paye ? 'amende_payee' : 'a_verifier', refs: { numeroAvis }, confidence: 'haute', bloque: !paye,
      motif: paye ? 'Reçu/justificatif pour un avis connu' : 'Avis connu — à vérifier (ouvrir l’amende existante)' });
  }
  if (T.RE_AMENDE.test(texte)) {
    return out({ domaine: 'amende', action: 'a_verifier', confidence: 'faible', besoinIA: true, bloque: true, motif: 'Amende sans n° d’avis reconnu' });
  }

  // ⚠️ SINISTRE PRIORITAIRE sur FACTURE : un signal sinistre FORT (prise en charge, expertise, constat,
  // indemnisation, « sinistre ») route vers le DOSSIER SINISTRE, jamais vers la saisie de facture — même si
  // le mail mentionne une « future facture ». On privilégie la RÉFÉRENCE ASSUREUR du dossier (ex. AGH 10000001)
  // quand elle identifie un dossier de la société ; sinon la plaque ; sinon « à vérifier » (dossier à préciser).
  if (sinistreFort) {
    const byRef = T.refSinistreTrouve(texte, ctx.sinistres);
    const byPlaque = (ctx.sinistres || []).filter((s) => plaques.indexOf(T.normImmat(s.plaque)) !== -1);
    const indemn = T.RE_INDEMN.test(texte);
    const doss = byRef.length ? byRef : byPlaque;
    if (byRef.length === 1 && !indemn) {
      return out({ domaine: 'sinistre', action: 'sinistre_piece', refs: { sinistreKey: byRef[0].key }, dossiers: byRef,
        confidence: 'haute', bloque: false, motif: 'Pièce assureur rattachée par référence de dossier' });
    }
    if (doss.length === 1 && !indemn) {
      return out({ domaine: 'sinistre', action: 'sinistre_piece', refs: { sinistreKey: doss[0].key }, dossiers: doss,
        confidence: 'moyenne', bloque: false, motif: 'Pièce assureur rattachée par plaque (dossier unique)' });
    }
    return out({ domaine: 'sinistre', action: 'a_verifier', dossiers: doss,
      confidence: doss.length ? 'moyenne' : 'faible', besoinIA: !doss.length, bloque: true,
      motif: indemn ? 'Indemnisation / remboursement annoncé — à valider'
        : (doss.length > 1 ? 'Plusieurs dossiers sinistres possibles — à préciser'
          : 'Sinistre / prise en charge — dossier à préciser') });
  }

  // ASSURANCE annoncée par l'objet ou le nom d'une pièce, même accompagnée de sa facture : chaque pièce se traite pour elle-même
  // (le contrat dans Contrats, la facture d'assurance dans Factures). Le formulaire « facture de garage » n'y répond pas.
  // La facture d'un garage qui cite l'assurance, ou jointe avec une carte verte, reste une facture.
  const factureGarage = T.RE_FACTURE.test(sujet + ' ' + noms) && /r[eé]paration|carrosserie|garage|r[eé]vision|vidange|entretien|pneu|pare-brise|d[eé]pannage|atelier|werkstatt|inspektion|reparatur|repair|workshop|\btaller\b|officina|carrozzeria/i.test(texte) && !/factures? d['’ ]?assurance|beitragsrechnung|premium invoice/i.test(texte);
  // « Conditions générales de vente » ou « avenant » seuls ne suffisent pas : un garage en joint aussi à sa facture.
  if (T.RE_ASSURANCE.test(sujet + ' ' + noms) && T.RE_ASSURANCE_NOMMEE.test(sujet + ' ' + noms) && !factureGarage && !T.RE_LEASING.test(texte) && !sinistreFort && lienFlotte) {
    const p1 = plaques.length === 1;
    return out({ domaine: 'assurance', action: 'a_verifier', refs: { plaque: p1 ? plaques[0] : null }, confidence: 'moyenne', besoinIA: true, bloque: true,
      motif: 'Document d\u2019assurance (contrat / attestation / prime / avenant) \u2014 \u00e0 qualifier et rattacher' });
  }

  // FACTURE : une facture RÉELLE (pas une « facture à venir ») + un PDF joint → FORMULAIRE de scan manuel
  // (lecture IA du PDF + contrôle HT+TVA=TTC + anti-doublon FP.dupe à l'enregistrement). Une plaque reconnue
  // PROPOSE le véhicule ; sinon il reste à choisir. L'IA ne tourne PAS ici (triage = règles pures).
  if (factureReelle && lienFlotte && (hasPdf || plaques.length)) {
    const p1 = plaques.length === 1;
    return out({ domaine: 'facture', action: 'facture_saisir', refs: { plaque: plaques[0] || null },
      confidence: p1 ? 'moyenne' : 'faible', besoinIA: false, bloque: true,
      motif: plaques.length > 1 ? 'Facture — plusieurs véhicules cités, à préciser'
        : (p1 ? 'Facture reçue — véhicule proposé, à vérifier au formulaire' : 'Facture reçue — véhicule à préciser au formulaire') });
  }

  // LEASING : un contrat / une offre de leasing (LLD/LOA, loueur connu, restitution) SANS signal de sinistre
  // fort ni facture réelle → domaine « leasing » (à vérifier et enregistrer via le formulaire LLD prérempli).
  // Placé AVANT l'assurance car « avenant » seul matche aussi RE_ASSURANCE : un avenant de LEASING (avec LLD /
  // loueur / Ayvens…) doit rester leasing, pas assurance. Une « facture de loyer » réelle reste une facture.
  if (T.RE_LEASING.test(texte) && !sinistreFort && !factureReelle) {
    const pl1 = plaques.length === 1;
    return out({ domaine: 'leasing', action: 'a_verifier', refs: { plaque: pl1 ? plaques[0] : null },
      confidence: 'moyenne', besoinIA: true, bloque: true,
      motif: 'Contrat / offre de leasing (LLD) \u2014 \u00e0 v\u00e9rifier et enregistrer' });
  }

  // ASSURANCE : un document d'assurance (contrat, attestation, police, prime, avenant, échéance,
  // renouvellement, résiliation, conditions générales/particulières…) SANS signal de sinistre fort →
  // domaine « assurance » (à qualifier + rattacher au véhicule/contrat). JAMAIS « sinistre » (régression
  // vécue). La nature précise et les montants seront confirmés à la LECTURE du document (IA / scan).
  if (T.RE_ASSURANCE.test(texte) && !sinistreFort) {
    const p1 = plaques.length === 1;
    return out({ domaine: 'assurance', action: 'a_verifier', refs: { plaque: p1 ? plaques[0] : null },
      confidence: 'moyenne', besoinIA: true, bloque: true,
      motif: 'Document d\u2019assurance (contrat / attestation / prime / avenant) \u2014 \u00e0 qualifier et rattacher' });
  }

  // DOCUMENT CONDUCTEUR (permis / carte d'identité / titre de séjour / visite médicale) → domaine « conddoc »
  // (à classer dans une fiche conducteur, choisie/créée par l'utilisateur). Pas de plaque. Après assurance/
  // leasing/vehdoc, gardé !sinistreFort && !factureReelle.
  if (T.RE_CONDDOC.test(texte) && !sinistreFort && !factureReelle) {
    return out({ domaine: 'conddoc', action: 'a_verifier', confidence: 'moyenne', besoinIA: true, bloque: true,
      motif: 'Document conducteur (permis / identit\u00e9 / s\u00e9jour) \u2014 \u00e0 classer dans une fiche' });
  }

  // DOCUMENT VÉHICULE (carte grise / certificat de cession) sans signal sinistre/facture → domaine « vehdoc »
  // (à archiver dans la fiche + lire la carte grise). Après assurance/leasing (déjà consommés plus haut).
  if (T.RE_VEHDOC.test(texte) && !sinistreFort && !factureReelle) {
    const pd1 = plaques.length === 1;
    return out({ domaine: 'vehdoc', action: 'a_verifier', refs: { plaque: pd1 ? plaques[0] : null },
      confidence: 'moyenne', besoinIA: true, bloque: true,
      motif: 'Document v\u00e9hicule (carte grise / cession) \u2014 \u00e0 v\u00e9rifier et archiver' });
  }

  if (T.RE_SINISTRE.test(texteSin)) {
    const sinDoss = (ctx.sinistres || []).filter((s) => plaques.indexOf(T.normImmat(s.plaque)) !== -1);
    const indemn2 = T.RE_INDEMN.test(texte);
    if (sinDoss.length === 1 && !indemn2) {
      return out({ domaine: 'sinistre', action: 'sinistre_piece', refs: { sinistreKey: sinDoss[0].key }, dossiers: sinDoss,
        confidence: 'moyenne', bloque: false, motif: 'Réponse assureur rattachée par plaque (dossier unique)' });
    }
    return out({ domaine: 'sinistre', action: 'a_verifier', dossiers: sinDoss, confidence: 'faible', besoinIA: !sinDoss.length, bloque: true,
      motif: indemn2 ? 'Indemnisation / remboursement annoncé — à valider' : (sinDoss.length > 1 ? 'Plusieurs dossiers sinistres pour cette plaque' : 'Sinistre sans dossier identifié') });
  }

  // Maintenance : un terme auto-SPÉCIFIQUE (révision/garage/pneus/CT…) OU un « rdv » générique CORROBORÉ
  // (véhicule/garage, plaque, indice flotte). Un simple « RDV » sans aucun signal auto NE route PLUS vers
  // Maintenance (il retombe en « nature à préciser » ci-dessous) → fini le « RDV Fibre » classé RDV garage.
  if (T.RE_MAINT.test(texte) && (T.RE_MAINT_SPEC.test(texte) || autoCtx || fleetSpec || plaques.length)) {
    return T.classifyMaintenance(out, texte, plaques, ctx, pieces, {});
  }

  if (plaques.length || force) {
    return out({ domaine: 'inconnu', action: 'a_verifier', confidence: 'faible', besoinIA: true, bloque: true,
      motif: force ? 'Mail signalé par le libellé surveillé — nature à préciser' : 'Mail lié à un véhicule — nature à préciser' });
  }
  if (T.RE_SINISTRE.test(texte)) {
    return out({ domaine: 'inconnu', action: 'a_verifier', confidence: 'faible', besoinIA: true, bloque: true, motif: 'Le mail parle d\u2019accident ou de sinistre \u2014 nature à préciser' });
  }
  return out({ domaine: 'inconnu', action: 'ignore', confidence: 'faible', besoinIA: false, motif: 'Non lié à la flotte' });
};

// Requête de recherche Gmail (SOURCE UNIQUE, utilisée par le cron `run` ET le « Tester la config ») :
// toute la BOÎTE DE RÉCEPTION (`in:inbox`, quel que soit l'onglet Principale/Notifications/Forums)
// + libellé surveillé (label:"…", capté MÊME archivé), en EXCLUANT TOUJOURS Promotions et Réseaux
// sociaux. ⚠️ `in:inbox` (et non `category:primary`) : une facture peut arriver dans la boîte de
// réception sous un autre onglet que « Principale » — on la veut quand même. (Un mail ARCHIVÉ hors du
// libellé surveillé n'est, lui, pas repris : c'est un choix volontaire de l'utilisateur de le sortir.)
//   opts = { sinceUnix?, labelName? }
T.gmailQuery = (opts) => {
  opts = opts || {};
  const parts = ['-category:promotions', '-category:social'];
  if (opts.sinceUnix) parts.push('after:' + opts.sinceUnix);
  const name = opts.labelName ? String(opts.labelName).replace(/"/g, '') : '';
  // {a b} = OU dans Gmail : « dans la boîte de réception » OU « porte le libellé » (ce dernier capte l'archivé).
  parts.push(name ? '{in:inbox label:"' + name + '"}' : 'in:inbox');
  return parts.join(' ');
};

// Source d'un message (pour l'affichage du test) à partir de ses labelIds Gmail + l'ID du libellé surveillé.
T.sourceDe = (labels, watchLabelId) => {
  const L = (labels || []).map((x) => String(x));
  const primaire = L.indexOf('CATEGORY_PERSONAL') !== -1 || (L.indexOf('INBOX') !== -1 && !L.some((x) => /^CATEGORY_/.test(x)));
  const parLibelle = !!(watchLabelId && L.indexOf(String(watchLabelId)) !== -1);
  const src = [];
  if (primaire) src.push('Principale');
  if (parLibelle) src.push('Libellé');
  return src.join(' + ') || 'Boîte';
};

// simuler(msgs, ctx, ledger) — enchaîne idempotence + classify (banc de test / mode simulation).
T.simuler = (msgs, ctx, ledger) => {
  const seen = ledger || new Set();
  return (msgs || []).map((m) => {
    if (T.dejaTraite(m.id, null, seen)) return { id: m.id, skip: true, motif: 'déjà traité (idempotence)' };
    const d = T.classify(m, ctx);
    if (d.action !== 'ignore' && !d.bloque) { try { seen.add(T.cleIdempotence(m.id, null)); } catch (e) { /* noop */ } }
    d.id = m.id; d.skip = false; return d;
  });
};

// ── LECTURE DU PDF (plaque à l'INTÉRIEUR) : garde pur (testable) ───────────────────────────────────
//  Un mail peut être une facture/doc de flotte dont la SEULE plaque est DANS le PDF (ex. factures d'un
//  garage : objet « FACTURES » ou « CONTROLE VGP … », corps vide). Le tri par texte l'écarte (« pas de
//  lien flotte »). On autorise alors une lecture IA du PDF — mais SEULEMENT si le mail n'est pas déjà
//  clairement hors flotte (RH, bâtiment/IT, électricité/boutique) : on ne dépense pas l'IA pour rien, et
//  le mail n'entrera dans la file QUE si une plaque CONNUE est effectivement lue dans le PDF (cf. serveur).
//  Retourne true quand il FAUT tenter la lecture IA du PDF après un classement « ignore ».
T.besoinLecturePdf = (msg, decision) => {
  msg = msg || {}; decision = decision || {};
  if (decision.action !== 'ignore') return false;                 // déjà retenu → inutile
  const hasPdf = !!(msg.hasPdf || (msg.pdfs && msg.pdfs.length));
  if (!hasPdf) return false;                                      // pas de PDF → rien à lire
  // Si une plaque a DÉJÀ été trouvée dans le texte, le tri ne l'aurait pas « ignoré » → pas ce cas.
  const sujet = String(msg.subject || '');
  const noms = (msg.pdfs || []).map((p) => String(p.filename || '')).join('  ');
  const texte = [sujet, msg.snippet || '', msg.bodyText || '', msg.from || '', noms, noms.replace(/[_.]+/g, ' ')].join('  ');   // « constat_amiable.pdf » : \b ne voit pas le mot derrière un tiret bas
  // Clairement hors flotte → NE PAS dépenser l'IA (mêmes exclusions dures que le tri).
  if (T.RE_HORSFLOTTE.test(texte) && !T.RE_FLOTTE_SPEC.test(texte)) return false;
  if (T.RE_BATIMENT_IT.test(texte) && !T.RE_FLOTTE_SPEC.test(texte)) return false;
  if (T.RE_ELEC_BOUTIQUE.test(texte) && !T.RE_CARB_PEAGE.test(texte) && !T.RE_FLOTTE_SPEC.test(texte)) return false;
  return true;
};

// Identifiant déterministe d'une proposition (anti-doublon natif via la PK).
T.idFor = (messageId, n) => 'AV-' + String(messageId || 'x') + (n ? '-' + n : '');

// Construit la ligne gmail_a_verifier (PURE) à partir d'un message + sa décision.
T.buildProposal = (msg, decision, societe) => {
  msg = msg || {}; decision = decision || {};
  const ref = Object.assign({}, decision.refs || {});
  if (decision.statutRdv) ref.statutRdv = decision.statutRdv;
  delete ref.ancres; // on ne stocke pas le détail des ancres (bruit)
  return {
    id: T.idFor(msg.id),
    societe: societe || null,
    message_id: msg.id || null,
    thread_id: msg.threadId || null,
    from_email: msg.fromEmail || msg.from || null,
    objet: msg.subject || null,
    recu_le: msg.dateISO || null,
    extrait: (msg.snippet || '').slice(0, 500) || null,
    domaine: decision.domaine || 'inconnu',
    action: decision.action || 'a_verifier',
    dossier_ref: ref,
    pieces: decision.pieces || [],
    motif_blocage: decision.motif || null,
    statut: 'a_verifier',
    payload: { confidence: decision.confidence, besoinIA: decision.besoinIA, statutRdv: decision.statutRdv || null }
  };
};
