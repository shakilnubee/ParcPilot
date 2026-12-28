/* Test unitaire du moteur de tri Gmail (SOURCE UNIQUE supabase/functions/_shared/triage.mjs,
 * utilisée aussi par la fonction serveur gmail-actions en Deno).
 * Couvre les 8 scénarios imposés : mail flotte non libellé, mail archivé libellé,
 * mail vu dans les deux sources, réponse dans un fil déjà traité, mail RH, reçu
 * valide, RDV reporté, dossier ambigu. Pur, sans réseau. Exécuter : node tests/unit/gmail-triage.mjs
 */
import { T } from '../../supabase/functions/_shared/triage.mjs';

let ok = 0, ko = 0;
function check(label, cond, got) {
  if (cond) { ok++; console.log('✅', label); }
  else { ko++; console.log('❌', label, got !== undefined ? '\n   obtenu: ' + JSON.stringify(got) : ''); }
}

// Contexte flotte fictif
const ctx = {
  vehicules: [{ immat: 'ZZ-124-PJ' }, { immat: 'ZM-862-PY' }, { immat: 'AA-123-BB' }],
  amendes: [{ numeroAvis: '2610000000001' }, { numeroAvis: '9988776655443' }],
  sinistres: [
    { key: 'sin-aa123-01', plaque: 'AA-123-BB' },
    { key: 'sin-aa123-02', plaque: 'AA-123-BB' }, // 2 dossiers sur la même plaque → ambigu
    { key: 'sin-zm862-01', plaque: 'ZM-862-PY' },
  ],
};

// 1) Mail de flotte NON libellé — confirmation de RDV garage (véhicule connu)
let r = T.classify({
  id: 'm1', from: 'Garage Martin <contact@garage-martin.fr>',
  subject: 'Confirmation rendez-vous révision ZZ-124-PJ',
  snippet: 'Bonjour, nous confirmons votre rendez-vous pour la révision du véhicule ZZ-124-PJ le 2 décembre à 9h.',
}, ctx);
check('1. flotte non libellé → maintenance rdv_update confirme', r.domaine === 'maintenance' && r.action === 'rdv_update' && r.statutRdv === 'confirme' && !r.bloque, r);

// 2) Mail ARCHIVÉ avec le libellé « Parc Pilot », sans mot-clé flotte évident
r = T.classify({
  id: 'm2', from: 'compta@fournisseur-x.fr', subject: 'Votre document',
  snippet: 'Veuillez trouver le document demandé en pièce jointe.',
  labels: ['Parc Pilot'], hasPdf: true, pdfs: [{ filename: 'doc.pdf', attachmentId: 'A2' }],
}, ctx);
check('2. archivé + libellé Parc Pilot → jamais ignoré (à vérifier)', r.action === 'a_verifier' && r.domaine !== 'horsflotte', r);

// 3) Même mail vu dans la boîte ET sous le libellé (même messageId) → traité une seule fois
const sim3 = T.simuler([
  { id: 'dup1', subject: 'RDV révision ZZ-124-PJ confirmé', snippet: 'Nous confirmons le rendez-vous.' },
  { id: 'dup1', subject: 'RDV révision ZZ-124-PJ confirmé', snippet: 'Nous confirmons le rendez-vous.', labels: ['Parc Pilot'] },
], ctx);
check('3. vu dans les 2 sources → 2e occurrence ignorée (idempotence)', sim3[0].skip === false && sim3[1].skip === true, sim3);

// 4) Nouvelle réponse dans un fil DÉJÀ traité (nouveau messageId, même thread) → traitable
const ledger = new Set([T.cleIdempotence('old-msg', null)]);
const traiteAvant = T.dejaTraite('old-msg', null, ledger);
const traiteReponse = T.dejaTraite('new-reply', null, ledger);
check('4. réponse (nouveau messageId) dans un fil déjà traité → traitable', traiteAvant === true && traiteReponse === false, { traiteAvant, traiteReponse });

// 5) Mail RH / hors flotte → écarté, aucune IA
r = T.classify({
  id: 'm5', from: 'rh@societe-a.test', subject: 'Bulletin de paie novembre',
  snippet: 'Bonjour, votre bulletin de paie du mois de novembre est disponible.',
}, ctx);
check('5. mail RH → horsflotte, ignore, besoinIA=false', r.domaine === 'horsflotte' && r.action === 'ignore' && r.besoinIA === false, r);

// 6) Reçu valide : justificatif de paiement d'une amende (n° d'avis connu + PDF)
r = T.classify({
  id: 'm6', from: 'noreply@antai.gouv.fr', subject: 'Paiement de votre avis 2610 000 000 001',
  snippet: 'Votre paiement a bien été enregistré. Reçu en pièce jointe.',
  hasPdf: true, pdfs: [{ filename: 'recu.pdf', attachmentId: 'A6' }],
}, ctx);
check('6. reçu valide amende (avis connu) → amende_payee non bloqué', r.domaine === 'amende' && r.action === 'amende_payee' && !r.bloque && r.refs.numeroAvis === '2610000000001', r);

// 7) RDV reporté (véhicule connu)
r = T.classify({
  id: 'm7', from: 'Garage Martin <contact@garage-martin.fr>',
  subject: 'Report du rendez-vous ZM-862-PY',
  snippet: 'Bonjour, nous devons reporter le rendez-vous de révision à une nouvelle date : le 5 décembre.',
}, ctx);
check('7. RDV reporté → maintenance rdv_update reporte non bloqué', r.domaine === 'maintenance' && r.action === 'rdv_update' && r.statutRdv === 'reporte' && !r.bloque, r);

// 8) Dossier ambigu : réponse assureur avec UNE plaque qui a DEUX dossiers sinistres
r = T.classify({
  id: 'm8', from: 'gestion@assureur.fr', subject: 'Votre sinistre - véhicule AA-123-BB',
  snippet: 'Suite à votre déclaration de sinistre concernant le véhicule AA-123-BB, veuillez nous transmettre le constat.',
}, ctx);
check('8. plaque ambiguë (2 sinistres) → à vérifier, bloqué', r.domaine === 'sinistre' && r.action === 'a_verifier' && r.bloque === true && /plusieurs dossiers/i.test(r.motif), r);

// Bonus : proposition de créneau (pas une confirmation) → à vérifier, jamais de MAJ auto
r = T.classify({
  id: 'm9', from: 'garage@x.fr', subject: 'Révision ZZ-124-PJ',
  snippet: 'Je vous propose un créneau le mardi, êtes-vous disponible ?',
}, ctx);
check('bonus. proposition de créneau → a_verifier (pas de MAJ auto)', r.domaine === 'maintenance' && r.action === 'a_verifier' && r.bloque === true, r);

// Bonus : réponse sur un fil PP (ancre déterministe) → lien fort sans stockage
r = T.classify({
  id: 'm10', from: 'gestion@assureur.fr', subject: 'Re: Sinistre',
  snippet: 'Nous accusons réception de votre constat.',
  headers: { references: '<pp-sinistre-sin-zm862-01@parc-pilot.fr>' },
}, ctx);
check('bonus. ancre de fil PP → sinistre rattaché par fil', r.domaine === 'sinistre' && r.refs.sinistreKey === 'sin-zm862-01' && r.confidence === 'haute', r);

// 9) buildProposal : ligne gmail_a_verifier déterministe et complète (pour la file « À vérifier »)
const msg6 = { id: 'm6', fromEmail: 'noreply@antai.gouv.fr', subject: 'Paiement avis 2610 000 000 001', snippet: 'Reçu joint.', threadId: 't6', dateISO: '2026-11-25T09:00:00Z', hasPdf: true, pdfs: [{ filename: 'recu.pdf', attachmentId: 'A6' }] };
const dec6 = T.classify(msg6, ctx);
const prop = T.buildProposal(msg6, dec6, 'PXP');
check('9. buildProposal : id déterministe + société + action + ref avis',
  prop.id === 'AV-m6' && prop.societe === 'PXP' && prop.domaine === 'amende' && prop.action === 'amende_payee'
  && prop.dossier_ref.numeroAvis === '2610000000001' && prop.statut === 'a_verifier' && Array.isArray(prop.pieces) && prop.pieces.length === 1,
  prop);
check('9b. buildProposal : pas d’ancres bruitées dans dossier_ref', prop.dossier_ref.ancres === undefined, prop.dossier_ref);

// 10) FACTURE : « facture » + plaque reconnue → domaine facture, oriente vers le formulaire, PAS d'IA au tri
r = T.classify({
  id: 'm11', from: 'GARAGE EXEMPLE <compta@garage-exemple.fr>',
  subject: 'FACTURE MG 4 / ZZ-124-PJ', snippet: 'Bonjour, voici votre facture. Cordialement.',
  hasPdf: true, pdfs: [{ filename: 'Facture-F-2026-627.pdf', attachmentId: 'A11' }],
}, ctx);
check('10. facture + plaque → domaine facture, facture_saisir, véhicule proposé, besoinIA=false',
  r.domaine === 'facture' && r.action === 'facture_saisir' && r.refs.plaque === 'ZZ124PJ' && r.besoinIA === false && r.bloque === true, r);

