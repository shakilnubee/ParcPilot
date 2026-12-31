/* Test unitaire de l'écran « À vérifier » (assets/js/gmail-a-verifier.js).
 * Couvre le rendu PUR des cartes et la résolution du lien de finalisation (Phase 5).
 * Pur, sans réseau ni navigateur réel (on stube window.FP). node tests/unit/gmail-a-verifier.mjs
 */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// Stub minimal de l'environnement navigateur attendu par le module.
globalThis.window = {
  FP: {
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
    normImmat: (s) => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''),
    vehByImmat: (p) => {
      const k = String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      return ({ ZZ124PJ: { id: 'v1', immat: 'ZZ-124-PJ' }, ZM862PY: { id: 'v2', immat: 'ZM-862-PY' } })[k] || null;
    },
    prestatairesImportables: () => [{ id: 'total', nom: 'TotalEnergies' }, { id: 'ulys', nom: 'Ulys' }, { id: 'p_dkv', nom: 'DKV' }],
  },
};
globalThis.FP = globalThis.window.FP; // en navigateur, FP est un global (= window.FP)
// Comparaison des noms de prestataires : la vraie fonction du site.
{ const { readFileSync } = await import('node:fs'), app = readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
  for (const nom of ['_nomPrestaDans', '_normPresta']) { const i = app.indexOf('FP.' + nom + ' = '), f = app.indexOf('\n', nom === '_normPresta' ? i : app.indexOf('\n};', i) + 1); new Function('FP', app.slice(i, f))(globalThis.FP); } }
const A = require('../../assets/js/gmail-a-verifier.js');

let ok = 0, ko = 0;
const t = (l, c, g) => { if (c) { ok++; console.log('✅', l); } else { ko++; console.log('❌', l, g !== undefined ? JSON.stringify(g) : ''); } };

// --- item de liste + détail ---
const amende = { id: 'AV-m6', message_id: 'm6', from_email: 'noreply@antai.gouv.fr', objet: 'Paiement avis 2610000000001', recu_le: '2026-11-25T09:12:00Z', extrait: 'Paiement enregistré.', domaine: 'amende', action: 'amende_payee', statut: 'a_verifier', dossier_ref: { numeroAvis: '2610000000001' }, pieces: [{ filename: 'recu.pdf', attachmentId: 'A6' }] };
const li = A.listItemHtml(amende, 'AV-m6');
t('item: domaine + objet + sélection + pièces', /🅿️ Amende/.test(li) && /Paiement avis/.test(li) && /gav-item sel/.test(li) && /1 pièce/.test(li));
const det = A.detailHtml(amende);
t('détail: expéditeur + action + avis + pièce ouvrable + 3 actions', /antai\.gouv\.fr/.test(det) && /Déposer le justificatif/.test(det) && /avis 2610000000001/.test(det) && /data-piece="0"/.test(det) && /gav-go/.test(det) && /gav-correct/.test(det) && /gav-ignore/.test(det));
const traite = Object.assign({}, amende, { statut: 'applique' });
t('détail traité: pas de bouton action + mention « traité »', !/gav-go/.test(A.detailHtml(traite)) && /Déjà traité/.test(A.detailHtml(traite)));
t('XSS échappé (item + détail)', /&lt;img/.test(A.listItemHtml({ id: 'x', from_email: '<img src=x onerror=alert(1)>', domaine: 'inconnu', action: 'a_verifier', statut: 'a_verifier', dossier_ref: {} })) && /&lt;img/.test(A.detailHtml({ id: 'x', from_email: '<img src=x onerror=alert(1)>', domaine: 'inconnu', action: 'a_verifier', statut: 'a_verifier', dossier_ref: {}, pieces: [] })));

