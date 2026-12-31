// ============================================================================
//  Parc Pilot — DEMANDE + RELANCE AUTOMATIQUES des relevés km (tâche planifiée)
//
//  Problème résolu : jusqu'ici, la demande de relevé km était 100 % manuelle
//  (bouton « Demander le km par mail ») et rien n'était relancé automatiquement.
//  Cette fonction envoie TOUTE SEULE : (1) la 1re demande aux véhicules dont le km
//  est en retard, puis (2) des relances tant que le chauffeur n'a pas répondu.
//  BONUS (même tâche quotidienne, aucun réglage en plus) : (3) un RAPPEL « la veille »
//  du CONTRÔLE TECHNIQUE (prochain_ct = demain) au conducteur + gestionnaire en copie.
//
//  DÉCLENCHEMENT : appelée 1×/jour par une tâche planifiée (pg_cron → net.http_post,
//  voir supabase/km-relance-setup.sql). Peut aussi être testée à la main par un CEO.
//
//  RÈGLES — COLLECTE MENSUELLE (logique PURE partagée : collecte.mjs ; miroir de
//  FP.kmCollecte côté site → l'APERÇU dry-run et l'ENVOI réel classent à l'identique) :
//    • La collecte est MENSUELLE : chaque mois, le jour `notif.releveKmJourMois` (1-28),
//      TOUT véhicule suivi avec un conducteur joignable est sollicité — MÊME s'il est
//      « à jour ». La validité d'affichage (`releveKmJours`) ne dispense PAS de la collecte.
//    • 1re DEMANDE : aucune demande envoyée ce cycle (sent_at ≥ début de collecte).
//      E-mail résolu via `conducteurs` (jamais inventé ; prénom nu ambigu = on n'envoie pas).
//    • RELANCE : une demande est partie ce cycle sans réponse depuis ≥ `releveKmRelanceJours`
//      → UNE relance. Anti-doublon : au plus 2 envois/cycle (1 demande + 1 relance, toutes
//      sources confondues — un envoi MANUEL compte aussi). Le mois suivant : nouvelle collecte.
//    • SATISFAIT uniquement par une RÉPONSE : relevé REÇU (km_requests.used_at, km_recu)
//      pendant le cycle. ⚠️ Une maj km par FACTURE (kmMajDates) ou un relevé AVANT la collecte
//      NE compte PAS comme réponse → le véhicule reste dans la collecte.
//    • ACTIVATION : ne tourne que si `notif.releveKmDebut` (« active à partir du… ») est posé
//      — garde-fou contre un envoi massif par surprise. Société sans cette date = non collectée.
//    • On NE fait RIEN si : véhicule hors flotte / à vendre, décoché du suivi (kmSuiviExclus),
//      « ignorer toutes les alertes », ou pas d'e-mail résoluble.
//    • Isolation MULTI-SOCIÉTÉS : from + réglages + conducteurs lus par société.
//
//  SÉCURITÉ : verify_jwt=false (voir config.toml). L'appel doit fournir l'en-tête
//    x-cron-secret == KM_RELANCE_SECRET (secret serveur), OU un JWT de CEO (is_admin)
//    pour un test manuel. Sinon 401. La clé Resend reste un SECRET serveur.
//
//  SECRETS (Supabase → Edge Functions → Secrets) :
//    KM_RELANCE_SECRET = une longue chaîne au hasard (partagée avec la tâche cron).
//    RESEND_API_KEY / EMAIL_FROM = déjà présents (utilisés par send-email).
//    KM_FORM_BASE    = (option) URL du formulaire (défaut https://parc-pilot.fr/km.html).
//
//  Déploiement : automatique (GitHub Action deploy-edge-functions.yml au push sur main).
// ============================================================================

import { expediteurPlateforme, expediteurSociete, fichierDeLaSociete } from "../_shared/societe.mjs";
import { cleSeule } from "../_shared/triage.mjs";
import { buildRappelTargets, normMotif } from "./rappel-veille.mjs";
import { collecteStart, collecteActive, decideCollecteAction, destinataireRelance } from "./collecte.mjs";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const normImmat = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
// Normalisations IDENTIQUES au site (FP.normPrenom / FP.normNomComplet) → même résolution de conducteur.
const stripAcc = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const normPrenom = (s: unknown) => stripAcc(String(s ?? "").trim().split(/\s+/)[0].toLowerCase());
const normNomComplet = (s: unknown) => stripAcc(String(s ?? "").trim().toLowerCase()).replace(/\s+/g, " ").trim();
// Nom affiché d'un conducteur (FP.conducteurs.displayName) : base + nom si absent de la base.
const condDisplayName = (c: any) => {
  const base = String(c.name || c.prenom || c.key || "").trim();
  return (c.nom && !base.toLowerCase().includes(String(c.nom).toLowerCase())) ? (base + " " + c.nom).trim() : base;
};
// Résout l'e-mail du chauffeur d'un véhicule (FP.conducteurs.find + garde anti-homonyme de FP.kmCollecte.emailDe).
// list = conducteurs NON masqués de la société. Renvoie '' si introuvable ou prénom nu ambigu.
function resolveEmail(chauffeur: string, list: any[]): string {
  const nm = String(chauffeur || "").trim();
  if (!nm || nm === "—") return "";
  // 1) match exact sur le nom complet.
  const full = normNomComplet(nm);
  let c: any = null;
  if (full) c = list.find((x) => normNomComplet(condDisplayName(x)) === full) || null;
  // 2) repli par prénom seul — bloqué si plusieurs conducteurs portent ce prénom.
  if (!c) {
    const k = normPrenom(nm);
    if (!k) return "";
    const matches = list.filter((x) => normPrenom(x.name || x.prenom || x.key) === k);
    if (matches.length !== 1) return "";
    c = matches[0];
  }
  // Garde e-mails distincts pour un même prénom nu (comme emailDe) : ne pas écrire au mauvais salarié.
  if (String(nm).split(/\s+/).length === 1) {
    const k = normPrenom(nm);
    const emails = [...new Set(list.filter((x) => normPrenom(x.name || x.prenom || x.key) === k && String(x.email || "").trim()).map((x) => String(x.email).trim().toLowerCase()))];
    if (emails.length >= 2) return "";
  }
  return String((c && c.email) || "").trim();
}
// Langue e-mail du conducteur (fr/en) — miroir de FP.condLangue côté site : langue de sa fiche
// (c.langue) sinon carte app_settings.condLangues[key] ; 'fr'/vide → français, toute autre → anglais.
function langFromRaw(raw: unknown): "fr" | "en" {
  const v = String(raw ?? "").trim().toLowerCase();
  if (!v) return "fr";
  return (v === "fr" || v === "francais" || v === "français" || v === "french") ? "fr" : "en";
}
// Clé d'une fiche conducteur telle que l'application la connaît. Pour une société autre que PXP, la base la range sous
// « clé@société » (un identifiant est unique dans toute la base) ; les réglages (langue…), eux, gardent la clé seule.
function resolveCondLang(chauffeur: string, list: any[], data: any): "fr" | "en" {
  try {
    const nm = String(chauffeur || "").trim(); if (!nm) return "fr";
    const full = normNomComplet(nm);
    let c: any = full ? (list || []).find((x) => normNomComplet(condDisplayName(x)) === full) : null;
    if (!c) { const k = normPrenom(nm); const m = (list || []).filter((x) => normPrenom(x.name || x.prenom || x.key) === k); if (m.length === 1) c = m[0]; }
    const direct = c && String(c.langue || "").trim();
    if (direct) return langFromRaw(direct);
    const map = (data && data.condLangues && typeof data.condLangues === "object") ? data.condLangues : {};
    const key = c && cleSeule(c.key, String(c.societe || ""));
    return langFromRaw(key ? map[key] : "");
  } catch (_) { return "fr"; }
}
// Nettoie une liste de destinataires : un seul champ peut contenir PLUSIEURS adresses (séparées par
// , ; espace ou retour ligne) et/ou la forme « Nom <email> ». On éclate, on extrait chaque adresse,
// on valide le format, on met en minuscule et on dédoublonne. But : une adresse mal saisie (ou deux
// collées dans le champ « copie ») ne fait PLUS échouer tout l'envoi (Resend 422 « Invalid to field »).
const RE_EMAIL = /[^\s<>,;]+@[^\s<>,;]+\.[^\s<>,;]+/g;
function cleanEmails(raw: Array<string | undefined | null>): string[] {
  const out: string[] = [];
  for (const entry of raw) {
    const found = String(entry || "").match(RE_EMAIL);
    if (found) for (const e of found) out.push(e.trim().toLowerCase());
  }
  return [...new Set(out)];
}
// Hors flotte (même liste que FP.horsFlotte côté site) : on ne relance pas ces véhicules.
// ⚠️ « À vendre » N'EST PAS hors flotte (véhicule encore possédé → traité comme un véhicule normal).
const HORS_FLOTTE = new Set(["vendu", "vendue", "cédé", "cede", "cédée", "cedee", "hors service", "hors-service", "hs", "archive", "archivé", "archivée", "restitué", "restitue", "restituée", "restituee"]);
const horsFlotte = (statut: unknown) => HORS_FLOTTE.has(String(statut ?? "").toLowerCase().trim());
const uuid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "") : (Date.now().toString(36) + Math.random().toString(36).slice(2, 14)));