// 10b) DURCI : un PDF nommé « Facture » SANS aucun indice flotte ne suffit PLUS → écarté.
r = T.classify({ id: 'm11b', from: 'compta@x.fr', subject: 'Votre facture', snippet: 'Facture en pièce jointe.', hasPdf: true, pdfs: [{ filename: 'Facture-2026-044.pdf', attachmentId: 'B' }] }, ctx);
check('10b. facture (PDF « Facture… ») sans AUCUN indice flotte → ignore (durci)', r.action === 'ignore', r);

// 10c) « facture » dans le corps mais PDF au nom générique (f.pdf), zéro contexte flotte → écarté (durcissement)
r = T.classify({ id: 'm11c', from: 'compta@x.fr', subject: 'Votre document', snippet: 'Facture en pièce jointe.', hasPdf: true, pdfs: [{ filename: 'f.pdf', attachmentId: 'B' }] }, ctx);
check('10c. « facture » seule + PDF générique + rien d’auto → ignore', r.action === 'ignore', r);

// 11) Libellé surveillé identifié par son ID Gmail (ctx.watchLabelId, propre à la société) → force
r = T.classify({
  id: 'm12', from: 'inconnu@x.fr', subject: 'Document', snippet: 'Pièce jointe.',
  labels: ['Label_42', 'INBOX'],
}, { ...ctx, watchLabelId: 'Label_42' });
check('11. libellé surveillé par ID → forcé (jamais ignoré)', r.action === 'a_verifier' && r.domaine !== 'horsflotte', r);

// 12) Exclusion PRIORITAIRE : mail en Promotions MÊME avec le libellé surveillé → ignoré
r = T.classify({
  id: 'm13', from: 'promo@shop.fr', subject: 'Facture -70% Black Friday ZZ-124-PJ',
  snippet: 'Votre facture promotionnelle, profitez-en !',
  labels: ['Label_42', 'CATEGORY_PROMOTIONS'], hasPdf: true, pdfs: [{ filename: 'promo.pdf', attachmentId: 'C' }],
}, { ...ctx, watchLabelId: 'Label_42' });
check('12. Promotions + libellé surveillé → exclu (priorité)', r.domaine === 'horsflotte' && r.action === 'ignore', r);

// 12b) Réseaux sociaux → exclu
r = T.classify({ id: 'm13b', from: 'x@linkedin.com', subject: 'Votre profil', snippet: '...', labels: ['CATEGORY_SOCIAL'] }, ctx);
check('12b. Réseaux sociaux → exclu', r.domaine === 'horsflotte' && r.action === 'ignore', r);

// 13) Commission de sécurité (bâtiment) avec « intervention » → ÉCARTÉ (pas de lien flotte)
r = T.classify({ id: 'm14', from: 'secretariat@mairie.fr', subject: 'Commission de sécurité - intervention prévue',
  snippet: 'Bonjour, une intervention de la commission de sécurité est prévue dans vos locaux.' }, ctx);
check('13. commission de sécurité → horsflotte/ignore', r.domaine === 'horsflotte' && r.action === 'ignore', r);

// 13b) Newsletter électroménager (« réparation / garantie ») → ÉCARTÉ (mot générique seul)
r = T.classify({ id: 'm15', from: 'news@electrodepot.fr', subject: '[Comme d’hab Friday] c’est lancé !',
  snippet: 'Profitez de notre service réparation et garantie sur tout le magasin.' }, ctx);
check('13b. newsletter « réparation » seule → ignore (pas d’indice flotte)', r.action === 'ignore', r);

// 13c) Mail informatique (« logiciel / maintenance ») → ÉCARTÉ
r = T.classify({ id: 'm16', from: 'support@editeur.fr', subject: 'Maintenance logicielle planifiée',
  snippet: 'La maintenance de votre logiciel et de votre serveur informatique aura lieu ce soir.' }, ctx);
check('13c. maintenance informatique → ignore', r.domaine === 'horsflotte' && r.action === 'ignore', r);

// 14) VRAI garage, objet vague, SANS plaque mais contexte véhicule → RETENU (à vérifier)
r = T.classify({ id: 'm17', from: 'contact@garage-dupont.fr', subject: 'Votre rendez-vous',
  snippet: 'Bonjour, nous confirmons le rendez-vous pour la révision de votre véhicule au garage.' }, ctx);
check('14. garage + véhicule (sans plaque) → retenu (maintenance, pas ignore)', r.domaine === 'maintenance' && r.action !== 'ignore', r);

// 14b) VRAIE amende ANTAI, objet vague, sans n° reconnu → RETENU
r = T.classify({ id: 'm18', from: 'noreply@antai.gouv.fr', subject: 'Votre avis',
  snippet: 'Vous avez reçu un avis de contravention pour excès de vitesse.' }, ctx);
check('14b. amende ANTAI (terme spécifique) → retenu', r.domaine === 'amende' && r.action !== 'ignore', r);

// 14c) Mail court « Voici votre facture » + PDF facture nommé avec plaque INCONNUE → retenu facture
r = T.classify({ id: 'm19', from: 'compta@fourn.fr', subject: 'Votre document', snippet: 'Voici votre facture.',
  hasPdf: true, pdfs: [{ filename: 'Facture-ZZ-999-ZZ-F-2026-001.pdf', attachmentId: 'P' }] }, ctx);
check('14c. mail court + PDF facture (plaque format dans le nom) → retenu facture', r.domaine === 'facture' && r.action !== 'ignore', r);

// 14d) Expéditeur connu (knownSenders) + 1 mot générique → retenu
r = T.classify({ id: 'm20', from: 'Garage Martin <contact@garage-martin.fr>', subject: 'Facture', snippet: 'Votre facture est disponible.' },
  { ...ctx, knownSenders: ['garage-martin.fr'] });
check('14d. expéditeur connu + « facture » → retenu', r.action !== 'ignore', r);

// 14e) Mot « facture » SEUL, expéditeur inconnu, aucun contexte → ignoré
r = T.classify({ id: 'm21', from: 'hello@mpg.football', subject: 'Il grandit si vite', snippet: 'Votre facture de la semaine.' }, ctx);
check('14e. « facture » seule, inconnu, zéro contexte auto → ignore', r.action === 'ignore', r);

// ========================================================================================
//  DURCISSEMENT FILTRE FACTURES — les factures hors flotte n'arrivent plus dans « À vérifier »
//  (« facture » + PDF + nom de société ne suffisent pas). Carburant/péage sans plaque = retenu.
// ========================================================================================
// F1) Crèche X (crèche) — facture + PDF « FACTURE » + société SOCIETE A, AUCUN lien flotte → ignore
r = T.classify({ id: 'f-creche', from: 'facturation@creche-exemple.fr', subject: 'Fwd: CRECHE-X - SOCIETE A - FACTURE N°FAC-0000001',
  snippet: 'Veuillez trouver votre facture en pièce jointe.', hasPdf: true, pdfs: [{ filename: 'CRECHE-X-FACTURE-FAC-0000001.pdf', attachmentId: 'B1' }] }, ctx);
check('F1. Crèche X (crèche, facture+PDF, aucun lien flotte) → ignore', r.action === 'ignore', r);

// F2) SCI (loyer immobilier) → ignore
r = T.classify({ id: 'f-sci', from: 'paul.exemple@societe-exemple.fr', subject: 'Fwd: reference I17/AF249 : SCi FIVE STARS 5888 / CO TJ MAX',
  snippet: 'Facture de loyer trimestriel SCI.', hasPdf: true, pdfs: [{ filename: 'Facture-SCI-FIVE-STARS.pdf', attachmentId: 'S1' }] }, ctx);
check('F2. SCI (loyer immobilier) → ignore', r.action === 'ignore', r);

// F3) Restaurant (Westfield) → ignore
r = T.classify({ id: 'f-resto', from: 'compta@fournisseur-y.fr', subject: 'Facture n°2026/1000001233 - SAS ZHAO PARLY - WESTFIELD PARLY 2',
  snippet: 'Votre facture restaurant du mois.', hasPdf: true, pdfs: [{ filename: 'facture-zhao-parly.pdf', attachmentId: 'R1' }] }, ctx);
check('F3. Restaurant (Westfield) → ignore', r.action === 'ignore', r);

// F4) DKV SANS plaque — fournisseur carburant reconnu par son CONTENU → retenu facture (société)
r = T.classify({ id: 'f-dkv', from: 'admin@societe-exemple.fr', subject: 'Fwd: Facture électronique 23.11.2026, Votre numéro client DKV4302800060',
  snippet: 'Facture DKV EURO SERVICE — cartes carburant de la flotte.', hasPdf: true, pdfs: [{ filename: 'DKV_FR_E-INVOICE_26-656273356-001.pdf', attachmentId: 'D1' }] }, ctx);
check('F4. DKV (carburant, sans plaque) → retenu facture (société)', r.domaine === 'facture' && r.action !== 'ignore', r);

