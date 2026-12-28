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

const mots = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
const dans = (a, b) => a.every((x) => b.includes(x));
// Les affectations des AUTRES : la même personne revenue n'en est pas une. Prénom et nom identiques exigés : deux « Alex » peuvent être deux personnes.
const desAutres = (cur, autres) => { const C = mots(cur && cur.conducteur); return (autres || []).filter((a) => { const M = mots(a.conducteur); return C.length < 2 || M.length !== C.length || !dans(C, M); }); };

// État des lieux SANS nom de conducteur, daté `date` : est-il sûrement à `cur` ? (autres = les autres affectations du véhicule)
// Plus prudent que FP.edlHisto.periodeDe (assets/js/app.js) : une restitution peut être celle, tardive, d'un conducteur d'avant → montrée seulement
// le jour où `cur` a rendu le véhicule, ou si personne d'autre ne l'a eu.
export function edlCertain(date, sens, cur, autres) {
  const d = jour(date), resti = /resti|sort/i.test(String(sens || "")), A = desAutres(cur, autres).map((a) => ({ debut: jour(a.debut), fin: jour(a.fin) }));
  if (!A.length) return true;
  if (!d) return false;
  const deb = jour(cur.debut), fin = jour(cur.fin);
  if (fin && !resti && (d > fin || (d === fin && d !== deb))) return false;
  if (!resti && A.some((a) => a.debut === d && a.fin === d)) return false;   // pris et rendu par un autre ce jour-là
  if (resti) return !!fin && d === fin && !A.some((a) => a.fin === d);
  if (deb) return (d >= deb || !A.some((a) => !a.fin || d <= a.fin));
  if (A.some((a) => !a.fin)) return false;
  const dernier = A.map((a) => a.fin).sort().pop();
  return d >= dernier;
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

// État des lieux AU NOM de quelqu'un (nom écrit dessus : edl_signatures.employe, documents.meta.nom) : est-il à `cur` ? Au nom d'un autre : jamais,
// même si la date tombe dans sa période. Un prénom seul suffit s'il ne correspond à aucun autre
// conducteur de ce véhicule ; sinon, ou si la fiche en dit moins que le document, la date doit le confirmer.
export function edlPour(nom, date, sens, cur, autres) {
  const N = mots(nom), C = mots(cur && cur.conducteur);
  if (!cur || !N.length || !C.length) return !!cur && edlCertain(date, sens, cur, autres);
  if (!dans(N, C) && !dans(C, N)) return false;
  const lui = N.length <= C.length && !desAutres(cur, autres).some((a) => { const m = mots(a.conducteur); return m.length && (dans(N, m) || dans(m, N)); });
  return lui || edlCertain(date, sens, cur, autres);
}
