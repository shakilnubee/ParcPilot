/* ============================================================================
 *  Parc Pilot — Écran « À vérifier » (automatisation Gmail → actions)
 * ============================================================================
 *  Vue MAÎTRE-DÉTAIL : la liste des mails à vérifier à GAUCHE, le détail du mail
 *  sélectionné à DROITE (expéditeur, message, pièces jointes, véhicule proposé,
 *  ce qu'il reste à vérifier). Le PDF s'ouvre EN GRAND dans Parc Pilot (lecteur
 *  natif du navigateur, comme le scanner) avec bouton plein écran.
 *
 *  FACTURE : le bouton ouvre le FORMULAIRE de scan manuel (factures.html) avec le PDF
 *  d'origine déjà chargé et préremplis — l'enregistrement passe par le parcours métier
 *  existant (contrôle HT+TVA=TTC, anti-doublon FP.dupe, PDF joint), et le mail n'est
 *  marqué « traité » (applique) qu'APRÈS succès (sinon il reste à vérifier, avec la raison).
 *  AUTRES DOMAINES (amende, RDV, sinistre…) : pas encore d'enregistrement automatique.
 *  Le bouton OUVRE le dossier dans Parc Pilot pour une saisie MANUELLE et marque le mail
 *  « ouvert » (à finaliser) — JAMAIS « traité » tant que rien n'est écrit. L'utilisateur
 *  retire le mail quand il a terminé. (Un libellé ne doit jamais promettre une écriture
 *  qui n'a pas lieu.)
 *
 *  Réservé CEO/Admin (mêmes droits que l'accès serveur aux mails/PDF, gmail-read).
 *  Aucune suppression : un item change de statut (traçabilité). Lecture/MAJ via
 *  FP.supabase avec erreur VISIBLE (FP.notifyError). Tout rendu échappé (FP.esc).
 *
 *  Fonctions PURES (testables) : listItemHtml, detailHtml, actionBtnLabel,
 *  refSummary, lienDossier. Le reste utilise FP.supabase / le DOM.
 * ========================================================================== */