// F5) TotalEnergies CARBURANT → retenu
r = T.classify({ id: 'f-total-carb', from: 'facture@totalenergies.fr', subject: 'Facture TotalEnergies — carte carburant',
  snippet: 'Votre relevé de carte carburant du mois (station-service).', hasPdf: true, pdfs: [{ filename: 'TotalEnergies-carburant.pdf', attachmentId: 'T1' }] }, ctx);
check('F5. TotalEnergies CARBURANT → retenu facture', r.domaine === 'facture' && r.action !== 'ignore', r);

// F6) TotalEnergies ÉLECTRICITÉ pour une boutique → écarté (même fournisseur, mais hors carburant/péage)
r = T.classify({ id: 'f-total-elec', from: 'facture@totalenergies.fr', subject: 'Facture TotalEnergies — électricité boutique',
  snippet: "Votre facture d'électricité (kWh) pour votre magasin.", hasPdf: true, pdfs: [{ filename: 'TotalEnergies-electricite-boutique.pdf', attachmentId: 'T2' }] }, ctx);
check('F6. TotalEnergies ÉLECTRICITÉ (boutique) → ignore (hors flotte)', r.action === 'ignore', r);

// F7) Garage avec contexte auto (plaque seulement dans le PDF) → retenu facture, véhicule à préciser
r = T.classify({ id: 'f-garage', from: 'compta@garage-x.fr', subject: 'Facture réparation garage',
  snippet: 'Facture de réparation effectuée au garage, détails en pièce jointe.', hasPdf: true, pdfs: [{ filename: 'facture-reparation.pdf', attachmentId: 'G1' }] }, ctx);
check('F7. Garage (contexte auto ; plaque dans le PDF) → retenu (à préciser)', r.action !== 'ignore', r);

// ========================================================================================
//  FAUX POSITIF « factures orange » (27/11/2026) — un expéditeur INTERNE connu NE SUFFIT PAS
//  Cause réelle (prod) : les ~50 conducteurs PXP partagent le domaine @societe-exemple.fr → tout
//  expéditeur interne est « connu » ; « facture » + PDF + expéditeur connu passait la garde.
// ========================================================================================
const ctxInterne = { ...ctx, knownSenders: ['societe-exemple.fr', 'garage-dupont.fr'] };

// O1) Le cas EXACT : interne (conducteur) + « facture » + PDF, AUCUN contexte auto → ignore
r = T.classify({ id: 'o-orange', from: 'Paul EXEMPLE <paul.exemple@societe-exemple.fr>', fromEmail: 'paul.exemple@societe-exemple.fr',
  subject: 'factures orange', snippet: 'il manque beaucoup de factures orange', bodyText: 'il manque beaucoup de factures orange -- Paul EXEMPLE Directeur Administratif',
  hasPdf: true, pdfs: [{ filename: 'orange.pdf', attachmentId: 'O1' }] }, ctxInterne);
check('O1. « factures orange » (interne connu, sans contexte auto) → ignore', r.action === 'ignore' && r.domaine !== 'facture', r);

// O2) GÉNÉRAL (pas juste « Orange ») : interne + « facture » + PDF, autre sujet hors flotte → ignore
r = T.classify({ id: 'o-tel', from: 'compta@societe-exemple.fr', fromEmail: 'compta@societe-exemple.fr',
  subject: 'factures téléphonie', snippet: 'Les factures de téléphonie du trimestre.', hasPdf: true, pdfs: [{ filename: 'telephonie.pdf', attachmentId: 'O2' }] }, ctxInterne);
check('O2. interne + « facture » + PDF (hors flotte, cas général) → ignore', r.action === 'ignore', r);

// O3) Même mail SOUS le libellé « 09. Voiture » (force) : ne devient PAS une facture à saisir (PDF présélectionné)
r = T.classify({ id: 'o-orange-lbl', from: 'paul.exemple@societe-exemple.fr', fromEmail: 'paul.exemple@societe-exemple.fr',
  subject: 'factures orange', snippet: 'il manque beaucoup de factures orange', hasPdf: true, pdfs: [{ filename: 'orange.pdf', attachmentId: 'O3' }],
  labels: ['Label_09', 'INBOX'] }, { ...ctxInterne, watchLabelId: 'Label_09' });
check('O3. « factures orange » SOUS le libellé → pas de facture_saisir (nature à préciser)', r.domaine !== 'facture' && r.action !== 'facture_saisir', r);

// O4) RÉGRESSION — vraie facture de garage CONNU + contexte véhicule (plaque seulement dans le PDF) → retenu facture
r = T.classify({ id: 'o-garage', from: 'Garage Dupont <compta@garage-dupont.fr>', fromEmail: 'compta@garage-dupont.fr',
  subject: 'Facture', snippet: 'Facture de réparation de votre véhicule effectuée au garage.', hasPdf: true, pdfs: [{ filename: 'facture.pdf', attachmentId: 'O4' }] }, ctxInterne);
check('O4. garage connu + contexte véhicule (plaque dans le PDF) → retenu facture', r.domaine === 'facture' && r.action !== 'ignore', r);

// O5) RÉGRESSION — DKV sans plaque → retenu facture (société), « véhicule à préciser »
r = T.classify({ id: 'o-dkv', from: 'admin@societe-exemple.fr', fromEmail: 'admin@societe-exemple.fr',
  subject: 'Facture DKV — cartes carburant', snippet: 'Relevé DKV des cartes carburant de la flotte.', hasPdf: true, pdfs: [{ filename: 'DKV.pdf', attachmentId: 'O5' }] }, ctxInterne);
check('O5. DKV (carburant) sans plaque → retenu facture', r.domaine === 'facture' && r.action !== 'ignore', r);

// O6) RÉGRESSION — réponse à une relance de révision (fil PP entretien) → retenu maintenance
r = T.classify({ id: 'o-rev', from: 'jean@societe-exemple.fr', fromEmail: 'jean@societe-exemple.fr', subject: 'Re: Révision à planifier',
  snippet: "D'accord pour le 14 mars à 9h30 au garage.", headers: { references: '<pp-entretien-ZZ124PJ@parc-pilot.fr>' } }, ctxInterne);
check('O6. réponse à une relance de révision (fil PP) → retenu maintenance', r.domaine === 'maintenance' && r.action !== 'ignore', r);

// ========================================================================================
//  BUG 3 (30/11/2026) — un AVIS À RÉGLER (demande de paiement) ≠ preuve de paiement
//  Un PDF (= l'avis) dans un fil PP amende ne doit PAS passer l'amende « payée ».
// ========================================================================================
// B3a) Fil PP amende + PDF + texte « à régler » → amende a_verifier (PAS amende_payee)
r = T.classify({ id: 'b3a', from: 'contraventions@parc-pilot.fr', subject: 'CONTRAVENTION 13 2 000 000 007 57',
  snippet: 'Contravention a regler. Merci d en effectuer le reglement, puis de transmettre le justificatif.',
  hasPdf: true, pdfs: [{ filename: 'avis-13 2 000 000 007 57.pdf', attachmentId: 'A' }],
  headers: { references: '<pp-amende-AM-x1@parc-pilot.fr>' } }, ctx);
check('B3a. avis à régler (fil PP + PDF) → amende a_verifier, PAS payee', r.domaine === 'amende' && r.action === 'a_verifier', r);

// B3b) N° d'avis CONNU + PDF mais demande « à régler » → a_verifier (pas payee)
r = T.classify({ id: 'b3b', from: 'noreply@antai.gouv.fr', subject: 'Avis de paiement 2610 000 000 001',
  snippet: 'Votre avis de paiement : montant à régler. Avis de contravention en pièce jointe.',
  hasPdf: true, pdfs: [{ filename: 'avis.pdf', attachmentId: 'B' }] }, ctx);
check('B3b. avis connu « à régler » + PDF → a_verifier (pas payee)', r.domaine === 'amende' && r.action === 'a_verifier', r);

// B3c) VRAI justificatif (paiement effectué) dans un fil PP amende → amende_payee (préservé)
r = T.classify({ id: 'b3c', from: 'conducteur@societe-a.test', subject: 'Re: Contravention — justificatif',
  snippet: 'Bonjour, voici le reçu : paiement effectué et enregistré. Bien regle.',
  hasPdf: true, pdfs: [{ filename: 'recu-paiement.pdf', attachmentId: 'C' }],
  headers: { references: '<pp-amende-AM-x1@parc-pilot.fr>' } }, ctx);
check('B3c. vrai justificatif (paiement effectué, fil PP) → amende_payee', r.domaine === 'amende' && r.action === 'amende_payee', r);

