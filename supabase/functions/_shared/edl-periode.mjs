// À QUI est un état des lieux ? Règles communes à km-collect (ce que l'espace conducteur montre) et edl-sign (nom posé sur le PDF signé).
// La clé d'un conducteur est souvent son seul prénom : sans date de départ, elle ne distingue pas deux conducteurs qui se suivent.
// EN CAS DE DOUTE → false : l'espace conducteur n'affiche rien, le gestionnaire voit toujours tout dans l'application.
const jour = (x) => String(x || "").slice(0, 10);

// Rang d'une affectation : la plus récente d'abord ; « départ à confirmer » et en cours = donnée en dernier (même règle que FP.affectations.courante).
export const aConfirmer = (a) => !a.debut && !!(a.debutAConfirmer || (a.extra && typeof a.extra === "object" && a.extra.debutAConfirmer));
export function trierAffectations(rows) {
  const L = (rows || []).filter((a) => a && a.conducteur), ouvertes = L.filter((a) => !a.fin), rang = (a) => String(a.debut || (aConfirmer(a) && !a.fin ? "9999" : ""));
  const pick = (ouvertes.length ? ouvertes : L).slice().sort((a, b) => rang(b).localeCompare(rang(a)) || (Number(b.ordre || 0) - Number(a.ordre || 0)))[0] || null;
  return { pick, autres: L.filter((a) => a !== pick) };
}

// État des lieux SANS nom de conducteur, daté `date` : est-il sûrement à `cur` ? (autres = les autres affectations du véhicule)
export function edlCertain(date, sens, cur, autres) {
  const d = jour(date), resti = /resti|sort/i.test(String(sens || "")), A = (autres || []).map((a) => ({ debut: jour(a.debut), fin: jour(a.fin) }));
  if (!A.length) return true;
  if (!d) return false;
  const deb = jour(cur.debut), fin = jour(cur.fin);
  if (fin && !resti && (d > fin || (d === fin && d !== deb))) return false;
  if (!resti && A.some((a) => a.debut === d && a.fin === d)) return false;   // pris et rendu par un autre ce jour-là
  if (deb) return resti ? (d > deb || (d === deb && deb === fin)) : (d >= deb || !A.some((a) => !a.fin || d <= a.fin));
  if (A.some((a) => !a.fin)) return false;
  const dernier = A.map((a) => a.fin).sort().pop();
  return resti ? d > dernier : d >= dernier;
}

// État des lieux déposé AU NOM (clé) de `cur` : est-ce bien lui, et pas un autre conducteur de même clé ? homonymes = ses autres affectations de même clé.
// stampDebut = date de départ connue au moment du dépôt ; depose = jour du dépôt.
export function depotCertain(stampDebut, depose, cur, homonymes) {
  const s = jour(stampDebut), deb = jour(cur.debut), H = homonymes || [];
  if (s) return s === deb && !H.some((a) => jour(a.debut) === s);
  if (!H.length) return true;
  // Déposé quand le départ n'était pas connu : à lui seulement s'il l'a été après son départ et après le retour de l'autre.
  const d = jour(depose);
  return !!deb && !!d && d > deb && !H.some((a) => !a.fin || d <= jour(a.fin));
}
