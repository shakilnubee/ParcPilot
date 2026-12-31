// ============================================================================
//  Parc Pilot — COLLECTE MENSUELLE des relevés km : logique PURE (sans réseau)
//
//  Module partagé entre la fonction serveur (km-relance/index.ts, Deno) et le
//  test node (tests/unit/collecte-mensuelle.mjs), sur le modèle de rappel-veille.mjs.
//
//  ⚠️ MIROIR de `FP.kmCollecte.apercuCollecte` / `collecteStart` / `_jourCollecte`
//     (assets/js/app.js) : l'APERÇU client (dry-run) et l'ENVOI serveur DOIVENT
//     classer chaque véhicule EXACTEMENT pareil. Toute évolution d'une règle ici
//     doit être répercutée dans app.js (et inversement).
//
//  MODÈLE :
//    • La collecte est MENSUELLE : chaque mois, le jour `releveKmJourMois` (1-28),
//      TOUT véhicule suivi avec un conducteur joignable est sollicité — MÊME s'il
//      est « à jour » (la validité d'affichage `releveKmJours` ne dispense PAS).
//    • Une maj km par FACTURE ou un relevé SPONTANÉ avant la collecte NE compte PAS
//      comme réponse : seul un relevé REÇU (km_requests.used_at) pendant le cycle
//      en cours (used_at ≥ début de collecte) satisfait la collecte.
//    • Anti-doublon : au plus 2 envois par véhicule et par cycle = 1re demande +
//      1 relance (peu importe la source : auto, relance OU envoi manuel).
//    • Relance : si une demande est partie ce cycle sans réponse depuis ≥ J+relance,
//      on relance UNE fois. Le mois suivant, nouvelle collecte.
//    • ACTIVATION : la collecte ne tourne que si une date « active à partir du… »
//      (`releveKmDebut`) est posée — garde-fou contre un envoi massif par surprise.
// ============================================================================

// Jour du mois de la collecte (1-28 ; plafonné à 28 pour exister chaque mois).
// Repli : jour de `releveKmDebut`, sinon 1. Identique à FP.kmCollecte._jourCollecte.
export function jourCollecte(cfg) {
  cfg = cfg || {};
  let j = parseInt(cfg.releveKmJourMois, 10);
  if (!(Number.isFinite(j) && j >= 1)) {
    const deb = cfg.releveKmDebut ? Date.parse(String(cfg.releveKmDebut).slice(0, 10) + "T12:00:00Z") : NaN;
    if (!isNaN(deb)) j = new Date(deb).getUTCDate();
  }
  if (!(Number.isFinite(j) && j >= 1)) j = 1;
  return Math.min(28, Math.max(1, j));
}

// Début (ms, UTC) de la collecte EN COURS = occurrence la plus récente du jour-du-mois
// ≤ maintenant. Jamais avant `releveKmDebut`. Identique à FP.kmCollecte.collecteStart
// (côté serveur on raisonne en UTC ; l'écart de fuseau est sans effet sur un rythme mensuel).
export function collecteStart(cfg, nowMs) {
  cfg = cfg || {};
  const now = new Date(nowMs);
  const j = jourCollecte(cfg);
  let d = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), j, 0, 0, 0, 0);
  if (d > nowMs) d = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, j, 0, 0, 0, 0);
  if (cfg.releveKmDebut) {
    const deb = Date.parse(String(cfg.releveKmDebut).slice(0, 10) + "T00:00:00Z");
    if (!isNaN(deb) && d < deb) return deb;
  }
  return d;
}

// La collecte mensuelle est-elle ACTIVÉE pour cette config ? (date d'activation posée)
export function collecteActive(cfg) {
  return !!String((cfg && cfg.releveKmDebut) || "").trim();
}

// DÉCISION pour UN véhicule, sur le cycle en cours. `reqsForVeh` = ses lignes km_requests
// (sent_at, used_at, km_recu, source). Renvoie { action, reason, days } :
//   action 'demande'  → envoyer la 1re demande ;
//   action 'relance'  → envoyer la relance (J+relance dépassé, 1 seule par cycle) ;
//   action 'skip'     → ne rien faire (reason = recu / attente / relance-deja-envoyee).
export function decideCollecteAction(opts) {
  const reqs = Array.isArray(opts.reqsForVeh) ? opts.reqsForVeh : [];
  const start = opts.collecteStartMs;
  const now = opts.nowMs;
  const relanceJours = Math.max(1, Number(opts.relanceJours) || 7);
  const ts = (v) => { const t = new Date(v).getTime(); return isNaN(t) ? 0 : t; };

  // Réponse REÇUE ce cycle (relevé mail/QR/manuel avec km) → collecte satisfaite.
  // ⚠️ On ne regarde QUE km_requests.used_at (jamais kmMajDates) : une maj facture ne satisfait pas.
  const responded = reqs.some((r) => r.used_at && r.km_recu != null && ts(r.used_at) >= start);
  if (responded) return { action: "skip", reason: "recu", days: 0 };

  // Envois faits ce cycle (toutes sources).
  const sentThis = reqs.filter((r) => r.sent_at && ts(r.sent_at) >= start);
  if (!sentThis.length) return { action: "demande", reason: "1re-demande", days: 0 };

  // Au plus 1 demande + 1 relance par cycle (quelle que soit la source de l'envoi).
  if (sentThis.length >= 2) return { action: "skip", reason: "relance-deja-envoyee", days: 0 };

  const lastSent = sentThis.reduce((m, r) => Math.max(m, ts(r.sent_at)), 0);
  const days = Math.floor((now - lastSent) / 86400000);
  if (days >= relanceJours) return { action: "relance", reason: "relance", days };
  return { action: "skip", reason: "attente", days };
}

// À qui va la RELANCE : à la personne qui a reçu la demande, sauf si le véhicule a changé de conducteur depuis (l'ancien ne doit pas
// recevoir un nouveau lien vers un véhicule qu'il n'a plus). `memePersonne(a, b)` compare deux noms.
// → { chauffeur, email } ; email vide = à retrouver dans la fiche du conducteur.
export function destinataireRelance(demande, chauffeurActuel, memePersonne) {
  const actuel = String(chauffeurActuel || "").trim(), avant = String((demande && demande.chauffeur) || "").trim();
  const change = !!avant && (!actuel || actuel === "—" || !memePersonne(avant, actuel));
  if (change) return { chauffeur: actuel === "—" ? "" : actuel, email: "" };
  return { chauffeur: avant || actuel, email: String((demande && demande.email) || "") };
}
