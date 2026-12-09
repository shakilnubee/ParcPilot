// ============================================================================
//  Parc Pilot — Rappel « la veille » : construction PURE des motifs à rappeler.
// ============================================================================
//  SOURCE UNIQUE partagée par l'edge function `km-relance` (index.ts) ET son test
//  unitaire (tests/unit/rappel-veille.mjs) → ce qui est testé EST ce qui tourne.
//
//  Pour un véhicule, renvoie la liste (dédoublonnée) des MOTIFS dont l'échéance
//  tombe « demain » (Europe/Paris), à rappeler par e-mail au conducteur. On lit
//  TROIS sources d'un RDV RÉEL (jamais une estimation) :
//    (1) le CONTRÔLE TECHNIQUE          → colonne véhicule `prochain_ct`
//    (2) le RENDEZ-VOUS GARAGE unique   → settings.vehRdvGarage[vehId] = {date,motif}
//    (3) les TÂCHES DE GARAGE réelles   → settings.taches (type rdv / étiquette garage)
//
//  POURQUOI (3) — bug vécu (Johanna / GT-818-LC, 30/11/2026) : `vehRdvGarage` ne
//  garde qu'UN SEUL rdv par véhicule. Un véhicule qui avait déjà un rdv passé (ex.
//  « Pneus » fait le 24/11) gardait CETTE entrée, et sa VRAIE révision à venir
//  (tâche datée du 30/11, visible à l'écran) ne partait JAMAIS en rappel. On aligne
//  donc le rappel sur la MÊME source que l'affichage : les tâches.
//
//  GARDE-FOU (consigne permanente, cf. taches.html : « le rappel ne doit partir que
//  pour un VRAI RDV ») : on EXCLUT les tâches AUTO (`auto === true`) — leur échéance
//  est une ESTIMATION mouvante (révision estimée au km), pas un rendez-vous confirmé.
//  On n'enverra donc jamais « garage demain » sur une simple estimation.
// ============================================================================

export function normMotif(m) {
  return String(m || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
}

// veh  : objet véhicule (id, prochain_ct)
// data : réglages société (ignores, vehRdvGarage, taches)
// demain : date cible « YYYY-MM-DD » (Europe/Paris)
// → string[] de motifs (ordre : CT, rdv garage, tâches ; dédoublonné par motif normalisé)
export function buildRappelTargets(veh, data, demain) {
  const out = [];
  const seen = new Set();
  const push = (motif) => {
    const m = String(motif || "").trim() || "Rendez-vous garage";
    const k = normMotif(m);
    if (!k || seen.has(k)) return;        // même motif déjà prévu (ex. vehRdvGarage ET tâche « Révision ») → 1 seul mail
    seen.add(k);
    out.push(m);
  };
  if (!veh || !demain) return out;
  const d = data && typeof data === "object" ? data : {};
  const ignores = (d.ignores && typeof d.ignores === "object") ? d.ignores : {};
  if (ignores["veh:all:" + veh.id]) return out;   // véhicule mis en sourdine → aucun rappel

  // (1) Contrôle technique (colonne prochain_ct), sauf ignoré pour ce véhicule.
  //     ÉCHÉANCE DISTINCTE → garde son propre rappel (CT + rdv garage le même jour = 2 rappels, légitime).
  const ctYmd = String(veh.prochain_ct ?? "").trim().slice(0, 10);
  if (ctYmd && ctYmd === demain && !ignores["conf:ct:" + veh.id]) push("Contrôle technique");

  // (2)+(3) RENDEZ-VOUS GARAGE — UN SEUL rappel par véhicule et par JOUR.
  //   ⚠️ Correctif double envoi (09/12/2026, GY-719-JY) : le MÊME rdv peut être saisi à la fois comme
  //   `vehRdvGarage` ET comme tâche de garage datée du même jour, avec des libellés DIFFÉRENTS
  //   (« Maintenance » vs « Révision » → EN « Scheduled maintenance »). La dédup par texte de motif ne
  //   les rapprochait pas → 2 e-mails. On identifie désormais le rappel par (véhicule, date), pas par le
  //   motif : on ne retient qu'UN motif « garage » pour `demain` (priorité au rdv explicite vehRdvGarage,
  //   sinon la 1re tâche de garage réelle). Préserve le bug #14 (Johanna) : si vehRdvGarage est périmé
  //   (date ≠ demain), on retombe sur la tâche réelle.
  let garageMotif = null;
  const rdvMap = (d.vehRdvGarage && typeof d.vehRdvGarage === "object") ? d.vehRdvGarage : {};
  const rdv = rdvMap[veh.id];
  if (rdv && rdv.date && String(rdv.date).slice(0, 10) === demain && rdv.fait !== true) {
    garageMotif = String(rdv.motif || "").trim() || "Rendez-vous garage";
  }
  if (garageMotif == null) {
    const taches = Array.isArray(d.taches) ? d.taches : [];
    for (const t of taches) {
      if (!t || t.auto === true) continue;                                   // garde-fou : jamais sur une estimation
      if (String(t.vehiculeId) !== String(veh.id)) continue;                 // autre véhicule
      if (t.fait === true || t.statut === "done") continue;                  // rdv déjà honoré
      if (String(t.echeance || "").slice(0, 10) !== demain) continue;        // seulement « la veille »
      const estGarage = t.type === "rdv" || (Array.isArray(t.etiquettes) && t.etiquettes.includes("garage"));
      if (!estGarage) continue;                                              // uniquement un rendez-vous (pas une tâche admin)
      garageMotif = String(t.titre || t.motif || "").trim() || "Rendez-vous garage";
      break;                                                                 // un seul rappel garage par jour
    }
  }
  if (garageMotif != null) push(garageMotif);   // `push` dédoublonne aussi contre un motif CT identique

  return out;
}