// ─────────────────────────────────────────────────────────────────────────────
//  SINISTRE vs FACTURE (bug Verspieren 02/12/2026) + exclusion des sorties Parc Pilot
// ─────────────────────────────────────────────────────────────────────────────
const ctxV = {
  vehicules: [{ immat: 'ZZ-216-ZE' }, { immat: 'ZM-862-PY' }],
  amendes: [],
  sinistres: [
    { key: 'sin-zz216-AGH', plaque: 'ZZ-216-ZE', refAssureur: 'AGH 10000001' },
    { key: 'sin-zm862-01', plaque: 'ZM-862-PY' },
  ],
};
const verspieren = {
  id: 'vsp1', from: 'Verspieren <gestion@courtier-exemple.fr>', fromEmail: 'gestion@courtier-exemple.fr',
  subject: 'prise en charge avec expertise photos a distance - ZZ-216-ZE N°AGH 10000001',
  snippet: "Bonjour, Veuillez trouver ci-joint notre prise en charge avec expertise photos a distance. De plus, nous vous invitons à libeller la future facture des réparations au nom du client, nous transmettre un état estimatif.",
  hasPdf: true, pdfs: [{ filename: 'DEVIS.pdf', attachmentId: 'V1' }, { filename: 'PEC AVEC EAD.PDF', attachmentId: 'V2' }],
};

// V1) Le cas EXACT : classé SINISTRE (jamais facture), rattaché au dossier par la référence AGH 10000001
r = T.classify(verspieren, ctxV);
check('V1. Verspieren prise en charge → sinistre (pas facture)', r.domaine === 'sinistre' && r.domaine !== 'facture' && r.action !== 'facture_saisir', r);
check('V1b. Verspieren rattaché au dossier par référence AGH', r.refs && r.refs.sinistreKey === 'sin-zz216-AGH', r);

// V2) Type suggéré PAR PIÈCE : DEVIS.pdf → devis ; PEC AVEC EAD.PDF → prise en charge
const tDevis = (r.pieces || []).find((p) => p.filename === 'DEVIS.pdf');
const tPec = (r.pieces || []).find((p) => /PEC/i.test(p.filename));
check('V2. DEVIS.pdf → type devis', tDevis && tDevis.type === 'devis', tDevis);
check('V2b. PEC AVEC EAD.PDF → type prise_en_charge', tPec && tPec.type === 'prise_en_charge', tPec);

// V3) Même mail SANS dossier connu (sinistres vides) → reste SINISTRE « à vérifier » (surtout pas facture)
r = T.classify(verspieren, { ...ctxV, sinistres: [] });
check('V3. Verspieren sans dossier → sinistre à vérifier (pas facture)', r.domaine === 'sinistre' && r.action === 'a_verifier', r);

// V4) RÉGRESSION — une VRAIE facture de garage (pièce « facture.pdf ») reste bien une facture
r = T.classify({
  id: 'fact1', from: 'Garage <compta@garage-dupont.fr>', fromEmail: 'compta@garage-dupont.fr',
  subject: 'Facture n°2026-114 — ZZ-216-ZE', snippet: 'Veuillez trouver ci-joint la facture de la révision de votre véhicule ZZ-216-ZE.',
  hasPdf: true, pdfs: [{ filename: 'facture-2026-114.pdf', attachmentId: 'F1' }],
}, ctxV);
check('V4. vraie facture (n° + facture.pdf) → facture_saisir', r.domaine === 'facture' && r.action === 'facture_saisir', r);

// V5) « future facture » SEULE (sans signal sinistre fort) → PAS le parcours facture
r = T.classify({
  id: 'ff1', from: 'client@exemple.fr', fromEmail: 'client@exemple.fr',
  subject: 'Réparations ZZ-216-ZE', snippet: 'Merci de libeller la future facture des réparations au nom du client.',
  hasPdf: true, pdfs: [{ filename: 'note.pdf', attachmentId: 'FF1' }],
}, ctxV);
check('V5. « future facture » seule → pas de facture_saisir', r.action !== 'facture_saisir', r);

// V6) E-MAIL SORTANT Parc Pilot (copie reçue) → IGNORÉ (ne crée pas d'entrée « à qualifier »)
r = T.classify({
  id: 'out1', from: 'PXP <gestion@societe-exemple.fr>', fromEmail: 'gestion@societe-exemple.fr',
  subject: 'Relevé kilométrique — ZP-356-GS', snippet: 'Bonjour, merci d’indiquer le kilométrage actuel de ton véhicule ZP-356-GS.',
  ppOutgoing: true,
}, { vehicules: [{ immat: 'ZP-356-GS' }], amendes: [], sinistres: [] });
check('V6. e-mail sortant Parc Pilot (ppOutgoing) → ignore', r.action === 'ignore' && r.domaine === 'horsflotte', r);

// V6b) Une VRAIE réponse d'un salarié dans le même fil (sans ppOutgoing) reste éligible
r = T.classify({
  id: 'rep1', from: 'Lucie <lucie@societe-exemple.fr>', fromEmail: 'lucie@societe-exemple.fr',
  subject: 'Re: Relevé kilométrique — ZP-356-GS', snippet: 'Bonjour, le compteur affiche 45200 km pour ZP-356-GS.',
}, { vehicules: [{ immat: 'ZP-356-GS' }], amendes: [], sinistres: [] });
check('V6b. réponse salarié (sans ppOutgoing) → PAS ignorée', r.action !== 'ignore' || r.domaine !== 'horsflotte', r);

// V7) sinistre fort, 2 dossiers sur la plaque, pas de référence → à vérifier (choix)
r = T.classify({
  id: 'sin2', from: 'assureur@axa.fr', fromEmail: 'assureur@axa.fr',
  subject: 'Expertise sinistre AA-123-BB', snippet: 'Suite au sinistre, une expertise est programmée pour AA-123-BB.',
}, ctx);
check('V7. sinistre fort + 2 dossiers plaque → a_verifier', r.domaine === 'sinistre' && r.action === 'a_verifier', r);

// V8) ULYS / VINCI AUTOROUTES — facture télépéage SANS plaque dans le mail → doit être RETENUE (domaine facture).
r = T.classify({
  id: 'ulys1', from: 'Facturation Vinci Autoroutes <noreply@vinci-autoroutes.com>', fromEmail: 'noreply@vinci-autoroutes.com',
  subject: 'Votre facture de télépéage', snippet: 'Veuillez trouver votre facture ci-jointe.',
  pdfs: [{ filename: 'Facture_MK01000001.pdf', attachmentId: 'a1' }], hasPdf: true,
}, ctx);
check('V8. facture Vinci Autoroutes (domaine) + PDF → facture_saisir, fournisseur Ulys', r.domaine === 'facture' && r.action === 'facture_saisir' && r.refs.fournisseur === 'Ulys', r);

// V8b) Relevé Ulys mentionné dans l'objet + PDF → facture.
r = T.classify({
  id: 'ulys2', from: 'Ulys <service@ulys.com>', fromEmail: 'service@ulys.com',
  subject: 'Relevé Ulys du mois', snippet: 'Votre relevé mensuel.', pdfs: [{ filename: 'releve.pdf', attachmentId: 'a2' }], hasPdf: true,
}, ctx);
check('V8b. relevé Ulys (objet) + PDF → facture', r.domaine === 'facture' && r.action === 'facture_saisir', r);

// V8c) Pub Ulys SANS PDF → reste ignorée (pas de faux positif marketing).
r = T.classify({
  id: 'ulys3', from: 'Ulys <promo@ulys.com>', fromEmail: 'promo@ulys.com',
  subject: 'Offre spéciale abonnement', snippet: 'Profitez de -20%.', pdfs: [], hasPdf: false,
}, ctx);
check('V8c. pub Ulys sans PDF → ignorée (pas facture)', r.action === 'ignore' && r.domaine !== 'facture', r);

// V8d) CAS RÉEL : objet réduit à « ULYS », PDF « MK… », corps SANS le mot facture/relevé/péage →
//      doit tout de même être reconnu comme facture Ulys (sender + PDF suffisent ; n°/période lus dans le PDF).
r = T.classify({
  id: 'ulys4', from: 'ULYS <noreply@ulys.com>', fromEmail: 'noreply@ulys.com',
  subject: 'ULYS', snippet: 'Bonjour, votre document est disponible.',
  pdfs: [{ filename: 'MK01000001_633443376.pdf', attachmentId: 'a4' }], hasPdf: true,
}, ctx);
check('V8d. « ULYS » + PDF (sans mot-clé) → facture Ulys', r.domaine === 'facture' && r.action === 'facture_saisir' && r.refs && r.refs.fournisseur === 'Ulys', r);

// V8e) Ulys dans l'onglet PROMOTIONS (pub), même avec un PDF → reste écartée (l'exclusion Promotions prime).
r = T.classify({
  id: 'ulys5', from: 'ULYS <promo@ulys.com>', fromEmail: 'promo@ulys.com',
  subject: 'ULYS — offre', snippet: 'Abonnez-vous.', labels: ['CATEGORY_PROMOTIONS'],
  pdfs: [{ filename: 'pub.pdf', attachmentId: 'a5' }], hasPdf: true,
}, ctx);
check('V8e. Ulys en Promotions + PDF → écartée (promo prime)', r.action === 'ignore' && r.domaine === 'horsflotte', r);

