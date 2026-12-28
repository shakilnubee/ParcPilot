// SOCIÉTÉ D'UNE DEMANDE PUBLIQUE (QR, lien par e-mail, signature, offre d'achat) et ADRESSE D'ENVOI : règles uniques des fonctions serveur.
// Aucune société de secours : si on ne sait pas à qui appartient une ligne, on refuse. On ne la donne jamais à une société « par défaut ».
// Couvert par tests/unit/societe-serveur.mjs et tests/serveur-societe.spec.js.
const texte = (v) => String(v == null ? "" : v).trim();

export const REFUS_SOCIETE = "Ce lien n'est rattaché à aucune société. Demande un nouveau lien ou un nouveau QR à ton gestionnaire de flotte.";

// Société de `ligne` : celle qui y est inscrite, sinon celle de son véhicule (anciennes lignes sans étiquette). "" = on refuse :
// inconnue, ou différente de celle du véhicule (véhicule passé à une autre société : l'ancien lien n'ouvre plus ses données).
export async function societeDuLien(db, ligne) {
  const inscrite = texte(ligne && ligne.societe);
  if (!ligne || !ligne.vehicule_id) return inscrite;
  let duVehicule = "";
  try { const { data } = await db.from("vehicules").select("societe").eq("id", ligne.vehicule_id).maybeSingle(); duVehicule = texte(data && data.societe); } catch { /* base indisponible : l'étiquette de la ligne suffit */ }
  if (inscrite && duVehicule && inscrite !== duVehicule) return "";
  return inscrite || duVehicule;
}

// Expéditeur COMMUN à toutes les sociétés (domaine de Parc Pilot, vérifié chez Resend). L'adresse de test de Resend ne peut écrire qu'au titulaire du compte.
export function expediteurPlateforme(secret) {
  const s = texte(secret); return !s || /resend\.dev/i.test(s) ? "Parc Pilot <envoi@parc-pilot.fr>" : s;
}

// Expéditeur d'une société. Domaine d'envoi à elle (vérifié) → son adresse. Sinon : à SON nom depuis l'adresse commune, et les réponses arrivent chez elle.
export function expediteurSociete(profil, nomSociete, plateforme) {
  const p = profil && typeof profil === "object" ? profil : {}, adresse = texte(p.mailExpediteur), domaine = texte(p.mailDomaineEnvoi).replace(/^@/, "");
  let nom = texte(nomSociete).replace(/[<>"]/g, "").trim(); if (/^parc\s*pilot$/i.test(nom)) nom = "";
  const commune = (texte(plateforme).match(/<([^>]+)>/) || [])[1] || texte(plateforme);
  const envoi = adresse && domaine ? adresse.split("@")[0] + "@" + domaine : commune;
  return { from: nom ? `${nom} <${envoi}>` : (envoi === commune ? texte(plateforme) : envoi), replyTo: adresse };
}