// --- libellé du bouton d'action : HONNÊTETÉ — il n'annonce que ce qu'il fait vraiment ---
// Seule la FACTURE écrit en base ; les autres domaines OUVRENT le dossier (saisie manuelle), aucun « Enregistrer/Valider » menteur.
t('bouton facture → « Vérifier la facture »', /Vérifier la facture/.test(A.actionBtnLabel({ action: 'facture_saisir' })));
t('bouton rdv → « Enregistrer le RDV » (ouvre le formulaire de la révision)', /Enregistrer le RDV/.test(A.actionBtnLabel({ action: 'rdv_update' })));
t('bouton amende → « Déposer le justificatif » (dépose le justif → payée)', /Déposer le justificatif/.test(A.actionBtnLabel({ action: 'amende_payee' })));
t('bouton sinistre → « Rattacher la pièce au sinistre »', /Rattacher la pièce/.test(A.actionBtnLabel({ action: 'sinistre_piece' })));
// Amende NOUVELLE (pas un justificatif) : avec un avis PDF → annonce le SCAN ; sans pièce → ouvre le dossier.
t('bouton amende nouvelle + avis PDF → « Scanner l’amende »', /Scanner l’amende/.test(A.actionBtnLabel({ domaine: 'amende', action: 'a_verifier', pieces: [{ filename: 'avis.pdf', attachmentId: 'A1' }] })));
t('bouton amende nouvelle sans pièce → « Ouvrir le dossier »', /Ouvrir le dossier/.test(A.actionBtnLabel({ domaine: 'amende', action: 'a_verifier', pieces: [] })));
t('A.verifierAmende branché (scan de l’amende)', typeof A.verifierAmende === 'function');
// Amende DÉJÀ au dossier (n° d'avis reconnu OU fil PP) → « Ouvrir l'amende » (pas de scan, pas de doublon).
t('bouton amende connue (n° d’avis) → « Ouvrir l’amende »', /Ouvrir l’amende/.test(A.actionBtnLabel({ domaine: 'amende', action: 'a_verifier', dossier_ref: { numeroAvis: '2610000000001' }, pieces: [{ filename: 'avis.pdf', attachmentId: 'A' }] })));
t('bouton amende connue (fil PP) → « Ouvrir l’amende »', /Ouvrir l’amende/.test(A.actionBtnLabel({ domaine: 'amende', action: 'a_verifier', dossier_ref: { dossierId: 'AM-x1' }, pieces: [] })));
t('détail facture: bouton « Vérifier la facture »', /Vérifier la facture/.test(A.detailHtml({ id: 'f1', domaine: 'facture', action: 'facture_saisir', statut: 'a_verifier', dossier_ref: { plaque: 'ZZ124PJ' }, pieces: [{ filename: 'f.pdf', attachmentId: 'Z' }] })));
// Statut « ouvert » (non facture, finalisation manuelle) : dit « à finaliser », JAMAIS « traité », et garde un bouton d'ouverture.
const ouv = A.detailHtml(Object.assign({}, amende, { statut: 'ouvert' }));
t('détail « ouvert » : « à finaliser » + pas « Déjà traité » + bouton rouvrir', /à finaliser/.test(ouv) && !/Déjà traité/.test(ouv) && /gav-go/.test(ouv) && /gav-retirer/.test(ouv));

// --- Changer le statut : transitions RÉELLEMENT possibles (jamais « appliqué »/« ouvert » à la main) ---
t('statut a_verifier → aucune transition de menu (actions principales suffisent)', A.statutsPossibles({ statut: 'a_verifier' }).length === 0);
t('statut ouvert → remettre à vérifier + ignorer', (function(){ const o = A.statutsPossibles({ statut: 'ouvert' }).map(x => x.to); return o.includes('a_verifier') && o.includes('ignore'); })());
t('statut ignore → remettre à vérifier (pas « ignorer » à nouveau)', (function(){ const o = A.statutsPossibles({ statut: 'ignore' }).map(x => x.to); return o.includes('a_verifier') && !o.includes('ignore'); })());
t('statut applique → remettre à vérifier ; jamais « applique »/« ouvert » proposé', (function(){ const o = A.statutsPossibles({ statut: 'applique' }).map(x => x.to); return o.includes('a_verifier') && !o.includes('applique') && !o.includes('ouvert'); })());
t('statut retire → restaurer uniquement', (function(){ const o = A.statutsPossibles({ statut: 'retire' }).map(x => x.to); return o.length === 1 && o[0] === 'restore'; })());
t('détail ouvert : menu « Changer le statut » + remettre à vérifier', (function(){ const d = A.detailHtml(Object.assign({}, amende, { statut: 'ouvert' })); return /Changer le statut/.test(d) && /gav-setstatut/.test(d) && /data-to="a_verifier"/.test(d); })());