// ── TOTALENERGIES carburant flotte (carte GR / Total Fleet) — cas réel 15/12 ─────────────────────────
// V9) Facture carburant Total, expéditeur INTERNE, objet générique « Factures Total », SANS plaque, 2 PDF
//     nommés « TF…FAC…_OC.pdf » → doit être reconnu facture Total (le NOM du PDF est le marqueur fiable ;
//     avant : « Pas de lien flotte fiable » → écarté à tort).
r = T.classify({
  id: 'tot1', from: 'Lea EXEMPLE <lea.exemple@societe-exemple.fr>', fromEmail: 'lea.exemple@societe-exemple.fr',
  subject: 'Factures Total 30/11/2026', snippet: 'Voici les factures Total. Bien à toi.', bodyText: 'Voici les factures Total. Bien à toi.',
  hasPdf: true, pdfs: [
    { filename: 'TF10000001_20260131FAC000664_F1000004_OC.pdf', attachmentId: 'a1' },
    { filename: 'TF10000001_20261115FAC004592_K1000003_OC.pdf', attachmentId: 'a2' }]
}, ctx);
check('V9a. facture carburant Total (nom PDF TF…FAC…_OC) → facture, fournisseur TotalEnergies', r.domaine === 'facture' && r.action === 'facture_saisir' && r.refs && r.refs.fournisseur === 'TotalEnergies', r);
check('V9b. … NON écartée (plus « pas de lien flotte »)', r.action !== 'ignore', r);

// V9c) Texte « Total Fleet / carte GR » (sans le nom TF) + PDF → facture Total aussi.
r = T.classify({ id: 'tot2', from: 'compta@x.fr', subject: 'Relevé Total Fleet carte GR', snippet: 'Votre relevé carburant.', bodyText: 'Relevé TotalEnergies Fleet — carte GR, carburant.', hasPdf: true, pdfs: [{ filename: 'releve.pdf', attachmentId: 'b1' }] }, ctx);
check('V9c. texte « Total Fleet / carte GR » + PDF → facture Total', r.domaine === 'facture' && r.refs && r.refs.fournisseur === 'TotalEnergies', r);

// V9d) ANTI-FAUX-POSITIF : facture d'ÉLECTRICITÉ TotalEnergies (kWh) → reste écartée (pas le format carburant).
r = T.classify({ id: 'tot3', from: 'TotalEnergies <noreply@totalenergies.fr>', subject: 'Votre facture Total', snippet: 'Facture électricité.', bodyText: 'Votre facture d\'électricité (kWh), point de livraison.', hasPdf: true, pdfs: [{ filename: 'facture-elec.pdf', attachmentId: 'c1' }] }, ctx);
check('V9d. facture électricité TotalEnergies → PAS facture carburant (écartée)', !(r.domaine === 'facture' && r.refs && r.refs.fournisseur === 'TotalEnergies'), r);

// ── Plaque dans le CORPS (au-delà du snippet) + lecture PDF (besoinLecturePdf) ───────────────────────

// P1) Facture d'un garage, objet « FACTURES », corps court SANS plaque, PDF joint → le TEXTE ne donne pas
//     de lien flotte → « ignore », MAIS c'est un candidat à la lecture IA du PDF (besoinLecturePdf = true).
let pf = { id: 'cw1', from: 'Alpha Monde <alphamonde@gmail.com>', fromEmail: 'alphamonde@gmail.com',
  subject: 'FACTURES', snippet: 'Bonjour, Voici vos factures. Cordialement', bodyText: 'Bonjour, Voici vos factures. Cordialement',
  hasPdf: true, pdfs: [{ filename: 'facture.pdf', attachmentId: 'a1' }] };
r = T.classify(pf, ctx);
check('P1a. facture garage sans plaque dans le texte → ignore (pas de lien flotte)', r.action === 'ignore', r);
check('P1b. … mais candidat à la lecture IA du PDF', T.besoinLecturePdf(pf, r) === true);

// P2) Même mail APRÈS lecture IA : la plaque connue lue dans le PDF est réinjectée dans le corps → re-tri
//     → le mail ENTRE dans la file (facture, véhicule proposé). (Simule la réinjection faite par le serveur.)
r = T.classify(Object.assign({}, pf, { bodyText: pf.bodyText + ' [plaque] AA-123-BB' }), ctx);
check('P2. plaque PDF réinjectée → facture à vérifier (plus ignoré)', r.action !== 'ignore' && (r.domaine === 'facture' || r.refs.plaque), r);

// P3) Variante avec ESPACES puis TIRETS : même résultat (normImmat).
['AA 123 BB', 'aa-123-bb', 'AA123BB'].forEach((variante, i) => {
  const rr = T.classify(Object.assign({}, pf, { bodyText: pf.bodyText + ' [plaque] ' + variante }), ctx);
  check('P3.' + (i + 1) + ' variante « ' + variante + ' » → plaque reconnue (non ignoré)', rr.action !== 'ignore', rr);
});

// P4) CONTROLE VGP … IVECO : aucun terme flotte reconnu, corps sans plaque, PDF → ignore + candidat IA.
const vgp = { id: 'cw2', from: 'Alpha Monde <alphamonde@gmail.com>', fromEmail: 'alphamonde@gmail.com',
  subject: 'CONTROLE VGP NON CONFORME HAYON IVECO', snippet: 'À la suite de la vérification générale périodique (VGP)…',
  bodyText: 'À la suite de la vérification générale périodique (VGP) obligatoire tous les six mois…',
  hasPdf: true, pdfs: [{ filename: 'rapport.pdf', attachmentId: 'a2' }] };
r = T.classify(vgp, ctx);
check('P4a. VGP IVECO sans plaque → ignore', r.action === 'ignore', r);
check('P4b. … candidat à la lecture IA du PDF', T.besoinLecturePdf(vgp, r) === true);
r = T.classify(Object.assign({}, vgp, { bodyText: vgp.bodyText + ' [plaque] ZM-862-PY' }), ctx);
check('P4c. plaque PDF réinjectée → remonte (nature à préciser / véhicule)', r.action !== 'ignore', r);

// P5) HORS FLOTTE : newsletter RH avec un PDF → PAS candidat à la lecture IA (on ne dépense pas l'IA).
const rh = { id: 'rh1', from: 'RH <rh@societe.fr>', subject: 'Bulletin de paie', snippet: 'Votre fiche de paie est disponible.',
  bodyText: 'Votre bulletin de paie du mois est en pièce jointe.', hasPdf: true, pdfs: [{ filename: 'paie.pdf', attachmentId: 'a3' }] };
r = T.classify(rh, ctx);
check('P5a. bulletin de paie + PDF → ignore (RH)', r.action === 'ignore' && r.domaine === 'horsflotte', r);
check('P5b. … PAS candidat à la lecture IA du PDF (hors flotte)', T.besoinLecturePdf(rh, r) === false);

// P6) Facture d'ÉLECTRICITÉ boutique + PDF → ignore ET pas candidat IA (sauf carburant/péage).
const elec = { id: 'el1', from: 'TotalEnergies <noreply@totalenergies.fr>', subject: 'Votre facture d\'électricité',
  snippet: 'Facture électricité de votre boutique.', bodyText: 'Votre facture d\'électricité (kWh) pour la boutique.',
  hasPdf: true, pdfs: [{ filename: 'facture-elec.pdf', attachmentId: 'a4' }] };
r = T.classify(elec, ctx);
check('P6a. facture électricité boutique → ignore', r.action === 'ignore', r);
check('P6b. … PAS candidat à la lecture IA du PDF', T.besoinLecturePdf(elec, r) === false);

// P7) Mail SANS PDF et sans plaque → pas candidat IA (rien à lire).
const noPdf = { id: 'np1', from: 'x@y.fr', subject: 'Information', snippet: 'Bonjour', bodyText: 'Bonjour.' };
r = T.classify(noPdf, ctx);
check('P7. sans PDF → besoinLecturePdf = false', T.besoinLecturePdf(noPdf, r) === false);

// ── Requête Gmail : toute la boîte de réception (in:inbox), pas seulement l'onglet « Principale » ─────
(() => {
  const q = T.gmailQuery({ sinceUnix: 1700000000, labelName: '09. Voiture' });
  check('Q1. requête = in:inbox OU libellé surveillé (plus category:primary)', /\{in:inbox label:"09\. Voiture"\}/.test(q) && !/category:primary/.test(q), q);
  check('Q2. exclut toujours Promotions + Réseaux sociaux', /-category:promotions/.test(q) && /-category:social/.test(q), q);
  check('Q3. plancher de date pris en compte', /after:1700000000/.test(q), q);
  const q2 = T.gmailQuery({});
  check('Q4. sans libellé → in:inbox (boîte de réception)', /\bin:inbox\b/.test(q2) && !/category:primary/.test(q2), q2);
})();

