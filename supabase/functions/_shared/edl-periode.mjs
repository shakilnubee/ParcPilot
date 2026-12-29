// À QUI est un état des lieux ? Règles communes à km-collect (ce que l'espace conducteur montre) et edl-sign (nom posé sur le PDF signé).
// La clé d'un conducteur est souvent son seul prénom : sans date de départ, elle ne distingue pas deux conducteurs qui se suivent.
// EN CAS DE DOUTE → false : l'espace conducteur n'affiche rien, le gestionnaire voit toujours tout dans l'application.
const jour = (x) => String(x || "").slice(0, 10);

// Rang d'une affectation : la plus récente d'abord ; « départ à confirmer » et en cours = donnée en dernier (même règle que FP.affectations.courante).
export const aConfirmer = (a) => !a.debut && !!(a.debutAConfirmer || (a.extra && typeof a.extra === "object" && a.extra.debutAConfirmer));
// ── COMPARER DEUX NOMS (listes de mots). ⚠️ Mêmes règles, mot pour mot, que FP.affectations._memesMots / _sansParticule / _compatibles (assets/js/app.js).
const mots = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
const dans = (a, b) => a.every((x) => b.includes(x));
const memesMots = (a, b) => a.length > 0 && (a.join("") === b.join("") || (a.length === b.length && dans(a, b) && dans(b, a)));
const PARTICULES = ["de", "du", "des", "da", "do", "dos", "di", "del", "la", "le", "van", "von", "der", "den", "el", "al", "ben"];
const sansParticule = (m) => m.filter((x, i) => i === 0 || i === m.length - 1 || !PARTICULES.includes(x));
// Le même nom, ou l'un est l'abrégé de l'autre (début exact du nom long, initiale, particule oubliée). « Marie DUBOIS » et « Marie Claire DUBOIS » : deux personnes.
export function compatibles(a, b) {
  if (memesMots(a, b)) return true;
  const A = sansParticule(a), B = sansParticule(b); if (!A.length || !B.length) return false;
  const debut = (x, y) => x.every((m, i) => m === y[i]); if (debut(a, b) || debut(b, a) || debut(A, B) || debut(B, A)) return true;
  return memesMots(A, B) || (A.length === B.length && A[0] === B[0] && A.every((x, i) => x === B[i] || (x.length === 1 && B[i].startsWith(x)) || (B[i].length === 1 && x.startsWith(B[i]))));
}
// Deux noms compatibles sans être les mêmes : un AUTRE conducteur (fiches = tous les noms de la société) peut-il porter le plus court ? Alors on ne sait pas.
// Une fiche sans nom de famille (« Melchior ») que personne d'autre ne peut porter est la sienne, pas celle d'un autre. fiches = null : liste non lue → doute.
const douteux = (a, b, fiches) => { const [court, long] = a.length <= b.length ? [a, b] : [b, a]; return !memesMots(a, b) && (fiches === null || (fiches || []).some((f) => compatibles(f, court) && !memesMots(f, long) && !(f.sansNom && !fiches.some((g) => g !== f && compatibles(g, f))))); };

// Champ rangé dans `extra` (table) ou directement sur la période (ancienne copie des réglages).
const champ = (a, k) => (a ? (a[k] ?? (a.extra && typeof a.extra === "object" ? a.extra[k] : undefined)) : undefined);
// Noms qu'il portait avant une correction de sa fiche (« c'est la même personne ») : { de, noms }, posés par FP.affectations.rename. Ils ne valent que
// pour le nom `de` : si la période est passée à quelqu'un d'autre, ils ne comptent plus. ⚠️ Jamais un nom tiré de la clé de fiche : une fiche peut
// avoir été réutilisée pour une autre personne.
const anciens = (a) => { const x = champ(a, "anciensNoms"); return x && Array.isArray(x.noms) && memesMots(mots(x.de), mots(a.conducteur)) ? x.noms.map(mots).filter((m) => m.length) : []; };
// Clés d'estampille (nom normalisé, meta.periode.conducteurKey) sous lesquelles ses dépôts ont pu être enregistrés.
export const clesDe = (a) => [mots(a && a.conducteur), ...anciens(a)].map((m) => m.join("")).filter(Boolean);
// La MÊME personne ? La clé de fiche tranche si les deux périodes en ont une. Sinon prénom ET nom identiques (deux « Alex » peuvent être deux
// personnes), ou exactement la même période (même nom, mêmes dates : la ligne est en double, deux personnes n'ont pas le véhicule en même temps).
// Jamais par un ancien nom : une correction renomme toutes ses périodes, celle qui le porte encore est à un autre.
function memePersonne(a, b) {
  const ka = champ(a, "conducteurKey"), kb = champ(b, "conducteurKey"); if (ka && kb) return String(ka) === String(kb);
  const A = mots(a && a.conducteur);
  return memesMots(A, mots(b && b.conducteur)) && (A.length > 1 || (!!jour(a.debut) && jour(a.debut) === jour(b.debut) && jour(a.fin) === jour(b.fin)));
}
// Les affectations des AUTRES : la même personne revenue, ou sa période en double, n'en est pas une.
const desAutres = (cur, autres) => (autres || []).filter((a) => !cur || !memePersonne(cur, a));