// --- RDV maintenance : extraction date / heure / garage depuis la réponse (parcours Entretien) ---
const rdv1 = A.parseRdvFromText('Bonjour Shakil, Rendez-vous pris pour le Lundi 7/12 au garage Hyundai Lomme valauto. Cdt Ahmed');
t('RDV : jour/mois 7/12 → …-12-07', /-12-07$/.test(rdv1.date), rdv1.date);
t('RDV : garage « Hyundai Lomme » détecté', /hyundai lomme/i.test(rdv1.garage), rdv1.garage);
t('RDV : heure vide si absente', rdv1.heure === '');
const rdv2 = A.parseRdvFromText('Le RDV est confirmé le 15 décembre à 8h30 au garage Renault Centre.');
t('RDV : « 15 décembre » → …-12-15', /-12-15$/.test(rdv2.date), rdv2.date);
t('RDV : heure « 8h30 » → 08:30', rdv2.heure === '08:30', rdv2.heure);
const rdv3 = A.parseRdvFromText('rdv le 03/02/2027 au garage Peugeot');
t('RDV : année explicite 03/02/2027', rdv3.date === '2027-02-03', rdv3.date);
t('RDV : texte vide → tout vide', (function(){ const r = A.parseRdvFromText(''); return r.date === '' && r.heure === '' && r.garage === ''; })());

// --- CONTRÔLE TECHNIQUE : un mail maintenance « contrôle technique » → parcours CT (pas RDV) ---
t('CT : objet « contrôle technique » détecté', A._estCT({ objet: 'Votre procès-verbal de contrôle technique', extrait: '' }) === true);
t('CT : RDV garage normal NON détecté comme CT', A._estCT({ objet: 'Rendez-vous révision', extrait: 'RDV pris au garage Hyundai' }) === false);
t('CT : bouton « Enregistrer le contrôle technique »', /contr[oô]le technique/i.test(A.actionBtnLabel({ domaine: 'maintenance', action: 'rdv_update', objet: 'Contrôle technique ZP-192-HV', extrait: '' })));

// --- liens de finalisation (Phase 5) ---
t('lien amende → fiche par n° d’avis', A.lienDossier({ domaine: 'amende', dossier_ref: { numeroAvis: '2610000000001' } }) === 'amendes.html?avis=2610000000001');
t('lien maintenance (plaque connue) → fiche véhicule', A.lienDossier({ domaine: 'maintenance', dossier_ref: { plaque: 'ZZ124PJ' } }) === 'vehicules.html?veh=v1', A.lienDossier({ domaine: 'maintenance', dossier_ref: { plaque: 'ZZ124PJ' } }));
t('lien sinistre (plaque inconnue) → page sinistres', A.lienDossier({ domaine: 'sinistre', dossier_ref: { plaque: 'ZZ999ZZ' } }) === 'sinistres.html');
t('lien maintenance sans plaque → entretiens', A.lienDossier({ domaine: 'maintenance', dossier_ref: {} }) === 'entretiens.html');

// --- résumé de référence ---
t('refSummary avis+plaque', A.refSummary({ numeroAvis: '123', plaque: 'ZZ124PJ' }) === 'avis 123 · plaque ZZ124PJ');
t('refSummary vide → à préciser', /à préciser/.test(A.refSummary({})));

// --- recherche (objet / expéditeur / immat normalisée / n° facture / pièce), insensible casse+accents ---
const mg4 = { id: 'AV-x', objet: 'FACTURE MG 4 / ZQ-298-QA /', from_email: 'garage.exemple.france@gmail.com', statut: 'confirme', dossier_ref: { plaque: 'ZQ298QA' }, pieces: [{ filename: 'Facture-SOCIETE A-GARAGE EXEMPLE FRANCE-F-2026-627.pdf', attachmentId: 'A' }] };
t('recherche vide → tout passe', A._match(mg4, ''));
t('recherche plaque « ZQ298QA »', A._match(mg4, 'ZQ298QA'));
t('recherche plaque « ZQ-298-QA » (tirets)', A._match(mg4, 'ZQ-298-QA'));
t('recherche plaque « zq 298 qa » (espaces+minuscules)', A._match(mg4, 'zq 298 qa'));
t('recherche n° facture « F-2026-627 »', A._match(mg4, 'F-2026-627'));
t('recherche expéditeur « Garage Exemple »', A._match(mg4, 'garage exemple'));
t('recherche nom de pièce « 627 »', A._match(mg4, '627'));
t('recherche sans correspondance → false', A._match(mg4, 'peugeot zzz') === false);

// --- reprise : n° de facture + état « à reprendre » ---
t('numFacture extrait F-2026-627', /2026[-_ ]?627/.test(A.numFacture('Facture-...-F-2026-627.pdf')));
t('« à reprendre » = facture confirmée avec PDF', A._estAReprendre(mg4) === true);
t('pas « à reprendre » si enregistrée (applique)', A._estAReprendre(Object.assign({}, mg4, { statut: 'applique' })) === false);