// E-mail de relance (branded, sobre) : logo société (URL http) ou marque Parc Pilot, plaque, bouton.
// Logo Parc Pilot « en dur » (identique au site : FP.ppLogoMail) — HTML pur (jamais bloqué comme une image).
// Emballe l'e-mail dans un document forçant le SCHÉMA CLAIR → mêmes couleurs en clair ET en sombre
// (Gmail/Apple Mail n'inversent plus). Identique à FP.mailDocument côté site.
// Une date FR à espaces (« 07 oct. 2026 ») ou une plaque ne doit JAMAIS se couper en deux lignes (miroir
// de FP.mailNoWrap côté client). On entoure ces valeurs d'un <span white-space:nowrap>, uniquement dans le
// TEXTE hors balises (entre « > » et « < ») — jamais un attribut/URL.
function mailNoWrap(html: string): string {
  const RE_DATE = /\b\d{1,2}\s+(?:janv|févr|fevr|mars|avr|mai|juin|juil|août|aout|sept|oct|nov|déc|dec|janvier|février|fevrier|avril|juillet|septembre|octobre|novembre|décembre|decembre)\.?\s+\d{4}\b/gi;
  const RE_PLATE = /\b[A-Z]{2}[-\s]?\d{3}[-\s]?[A-Z]{2}\b/g;
  const nw = (m: string) => '<span style="white-space:nowrap">' + m + '</span>';
  try { return String(html).replace(/>([^<]+)</g, (_full, txt) => '>' + String(txt).replace(RE_DATE, nw).replace(RE_PLATE, nw) + '<'); } catch (_) { return html; }
}
function mailDoc(inner: string, lang = "fr"): string {
  return '<!DOCTYPE html><html lang="' + lang + '"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="color-scheme" content="only light">'
    + '<meta name="supported-color-schemes" content="only light">'
    + '</head><body style="margin:0;padding:0;background:#FFFFFF;color:#0F1E3D">' + mailNoWrap(inner) + '</body></html>';
}
function ppLogoMail(): string {
  return '<span style="display:inline-block;vertical-align:middle;line-height:0;margin-right:9px">'
    + '<span style="display:block;width:17px;height:4px;background:#F8A24A;border-radius:3px"></span>'
    + '<span style="display:block;width:26px;height:4px;background:#F97316;border-radius:3px;margin-top:3px"></span>'
    + '<span style="display:block;width:11px;height:4px;background:#F97316;border-radius:3px;margin-top:3px"></span>'
    + '</span>'
    + '<span style="font-weight:900;font-style:italic;font-size:16px;color:#ffffff;vertical-align:middle">Parc</span>'
    + '<span style="vertical-align:middle">&#160;</span>'
    + '<span style="font-weight:900;font-style:italic;font-size:16px;color:#F97316;vertical-align:middle">Pilot</span>';
}
// Pied de page commun : le logo Parc Pilot SEUL (aucun texte « société · via ») — identique au site.
function ppFooter(_nomSoc: string): string {
  return '<div style="background-color:#0B1220;padding:18px 22px;border-radius:0 0 14px 14px;text-align:center">'
    + '<div>' + ppLogoMail() + '</div>'
    + '</div>';
}
function mailHead(nomSoc: string, logoUrl: string): string {
  return logoUrl
    ? '<img src="' + esc(logoUrl) + '" alt="' + esc(nomSoc || "Logo") + '" style="max-height:40px;max-width:180px;object-fit:contain;background:#fff;border-radius:8px;padding:5px 8px;display:inline-block">'
    : (nomSoc
        ? '<span style="font-weight:900;font-size:17px;color:#ffffff;letter-spacing:.02em">' + esc(nomSoc) + '</span>'
        : ppLogoMail());
}
// ── CARTE BRANDÉE (design unique, identique au site FP.mailShell) : en-tête sombre + lueur orange douce
//    en arrière-plan, fine ligne orange, corps SOMBRE lisible, pied Parc Pilot. Source unique de mise en
//    forme des e-mails serveur (relevé km + rappel garage) → plus de gabarit « clair » divergent.
//    `title` est déjà échappé par l'appelant (littéral sûr, ou esc(motif)). `prenom`/`plate` déjà fournis.
function brandedCard(o: { title: string; prenom?: string; plate?: string; bodyInner: string; nomSoc: string; logoUrl: string }): string {
  return ''
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="background:#FFFFFF;margin:0;padding:0"><tr><td align="center" style="background:#FFFFFF;padding:20px 10px">'
    + '<div style="font-family:Inter,-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:460px;margin:0 auto;border-radius:18px;overflow:hidden;color:#E6EDF8">'
    + '<div style="background-color:#0A0E1A;background-image:radial-gradient(220px 150px at 50% 56px, rgba(249,115,22,.34), rgba(249,115,22,.08) 50%, rgba(249,115,22,0) 76%);padding:22px 22px;text-align:center">'
    +   '<div>' + mailHead(o.nomSoc, o.logoUrl) + '</div>'
    +   '<div style="font-size:20px;font-weight:700;margin-top:14px;line-height:1.25;color:#ffffff">' + o.title + '</div>'
    +   (o.prenom ? '<div style="font-size:15px;font-weight:700;margin-top:10px;color:#E6EDF8">' + esc(o.prenom) + '</div>' : '')
    +   (o.plate ? '<div style="margin-top:14px;white-space:nowrap">' + o.plate + '</div>' : '')
    + '</div>'
    + '<div style="height:3px;background:#F97316;line-height:3px;font-size:0">&#160;</div>'
    + '<div style="background:#0F1626;padding:20px 22px;color:#E6EDF8;font-size:14px;line-height:1.6;text-align:left">'
    +   o.bodyInner
    + '</div>'
    + ppFooter(o.nomSoc)
    + '</div>'
    + '</td></tr></table>';
}

