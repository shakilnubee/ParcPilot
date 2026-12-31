// À QUI est un état des lieux ? Règles communes à km-collect (ce que l'espace conducteur montre) et edl-sign (nom posé sur le PDF signé).
// La clé d'un conducteur est souvent son seul prénom : sans date de départ, elle ne distingue pas deux conducteurs qui se suivent.
// EN CAS DE DOUTE → false : l'espace conducteur n'affiche rien, le gestionnaire voit toujours tout dans l'application.
import { cleSeule } from "./triage.mjs";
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
// Fiches conducteurs → leurs noms (listes de mots).
const fichesDe = (C) => (C || []).map((c) => Object.assign([...new Set(mots((c.prenom || c.name || "") + " " + (c.nom || "")))], { sansNom: !mots(c.nom).length }));
// Nom du conducteur inscrit sur le véhicule + fiches de la société. lu = false : véhicule illisible (panne).
async function conducteurEtFiches(db, vehiculeId, societe) {
  let chauffeur = "", lu = true, fiches = null;
  try {
    const { data: C, error: e } = await db.from("conducteurs").select("prenom,nom,name").eq("societe", societe);
    if (!e && (C || []).length < 1000) fiches = fichesDe(C);   // 1 000 = la base a pu couper la liste
    const { data, error } = await db.from("vehicules").select("chauffeur").eq("id", vehiculeId).eq("societe", societe).maybeSingle(); lu = !error; chauffeur = String((data && data.chauffeur) || "");
  } catch { lu = false; }
  return { chauffeur, lu, fiches };
}
// Affectation en cours d'un véhicule d'après ses lignes, le nom de son conducteur et les fiches de la société. Illisible (panne) → doute.
export async function affectationEnCours(db, rows, vehiculeId, societe) {
  const { chauffeur, lu, fiches } = await conducteurEtFiches(db, vehiculeId, societe);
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

// ── ESPACE CONDUCTEUR (QR du véhicule, et les liens envoyés, qui sont les mêmes) : il montre le conducteur EN PLACE, rien de celui d'avant. ──
export const jourParis = (d) => { const t = new Date(d); return isNaN(t.getTime()) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(t); };
const couvre = (a, j) => (!jour(a.debut) || jour(a.debut) <= j) && (!a.fin || jour(a.fin) >= j);
// Toutes les affectations d'un véhicule (sinon l'ancienne copie des réglages). Une lecture en panne lève une erreur : jamais « personne d'autre » à tort.
const PANNE = "Service momentanément indisponible. Réessaie dans un instant.";
export async function lireAffectations(db, vehiculeId, societe) {
  const lire = async (q) => { const { data, error } = await q; if (error) throw new Error(PANNE); return data; };
  const rows = await lire(db.from("vehicle_assignments").select("conducteur,debut,fin,ordre,extra").eq("societe", societe).eq("veh_id", vehiculeId).is("deleted_at", null));
  if ((rows || []).length) return rows;
  const r = await lire(db.from("app_settings").select("data").eq("id", societe).maybeSingle()), A = ((r && r.data) || {}).affectations;
  return (A && Array.isArray(A[vehiculeId]) && A[vehiculeId]) || [];
}
// `nom` (conducteur affiché) a-t-il rendu le véhicule avant aujourd'hui (`j`) ? inscrit = son nom est resté sur le véhicule : il n'est alors
// « parti » que si quelqu'un d'autre l'a eu depuis. Parti → plus rien de personnel à son sujet.
export function estParti(rows, nom, inscrit, j) {
  const L = (rows || []).filter((a) => a && a.conducteur), N = mots(nom), S = L.filter((a) => compatibles(N, mots(a.conducteur)) || anciens(a).some((m) => compatibles(N, m)));
  if (!S.length || S.some((a) => !a.fin || jour(a.fin) >= j)) return false;
  const rendu = S.map((a) => jour(a.fin)).sort().pop();
  return !inscrit || L.some((a) => !S.includes(a) && jour(a.debut) <= j && (!a.fin || jour(a.fin) > rendu));
}
// Jour écrit par le conducteur : « 2026-03-01 » ou « 01/03/2026 à 10:00 ». Autre chose → "".
const jourSaisi = (x) => { const s = String(x || ""), f = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); return f ? f[3] + "-" + f[2] + "-" + f[1] : /^\d{4}-\d{2}-\d{2}/.test(s) ? jour(s) : ""; };
// Un signalement du véhicule est-il de SA période ? Le jour du passage : on ne sait pas lequel des deux l'a envoyé. incident = date de l'événement
// déclaré : un fait d'avant, déclaré en retard par le conducteur précédent, n'est pas à lui. Doute → non.
export function signalementDeSaPeriode(creeLe, incident, cur, autres) {
  const A = desAutres(cur, autres), j = jourParis(creeLe), le = jourSaisi(incident); if (!A.length) return true;
  const sien = (d) => couvre(cur, d) && !A.some((a) => couvre(a, d)) && (!!jour(cur.debut) || A.every((a) => a.fin && jour(a.fin) < d));   // départ inconnu : après le retour de tous les autres
  return !!j && sien(j) && (!le || le === j || sien(le));
}
// Les signalements que le QR peut montrer : ceux de l'affectation en cours. → fonction (signalement) => oui/non.
export async function signalementsDuQr(db, vehiculeId, societe) {
  const rows = await lireAffectations(db, vehiculeId, societe); if (!rows.length) return () => true;   // aucun conducteur connu
  const { chauffeur, lu, fiches } = await conducteurEtFiches(db, vehiculeId, societe); if (!lu) throw new Error(PANNE);
  const { pick, autres, doute } = trierAffectations(rows, chauffeur, fiches);
  if (!pick || doute || estParti(rows, pick.conducteur, mots(chauffeur).length > 0, jourParis(new Date()))) return () => false;
  return (d) => signalementDeSaPeriode(d.created_at, d.date_incident, pick, autres);
}
// Une amende au nom `nom` peut-elle être celle d'un AUTRE conducteur de ce véhicule (même prénom seul, ou mêmes prénom et nom) ? Alors on ne la montre pas.
// Connu par un seul mot (« Melchior »), il a rendu puis repris le véhicule : c'est lui les deux fois si UNE SEULE fiche de la société peut porter ce nom.
// Deux fiches possibles, liste des fiches non lue, ou clés de fiche différentes : on ne sait pas → deux personnes.
const seulAuNom = (n, fiches) => { const P = (fiches || []).filter((f) => f.includes(n) || compatibles(f, [n])); return P.length === 1 && compatibles(P[0], [n]); };
const revenu = (cur, a) => { const C = mots(cur.conducteur); return C.length === 1 && memesMots(C, mots(a.conducteur)) && !(champ(cur, "conducteurKey") && champ(a, "conducteurKey")) && seulAuNom(C[0], cur.fiches); };
export function amendeDouteuse(nom, cur, rows) {
  const N = mots(nom), H = (rows || []).filter((a) => a && [mots(a.conducteur), ...anciens(a)].some((m) => memesMots(N, m) || (N.length === 1 && m[0] === N[0])));
  return cur ? desAutres(cur, H).some((a) => !revenu(cur, a)) : H.some((a) => H.some((b) => a !== b && !memePersonne(a, b)));
}
// La fiche du conducteur affiché, retrouvée par son nom : une seule possible, sinon celle que désigne la clé de sa période, sinon aucune (homonymes).
// Nom de famille écrit autrement que sur la fiche : le prénom, s'il est seul à le porter et que ce n'est pas un autre conducteur de ce véhicule (rows).
export function ficheAuNom(C, nom, cle, societe, rows) {
  const N = mots(nom), F = (C || []).map((c) => ({ c, m: [mots((c.prenom || "") + " " + (c.nom || "")), mots(c.name)].filter((m) => m.length) }));
  const exact = F.filter((f) => f.m.some((m) => memesMots(N, m))), proches = exact.length ? exact : F.filter((f) => f.m.some((m) => compatibles(N, m)));
  const prenom = F.filter((f) => f.m.some((m) => m[0] === N[0])), autre = (f) => (rows || []).some((a) => a && !compatibles(N, mots(a.conducteur)) && f.m.some((m) => compatibles(m, mots(a.conducteur))));
  const L = proches.length ? proches : prenom.length === 1 && !autre(prenom[0]) ? prenom : [];
  const f = L.length === 1 ? L[0] : cle ? L.find((x) => cleSeule(x.c.key, societe) === String(cle)) : null;
  return f ? f.c : undefined;
}