(function () {
  'use strict';
  var A = {};
  function esc(s) { return (window.FP && FP.esc) ? FP.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  // Décode les entités HTML (&lt; &gt; &amp; &#39; &eacute;…) d'un texte REÇU (objet / corps de mail déjà
  // encodé HTML par la source Gmail) AVANT de le ré-échapper via esc(). Sans ça, « &lt; » s'affichait brut.
  // Anti-XSS préservé : on ne parse AUCUN HTML (table + numérique uniquement), puis esc() ré-échappe tout.
  function decodeEntities(s) {
    s = String(s == null ? '' : s);
    if (s.indexOf('&') === -1) return s;
    var cp = function (n) { try { return (n >= 32 && n <= 0x10FFFF) ? String.fromCodePoint(n) : null; } catch (e) { return null; } };
    var NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', laquo: '\u00ab', raquo: '\u00bb', hellip: '\u2026', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d', ndash: '\u2013', mdash: '\u2014', euro: '\u20ac', deg: '\u00b0', eacute: '\u00e9', egrave: '\u00e8', ecirc: '\u00ea', euml: '\u00eb', agrave: '\u00e0', acirc: '\u00e2', ccedil: '\u00e7', ocirc: '\u00f4', ugrave: '\u00f9', ucirc: '\u00fb', icirc: '\u00ee', iuml: '\u00ef', Eacute: '\u00c9', Egrave: '\u00c8', Agrave: '\u00c0', Ccedil: '\u00c7' };
    return s.replace(/&#x([0-9a-fA-F]+);/g, function (m, h) { var c = cp(parseInt(h, 16)); return c == null ? m : c; })
            .replace(/&#(\d+);/g, function (m, d) { var c = cp(parseInt(d, 10)); return c == null ? m : c; })
            .replace(/&([a-zA-Z][a-zA-Z0-9]*);/g, function (m, name) { return Object.prototype.hasOwnProperty.call(NAMED, name) ? NAMED[name] : m; });
  }
  function escTxt(s) { return esc(decodeEntities(s)); }
  function toast(m, t) { try { (FP.toast || function () {})(m, t); } catch (e) {} }
  function err(m) { try { (FP.notifyError || FP.toast || function () {})(m); } catch (e) {} }

  var DOMAINE_LABEL = { facture: '🧾 Facture', amende: '🅿️ Amende', maintenance: '🔧 Maintenance', sinistre: '💥 Sinistre', assurance: '🛡️ Assurance', leasing: '📑 Leasing', vehdoc: '🚗 Doc véhicule', conddoc: '👤 Doc conducteur', relance: '📣 Relance', relevekm: '📏 Relevé km', edl: '📋 État des lieux', inconnu: '❓ À qualifier' };
  // Libellé DÉTAILLÉ de l'action (ligne « Action : … » du détail).
  var ACTION_LABEL = {
    facture_saisir: 'Saisir la facture (formulaire de scan)',
    amende_payee: 'Déposer le justificatif → amende payée',
    rdv_update: 'Enregistrer le RDV de la révision',
    sinistre_piece: 'Rattacher la pièce au dossier sinistre',
    a_verifier: 'À qualifier manuellement'
  };
  A.DOMAINE_LABEL = DOMAINE_LABEL; A.ACTION_LABEL = ACTION_LABEL;

  // Libellé du BOUTON principal — il ANNONCE l'action (demande explicite).
  // Types de document qui s'ARCHIVENT dans la fiche véhicule (un bucket réel existe) → routage PAR TYPE
  // (indépendant du domaine de tri) : dès que la pièce principale porte l'un de ces types (choisi par
  // l'utilisateur via le menu unifié, ou détecté), le bouton enregistre dans la fiche. Couvre Achat/Vente
  // (facture d'achat / de vente) + carte grise / cession / EDL — sans toucher le routage des factures.
  A._FICHE_DOC_TYPES = { 'carte-grise': 1, 'code-cession': 1, 'etat-des-lieux': 1, 'facture-achat': 1, 'facture-vente': 1 };
  A._ficheDocType = function (it) {
    try {
      var cls = A.classerPieces(it); if (!cls || cls.factureIdx == null) return '';
      var pj = (it.pieces || [])[cls.factureIdx]; if (!pj) return '';
      var raw = (pj.type != null ? pj.type : A.typeDePiece(pj.filename)) || '';
      var canon = (window.FP && FP.docTypes && FP.docTypes.canon) ? (FP.docTypes.canon(raw) || '') : raw;
      return A._FICHE_DOC_TYPES[canon] ? canon : '';
    } catch (e) { return ''; }
  };
  // Types de document CONDUCTEUR (classés dans une fiche conducteur, par choix du type ou par nom de fichier).
  A._COND_DOC_TYPES = { 'permis': 1, 'carte-identite': 1, 'titre-sejour': 1 };
  A._condDocType = function (it) {
    try {
      var cls = A.classerPieces(it); if (!cls || cls.factureIdx == null) return '';
      var pj = (it.pieces || [])[cls.factureIdx]; if (!pj) return '';
      var raw = (pj.type != null ? pj.type : '') || '';
      var canon = (window.FP && FP.docTypes && FP.docTypes.canon) ? (FP.docTypes.canon(raw) || '') : raw;
      if (A._COND_DOC_TYPES[canon]) return canon;
      var n = A._norm(pj.filename || '');
      if (/permis/.test(n)) return 'permis';
      if (/carte.?id|\bcni\b|identit/.test(n)) return 'carte-identite';
      if (/s[eé]jour/.test(n)) return 'titre-sejour';
      return '';
    } catch (e) { return ''; }
  };

  A.actionBtnLabel = function (it) {
    if (A._estCT(it)) return '🔧 Enregistrer le contrôle technique';
    // Amende NOUVELLE (pas un justificatif) : si un PDF (avis) est joint → on annonce le SCAN (même
    // parcours que le dépôt manuel) ; sinon ouverture honnête du dossier pour saisie à la main.
    if (it && it.domaine === 'amende' && it.action !== 'amende_payee') {
      var ref0 = it.dossier_ref || {};
      // Amende DÉJÀ enregistrée (n° d'avis reconnu dans la base, ou fil PP) → on OUVRE le dossier existant
      // (pas de doublon, statut de paiement inchangé). Sinon, avis PDF joint → on SCANNE le nouvel avis.
      if (ref0.numeroAvis || ref0.dossierId) return '🅿️ Ouvrir l’amende';
      var nAvis = A.avisAttachments(it).length;
      var prg = A.avisProgress(it);
      if (prg.partiel) return '🅿️ Reprendre (' + prg.done.length + '/' + prg.total + ' traité' + (prg.done.length > 1 ? 's' : '') + ')';
      if (nAvis > 1) return '🅿️ Traiter les ' + nAvis + ' amendes';
      return nAvis === 1 ? '🅿️ Scanner l’amende' : '↗ Ouvrir le dossier';
    }
    // ASSURANCE : un contrat / une attestation (carte verte) avec véhicule identifié → on ENREGISTRE
    // l'assurance (archive le PDF dans la fiche + renseigne assureur / n° de police / échéance via le
    // parcours structuré existant, NON destructif). Sans véhicule (contrat-cadre / flotte) → ouverture libre.
    if (it && it.domaine === 'assurance') {
      var ra0 = it.dossier_ref || {};
      return ra0.plaque ? '🛡️ Enregistrer l’assurance' : '↗ Ouvrir le dossier';
    }
    // LEASING : un contrat / une offre de leasing avec véhicule identifié → on ouvre le FORMULAIRE LLD
    // prérempli (loyer, durée, forfait km, dates lus du PDF) ; l'utilisateur vérifie puis enregistre.
    if (it && it.domaine === 'leasing') {
      var rl0 = it.dossier_ref || {};
      return rl0.plaque ? '📑 Enregistrer le contrat de leasing' : '↗ Ouvrir le dossier';
    }
    // DOCUMENT VÉHICULE (carte grise / cession) : archive dans la fiche (+ lecture carte grise).
    if (it && it.domaine === 'vehdoc') {
      var rv0 = it.dossier_ref || {};
      return rv0.plaque ? '🚗 Enregistrer dans la fiche' : '↗ Ouvrir le dossier';
    }
    // Routage PAR TYPE (achat/vente, carte grise, cession, EDL choisis sur la pièce) → archive fiche.
    if (it && it.dossier_ref && it.dossier_ref.plaque && A._ficheDocType(it)) return '🚗 Enregistrer dans la fiche';
    // DOCUMENT CONDUCTEUR (permis / identité / séjour) → classer dans une fiche conducteur (choisir/créer).
    if (it && (it.domaine === 'conddoc' || A._condDocType(it))) return '👤 Classer dans un conducteur';
    switch (it && it.action) {
      case 'facture_saisir': { var _p = A.prestataireDeFacture(it); return _p ? ('📂 Vérifier dans ' + _p.nom) : '🧾 Vérifier la facture'; }
      case 'amende_payee': return '🧾 Déposer le justificatif';
      case 'rdv_update': return '🗓️ Enregistrer le RDV';
      case 'sinistre_piece': return '📎 Rattacher la pièce au sinistre';
      default: return '↗ Ouvrir le dossier';
    }
  };

  A.fmtDate = function (d) { try { var dt = new Date(d); if (!isNaN(dt.getTime())) return dt.toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) {} return d || ''; };

  // Résumé lisible du dossier proposé (refs)
  A.refSummary = function (ref) {
    ref = ref || {};
    var bits = [];
    if (ref.numeroAvis) bits.push('avis ' + ref.numeroAvis);
    if (ref.sinistreKey) bits.push('sinistre ' + ref.sinistreKey);
    if (ref.dossierId) bits.push('dossier ' + ref.dossierId);
    if (ref.plaque) bits.push('plaque ' + ref.plaque);
    return bits.join(' · ') || '— (à préciser)';
  };

  // Changements de statut RÉELLEMENT possibles pour un mail (PUR, testable). On ne propose JAMAIS de poser
  // « traité » / « appliqué » à la main : ces statuts ne viennent que d'une action métier (RDV validé,
  // facture importée). On propose seulement : remettre à vérifier, ignorer (sortir de la file), restaurer.
  A.statutsPossibles = function (it) {
    var s = (it && it.statut) || 'a_verifier';
    if (s === 'a_verifier') return [];                                   // ses actions principales suffisent
    if (s === 'retire') return [{ to: 'restore', label: '↩ Restaurer dans la liste' }];
    var out = [{ to: 'a_verifier', label: '↩ Remettre à vérifier' }];    // ouvert / ignore / corrige / confirme / applique
    if (s !== 'ignore') out.push({ to: 'ignore', label: '✕ Ignorer' });
    return out;
  };
  A._statutMenuHtml = function (it) {
    var opts = A.statutsPossibles(it);
    if (!opts.length) return '';
    return '<div class="gav-d-statut"><span class="gav-muted" style="font-size:.76rem;font-weight:700">Changer le statut :</span>'
      + opts.map(function (o) { return ' <button type="button" class="btn btn-outline gav-setstatut" data-to="' + esc(o.to) + '" style="font-size:.76rem">' + esc(o.label) + '</button>'; }).join('')
      + '</div>';
  };

  // Véhicule proposé (immat lisible) à partir de la plaque de la proposition.
  A.vehLabel = function (it) {
    var ref = (it && it.dossier_ref) || {};
    if (!ref.plaque) return '';
    var v = (window.FP && FP.vehByImmat) ? FP.vehByImmat(ref.plaque) : null;
    var fmt = (window.FP && FP.immatFmt) ? FP.immatFmt(ref.plaque) : ref.plaque;
    return v ? (fmt + (v.marque ? ' · ' + v.marque + ' ' + (v.modele || '') : '')) : fmt;
  };

  // --- ITEM de LISTE (gauche) — PUR. Compact : type, objet, véhicule, « à vérifier ». ---
  A.listItemHtml = function (it, selId) {
    it = it || {};
    var dom = DOMAINE_LABEL[it.domaine] || DOMAINE_LABEL.inconnu;
    var traite = it.statut && it.statut !== 'a_verifier';
    var veh = A.vehLabel(it);
    var nPj = (Array.isArray(it.pieces) ? it.pieces.length : 0);
    return '<button type="button" class="gav-item' + (it.id === selId ? ' sel' : '') + '" data-id="' + esc(it.id) + '">'
      + '<div class="gav-item-top"><span class="gav-dom">' + dom + '</span>'
      + (traite ? (A._estAReprendre(it) ? '<span class="gav-statut gav-areprendre">à reprendre</span>' : '<span class="gav-statut gav-' + esc(it.statut) + '">' + esc(it.statut) + '</span>') : '')
      + '<span class="gav-date">' + esc(A.fmtDate(it.recu_le || it.cree_le)) + '</span></div>'
      + '<div class="gav-obj">' + escTxt(it.objet || '(sans objet)') + '</div>'
      + '<div class="gav-item-sub">' + esc(it.from_email || '—') + '</div>'
      + (veh ? '<div class="gav-item-veh">🚗 ' + esc(veh) + '</div>' : '')
      + (nPj ? '<div class="gav-item-pj">📎 ' + nPj + ' pièce' + (nPj > 1 ? 's' : '') + '</div>' : '')
      + (it.motif_blocage ? '<div class="gav-item-motif">⚠️ ' + esc(it.motif_blocage) + '</div>' : '')
      + '</button>';
  };

  // --- DÉTAIL (droite) — PUR. Expéditeur, message, pièces, dossier, actions. ---
  A.detailHtml = function (it) {
    if (!it) return '<div class="gav-empty">Sélectionne un mail à gauche pour voir le détail.</div>';
    var ref = it.dossier_ref || {};
    var pieces = Array.isArray(it.pieces) ? it.pieces : [];
    var dom = DOMAINE_LABEL[it.domaine] || DOMAINE_LABEL.inconnu;
    var act = ACTION_LABEL[it.action] || esc(it.action || '—');
    var traite = it.statut && it.statut !== 'a_verifier';
    var ouvert = it.statut === 'ouvert';   // dossier ouvert pour saisie manuelle (non facture) : JAMAIS « traité »
    var veh = A.vehLabel(it);
    var retire = it.statut === 'retire';
    var cls = A.classerPieces(it);
    // SINISTRE à plusieurs pièces → MULTI-sélection directe (cocher plusieurs + type par pièce + aperçu),
    // au lieu de « Importer celle-ci » (qui ne garde qu'une pièce). Toutes les pièces cochées sont rattachées
    // au MÊME dossier en une validation (chacune dans sa rubrique : expertise → Rapport d'expertise, facture →
    // circuit de facturation, courrier → Courrier assureur). Repli « 1 pièce » pour les autres domaines.
    var sinMulti = (it.domaine === 'sinistre' && !traite && !retire
      && cls.pieces.filter(function (p) { return p.attachmentId; }).length >= 2);
    // FACTURE à plusieurs factures (garage ordinaire, pas un relevé prestataire DKV/Ulys/Total) → MULTI-sélection :
    // cocher 1..N factures + « Tout sélectionner », puis les vérifier À LA SUITE (une par une, compteur « Facture X sur N »).
    var facPresta = (it.domaine === 'facture') ? A.prestataireDeFacture(it) : null;
    // Facture à plusieurs PDF — garage ordinaire OU relevés/factures d'un PRESTATAIRE (Total/DKV/Ulys) →
    // MULTI-sélection COMMUNE : cocher 1..N + « Tout sélectionner », vérifiées À LA SUITE. Le routage du
    // bouton dépend ensuite du prestataire (parcours Contrôle dédié) ou non (formulaire générique).
    var facMulti = (it.domaine === 'facture' && !traite && !retire && A.facAttachments(it).length >= 2);
    var facPrg = facMulti ? A.facProgress(it) : null;
    // AMENDE à plusieurs pièces (avis + justificatif de paiement, ou plusieurs avis) → MULTI-sélection
    // COMMUNE : cocher les pièces + rôle par pièce (Avis / Justificatif), puis « Traiter les pièces
    // sélectionnées (N) » — remplace l'ancien « Importer celle-ci » (qui ne gardait qu'une pièce).
    var amendeMulti = (it.domaine === 'amende' && !traite && !retire
      && cls.pieces.filter(function (p) { return p.attachmentId; }).length >= 2);
    var nSel = 0;
    var piecesHtml;
    if (!pieces.length) {
      piecesHtml = '<div class="gav-d-nopj">Aucune pièce jointe.</div>';
    } else if (facMulti) {
      var fDone = (facPrg.done) || [];
      var fRows = A.facAttachments(it).map(function (p) {
        var isDone = fDone.indexOf(p.attachmentId) !== -1;
        var checked = !isDone;   // restantes cochées par défaut ; déjà enregistrées = non cochables
        if (checked) nSel++;
        return '<div class="gav-pcm' + (checked ? ' sel' : '') + '">'
          + '<label class="gav-pcm-chk"><input type="checkbox" class="gav-pcm-sel" data-i="' + p.idx + '"' + (checked ? ' checked' : '') + (isDone ? ' disabled' : '') + '></label>'
          + '<div class="gav-pcm-main"><div class="gav-pc-name">' + esc(p.filename) + '</div>'
          +   (isDone ? '<span class="gav-pc-no">✓ déjà enregistrée</span>' : '<span class="gav-pcm-hint gav-muted" style="font-size:.72rem">🧾 facture — vérifiée séparément</span>') + '</div>'
          + '<button type="button" class="gav-pc-open" data-piece="' + p.idx + '">👁 Ouvrir</button>'
          + '</div>';
      }).join('');
      piecesHtml = '<div class="gav-pcm-head"><button type="button" class="gav-pcm-all" data-all="0">☑︎ Tout sélectionner</button>'
        + '<span class="gav-muted" style="font-size:.74rem">Coche les factures — chacune s’ouvrira à la suite dans le formulaire.</span></div>'
        + '<div class="gav-pcm-list">' + fRows + '</div>'
        + (facPrg.partiel ? '<div class="gav-pc-choix" style="background:#DBEAFE;color:#1E3A8A">📥 ' + facPrg.done.length + ' facture(s) déjà enregistrée(s) sur ' + facPrg.total + ' — « Vérifier » reprend les restantes, sans doublon.</div>' : '');
    } else if (sinMulti) {
      // Options groupées par famille via le RÉFÉRENTIEL UNIFIÉ FP.DOC_TYPES (repli : ancienne liste plate).
      var topts = function (t) { return (window.FP && FP.docTypes) ? FP.docTypes.optionsHtml(t) : A.PIECE_TYPES.map(function (o) { return '<option value="' + o.v + '"' + (o.v === t ? ' selected' : '') + '>' + esc(o.label) + '</option>'; }).join(''); };
      var rows = cls.pieces.map(function (p) {
        var hasPdf = !!p.attachmentId;
        var tdef = (p.type != null ? p.type : A.typeDePiece(p.filename)) || '';
        var checked = hasPdf && (p.selected !== false);   // par défaut : toutes les pièces PDF cochées
        if (checked) nSel++;
        return '<div class="gav-pcm' + (checked ? ' sel' : '') + '">'
          + '<label class="gav-pcm-chk"><input type="checkbox" class="gav-pcm-sel" data-i="' + p.idx + '"' + (checked ? ' checked' : '') + (hasPdf ? '' : ' disabled') + '></label>'
          + '<div class="gav-pcm-main">'
          +   '<div class="gav-pc-name">' + esc(p.filename) + '</div>'
          +   (hasPdf ? '<select class="gav-pcm-type" data-i="' + p.idx + '" title="Rubrique de rattachement — corrige-la si besoin">' + topts(tdef) + '</select>' : '<span class="gav-pc-no">pas de PDF</span>')
          + '</div>'
          + (hasPdf ? '<button type="button" class="gav-pc-open" data-piece="' + p.idx + '">👁 Ouvrir</button>' : '')
          + '</div>';
      }).join('');
      piecesHtml = '<div class="gav-pcm-head"><button type="button" class="gav-pcm-all" data-all="0">☑︎ Tout sélectionner</button>'
        + '<span class="gav-muted" style="font-size:.74rem">Coche les pièces à rattacher et vérifie leur rubrique.</span></div>'
        + '<div class="gav-pcm-list">' + rows + '</div>';
    } else if (amendeMulti) {
      // Rôle par pièce : Avis de contravention vs Justificatif de paiement (auto-détecté au nom, corrigeable).
      var aropts = function (role) {
        return [['avis', '🅿️ Avis de contravention'], ['justificatif', '🧾 Justificatif de paiement']]
          .map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === role ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
      };
      var aRows = cls.pieces.map(function (p) {
        var hasPdf = !!p.attachmentId;
        var role = A.amendePieceRole(p.filename);
        var checked = hasPdf;   // toutes les pièces PDF cochées par défaut
        if (checked) nSel++;
        return '<div class="gav-pcm' + (checked ? ' sel' : '') + '">'
          + '<label class="gav-pcm-chk"><input type="checkbox" class="gav-pcm-sel" data-i="' + p.idx + '"' + (checked ? ' checked' : '') + (hasPdf ? '' : ' disabled') + '></label>'
          + '<div class="gav-pcm-main"><div class="gav-pc-name">' + esc(p.filename) + '</div>'
          +   (hasPdf ? '<select class="gav-pcm-role" data-i="' + p.idx + '" title="Rôle de la pièce — corrige si besoin">' + aropts(role) + '</select>' : '<span class="gav-pc-no">pas de PDF</span>')
          + '</div>'
          + (hasPdf ? '<button type="button" class="gav-pc-open" data-piece="' + p.idx + '">👁 Ouvrir</button>' : '')
          + '</div>';
      }).join('');
      piecesHtml = '<div class="gav-pcm-head"><button type="button" class="gav-pcm-all" data-all="0">☑︎ Tout sélectionner</button>'
        + '<span class="gav-muted" style="font-size:.74rem">Coche les pièces à traiter. Le justificatif passe l’amende « payée » si le règlement est confirmé ; l’avis est joint à l’amende.</span></div>'
        + '<div class="gav-pcm-list">' + aRows + '</div>';
    } else {
      piecesHtml = '<div class="gav-pc-list">' + cls.pieces.map(function (p) {
          var isSel = (p.idx === cls.factureIdx);
          var badge = A.pieceBadge(p);
          var ouvrable = p.analysable !== false;   // PDF/image : aperçu intégré ; sinon téléchargement
          return '<div class="gav-pc gav-pc-' + p.role + (isSel ? ' sel' : '') + '">'
            + '<div class="gav-pc-info">'
            +   '<div class="gav-pc-role">' + esc(A.roleLabel(p.role, isSel)) + '</div>'
            +   '<div class="gav-pc-name">' + esc(p.filename) + '</div>'
            +   (badge ? '<div class="gav-pc-badge">' + badge + '</div>' : '')
            + '</div>'
            + '<div class="gav-pc-act">'
            +   (p.attachmentId ? '<button type="button" class="gav-pc-open" data-piece="' + p.idx + '">' + (ouvrable ? '👁 Ouvrir' : '⬇️ Télécharger') + '</button>' : '')
            +   (p.attachmentId && ouvrable && !isSel && !traite && !retire ? '<button type="button" class="gav-pc-pick" data-pick="' + p.idx + '">Importer celle-ci</button>' : '')
            + '</div>'
          + '</div>';
        }).join('')
        + (cls.choixRequis && !traite && !retire ? '<div class="gav-pc-choix">⚠️ Plusieurs documents possibles — choisis la <b>facture</b> à importer (« Importer celle-ci »). Le relevé reste consultable dans le mail, il ne crée pas de facture.</div>' : '')
        + '</div>';
    }
    var actions;
    if (retire) {
      actions = '<div class="gav-d-done" style="color:#64748b">🗑️ Retiré de Parc Pilot</div>'
        + '<div class="gav-muted" style="font-size:.78rem;margin-top:4px">Le mail d’origine dans Gmail et les factures déjà enregistrées restent accessibles. La synchronisation ne recréera pas cette entrée.</div>'
        + '<div class="gav-d-actions"><button type="button" class="btn btn-outline gav-restaurer">↩ Restaurer dans la liste</button></div>';
    } else if (ouvert) {
      // Dossier ouvert pour saisie MANUELLE (amende / RDV / sinistre…). Rien n'a été enregistré : on le dit.
      actions = '<div class="gav-d-done" style="color:#B45309">↗ Ouvert — à finaliser dans le dossier</div>'
        + '<div class="gav-d-motif">Ce type de mail n’est pas encore enregistré automatiquement dans Parc Pilot. Ouvre le dossier, fais la saisie à la main, puis retire ce mail quand c’est fait.</div>'
        + '<div class="gav-d-actions">'
        + '<button type="button" class="btn btn-dark gav-go" data-id="' + esc(it.id) + '">' + esc(A.actionBtnLabel(it)) + '</button>'
        + '<button type="button" class="btn btn-outline gav-correct" data-id="' + esc(it.id) + '">✎ Corriger le rattachement</button>'
        + '<button type="button" class="btn btn-outline gav-retirer">🗑️ Retirer de Parc Pilot</button>'
        + '</div>'
        + A._statutMenuHtml(it);
    } else if (traite) {
      actions = (A._estAReprendre(it)
          ? '<div class="gav-d-done" style="color:#B45309">⚠️ À reprendre — facture non enregistrée</div><div class="gav-d-motif">Facture confirmée avant le correctif du parcours — l’enregistrement n’a pas pu être vérifié. Clique « Reprendre le traitement ».</div>'
          : '<div class="gav-d-done">✓ Déjà traité (' + esc(it.statut) + ')</div>')
        + '<div class="gav-d-actions">'
        + '<button type="button" class="btn btn-dark gav-reprendre">🔄 Reprendre le traitement</button>'
        + '<button type="button" class="btn btn-outline gav-retirer">🗑️ Retirer de Parc Pilot</button>'
        + '</div>' + A._statutMenuHtml(it) + '<div class="gav-reprise" id="gav-reprise" hidden></div>';
    } else {
      actions = '<div class="gav-d-actions">'
        + '<button type="button" class="btn btn-dark gav-go" data-id="' + esc(it.id) + '"' + (sinMulti ? ' data-sinmulti="1"' : (facMulti ? ' data-facmulti="1"' : (amendeMulti ? ' data-amendemulti="1"' : ''))) + '>' + esc(sinMulti ? ('📎 Rattacher les pièces sélectionnées (' + nSel + ')') : (facMulti ? (facPresta ? ('📂 Vérifier dans ' + facPresta.nom + ' (' + nSel + ')') : ('🧾 Vérifier les factures sélectionnées (' + nSel + ')')) : (amendeMulti ? ('🧾 Traiter les pièces sélectionnées (' + nSel + ')') : A.actionBtnLabel(it)))) + '</button>'
        // Entretien d'un véhicule en LEASING pris en charge par le loueur (inclus au loyer) : enregistrer
        // l'intervention dans le carnet SANS créer de facture. Choix laissé à l'utilisateur (le fait qu'un
        // montant figure / qu'un véhicule soit en leasing ne suffit pas à décider — on propose les 2 actions).
        + (it.domaine === 'facture' && !facMulti ? '<button type="button" class="btn btn-outline gav-entretien" data-id="' + esc(it.id) + '" title="Entretien inclus dans le leasing — ajouter au carnet sans créer de facture ni de dépense">🔧 Entretien seul (inclus leasing)</button>' : '')
        + '<button type="button" class="btn btn-outline gav-correct" data-id="' + esc(it.id) + '">✎ Corriger le rattachement</button>'
        + '<button type="button" class="btn btn-outline gav-ignore" data-id="' + esc(it.id) + '">✕ Ignorer</button>'
        + '<button type="button" class="btn btn-outline gav-retirer">🗑️ Retirer</button>'
        + '</div>';
    }
    return '<button type="button" class="gav-d-back">← Liste</button>'
      + '<div class="gav-d-head"><span class="gav-dom">' + dom + '</span>'
      + (traite ? (A._estAReprendre(it) ? '<span class="gav-statut gav-areprendre">à reprendre</span>' : '<span class="gav-statut gav-' + esc(it.statut) + '">' + esc(it.statut) + '</span>') : '')
      + '<span class="gav-date">' + esc(A.fmtDate(it.recu_le || it.cree_le)) + '</span></div>'
      + '<div class="gav-d-obj">' + escTxt(it.objet || '(sans objet)') + '</div>'
      + '<div class="gav-d-from"><b>De :</b> ' + esc(it.from_email || '—') + '</div>'
      + '<div class="gav-d-label"><b>Type :</b> ' + dom.replace(/^[^ ]+ /, '') + '</div>'
      + (veh ? '<div class="gav-d-label"><b>Véhicule proposé :</b> ' + esc(veh) + '</div>' : '<div class="gav-d-label"><b>Véhicule proposé :</b> <span class="gav-muted">à préciser</span></div>')
      + '<div class="gav-d-label"><b>Dossier proposé :</b> ' + esc(A.refSummary(ref)) + '</div>'
      + '<div class="gav-d-label"><b>Action :</b> ' + act + '</div>'
      + ((it.domaine === 'amende' && A.avisProgress(it).partiel)
          ? '<div class="gav-d-motif" style="background:#DBEAFE;color:#1E3A8A">📥 ' + A.avisProgress(it).done.length + ' avis traité(s) sur ' + A.avisProgress(it).total + ' — « ' + esc(A.actionBtnLabel(it).replace(/^🅿️\s*/, '')) + ' » ouvre les avis restants.</div>'
          : '')
      + (it.motif_blocage ? '<div class="gav-d-motif">⚠️ À vérifier : ' + esc(it.motif_blocage) + '</div>' : '')
      + '<div class="gav-d-msg-t">Message</div><div class="gav-d-msg">' + (it.extrait ? escTxt(it.extrait) : '<span class="gav-muted">(aperçu indisponible)</span>') + '</div>'
      + '<div class="gav-d-msg-t">Pièces jointes</div>' + piecesHtml
      + actions;
  };

  A.styleOnce = function () {
    if (document.getElementById('gav-style')) return;
    var s = document.createElement('style'); s.id = 'gav-style';
    s.textContent = [
      '.gav-wrap{display:flex;flex-direction:column;gap:12px}',
      '.gav-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      '.gav-md{display:grid;grid-template-columns:minmax(260px,360px) 1fr;gap:14px;align-items:start}',
      '.gav-listwrap{max-height:72vh;overflow:auto;padding-right:2px}',
      '.gav-search{position:sticky;top:0;z-index:3;display:flex;align-items:center;gap:6px;background:var(--fp-card,#fff);padding:2px 0 8px}',
      'body.fp-dark .gav-search{background:#0b1220}',
      '.gav-search input{flex:1;min-width:0;border:1px solid var(--fp-border,#E2E8F0);border-radius:10px;padding:7px 10px;font-size:.84rem;background:#fff;color:inherit}',
      'body.fp-dark .gav-search input{background:#0b1220;border-color:#243044}',
      '.gav-search button{border:1px solid var(--fp-border,#E2E8F0);background:var(--fp-bg,#F1F5F9);border-radius:10px;width:32px;height:32px;cursor:pointer;font-size:.9rem;flex:0 0 auto}',
      '.gav-list{display:flex;flex-direction:column;gap:8px}',
      '.gav-item{text-align:left;border:1px solid var(--fp-border,#E2E8F0);border-radius:12px;padding:10px 12px;background:#fff;cursor:pointer;width:100%;display:block}',
      '.gav-item:hover{border-color:var(--fp-primary,#2563EB)}',
      '.gav-item.sel{border-color:var(--fp-primary,#2563EB);box-shadow:0 0 0 2px rgba(37,99,235,.15)}',
      'body.fp-dark .gav-item{background:#0b1220;border-color:#243044}',
      '.gav-item-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.gav-dom{font-weight:800;font-size:.82rem}',
      '.gav-date{margin-left:auto;font-size:.7rem;color:var(--fp-muted,#64748B)}',
      '.gav-obj{font-weight:700;font-size:.85rem;margin-top:3px;word-break:break-word}',
      '.gav-item-sub{font-size:.75rem;color:var(--fp-muted,#64748B);word-break:break-word}',
      '.gav-item-veh{font-size:.76rem;margin-top:3px}',
      '.gav-item-pj{font-size:.72rem;color:var(--fp-muted,#64748B);margin-top:2px}',
      '.gav-item-motif{font-size:.72rem;color:#B45309;margin-top:3px}',
      '.gav-detail{border:1px solid var(--fp-border,#E2E8F0);border-radius:14px;padding:16px;background:#fff;min-height:220px;min-width:0}',
      'body.fp-dark .gav-detail{background:#0b1220;border-color:#243044}',
      '.gav-d-back{display:none;background:none;border:none;color:var(--fp-primary,#2563EB);font-weight:700;font-size:.82rem;cursor:pointer;margin-bottom:6px;padding:0}',
      '.gav-d-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.gav-d-obj{font-weight:800;font-size:1rem;margin:6px 0;word-break:break-word}',
      '.gav-d-from,.gav-d-label{font-size:.82rem;margin-top:4px;word-break:break-word}',
      '.gav-muted{color:var(--fp-muted,#64748B)}',
      '.gav-d-motif{font-size:.8rem;color:#92400E;background:#FEF3C7;border-radius:8px;padding:7px 10px;margin-top:8px}',
      'body.fp-dark .gav-d-motif{background:#78350F;color:#FDE68A}',
      '.gav-d-msg-t{font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.03em;color:var(--fp-muted,#64748B);margin-top:12px}',
      '.gav-d-msg{font-size:.84rem;line-height:1.5;margin-top:4px;white-space:pre-wrap;word-break:break-word}',
      '.gav-d-pieces{display:flex;flex-wrap:wrap;gap:7px;margin-top:5px}',
      '.gav-piece{font-size:.78rem;background:var(--fp-bg,#F1F5F9);border:1px solid var(--fp-border,#E2E8F0);border-radius:8px;padding:4px 10px;cursor:pointer}',
      '.gav-piece:hover{border-color:var(--fp-primary,#2563EB)}',
      '.gav-d-nopj{font-size:.8rem;color:var(--fp-muted,#64748B);margin-top:4px}',
      '.gav-pc-badge{margin-top:2px}',
      '.gav-pc-fmt{display:inline-block;font-size:.68rem;font-weight:600;color:#92400E;background:#FEF3C7;border-radius:6px;padding:1px 7px}',
      '.gav-pc-fmt-ok{color:#166534;background:#DCFCE7}',
      'body.fp-dark .gav-pc-fmt{color:#FDE68A;background:#3A2E12}body.fp-dark .gav-pc-fmt-ok{color:#86EFAC;background:#0F2A18}',
      /* Pièces jointes : rôle (facture/relevé) + sélection d'import */
      '.gav-pc-list{display:flex;flex-direction:column;gap:7px;margin-top:5px}',
      '.gav-pc{display:flex;align-items:center;gap:10px;border:1px solid var(--fp-border,#E2E8F0);border-radius:10px;padding:8px 10px;background:var(--fp-bg,#F8FAFC)}',
      'body.fp-dark .gav-pc{background:#0b1220;border-color:#243044}',
      '.gav-pc.sel{border-color:#16a34a;box-shadow:0 0 0 2px rgba(22,163,74,.15);background:#F0FDF4}',
      'body.fp-dark .gav-pc.sel{background:#052e16;border-color:#16a34a}',
      '.gav-pc-info{min-width:0;flex:1}',
      '.gav-pc-role{font-size:.74rem;font-weight:800}',
      '.gav-pc-facture .gav-pc-role{color:#166534}.gav-pc-releve .gav-pc-role{color:#92400E}.gav-pc-autre .gav-pc-role{color:#475569}',
      'body.fp-dark .gav-pc-facture .gav-pc-role{color:#4ade80}body.fp-dark .gav-pc-releve .gav-pc-role{color:#fcd34d}',
      '.gav-pc-name{font-size:.74rem;color:var(--fp-muted,#64748B);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.gav-pc-act{display:flex;gap:6px;flex:0 0 auto}',
      '.gav-pc-open,.gav-pc-pick{border:1px solid var(--fp-border,#E2E8F0);background:#fff;border-radius:8px;padding:4px 9px;cursor:pointer;font-size:.76rem;font-weight:600;color:inherit}',
      '.gav-pc-pick{background:var(--fp-primary,#2563EB);color:#fff;border-color:var(--fp-primary,#2563EB)}',
      'body.fp-dark .gav-pc-open{background:#0b1220;border-color:#243044}',
      '.gav-pc-open:hover{border-color:var(--fp-primary,#2563EB)}',
      '.gav-pc-choix{font-size:.78rem;color:#92400E;background:#FEF3C7;border-radius:8px;padding:7px 10px;margin-top:4px}',
      'body.fp-dark .gav-pc-choix{background:#78350F;color:#FDE68A}',
      /* Multi-sélection (sinistre : plusieurs pièces rattachées en 1 fois) */
      '.gav-pcm-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:6px 0 7px}',
      '.gav-pcm-all{border:1px solid var(--fp-border,#E2E8F0);background:#fff;border-radius:8px;padding:4px 10px;cursor:pointer;font-size:.76rem;font-weight:700;color:inherit}',
      'body.fp-dark .gav-pcm-all{background:#0b1220;border-color:#243044}',
      '.gav-pcm-all:hover{border-color:var(--fp-primary,#2563EB)}',
      '.gav-pcm-list{display:flex;flex-direction:column;gap:7px}',
      '.gav-pcm{display:flex;align-items:center;gap:10px;border:1px solid var(--fp-border,#E2E8F0);border-radius:10px;padding:8px 10px;background:var(--fp-bg,#F8FAFC)}',
      'body.fp-dark .gav-pcm{background:#0b1220;border-color:#243044}',
      '.gav-pcm.sel{border-color:#16a34a;box-shadow:0 0 0 2px rgba(22,163,74,.15);background:#F0FDF4}',
      'body.fp-dark .gav-pcm.sel{background:#052e16;border-color:#16a34a}',
      '.gav-pcm-chk{flex:0 0 auto;display:flex;align-items:center}',
      '.gav-pcm-chk input{width:17px;height:17px;cursor:pointer}',
      '.gav-pcm-main{min-width:0;flex:1;display:flex;flex-direction:column;gap:5px}',
      '.gav-pcm-type{border:1px solid var(--fp-border,#E2E8F0);border-radius:7px;padding:3px 8px;font-size:.76rem;font-weight:600;color:inherit;background:#fff;max-width:220px}',
      'body.fp-dark .gav-pcm-type{background:#0b1220;border-color:#243044}',
      '.gav-pc-no{font-size:.73rem;color:var(--fp-muted,#64748B)}',
      '.gav-d-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}',
      '.gav-d-actions .btn{font-size:.82rem}',
      '.gav-d-statut{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:12px;padding-top:10px;border-top:1px dashed var(--fp-border,#E2E8F0)}',
      '.gav-d-done{margin-top:14px;font-weight:700;color:#166534}',
      '.gav-reprise{margin-top:12px;border-top:1px dashed var(--fp-border,#E2E8F0);padding-top:10px}',
      '.gav-rep-card{border:1px solid var(--fp-border,#E2E8F0);border-radius:10px;padding:9px 11px;margin-top:7px;font-size:.82rem}',
      '.gav-rep-card .btn{font-size:.8rem;margin-top:7px}',
      '.gav-rep-ok{color:#166534;font-weight:700}.gav-rep-warn{color:#B45309;font-weight:700}',
      '.gav-statut{font-size:.66rem;font-weight:800;text-transform:uppercase;letter-spacing:.03em;border-radius:9999px;padding:1px 8px;background:#F1F5F9;color:#475569}',
      '.gav-confirme{background:#DCFCE7;color:#166534}.gav-applique{background:#DBEAFE;color:#1E3A8A}.gav-ignore{background:#F1F5F9;color:#64748B}.gav-corrige{background:#FEF3C7;color:#78350F}.gav-areprendre{background:#FEF3C7;color:#92400E}.gav-ouvert{background:#FEF3C7;color:#92400E}',
      '.gav-empty{text-align:center;color:var(--fp-muted,#64748B);font-size:.9rem;padding:26px 10px}',
      '.gav-clean{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:12px;padding:9px 13px;font-size:.82rem;color:#1E3A8A}',
      'body.fp-dark .gav-clean{background:#0b1220;border-color:#1E3A8A;color:#BFDBFE}',
      '.gav-clean>span{flex:1;min-width:160px}',
      '.gav-clean .btn{font-size:.8rem;flex:0 0 auto}',
      /* Le PDF s'ouvre via le LECTEUR COMMUN Parc Pilot (FP.docReview.openOverlay) → styles .fpdr-* (styles.css). */
      '@media(max-width:760px){',
      '  .gav-md{grid-template-columns:1fr}',
      '  .gav-md.show-detail .gav-list{display:none}',
      '  .gav-md:not(.show-detail) .gav-detail{display:none}',
      '  .gav-d-back{display:block}',
      '  .gav-list{max-height:none}',
      '}'
    ].join('\n');
    document.head.appendChild(s);
  };

  A._state = 'a_verifier'; // filtre courant
  A._loaded = false;       // la file a-t-elle été chargée au moins une fois ?
  A._selId = null;         // item sélectionné (détail)
  A._q = '';               // recherche texte (objet, expéditeur, immat, n° facture/avis/sinistre, pièce)

  // Normalisation recherche : minuscules, sans accents. (Plaque : on retire aussi tirets/espaces.)
  A._norm = function (s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); };
  A._normPlaque = function (s) { return A._norm(s).replace(/[^a-z0-9]/g, ''); };
  // Un item correspond-il à la recherche ? (objet, expéditeur, immat normalisée, n° avis/sinistre/dossier, pièces)
  A._match = function (it, q) {
    if (!q) return true;
    var nq = A._norm(q).trim(); if (!nq) return true;
    var ref = it.dossier_ref || {};
    var hay = [it.objet, it.from_email, it.extrait, it.domaine, ref.numeroAvis, ref.sinistreKey, ref.dossierId]
      .concat((it.pieces || []).map(function (p) { return p && p.filename; }))
      .map(A._norm).join('  ');
    if (hay.indexOf(nq) !== -1) return true;
    // Plaque : comparer sans tirets ni espaces (« ZA123BC » = « ZA-123-BC » = « ZA 123 BC »).
    var pq = A._normPlaque(q);
    if (pq.length >= 4) {
      var plaques = [ref.plaque, it.objet].concat((it.pieces || []).map(function (p) { return p && p.filename; }));
      if (plaques.some(function (x) { return A._normPlaque(x).indexOf(pq) !== -1; })) return true;
    }
    return false;
  };

  // ─── CLASSIFICATION DES PIÈCES JOINTES (facture à importer vs relevé à écarter) ─────────────────
  // Un mail peut contenir PLUSIEURS PDF (ex. DKV : « …E-SUMMARY… » = relevé, « …E-INVOICE… » = facture).
  // On NE DOIT PAS importer la première pièce venue (c'était le bug : on prenait pieces[0] = le relevé).
  // Rôle déduit du NOM (multi-fournisseurs : DKV / TotalEnergies / Ulys-Vinci, FR/EN/DE/IT/NL). Le choix
  // manuel (`A._pieceSel`) l'emporte. L'ordre et la référence commune dans les noms ne suffisent pas.
  A._pieceSel = {}; // { itemId: idx } — pièce « facture » choisie à la main pour l'import
  A.roleDePiece = function (filename) {
    var f = A._norm(filename);
    // Relevé / récapitulatif / détail de consommation (à NE PAS importer comme facture). Testé en premier :
    // « e-invoice summary » doit rester un relevé si « summary » est présent sans « invoice » propre.
    if (/e[-_ ]?summary|\bsummary\b|releve|recapitulatif|statement|auszug|overzicht|zusammenfassung|detail\b|detaille|consommation/.test(f)) return 'releve';
    if (/e[-_ ]?invoice|\binvoice\b|facture|rechnung|fattura|factuur|\bfact\b/.test(f)) return 'facture';
    return 'autre';
  };
  A.roleLabel = function (role, sel) {
    if (role === 'facture') return sel ? '🧾 Facture · sélectionnée pour l’import' : '🧾 Facture';
    if (role === 'releve') return '📄 Relevé · exclu de l’import';
    return sel ? '📎 Document · sélectionné pour l’import' : '📎 Document';
  };
  // Catégorie d'une pièce (miroir client de triage.pieceKind) — repli pour les propositions d'AVANT ce correctif
  // (pièces sans mimeType stocké). 'pdf' | 'image' | 'office' | 'archive' | 'other'.
  A.kindDePiece = function (filename, mimeType) {
    var mt = String(mimeType || '').toLowerCase();
    var n = String(filename || '').toLowerCase();
    var ext = (n.match(/\.([a-z0-9]+)$/) || ['', ''])[1];
    if (mt === 'application/pdf' || ext === 'pdf') return 'pdf';
    if (/^image\//.test(mt) || /^(jpe?g|png|webp|gif|heic|heif|tiff?|bmp)$/.test(ext)) return 'image';
    if (/word|excel|spreadsheet|officedocument|msword|ms-excel|opendocument/.test(mt) || /^(docx?|xlsx?|pptx?|odt|ods|rtf|csv)$/.test(ext)) return 'office';
    if (/zip|compressed|x-rar|x-7z-compressed|x-tar/.test(mt) || /^(zip|rar|7z|tar|gz)$/.test(ext)) return 'archive';
    // Pièce historique sans mimeType ni extension connue : supposée PDF (comportement d'avant le multi-format).
    return (!mt && !ext) ? 'pdf' : 'other';
  };
  // Lisible automatiquement par le scanner ? PDF + images raster OUI ; HEIC/HEIF/TIFF, Office, Archive NON.
  A.analysableKind = function (kind, filename, mimeType) {
    if (kind === 'pdf') return true;
    if (kind === 'image') {
      var mt = String(mimeType || '').toLowerCase(); var n = String(filename || '').toLowerCase();
      return !(/heic|heif|tiff?/.test(mt) || /\.(heic|heif|tiff?)$/.test(n));
    }
    return false;
  };
  // mimeType déduit de l'EXTENSION (repli pour une pièce sans mimeType serveur — ancienne proposition).
  A.mimeFromName = function (filename) {
    var ext = (String(filename || '').toLowerCase().match(/\.([a-z0-9]+)$/) || ['', ''])[1];
    var MAP = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
      gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp',
      doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      csv: 'text/csv', zip: 'application/zip' };
    return MAP[ext] || '';
  };
  // Badge court décrivant le format d'une pièce (pour l'UI).
  A.pieceBadge = function (p) {
    if (!p) return '';
    if (p.analysable === false) {
      if (p.kind === 'office') return '<span class="gav-pc-fmt">📄 Document — lecture auto indisponible</span>';
      if (p.kind === 'archive') return '<span class="gav-pc-fmt">🗜️ Archive — à ouvrir à part</span>';
      if (p.kind === 'image') return '<span class="gav-pc-fmt">🖼️ Image (HEIC/TIFF) — lecture auto indisponible</span>';
      return '<span class="gav-pc-fmt">⚠️ Lecture auto indisponible</span>';
    }
    if (p.kind === 'image') return '<span class="gav-pc-fmt gav-pc-fmt-ok">🖼️ Photo — lue comme un document</span>';
    return '';
  };
  // Classe toutes les pièces et désigne l'index de la FACTURE à importer (ou null si un choix est requis).
  A.classerPieces = function (it) {
    var raw = Array.isArray(it.pieces) ? it.pieces : [];
    var pieces = raw.map(function (p, i) {
      // kind/mimeType/analysable viennent du serveur (triage.collectPieces) ; repli déduit du nom pour les
      // anciennes propositions (avant ce correctif) : une pièce sans mimeType est supposée PDF (comportement d'avant).
      var mimeType = (p && p.mimeType) || '';
      var kind = (p && p.kind) || A.kindDePiece((p && p.filename) || '', mimeType);
      var analysable = (p && typeof p.analysable === 'boolean') ? p.analysable : A.analysableKind(kind, (p && p.filename) || '', mimeType);
      return { idx: i, filename: (p && p.filename) || ('pièce ' + (i + 1)), attachmentId: p && p.attachmentId,
        role: A.roleDePiece(p && p.filename), mimeType: mimeType, kind: kind, analysable: analysable };
    });
    var pdfs = pieces.filter(function (p) { return p.attachmentId; });
    // Pièces LISIBLES par le scanner (PDF + images raster) — seules celles-ci peuvent être « la facture à scanner ».
    var lisibles = pdfs.filter(function (p) { return p.analysable !== false; });
    var factures = lisibles.filter(function (p) { return p.role === 'facture'; });
    var sel = A._pieceSel[it.id];
    var factureIdx;
    if (sel != null && pieces[sel] && pieces[sel].attachmentId && pieces[sel].analysable !== false) factureIdx = sel; // choix manuel prioritaire
    else if (factures.length === 1) factureIdx = factures[0].idx;                        // une seule facture claire
    else if (factures.length === 0 && lisibles.length === 1) factureIdx = lisibles[0].idx; // pas de « facture » mais 1 seule pièce lisible → c'est elle
    else factureIdx = null;                                                              // 0 facture + plusieurs pièces, OU plusieurs factures → choix requis
    return { pieces: pieces, pdfs: pdfs, lisibles: lisibles, factures: factures, factureIdx: factureIdx,
             choixRequis: (factureIdx == null && lisibles.length > 0), aucun: pdfs.length === 0 };
  };
  A.pieceFactureIdx = function (it) { return A.classerPieces(it).factureIdx; };

  // Pastille « en attente » sur l'onglet « 📨 À vérifier ».
  A.badgeHtml = function (n) {
    return '📨 À vérifier' + (n ? ' <span style="background:#EF4444;color:#fff;border-radius:9999px;padding:1px 7px;font-size:11px;font-weight:800">' + n + '</span>' : '');
  };
  // Règle « en attente » (SOURCE UNIQUE, testable) : statut vide/null ou 'a_verifier'. Utilisée par le
  // compteur de l'onglet, le compteur de la carte Tableau de bord ET la pastille → cohérence garantie.
  A._estPending = function (it) { var s = (it && it.statut) || ''; return !s || s === 'a_verifier'; };
  // ─── E-MAILS SORTANTS PARC PILOT déjà remontés à tort (nettoyage des entrées créées AVANT le marqueur) ───
  // Les envois futurs portent l'en-tête X-Parc-Pilot-Sent et sont exclus à la source (gmail-actions). Pour les
  // entrées DÉJÀ dans la file, on les repère par MESSAGE : objet = modèle d'envoi PP (relevé km / rappel garage)
  // ET/OU expéditeur = adresse d'envoi de la société. Une VRAIE réponse de salarié (autre objet/expéditeur) n'y entre pas.
  A._adressesEnvoiPP = function () {
    var out = [];
    try {
      var s = (window.FP && FP.settings && FP.settings.get()) || {};
      var p = s.profil || {};
      [p.mailExpediteur, p.mailCopie, p.mailDomaineEnvoi].forEach(function (a) {
        if (!a) return; String(a).split(/[,;\s]+/).forEach(function (x) { x = String(x).trim().toLowerCase().replace(/^@/, ''); if (x) out.push(x); });
      });
    } catch (e) {}
    return out;
  };
  A._estSortantPP = function (it) {
    var from = String((it && it.from_email) || '').toLowerCase().trim();
    var subj = String((it && it.objet) || '');
    // Objet = modèle d'envoi Parc Pilot (demande/relance de relevé km, rappel garage/CT).
    var tmpl = /^\s*relev[eé]\s+kilom[eé]trique\s*[—–-]/i.test(subj) || /^\s*rappel\s*:/i.test(subj) || /\(rappel\)\s*$/i.test(subj);
    if (!tmpl) return false;
    // Corroboré par l'expéditeur = l'adresse (ou le domaine) d'envoi de la société → origine PP confirmée.
    var adrs = A._adressesEnvoiPP();
    var dom = from.indexOf('@') >= 0 ? from.slice(from.indexOf('@') + 1) : '';
    var fromPP = !!from && adrs.some(function (a) { return a === from || (dom && (a === dom || dom.endsWith('.' + a))); });
    // Objet modèle PP suffit (ces objets ne viennent pas de tiers) ; l'expéditeur PP renforce la certitude.
    return tmpl && (fromPP || !adrs.length || !!from);
  };
  A._sortantsPP = function () { return (A._items || []).filter(function (it) { return A._estPending(it) && A._estSortantPP(it); }); };
  A._pending = function () { return (A._items || []).filter(A._estPending).length; };
  // Date de réception (ms) pour trier « du plus récent au plus ancien ». Repli cree_le.
  A._recu = function (it) { var d = it && (it.recu_le || it.cree_le); var t = d ? new Date(d).getTime() : 0; return isNaN(t) ? 0 : t; };
  // Chargement de la file « à vérifier » pour un APERÇU externe (carte Tableau de bord), sans toucher au
  // rendu de l'onglet. MÊME source (table gmail_a_verifier) et MÊME règle que l'onglet (_estPending).
  // cb({ count, items }, err) — items triés du plus récent au plus ancien. Réservé aux rôles autorisés
  // (l'appelant garde l'accès, mais la RLS protège de toute façon côté serveur).
  A.loadPending = function (cb) {
    cb = cb || function () {};
    if (!(window.FP && FP.supabase)) { cb(null, new Error('offline')); return; }
    FP.deLaSociete(FP.supabase.from('gmail_a_verifier').select('*').or('statut.is.null,statut.eq.a_verifier'))
      .order('cree_le', { ascending: false }).limit(1000)
      .then(function (r) {
        if (r.error) { cb(null, r.error); return; }
        var items = (r.data || []).filter(A._estPending);
        items.sort(function (a, b) { return A._recu(b) - A._recu(a); });
        cb({ count: items.length, items: items }, null);
      }, function (e) { cb(null, e); });
  };
  A.updateTabBadge = function (tabEl) {
    tabEl = tabEl || document.getElementById('tab-averifier');
    if (!tabEl || !(window.FP && FP.supabase)) return;
    if (A._loaded) { tabEl.innerHTML = A.badgeHtml(A._pending()); return; }
    FP.deLaSociete(FP.supabase.from('gmail_a_verifier').select('id', { count: 'exact', head: true }).eq('statut', 'a_verifier'))
      .then(function (r) { if (r.error) return; tabEl.innerHTML = A.badgeHtml(r.count || 0); });
  };

  // opts.selId : mail à présélectionner (deep-link « ?mail=… » depuis la carte Tableau de bord). On garde
  // la navigation/sélection existantes : une fois la file chargée, on sélectionne ce mail + ouvre le détail.
  A.render = function (host, opts) {
    if (!host) return;
    A._host = host;
    A._wantSelId = (opts && opts.selId) || null;
    A.styleOnce();
    if (!(window.FP && FP.supabase)) { host.innerHTML = '<div class="gav-empty">Connexion indisponible.</div>'; return; }
    host.innerHTML = '<div class="gav-empty"><i data-lucide="loader" class="w-5 h-5 animate-spin" style="display:inline-block"></i><br>Chargement…</div>';
    try { window.lucide && lucide.createIcons && lucide.createIcons(); } catch (e) {}
    FP.deLaSociete(FP.supabase.from('gmail_a_verifier').select('*')).order('cree_le', { ascending: false }).limit(1000)
      .then(function (r) {
        if (r.error) {
          var msg = /relation|does not exist|not exist|schema cache/i.test(String(r.error.message || ''))
            ? 'L’automatisation des mails n’est pas encore activée sur cette plateforme.'
            : 'Lecture impossible : ' + esc(r.error.message || '');
          host.innerHTML = '<div class="gav-empty">' + msg + '</div>'; return;
        }
        A._items = r.data || [];
        A._loaded = true;
        // Deep-link : si le mail demandé existe et est « en attente », on le sélectionne et on ouvre le détail.
        if (A._wantSelId) {
          var cible = A._items.filter(function (x) { return x.id === A._wantSelId; })[0];
          if (cible) { A._state = A._estPending(cible) ? 'a_verifier' : 'tous'; A._selId = A._wantSelId; A._showDetail = true; }
          else err('Ce mail n’est pas dans la liste de « ' + FP.activeSociete() + ' ».');
          A._wantSelId = null;
        }
        A.paint(host);
      });
    A._loadConn();   // état de la connexion Gmail (jeton révoqué, suivi en pause…) → bandeau clair, pas de silence
  };

  // Vérifie l'état LÉGER de la connexion Gmail (action serveur « status », aucun appel Gmail) et pose A._conn.
  // → évite le trompeur « Rien à vérifier » quand c'est en réalité un jeton révoqué / une boîte déconnectée.
  A._loadConn = function () {
    try {
      if (!(window.FP && FP.supabase)) return;
      var soc = FP.activeSociete();
      FP.supabase.functions.invoke('gmail-read', { body: { action: 'status', societe: soc } }).then(function (r) {
        var d = (r && r.data) || {};
        var probleme = false, titre = '', detail = '';
        if (r && r.error && !d.ok) { return; }                 // 403/erreur réseau → on ne bloque pas l'affichage
        if (d.configured === false) { probleme = true; titre = 'Automatisation Gmail non configurée'; detail = 'Les mails de flotte ne sont pas récupérés sur cette plateforme.'; }
        else if (d.connected === false) { probleme = true; titre = 'Aucune boîte Gmail connectée'; detail = 'Connecte une boîte dans Paramètres pour voir tes mails de flotte ici.'; }
        else if (d.revoked) { probleme = true; titre = 'Connexion Gmail à renouveler'; detail = 'Le lien avec Gmail a expiré ou a été révoqué — reconnecte la boîte pour reprendre la récupération automatique des mails (factures, amendes, sinistres…).'; }
        else if (d.syncErreur) { probleme = true; titre = 'Erreur de synchronisation Gmail'; detail = String(d.syncErreur); }
        else if (d.suiviActif === false) { probleme = true; titre = 'Suivi Gmail en pause'; detail = 'Réactive le suivi dans Paramètres pour reprendre la détection des mails.'; }
        A._conn = { probleme: probleme, titre: titre, detail: detail, raw: d };
        if (probleme && A._host) { try { A.paint(A._host); } catch (e) {} }
      }).catch(function () {});
    } catch (e) {}
  };

  // Un item « à reprendre » = ancienne proposition de FACTURE confirmée AVANT le correctif du parcours
  // (statut 'confirme' avec une pièce PDF) → son enregistrement ne peut pas être vérifié automatiquement.
  A._estAReprendre = function (it) {
    return it && it.statut === 'confirme' && Array.isArray(it.pieces) && it.pieces.some(function (p) { return p && p.attachmentId; });
  };
  A._filtered = function () {
    var st = A._state;
    return (A._items || []).filter(function (it) {
      var s = it.statut || 'a_verifier';
      // Les mails « retirés de PP » sont masqués partout, sauf dans la vue « Retirés ».
      if (s === 'retire') return st === 'retire';
      var okStatut;
      if (st === 'retire') okStatut = false;
      else if (st === 'tous') okStatut = true;
      else if (st === 'a_verifier') okStatut = (s === 'a_verifier');
      else if (st === 'a_reprendre') okStatut = A._estAReprendre(it);
      else if (st === 'sortantpp') okStatut = (s === 'a_verifier') && A._estSortantPP(it);
      else okStatut = (s === st);
      return okStatut && A._match(it, A._q);
    });
  };

  A.paint = function (host) {
    host = host || A._host; if (!host) return;
    var items = A._filtered();
    // Sélection : garde l'item courant s'il est encore visible, sinon le premier.
    if (!items.some(function (x) { return x.id === A._selId; })) A._selId = items.length ? items[0].id : null;
    var nA = A._pending();
    var nSort = A._sortantsPP().length;   // e-mails sortants Parc Pilot déjà remontés à tort (à retirer)
    var filtOpts = ['a_verifier|À vérifier', 'a_reprendre|À reprendre', 'ouvert|Ouverts (à finaliser)', 'tous|Tous', 'confirme|Confirmés', 'applique|Enregistrés', 'corrige|Corrigés', 'ignore|Ignorés', 'retire|Retirés'];
    if (nSort || A._state === 'sortantpp') filtOpts.splice(1, 0, 'sortantpp|📤 Envoyés par Parc Pilot');
    var bar = '<div class="gav-bar">'
      + '<span style="font-weight:800;color:var(--fp-primary)">📨 À vérifier (mails)</span>'
      + '<span class="gav-statut" style="background:#FEE2E2;color:#B91C1C">' + nA + ' en attente</span>'
      // RÉCUPÉRER (backfill) : relit Gmail sur une fenêtre choisie (même anciens/archivés) et re-trie — utile
      // après une reconnexion, ou pour rattraper des factures/amendes reçues avant la connexion de la boîte.
      + (function () {
          var sel = A._bfSel || '90';
          var du = esc(A._bfDu || ''), au = esc(A._bfAu || '');
          var opt = function (v, lbl) { return '<option value="' + v + '"' + (sel === v ? ' selected' : '') + '>' + lbl + '</option>'; };
          var dinp = 'text-sm border border-slate-200 rounded-lg px-2 py-1';
          return '<span style="margin-left:auto;display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">'
            + '<select id="gav-bf-days" class="text-sm border border-slate-200 rounded-lg px-2 py-1" title="Période à récupérer dans Gmail">'
            + opt('30', '30 jours') + opt('90', '90 jours') + opt('365', '1 an') + opt('custom', 'Dates précises…')
            + '</select>'
            + '<span id="gav-bf-range" style="align-items:center;gap:4px;' + (sel === 'custom' ? 'display:inline-flex' : 'display:none') + '">'
            + '<input type="date" id="gav-bf-du" class="' + dinp + '" value="' + du + '" title="Du" style="width:150px">'
            + '<span style="color:#64748B">→</span>'
            + '<input type="date" id="gav-bf-au" class="' + dinp + '" value="' + au + '" title="Au (optionnel)" style="width:150px">'
            + '</span>'
            + '<button type="button" id="gav-backfill" class="btn btn-outline" style="padding:4px 10px;font-size:12px;white-space:nowrap" title="Relire Gmail sur cette période (même mails anciens ou archivés) et re-trier : récupère les factures, amendes, sinistres… non encore remontés">⟳ Récupérer les mails</button>'
            + '</span>';
        })()
      + '<select id="gav-filter" class="text-sm border border-slate-200 rounded-lg px-2 py-1">'
      + filtOpts.map(function (o) { var p = o.split('|'); return '<option value="' + p[0] + '"' + (p[0] === A._state ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('')
      + '</select></div>';
    // Bandeau de NETTOYAGE : propose de retirer d'un coup les e-mails envoyés par Parc Pilot (copies) de la file.
    var cleanup = '';
    if (nSort && A._state !== 'sortantpp') {
      cleanup = '<div class="gav-clean"><span>📤 <b>' + nSort + '</b> e-mail' + (nSort > 1 ? 's' : '') + ' envoyé' + (nSort > 1 ? 's' : '') + ' par Parc Pilot (copie' + (nSort > 1 ? 's' : '') + ') sont dans la file — ils ne devraient pas y être.</span>'
        + '<button type="button" class="btn btn-outline gav-clean-see">Voir la liste</button></div>';
    } else if (A._state === 'sortantpp' && nSort) {
      cleanup = '<div class="gav-clean"><span>Ces <b>' + nSort + '</b> e-mail' + (nSort > 1 ? 's' : '') + ' ont été <b>envoyés par Parc Pilot</b>. Les retirer ne touche ni les mails Gmail, ni les vraies réponses, ni le journal des envois.</span>'
        + '<button type="button" class="btn btn-dark gav-clean-go">🧹 Tout retirer de la file (' + nSort + ')</button></div>';
    }
    // BANDEAU CONNEXION : au lieu d'un silencieux « Rien à vérifier », on affiche l'état réel de la boîte
    // Gmail (jeton révoqué / non connecté / suivi en pause / erreur de synchro) + un lien pour reconnecter.
    var connB = '';
    if (A._conn && A._conn.probleme) {
      connB = '<div class="gav-clean" style="background:#FEF3C7;border-color:#FDE68A;color:#92400E">'
        + '<span>⚠️ <b>' + esc(A._conn.titre) + '</b> — ' + esc(A._conn.detail) + '</span>'
        + '<a href="parametres.html" class="btn btn-dark" style="white-space:nowrap;text-decoration:none">Reconnecter Gmail</a></div>';
    }
    var sel = items.filter(function (x) { return x.id === A._selId; })[0] || null;
    var pbTxt = (A._conn && A._conn.probleme) ? ('<br><span style="font-size:.78rem;color:#B45309">La récupération des mails est interrompue : ' + esc(A._conn.titre.toLowerCase()) + ' (voir le bandeau ci-dessus).</span>') : '<br><span style="font-size:.78rem">Les mails de flotte détectés apparaîtront ici.</span>';
    var emptyMsg = A._q
      ? '<div class="gav-empty">Aucun mail trouvé pour « ' + esc(A._q) + ' ».</div>'
      : '<div class="gav-empty">Rien ' + (A._state === 'a_verifier' ? 'à vérifier' : 'dans cette vue') + ' pour le moment.' + pbTxt + '</div>';
    var list = items.length ? items.map(function (it) { return A.listItemHtml(it, A._selId); }).join('') : emptyMsg;
    var searchBar = '<div class="gav-search">'
      + '<input id="gav-q" type="search" placeholder="Rechercher un mail…" value="' + esc(A._q) + '" autocomplete="off" spellcheck="false">'
      + (A._q ? '<button type="button" id="gav-q-clear" title="Effacer la recherche" aria-label="Effacer">✕</button>' : '')
      + '</div>';
    var leftCol = '<div class="gav-listwrap">' + searchBar + '<div class="gav-list">' + list + '</div></div>';
    var md = '<div class="gav-md' + (A._showDetail ? ' show-detail' : '') + '">'
      + leftCol
      + '<div class="gav-detail">' + A.detailHtml(sel) + '</div></div>';
    host.innerHTML = '<div class="card p-5"><div class="gav-wrap">' + bar + connB + cleanup + md + '</div></div>';
    try { window.lucide && lucide.createIcons && lucide.createIcons(); } catch (e) {}
    A.wire(host);
    // Garde le focus dans la recherche pendant la frappe (le re-rendu recrée l'input).
    if (A._focusSearch) { try { var qi = document.getElementById('gav-q'); if (qi) { qi.focus(); var v = qi.value; qi.value = ''; qi.value = v; } } catch (e) {} A._focusSearch = false; }
    try { A.updateTabBadge(); } catch (e) {}
  };

  A.wire = function (host) {
    var f = document.getElementById('gav-filter');
    if (f) f.addEventListener('change', function () { A._state = f.value; A._selId = null; A._showDetail = false; A.paint(host); });
    // Sélecteur de période : mémorise le choix + affiche/masque les dates « Du → Au » (mode « Dates précises »).
    var bfd = document.getElementById('gav-bf-days');
    if (bfd) bfd.addEventListener('change', function () {
      A._bfSel = bfd.value;
      var rg = document.getElementById('gav-bf-range'); if (rg) rg.style.display = (bfd.value === 'custom') ? 'inline-flex' : 'none';
    });
    var bfdu = document.getElementById('gav-bf-du'); if (bfdu) bfdu.addEventListener('change', function () { A._bfDu = bfdu.value; });
    var bfau = document.getElementById('gav-bf-au'); if (bfau) bfau.addEventListener('change', function () { A._bfAu = bfau.value; });
    // RÉCUPÉRER (backfill) : relance la synchro Gmail sur la période choisie (preset OU dates précises), puis recharge.
    var bf = document.getElementById('gav-backfill');
    if (bf) bf.addEventListener('click', function () {
      if (bf.disabled) return;
      var mode = A._bfSel || '90';
      var payload = { action: 'run', societe: FP.activeSociete() };
      if (mode === 'custom') {
        var du = (document.getElementById('gav-bf-du') || {}).value || A._bfDu || '';
        var au = (document.getElementById('gav-bf-au') || {}).value || A._bfAu || '';
        if (!du) { err('Indique au moins la date « Du ».'); return; }
        if (au && au < du) { err('La date « Au » est avant « Du ».'); return; }
        payload.backfillSince = du; if (au) payload.backfillUntil = au;
      } else {
        payload.backfillDays = Number(mode) || 90;
      }
      var soc = payload.societe;
      bf.disabled = true; var old = bf.innerHTML; bf.innerHTML = '⟳ Récupération…';
      // ── Fenêtre de récupération ANNULABLE (Échap + bouton « Annuler » + clic sur le fond) ──
      // On n'utilise PAS FP.busy (surcouche non annulable). Overlay dédié, front-most. « Annuler » rend la main
      // IMMÉDIATEMENT en conservant dates / filtres / mail sélectionné (aucun re-render), tente d'abandonner la
      // requête, et prévient honnêtement qu'une récupération déjà lancée peut se terminer côté serveur (le
      // traitement est idempotent : relancer ne crée pas de doublon).
      var cancelled = false, done = false;
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      if (!document.getElementById('gav-spin-style')) { var stl = document.createElement('style'); stl.id = 'gav-spin-style'; stl.textContent = '@keyframes gavspin{to{transform:rotate(360deg)}}'; document.head.appendChild(stl); }
      var ov = document.createElement('div');
      ov.id = 'gav-bf-overlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Récupération des mails Gmail');
      ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,.45);padding:16px';
      ov.innerHTML = '<div style="background:var(--fp-surface,#fff);color:var(--fp-text,#0f172a);border:1px solid var(--fp-border,#e2e8f0);border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.28);padding:20px 22px;max-width:360px;width:100%;text-align:center">'
        + '<div style="width:34px;height:34px;margin:2px auto 12px;border:3px solid var(--fp-border,#e2e8f0);border-top-color:var(--fp-accent,#f97316);border-radius:50%;animation:gavspin .8s linear infinite"></div>'
        + '<div style="font-weight:700;font-size:14px">Récupération des mails Gmail…</div>'
        + '<div style="font-size:12px;color:var(--fp-muted,#64748b);margin-top:4px">Lecture de ta boîte sur la période choisie.</div>'
        + '<button type="button" id="gav-bf-cancel" class="btn btn-outline" style="margin-top:14px;padding:6px 16px;font-size:13px">Annuler</button>'
        + '</div>';
      document.body.appendChild(ov);
      function closeOv() { try { document.removeEventListener('keydown', onKey, true); } catch (e) {} try { ov.remove(); } catch (e) {} }
      function giveBack() { bf.disabled = false; bf.innerHTML = old; }   // rend la main sans toucher aux filtres/sélection
      function cancel() {
        if (cancelled || done) return; cancelled = true;
        try { ctrl && ctrl.abort(); } catch (e) {}
        closeOv(); giveBack();
        toast('Récupération interrompue. Une récupération déjà lancée peut se terminer côté serveur — relance « Récupérer » pour voir les mails restants (aucun doublon). Le mail et son PDF déjà affichés restent consultables.');
      }
      function onKey(e) { if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); cancel(); } }
      document.addEventListener('keydown', onKey, true);   // capture → Échap agit sur CETTE fenêtre uniquement
      ov.addEventListener('mousedown', function (e) { if (e.target === ov) cancel(); });   // clic sur le fond = annuler
      var cb = ov.querySelector('#gav-bf-cancel'); if (cb) { cb.addEventListener('click', cancel); try { cb.focus(); } catch (e) {} }
      // Garde-fou d'expiration : jamais de spinner bloqué indéfiniment si Gmail ne répond pas.
      var timer = setTimeout(function () {
        if (cancelled || done) return; done = true;
        try { ctrl && ctrl.abort(); } catch (e) {}
        closeOv(); giveBack();
        err('La récupération a expiré (Gmail met trop de temps à répondre). Réessaie, éventuellement sur une période plus courte.');
      }, 90000);
      function finish() { if (!done) { done = true; clearTimeout(timer); closeOv(); } }
      function invokeOpts(body) { var o = { body: body }; if (ctrl) o.signal = ctrl.signal; return o; }
      // 1) Libellé surveillé enregistré → transmis au run (même source que « Tester la config »).
      FP.supabase.functions.invoke('gmail-read', invokeOpts({ action: 'status', societe: soc })).then(function (sr) {
        if (cancelled || done) return null;
        var lbl = (sr && sr.data && sr.data.label) || '';
        if (lbl) payload.labelName = lbl;
        return FP.supabase.functions.invoke('gmail-actions', invokeOpts(payload)).then(function (r) { return { r: r, lbl: lbl }; });
      }).then(function (o) {
        if (cancelled || done || !o) return;   // annulé / expiré / abandonné → on ne touche à rien
        finish();
        var r = o.r, lbl = o.lbl;
        var d = (r && r.data) || {};
        if ((r && r.error) || d.ok === false || d.run === false) {
          var m = (r && r.error && r.error.message) || d.info || 'Récupération impossible.';
          err(/jeton|invalide|r[ée]voqu|revoked|non connect/i.test(String(m)) ? 'Connexion Gmail à renouveler — reconnecte la boîte dans Paramètres, puis réessaie.' : ('Récupération : ' + m));
          try { A._loadConn(); } catch (e) {}
          giveBack(); return;
        }
        var ps = Array.isArray(d.par_societe) ? d.par_societe : [];
        var mine = ps.filter(function (x) { return x && x.societe === soc; })[0] || {};
        var nb = Number(mine.proposes || 0), deja = Number(mine.deja || 0), ign = Number(mine.ignores || 0), erreurs = Number(mine.erreurs || 0);
        // BILAN simple et complet (demande utilisateur) : nouveaux / déjà présents / écartés / erreurs.
        var plur = function (n, s) { return n + ' ' + s + (n > 1 ? 's' : ''); };
        var bilan = plur(nb, 'nouveau') + ' · ' + plur(deja, 'déjà présent') + ' · ' + plur(ign, 'écarté') + (erreurs ? (' · ' + plur(erreurs, 'erreur')) : '');
        toast((nb ? '✓ ' : '') + bilan);
        // Si AUCUN libellé surveillé n'est enregistré, les mails archivés hors « Principale » ne peuvent pas
        // remonter → on l'explique clairement (c'est la cause n°1 d'un mail « vu au test » mais pas récupéré).
        if (!lbl) { try { FP.notifyError && FP.notifyError('Aucun libellé Gmail surveillé n’est enregistré : les mails rangés dans un libellé (hors « Principale ») ne remontent pas. Va dans Paramètres → Gmail, choisis le libellé puis clique « Enregistrer le libellé » (le bouton « Tester » ne l’enregistre pas).'); } catch (e) {} }
        giveBack();
        A.render(host);   // recharge la file (les nouvelles propositions apparaissent)
      }).catch(function (e) {
        if (cancelled || done) return;   // abandon volontaire / expiration déjà gérés
        finish();
        err('Récupération impossible : ' + (e && e.message || e)); giveBack();
      });
    });
    var cs = host.querySelector('.gav-clean-see'); if (cs) cs.addEventListener('click', function () { A._state = 'sortantpp'; A._selId = null; A._showDetail = false; A.paint(host); });
    var cg = host.querySelector('.gav-clean-go'); if (cg) cg.addEventListener('click', function () { A.retirerSortantsPP(host); });
    // Recherche : filtre à la frappe (débouncé), garde le focus, croix pour effacer.
    var qi = document.getElementById('gav-q');
    if (qi) qi.addEventListener('input', function () {
      A._q = qi.value || ''; A._focusSearch = true;
      clearTimeout(A._qT); A._qT = setTimeout(function () { A.paint(host); }, 150);
    });
    var qc = document.getElementById('gav-q-clear');
    if (qc) qc.addEventListener('click', function () { A._q = ''; A._focusSearch = true; A.paint(host); });
    host.querySelectorAll('.gav-item').forEach(function (b) {
      b.addEventListener('click', function () { A._selId = b.dataset.id; A._showDetail = true; A.paint(host); });
    });
    var back = host.querySelector('.gav-d-back');
    if (back) back.addEventListener('click', function () { A._showDetail = false; A.paint(host); });
    var sel = (A._items || []).filter(function (x) { return x.id === A._selId; })[0] || null;
    host.querySelectorAll('.gav-pc-open').forEach(function (b) {
      b.addEventListener('click', function () { if (sel) A.openPdf(sel, Number(b.dataset.piece) || 0); });
    });
    host.querySelectorAll('.gav-pc-pick').forEach(function (b) {
      b.addEventListener('click', function () { if (!sel) return; A._pieceSel[sel.id] = Number(b.dataset.pick) || 0; A.paint(host); });
    });
    // MULTI-sélection sinistre : cases + « Tout sélectionner » + compteur du bouton « Rattacher les N », SANS repaint.
    var refreshMultiCount = function () {
      var chks = host.querySelectorAll('.gav-pcm-sel');
      var n = 0; chks.forEach(function (c) {
        if (c.checked) n++;
        var row = c.closest('.gav-pcm'); if (row) row.classList.toggle('sel', c.checked);
        // Pièce décochée (non désactivée) → mention « Non sélectionnée » : elle ne sera pas traitée et ne
        // bloque pas la clôture du mail (consultable quand même via « Ouvrir »).
        if (row && !c.disabled) { var h = row.querySelector('.gav-pcm-hint'); if (h) { if (c.checked) { h.textContent = '🧾 facture — vérifiée séparément'; h.style.color = ''; } else { h.textContent = '○ Non sélectionnée — ne sera pas traitée'; h.style.color = 'var(--fp-muted)'; } } }
      });
      var g = host.querySelector('.gav-go[data-sinmulti="1"]'); if (g) g.textContent = '📎 Rattacher les pièces sélectionnées (' + n + ')';
      var gf = host.querySelector('.gav-go[data-facmulti="1"]'); if (gf) { var _fp = sel && A.prestataireDeFacture(sel); gf.textContent = _fp ? ('📂 Vérifier dans ' + _fp.nom + ' (' + n + ')') : ('🧾 Vérifier les factures sélectionnées (' + n + ')'); }
      var ga = host.querySelector('.gav-go[data-amendemulti="1"]'); if (ga) ga.textContent = '🧾 Traiter les pièces sélectionnées (' + n + ')';
      var allBtn = host.querySelector('.gav-pcm-all');
      if (allBtn) { var total = chks.length; var allOn = (n >= total && total > 0); allBtn.dataset.all = allOn ? '1' : '0'; allBtn.textContent = allOn ? '☐ Tout désélectionner' : '☑︎ Tout sélectionner'; }
    };
    host.querySelectorAll('.gav-pcm-sel').forEach(function (c) { c.addEventListener('change', refreshMultiCount); });
    // Picker de type UNIFIÉ (menu groupé + recherche) sur chaque sélecteur de rubrique de pièce.
    if (window.FP && FP.docTypePicker) host.querySelectorAll('.gav-pcm-type').forEach(function (s) { FP.docTypePicker(s); });
    var allB = host.querySelector('.gav-pcm-all');
    if (allB) allB.addEventListener('click', function () {
      var on = allB.dataset.all !== '1';   // si pas déjà tout coché → tout cocher
      host.querySelectorAll('.gav-pcm-sel').forEach(function (c) { if (!c.disabled) c.checked = on; });
      refreshMultiCount();
    });
    var go = host.querySelector('.gav-go'); if (go) go.addEventListener('click', function () {
      if (!sel) return;
      if (go.dataset.sinmulti === '1') {   // écrit la sélection + les types choisis sur les pièces, puis rattache tout
        var any = false;
        host.querySelectorAll('.gav-pcm-sel').forEach(function (c) {
          var i = Number(c.dataset.i); var p = (sel.pieces || [])[i]; if (!p) return;
          p.selected = !!c.checked; if (c.checked) any = true;
          var tsel = host.querySelector('.gav-pcm-type[data-i="' + i + '"]'); if (tsel) p.type = tsel.value || p.type || null;
        });
        if (!any) { err('Coche au moins une pièce à rattacher.'); return; }
      }
      if (go.dataset.facmulti === '1') {   // MULTI-factures : vérifier à la suite les factures cochées (hors déjà faites)
        var picks = [];
        host.querySelectorAll('.gav-pcm-sel').forEach(function (c) {
          if (!c.checked || c.disabled) return;
          var i = Number(c.dataset.i); var p = (sel.pieces || [])[i];
          if (p && p.attachmentId) picks.push({ attachmentId: p.attachmentId, filename: p.filename || ('facture-' + (i + 1) + '.pdf') });
        });
        if (!picks.length) { err('Coche au moins une facture à vérifier.'); return; }
        var _fp = A.prestataireDeFacture(sel);
        if (_fp) { A.verifierPrestaMulti(host, sel, _fp, picks); return; }   // Total/DKV/Ulys → parcours Contrôle, à la suite
        A.verifierFacturesMulti(host, sel, picks); return;
      }
      if (go.dataset.amendemulti === '1') {   // AMENDE : traiter les pièces cochées selon leur rôle (avis / justificatif)
        var apicks = [];
        host.querySelectorAll('.gav-pcm-sel').forEach(function (c) {
          if (!c.checked || c.disabled) return;
          var i = Number(c.dataset.i); var p = (sel.pieces || [])[i]; if (!p || !p.attachmentId) return;
          var rsel = host.querySelector('.gav-pcm-role[data-i="' + i + '"]');
          var role = (rsel && rsel.value) || A.amendePieceRole(p.filename);
          apicks.push({ idx: i, attachmentId: p.attachmentId, filename: p.filename || ('piece-' + (i + 1) + '.pdf'), role: role });
        });
        if (!apicks.length) { err('Coche au moins une pièce à traiter.'); return; }
        A.traiterAmendeMulti(host, sel, apicks); return;
      }
      A.action(host, sel);
    });
    var co = host.querySelector('.gav-correct'); if (co) co.addEventListener('click', function () { if (sel) A.openCorrect(host, sel.id); });
    var ent = host.querySelector('.gav-entretien'); if (ent) ent.addEventListener('click', function () { if (sel) A.enregistrerEntretienSeul(host, sel); });
    var ig = host.querySelector('.gav-ignore'); if (ig) ig.addEventListener('click', function () {
      if (!sel) return; ig.disabled = true;
      A.majStatut(sel.id, 'ignore').then(function () { toast('Proposition ignorée.'); A._after(host, sel.id, 'ignore'); })
        .catch(function (e) { ig.disabled = false; err('Impossible d’ignorer : ' + (e.message || e)); });
    });
    // Reprendre / Retirer / Restaurer (items déjà traités)
    var rp = host.querySelector('.gav-reprendre'); if (rp) rp.addEventListener('click', function () { if (sel) A.reprendre(host, sel); });
    var rt = host.querySelector('.gav-retirer'); if (rt) rt.addEventListener('click', function () { if (sel) A.retirer(host, sel); });
    var rs = host.querySelector('.gav-restaurer'); if (rs) rs.addEventListener('click', function () { if (sel) A.restaurer(host, sel); });
    // « Changer le statut » : remettre à vérifier / ignorer / restaurer — MAJ immédiate (liste + compteur).
    host.querySelectorAll('.gav-setstatut').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!sel) return; b.disabled = true;
        var to = b.dataset.to;
        if (to === 'restore') { A.restaurer(host, sel); return; }   // restaure vers le statut d'avant-retrait
        // On ne touche QUE le statut : dossier_ref + pièces + facture/RDV déjà enregistrés sont conservés.
        A.majStatut(sel.id, to).then(function () {
          toast(to === 'a_verifier' ? 'Remis dans « À vérifier ».' : (to === 'ignore' ? 'Proposition ignorée.' : 'Statut mis à jour.'));
          A._after(host, sel.id, to);
        }).catch(function (e) { b.disabled = false; err('Changement de statut impossible : ' + (e.message || e)); });
      });
    });
  };

  // Société d'un mail = celle de la page : la liste ne contient que les siens.
  A.societeDe = function () { return FP.activeSociete(); };

  // --- Ouverture du PDF EN GRAND via le LECTEUR COMMUN Parc Pilot (FP.docReview.openOverlay) ---
  // Rendu canvas (pdf.js), UNE seule barre PP (pages/zoom/⛶ plein écran/↗ original), clair+sombre, plein
  // écran Échap non destructif. Fini l'iframe native + la double barre. Les octets viennent du serveur
  // (gmail-read, jeton côté serveur) : on ouvre l'overlay « en chargement » puis on l'alimente (setFile).
  A.openPdf = function (it, idx) {
    var pieces = Array.isArray(it.pieces) ? it.pieces : [];
    var p = pieces[idx]; if (!p || !it.message_id || !p.attachmentId) { err('Pièce jointe indisponible.'); return; }
    var fn = p.filename || 'document';
    var mime = p.mimeType || A.mimeFromName(fn);
    var kind = p.kind || A.kindDePiece(fn, mime);
    var analysable = (typeof p.analysable === 'boolean') ? p.analysable : A.analysableKind(kind, fn, mime);
    var body = { action: 'attachment', messageId: it.message_id, attachmentId: p.attachmentId, societe: A.societeDe(it), mimeType: mime };
    // PDF + images raster → APERÇU INTÉGRÉ (lecteur commun FP.docReview : pages/zoom/plein écran, image ou PDF).
    if (analysable && window.FP && FP.docReview && FP.docReview.openOverlay) {
      var isImg = (kind === 'image');
      var ov = FP.docReview.openOverlay(null, { label: (isImg ? '🖼️ ' : '📄 ') + fn, title: fn, filename: fn, showName: false, loadingLabel: isImg ? 'Chargement de l’image…' : 'Chargement du PDF…' });
      FP.supabase.functions.invoke('gmail-read', { body: body })
        .then(function (r) {
          var d = r && r.data; if (!d || !d.ok || !d.dataB64) throw new Error((d && d.error) || (r && r.error && r.error.message) || 'Document indisponible');
          var bin = atob(d.dataB64); var bytes = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          ov.setFile(new File([bytes], fn, { type: d.mimeType || mime || 'application/pdf' }));
        })
        .catch(function (e) { ov.setError('Impossible d’ouvrir le document : ' + (e.message || e)); });
      return;
    }
    // Formats non affichables dans le lecteur (Office, ZIP, HEIC/TIFF…) → TÉLÉCHARGEMENT (jamais ignoré).
    if (window.FP && FP.busy) FP.busy('Préparation du téléchargement…');
    FP.supabase.functions.invoke('gmail-read', { body: body })
      .then(function (r) {
        var d = r && r.data; if (!d || !d.ok || !d.dataB64) throw new Error((d && d.error) || (r && r.error && r.error.message) || 'Document indisponible');
        var bin = atob(d.dataB64); var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var url = URL.createObjectURL(new Blob([bytes], { type: d.mimeType || mime || 'application/octet-stream' }));
        var a = document.createElement('a'); a.href = url; a.download = fn; document.body.appendChild(a); a.click();
        setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) {} }, 1500);
        if (window.FP && FP.busyDone) FP.busyDone(); if (window.FP && FP.toast) FP.toast('Téléchargé — ce format ne s’ouvre pas dans l’aperçu intégré.');
      })
      .catch(function (e) { if (window.FP && FP.busyDone) FP.busyDone(); err('Impossible de télécharger : ' + (e.message || e)); });
  };

  // MAJ du statut d'un item (durable, erreur visible).
  A.majStatut = function (id, statut, patch) {
    var row = Object.assign({ statut: statut, traite_le: new Date().toISOString() }, patch || {});
    try { var u = (FP.profile && FP.profile.id) || null; if (u) row.traite_par = u; } catch (e) {}
    return FP.deLaSociete(FP.supabase.from('gmail_a_verifier').update(row)).eq('id', id)
      .then(function (r) { if (r.error) throw new Error(r.error.message || 'écriture refusée'); return true; });
  };

  // Lien (pur) vers le parcours manuel pré-ciblé selon le domaine/référence. Relatif à pages/.
  A.lienDossier = function (it) {
    var ref = (it && it.dossier_ref) || {};
    var veh = (ref.plaque && window.FP && FP.vehByImmat) ? FP.vehByImmat(ref.plaque) : null;
    var vehLien = (veh && veh.id) ? 'vehicules.html?veh=' + encodeURIComponent(veh.id) : null;
    switch (it && it.domaine) {
      case 'amende': return ref.numeroAvis ? 'amendes.html?avis=' + encodeURIComponent(ref.numeroAvis) : 'amendes.html';
      case 'maintenance': return vehLien || 'entretiens.html';
      case 'sinistre': return vehLien || 'sinistres.html';
      case 'relance': return vehLien || 'conducteurs.html';
      case 'relevekm': return 'controle.html';
      case 'edl': return vehLien || 'notifications.html?tab=suivi';
      default: return vehLien;
    }
  };

  // Bouton d'action principal : facture → formulaire de scan ; maintenance (plaque connue) → formulaire
  // « Enregistrer le RDV » de la révision ; autres → ouverture honnête du dossier.
  A.action = function (host, it) {
    if (it.domaine === 'facture') return A.verifierFacture(host, it);
    if (it.domaine === 'maintenance' && it.dossier_ref && it.dossier_ref.plaque) return A._estCT(it) ? A.verifierCT(host, it) : A.verifierRdv(host, it);
    if (it.domaine === 'amende') return (it.action === 'amende_payee') ? A.verifierAmendeJustif(host, it) : A.verifierAmende(host, it);
    if (it.domaine === 'sinistre') return A.verifierSinistre(host, it);
    if (it.domaine === 'assurance' && it.dossier_ref && it.dossier_ref.plaque) return A.verifierAssurance(host, it);
    if (it.domaine === 'leasing' && it.dossier_ref && it.dossier_ref.plaque) return A.verifierLeasing(host, it);
    if (it.domaine === 'vehdoc' && it.dossier_ref && it.dossier_ref.plaque) return A.verifierVehDoc(host, it);
    // Routage PAR TYPE : une pièce d'un type « fiche » (achat/vente, carte grise, cession, EDL) + plaque →
    // archive dans la fiche, même si le domaine de tri ne l'avait pas détecté.
    if (it.dossier_ref && it.dossier_ref.plaque && A._ficheDocType(it)) return A.verifierVehDoc(host, it);
    if (it.domaine === 'conddoc' || A._condDocType(it)) return A.verifierConducteurDoc(host, it);
    return A.confirmer(host, it);
  };

  // DOCUMENT CONDUCTEUR (permis / carte d'identité / titre de séjour) : ouvre conducteurs.html → écran
  // « À quel conducteur ? » (choisir ou créer le conducteur) qui archive le PDF dans sa fiche (condDocs).
  // Le type est détecté (ou choisi dans l'écran). Mail « traité » après enregistrement réel.
  A.verifierConducteurDoc = function (host, it) {
    var cls = A.classerPieces(it);
    if (cls.aucun || cls.factureIdx == null) return A.confirmer(host, it);
    var pj = (it.pieces || [])[cls.factureIdx];
    if (!pj || !pj.attachmentId || !it.message_id) return A.confirmer(host, it);
    var docType = A._condDocType(it) || 'autre';
    var payload = { avId: it.id, societe: A.societeDe(it), messageId: it.message_id, attachmentId: pj.attachmentId, filename: pj.filename || 'document.pdf', docType: docType };
    try { sessionStorage.setItem('fp_gmailconddoc', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'conducteurs.html?gmailconddoc=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // ASSURANCE (contrat / attestation / carte verte) : ouvre vehicules.html avec le PDF → MÊME parcours
  // structuré que le scan manuel d'une carte verte (FP.assuranceApplyScan : assureur + n° police + échéance,
  // NON destructif) + archive du PDF dans les Documents de la fiche. Le mail passe « traité » seulement
  // après enregistrement réussi. Sans PDF ou sans plaque → ouverture honnête du dossier (saisie à la main).
  A.verifierAssurance = function (host, it) {
    var ref = it.dossier_ref || {};
    var cls = A.classerPieces(it);
    if (cls.aucun || cls.factureIdx == null) return A.confirmer(host, it);
    var pj = (it.pieces || [])[cls.factureIdx];
    if (!pj || !pj.attachmentId || !it.message_id || !ref.plaque) return A.confirmer(host, it);
    var docType = (pj.type != null ? pj.type : A.typeDePiece(pj.filename)) || 'assurance';
    var payload = { avId: it.id, societe: A.societeDe(it), plaque: ref.plaque, messageId: it.message_id, attachmentId: pj.attachmentId, filename: pj.filename || 'assurance.pdf', docType: docType };
    try { sessionStorage.setItem('fp_gmailassur', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'vehicules.html?gmailassur=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // LEASING (contrat / offre LLD) : ouvre contrats.html → FORMULAIRE LLD prérempli (parseur déterministe +
  // repli IA : loyer, durée, forfait km, dates) + PDF attaché. L'utilisateur VÉRIFIE puis enregistre
  // (parcours existant saveLocAdd). Le mail passe « traité » seulement au moment de l'enregistrement réel.
  // Sans PDF ou sans plaque → ouverture honnête du dossier.
  A.verifierLeasing = function (host, it) {
    var ref = it.dossier_ref || {};
    var cls = A.classerPieces(it);
    if (cls.aucun || cls.factureIdx == null) return A.confirmer(host, it);
    var pj = (it.pieces || [])[cls.factureIdx];
    if (!pj || !pj.attachmentId || !it.message_id || !ref.plaque) return A.confirmer(host, it);
    var payload = { avId: it.id, societe: A.societeDe(it), plaque: ref.plaque, messageId: it.message_id, attachmentId: pj.attachmentId, filename: pj.filename || 'contrat-leasing.pdf' };
    try { sessionStorage.setItem('fp_gmaillease', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'contrats.html?gmaillease=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // DOCUMENT VÉHICULE (carte grise / certificat de cession) : ouvre vehicules.html → archive le PDF dans les
  // Documents de la fiche (bon bucket) ; pour une CARTE GRISE, lit + applique les champs (non destructif).
  // Le type de pièce détermine le bucket (via le référentiel unifié). Mail « traité » après succès.
  A.verifierVehDoc = function (host, it) {
    var ref = it.dossier_ref || {};
    var cls = A.classerPieces(it);
    if (cls.aucun || cls.factureIdx == null) return A.confirmer(host, it);
    var pj = (it.pieces || [])[cls.factureIdx];
    if (!pj || !pj.attachmentId || !it.message_id || !ref.plaque) return A.confirmer(host, it);
    var docType = (pj.type != null ? pj.type : A.typeDePiece(pj.filename)) || 'carte-grise';
    var payload = { avId: it.id, societe: A.societeDe(it), plaque: ref.plaque, messageId: it.message_id, attachmentId: pj.attachmentId, filename: pj.filename || 'document.pdf', docType: docType };
    try { sessionStorage.setItem('fp_gmailvehdoc', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'vehicules.html?gmailvehdoc=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // SINISTRE : ouvre sinistres.html avec la pièce (courrier/PEC/expertise) → rattachement au dossier
  // (par clé/plaque, choix si plusieurs) via le parcours MANUEL ingestCourrier (upload + fenêtre de
  // VALIDATION des infos lues). AUCUN versement n'est créé. Sans pièce → ouverture honnête du dossier.
  A.verifierSinistre = function (host, it) {
    var ref = it.dossier_ref || {};
    var allP = Array.isArray(it.pieces) ? it.pieces : [];
    // Pièces à importer = celles COCHÉES dans la modale « Corriger le rattachement » (selected !== false)
    // avec un PDF. Repli : l'ancienne sélection « 1 pièce » (classerPieces) si rien n'a été coché.
    var chosen = allP.filter(function (p) { return p && p.attachmentId && p.selected !== false; });
    if (!chosen.length) {
      var cls = A.classerPieces(it);
      if (cls.aucun || cls.factureIdx == null) return A.confirmer(host, it);
      var pj0 = allP[cls.factureIdx];
      if (pj0 && pj0.attachmentId) chosen = [pj0];
    }
    if (!chosen.length || !it.message_id) return A.confirmer(host, it);
    var np = function (x) { return String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); };
    // Type modale → type côté sinistres.html (Devis/Facture → formulaire de dépôt/chiffrage ; le reste =
    // courrier assureur, AUCUN versement). Repli sur le nom de fichier si la pièce n'a pas de type.
    var mapPT = function (t, fn) {
      if (t === 'devis') return 'Devis'; if (t === 'facture') return 'Facture';
      if (t === 'expertise') return 'Expertise';
      if (t === 'prise_en_charge') return 'Prise en charge'; if (t === 'constat') return 'Constat';
      if (t === 'assurance') return 'Attestation';
      var low = (String(fn) + ' ' + (it.objet || '')).toLowerCase();
      return /devis|proforma/.test(low) ? 'Devis' : (/facture/.test(low) ? 'Facture' : (/constat/.test(low) ? 'Constat' : (/expertise/.test(low) ? 'Expertise' : 'Courrier')));
    };
    // Le client lui-même (la société, les propriétaires de ses véhicules) figure souvent dans le nom du fichier : ce n'est pas le garage.
    var clients = [FP.activeSociete(), (FP.settings.get().societe || {}).nom].concat(FP_DATA.vehicules.map(function (v) { return v.proprietaire; })).map(A._norm).filter(Boolean);
    var estClient = function (p) { var n = A._norm(p); return clients.some(function (c) { return c === n || c.indexOf(n + ' ') === 0; }); };
    var fournDe = function (fn) {
      try {
        var parts = String(fn).replace(/\.[a-z0-9]+$/i, '').split('-').map(function (x) { return x.trim(); }).filter(Boolean);
        var mid = parts.slice(1).filter(function (p) { return !/^\d{1,6}$/.test(p) && !/^[A-Z]{0,2}$/.test(p) && !estClient(p); });
        var f = mid.join(' ').replace(/\s+/g, ' ').trim(); return f.length >= 3 ? f : '';
      } catch (e) { return ''; }
    };
    var piecesPayload = chosen.map(function (p) {
      var fn = p.filename || 'courrier-assureur.pdf';
      var mRef = fn.match(/\b([A-Z]{0,2}-?\d{4}-\d{1,6})\b/i);
      return { attachmentId: p.attachmentId, filename: fn, pieceType: mapPT(p.type, fn), pieceRef: mRef ? mRef[1] : '', fournisseur: fournDe(fn) };
    });
    // Référence repérée dans le mail (ex. « ABC 12345678 ») — contexte commun du sélecteur de dossier.
    var refMail = '';
    try {
      var subj = String(it.objet || '');
      var segs = subj.split('/'); var last = (segs.length > 1 ? segs[segs.length - 1] : '').trim();
      if (last && /\d/.test(last) && np(last) !== np(ref.plaque)) refMail = last.replace(/\s+/g, ' ').trim();
      if (!refMail) { var sub2 = ref.plaque ? subj.replace(new RegExp(np(ref.plaque), 'i'), '') : subj; var mm = sub2.match(/\b([A-Z]{2,4}\s?\d{5,})\b/); if (mm) refMail = mm[1].replace(/\s+/g, ' ').trim(); }
    } catch (e) {}
    var first = piecesPayload[0];
    var payload = {
      avId: it.id, societe: A.societeDe(it), plaque: ref.plaque || '', sinistreKey: ref.sinistreKey || '',
      messageId: it.message_id, refMail: refMail,
      pieces: piecesPayload,
      // Compat parcours mono-pièce (1re pièce sélectionnée) :
      attachmentId: first.attachmentId, filename: first.filename, pieceType: first.pieceType, pieceRef: first.pieceRef, fournisseur: first.fournisseur
    };
    try { sessionStorage.setItem('fp_gmailsin', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'sinistres.html?gmailsin=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // Un mail de maintenance qui parle de CONTRÔLE TECHNIQUE (PV / certificat) → parcours CT, pas RDV.
  A._estCT = function (it) {
    var s = (((it && it.objet) || '') + ' ' + ((it && it.extrait) || ''));
    return /contr[oô]le technique|visite technique|proc[eè]s[- ]verbal.*techni|\bPV\b.*\bCT\b|certificat.*contr/i.test(s);
  };
  // CONTRÔLE TECHNIQUE : ouvre vehicules.html avec le PV → lecture IA + application (prochain CT / contre-visite)
  // par le MÊME code que le scan manuel. Sans PV lisible (texte seul) → ouverture honnête du dossier.
  A.verifierCT = function (host, it) {
    var ref = it.dossier_ref || {};
    var cls = A.classerPieces(it);
    if (cls.aucun || cls.factureIdx == null) return A.confirmer(host, it);
    var pj = (it.pieces || [])[cls.factureIdx];
    if (!pj || !pj.attachmentId || !it.message_id) return A.confirmer(host, it);
    var payload = { avId: it.id, societe: A.societeDe(it), plaque: ref.plaque, messageId: it.message_id, attachmentId: pj.attachmentId, filename: pj.filename || 'controle-technique.pdf' };
    try { sessionStorage.setItem('fp_gmailct', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'vehicules.html?gmailct=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // AMENDE (NOUVELLE, pas un justificatif) : ouvre amendes.html avec l'avis (PDF) → MÊME parcours que le
  // dépôt manuel (openAmendeModal + handleAvis = scan IA : montant minoré/forfaitaire, date, motif, plaque,
  // n° d'avis + anti-doublon/majoration). Le mail passe « appliqué » seulement après enregistrement réel.
  // Sans PDF exploitable → ouverture honnête du dossier (saisie à la main).
  // Toutes les pièces PDF « avis » d'un mail d'amende (un mail « CONTRAVENTIONS » peut en contenir plusieurs).
  // Pour le domaine amende, chaque PDF joint est un avis candidat. Repli ordre d'origine (idx).
  A.avisAttachments = function (it) {
    var pieces = Array.isArray(it && it.pieces) ? it.pieces : [];
    return pieces.map(function (p, i) { return { idx: i, attachmentId: p && p.attachmentId, filename: (p && p.filename) || ('avis-' + (i + 1) + '.pdf') }; })
      .filter(function (p) { return !!p.attachmentId; });
  };

  // Avancement d'un lot multi-avis (persisté par amendes.html dans payload.avisProgress). Renvoie
  // { total, done:[attachmentId], restants:[piece], partiel } — `partiel` = commencé mais pas fini.
  A.avisProgress = function (it) {
    var all = A.avisAttachments(it);
    var pr = (it && it.payload && it.payload.avisProgress) || null;
    var done = (pr && Array.isArray(pr.done)) ? pr.done : [];
    var total = (pr && pr.total) ? pr.total : all.length;
    var restants = all.filter(function (p) { return done.indexOf(p.attachmentId) === -1; });
    return { total: total, done: done, restants: restants, partiel: done.length > 0 && done.length < total };
  };
  // Pièces FACTURE d'un mail « facture » : les PDF classés « facture » (repli : tous les PDF si aucune
  // n'est clairement « facture »). Sert au MULTI-factures (cocher N factures → les vérifier à la suite).
  A.facAttachments = function (it) {
    var cls = A.classerPieces(it);
    var facs = cls.factures.filter(function (p) { return p.attachmentId; });
    // Repli = pièces LISIBLES (PDF + images), jamais une archive/Office qui ne peut pas être scannée comme facture.
    var list = facs.length ? facs : (cls.lisibles || cls.pdfs);
    return list.map(function (p) { return { idx: p.idx, attachmentId: p.attachmentId, filename: p.filename, mimeType: p.mimeType, kind: p.kind }; });
  };
  // Progression d'un lot de factures (reprise) : done = attachmentId déjà enregistrés (dans it.payload.facProgress).
  A.facProgress = function (it) {
    var all = A.facAttachments(it);
    var pr = (it && it.payload && it.payload.facProgress) || null;
    var done = (pr && Array.isArray(pr.done)) ? pr.done : [];
    var total = (pr && pr.total) ? pr.total : all.length;
    var restants = all.filter(function (p) { return done.indexOf(p.attachmentId) === -1; });
    return { total: total, done: done, restants: restants, partiel: done.length > 0 && done.length < total };
  };

  A.verifierAmende = function (host, it) {
    var ref = it.dossier_ref || {};
    // Amende DÉJÀ au dossier (n° d'avis reconnu, ou fil PP) → OUVRIR le dossier existant (pas de doublon,
    // statut de paiement inchangé). Le gestionnaire peut y corriger la référence / rattacher la pièce à la main.
    if (ref.numeroAvis || ref.dossierId) {
      // ⚠️ Si une pièce PDF est jointe/sélectionnée (reçu, confirmation…), on ouvre l'amende EN MODE
      // « rattacher le reçu » : la fiche s'ouvre avec le PDF + le bouton « Rattacher le reçu à cet avis »,
      // et le contenu du justificatif est vérifié avant de passer l'amende « payée » (sinon « Paiement à
      // vérifier »). Sans PDF → simple ouverture du dossier. Société FIGÉE (celle du mail).
      var cls0 = A.classerPieces(it);
      if (cls0 && cls0.factureIdx != null && it.message_id) {
        var pj0 = (it.pieces || [])[cls0.factureIdx];
        if (pj0 && pj0.attachmentId) {
          var payloadJ = { avId: it.id, societe: A.societeDe(it), messageId: it.message_id, attachmentId: pj0.attachmentId, filename: pj0.filename || 'recu.pdf', numeroAvis: ref.numeroAvis || '', dossierId: ref.dossierId || '', review: true };
          try { sessionStorage.setItem('fp_gmailjustif', JSON.stringify(payloadJ)); }
          catch (e) { err('Stockage local indisponible — réessaie.'); return; }
          try { location.href = 'amendes.html?gmailjustif=' + encodeURIComponent(it.id); return; }
          catch (e) { err('Navigation impossible.'); return; }
        }
      }
      try {
        var q = ref.numeroAvis ? ('avis=' + encodeURIComponent(ref.numeroAvis)) : ('amende=' + encodeURIComponent(ref.dossierId));
        location.href = 'amendes.html?' + q;
      } catch (e) { err('Navigation impossible.'); }
      return;
    }
    // Un ou PLUSIEURS avis (mail « CONTRAVENTIONS » avec N PDF) → on ouvre le formulaire « Nouvelle amende »
    // avec le 1er avis chargé (aperçu + scan IA), puis on enchaîne « Enregistrer et passer au suivant »
    // jusqu'au dernier (file d'attente existante startAvisQueue). Le mail passe « appliqué » seulement quand
    // TOUTES les pièces ont été enregistrées / ignorées (géré côté amendes.html). Anti-doublon à chaque avis.
    // REPRISE : si un lot est entamé (payload.avisProgress), on ne ré-ouvre que les avis RESTANTS.
    if (!A.avisAttachments(it).length || !it.message_id) return A.confirmer(host, it);
    var prog = A.avisProgress(it);
    var restants = prog.restants.length ? prog.restants : A.avisAttachments(it);
    var payload = {
      avId: it.id, societe: A.societeDe(it), messageId: it.message_id,
      pieces: restants.map(function (p) { return { attachmentId: p.attachmentId, filename: p.filename }; }),
      avisProgress: { total: prog.total, done: prog.done },   // reprise : total réel + pièces déjà faites
      payload: it.payload || {},                               // préserve le reste du payload (confidence…)
      // Compat parcours mono-avis (1re pièce) :
      attachmentId: restants[0].attachmentId, filename: restants[0].filename,
      numeroAvis: ref.numeroAvis || '', plaque: ref.plaque || ''
    };
    try { sessionStorage.setItem('fp_gmailamende', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'amendes.html?gmailamende=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // Rôle d'une pièce d'un mail d'AMENDE : justificatif de paiement vs avis de contravention (détecté au nom).
  A.amendePieceRole = function (filename) {
    return /justif|re[çc]u|r[eè]glement|paiement|quittance|preuve|confirmation/i.test(A._norm(filename)) ? 'justificatif' : 'avis';
  };
  // Traite les pièces COCHÉES d'un mail d'amende selon leur rôle (multi-sélection commune) :
  //  • ≥1 justificatif de paiement → parcours « rattacher le reçu » (→ payée si règlement confirmé), et les
  //    AVIS cochés sont joints à la MÊME amende (avisUrl, sans écraser un avis déjà présent) ;
  //  • uniquement des avis → parcours avis existant (scan / ouverture ; multi-avis déjà géré).
  A.traiterAmendeMulti = function (host, it, picks) {
    var justifs = picks.filter(function (p) { return p.role === 'justificatif'; });
    var avis = picks.filter(function (p) { return p.role === 'avis'; });
    if (justifs.length) { A.rattacherJustifAvecAvis(host, it, justifs[0], avis); return; }
    A.verifierAmende(host, it);   // uniquement des avis → parcours avis (un ou plusieurs)
  };
  // Rattache un justificatif de paiement à l'amende cible (par n° d'avis) + joint les avis cochés (avisUrl).
  A.rattacherJustifAvecAvis = function (host, it, justif, avisPicks) {
    var ref = it.dossier_ref || {};
    if (!it.message_id) { err('Mail indisponible — réessaie.'); return; }
    var payload = {
      avId: it.id, societe: A.societeDe(it), messageId: it.message_id,
      attachmentId: justif.attachmentId, filename: justif.filename || 'justificatif.pdf',
      numeroAvis: ref.numeroAvis || '', dossierId: ref.dossierId || '', review: true,
      // Avis cochés → joints à l'amende cible (avisUrl) si elle n'en a pas déjà (best-effort, amendes.html).
      avisPieces: (avisPicks || []).map(function (p) { return { attachmentId: p.attachmentId, filename: p.filename }; })
    };
    try { sessionStorage.setItem('fp_gmailjustif', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'amendes.html?gmailjustif=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // AMENDE (justificatif de paiement) : ouvre amendes.html avec le PDF du justificatif + l'amende cible
  // (par n° d'avis si connu, sinon on fait CHOISIR l'amende réglée) → parcours MANUEL existant
  // (attachJustif → statut « payée », confirmation du montant si écart). Le mail n'est marqué « traité »
  // qu'APRÈS que l'amende passe réellement « payée ».
  A.verifierAmendeJustif = function (host, it) {
    var cls = A.classerPieces(it);
    if (cls.aucun) { err('Aucun justificatif PDF joint à ce mail.'); return; }
    if (cls.factureIdx == null) { err('Plusieurs documents sont joints : choisis d’abord le justificatif (« Importer celle-ci »).'); return; }
    var pj = (it.pieces || [])[cls.factureIdx];
    if (!pj || !pj.attachmentId || !it.message_id) { err('Pièce jointe indisponible.'); return; }
    var ref = it.dossier_ref || {};
    var payload = { avId: it.id, societe: A.societeDe(it), messageId: it.message_id, attachmentId: pj.attachmentId, filename: pj.filename || 'justificatif.pdf', numeroAvis: ref.numeroAvis || '' };
    try { sessionStorage.setItem('fp_gmailjustif', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'amendes.html?gmailjustif=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // --- Extraction PURE date / heure / garage depuis le texte d'une réponse de RDV (testable). ---
  // Ex. « Rendez-vous pris pour le Lundi 7/12 au garage Exemple ». Date au futur proche par défaut.
  A._moisFr = { janv: 1, fevr: 2, 'févr': 2, mars: 3, avr: 4, mai: 5, juin: 6, juil: 7, aout: 8, 'août': 8, sept: 9, oct: 10, nov: 11, dec: 12, 'déc': 12 };
  A._mkISO = function (d, m, y) {
    d = +d; m = +m; if (!(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return '';
    if (y) { y = +y; if (y < 100) y += 2000; }
    else {
      var now = new Date(); y = now.getFullYear();
      var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var cand = new Date(y, m - 1, d);
      if (cand < new Date(today.getTime() - 7 * 864e5)) y++;   // date déjà bien passée → année suivante
    }
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  };
  A.parseRdvFromText = function (text) {
    var t = ' ' + String(text == null ? '' : text).replace(/\s+/g, ' ') + ' ';
    var date = '', heure = '', garage = '';
    // 1) jj/mm(/aaaa) ou jj.mm
    var m = t.match(/\b(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\b/);
    if (m) date = A._mkISO(m[1], m[2], m[3]);
    // 2) « 7 décembre » (nom de mois) — prioritaire si trouvé
    var m2 = t.match(/\b(\d{1,2})\s+(janv|f[ée]vr|mars|avr|mai|juin|juil|ao[ûu]t|sept|oct|nov|d[ée]c)[a-zéû.]*\s*(\d{4})?/i);
    if (m2) { var key = A._norm(m2[2]).slice(0, 4).replace('fevr', 'fevr'); var mo = A._moisFr[A._norm(m2[2]).slice(0, 4)] || A._moisFr[A._norm(m2[2])]; if (mo) { var iso = A._mkISO(m2[1], mo, m2[3]); if (iso) date = iso; } }
    // 3) heure « 8h30 », « 14 h », « 9:00 » (laissée vide si absente)
    var mh = t.match(/\b(\d{1,2})\s*[h:]\s*(\d{2})\b/i) || t.match(/\b(\d{1,2})\s*h\b/i);
    if (mh) heure = String(mh[1]).padStart(2, '0') + ':' + String(mh[2] || '00').padStart(2, '0');
    // 4) garage : mots après « garage » (jusqu'à une ponctuation / mot de politesse)
    var mg = t.match(/garage\s+([^.,;\n]{2,50}?)(?:[.,;\n]|\s+(?:le|pour|cdt|cordialement|merci|bonjour|bien|à|a )|$)/i);
    if (mg) garage = mg[1].replace(/\s+/g, ' ').trim();
    return { date: date, heure: heure, garage: garage };
  };

  // MAINTENANCE : ouvre le formulaire « Enregistrer le RDV » de la révision du véhicule (parcours manuel
  // existant), prérempli avec la date/garage détectés. Le mail n'est marqué « traité » qu'après enregistrement.
  A.verifierRdv = function (host, it) {
    var ref = it.dossier_ref || {};
    if (!ref.plaque) { err('Aucun véhicule identifié pour ce rendez-vous.'); return; }
    var det = A.parseRdvFromText(it.extrait || it.objet || '');
    var payload = {
      avId: it.id, societe: A.societeDe(it), plaque: ref.plaque,
      statutRdv: ref.statutRdv || '', date: det.date || '', heure: det.heure || '', garage: det.garage || ''
    };
    try { sessionStorage.setItem('fp_gmailrdv', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'entretiens.html?gmailrdv=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // FACTURE : ouvre le FORMULAIRE de scan manuel (factures.html) avec le PDF d'origine déjà chargé.
  // On passe par sessionStorage les IDENTIFIANTS (pas les octets) ; factures.html récupère le PDF via
  // gmail-read (jeton côté serveur), préremplit, et l'enregistrement (parcours métier existant) marquera
  // le mail « traité » seulement après succès. Anti-doublon FP.dupe à l'enregistrement.
  // Identifie le PRESTATAIRE d'une facture-mail (Ulys / DKV / TotalEnergies / prestataire configuré dans
  // Contrôle) depuis : le fournisseur déduit par le tri (refs.fournisseur), le NOM DU PDF, l'expéditeur/objet,
  // et la liste des prestataires ACTIFS (FP.prestatairesActifs = SOURCE DE RÉFÉRENCE : ajouter un prestataire
  // le rend reconnu SANS toucher à ce code). Gère l'alias émetteur↔marque (ex. ASF = émetteur, Ulys =
  // destination télépéage). Renvoie { id, nom } du PRESTATAIRE CONFIGURÉ (pour ouvrir son import dans Contrôle)
  // si reconnu, sinon null (→ facture ordinaire = formulaire générique).
  A.prestataireDeFacture = function (it) {
    try {
      var presta = [];
      try { presta = (window.FP && FP.prestatairesActifs) ? FP.prestatairesActifs() : []; } catch (e) {}
      if (!presta.length) return null;
      // Résout une marque/nom détecté → le prestataire CONFIGURÉ correspondant (id + nom).
      var pick = function (brand) {
        var bn = A._norm(brand); if (!bn) return null;
        var hit = presta.filter(function (p) { var pn = A._norm(p && p.nom); return pn && (pn === bn || pn.indexOf(bn) !== -1 || bn.indexOf(pn) !== -1); })[0];
        if (!hit && /ulys|vinci|autoroute/.test(bn)) hit = presta.filter(function (p) { return p.id === 'ulys' || /ulys/.test(A._norm(p.nom)); })[0];
        if (!hit && /dkv|euroservice/.test(bn)) hit = presta.filter(function (p) { return p.id === 'p_dkv' || /dkv/.test(A._norm(p.nom)); })[0];
        if (!hit && /total/.test(bn)) hit = presta.filter(function (p) { return p.id === 'total' || /total/.test(A._norm(p.nom)); })[0];
        return hit ? { id: hit.id, nom: hit.nom } : null;
      };
      // Normalisé AVEC séparateurs réduits à des espaces → « facture_asf_2026.pdf » devient « … asf … » pour
      // que les bornes de mot (\b) et les alias d'émetteur fonctionnent dans les NOMS DE FICHIER.
      var hay = ' ' + A._norm([(it && it.dossier_ref && it.dossier_ref.fournisseur) || '',
        (Array.isArray(it && it.pieces) ? it.pieces.map(function (p) { return (p && p.filename) || ''; }).join(' ') : ''),
        (it && it.objet) || '', (it && it.from_email) || ''].join('  ')).replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
      // 1) un prestataire CONFIGURÉ dont le nom apparaît dans le mail/PDF (DKV, TotalEnergies, Ulys, perso…).
      for (var i = 0; i < presta.length; i++) {
        var nm = A._norm(presta[i] && presta[i].nom);
        if (nm && nm.length >= 3 && hay.indexOf(nm) !== -1) return { id: presta[i].id, nom: presta[i].nom };
      }
      // 2) alias d'ÉMETTEUR → marque de destination (sociétés d'autoroute = Ulys ; variantes DKV / Total).
      var aliases = [
        { nom: 'Ulys', re: /\bulys\b|vinci ?autoroutes?|\basf\b|\bescota\b|\bcofiroute\b|\bsanef\b|\bsapn\b|\baprr\b|\barea\b/ },
        { nom: 'DKV', re: /\bdkv\b|euro ?service/ },
        { nom: 'TotalEnergies', re: /totalenergies|total ?(?:card|fleet|energies)/ }
      ];
      for (var j = 0; j < aliases.length; j++) { if (aliases[j].re.test(hay)) { var pk = pick(aliases[j].nom); if (pk) return pk; } }
      // 3) une FACTURE PRESTATAIRE DÉJÀ ENREGISTRÉE (en cache) correspond par le n° du nom de PDF — même si le
      //    texte ne nomme pas le prestataire (ex. relevé DKV « …26-123456789-001.pdf » sans « DKV » dans l'objet).
      try {
        var facs = (window.FP_DATA && Array.isArray(FP_DATA.factures)) ? FP_DATA.factures : [];
        if (facs.length) {
          var cands = [];
          (Array.isArray(it && it.pieces) ? it.pieces : []).forEach(function (p) {
            var fn = p && p.filename; if (!fn) return;
            var base = String(fn).replace(/\.[a-z0-9]+$/i, '');
            cands.push(A._numFacNorm(base));
            base.split(/[^A-Za-z0-9]+/).forEach(function (t) { if (t && t.length >= 5) cands.push(A._numFacNorm(t)); });
          });
          var prestaNoms = {}; presta.forEach(function (p) { prestaNoms[A._norm(p && p.nom)] = p; });
          var hit = cands.length ? facs.filter(function (f) {
            var fnum = A._numFacNorm(f.numeroFacture != null ? f.numeroFacture : f.numero_facture);
            if (!fnum || fnum.length < 5) return false;
            if (!cands.some(function (c) { return c === fnum || c.indexOf(fnum) !== -1; })) return false;
            var src = String((f && f.source) || '').toLowerCase();
            var frn = A._norm(f.fournisseur || '');
            return /^presta-/.test(src) || prestaNoms[frn] || /\bulys\b|\bdkv\b|totalenergies/.test(frn);
          })[0] : null;
          if (hit) {
            var srcId = String(hit.source || '').replace(/^presta-/i, '');
            if (srcId && presta.some(function (p) { return p.id === srcId; })) return { id: srcId, nom: hit.fournisseur || srcId };
            var pk2 = pick(hit.fournisseur || srcId); if (pk2) return pk2;
          }
        }
      } catch (e) {}
      return null;
    } catch (e) { return null; }
  };

  // FACTURE : si c'est une facture PRESTATAIRE (Ulys/DKV/Total/configuré) → on OUVRE la section du prestataire
  // dans Contrôle et on relance SON import manuel avec le PDF du mail déjà fourni (même aperçu du relevé, mêmes
  // détails par badge/conducteur, mêmes contrôles et boutons de validation — seule l'origine du PDF change ; la
  // facture déjà présente est rattachée sans doublon). Sinon → formulaire de scan générique (garage ordinaire).
  A.verifierFacture = function (host, it) {
    var presta = A.prestataireDeFacture(it);
    if (presta && presta.id) { A.verifierFacturePrestataire(host, it, presta); return; }
    A.ouvrirFormulaireFacture(host, it);
  };

  // Ouvre Contrôle → sous-onglet du prestataire + relance son import manuel avec la pièce du mail.
  A.verifierFacturePrestataire = function (host, it, presta) {
    var pieces = Array.isArray(it.pieces) ? it.pieces : [];
    var cls = A.classerPieces(it);
    if (cls.aucun) { err('Aucun PDF joint à cette facture — impossible d’ouvrir l’import.'); return; }
    if (cls.factureIdx == null) { err('Plusieurs documents sont joints : choisis d’abord la pièce à importer (bouton « Importer celle-ci »).'); return; }
    var pj = pieces[cls.factureIdx];
    if (!pj || !pj.attachmentId || !it.message_id) { err('Pièce jointe indisponible.'); return; }
    var payload = { avId: it.id, societe: A.societeDe(it), messageId: it.message_id, attachmentId: pj.attachmentId, filename: pj.filename || 'releve.pdf', pid: presta.id };
    try { sessionStorage.setItem('fp_gmailpresta', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'controle.html?tab=' + encodeURIComponent(presta.id) + '&gmailpresta=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // Formulaire de scan GÉNÉRIQUE (factures.html) avec le PDF d'origine déjà chargé (factures ordinaires :
  // garage sans parcours prestataire dédié). Enregistrement = parcours métier existant ; mail « traité »
  // seulement après succès. Anti-doublon FP.dupe à l'enregistrement.
  A.ouvrirFormulaireFacture = function (host, it) {
    var pieces = Array.isArray(it.pieces) ? it.pieces : [];
    var cls = A.classerPieces(it);
    if (cls.aucun) { err('Aucun PDF joint à cette facture — impossible d’ouvrir le formulaire.'); return; }
    if (cls.factureIdx == null) { err('Plusieurs documents sont joints : choisis d’abord la facture à importer (bouton « Importer celle-ci » sous la pièce).'); return; }
    var pj = pieces[cls.factureIdx];
    if (!pj || !pj.attachmentId || !it.message_id) { err('Pièce jointe indisponible.'); return; }
    var ref = it.dossier_ref || {};
    var payload = {
      avId: it.id, societe: A.societeDe(it), messageId: it.message_id,
      attachmentId: pj.attachmentId, filename: pj.filename || 'facture.pdf',
      prefill: { immat: ref.plaque || '' }
    };
    try { sessionStorage.setItem('fp_gmailfac', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'factures.html?gmailfac=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // MULTI-factures : vérifier À LA SUITE les factures cochées (compteur « Facture X sur N » côté factures.html).
  // Chaque PDF est scanné SÉPARÉMENT (son propre n°, montant, date, véhicule) ; la plaque du mail n'est PAS
  // forcée (prefill vide) → chaque facture retrouve SON véhicule, à corriger pièce par pièce si besoin. La
  // progression (done) est persistée pour la REPRISE ; le mail ne passe « traité » qu'une fois toutes faites.
  A.verifierFacturesMulti = function (host, it, picks) {
    if (!it.message_id) { err('Mail indisponible.'); return; }
    if (!picks || !picks.length) { err('Coche au moins une facture à vérifier.'); return; }
    var prog = A.facProgress(it);
    var payload = {
      avId: it.id, societe: A.societeDe(it), messageId: it.message_id,
      queue: picks,                                          // factures cochées à vérifier, à la suite
      facProgress: { total: prog.total, done: prog.done },   // reprise : total du mail + déjà enregistrées
      prefill: {}                                            // pas de plaque forcée : chaque PDF scanné pour SA plaque
    };
    try { sessionStorage.setItem('fp_gmailfac', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'factures.html?gmailfac=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // MULTI-pièces PRESTATAIRE (Total / DKV / Ulys) : vérifier À LA SUITE les PDF cochés via le parcours
  // Contrôle du prestataire (même aperçu/détails/validation que l'import manuel). Chaque PDF est lu
  // SÉPARÉMENT (son n° de facture, sa période) ; la progression (done) est persistée pour la REPRISE, et le
  // mail ne passe « traité » qu'une fois toutes les pièces cochées importées. Société figée = celle du mail.
  A.verifierPrestaMulti = function (host, it, presta, picks) {
    if (!it.message_id) { err('Mail indisponible.'); return; }
    if (!presta || !presta.id) { err('Prestataire indisponible.'); return; }
    if (!picks || !picks.length) { err('Coche au moins une pièce à vérifier.'); return; }
    var prog = A.facProgress(it);
    var payload = {
      avId: it.id, societe: A.societeDe(it), messageId: it.message_id, pid: presta.id,
      queue: picks,                                            // PDF cochés à importer, à la suite
      prestaProgress: { total: prog.total, done: prog.done },  // reprise : total du mail + déjà importées
      // Compat parcours mono-pièce (1re pièce) :
      attachmentId: picks[0].attachmentId, filename: picks[0].filename
    };
    try { sessionStorage.setItem('fp_gmailpresta', JSON.stringify(payload)); }
    catch (e) { err('Stockage local indisponible — réessaie.'); return; }
    try { location.href = 'controle.html?tab=' + encodeURIComponent(presta.id) + '&gmailpresta=' + encodeURIComponent(it.id); }
    catch (e) { err('Navigation impossible.'); }
  };

  // « Entretien seul » : le PDF d'entretien d'un véhicule en LEASING pris en charge par le loueur (inclus au
  // loyer) → on enregistre l'INTERVENTION dans le carnet (date/km/garage/travaux, révision/pneus), SANS créer
  // de facture ni de dépense (aucun impact KPI/TCO). On récupère les octets du PDF (gmail-read, jeton serveur),
  // on ouvre la modale commune FP.entretienSeulModal (aperçu + lecture IA des champs vides + anti-doublon
  // mail_piece) ; au succès le mail passe « appliqué ». Ne s'affiche que sur une facture SIMPLE (pas le multi).
  A.enregistrerEntretienSeul = function (host, it) {
    if (!(window.FP && FP.entretienSeulModal)) { err('Module entretien indisponible — recharge la page.'); return; }
    var pieces = Array.isArray(it.pieces) ? it.pieces : [];
    // Pièce : choix manuel (A._pieceSel) > classement « facture » > 1re pièce avec PDF.
    var idx = (A._pieceSel[it.id] != null) ? A._pieceSel[it.id] : null;
    if (idx == null) { var cls = A.classerPieces(it); idx = (cls.factureIdx != null) ? cls.factureIdx : null; }
    if (idx == null) { for (var i = 0; i < pieces.length; i++) { if (pieces[i] && pieces[i].attachmentId) { idx = i; break; } } }
    var pj = (idx != null) ? pieces[idx] : null;
    if (!pj || !pj.attachmentId || !it.message_id) { err('Pièce jointe indisponible.'); return; }
    var ref = it.dossier_ref || {};
    var fn = pj.filename || 'entretien.pdf';
    var mailPiece = it.message_id + ':' + pj.attachmentId;
    var ent = host.querySelector('.gav-entretien'); if (ent) { ent.disabled = true; ent.textContent = '⏳ Chargement…'; }
    var reset = function () { if (ent) { ent.disabled = false; ent.textContent = '🔧 Entretien seul (inclus leasing)'; } };
    FP.supabase.functions.invoke('gmail-read', { body: { action: 'attachment', messageId: it.message_id, attachmentId: pj.attachmentId, societe: A.societeDe(it), mimeType: (pj.mimeType || A.mimeFromName(pj.filename)) } })
      .then(function (r) {
        var d = r && r.data; if (!d || !d.ok || !d.dataB64) throw new Error((d && d.error) || (r && r.error && r.error.message) || 'PDF indisponible');
        var bin = atob(d.dataB64); var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var file = new File([bytes], fn, { type: d.mimeType || 'application/pdf' });
        reset();
        FP.entretienSeulModal({
          file: file, autoScan: true, source: 'gmail', mailPiece: mailPiece,
          prefill: { immat: ref.plaque || '' },
          onDone: function (res) {
            if (!res || !res.ok) return;                         // annulé / déjà fait : le mail reste à vérifier
            A.majStatut(it.id, 'applique').then(function () { toast('Entretien enregistré — mail traité.'); A._after(host, it.id, 'applique'); })
              .catch(function (e) { err('Entretien enregistré, mais le marquage du mail a échoué : ' + (e.message || e)); });
          }
        });
      })
      .catch(function (e) { reset(); err('Impossible d’ouvrir le document : ' + (e.message || e)); });
  };

  // Domaines NON facture : AUCUN enregistrement automatique pour l'instant (honnêteté). Le bouton OUVRE le
  // dossier pour une saisie MANUELLE et marque le mail « ouvert » (à finaliser) — JAMAIS « traité » tant que
  // rien n'est écrit. L'utilisateur finalise dans le dossier puis retire le mail.
  A.confirmer = function (host, it) {
    var lien = A.lienDossier(it);
    // Ouvrir le dossier d'abord (dans le geste utilisateur, évite le blocage de pop-up) — ça ne valide rien.
    if (lien) { try { window.open(lien, '_blank'); } catch (e) { try { location.href = lien; } catch (_) {} } }
    A.majStatut(it.id, 'ouvert').then(function () {
      toast('Dossier ouvert — à finaliser à la main. Rien n’a été enregistré automatiquement.');
      A._after(host, it.id, 'ouvert');
    }).catch(function (e) { err('Dossier ouvert, mais le marquage « ouvert » a échoué : ' + (e.message || e)); });
  };

  // ---- RETIRER / RESTAURER (masquer une entrée de la liste PP, réversible ; Gmail et factures intacts) ----
  A.retirer = async function (host, it) {
    if (!(await FP.confirm('Retirer ce mail de la liste Parc Pilot ? (Le mail Gmail et les factures déjà enregistrées restent accessibles ; la synchro ne le recréera pas.)', { okText: 'Retirer' }))) return;
    var pl = Object.assign({}, it.payload || {}, { statutAvant: it.statut || 'a_verifier' });
    A.majStatut(it.id, 'retire', { payload: pl }).then(function () {
      it.payload = pl; toast('Mail retiré de Parc Pilot.'); A._after(host, it.id, 'retire');
    }).catch(function (e) { err('Impossible de retirer : ' + (e.message || e)); });
  };
  A.restaurer = function (host, it) {
    var prev = (it.payload && it.payload.statutAvant) || 'a_verifier';
    A.majStatut(it.id, prev).then(function () { toast('Mail restauré.'); A._after(host, it.id, prev); })
      .catch(function (e) { err('Impossible de restaurer : ' + (e.message || e)); });
  };
  // Retrait EN LOT des e-mails envoyés par Parc Pilot (copies) — uniquement de la file (statut 'retire',
  // réversible). Ne touche ni Gmail, ni les vraies réponses, ni le journal des envois. Le compteur se recalcule
  // et, les envois futurs portant l'en-tête X-Parc-Pilot-Sent, la prochaine synchro ne les recrée pas.
  A.retirerSortantsPP = async function (host) {
    var list = A._sortantsPP();
    if (!list.length) { toast('Aucun e-mail Parc Pilot à retirer.'); return; }
    if (!(await FP.confirm('Retirer ' + list.length + ' e-mail(s) envoyé(s) par Parc Pilot de la file « À vérifier » ?\n\nLes mails Gmail, les vraies réponses des salariés et le journal des envois restent intacts. La synchronisation ne les recréera pas.', { okText: 'Retirer' }))) return;
    var busy = (window.FP && FP.busy) ? FP.busy('Retrait… 0/' + list.length) : null;
    var done = 0, fail = 0;
    var next = function (i) {
      if (i >= list.length) {
        if (busy) { var m = '🧹 ' + done + ' retiré(s)' + (fail ? ' · ' + fail + ' échec(s)' : ''); fail ? busy.fail(m) : busy.done(m); }
        else toast(done + ' e-mail(s) retiré(s).');
        if (A._state === 'sortantpp' && !A._sortantsPP().length) A._state = 'a_verifier';
        A.paint(host); try { A.updateTabBadge(); } catch (e) {}
        return;
      }
      var it = list[i];
      var pl = Object.assign({}, it.payload || {}, { statutAvant: it.statut || 'a_verifier', sortantPP: true });
      A.majStatut(it.id, 'retire', { payload: pl })
        .then(function () { it.payload = pl; it.statut = 'retire'; done++; })
        .catch(function () { fail++; })
        .then(function () { if (busy && busy.update) busy.update('Retrait… ' + (done + fail) + '/' + list.length); next(i + 1); });
    };
    next(0);
  };

  // Extrait un n° de facture plausible d'un texte (ex. « F-2026-123 », « 2026-123 »).
  A.numFacture = function (s) {
    var t = String(s || '');
    var m = t.match(/\b([A-Za-z]{0,3}[-_ ]?20\d{2}[-_ ]?\d{1,6})\b/) || t.match(/\b(F[-_ ]?\d{3,})\b/i);
    return m ? m[1] : '';
  };

  // Un relevé prestataire (DKV…) reçu par mail est-il DÉJÀ enregistré comme facture prestataire
  // (source=presta-*) ? On repère le n° de facture dans le NOM DU PDF (ex. « …_26-123456789-001.pdf »)
  // et on le compare aux factures en cache (window.FP_DATA.factures). Renvoie la facture trouvée (avec son
  // `source`, pour pointer le bon sous-onglet de Contrôle) ou null. Sert à proposer « Voir la facture dans
  // Contrôle » au lieu de re-scanner (jamais de doublon).
  A._numFacNorm = function (s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); };
  A.factureDkvExistante = function (it) {
    try {
      var facs = (window.FP_DATA && Array.isArray(FP_DATA.factures)) ? FP_DATA.factures : [];
      if (!facs.length) return null;
      var pieces = Array.isArray(it && it.pieces) ? it.pieces : [];
      // n° candidats = nom de pièce normalisé (contient souvent le n° de facture) + n° déduit (A.numFacture).
      var cands = [];
      pieces.forEach(function (p) {
        var fn = p && p.filename; if (!fn) return;
        cands.push(A._numFacNorm(fn));
        var g = A.numFacture(fn); if (g) cands.push(A._numFacNorm(g));
      });
      cands = cands.filter(function (c) { return c && c.length >= 8; });
      if (!cands.length) return null;
      return facs.filter(function (f) {
        var src = String((f && (f.source != null ? f.source : f.source_)) || '').toLowerCase();
        return /^presta-/.test(src);
      }).find(function (f) {
        var fn = A._numFacNorm(f.numeroFacture != null ? f.numeroFacture : f.numero_facture);
        if (!fn || fn.length < 8) return false;
        return cands.some(function (c) { return c.indexOf(fn) !== -1 || fn.indexOf(c) !== -1; });
      }) || null;
    } catch (e) { return null; }
  };
  // Sous-onglet Contrôle du prestataire d'une facture (source=presta-<id>).
  A._tabDeFacture = function (f) { return String((f && f.source) || '').replace(/^presta-/i, '') || 'cartes'; };

  // Récupère le PDF d'origine (1re pièce) via gmail-read (jeton serveur) → octets + nom + type.
  A._fetchPdfBlob = function (it) {
    var idx = A.pieceFactureIdx(it);
    var pj = (idx != null) ? (it.pieces || [])[idx] : null;
    if (!pj || !pj.attachmentId || !it.message_id) return Promise.reject(new Error('Pièce jointe indisponible'));
    return FP.supabase.functions.invoke('gmail-read', { body: { action: 'attachment', messageId: it.message_id, attachmentId: pj.attachmentId, societe: A.societeDe(it), mimeType: (pj.mimeType || A.mimeFromName(pj.filename)) } })
      .then(function (r) {
        var d = r && r.data; if (!d || !d.ok || !d.dataB64) throw new Error((d && d.error) || (r && r.error && r.error.message) || 'PDF indisponible');
        var bin = atob(d.dataB64); var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return { bytes: bytes, filename: pj.filename || 'facture.pdf', mime: d.mimeType || 'application/pdf' };
      });
  };

  // Cherche une facture correspondante (n° de facture, nom de PDF, ou plaque) dans la société de la page. Lecture en
  // échec → erreur : conclure « aucune facture » ferait enregistrer un doublon.
  A.facturesMatch = function (it) {
    return FP.selectAllPaged('factures', null, null, 'id,numero_facture,fournisseur,montant_ttc,vehicule_immat,file_id,file_name,date,type').then(function (r) {
      if (r.error) throw r.error;
      var pieces = it.pieces || []; var _fidx = A.pieceFactureIdx(it);
      var fn = ((_fidx != null && pieces[_fidx]) ? pieces[_fidx].filename : (pieces[0] && pieces[0].filename)) || '';
      var num = A.numFacture(fn) || A.numFacture(it.objet);
      var plaque = (it.dossier_ref && it.dossier_ref.plaque) || '';
      var N = function (s) { return A._norm(s).replace(/[^a-z0-9]/g, ''); };
      // Candidats de n° de facture : n° déduit + JETONS du NOM DE FICHIER (ex. « MK01234567_123456789.pdf »
      // → « MK01234567 »). Indispensable pour les prestataires (Ulys/DKV/Total) dont le n° (« MK01234567 »)
      // n'a pas de format AAAA/F reconnu par A.numFacture → permet de retrouver la facture même AVEC un PDF.
      var fnBase = String(fn).replace(/\.[a-z0-9]+$/i, '');
      var numCands = [];
      if (num) numCands.push(N(num));
      String(fnBase).split(/[^A-Za-z0-9]+/).forEach(function (t) { if (t && t.length >= 5) numCands.push(N(t)); });
      numCands.push(N(fnBase));
      numCands = numCands.filter(function (c, i, a) { return c && c.length >= 5 && a.indexOf(c) === i; });
      var byStrong = r.data.filter(function (f) {
        var fnum = f.numero_facture ? N(f.numero_facture) : '';
        var byNum = fnum && fnum.length >= 5 && numCands.some(function (c) { return c === fnum || c.indexOf(fnum) !== -1; });
        var byFile = f.file_name && fn && N(f.file_name) === N(fn);
        return byNum || byFile;
      });
      if (byStrong.length) return byStrong;
      // Repli par plaque : UNIQUEMENT corroboré par le FOURNISSEUR (son nom apparaît dans l'expéditeur ou
      // l'objet du mail) → une plaque seule ne propose JAMAIS 11 factures. Sinon rien (→ on ouvrira le formulaire).
      if (plaque) {
        var hay = N((it.from_email || '') + ' ' + (it.objet || ''));
        var parPlaque = r.data.filter(function (f) { return f.vehicule_immat && (window.FP && FP.immatEq ? FP.immatEq(f.vehicule_immat, plaque) : N(f.vehicule_immat) === N(plaque)); });
        var corrobore = parPlaque.filter(function (f) {
          var mots = A._norm(f.fournisseur || '').split(/\s+/).filter(function (w) { return w.length >= 4; });
          return mots.length && mots.some(function (w) { return hay.indexOf(N(w)) !== -1; });
        });
        return corrobore.slice(0, 6); // corroboré par le fournisseur ; vide si rien ne colle → formulaire direct
      }
      // Repli ULYS / VINCI (télépéage) : la facture n'a ni plaque ni toujours un n° extractible → quand le
      // mail vient d'Ulys/Vinci, on PROPOSE les factures Ulys SANS PDF (créées par l'API FP.ulysApi), la plus
      // récente d'abord, pour rattacher le PDF à la bonne facture Ulys existante (sans doublon).
      var hayU = N((it.from_email || '') + ' ' + (it.objet || ''));
      var refF = A._norm((it.dossier_ref && it.dossier_ref.fournisseur) || '');
      var estUlysMail = /ulys|vinciautoroutes|vinci/.test(hayU) || refF.indexOf('ulys') !== -1;
      if (estUlysMail) {
        var ulysSansPdf = r.data.filter(function (f) {
          var frn = A._norm(f.fournisseur || '');
          var isU = frn.indexOf('ulys') !== -1 || (f.type && String(f.type).toLowerCase() === 'ulys');
          return isU && !f.file_id; // sans PDF
        }).sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
        return ulysSansPdf.slice(0, 6);
      }
      return [];
    });
  };

  // ---- REPRENDRE LE TRAITEMENT d'un mail déjà confirmé/ignoré ----
  A.reprendre = function (host, it) {
    var box = document.getElementById('gav-reprise'); if (!box) return;
    box.hidden = false;
    var pdf = (it.pieces || []).some(function (p) { return p && p.attachmentId; });
    if (!pdf) {
      // Pas de PDF : simple remise « à vérifier » pour re-qualifier.
      box.innerHTML = '<div class="gav-rep-card">Aucune pièce PDF à reprendre. <button type="button" class="btn btn-outline gav-rep-requeue">↩ Remettre dans « À vérifier »</button></div>';
      var b0 = box.querySelector('.gav-rep-requeue'); if (b0) b0.addEventListener('click', function () { A.majStatut(it.id, 'a_verifier').then(function () { toast('Remis dans « À vérifier ».'); A._after(host, it.id, 'a_verifier'); }).catch(function (e) { err(e.message || e); }); });
      return;
    }
    box.innerHTML = '<div class="gav-rep-card">Recherche d’une facture correspondante…</div>';
    A.facturesMatch(it).then(function (matches) { A.renderReprise(host, it, matches); })
      .catch(function () { box.innerHTML = '<div class="gav-rep-card">Les factures n’ont pas pu être lues. Réessaie dans un instant.</div>'; });
  };

  A.renderReprise = function (host, it, matches, presta) {
    var box = document.getElementById('gav-reprise'); if (!box) return;
    var euro = function (x) { return (window.FP && FP.euro) ? FP.euro(x) : (x == null ? '—' : x); };
    var html = '';
    if (presta) { html += '<div style="font-weight:800;font-size:.82rem;margin-bottom:6px">📂 Vérifier dans <b>' + esc(presta.nom) + '</b> <span style="font-weight:600;color:var(--fp-muted,#64748b)">— rattache le PDF à la bonne facture (aucun doublon)</span></div>'; }
    if (matches && matches.length) {
      html += '<div style="font-weight:700;font-size:.82rem;margin-bottom:4px">' + matches.length + ' facture(s) déjà enregistrée(s) qui pourrai(en)t correspondre :</div>';
      matches.slice(0, 6).forEach(function (f, i) {
        var aPdf = !!f.file_id;
        html += '<div class="gav-rep-card" data-fi="' + i + '">'
          + '<div><b>' + esc(f.numero_facture || '(sans n°)') + '</b> · ' + esc(f.fournisseur || '—') + ' · ' + esc(euro(f.montant_ttc)) + (f.vehicule_immat ? ' · ' + esc((window.FP && FP.immatFmt) ? FP.immatFmt(f.vehicule_immat) : f.vehicule_immat) : '') + '</div>'
          + '<div style="font-size:.76rem;margin-top:2px">PDF joint : ' + (aPdf ? '<span class="gav-rep-ok">oui</span>' : '<span class="gav-rep-warn">non</span>') + (f.file_id ? ' · <a href="factures.html?facture=' + encodeURIComponent(f.file_id) + '" target="_blank" rel="noopener">Voir la facture ↗</a>' : '') + '</div>'
          + (aPdf
              ? '<button type="button" class="btn btn-outline gav-rep-done" data-fi="' + i + '">✓ C’est bien celle-ci — marquer le mail traité</button>'
              : '<button type="button" class="btn btn-dark gav-rep-attach" data-fi="' + i + '">📎 Joindre le PDF d’origine à cette facture</button>')
          + '</div>';
      });
    } else {
      html += '<div class="gav-rep-card">Aucune facture correspondante trouvée dans cette société.</div>';
    }
    html += '<button type="button" class="btn btn-outline gav-rep-form" style="margin-top:9px">🧾 Aucune / rouvrir le formulaire de scan avec le PDF</button>';
    box.innerHTML = html;
    box.querySelectorAll('.gav-rep-done').forEach(function (b) { b.addEventListener('click', function () { A.markApplique(host, it, matches[+b.dataset.fi]); }); });
    box.querySelectorAll('.gav-rep-attach').forEach(function (b) { b.addEventListener('click', function () { A.attachToFacture(host, it, matches[+b.dataset.fi], b); }); });
    // Repli : « aucune / rouvrir le formulaire » → formulaire GÉNÉRIQUE directement (jamais A.verifierFacture,
    // qui re-détecterait le prestataire et rouvrirait ce même panneau = boucle).
    var bf = box.querySelector('.gav-rep-form'); if (bf) bf.addEventListener('click', function () {
      A.majStatut(it.id, 'a_verifier').then(function () { it.statut = 'a_verifier'; A.ouvrirFormulaireFacture(host, it); }).catch(function () { A.ouvrirFormulaireFacture(host, it); });
    });
  };

  A.markApplique = function (host, it, f) {
    A.majStatut(it.id, 'applique').then(function () {
      toast('Mail marqué traité.' + (f && f.file_id ? '' : ''));
      A._after(host, it.id, 'applique');
    }).catch(function (e) { err('Impossible : ' + (e.message || e)); });
  };

  // Joindre le PDF d'origine à une facture EXISTANTE (sans doublon) puis marquer le mail traité.
  A.attachToFacture = function (host, it, f, btn) {
    if (!f || !(window.FP && FP.uploadScan && FP.persist && FP.persist.update)) { err('Enregistrement en ligne indisponible.'); return; }
    if (btn) btn.disabled = true;
    var busy = (FP.busy ? FP.busy('Récupération du PDF…') : null);
    var _fn = '';   // nom du fichier, capturé pour la MAJ locale après upload
    A._fetchPdfBlob(it).then(function (d) {
      if (busy && busy.update) busy.update('Enregistrement du document…');
      _fn = d.filename;
      var file = new File([d.bytes], d.filename, { type: d.mime });
      return FP.uploadScan(file, 'factures').then(function (url) {
        if (!url) throw new Error('dépôt du PDF échoué');
        return FP.persist.update('factures', f.id, { fileId: url, fileName: d.filename }).then(function (ok) { if (ok === false) throw new Error('la base a refusé l’enregistrement'); return url; });
      });
    }).then(function (url) {
      // MAJ LOCALE immédiate (FP_DATA) → le compteur « N facture(s) Ulys sans PDF » du panneau se
      // décrémente tout de suite, sans attendre un rechargement. Puis re-render du panneau Ulys si présent.
      try {
        var lf = (window.FP_DATA && FP_DATA.factures || []).find(function (x) { return String(x.id) === String(f.id); });
        if (lf) { lf.fileId = url; lf.fileName = _fn; }
      } catch (e) {}
      try { if (window.renderUlys) window.renderUlys(); else if (window.FP && FP.ulysRenderPanel) { var _el = document.getElementById('ulys-api-panel'); if (_el) FP.ulysRenderPanel(_el); } } catch (e) {}
      return A.majStatut(it.id, 'applique');
    }).then(function () {
      if (busy && busy.done) busy.done('✓ PDF joint à la facture.');
      toast('PDF joint à la facture et mail marqué traité.');
      A._after(host, it.id, 'applique');
    }).catch(function (e) {
      if (busy && busy.fail) busy.fail('Échec : ' + (e.message || e));
      if (btn) btn.disabled = false;
      err('Échec du rattachement : ' + (e.message || e) + ' — le mail reste à reprendre.');
    });
  };

  // Mise à jour locale après action (évite un rechargement complet).
  A._after = function (host, id, statut) {
    var it = (A._items || []).find(function (x) { return x.id === id; });
    if (it) it.statut = statut;
    A.paint(host);
    try { A.updateTabBadge(); } catch (e) {}
  };

  // ─── FENÊTRE « Corriger le type et le rattachement » (modale Parc Pilot, PC + mobile) ───────────────
  //  Remplace l'ancien prompt() navigateur. Choix du MODULE de destination, champs adaptés au module,
  //  et TYPE par PIÈCE (modifiable) + sélection. « Enregistrer et continuer » persiste le rattachement
  //  (domaine + action + dossier_ref + pièces typées), met à jour la catégorie/le bouton, puis ouvre le
  //  bon parcours métier prérempli. Fermeture Échap/clic fond via le garde global (role="dialog" + bouton ✕).
  A.DEST_MODULES = [
    { v: 'sinistre', label: '💥 Sinistres' }, { v: 'facture', label: '🧾 Factures' },
    { v: 'maintenance', label: '🔧 Entretien' }, { v: 'amende', label: '🅿️ Amendes' },
    { v: 'relevekm', label: '📏 Relevés km' }, { v: 'edl', label: '📋 États des lieux' }
  ];
  A.PIECE_TYPES = [
    { v: '', label: '— type —' }, { v: 'facture', label: 'Facture' }, { v: 'devis', label: 'Devis' },
    { v: 'expertise', label: 'Rapport d’expertise' },
    { v: 'prise_en_charge', label: 'Prise en charge' }, { v: 'constat', label: 'Constat' },
    { v: 'avis_amende', label: 'Avis d’amende' }, { v: 'carte_grise', label: 'Carte grise' },
    { v: 'assurance', label: 'Attestation assurance' }, { v: 'autre', label: 'Autre document' }
  ];
  A._actionPourDomaine = function (dom) {
    return { sinistre: 'sinistre_piece', facture: 'facture_saisir', maintenance: 'rdv_update' }[dom] || 'a_verifier';
  };
  // Référence « assureur » détectée dans l'objet (ex. « N°ABC 12345678 ») — pré-remplissage sinistre.
  A._refDetectee = function (it) {
    var m = String((it && it.objet) || '').match(/\b([A-Z]{2,4}\s?\d{6,})\b/i);
    return m ? m[1].replace(/\s+/g, ' ').trim() : '';
  };
  // Champs de destination adaptés au module choisi (HTML). Préremplis depuis la référence connue.
  A._destFieldsHtml = function (dom, ref, it) {
    ref = ref || {};
    var plaque = esc(ref.plaque || '');
    var inpPlaque = '<label class="gcr-f"><span>Véhicule (plaque)</span><input type="text" id="gcr-plaque" value="' + plaque + '" placeholder="ex. ZA-123-BC" autocomplete="off"></label>';
    if (dom === 'amende') {
      return '<label class="gcr-f"><span>N° d’avis</span><input type="text" id="gcr-avis" value="' + esc(ref.numeroAvis || '') + '" placeholder="ex. 1234567890" autocomplete="off"></label>' + inpPlaque;
    }
    if (dom === 'sinistre') {
      var refPre = ref.sinistreKey || A._refDetectee(it) || '';
      return '<label class="gcr-f"><span>Référence / dossier sinistre</span><input type="text" id="gcr-ref" value="' + esc(refPre) + '" placeholder="ex. ABC 12345678" autocomplete="off"></label>' + inpPlaque
        + '<div class="gcr-hint">Le dossier sera retrouvé par sa <b>référence assureur</b> ou par le <b>véhicule</b>. Si plusieurs dossiers correspondent, Parc Pilot te les proposera à l’ouverture.</div>';
    }
    // facture / maintenance / relevekm / edl → véhicule
    return inpPlaque;
  };
  A.openCorrect = function (host, id) {
    var it = (A._items || []).find(function (x) { return x.id === id; }); if (!it) return;
    var ref = it.dossier_ref || {};
    var curDom = it.domaine || 'inconnu';
    var pieces = Array.isArray(it.pieces) ? it.pieces : [];
    var cls = A.classerPieces(it);

    var ov = document.createElement('div');
    ov.className = 'gcr-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    var modOpts = A.DEST_MODULES.map(function (m) { return '<option value="' + m.v + '"' + (m.v === curDom ? ' selected' : '') + '>' + m.label + '</option>'; }).join('');
    var piecesHtml = pieces.length ? pieces.map(function (p, i) {
      var t = (p && p.type) || A.typeDePiece(p && p.filename) || '';
      var selDefault = (cls.factureIdx == null) ? (p && p.attachmentId) : (i === cls.factureIdx);
      var topts = (window.FP && FP.docTypes) ? FP.docTypes.optionsHtml(t) : A.PIECE_TYPES.map(function (o) { return '<option value="' + o.v + '"' + (o.v === t ? ' selected' : '') + '>' + esc(o.label) + '</option>'; }).join('');
      return '<div class="gcr-pc">'
        + '<label class="gcr-pc-chk"><input type="checkbox" class="gcr-pc-sel" data-i="' + i + '"' + (selDefault ? ' checked' : '') + (p && p.attachmentId ? '' : ' disabled') + '></label>'
        + '<div class="gcr-pc-main"><div class="gcr-pc-name">' + esc((p && p.filename) || ('pièce ' + (i + 1))) + '</div>'
        + '<select class="gcr-pc-type" data-i="' + i + '">' + topts + '</select></div>'
        + (p && p.attachmentId ? '<button type="button" class="gcr-pc-open" data-i="' + i + '">👁 Ouvrir</button>' : '<span class="gcr-pc-no">pas de PDF</span>')
        + '</div>';
    }).join('') : '<div class="gcr-hint">Aucune pièce jointe dans ce mail.</div>';

    ov.innerHTML = '<div class="gcr-box">'
      + '<div class="gcr-head"><div class="gcr-title">✎ Corriger le type et le rattachement</div>'
      + '<button type="button" class="gcr-x" aria-label="Fermer">✕</button></div>'
      + '<div class="gcr-body">'
      + '<div class="gcr-obj">' + escTxt(it.objet || '(sans objet)') + '</div>'
      + '<div class="gcr-cur">Proposition actuelle : <b>' + esc((DOMAINE_LABEL[curDom] || DOMAINE_LABEL.inconnu)) + '</b> · ' + esc(A.refSummary(ref)) + '</div>'
      + '<label class="gcr-f"><span>Module de destination</span><select id="gcr-module">' + modOpts + '</select></label>'
      + '<div id="gcr-dest">' + A._destFieldsHtml(curDom, ref, it) + '</div>'
      + '<div class="gcr-pc-t">Pièces jointes <span class="gcr-muted">— coche celles à importer et vérifie leur type</span></div>'
      + '<div class="gcr-pc-list">' + piecesHtml + '</div>'
      + '</div>'
      + '<div class="gcr-foot"><button type="button" class="btn btn-outline gcr-cancel">Annuler</button>'
      + '<button type="button" class="btn btn-dark gcr-save">Enregistrer et continuer →</button></div>'
      + '</div>';
    document.body.appendChild(ov);
    A._styleModalOnce();
    try { var mo = ov.querySelector('#gcr-module'); if (mo) mo.focus(); } catch (e) {}

    var close = function () { try { ov.remove(); } catch (e) {} };
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    ov.querySelector('.gcr-x').addEventListener('click', close);
    ov.querySelector('.gcr-cancel').addEventListener('click', close);
    // Changement de module → champs de destination adaptés (on garde la plaque/ref déjà saisie).
    var moduleSel = ov.querySelector('#gcr-module');
    moduleSel.addEventListener('change', function () {
      var cur = { plaque: (ov.querySelector('#gcr-plaque') || {}).value, numeroAvis: (ov.querySelector('#gcr-avis') || {}).value, sinistreKey: (ov.querySelector('#gcr-ref') || {}).value };
      ov.querySelector('#gcr-dest').innerHTML = A._destFieldsHtml(moduleSel.value, { plaque: cur.plaque || ref.plaque, numeroAvis: cur.numeroAvis || ref.numeroAvis, sinistreKey: cur.sinistreKey || ref.sinistreKey }, it);
    });
    ov.querySelectorAll('.gcr-pc-open').forEach(function (b) {
      b.addEventListener('click', function () { A.openPdf(it, Number(b.dataset.i) || 0); });
    });
    // Picker de type UNIFIÉ (menu groupé + recherche) sur chaque sélecteur de rubrique de la modale.
    if (window.FP && FP.docTypePicker) ov.querySelectorAll('.gcr-pc-type').forEach(function (s) { FP.docTypePicker(s); });
    ov.querySelector('.gcr-save').addEventListener('click', function () {
      var btn = this; btn.disabled = true;
      var dom = moduleSel.value;
      var plaqueRaw = (ov.querySelector('#gcr-plaque') || {}).value || '';
      var nref = {};
      if (plaqueRaw.trim()) nref.plaque = (window.FP && FP.normImmat) ? FP.normImmat(plaqueRaw) : plaqueRaw.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (dom === 'amende') { var av = (ov.querySelector('#gcr-avis') || {}).value || ''; if (av.trim()) nref.numeroAvis = av.replace(/\s/g, ''); }
      if (dom === 'sinistre') { var rf = (ov.querySelector('#gcr-ref') || {}).value || ''; if (rf.trim()) nref.sinistreKey = rf.trim(); }
      // Pièces : type choisi + sélection. 1re pièce cochée = pièce « à importer » du parcours métier.
      var newPieces = pieces.map(function (p, i) {
        var tsel = ov.querySelector('.gcr-pc-type[data-i="' + i + '"]');
        var csel = ov.querySelector('.gcr-pc-sel[data-i="' + i + '"]');
        return { filename: (p && p.filename) || null, attachmentId: (p && p.attachmentId) || null,
          type: (tsel && tsel.value) || (p && p.type) || null, selected: !!(csel && csel.checked) };
      });
      var firstSel = -1; for (var k = 0; k < newPieces.length; k++) { if (newPieces[k].selected && newPieces[k].attachmentId) { firstSel = k; break; } }
      if (firstSel >= 0) A._pieceSel[it.id] = firstSel;
      var action = A._actionPourDomaine(dom);
      A.majStatut(it.id, 'a_verifier', { domaine: dom, action: action, dossier_ref: nref, pieces: newPieces, motif_blocage: null })
        .then(function () {
          it.domaine = dom; it.action = action; it.dossier_ref = nref; it.pieces = newPieces; it.statut = 'a_verifier'; it.motif_blocage = null;
          close();
          toast('Rattachement enregistré — ouverture du parcours ' + (dom === 'maintenance' ? 'Entretien' : dom) + '…');
          A.paint(host);
          // Ouvre le bon parcours métier prérempli (sinistre/facture/amende/entretien) ; autres → dossier.
          try { A.action(host, it); } catch (e) {}
        })
        .catch(function (e) { btn.disabled = false; err('Enregistrement impossible : ' + (e.message || e)); });
    });
  };
  // Type suggéré d'une pièce côté client (repli quand le serveur n'a pas encore le champ `type`).
  A.typeDePiece = function (filename) {
    var n = A._norm(filename); if (!n) return '';
    if (/\bdevis\b|quote|chiffrage|estimation|proforma/.test(n)) return 'devis';
    if (/expertise|\bexpert\b|rapport.?expert|\bre?dr\b/.test(n)) return 'expertise';
    if (/prise en charge|\bpec\b|\bead\b|accord.*prise/.test(n)) return 'prise_en_charge';
    if (/\bconstat\b|amiable/.test(n)) return 'constat';
    if (/factur|invoice|\bfac\b/.test(n)) return 'facture';
    if (/carte ?grise|certificat.?immat/.test(n)) return 'carte_grise';
    if (/cession|cert.?cession/.test(n)) return 'code-cession';
    if (/avis|contravention|amende|antai|\bfps\b/.test(n)) return 'avis_amende';
    if (/attestation.?assur|carte ?verte/.test(n)) return 'assurance';
    return '';
  };
  A._styleModalOnce = function () {
    if (document.getElementById('gcr-style')) return;
    var s = document.createElement('style'); s.id = 'gcr-style';
    s.textContent = [
      '.gcr-ov{position:fixed;inset:0;z-index:2147483100;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px}',
      '.gcr-box{background:var(--fp-card,#fff);color:inherit;border-radius:16px;width:100%;max-width:560px;max-height:90vh;max-height:90dvh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 30px 80px -20px rgba(15,30,61,.5)}',
      'body.fp-dark .gcr-box{background:#0b1220}',
      '.gcr-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:15px 18px;border-bottom:1px solid var(--fp-border,#E2E8F0)}',
      '.gcr-title{font-weight:800;font-size:1rem}',
      '.gcr-x{border:none;background:var(--fp-bg,#F1F5F9);width:32px;height:32px;border-radius:50%;cursor:pointer;font-size:1rem;line-height:1;color:inherit;flex:0 0 auto}',
      '.gcr-body{padding:14px 18px;overflow:auto;display:flex;flex-direction:column;gap:12px}',
      '.gcr-obj{font-weight:700;font-size:.9rem;word-break:break-word}',
      '.gcr-cur{font-size:.8rem;color:var(--fp-muted,#64748B)}',
      '.gcr-f{display:flex;flex-direction:column;gap:5px}',
      '.gcr-f>span{font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.03em;color:var(--fp-muted,#64748B)}',
      '.gcr-f input,.gcr-f select,#gcr-module{border:1px solid var(--fp-border,#E2E8F0);border-radius:10px;padding:9px 11px;font-size:.9rem;background:#fff;color:inherit;width:100%;box-sizing:border-box}',
      'body.fp-dark .gcr-f input,body.fp-dark .gcr-f select,body.fp-dark #gcr-module{background:#0b1220;border-color:#243044}',
      '#gcr-dest{display:flex;flex-direction:column;gap:12px}',
      '.gcr-hint{font-size:.76rem;color:#92400E;background:#FEF3C7;border-radius:8px;padding:7px 10px}',
      'body.fp-dark .gcr-hint{background:#78350F;color:#FDE68A}',
      '.gcr-pc-t{font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.03em;color:var(--fp-muted,#64748B);margin-top:4px}',
      '.gcr-muted{font-weight:500;text-transform:none;letter-spacing:0}',
      '.gcr-pc-list{display:flex;flex-direction:column;gap:8px}',
      '.gcr-pc{display:flex;align-items:center;gap:10px;border:1px solid var(--fp-border,#E2E8F0);border-radius:10px;padding:8px 10px;background:var(--fp-bg,#F8FAFC)}',
      'body.fp-dark .gcr-pc{background:#0b1220;border-color:#243044}',
      '.gcr-pc-chk input{width:18px;height:18px;accent-color:var(--fp-primary,#2563EB)}',
      '.gcr-pc-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}',
      '.gcr-pc-name{font-size:.8rem;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.gcr-pc-type{border:1px solid var(--fp-border,#E2E8F0);border-radius:8px;padding:5px 8px;font-size:.78rem;background:#fff;color:inherit}',
      'body.fp-dark .gcr-pc-type{background:#0b1220;border-color:#243044}',
      '.gcr-pc-open{border:1px solid var(--fp-border,#E2E8F0);background:#fff;border-radius:8px;padding:5px 9px;cursor:pointer;font-size:.76rem;font-weight:600;color:inherit;flex:0 0 auto}',
      'body.fp-dark .gcr-pc-open{background:#0b1220;border-color:#243044}',
      '.gcr-pc-no{font-size:.72rem;color:var(--fp-muted,#64748B)}',
      '.gcr-foot{display:flex;justify-content:flex-end;gap:10px;padding:13px 18px;border-top:1px solid var(--fp-border,#E2E8F0)}',
      '@media(max-width:560px){.gcr-foot{flex-direction:column-reverse}.gcr-foot .btn{width:100%}}'
    ].join('\n');
    document.head.appendChild(s);
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = A;
  else if (typeof window !== 'undefined') window.FP_AVERIFIER = A;
})();
