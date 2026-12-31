/* ============================================================
   BARÈME TARIFAIRE — SOURCE UNIQUE (JIS)
   Lu par : bareme.html (édition), devis.html + contrat.html (générateurs), prix.html (calculateur).
   localStorage (clé 'pp_bareme') = simple cache rapide ; la SOURCE partagée est Supabase
   (app_settings id='bareme') → modifiable sur le site, SYNCHRONISÉ sur tous les appareils.
   Modèle : GESTION DÉLÉGUÉE (logiciel Parc Pilot inclus). Minimum mensuel + tranches dégressives.
   ============================================================ */
(function () {
  var KEY = 'pp_bareme';
  // Ce fichier est PUBLIC : il ne contient que la grille déjà affichée sur prix.html. Tout le reste (logiciel seul, mise en service, taux
  // horaire, suppléments) vit UNIQUEMENT dans la base, ligne « bareme », lisible par le CEO. Ne jamais réécrire ces montants ici.
  // Tranches (au véhicule / mois) : 1-9 = minimum ; 10-24 = r1 ; 25-49 = r2 ; 50-79 = r3 ; 80+ = sur devis.
  var DEFAULTS = {
    refVeh: 65,        // € / véhicule / mois — tarif de référence (gestion déléguée, logiciel inclus)
    minMensuel: 590,   // facturation MINIMUM / mois (1 à 9 véhicules)
    r1: 65, r2: 60, r3: 54,   // € / véhicule / mois — 10 à 24, 25 à 49, 50 à 79 véhicules
    surDevisMin: 80,   // à partir de ce nombre de véhicules → « sur devis » (analyse de la flotte)
    supplements: []    // prestations ponctuelles { key, label, prix, unite } — unite : heure | vehicule | intervention | dossier | forfait
  };
  var PRIVES = ['mes', 'tauxHoraire', 'appMin', 'appVeh', 'misePlace'];   // null tant que la base n'a pas répondu
  var etat = 'chargement';                                                // puis 'ok', 'absent' (jamais enregistré) ou 'erreur'
  var NUMKEYS = ['refVeh', 'minMensuel', 'r1', 'r2', 'r3', 'surDevisMin', 'mes', 'mesMin', 'mesMax', 'tauxHoraire', 'appMin', 'appVeh', 'misePlace'];
  var UNITES = ['heure', 'vehicule', 'intervention', 'dossier', 'forfait'];
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, d) { v = Number(v); return (isFinite(v) && v >= 0) ? v : d; }
  function cleanSupps(arr) {
    if (!Array.isArray(arr)) return [];
    var out = [];
    arr.forEach(function (s, i) {
      if (!s || typeof s !== 'object') return;
      var label = String(s.label == null ? '' : s.label).trim();
      if (!label) return;
      var unite = (UNITES.indexOf(s.unite) !== -1) ? s.unite : 'forfait';
      out.push({ key: String(s.key || ('opt' + i)).trim() || ('opt' + i), label: label, prix: num(s.prix, 0), unite: unite });
    });
    return out;
  }
  function get() {
    var b = clone(DEFAULTS); PRIVES.forEach(function (k) { b[k] = null; });
    try {
      var s = JSON.parse(localStorage.getItem(KEY)) || {};
      NUMKEYS.forEach(function (k) { if (s[k] != null) b[k] = num(s[k], b[k]); });
      if (s.supplements != null) b.supplements = cleanSupps(s.supplements);
    } catch (e) {}
    return b;
  }
  // fini(message d'erreur, ou null si la base a bien enregistré). Un champ laissé vide garde sa valeur ; barème pas encore lu = on n'écrase rien.
  function save(obj, fini) {
    fini = fini || function () {};
    var b = get(); if (etat !== 'ok' && etat !== 'absent') { fini('Ton barème n\'est pas encore chargé : recharge la page avant d\'enregistrer.'); return b; }
    NUMKEYS.forEach(function (k) { if (obj && obj[k] != null) b[k] = num(obj[k], b[k]); });
    if (obj && obj.supplements != null) b.supplements = cleanSupps(obj.supplements);
    pushRemote(b, function (err) { if (!err) { try { localStorage.setItem(KEY, JSON.stringify(b)); } catch (e) {} etat = 'ok'; alerte(); } fini(err); });
    return b;
  }
  // Remet la grille publique d'origine dans le formulaire, sans rien enregistrer ni toucher aux montants privés.
  function reset() { var b = get(); Object.keys(DEFAULTS).forEach(function (k) { if (k !== 'supplements') b[k] = DEFAULTS[k]; }); return b; }

  // ===== Synchro TOUS APPAREILS (Supabase app_settings, id='bareme') =====
  var SB_URL = 'https://tzjuptlzoywjeigmyfuj.supabase.co';
  var SB_KEY = 'sb_publishable_KC3TZ1zda-ja-0wkyjHUlg_aKohD6tq';
  function sb() {
    try {
      if (window.__ppSB) return window.__ppSB;
      if (window.supabase && window.supabase.createClient) { window.__ppSB = window.supabase.createClient(SB_URL, SB_KEY); return window.__ppSB; }
    } catch (e) {}
    return null;
  }
  function clean(obj) {
    var b = {};
    NUMKEYS.forEach(function (k) { if (obj && obj[k] != null) b[k] = num(obj[k], DEFAULTS[k]); });
    b.supplements = cleanSupps(obj && obj.supplements);
    return b;
  }
  function pushRemote(b, fini) {
    var c = sb(), ko = function (e) { try { console.warn('[bareme] enregistrement refusé', e); } catch (_) {} fini('Barème non enregistré : la base ne répond pas ou a refusé. Réessaie.'); };
    if (!c) return ko('pas de connexion');
    c.from('app_settings').upsert({ id: 'bareme', data: clean(b) }).then(function (r) { if (r && r.error) ko(r.error); else fini(null); }, ko);
  }
  function pull() {
    var c = sb(), poser = function (e) { etat = e; alerte(); try { window.dispatchEvent(new Event('pp:bareme-etat')); } catch (_) {} };
    if (!c) { poser('erreur'); return Promise.resolve(null); }
    return c.from('app_settings').select('data').eq('id', 'bareme').maybeSingle().then(function (r) {
      if (r && r.error) { poser('erreur'); return null; }
      if (!(r && r.data && r.data.data)) { poser('absent'); return null; }
      try { localStorage.setItem(KEY, JSON.stringify(clean(r.data.data))); } catch (e) {}
      poser('ok'); try { window.dispatchEvent(new Event('pp:bareme-ready')); } catch (e) {} return r.data.data;
    }, function () { poser('erreur'); return null; });
  }
  // Montants manquants : dit à l'écran (jamais un devis ou un contrat à 0 € sans explication). Ne s'imprime pas.
  // Devis et contrat : tant qu'un montant manque, le document est masqué et rien ne peut sortir (un prix absent s'y lirait « 0 € » ou « offerte »).
  function bloquer(manque) {
    var doc = document.getElementById('doc'), m = document.getElementById('pp-doc-attente'); if (!doc) return;
    doc.style.display = manque ? 'none' : '';
    ['#btn-dl', '.btn-print', '#btn-contrat', '#btn-mail'].forEach(function (q) { var x = document.querySelector(q); if (x) { x.disabled = manque; x.style.opacity = manque ? '.45' : ''; x.style.cursor = manque ? 'not-allowed' : ''; } });
    if (!manque) { if (m) m.remove(); return; }
    if (!m) { m = document.createElement('div'); m.id = 'pp-doc-attente'; m.style.cssText = 'background:#fff;border:1px dashed #CBD5E1;border-radius:14px;padding:2.5rem 1.25rem;text-align:center;color:#475569;font-size:.95rem;line-height:1.6'; doc.parentNode.insertBefore(m, doc); }
    m.innerHTML = etat === 'chargement' ? 'Chargement de tes tarifs…' : '<b style="color:#0F172A">Document indisponible : des tarifs manquent.</b><br>' + (etat === 'absent' || etat === 'ok' ? 'Complète et enregistre <a href="bareme.html" style="color:#C2410C;font-weight:700;text-decoration:underline">Mon barème</a>, puis reviens ici.' : 'Recharge la page.');
  }
  function alerte() {
    var b = get(), vide = PRIVES.some(function (k) { return b[k] == null; }), manque = etat !== 'chargement' && vide, d = document.getElementById('pp-bareme-alerte');
    bloquer(vide);
    if (!manque) { if (d) d.remove(); return; }
    if (!d) {
      d = document.createElement('div'); d.id = 'pp-bareme-alerte'; d.setAttribute('role', 'alert');
      d.style.cssText = 'position:sticky;top:0;z-index:50;background:#FEF3C7;color:#92400E;border-bottom:1px solid #F59E0B;padding:.7rem 1rem;font-weight:600;font-size:.9rem;text-align:center';
      var st = document.createElement('style'); st.textContent = '@media print{#pp-bareme-alerte{display:none!important}}'; document.head.appendChild(st);
      document.body.insertBefore(d, document.body.firstChild);
    }
    d.textContent = (etat === 'absent' || etat === 'ok') ? 'Certains tarifs ne sont pas encore enregistrés : complète « Mon barème », puis enregistre.' : 'Ton barème n\'a pas pu être chargé : des montants manquent. Recharge la page avant d\'envoyer un document.';
  }
  // À partir de quel nombre de véhicules on passe « sur devis » (analyse de la flotte).
  function surDevis(nb, b) { b = b || get(); return Math.max(1, nb || 1) >= (b.surDevisMin || 80); }
  // Tarif au véhicule pour un nombre donné (null = forfait minimum ≤9, ou « sur devis » ≥ seuil).
  function tarifVeh(nb, b) {
    b = b || get(); nb = Math.max(1, nb || 1);
    if (nb <= 9) return null;
    if (surDevis(nb, b)) return null;
    if (nb <= 24) return b.r1;
    if (nb <= 49) return b.r2;
    return b.r3; // 50 → (seuil-1)
  }
  // Montant mensuel total (minimum garanti). null = « sur devis ».
  function tarifMensuel(nb, b) {
    b = b || get(); nb = Math.max(1, nb || 1);
    if (surDevis(nb, b)) return null;
    var pv = tarifVeh(nb, b);
    return (pv == null) ? b.minMensuel : Math.max(b.minMensuel, pv * nb);
  }
  // ===== FORMULE « LOGICIEL SEUL » =====
  // Tarif au véhicule (app seule) : null = forfait (≤ 25 véh) ou « sur devis » (≥ seuil).
  function tarifAppVeh(nb, b) {
    b = b || get(); nb = Math.max(1, nb || 1);
    if (nb <= 25) return null;      // forfait minimum
    if (surDevis(nb, b)) return null;
    return b.appVeh;
  }
  // Montant mensuel total (app seule, minimum garanti). null = « sur devis » (≥ seuil).
  function tarifAppMensuel(nb, b) {
    b = b || get(); nb = Math.max(1, nb || 1);
    if (surDevis(nb, b) || b.appMin == null) return null;
    return nb <= 25 ? b.appMin : Math.max(b.appMin, b.appVeh * nb);
  }
  // Libellé court d'une unité de supplément.
  function uniteLabel(u) {
    return ({ heure: '/ heure', vehicule: 'par véhicule', intervention: 'par intervention', dossier: 'par dossier', forfait: 'forfait' })[u] || '';
  }
  // ===== PROPOSITION COMMERCIALE : le SEUL calcul des montants (devis, contrat, e-mail au client, facturation) =====
  // mensuel null = redevance « sur devis ». La remise porte sur la redevance de la période et la mise en service,
  // JAMAIS sur les prestations ponctuelles ; elle ne vaut que la 1re année (ensuite : mensuel × 12, sans remise).
  function cents(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function proposition(p) {
    var mois = p.mois || 12, pct = Math.min(100, Math.max(0, Number(p.remisePct) || 0)), options = p.options || [];
    var assiette = cents((Number(p.mensuel) || 0) * mois + (Number(p.mes) || 0));
    var remise = cents(assiette * pct / 100), ponctuel = cents(options.reduce(function (s, o) { return s + (Number(o.total) || 0); }, 0));
    return { mensuel: p.mensuel == null ? null : cents(p.mensuel), annuel: p.mensuel == null ? null : cents(p.mensuel * 12), mes: cents(p.mes), mois: mois,
      options: options, ponctuel: ponctuel, remisePct: pct, assiette: assiette, remise: remise, sousTotal: cents(assiette + ponctuel), total: cents(assiette - remise + ponctuel) };
  }
  window.PP_BAREME = {
    KEY: KEY, defaults: function () { return clone(DEFAULTS); }, get: get, save: save, reset: reset,
    tarifVeh: tarifVeh, tarifMensuel: tarifMensuel, surDevis: surDevis, uniteLabel: uniteLabel, pull: pull,
    tarifAppVeh: tarifAppVeh, tarifAppMensuel: tarifAppMensuel, proposition: proposition, etat: function () { return etat; }
  };
  alerte();
  try { pull(); } catch (e) {}
})();