// ── TÉLÉCOM / INTERNET hors flotte (14/12/2026) : un expéditeur INTERNE connu + un mot générique
//    (« RDV », « facture », « commande ») sur un contenu TÉLÉCOM ne doit PAS remonter, même sous le libellé.
(() => {
  const interne = 'marc.exemple@societe-exemple.fr';
  const ctxT = { vehicules: [{ immat: 'ZG-188-CB' }], amendes: [], sinistres: [],
    knownSenders: { emails: [interne], domaines: [] }, watchLabelId: 'Label_9' };
  const forced = ['INBOX', 'Label_9'];   // libellé surveillé appliqué
  const cl = (o) => T.classify(Object.assign({ id: o.id || 't', fromEmail: o.from, labels: forced, pdfs: o.pdfs || [], hasPdf: !!(o.pdfs && o.pdfs.length) }, o), ctxT);

  let d = cl({ from: interne, subject: 'Fwd: C\'est important pour votre RDV Fibre', bodyText: 'Pré rendez-vous : installation de la box + 2 répéteurs wifi, décodeurs télé.' });
  check('T1. RDV Fibre (interne, labellisé, sans PDF) → hors flotte ignore', d.domaine === 'horsflotte' && d.action === 'ignore', d);
  check('T1b. … motif télécom', /T[eé]l[eé]com|internet|fibre/i.test(d.motif), d.motif);

  d = cl({ from: interne, subject: 'Fwd: Activez votre compte Orange', bodyText: 'Activez votre compte Orange pour gérer votre offre internet.' });
  check('T2. compte Orange (interne, labellisé) → hors flotte ignore', d.domaine === 'horsflotte' && d.action === 'ignore', d);

  d = cl({ from: interne, subject: 'Fwd: Confirmation de commande Internet', bodyText: 'Votre commande internet est confirmée. Facture jointe.', pdfs: [{ filename: 'recap.pdf', attachmentId: 'a1' }, { filename: 'facture-orange.pdf', attachmentId: 'a2' }] });
  check('T3. commande Internet + 2 PDF (interne, labellisé) → hors flotte ignore', d.domaine === 'horsflotte' && d.action === 'ignore', d);

  // Un « RDV » générique d'un interne SANS aucun signal auto ne route plus vers Maintenance (ni télécom).
  d = cl({ from: interne, subject: 'Fwd: RDV lundi', bodyText: 'On se voit lundi pour le rendez-vous.' });
  check('T4. « RDV » générique interne (ni auto ni télécom) → PAS maintenance', d.domaine !== 'maintenance', d);

  // DOIVENT REMONTER : un vrai RDV garage (plaque ou contexte auto) reste retenu.
  d = cl({ from: 'garage@ex.fr', subject: 'RDV révision ZG-188-CB', bodyText: 'Rendez-vous révision du véhicule ZG-188-CB mardi.' });
  check('T5. RDV garage + plaque → maintenance (retenu)', d.domaine === 'maintenance', d);
  d = cl({ from: 'garage@ex.fr', subject: 'RDV pour votre véhicule', bodyText: 'Rendez-vous pour la révision de votre véhicule au garage.' });
  check('T6. RDV + contexte auto (véhicule/garage) → maintenance (retenu)', d.domaine === 'maintenance', d);

  // 3 factures garage, plaques UNIQUEMENT dans les PDF → classé ignore MAIS candidat lecture IA du PDF.
  const m3 = { id: 'f3', fromEmail: 'alphamonde@gmail.com', subject: 'FACTURES', bodyText: 'Bonjour, ci-joint.', labels: ['INBOX'], pdfs: [{ filename: 'F-634.pdf' }, { filename: 'F-635.pdf' }, { filename: 'F-636.pdf' }], hasPdf: true };
  const d3 = T.classify(m3, ctxT);
  check('T7. 3 factures garage (texte générique) → lecture IA du PDF demandée (plaque lue dedans)', T.besoinLecturePdf(m3, d3) === true, d3);

  // Un carburant/péage désamorce l'exclusion télécom (ex. « réseau » dans un relevé carte carburant).
  d = cl({ from: interne, subject: 'Relevé carte carburant', bodyText: 'Relevé mensuel carte carburant DKV — réseau stations.' });
  check('T8. carburant/péage non écarté par le filtre télécom', d.domaine !== 'horsflotte' || !/T[eé]l[eé]com/i.test(d.motif || ''), d);
})();

// ════════════════════════════════════════════════════════════════════════════════════════
//  ASSURANCE vs SINISTRE (bug 22/12/2026) — un DOCUMENT d'assurance (contrat, attestation,
//  police, prime, avenant, échéance, renouvellement…) doit être classé « assurance », JAMAIS
//  « sinistre ». Un SINISTRE (expertise / prise en charge / accident / constat) reste sinistre.
//  Cause : « assurance »/« assureur » étaient des signaux de RE_SINISTRE → contrat classé Sinistre.
// ════════════════════════════════════════════════════════════════════════════════════════
const ctxAssur = { vehicules: [{ immat: 'ZZ-124-PJ' }], amendes: [],
  sinistres: [{ key: 'sin-zz124-01', plaque: 'ZZ-124-PJ' }] };

// A1) LE CAS EXACT (capture) : « Assurance automobile » — contrat d'assurance → domaine assurance (pas sinistre)
r = T.classify({ id: 'as1', from: 'Courtier <contact@assur-pro.fr>', fromEmail: 'contact@assur-pro.fr',
  subject: 'Fwd: Assurance automobile — votre contrat', snippet: 'Veuillez trouver ci-joint votre contrat d\u2019assurance automobile et les conditions particulières.',
  hasPdf: true, pdfs: [{ filename: 'Contrat-assurance-auto.pdf', attachmentId: 'AS1' }] }, ctxAssur);
check('A1. contrat d\u2019assurance auto → domaine assurance (PAS sinistre/facture)', r.domaine === 'assurance' && r.domaine !== 'sinistre' && r.action !== 'facture_saisir', r);
check('A1b. … à vérifier + besoin de lecture IA (nature/montants à confirmer)', r.action === 'a_verifier' && r.besoinIA === true && r.bloque === true, r);

// A2) Attestation d'assurance (carte verte) → assurance
r = T.classify({ id: 'as2', from: 'noreply@assureur.fr', subject: 'Votre attestation d\u2019assurance',
  snippet: 'Bonjour, voici votre attestation d\u2019assurance (carte verte) pour le véhicule ZZ-124-PJ.',
  hasPdf: true, pdfs: [{ filename: 'attestation.pdf', attachmentId: 'AS2' }] }, ctxAssur);
check('A2. attestation d\u2019assurance (carte verte) + plaque → assurance, véhicule proposé', r.domaine === 'assurance' && r.refs && r.refs.plaque === 'ZZ124PJ', r);

// A3) Avis d'échéance de prime → assurance (surtout pas un paiement / une facture à saisir)
r = T.classify({ id: 'as3', from: 'gestion@mutuelle-auto.fr', subject: 'Avis d\u2019échéance — prime annuelle',
  snippet: 'Votre avenant et l\u2019échéance de prime annuelle de votre assurance flotte.',
  hasPdf: true, pdfs: [{ filename: 'avis-echeance-prime.pdf', attachmentId: 'AS3' }] }, ctxAssur);
check('A3. avis d\u2019échéance / prime / avenant → assurance (pas facture_saisir)', r.domaine === 'assurance' && r.action !== 'facture_saisir', r);

// A4) RÉGRESSION — un SINISTRE FORT prime, même si le mail cite « contrat d'assurance »
r = T.classify({ id: 'as4', from: 'expert@cabinet.fr', subject: 'Expertise suite sinistre ZZ-124-PJ',
  snippet: 'Suite au sinistre, prise en charge et expertise programmées ; voir aussi les conditions particulières de votre contrat d\u2019assurance.',
}, ctxAssur);
check('A4. sinistre fort (expertise/prise en charge) prime sur « contrat d\u2019assurance » → sinistre', r.domaine === 'sinistre', r);

// A5) RÉGRESSION — un sinistre « simple » (sans terme assurance) reste bien sinistre
r = T.classify({ id: 'as5', from: 'assureur@axa.fr', subject: 'Déclaration de sinistre ZZ-124-PJ',
  snippet: 'Nous accusons réception de votre constat ; une expertise fait suite à l\u2019accident.' }, ctxAssur);
check('A5. sinistre simple (constat/accident/expertise) → sinistre (inchangé)', r.domaine === 'sinistre', r);

// ════════════════════════════════════════════════════════════════════════════════════════
//  LEASING (Phase 3.3) — un contrat / une offre de leasing (LLD) → domaine « leasing », distinct
//  de l'assurance (« avenant » seul matche RE_ASSURANCE → le leasing est testé AVANT). Une facture
//  de loyer RÉELLE reste une facture ; un sinistre fort reste un sinistre.
// ════════════════════════════════════════════════════════════════════════════════════════
const ctxLease = { vehicules: [{ immat: 'ZZ-124-PJ' }], amendes: [], sinistres: [] };

// L1) Contrat de leasing (loueur connu) → domaine leasing
r = T.classify({ id: 'l1', from: 'contrats@ayvens.com', subject: 'Votre contrat de leasing (LLD) — ZZ-124-PJ',
  snippet: 'Veuillez trouver votre contrat de location longue durée pour le véhicule ZZ-124-PJ.',
  hasPdf: true, pdfs: [{ filename: 'Contrat-LLD-Ayvens.pdf', attachmentId: 'L1' }] }, ctxLease);