// Remplissage des balises d'un modèle e-mail éditable (identique à FP.fillTags côté site).
function fillTags(tpl: string, o: Record<string, unknown>): string {
  let s = String(tpl == null ? "" : tpl);
  const first = String(o.prenom || "").trim().split(/\s+/)[0] || "";
  const map: Record<string, unknown> = { prenom: first, immat: o.immat, motif: o.motif, date: o.date };
  Object.keys(map).forEach((k) => {
    const v = String(map[k] == null ? "" : map[k]).trim();
    s = s.replace(new RegExp("\\{" + k + "\\}", "gi"), v);
  });
  return s.replace(/\(\s*\)/g, "").replace(/[ \t]{2,}/g, " ").replace(/ +([)\].,])/g, "$1").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}
function bodyText(t: string): string { return '<div style="white-space:pre-wrap;line-height:1.55">' + esc(t).replace(/\n/g, "<br>") + "</div>"; }
const DEF_RELEVEKM = "Bonjour {prenom},\n\nMerci d'indiquer le kilométrage actuel de ton véhicule {immat}. C'est rapide : un clic, un nombre, terminé.";
const DEF_RAPPELGARAGE = "Bonjour {prenom},\n\nPetit rappel : un rendez-vous est prévu demain pour le véhicule {immat}. 🗓️\nMotif : {motif}\n\nBelle journée, et à très vite ! 🙂";
// Objets (titres) ÉDITABLES côté site (Paramètres → E-mails) — mêmes défauts que FP.MAIL_OBJET_DEFAUT.
const DEF_OBJ_RELEVEKM = "Relevé kilométrique — {immat}";
const DEF_OBJ_RAPPELGARAGE = "Rappel : {motif} demain ({immat})";
// Défauts ANGLAIS (conducteur non francophone) — mêmes textes que FP.MAIL_DEFAUT (_en) côté site.
const DEF_RELEVEKM_EN = "Hello {prenom},\n\nPlease share the current mileage of vehicle {immat}. It's quick: one tap, one number, done.";
const DEF_RAPPELGARAGE_EN = "Hello {prenom},\n\nQuick reminder: an appointment is scheduled tomorrow for vehicle {immat}. 🗓️\nReason: {motif}\n\nHave a great day, and see you soon! 🙂";
const DEF_OBJ_RELEVEKM_EN = "Mileage reading — {immat}";
const DEF_OBJ_RAPPELGARAGE_EN = "Reminder: {motif} tomorrow ({immat})";
// Modèle/objet ACTIF selon la langue (fr/en) : perso EN → perso FR → défaut EN → défaut FR. Même priorité
// que le site (FP.mailModeleProfilL/mailObjetL) : on respecte d'abord ce que la société a saisi.
function pickTxt(profVal: unknown, profValEn: unknown, defFr: string, defEn: string, lang: string): string {
  const en = lang === "en";
  if (en) { const ve = String(profValEn ?? "").trim(); if (ve) return ve; }
  const v = String(profVal ?? "").trim(); if (v && !(en && v.replace(/\r\n/g, "\n") === defFr.trim())) return v;   // texte français d'origine enregistré tel quel = pas une personnalisation
  if (en && defEn) return defEn;
  return defFr;
}

// ─── TRADUCTION DU MOTIF (rappel garage) pour un conducteur non francophone ───────────────
//  Interface FR, mais le CONTENU part en EN si la langue du conducteur n'est pas le français.
//  1) DICTIONNAIRE central des motifs connus (instantané, SANS IA). 2) IA (Claude) pour un
//  motif libre non couvert. Échec IA → on NE renvoie PAS de français silencieux (l'appelant
//  saute ce rappel et journalise une erreur exploitable, sans bloquer les autres).
//  ⚠️ DICTIONNAIRE = MIROIR de `translate-text/index.ts` et de `assets/js/app.js`
//     (FP.MOTIFS_TRAD). Toute nouvelle entrée doit être ajoutée aux 3.
const MOTIFS_FR_EN: Record<string, string> = {
  "revision": "Scheduled maintenance", "controle technique": "Vehicle inspection", "vidange": "Oil change",
  "pneus": "Tyre service", "carrosserie": "Bodywork", "pare brise": "Windscreen", "climatisation": "Air conditioning",
  "diagnostic": "Vehicle diagnostics", "lavage": "Car wash", "livraison": "Vehicle delivery",
  "restitution": "Vehicle return", "expertise": "Vehicle assessment", "carte carburant": "Fuel card",
  "badge telepeage": "Toll badge", "ampoules": "Bulbs", "accessoire": "Accessory", "equipement hiver": "Winter equipment",
  "consommable": "Consumable", "verifier le permis": "Check driving licence", "relancer le garage": "Follow up with the garage",
  "relancer le fournisseur": "Follow up with the supplier", "valider un devis": "Approve a quote",
  "recuperer un document": "Collect a document", "rendez vous garage": "Garage appointment",
  "reparation": "Repair", "reparation au garage": "Garage repair", "entretien": "Servicing",
};
function motifEn(fr: unknown): string | null {
  const k = String(fr == null ? "" : fr).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  return k && Object.prototype.hasOwnProperty.call(MOTIFS_FR_EN, k) ? MOTIFS_FR_EN[k] : null;
}
const TRANSLATE_MODELS = (Deno.env.get("TRANSLATE_MODEL") || Deno.env.get("ANTHROPIC_MODEL")
  || "claude-haiku-4-5-20251001,claude-sonnet-5,claude-3-5-sonnet-20241022,claude-3-5-sonnet-latest")
  .split(",").map((s) => s.trim()).filter(Boolean);
// Traduit UN motif libre FR → EN via Claude (noms propres/garages/plaques gardés tels quels, rien d'inventé).
async function aiMotif(apiKey: string, text: string): Promise<{ ok: boolean; text: string; error?: string }> {
  const prompt = "Translate this French vehicle-maintenance task label into a short, natural British-English label "
    + "for a message sent to a driver. Keep proper nouns, brand/garage names and any {placeholder} tokens unchanged. "
    + "Do not add or invent anything. Return ONLY the translated label, nothing else.\n\nLabel: " + JSON.stringify(text);
  let lastErr = "aucun modele disponible";
  for (const m of TRANSLATE_MODELS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    let r: Response;
    try {
      r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: m, max_tokens: 200, messages: [{ role: "user", content: prompt }] }),
        signal: ctrl.signal,
      });
    } catch (e) { clearTimeout(timer); lastErr = (e && (e as Error).name === "AbortError") ? "timeout IA" : String((e as Error)?.message || e); continue; }
    clearTimeout(timer);
    const raw = await r.text(); let parsed: any = null; try { parsed = JSON.parse(raw); } catch (_) {}
    if (r.ok && parsed) {
      const t = (parsed.content || []).filter((x: any) => x.type === "text").map((x: any) => x.text || "").join("").trim()
        .replace(/^["'`]+|["'`]+$/g, "").replace(/```/g, "").trim();
      if (t) return { ok: true, text: t };
      return { ok: false, text, error: "reponse IA vide" };
    }
    lastErr = (parsed && parsed.error && parsed.error.message) || ("HTTP " + r.status);
    if (r.status === 404 && /model/i.test(lastErr)) continue;
    return { ok: false, text, error: lastErr };
  }
  return { ok: false, text, error: lastErr };
}
// Résout le motif à afficher : FR si conducteur francophone ; EN sinon (dico, puis IA). ok:false = incertain.
async function motifPourLangue(motif: string, lang: string, apiKey: string): Promise<{ ok: boolean; text: string; error?: string }> {
  if (lang !== "en") return { ok: true, text: motif };
  const d = motifEn(motif); if (d) return { ok: true, text: d };
  if (!apiKey) return { ok: false, text: motif, error: "Aucune clé IA (ANTHROPIC_API_KEY)" };
  return await aiMotif(apiKey, motif);
}