// --- classification des pièces jointes (facture à importer vs relevé à écarter) ---
t('rôle E-SUMMARY → relevé', A.roleDePiece('4302800060_2026-11-23_E-SUMMARY_26-656273356-000.pdf') === 'releve');
t('rôle E-INVOICE → facture', A.roleDePiece('4302800060_2026-11-23_FR_E-INVOICE_26-656273356-001.pdf') === 'facture');
t('rôle inconnu → autre', A.roleDePiece('document-xyz.pdf') === 'autre');
const dkv = { id: 'AV-dkv', message_id: 'mdkv', pieces: [
  { filename: '4302800060_2026-11-23_E-SUMMARY_26-656273356-000.pdf', attachmentId: 'S0' },
  { filename: '4302800060_2026-11-23_FR_E-INVOICE_26-656273356-001.pdf', attachmentId: 'I1' },
] };
A._pieceSel = {};
let cdkv = A.classerPieces(dkv);
t('DKV : la FACTURE sélectionnée = E-INVOICE (idx 1), pas le relevé (idx 0)', cdkv.factureIdx === 1, cdkv.factureIdx);
t('DKV : pas de choix requis (une seule facture claire)', cdkv.choixRequis === false);
t('DKV : pieceFactureIdx = 1', A.pieceFactureIdx(dkv) === 1);
// choix manuel l'emporte (ex. l'utilisateur force le relevé)
A._pieceSel['AV-dkv'] = 0;
t('choix manuel prioritaire → idx 0', A.pieceFactureIdx(dkv) === 0);
A._pieceSel = {};
// deux factures plausibles → choix requis (factureIdx null)
const deux = { id: 'AV-2', pieces: [ { filename: 'FR_E-INVOICE_A.pdf', attachmentId: 'a' }, { filename: 'FR_E-INVOICE_B.pdf', attachmentId: 'b' } ] };
let c2 = A.classerPieces(deux);
t('2 factures plausibles → choix requis (factureIdx null)', c2.factureIdx === null && c2.choixRequis === true);
// un seul PDF non classé → c'est lui
const un = { id: 'AV-1', pieces: [ { filename: 'scan-document.pdf', attachmentId: 'x' } ] };
t('un seul PDF (non classé) → sélectionné', A.pieceFactureIdx(un) === 0);
// aucun PDF
t('aucun PDF → aucun=true, factureIdx null', (function(){ const c = A.classerPieces({ id:'AV-0', pieces: [] }); return c.aucun === true && c.factureIdx === null; })());
// le détail affiche les rôles + la sélection
const detDkv = A.detailHtml(dkv);
t('détail DKV : « Facture · sélectionnée pour l’import » + « Relevé · exclu »', /Facture · sélectionnée pour l’import/.test(detDkv) && /Relevé · exclu de l’import/.test(detDkv));

// --- Règle « en attente » (source unique) + tri + loadPending (aperçu Tableau de bord) ---
t('_estPending : statut vide → en attente', A._estPending({}) === true && A._estPending({ statut: '' }) === true && A._estPending({ statut: null }) === true);
t('_estPending : a_verifier → en attente', A._estPending({ statut: 'a_verifier' }) === true);
t('_estPending : traités/ignorés/retirés → PAS en attente', !A._estPending({ statut: 'applique' }) && !A._estPending({ statut: 'ignore' }) && !A._estPending({ statut: 'confirme' }) && !A._estPending({ statut: 'retire' }) && !A._estPending({ statut: 'ouvert' }));
t('_recu : recu_le prioritaire, repli cree_le', A._recu({ recu_le: '2026-11-25T09:00:00Z' }) > A._recu({ recu_le: '2026-11-20T09:00:00Z' }) && A._recu({ cree_le: '2026-11-22T09:00:00Z' }) > 0 && A._recu({}) === 0);