// L'affectation en cours (même choix que FP.affectations.courante, prouvé par tirage au sort : tests/unit/audit-28-12-s.mjs).
// Plusieurs restées ouvertes : d'abord celle au nom du conducteur du véhicule (`chauffeur`) ; « à confirmer » alors que la même personne a une période
// datée, et personne d'autre depuis : la datée.
// `doute` : le véhicule est au nom de quelqu'un d'autre, ou deux personnes peuvent porter ce nom → l'espace conducteur ne montre rien.
export function trierAffectations(rows, chauffeur, fiches) {
  const L = (rows || []).filter((a) => a && a.conducteur), ouvertes = L.filter((a) => !a.fin), rang = (a) => String(a.debut || (aConfirmer(a) && !a.fin ? "9999" : ""));
  const premiere = (l) => l.slice().sort((a, b) => rang(b).localeCompare(rang(a)) || (Number(b.ordre || 0) - Number(a.ordre || 0)) || L.indexOf(b) - L.indexOf(a))[0] || null;
  const N = mots(chauffeur), D = ouvertes.length ? ouvertes : L, par = (f) => D.filter((a) => f(N, mots(a.conducteur))), exact = par(memesMots), lui = exact.length ? exact : par(compatibles);
  let pick = premiere(ouvertes.length > 1 && lui.length ? lui : D);
  if (pick && ouvertes.length > 1 && !pick.debut && aConfirmer(pick)) {
    const p = pick, tiers = L.filter((q) => !memePersonne(q, p)), datees = ouvertes.filter((a) => a.debut && memePersonne(a, p) && !tiers.some((q) => jour(q.debut) > jour(a.debut) || jour(q.fin) > jour(a.debut)));
    pick = premiere(datees) || pick;
  }
  const P = mots(pick && pick.conducteur), autre = (a) => a !== pick && !memePersonne(a, pick) && compatibles(N, mots(a.conducteur));
  const doute = !!pick && N.length > 0 && (!lui.includes(pick) || (ouvertes.length > 1 && lui.some(autre)) || (!memesMots(N, P) && L.some(autre)) || douteux(N, P, fiches));
  return { pick, autres: L.filter((a) => a !== pick), doute };
}
// Affectation en cours d'un véhicule d'après ses lignes, le nom de son conducteur et les fiches de la société. Illisible (panne) → doute.
export async function affectationEnCours(db, rows, vehiculeId, societe) {
  let chauffeur = "", lu = true, fiches = null;
  try {
    const { data: C, error: e } = await db.from("conducteurs").select("prenom,nom,name").eq("societe", societe); 
    if (!e && (C || []).length < 1000) fiches = (C || []).map((c) => Object.assign([...new Set(mots((c.prenom || c.name || "") + " " + (c.nom || "")))], { sansNom: !mots(c.nom).length }));   // 1 000 = la base a pu couper la liste
    const { data, error } = await db.from("vehicules").select("chauffeur").eq("id", vehiculeId).eq("societe", societe).maybeSingle(); lu = !error; chauffeur = String((data && data.chauffeur) || "");
  } catch { lu = false; }
  const r = trierAffectations(rows, chauffeur, fiches);
  return { ...r, fiches, doute: r.doute || !lu };
}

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
  const s = jour(stampDebut), deb = jour(cur.debut), H = desAutres(cur, homonymes);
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
  const N = mots(nom), C = mots(cur && cur.conducteur), avant = anciens(cur);
  if (!cur || !N.length || !C.length) return !!cur && edlCertain(date, sens, cur, autres);
  const ancien = avant.some((m) => N.length <= m.length && compatibles(N, m));      // ancien nom de sa fiche
  if ((!compatibles(N, C) || douteux(N, C, cur.fiches)) && !ancien) return false;
  const lui = (N.length <= C.length || ancien) && !desAutres(cur, autres).some((a) => [mots(a.conducteur), ...anciens(a)].some((m) => m.length && (dans(N, m) || dans(m, N))));
  return lui || edlCertain(date, sens, cur, autres);
}