check('L1. contrat de leasing (LLD, Ayvens) → domaine leasing', r.domaine === 'leasing' && r.action === 'a_verifier' && r.bloque === true, r);
check('L1b. … plaque proposée', r.refs && r.refs.plaque === 'ZZ124PJ', r);

// L2) Avenant de LEASING (termes leasing présents) → leasing, PAS assurance
r = T.classify({ id: 'l2', from: 'gestion@arval.fr', subject: 'Avenant à votre contrat de leasing',
  snippet: 'Avenant au contrat LLD : nouveau loyer et prolongation de la location.',
  hasPdf: true, pdfs: [{ filename: 'avenant-lld.pdf', attachmentId: 'L2' }] }, ctxLease);
check('L2. avenant de leasing → leasing (pas assurance)', r.domaine === 'leasing', r);

// L3) RÉGRESSION — un avenant d'ASSURANCE (sans terme leasing) reste assurance
r = T.classify({ id: 'l3', from: 'gestion@assureur.fr', subject: 'Avenant à votre police d’assurance',
  snippet: 'Avenant à votre police d’assurance automobile — nouvelles garanties.' }, ctxLease);
check('L3. avenant d’assurance (sans terme leasing) → assurance', r.domaine === 'assurance', r);

// L4) RÉGRESSION — une facture de loyer RÉELLE + PDF → reste facture (pas leasing)
r = T.classify({ id: 'l4', from: 'facturation@ayvens.com', subject: 'Facture de loyer n°2026-114 — ZZ-124-PJ',
  snippet: 'Veuillez trouver la facture de loyer mensuel de votre leasing pour ZZ-124-PJ.',
  hasPdf: true, pdfs: [{ filename: 'facture-loyer-2026-114.pdf', attachmentId: 'L4' }] }, ctxLease);
check('L4. facture de loyer réelle → facture (pas leasing)', r.domaine === 'facture', r);

// L5) RÉGRESSION — un sinistre fort cité avec « leasing » reste sinistre
r = T.classify({ id: 'l5', from: 'expert@cabinet.fr', subject: 'Expertise sinistre — véhicule en leasing ZZ-124-PJ',
  snippet: 'Prise en charge et expertise suite au sinistre du véhicule en LLD.' }, ctxLease);
check('L5. sinistre fort (avec « leasing ») → sinistre', r.domaine === 'sinistre', r);

// ════════════════════════════════════════════════════════════════════════════════════════
//  DOCUMENTS VÉHICULE (Phase 3.4) — carte grise / certificat de cession → domaine « vehdoc »
//  (à archiver dans la fiche). Après assurance/leasing (déjà consommés). Une facture reste facture.
// ════════════════════════════════════════════════════════════════════════════════════════
const ctxVD = { vehicules: [{ immat: 'ZZ-124-PJ' }], amendes: [], sinistres: [] };

// D1) Carte grise → vehdoc + plaque
r = T.classify({ id: 'd1', from: 'ants@interieur.gouv.fr', subject: 'Votre carte grise — ZZ-124-PJ',
  snippet: 'Veuillez trouver le certificat d’immatriculation (carte grise) du véhicule ZZ-124-PJ.',
  hasPdf: true, pdfs: [{ filename: 'carte-grise.pdf', attachmentId: 'D1' }] }, ctxVD);
check('D1. carte grise → vehdoc (+ plaque)', r.domaine === 'vehdoc' && r.action === 'a_verifier' && r.refs && r.refs.plaque === 'ZZ124PJ', r);

// D2) Certificat de cession → vehdoc
r = T.classify({ id: 'd2', from: 'vendeur@ex.fr', subject: 'Certificat de cession ZZ-124-PJ',
  snippet: 'Déclaration de cession du véhicule signée en pièce jointe.',
  hasPdf: true, pdfs: [{ filename: 'cession.pdf', attachmentId: 'D2' }] }, ctxVD);
check('D2. certificat de cession → vehdoc', r.domaine === 'vehdoc', r);

// D3) RÉGRESSION — une facture de garage reste facture (pas vehdoc)
r = T.classify({ id: 'd3', from: 'compta@garage-dupont.fr', subject: 'Facture n°2026-114 — ZZ-124-PJ',
  snippet: 'Veuillez trouver la facture de la révision de votre véhicule ZZ-124-PJ.',
  hasPdf: true, pdfs: [{ filename: 'facture-2026-114.pdf', attachmentId: 'D3' }] }, ctxVD);
check('D3. facture garage → facture (pas vehdoc)', r.domaine === 'facture', r);

// ════════════════════════════════════════════════════════════════════════════════════════
//  DOCUMENTS CONDUCTEUR (Phase 3.6) — permis / CI / titre de séjour → domaine « conddoc »
//  (à classer dans une fiche conducteur). Un sinistre fort / une facture restent prioritaires.
// ════════════════════════════════════════════════════════════════════════════════════════
const ctxCD = { vehicules: [{ immat: 'ZZ-124-PJ' }], amendes: [], sinistres: [] };

// C1) Permis de conduire → conddoc
r = T.classify({ id: 'c1', from: 'rh@societe-a.test', subject: 'Permis de conduire de Charles',
  snippet: 'Veuillez trouver le permis de conduire du collaborateur.',
  hasPdf: true, pdfs: [{ filename: 'permis.pdf', attachmentId: 'C1' }] }, ctxCD);
check('C1. permis de conduire → conddoc', r.domaine === 'conddoc' && r.action === 'a_verifier', r);

// C2) Carte d'identité / titre de séjour → conddoc
r = T.classify({ id: 'c2', from: 'x@y.fr', subject: 'Titre de séjour',
  snippet: 'Copie du titre de séjour en pièce jointe.',
  hasPdf: true, pdfs: [{ filename: 'titre.pdf', attachmentId: 'C2' }] }, ctxCD);
check('C2. titre de séjour → conddoc', r.domaine === 'conddoc', r);

// C3) RÉGRESSION — « permis » cité dans un sinistre fort reste sinistre
r = T.classify({ id: 'c3', from: 'assureur@axa.fr', subject: 'Sinistre ZZ-124-PJ',
  snippet: 'Suite au sinistre, merci de nous transmettre le permis de conduire du conducteur ; expertise en cours.' }, ctxCD);
check('C3. permis dans un sinistre fort → sinistre (pas conddoc)', r.domaine === 'sinistre', r);

// S1) Dossiers sinistres d'une société autre que la première : ses factures portent « @société » en base, ses réglages non.
const regl = { sinistreGroupes: { F2: 'F1' }, sinistreAssurance: { F1: { numeroDossier: 'REF-1' } } };
r = T.dossiersSinistres([{ id: 'F1@SOC-B', vehicule_immat: 'ZZ-124-PJ' }, { id: 'F2@SOC-B', vehicule_immat: 'ZZ-124-PJ' }], regl, 'SOC-B');
check('S1. dossier retrouvé malgré le suffixe, factures regroupées', JSON.stringify(r) === '[{"key":"F1","plaque":"ZZ-124-PJ","refAssureur":"REF-1"}]', r);
r = T.dossiersSinistres([{ id: 'F1@SOC-C' }], regl, 'SOC-B');
check('S2. identifiant d\'une autre société → jamais sa référence', r[0].refAssureur === '', r);
check('S3. réglages absents → liste sans erreur', T.dossiersSinistres([{ id: 'F9' }], null, 'SOC-A').length === 1 && T.dossiersSinistres(null, null, 'SOC-A').length === 0);

// ---- Mails étrangers et faux sinistres (vidéos du 25/12/2026) ----
const dom = (o) => T.classify({ id: 'e', from: 'service@assurance-exemple.de', hasPdf: true, pdfs: [{ filename: 'DOC-1.pdf', attachmentId: 'A' }], ...o }, ctx).domaine;
for (const [l, o, attendu] of [
  ['contrat allemand', { subject: 'Ihre Kfz-Versicherung', snippet: 'Anbei der Versicherungsschein und die Internationale Versicherungskarte.' }, 'assurance'],
  ['contrat allemand qui cite « im Schadenfall »', { subject: 'Kfz-Versicherung ZZ-124-PJ', snippet: 'Versicherungsschein anbei. Im Schadenfall rufen Sie uns an.' }, 'assurance'],
  ['contrat français qui dit « en cas de sinistre »', { subject: 'Votre contrat d\'assurance automobile', snippet: 'En cas de sinistre, contactez-nous. Garantie accident incluse.' }, 'assurance'],
  ['anglais', { subject: 'Your motor insurance policy', snippet: 'In the event of an accident call us.' }, 'assurance'], ['espagnol', { subject: 'Póliza de seguro de automóvil', snippet: 'En caso de siniestro llame.' }, 'assurance'], ['italien', { subject: 'Polizza assicurazione auto', snippet: 'In caso di sinistro chiamare.' }, 'assurance'],
  ['contrat + facture d\'assurance', { subject: 'Fwd: Assurance automobile', snippet: 'Voici le contrat et votre facture ci-jointe.', pdfs: [{ filename: 'SCAN-000101.pdf', attachmentId: 'A' }, { filename: 'SCAN-000102.pdf', attachmentId: 'B' }] }, 'assurance'],
  ['vrai sinistre allemand', { subject: 'Schadenmeldung ZZ-124-PJ', snippet: 'Schadennummer 12345678' }, 'sinistre'], ['vrai sinistre malgré la formule', { subject: 'Votre sinistre du 3 décembre, véhicule ZM-862-PY', snippet: 'En cas de sinistre, conservez ce numéro. Expertise prévue.' }, 'sinistre'],
  ['facture de garage allemande', { subject: 'Rechnung Inspektion Fahrzeug ZZ-124-PJ', snippet: 'Rechnungsnummer 2026-11', from: 'werkstatt@beispiel.de' }, 'facture'], ['permis allemand', { subject: 'Führerschein', snippet: 'Anbei mein Führerschein.' }, 'conddoc']]) check('E. ' + l + ' → ' + attendu, dom(o) === attendu, dom(o));