// loadPending : stub minimal de FP.supabase (thenable chaînable). Vérifie filtrage (en attente seulement),
// comptage (= total de la file, même règle que l'onglet) et tri (plus récent d'abord).
const ROWS = [
  { id: 'a', statut: 'a_verifier', recu_le: '2026-11-20T08:00:00Z', objet: 'vieux' },
  { id: 'b', statut: 'applique',   recu_le: '2026-11-28T08:00:00Z', objet: 'traité (exclu)' },
  { id: 'c', statut: null,         cree_le: '2026-11-27T08:00:00Z', objet: 'sans statut → en attente' },
  { id: 'd', statut: 'a_verifier', recu_le: '2026-11-25T08:00:00Z', objet: 'récent' },
  { id: 'e', statut: 'ignore',     recu_le: '2026-11-29T08:00:00Z', objet: 'ignoré (exclu)' },
];
globalThis.window.FP.supabase = { from: () => ({ select: () => ({ or: () => ({ order: () => ({ limit: () => ({
  then: (onF) => { try { onF({ data: ROWS, error: null }); } catch (e) {} return { catch: () => {} }; }
}) }) }) }) }) };
let _filtres = 0; globalThis.window.FP.deLaSociete = (q) => { _filtres++; return q; };
let _lp = null; A.loadPending((res) => { _lp = res; });
t('loadPending : ne demande que les mails de la société de la page', _filtres === 1);
t('loadPending : compteur = file en attente (3), exclut traités/ignorés', _lp && _lp.count === 3, _lp && _lp.count);
t('loadPending : items ne contiennent que les « en attente »', _lp && _lp.items.every(A._estPending) && !_lp.items.some(x => x.id === 'b' || x.id === 'e'));
t('loadPending : tri du plus récent au plus ancien (c=27 > d=25 > a=20)', _lp && _lp.items.map(x => x.id).join('') === 'cda', _lp && _lp.items.map(x => x.id).join(''));
// erreur → cb(null, err) : jamais d'échec silencieux côté appelant
globalThis.window.FP.supabase = { from: () => ({ select: () => ({ or: () => ({ order: () => ({ limit: () => ({
  then: (onF) => { onF({ data: null, error: { message: 'boom' } }); return { catch: () => {} }; }
}) }) }) }) }) };
let _lperr = 'none'; A.loadPending((res, e) => { _lperr = e ? 'err' : 'ok'; });
t('loadPending : erreur de lecture remontée (cb err)', _lperr === 'err');

// --- MULTI-AVIS : un mail « CONTRAVENTIONS » avec plusieurs PDF ---
const mail2 = { id: 'AV-c2', message_id: 'mc2', domaine: 'amende', action: 'a_verifier', statut: 'a_verifier', dossier_ref: {},
  pieces: [{ filename: 'BRW_007450.pdf', attachmentId: 'P1' }, { filename: 'BRW_007444.pdf', attachmentId: 'P2' }] };
t('avisAttachments : les 2 PDF avis sont retournés', A.avisAttachments(mail2).length === 2);
t('avisAttachments : ignore les pièces sans attachmentId', A.avisAttachments({ pieces: [{ filename: 'x.pdf', attachmentId: 'P1' }, { filename: 'inline.txt' }] }).length === 1);
t('bouton amende multi → « Traiter les 2 amendes »', /Traiter les 2 amendes/.test(A.actionBtnLabel(mail2)), A.actionBtnLabel(mail2));
const mail1 = Object.assign({}, mail2, { pieces: [{ filename: 'BRW_007450.pdf', attachmentId: 'P1' }] });
t('bouton amende 1 PDF → « Scanner l’amende » (Nouvelle amende)', /Scanner l’amende/.test(A.actionBtnLabel(mail1)), A.actionBtnLabel(mail1));
t('bouton amende déjà au dossier (n° d’avis) → « Ouvrir l’amende » (pas de doublon)', /Ouvrir l’amende/.test(A.actionBtnLabel(Object.assign({}, mail2, { dossier_ref: { numeroAvis: '2610000000001' } }))));
t('bouton amende sans PDF → « Ouvrir le dossier »', /Ouvrir le dossier/.test(A.actionBtnLabel({ domaine: 'amende', action: 'a_verifier', dossier_ref: {}, pieces: [] })));

// --- MULTI-AVIS : avancement persistant (payload.avisProgress) + reprise ---
const lot3 = { id: 'AV-l3', message_id: 'ml3', domaine: 'amende', action: 'a_verifier', statut: 'a_verifier', dossier_ref: {},
  pieces: [{ filename: 'a.pdf', attachmentId: 'P1' }, { filename: 'b.pdf', attachmentId: 'P2' }, { filename: 'c.pdf', attachmentId: 'P3' }] };