function buildMail(opts: { prenom: string; immat: string; marque: string; link: string; nomSoc: string; logoUrl: string; relance: boolean; modele?: string; objet?: string; lang?: string }) {
  const { prenom, immat, marque, link, nomSoc, logoUrl, relance } = opts;
  const en = opts.lang === "en";
  const subject = fillTags((opts.objet && String(opts.objet).trim()) ? String(opts.objet) : (en ? DEF_OBJ_RELEVEKM_EN : DEF_OBJ_RELEVEKM), { prenom, immat }) + (relance ? (en ? " (reminder)" : " (rappel)") : "");
  const title = relance ? (en ? "Quick reminder: mileage reading" : "Petit rappel : relevé kilométrique") : (en ? "Mileage reading requested" : "Relevé kilométrique demandé");
  const btnTxt = en ? "Enter my mileage →" : "Indiquer mon kilométrage →";
  const helpTxt = en ? "If the button doesn't work, " : "Si le bouton ne fonctionne pas, ";
  const helpLink = en ? "click here" : "cliquez ici";
  const linkTxt = en ? "Click this link: " : "Clique sur ce lien : ";
  // Message ÉDITABLE (Paramètres → E-mails). {prenom} {immat}. Repli = texte par défaut (langue conducteur).
  const msg = fillTags((opts.modele && String(opts.modele).trim()) ? String(opts.modele) : (en ? DEF_RELEVEKM_EN : DEF_RELEVEKM), { prenom, immat });
  const plate = immat
    ? '<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="border-collapse:separate;margin:0 auto;white-space:nowrap"><tr>'
      + '<td style="background:#1B48C4;color:#fff;font-family:Arial,sans-serif;font-weight:800;font-size:11px;padding:8px 7px;border:2px solid #0b0b0b;border-right:none;border-radius:7px 0 0 7px">F</td>'
      + '<td style="background:#fff;color:#0b0b0b;font-family:Arial,sans-serif;font-weight:800;font-size:18px;letter-spacing:2px;padding:6px 14px;border:2px solid #0b0b0b;border-radius:0 7px 7px 0;white-space:nowrap">' + esc(immat) + "</td></tr></table>"
    : "";
  const bodyInner = ''
    + bodyText(msg)
    + '<p style="text-align:center;margin:22px 0 6px">'
    + '<a href="' + esc(link) + '" style="display:inline-block;background:#F97316;color:#ffffff;text-decoration:none;padding:14px 30px;border-radius:12px;font-weight:800;font-size:15px">' + btnTxt + '</a>'
    + "</p>"
    + '<p style="margin:10px 0 0;font-size:12px;color:#8A93A3;text-align:center">' + helpTxt + '<a href="' + esc(link) + '" style="color:#8A93A3;text-decoration:underline">' + helpLink + '</a></p>';
  const html = brandedCard({ title, prenom, plate, bodyInner, nomSoc, logoUrl });
  const text = msg + "\n\n" + linkTxt + link + "\n\n" + (nomSoc || "Parc Pilot");
  return { subject, html: mailDoc(html, en ? "en" : "fr"), text };
}

// Fichier calendrier (.ics) base64 pour joindre le rendez-vous à l'e-mail (Google / Apple / Outlook
// proposent alors « Ajouter au calendrier »). Événement « journée entière » sur la date du RDV.
function icsEsc(s: string) { return String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
function buildIcs(opts: { uid: string; title: string; dateIso: string; description?: string }): string {
  const d0 = String(opts.dateIso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d0)) return "";
  const start = d0.replace(/-/g, "");
  const nx = new Date(d0 + "T00:00:00Z"); nx.setUTCDate(nx.getUTCDate() + 1);
  const end = nx.toISOString().slice(0, 10).replace(/-/g, "");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Parc Pilot//Agenda//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", "UID:" + (opts.uid || ("pp-" + Date.now())) + "@parc-pilot.fr", "DTSTAMP:" + stamp,
    "DTSTART;VALUE=DATE:" + start, "DTEND;VALUE=DATE:" + end, "SUMMARY:" + icsEsc(opts.title || "Rendez-vous")];
  if (opts.description) L.push("DESCRIPTION:" + icsEsc(opts.description));
  L.push("END:VEVENT", "END:VCALENDAR");
  const txt = L.join("\r\n");
  try { return btoa(unescape(encodeURIComponent(txt))); } catch { try { return btoa(txt); } catch { return ""; } }
}
// Lien « Ajouter à Google Agenda » (événement journée entière). Cliquable dans l'e-mail (majorité Gmail).
function gcalUrl(opts: { title: string; dateIso: string; description?: string }): string {
  const d0 = String(opts.dateIso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d0)) return "";
  const start = d0.replace(/-/g, "");
  const nx = new Date(d0 + "T00:00:00Z"); nx.setUTCDate(nx.getUTCDate() + 1);
  const end = nx.toISOString().slice(0, 10).replace(/-/g, "");
  const p = new URLSearchParams({ action: "TEMPLATE", text: opts.title || "Rendez-vous", dates: start + "/" + end });
  if (opts.description) p.set("details", opts.description);
  return "https://calendar.google.com/calendar/render?" + p.toString();
}