// Formules courantes d'un VRAI sinistre : jamais neutralisées, jamais écartées (relecture du 26/12/2026).
for (const o of [{ subject: 'Déclaration de sinistre véhicule ZZ-124-PJ' }, { subject: 'Déclaration de sinistre', snippet: 'concernant la voiture de Paul' }, { subject: 'ZZ-124-PJ', snippet: 'Je souhaite déclarer un accident survenu ce matin' }, { subject: 'Relevé de sinistre ZZ-124-PJ' }, { subject: 'Déclaration sinistre', snippet: 'Suite à votre déclaration de sinistre du 3 décembre, voiture de Paul' }])
  check('E. vrai sinistre : ' + o.subject + ' / ' + (o.snippet || ''), dom(o) === 'sinistre', dom(o));
for (const [n, sujet] of [['Conditions générales de vente.pdf', 'Votre facture ZZ-124-PJ'], ['Doc.pdf', 'Facture et avenant ZZ-124-PJ']]) { const d = dom({ subject: sujet, from: 'garage@exemple.fr', pdfs: [{ filename: 'Facture_12345.pdf', attachmentId: 'A' }, { filename: n, attachmentId: 'B' }] }); check('E. facture de garage avec « ' + n + ' » → facture', d === 'facture', d); }
const F1 = [{ immat: 'ZZ-124-PJ' }];
check('E. plaque avec tirets longs, ou collée à un mot', ['Facture ZZ\u2011124\u2011PJ', 'ZZ\u2013124\u2013PJ', 'FactureZZ124PJ.pdf'].every((t) => T.plaquesTrouvees(t, F1)[0] === 'ZZ124PJ') );
check('E. plaque française : barre, département, date ou mot collés', ['Les clés du ZZ/124/PJ', 'Le ZZ124PJ75 est prêt', 'ZZ124PJfacture.pdf', '20261203ZZ124PJ.pdf', 'ZZ124PJ20261203.pdf'].every((t) => T.plaquesTrouvees(t, F1)[0] === 'ZZ124PJ') && !T.plaquesTrouvees('9ZZ124PJ Contrat ZZ124PJ7788 ZZ124PJ7', F1).length);
// Relecture du 26/12/2026 (2) : un mail qui parle d'accident n'est JAMAIS écarté en silence.
for (const o of [{ subject: 'Bonjour', snippet: 'je vous écris pour déclarer un accident survenu ce matin avec ma voiture' }, { subject: 'Bonjour', snippet: 'Un camion a percuté ma voiture. Quelle est la procédure en cas d\'accident ?' }, { subject: 'Question', snippet: 'pour déclarer un accident avec votre véhicule, votre conducteur a percuté le mien' }, { subject: 'Relevé d\'informations sinistres 2025', snippet: 'voici le relevé de votre flotte', pdfs: [{ filename: 'RI_2025.pdf', attachmentId: 'A' }] }]) {
  const r = T.classify({ id: 'e', from: 'x@exemple.fr', hasPdf: !!o.pdfs, pdfs: [], ...o }, ctx); check('E. proposé : ' + o.subject + ' / ' + o.snippet, r.action !== 'ignore', r.domaine + '/' + r.action); }
for (const [sujet, n] of [['Facture réparation, assurance véhicule de prêt ZZ-124-PJ', 'F20260022.pdf'], ['Facture carrosserie ZZ-124-PJ', 'carte verte.pdf']]) { const d = dom({ subject: sujet, from: 'garage@exemple.fr', pdfs: [{ filename: 'Facture_12345.pdf', attachmentId: 'A' }, { filename: n, attachmentId: 'B' }] }); check('E. facture de garage qui cite l\'assurance → facture : ' + sujet, d === 'facture', d); }
check('E. nom de pièce avec des « _ »', T.typePiece('constat_amiable_signe.pdf') === 'constat' && T.typePiece('contrat_assurance.pdf') === 'contrat-assurance' && T.typePiece('avis_paiement_fps_123.pdf') === 'avis_amende' && T.typePiece('carte_grise_ZZ-101-AA.pdf') === 'carte_grise', [T.typePiece('constat_amiable_signe.pdf'), T.typePiece('contrat_assurance.pdf'), T.typePiece('carte_grise_ZZ-101-AA.pdf')].join());
const pcs = T.collectPieces({ parts: ['fattura.xml.p7m', 'invite.ics', 'smime.p7s', 'smime.p7m', 'carte.vcf', 'facture.pdf'].map((filename, i) => ({ filename, mimeType: filename.endsWith('pdf') ? 'application/pdf' : 'application/octet-stream', body: { attachmentId: 'a' + i, size: 9000 } })) }).map((p) => p.filename);
check('E. facture électronique montrée, accessoires du mail sautés', JSON.stringify(pcs) === '["fattura.xml.p7m","facture.pdf"]', pcs.join());

const Z = [{ immat: 'ZK 4021' }, { immat: 'ZZ-AB 123' }];
check('E. numéro de fichier jamais pris pour une plaque', T.plaquesTrouvees('Scan_ZK4021887.pdf 11ZZAB1234', Z).length === 0);
check('E. plaque étrangère écrite de toutes les façons', ['zz ab 123', 'ZZ-AB-123', 'Doc_ZZAB123_v2.pdf'].every((t) => T.plaquesTrouvees(t, Z)[0] === 'ZZAB123'));

// Troisième relecture du 26/12/2026 : accident déclaré depuis une adresse inconnue, noms de pièces, mots étrangers sans rapport avec la flotte.
const act = (o) => { const r = T.classify({ id: 'e', from: 'alex@exemple.net', hasPdf: !!(o.pj || []).length, pdfs: (o.pj || []).map((filename, i) => ({ filename, attachmentId: 'A' + i })), ...o }, { ...ctx, vehicules: [...F1, ...Z] }); return r.action === 'ignore' ? 'ignore' : r.domaine; };
for (const o of [{ subject: 'Sinistre du 12/12', snippet: 'je déclare un accident survenu hier avec la Clio', pj: ['constat_amiable.pdf'] }, { subject: 'Accident', snippet: 'J\'ai eu un accident hier soir', pj: ['photo.jpg'] }, { subject: 'Doc', pj: ['constat_amiable_signe.pdf'] }, { subject: 'Doc', pj: ['carte_grise_clio.pdf'] }, { subject: 'Bonjour', snippet: 'On a eu un accrochage ce matin, que dois-je faire ?' }])
  check('E. jamais écarté : ' + o.subject + ' / ' + (o.snippet || o.pj), act(o) !== 'ignore', act(o));
for (const o of [{ subject: 'Accident du travail', snippet: 'je déclare un accident du travail survenu au bureau' }, { subject: 'Assurance habitation', snippet: 'je déclare un sinistre dans mon appartement' }, { subject: 'Colis', snippet: 'Your order has shipped. The delivery vehicle will arrive today, invoice attached', pj: ['invoice.pdf'] }, { subject: 'Lieferung heute', snippet: 'Das Zustellfahrzeug ist unterwegs. Rechnung anbei', pj: ['Rechnung.pdf'] }, { subject: 'Matrícula del curso de inglés', snippet: 'Adjunto la factura', pj: ['factura.pdf'] }, { subject: 'Targa premio', snippet: 'In allegato la fattura', pj: ['fattura.pdf'] }])
  check('E. hors flotte, écarté : ' + o.subject, act(o) === 'ignore', act(o));
for (const n of ['FactureZK4021.pdf', 'ZZ124PJ1.pdf', '01122026ZZ124PJ.pdf', 'ZZ124PJ01122026.pdf']) check('E. plaque seulement dans le nom de la pièce : ' + n, act({ subject: 'Votre document', snippet: 'Bonjour', pj: [n] }) !== 'ignore');
check('E. matrícula suivie d\'une plaque', act({ subject: 'Factura', snippet: 'Matrícula: 0000 ZZZ. Adjunto la factura', pj: ['factura.pdf'] }) === 'facture');

console.log(`\n${ok}/${ok + ko} OK`);
process.exit(ko ? 1 : 0);