t('avisProgress : lot neuf → non partiel, 3 restants sur 3', (() => { const p = A.avisProgress(lot3); return !p.partiel && p.restants.length === 3 && p.total === 3 && p.done.length === 0; })());
const lot3b = Object.assign({}, lot3, { payload: { avisProgress: { total: 3, done: ['P1'] } } });
t('avisProgress : 1 fait → partiel, 2 restants (P2,P3)', (() => { const p = A.avisProgress(lot3b); return p.partiel && p.done.length === 1 && p.restants.length === 2 && p.restants[0].attachmentId === 'P2'; })());
t('bouton : lot entamé → « Reprendre (1/3 traité) »', /Reprendre \(1\/3 trait/.test(A.actionBtnLabel(lot3b)), A.actionBtnLabel(lot3b));
t('détail : lot entamé affiche l’avancement « 1 avis traité(s) sur 3 »', /1 avis trait.* sur 3/.test(A.detailHtml(lot3b)));

// --- DKV déjà importée → « Voir la facture dans Contrôle » ---
globalThis.window.FP_DATA = { factures: [
  { id: 'FA-x', numeroFacture: '26/656284890/001', source: 'presta-p_dkv', fournisseur: 'DKV' },
  { id: 'FA-y', numeroFacture: '2026-999', source: null, fournisseur: 'Garage Dupont' },
] };
globalThis.FP_DATA = globalThis.window.FP_DATA;
const facMail = { id: 'AV-f1', message_id: 'mf1', domaine: 'facture', action: 'facture_saisir', statut: 'a_verifier', dossier_ref: {},
  pieces: [{ filename: '4302800060_2026-11-30_FR_E-INVOICE_26-656284890-001.pdf', attachmentId: 'F1' }] };
t('factureDkvExistante : relevé DKV déjà importé (source=presta) est retrouvé par le n° du nom de PDF', !!A.factureDkvExistante(facMail));
t('bouton facture prestataire (DKV déjà enregistrée) → « Vérifier dans DKV » (destination affichée)', /Vérifier dans DKV/.test(A.actionBtnLabel(facMail)), A.actionBtnLabel(facMail));
t('_tabDeFacture : source=presta-p_dkv → sous-onglet « p_dkv »', A._tabDeFacture({ source: 'presta-p_dkv' }) === 'p_dkv');
const facNew = Object.assign({}, facMail, { pieces: [{ filename: 'facture_garage_2027-123.pdf', attachmentId: 'F9' }] });
t('facture NON importée → bouton normal « Vérifier la facture »', /Vérifier la facture/.test(A.actionBtnLabel(facNew)), A.actionBtnLabel(facNew));

// --- SINISTRE multi-pièces : cocher plusieurs + type par pièce + « Rattacher les N » (cas Verspieren) ---
// Un mail d'assureur avec 3 PDF (expertise + facture + courrier) → multi-sélection directe dans le panneau.
t('typeDePiece détecte l’expertise au nom de fichier', A.typeDePiece('Rapport-expertise-263059636.pdf') === 'expertise');
t('typeDePiece détecte la facture', A.typeDePiece('Facture-CAR-WORLD-F-2026-626.pdf') === 'facture');
const sinMulti = { id: 'AV-s1', message_id: 'ms1', from_email: 'gestion@courtier-exemple.fr', objet: 'ZB-975-LN N°AGH 10000002', recu_le: '2026-12-09T09:00:00Z', extrait: '', domaine: 'sinistre', action: 'sinistre_piece', statut: 'a_verifier', dossier_ref: { plaque: 'ZB-975-LN' }, pieces: [
  { attachmentId: 'S1', filename: '263059636_5666782.pdf' },
  { attachmentId: 'S2', filename: 'Facture-CAR-WORLD-F-2026-626.pdf' },
  { attachmentId: 'S3', filename: 'Dom-inferieurs-franchise.pdf' },
] };
const detSM = A.detailHtml(sinMulti);
t('multi : 3 cases à cocher', (detSM.match(/gav-pcm-sel/g) || []).length === 3);
t('multi : 3 sélecteurs de rubrique', (detSM.match(/gav-pcm-type/g) || []).length === 3);
t('multi : bouton « Tout sélectionner »', /gav-pcm-all/.test(detSM));
t('multi : bouton « Rattacher les pièces sélectionnées (3) » + data-sinmulti', /Rattacher les pièces sélectionnées \(3\)/.test(detSM) && /data-sinmulti="1"/.test(detSM));
t('multi : plus de « Importer celle-ci » (remplacé par la multi-sélection)', !/Importer celle-ci/.test(detSM));
// Sinistre à UNE seule pièce → PAS de multi (parcours classique conservé).
const sin1 = Object.assign({}, sinMulti, { pieces: [{ attachmentId: 'S1', filename: 'courrier.pdf' }] });
t('1 pièce → pas de multi-sélection', !/gav-pcm-sel/.test(A.detailHtml(sin1)));
// Un sinistre traité ne montre pas le multi-sélecteur (lecture seule).
t('sinistre traité → pas de multi-sélection', !/gav-pcm-sel/.test(A.detailHtml(Object.assign({}, sinMulti, { statut: 'applique' }))));

// --- MULTI-factures (3 factures Garage Exemple dans un mail « facture ») ---
const facMail3 = { id: 'FV-1', message_id: 'mF', from_email: 'garage-exemple@gmail.com', objet: 'FACTURES', domaine: 'facture', action: 'facture_saisir', statut: 'a_verifier', dossier_ref: { plaque: 'ZG188CB' },
  pieces: [{ filename: 'Facture-634.pdf', attachmentId: 'F634' }, { filename: 'Facture-635.pdf', attachmentId: 'F635' }, { filename: 'Facture-636.pdf', attachmentId: 'F636' }] };
t('facAttachments : les 3 factures PDF', A.facAttachments(facMail3).length === 3 && A.facAttachments(facMail3)[0].attachmentId === 'F634');
const fprg0 = A.facProgress(facMail3);
t('facProgress initial : total 3, 0 fait, 3 restantes', fprg0.total === 3 && fprg0.done.length === 0 && fprg0.restants.length === 3 && !fprg0.partiel);
const detF = A.detailHtml(facMail3);
t('détail multi-factures : cases + Tout sélectionner + bouton « Vérifier les factures sélectionnées (3) »',
  /gav-pcm-sel/.test(detF) && /gav-pcm-all/.test(detF) && /data-facmulti="1"/.test(detF) && /Vérifier les factures sélectionnées \(3\)/.test(detF));
t('détail multi-factures : PAS de « Importer celle-ci » (ancien mono-choix)', !/Importer celle-ci/.test(detF));
t('A.verifierFacturesMulti branché', typeof A.verifierFacturesMulti === 'function');
// Mention « Non sélectionnée » : chaque pièce facture cochable porte .gav-pcm-hint (le libellé est basculé en
// « Non sélectionnée » au décochage ; la pièce reste consultable et ne bloque pas la clôture du mail).
t('multi-factures : chaque pièce a un libellé .gav-pcm-hint (bascule « Non sélectionnée »)',
  (detF.match(/gav-pcm-hint/g) || []).length === 3);
// REPRISE : une facture déjà enregistrée (facProgress.done) → non cochable + compteur sur restantes.
const facResume = Object.assign({}, facMail3, { payload: { facProgress: { total: 3, done: ['F634'] } } });
const fprg1 = A.facProgress(facResume);
t('facProgress reprise : 1 fait / 2 restantes / partiel', fprg1.done.length === 1 && fprg1.restants.length === 2 && fprg1.partiel === true);
const detR = A.detailHtml(facResume);
t('reprise : facture faite « déjà enregistrée » + bouton compte 2 restantes', /déjà enregistrée/.test(detR) && /Vérifier les factures sélectionnées \(2\)/.test(detR) && /déjà enregistrée\(s\) sur 3/.test(detR));
// Un mail prestataire (DKV/Ulys/Total) avec PLUSIEURS PDF → MULTI-sélection via le parcours prestataire
// (bouton « Vérifier dans <presta> (N) »). Chaque PDF est importé à la suite par le parseur du prestataire.
const relDkv = { id: 'FV-2', message_id: 'mD', domaine: 'facture', action: 'facture_saisir', statut: 'a_verifier', dossier_ref: {},
  pieces: [{ filename: 'DKV-26-656284890-001.pdf', attachmentId: 'D1' }, { filename: 'DKV-26-656284891-001.pdf', attachmentId: 'D2' }] };
t('mail prestataire DKV 2 PDF → multi « Vérifier dans DKV (2) »', /Vérifier dans DKV \(2\)/.test(A.detailHtml(relDkv)) && /data-facmulti="1"/.test(A.detailHtml(relDkv)), A.detailHtml(relDkv).match(/gav-go[^<]*/));
// Facture unique → parcours classique (pas de multi).
t('1 seule facture → pas de multi-factures', !/data-facmulti/.test(A.detailHtml(Object.assign({}, facMail3, { pieces: [{ filename: 'Facture-634.pdf', attachmentId: 'F634' }] }))));
// Facture traitée → lecture seule, pas de multi.
t('facture traitée → pas de multi-factures', !/data-facmulti/.test(A.detailHtml(Object.assign({}, facMail3, { statut: 'applique' }))));

// --- MULTI-SÉLECTION AMENDE (avis + justificatif) : composant commun, plus de « Importer celle-ci » ---
t('amendePieceRole: justificatif détecté au nom', A.amendePieceRole('justificatif_reglement_avis_333.pdf') === 'justificatif');
t('amendePieceRole: reçu détecté au nom', A.amendePieceRole('Page de confirmation.pdf') === 'justificatif');
t('amendePieceRole: avis par défaut', A.amendePieceRole('3000000003_ACOE2.20261212.060200.pdf') === 'avis');
(function () {
  // Cas réel 15/12 : mail amende avec avis + justificatif, amende connue (n° d'avis).
  const it = { id: 'AVm2', message_id: 'mm', from_email: 'lea.exemple@societe-exemple.fr', objet: 'Re: [Votre démarche] Avis de contravention électronique', recu_le: '2026-12-15T16:01:00Z', extrait: 'avis + règlement', domaine: 'amende', action: 'a_verifier', statut: 'a_verifier', dossier_ref: { numeroAvis: '3000000003' }, pieces: [{ filename: '3000000003_ACOE2.20261212.060200.pdf', attachmentId: 'a1' }, { filename: 'justificatif_reglement_avis_33330000000031.pdf', attachmentId: 'a2' }] };
  const d = A.detailHtml(it);
  t('amende 2 pièces → bouton « Traiter les pièces sélectionnées (2) »', /Traiter les pièces sélectionnées \(2\)/.test(d) && /data-amendemulti="1"/.test(d));
  t('amende 2 pièces → cases à cocher + « Tout sélectionner » (plus « Importer celle-ci »)', /gav-pcm-sel/.test(d) && /Tout sélectionner/.test(d) && !/Importer celle-ci/.test(d));
  t('amende 2 pièces → rôle par pièce (avis / justificatif)', /gav-pcm-role/.test(d) && /Justificatif de paiement/.test(d) && /Avis de contravention/.test(d));
})();
// Amende à UNE seule pièce → parcours inchangé (pas de multi-sélection).
t('amende 1 pièce → parcours inchangé (pas de multi-sélection)',
  !/data-amendemulti/.test(A.detailHtml({ id: 'AVm1', message_id: 'm1', domaine: 'amende', action: 'a_verifier', statut: 'a_verifier', dossier_ref: { numeroAvis: '111' }, pieces: [{ filename: 'recu.pdf', attachmentId: 'a1' }] })));
// Amende traitée → pas de multi-sélection.
t('amende traitée → pas de multi-sélection',
  !/data-amendemulti/.test(A.detailHtml({ id: 'AVm3', message_id: 'm3', domaine: 'amende', action: 'a_verifier', statut: 'applique', dossier_ref: { numeroAvis: '111' }, pieces: [{ filename: 'avis.pdf', attachmentId: 'a1' }, { filename: 'recu.pdf', attachmentId: 'a2' }] })));

// --- MULTI-pièces PRESTATAIRE (Total/DKV/Ulys) : bouton « Vérifier dans <presta> (N) », plus « Importer celle-ci » ---
(function () {
  // Cas réel 15/12 : mail « Factures Total » avec 2 PDF Total Fleet (TF…FAC…_OC).
  const it = { id: 'FT', message_id: 'mt', from_email: 'lea.exemple@societe-exemple.fr', objet: 'Factures Total 30/11/2026', recu_le: '2026-12-15T14:59:00Z', domaine: 'facture', action: 'facture_saisir', statut: 'a_verifier', dossier_ref: { fournisseur: 'TotalEnergies' }, pieces: [{ filename: 'TF10000001_20261130FAC004838_G1Q00001_OC.pdf', attachmentId: 't1' }, { filename: 'TF10000001_20261130FAC004838_K1000002_OC.pdf', attachmentId: 't2' }] };
  const d = A.detailHtml(it);
  t('facture prestataire 2 PDF → bouton « Vérifier dans TotalEnergies (2) »', /Vérifier dans TotalEnergies \(2\)/.test(d) && /data-facmulti="1"/.test(d), d.match(/gav-go[^<]*/));
  t('facture prestataire 2 PDF → cases à cocher + « Tout sélectionner » (plus « Importer celle-ci »)', /gav-pcm-sel/.test(d) && /Tout sélectionner/.test(d) && !/Importer celle-ci/.test(d));
  t('verifierPrestaMulti existe', typeof A.verifierPrestaMulti === 'function');
})();
// Facture prestataire à 1 seul PDF → parcours inchangé (pas de multi).
t('facture prestataire 1 PDF → pas de multi (parcours dédié direct)',
  !/data-facmulti/.test(A.detailHtml({ id: 'FT1', message_id: 'm', domaine: 'facture', action: 'facture_saisir', statut: 'a_verifier', dossier_ref: { fournisseur: 'TotalEnergies' }, pieces: [{ filename: 'TF10000001_20261130FAC004838_G1Q00001_OC.pdf', attachmentId: 't1' }] })));

console.log(`\n${ok}/${ok + ko} OK`);
process.exit(ko ? 1 : 0);