// E-mail « rappel rendez-vous garage demain » (branded, même en-tête que le relevé km, sans bouton).
// motif = libellé humain de l'intervention (« Révision », « Contrôle technique », « Réparation »…).
function buildCtMail(opts: { prenom: string; immat: string; marque: string; dateFr: string; dateIso?: string; nomSoc: string; logoUrl: string; motif?: string; modele?: string; objet?: string; lang?: string }) {
  const { prenom, immat, dateFr, nomSoc, logoUrl } = opts;
  const en = opts.lang === "en";
  const motif = String(opts.motif || (en ? "Roadworthiness test" : "Contrôle technique")).trim() || (en ? "Roadworthiness test" : "Contrôle technique");
  const subject = fillTags((opts.objet && String(opts.objet).trim()) ? String(opts.objet) : (en ? DEF_OBJ_RAPPELGARAGE_EN : DEF_OBJ_RAPPELGARAGE), { prenom, immat, motif });
  // Message ÉDITABLE (Paramètres → E-mails). {prenom} {immat} {motif} {date}.
  const msg = fillTags((opts.modele && String(opts.modele).trim()) ? String(opts.modele) : (en ? DEF_RAPPELGARAGE_EN : DEF_RAPPELGARAGE), { prenom, immat, motif, date: dateFr });
  // Fichier agenda (.ics) du RDV (date = demain) → joint à l'e-mail + note d'explication.
  const icsB64 = buildIcs({ uid: "rdv-" + immat + "-" + String(opts.dateIso || "").slice(0, 10), title: motif + (immat ? " · " + immat : ""), dateIso: String(opts.dateIso || ""), description: immat ? ((en ? "Vehicle: " : "Véhicule : ") + immat) : "" });
  const gUrl = gcalUrl({ title: motif + (immat ? " · " + immat : ""), dateIso: String(opts.dateIso || ""), description: immat ? ((en ? "Vehicle: " : "Véhicule : ") + immat) : "" });
  const calBlock = (gUrl || icsB64)
    ? '<div style="text-align:center;margin:18px 0 2px">'
      + (gUrl ? '<a href="' + gUrl + '" style="display:inline-block;background:#F97316;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:800;font-size:14px">' + (en ? "📅 Add to my calendar" : "📅 Ajouter à mon agenda") + '</a>' : '')
      + '</div>'
      + (icsB64 ? '<p style="font-size:12px;color:#8A93A3;text-align:center;margin:6px 0 0">' + (en ? "Or open the attached calendar file (Apple / Outlook)." : "Ou ouvre le fichier agenda joint (Apple / Outlook).") + '</p>' : '')
    : "";
  const plate = immat
    ? '<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="border-collapse:separate;margin:0 auto;white-space:nowrap"><tr>'
      + '<td style="background:#1B48C4;color:#fff;font-family:Arial,sans-serif;font-weight:800;font-size:11px;padding:8px 7px;border:2px solid #0b0b0b;border-right:none;border-radius:7px 0 0 7px">F</td>'
      + '<td style="background:#fff;color:#0b0b0b;font-family:Arial,sans-serif;font-weight:800;font-size:18px;letter-spacing:2px;padding:6px 14px;border:2px solid #0b0b0b;border-radius:0 7px 7px 0;white-space:nowrap">' + esc(immat) + "</td></tr></table>"
    : "";
  const html = brandedCard({ title: esc(motif) + (en ? ' tomorrow' : ' demain'), prenom, plate, bodyInner: bodyText(msg) + calBlock, nomSoc, logoUrl });
  const text = msg + "\n\n" + (nomSoc || "Parc Pilot");
  return { subject, html: mailDoc(html, en ? "en" : "fr"), text, ics: icsB64 };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  const SUPA = Deno.env.get("SUPABASE_URL");
  const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const ANON = Deno.env.get("SUPABASE_ANON_KEY");
  if (!SUPA || !SERVICE) return json({ error: "Configuration serveur incomplète." }, 500);
  const _runStart = new Date().toISOString();
  // Supervision (F22) : écrit UNE ligne d'historique de run (best-effort, JAMAIS bloquant).
  // Compteurs GLOBAUX seulement (aucun nom de société / donnée perso). Ignoré en dry-run.
  const _logRun = async (status: string, detail: Record<string, unknown>) => {
    try {
      await fetch(`${SUPA}/rest/v1/cron_runs`, {
        method: "POST",
        headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ job: "km-relance", status, started_at: _runStart, finished_at: new Date().toISOString(), detail }),
      });
    } catch (_) { /* supervision best-effort */ }
  };

  // --- Authentification : secret cron OU JWT de CEO (test manuel). ---
  const SECRET = (Deno.env.get("KM_RELANCE_SECRET") || "").trim();
  const provided = (req.headers.get("x-cron-secret") || "").trim();
  let authed = false;
  if (SECRET && provided && provided === SECRET) authed = true;
  if (!authed) {
    // Repli : un CEO connecté (is_admin) peut lancer la relance à la main.
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (token && ANON) {
      try {
        const u = await fetch(`${SUPA}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: ANON } });
        if (u.ok) {
          const uj = await u.json().catch(() => null);
          const id = (uj && (uj.id || (uj.user && uj.user.id))) || "";
          if (id) {
            const pr = await fetch(`${SUPA}/rest/v1/profiles?id=eq.${encodeURIComponent(id)}&select=is_admin`, { headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
            if (Array.isArray(pr) && pr[0] && pr[0].is_admin) authed = true;
          }
        }
      } catch (_) { /* ignore */ }
    }
  }
  if (!authed) return json({ error: "Non autorisé." }, 401);

  let body: { dryRun?: boolean; societe?: string } = {};
  try { body = await req.json(); } catch { /* body vide = ok */ }
  const dryRun = !!body.dryRun;
  const onlySoc = body.societe ? String(body.societe).trim() : "";

  const RESEND_KEY = (Deno.env.get("RESEND_API_KEY") || "").trim();
  const ANTHROPIC_KEY = (Deno.env.get("ANTHROPIC_API_KEY") || "").trim(); // traduction motif libre (EN)
  const envFrom = expediteurPlateforme(Deno.env.get("EMAIL_FROM"));
  const BASE = (Deno.env.get("KM_FORM_BASE") || "https://parc-pilot.fr/km.html").replace(/\/+$/, "");
  if (!dryRun && !RESEND_KEY) return json({ error: "RESEND_API_KEY absent." }, 500);

  const rest = (path: string, init?: RequestInit) =>
    fetch(`${SUPA}/rest/v1/${path}`, { ...(init || {}), headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json", ...((init && init.headers) || {}) } });
  // ⚠️ Une lecture en ÉCHEC n'est pas une liste VIDE : sans les demandes déjà envoyées, tout le monde passait pour « jamais sollicité » et recevait
  // un nouvel e-mail chaque jour. Trois essais, puis null : à l'appelant de s'arrêter.
  const lirePage = async (path: string): Promise<{ l: any[]; total: number | null } | null> => {
    for (let essai = 0; essai < 3; essai++) {
      if (essai) await new Promise((r) => setTimeout(r, 400 * essai));
      try { const r = await rest(path, { headers: { Prefer: "count=exact" } }); if (r.ok) { const d = await r.json(), t = String(r.headers?.get("content-range") || "").split("/")[1]; if (Array.isArray(d)) return { l: d, total: /^\d+$/.test(t || "") ? Number(t) : null }; } } catch { /* on réessaie */ }
    }
    return null;
  };
  // La base peut couper une réponse (1 000 lignes d'ordinaire), quelle que soit la limite demandée : on lit donc par pages, dans un ordre fixe (`ordre` =
  // colonne unique), jusqu'au nombre de lignes qu'elle annonce. Une page manquante = liste illisible (null), jamais une liste plus courte.
  const PAGE = 1000;
  const lire = async (path: string, ordre: string): Promise<any[] | null> => {
    const tout: any[] = [];
    for (;;) {
      const p = await lirePage(`${path}&order=${ordre}&limit=${PAGE}&offset=${tout.length}`); if (!p) return null;
      tout.push(...p.l);
      if (p.total == null ? p.l.length < PAGE : tout.length >= p.total) return tout;
      if (!p.l.length) return null;
    }
  };

  // Lien téléchargeable d'une pièce : fichier de la société → lien signé (1 h) ; d'une autre société ou introuvable → "" ; lien externe → tel quel.
  const lienPiece = async (url: string, soc: string): Promise<string> => {
    const f = fichierDeLaSociete(url, soc); if (!f) return f === null ? "" : url;
    try {
      const r = await fetch(`${SUPA}/storage/v1/object/sign/${f.bucket}/${f.path.split("/").map(encodeURIComponent).join("/")}`, { method: "POST", headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 3600 }) });
      const d = await r.json().catch(() => null);
      return r.ok && d && d.signedURL ? `${SUPA}/storage/v1${d.signedURL}` : "";
    } catch { return ""; }
  };

  // ── GARDE ANTI-REJEU (idempotence) des rappels « la veille » (CT + rdv garage) ──────────────
  //   Réserve une clé AVANT d'envoyer (INSERT atomique, resolution=ignore-duplicates) → deux exécutions
  //   simultanées ou une relance technique ne peuvent pas renvoyer un rappel déjà parti. La clé identifie
  //   le rappel par SOCIÉTÉ + VÉHICULE + ÉCHÉANCE (date) + FAMILLE (ct|garage) — jamais par le texte du
  //   motif ni le modèle d'e-mail (sinon deux libellés = double envoi, bug 09/12). true = clé NOUVELLE
  //   (on envoie) ; false = déjà envoyée (on saute) ou table absente (on ne spamme pas). dryRun = ne réserve rien.
  const claim = async (key: string, soc: string): Promise<boolean> => {
    if (dryRun) return true;
    try {
      const r = await rest("push_log", { method: "POST", headers: { Prefer: "return=representation,resolution=ignore-duplicates" }, body: JSON.stringify({ dedup_key: key, societe: soc }) });
      if (!r.ok) return false;
      const arr = await r.json().catch(() => []);
      return Array.isArray(arr) && arr.length > 0;
    } catch { return false; }
  };
  // Libère la clé si l'envoi échoue → la prochaine exécution pourra retenter (pas de rappel perdu sur un
  // échec Resend/réseau), sans jamais rouvrir la porte au double envoi d'un rappel RÉUSSI.
  const releaseClaim = async (key: string): Promise<void> => {
    if (dryRun) return;
    try { await rest(`push_log?dedup_key=eq.${encodeURIComponent(key)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }); } catch { /* best-effort */ }
  };

  // --- Chargement des données (service_role = toutes sociétés). ---
  const [settingsRows, vehicules, reqs, conducteurs, affectations] = await Promise.all([
    lire("app_settings?select=id,data", "id"),
    lire("vehicules?select=id,immat,marque,modele,chauffeur,statut,societe,km,prochain_ct", "id"),
    lire("km_requests?select=id,vehicule_id,plaque,societe,chauffeur,email,km_avant,km_recu,sent_at,used_at,expires_at,source,created_at", "created_at.desc,id"),
    lire("conducteurs?select=key,name,nom,prenom,email,masque,societe", "societe,key"),
    lire("vehicle_assignments?select=societe,veh_id,debut&deleted_at=is.null", "id"),
  ]);
  const nonLues = Object.entries({ app_settings: settingsRows, vehicules, conducteurs, km_requests: reqs }).filter(([, l]) => !l).map(([t]) => t);
  // Réglages, véhicules ou conducteurs illisibles : rien ne part. Demandes illisibles : pas de demande de km, mais les rappels de la veille partent
  // (ils ont leur propre garde anti-doublon). Dans les deux cas, l'exécution est notée en erreur.
  if (!settingsRows || !vehicules || !conducteurs) {
    if (!dryRun) await _logRun("error", { nonLues });
    return json({ error: "La base n'a pas répondu : aucun e-mail envoyé.", nonLues }, 503);
  }
  const cfgBySoc: Record<string, any> = {};
  (settingsRows as any[]).forEach((r) => { if (r && r.id) cfgBySoc[r.id] = (r.data && typeof r.data === "object") ? r.data : {}; });
  // Conducteurs NON masqués groupés par société (pour résoudre l'e-mail d'une 1re demande auto).
  const condBySoc: Record<string, any[]> = {};
  (conducteurs as any[]).forEach((c) => { if (!c || c.masque || !c.societe) return; const s = String(c.societe); (condBySoc[s] || (condBySoc[s] = [])).push(c); });

  // Demandes groupées par véhicule.
  const reqByVeh: Record<string, any[]> = {};
  (reqs || []).forEach((r) => { const k = String(r.vehicule_id || ""); if (!k) return; (reqByVeh[k] || (reqByVeh[k] = [])).push(r); });

  const now = Date.now();
  const summary: Record<string, { sent: number; skipped: number; failed: number }> = {};
  const details: Array<{ societe: string; immat: string; email: string; days: number; status: string; error?: string }> = [];
  const bump = (soc: string, k: "sent" | "skipped" | "failed") => { (summary[soc] || (summary[soc] = { sent: 0, skipped: 0, failed: 0 }))[k]++; };

  // Envoi effectif d'une demande (1re demande OU relance) : insère la ligne km_requests puis le mail.
  const envoyer = async (veh: any, soc: string, data: any, email: string, chauffeur: string, relance: boolean, days: number, lang: string) => {
    if (dryRun) { bump(soc, "sent"); details.push({ societe: soc, immat: veh.immat || "", email, days, status: relance ? "dry-run-relance" : "dry-run-1re-demande" }); return; }
    const token = uuid();
    const kmAvant = Number.isFinite(Number(veh.km)) && Number(veh.km) > 0 ? Math.round(Number(veh.km)) : null;
    const row = {
      token, vehicule_id: String(veh.id), plaque: veh.immat || "", societe: soc,
      chauffeur: chauffeur || veh.chauffeur || "", email,
      km_avant: kmAvant, source: relance ? "relance" : "auto",
      sent_at: new Date().toISOString(), expires_at: new Date(Date.now() + 21 * 864e5).toISOString(),
    };
    const ins = await rest("km_requests", { method: "POST", body: JSON.stringify(row), headers: { Prefer: "return=minimal" } });
    if (!ins.ok) { bump(soc, "failed"); details.push({ societe: soc, immat: veh.immat || "", email, days, status: "insert-echec", error: (await ins.text().catch(() => "")).slice(0, 200) }); return; }
    // Expéditeur scopé par société (mirror send-email), sans copie (demande = juste au chauffeur).
    const p = (data.profil && typeof data.profil === "object") ? data.profil : {};
    const { from, replyTo } = expediteurSociete(p, data.societe && data.societe.nom, envFrom);
    const logoUrl = /^https?:\/\//.test(String(p.logoUrl || "")) ? String(p.logoUrl) : "";
    const nomSoc = String((data.societe && data.societe.nom) || "").trim();
    const prenom = String(chauffeur || veh.chauffeur || "").trim().split(/\s+/)[0] || "";
    const link = BASE + "?t=" + token;
    const mail = buildMail({ prenom, immat: veh.immat || "", marque: ((veh.marque || "") + " " + (veh.modele || "")).trim(), link, nomSoc, logoUrl, relance, lang, modele: pickTxt(p.mailModeleReleveKm, p.mailModeleReleveKm_en, DEF_RELEVEKM, DEF_RELEVEKM_EN, lang), objet: pickTxt(p.mailObjetRelevekm, p.mailObjetRelevekm_en, DEF_OBJ_RELEVEKM, DEF_OBJ_RELEVEKM_EN, lang) });
    const payload: Record<string, unknown> = { from, to: [email], subject: mail.subject, html: mail.html, text: mail.text, headers: { "X-Parc-Pilot-Sent": "1" } };
    if (replyTo) payload.reply_to = replyTo;
    try {
      const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!r.ok) {
        // Envoi REFUSÉ : la demande n'est pas partie, elle ne compte pas comme envoyée (sinon le conducteur recevrait la relance d'une demande jamais reçue).
        await rest("km_requests?token=eq." + token, { method: "PATCH", body: JSON.stringify({ sent_at: null }), headers: { Prefer: "return=minimal" } }).catch(() => null);
        bump(soc, "failed"); details.push({ societe: soc, immat: veh.immat || "", email, days, status: "resend-echec", error: (await r.text().catch(() => "")).slice(0, 200) }); return;
      }
      bump(soc, "sent"); details.push({ societe: soc, immat: veh.immat || "", email, days, status: relance ? "relance-envoyee" : "1re-demande-envoyee" });
    } catch (e) {
      bump(soc, "failed"); details.push({ societe: soc, immat: veh.immat || "", email, days, status: "reseau-echec", error: String(e).slice(0, 200) });
    }
  };

  for (const veh of (vehicules as any[])) {
    const soc = String(veh.societe || "").trim();
    if (!soc) { details.push({ societe: "", immat: String(veh.immat || ""), email: "", days: 0, status: "sans-societe" }); continue; }   // jamais rattaché d'office à une autre
    if (onlySoc && soc !== onlySoc) continue;
    if (horsFlotte(veh.statut)) continue;
    // ⚠️ Ne PAS replier sur la config PXP : une société sans réglages enverrait alors ses e-mails sous
    // l'identité (expéditeur/logo/nom) de PXP → mélange d'identités entre clients. Config vide = repli
    // neutre plateforme (EMAIL_FROM, sans logo ni nom d'une autre société). PXP = société comme les autres.
    const data = cfgBySoc[soc] || {};
    const notif = (data.notif && typeof data.notif === "object") ? data.notif : {};
    const relanceJours = Math.max(1, Number(notif.releveKmRelanceJours) || 7);
    const excl = (data.kmSuiviExclus && typeof data.kmSuiviExclus === "object") ? data.kmSuiviExclus : {};
    if (excl[veh.id]) continue; // décoché du suivi km
    if (data.ignores && typeof data.ignores === "object" && data.ignores["veh:all:" + veh.id]) continue; // interrupteur « ignorer toutes les alertes »
    // ⚠️ ACTIVATION : la collecte mensuelle ne tourne QUE si une date d'activation est posée pour la
    // société (« Collecte active à partir du… »). Société non configurée = aucun envoi (garde-fou).
    if (!collecteActive(notif)) { bump(soc, "skipped"); details.push({ societe: soc, immat: veh.immat || "", email: "", days: 0, status: "collecte-inactive" }); continue; }

    const list = (reqByVeh[String(veh.id)] || []).filter((r) => !r.societe || String(r.societe).trim() === soc);   // véhicule repris d'une autre société : ses anciennes demandes ne comptent pas
    const startMs = collecteStart(notif, now);
    if (!reqs) { bump(soc, "skipped"); details.push({ societe: soc, immat: veh.immat || "", email: "", days: 0, status: "demandes-non-lues" }); continue; }
    // DÉCISION (logique PURE partagée collecte.mjs = miroir de l'aperçu client FP.kmCollecte.apercuCollecte).
    // ⚠️ On ne lit QUE km_requests (used_at) pour décider si c'est satisfait : une maj FACTURE (kmMajDates)
    // ne dispense PAS de la collecte (correctif du bug « déjà donné via facture mais relancé »… à l'envers :
    // ici au contraire une facture ne doit PAS stopper la collecte).
    const decision = decideCollecteAction({ reqsForVeh: list, collecteStartMs: startMs, nowMs: now, relanceJours });
    if (decision.action === "skip") {
      bump(soc, "skipped");
      details.push({ societe: soc, immat: veh.immat || "", email: "", days: decision.days || 0, status: decision.reason });
      continue;
    }
    const relance = decision.action === "relance";
    // Chauffeur + e-mail : une relance retourne au destinataire de la demande de CE cycle S'IL A TOUJOURS LE VÉHICULE (encore à son nom, et pas donné
    // depuis à un homonyme) ; sinon elle va au conducteur actuel, jamais à l'ancien.
    let chauffeur = String(veh.chauffeur || "");
    let email = "";
    if (relance) {
      const sentThis = list.filter((r) => r.sent_at && new Date(r.sent_at).getTime() >= startMs)
        .sort((a, b) => new Date(b.sent_at).getTime() - new Date(a.sent_at).getTime());
      const pend = sentThis[0];
      // Véhicule redonné depuis la demande (même à un homonyme), ou historique illisible : l'adresse de l'ancienne demande ne sert plus.
      const redonne = !affectations || !!pend && (affectations as any[]).some((a) => a.societe === soc && String(a.veh_id) === String(veh.id) && String(a.debut || "") >= String(pend.sent_at).slice(0, 10));
      const dest = destinataireRelance(redonne ? null : pend, veh.chauffeur, (a: string, b: string) => /\s/.test(a) && /\s/.test(b) ? normNomComplet(a) === normNomComplet(b) : normPrenom(a) === normPrenom(b));
      chauffeur = dest.chauffeur;
      email = cleanEmails([dest.email])[0] || cleanEmails([resolveEmail(chauffeur, condBySoc[soc] || [])])[0] || "";
    } else {
      email = cleanEmails([resolveEmail(chauffeur, condBySoc[soc] || [])])[0] || "";
    }
    if (!email) {
      bump(soc, "skipped");
      details.push({ societe: soc, immat: veh.immat || "", email: "", days: decision.days || 0, status: relance ? "sans-email-relance" : "sans-email" });
      continue;
    }
    await envoyer(veh, soc, data, email, chauffeur, relance, decision.days || 0, resolveCondLang(chauffeur, condBySoc[soc] || [], data));
  }

  // ============================================================================
  //  RAPPEL « VEILLE DE CONTRÔLE TECHNIQUE » — e-mail AUTO au conducteur (+ gestionnaire en copie).
  //  Déclenché par la MÊME tâche quotidienne (aucun réglage/secret supplémentaire). Fenêtre = 1 jour :
  //  on envoie quand l'échéance `prochain_ct` tombe DEMAIN (Europe/Paris) → au plus 1 envoi par échéance,
  //  donc pas besoin d'état anti-spam. Destinataires : le conducteur (résolu comme la relance km) + le
  //  gestionnaire (adresses d'envoi de la société : mailExpediteur + mailCopie) en copie. Isolé dans un
  //  try/catch : ne peut JAMAIS perturber la relance km ci-dessus. Une révision PLANIFIÉE (rdv garage ou
  //  tâche réelle datée) EST rappelée comme le CT ; seule la « prochaine révision » purement ESTIMÉE au km
  //  (tâche auto, échéance mouvante) reste hors de ce rappel — elle vit dans l'écran « Relances » manuel.
  const ctSummary: Record<string, { sent: number; skipped: number; failed: number }> = {};
  const ctBump = (soc: string, k: "sent" | "skipped" | "failed") => { (ctSummary[soc] || (ctSummary[soc] = { sent: 0, skipped: 0, failed: 0 }))[k]++; };
  const ctDetails: any[] = [];
  try {
    const parisYMD = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    const demain = parisYMD(new Date(now + 86400000));
    for (const veh of (vehicules as any[])) {
      const soc = String(veh.societe || "").trim();
      if (!soc || (onlySoc && soc !== onlySoc)) continue;
      if (horsFlotte(veh.statut)) continue;
      const data = cfgBySoc[soc] || {};
      // Échéances « demain » à rappeler pour ce véhicule, via la SOURCE UNIQUE partagée avec le test
      // (rappel-veille.mjs) : (1) le CONTRÔLE TECHNIQUE (colonne prochain_ct), (2) le RENDEZ-VOUS GARAGE
      // unique (settings.vehRdvGarage[vehId]), ET (3) les VRAIES tâches de garage datées demain
      // (settings.taches) — car vehRdvGarage ne garde qu'1 rdv/véhicule : un véhicule avec un rdv passé
      // (ex. pneus fait) perdait sinon le rappel de sa révision à venir, pourtant affichée à l'écran.
      // Les tâches AUTO (échéance = estimation mouvante) sont exclues : le rappel ne part que pour un vrai rdv.
      const targets: Array<{ motif: string }> = buildRappelTargets(veh, data, demain).map((motif) => ({ motif }));
      if (!targets.length) continue;
      const p = (data.profil && typeof data.profil === "object") ? data.profil : {};
      const condEmail = resolveEmail(String(veh.chauffeur || ""), condBySoc[soc] || []);
      // Nettoyage/validation (éclate les champs multi-adresses « a@x, b@y », extrait « Nom <email> »,
      // enlève les adresses mal formées) → une saisie bancale ne bloque plus tout le rappel.
      const toList = cleanEmails([condEmail, p.mailExpediteur, p.mailCopie]);
      if (!toList.length) { ctBump(soc, "skipped"); ctDetails.push({ societe: soc, immat: veh.immat || "", status: "aucun-destinataire" }); continue; }
      // Identité expéditeur scopée société (mirror `envoyer` / send-email), repli neutre plateforme.
      const { from, replyTo } = expediteurSociete(p, data.societe && data.societe.nom, envFrom);
      const logoUrl = /^https?:\/\//.test(String(p.logoUrl || "")) ? String(p.logoUrl) : "";
      const nomSoc = String((data.societe && data.societe.nom) || "").trim();
      const prenom = String(veh.chauffeur || "").trim().split(/\s+/)[0] || "";
      // Langue du conducteur (destinataire principal) — fr/en.
      const _lang = resolveCondLang(String(veh.chauffeur || ""), condBySoc[soc] || [], data);
      const dateFr = demain.split("-").reverse().join("/");
      // Un e-mail par motif dû demain (en pratique 1 seul ; CT + rdv le même jour = 2, rare).
      for (const tg of targets) {
        if (dryRun) { ctBump(soc, "sent"); ctDetails.push({ societe: soc, immat: veh.immat || "", to: toList, motif: tg.motif, status: "dry-run" }); continue; }
        // Conducteur non francophone → motif traduit (dico d'abord, IA pour un motif libre). Si la
        // traduction est INCERTAINE (échec IA), on ne part PAS en français en douce : on saute CE rappel
        // et on journalise une erreur exploitable (les autres rappels continuent). Consigne explicite.
        const _tr = await motifPourLangue(tg.motif, _lang, ANTHROPIC_KEY);
        if (!_tr.ok) {
          ctBump(soc, "skipped");
          ctDetails.push({ societe: soc, immat: veh.immat || "", to: toList, motif: tg.motif, status: "traduction-incertaine", error: (_tr.error || "motif non traduit (EN)").slice(0, 200) });
          continue;
        }
        const _motif = _tr.text;
        // GARDE ANTI-REJEU : clé par société + véhicule + date + FAMILLE (ct|garage), indépendante du
        // texte du motif/modèle → deux libellés du même rdv, une relance ou une exécution simultanée ne
        // peuvent pas doublonner. famille = CT si le motif d'origine est le contrôle technique, sinon garage.
        const _famille = normMotif(tg.motif) === normMotif("Contrôle technique") ? "ct" : "garage";
        const _dedupKey = "rdvveille:" + soc + ":" + String(veh.id) + ":" + demain + ":" + _famille;
        if (!(await claim(_dedupKey, soc))) {
          ctBump(soc, "skipped");
          ctDetails.push({ societe: soc, immat: veh.immat || "", to: toList, motif: tg.motif, status: "deja-envoye" });  // rappel déjà parti pour ce véhicule/jour/famille
          continue;
        }
        const mail = buildCtMail({ prenom, immat: veh.immat || "", marque: ((veh.marque || "") + " " + (veh.modele || "")).trim(), dateFr, dateIso: demain, nomSoc, logoUrl, lang: _lang, motif: _motif, modele: pickTxt(p.mailModeleRappelGarage, p.mailModeleRappelGarage_en, DEF_RAPPELGARAGE, DEF_RAPPELGARAGE_EN, _lang), objet: pickTxt(p.mailObjetRappelgarage, p.mailObjetRappelgarage_en, DEF_OBJ_RAPPELGARAGE, DEF_OBJ_RAPPELGARAGE_EN, _lang) });
        const payload: Record<string, unknown> = { from, to: toList, subject: mail.subject, html: mail.html, text: mail.text, headers: { "X-Parc-Pilot-Sent": "1" } };
        if (replyTo) payload.reply_to = replyTo;
        if (mail.ics) payload.attachments = [{ filename: "rendez-vous.ics", content: mail.ics, content_type: "text/calendar" }];
        // PDF du garage rattaché au véhicule (exception vehGarage OU règle garageParMarque) → joint au
        // rappel (Resend récupère l'URL via `path`). Même logique que FP.garages côté client (source unique).
        try {
          const normM = (m: string) => String(m || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
          const prest = Array.isArray(data.prestataires) ? data.prestataires : [];
          const vg = (data.vehGarage && typeof data.vehGarage === "object") ? data.vehGarage : {};
          const rm = (data.garageParMarque && typeof data.garageParMarque === "object") ? data.garageParMarque : {};
          const gid = vg[veh.id] || rm[normM(veh.marque)] || "";
          const g = gid ? prest.find((x: any) => x && x.id === gid) : null;
          // Fichier privé : lien signé, et seulement s'il est à cette société. Introuvable → le rappel part sans (son texte ne l'annonce pas).
          const lien = g && g.pdfUrl ? await lienPiece(String(g.pdfUrl), soc) : "";
          if (lien) {
            const att = { filename: String(g.pdfName || ((g.nom || "garage") + ".pdf")), path: lien };
            if (Array.isArray(payload.attachments)) (payload.attachments as any[]).push(att);
            else payload.attachments = [att];
          }
        } catch (_) {}
        try {
          const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
          if (!r.ok) { await releaseClaim(_dedupKey); ctBump(soc, "failed"); ctDetails.push({ societe: soc, immat: veh.immat || "", to: toList, motif: tg.motif, status: "resend-echec", error: (await r.text().catch(() => "")).slice(0, 200) }); }
          else { ctBump(soc, "sent"); ctDetails.push({ societe: soc, immat: veh.immat || "", to: toList, motif: tg.motif, status: "envoye" }); }
        } catch (e) { await releaseClaim(_dedupKey); ctBump(soc, "failed"); ctDetails.push({ societe: soc, immat: veh.immat || "", motif: tg.motif, status: "reseau-echec", error: String(e).slice(0, 200) }); }
      }
    }
  } catch (e) { ctDetails.push({ status: "exception", error: String(e).slice(0, 200) }); }

  if (!dryRun) {
    const _sum = (o: Record<string, { sent: number; skipped: number; failed: number }>) =>
      Object.values(o).reduce((a, x) => ({ sent: a.sent + (x.sent || 0), skipped: a.skipped + (x.skipped || 0), failed: a.failed + (x.failed || 0) }), { sent: 0, skipped: 0, failed: 0 });
    const km = _sum(summary), ct = _sum(ctSummary);
    await _logRun((km.failed + ct.failed) > 0 || nonLues.length ? "error" : "ok", { ...(nonLues.length ? { nonLues } : {}), kmSent: km.sent, kmSkipped: km.skipped, kmFailed: km.failed, ctSent: ct.sent, ctFailed: ct.failed });
  }
  return json({ ok: !nonLues.length, ...(nonLues.length ? { nonLues } : {}), dryRun, model: "collecte-mensuelle", summary, details, ctSummary, ctDetails });
});
