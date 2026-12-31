// ============================================================================
//  Parc Pilot — RÉSERVATION DE VÉHICULES (fonction PUBLIQUE)
//
//  Le gestionnaire partage un lien reserver.html?t=<token-société>. Les collègues (sans compte) :
//    • GET  ?t&debut&fin  → société + véhicules RÉSERVABLES et DISPONIBLES sur le créneau.
//    • POST {action:'submit', t, vehiculeId, debut, fin, nom, email, tel, motif}
//                          → re-vérifie la dispo CÔTÉ SERVEUR (anti double-réservation concurrente),
//                            insère la demande (reservations, statut 'en_attente'), prévient le
//                            gestionnaire (push + e-mail) et confirme la réception au demandeur.
//
//  ⚠️ PUBLIQUE (pas de compte). Sécurité = le TOKEN société secret du lien + service_role côté serveur
//     (l'anonyme n'écrit JAMAIS en direct dans la table — pas de policy anon). verify_jwt désactivé
//     (supabase/config.toml). La disponibilité fait AUTORITÉ ici, pas dans le navigateur.
//
//  Déploiement : automatique (GitHub Action au push sur main). Table reservations requise (migration).
// ============================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { expediteurPlateforme, expediteurSociete, fichierDeLaSociete } from "../_shared/societe.mjs";
import { instantParis, quandParis } from "../_shared/heure-paris.mjs";
import webpush from "npm:web-push@3.6.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
function admin() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}
function genId(p: string) { return p + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8); }
function clean(v: unknown, max = 200): string { return String(v == null ? "" : v).replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, max); }
function esc(s: string) { return String(s == null ? "" : s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] || c)); }
function ts(x: unknown): number | null { const d = new Date(String(x || "")); const t = d.getTime(); return isNaN(t) ? null : t; }
function statutNorm(s: unknown): string { return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim(); }
function nImmat(s: unknown): string { return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
const HORS = ["vendu", "vendue", "cede", "cédé", "cedee", "cédée", "hors service", "hors-service", "hs", "archive", "archivé", "archivée", "restitue", "restitué", "restituee", "restituée"];

// --- Photos véhicule pour le PORTAIL PUBLIC : URLs SIGNÉES côté serveur (bucket privé « scans »),
//     IMAGES uniquement, durée limitée. On n'expose JAMAIS les PDF (constats signés) ni d'autres documents,
//     et uniquement les photos des véhicules réservables de CETTE société (le handler filtre déjà). ---
const RE_IMG = /\.(jpe?g|png|webp|gif|heic|heif|avif)(\?|$)/i;
// Signe un lot d'URLs de stockage (groupées par bucket). Les URLs hors stockage (Drive/http) passent telles quelles.
async function signPhotos(db: ReturnType<typeof createClient>, urls: string[], societe: string, ttl = 3600): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const byBucket: Record<string, Array<{ u: string; path: string }>> = {};
  for (const u of urls) {
    if (!u) continue;
    const r = fichierDeLaSociete(u, societe); if (r === null) continue;   // fichier d'une autre société
    if (r) { (byBucket[r.bucket] = byBucket[r.bucket] || []).push({ u, path: r.path }); }
    else if (/^https?:\/\//.test(u)) out.set(u, u); // Drive / URL déjà publique
  }
  for (const bucket of Object.keys(byBucket)) {
    const arr = byBucket[bucket];
    try {
      const { data } = await db.storage.from(bucket).createSignedUrls(arr.map((x) => x.path), ttl);
      (data || []).forEach((d: { signedUrl?: string } | null, i: number) => { if (d && d.signedUrl) out.set(arr[i].u, d.signedUrl); });
    } catch { /* bucket inaccessible → on omet ces photos */ }
  }
  return out;
}

// Résout le token société → { societe, settings } (scan app_settings.data.reservationToken).
async function resoudreToken(db: ReturnType<typeof createClient>, token: string): Promise<{ societe: string; data: Record<string, unknown> } | null> {
  if (!token) return null;
  try {
    const { data } = await db.from("app_settings").select("id,data");
    const rows = Array.isArray(data) ? data : [];
    for (const r of rows as Array<{ id: string; data?: Record<string, unknown> }>) {
      const d = (r && r.data) || {};
      if (String(d.reservationToken || "") && String(d.reservationToken) === token) return { societe: String(r.id), data: d };
    }
  } catch { /* ignore */ }
  return null;
}

// Véhicules RÉSERVABLES d'une société (config settings.reservablesCfg = { vehicules:[ids], groupes:[clés] }).
// Par défaut (config absente) → AUCUN (activation volontaire requise, consigne).
function reservableIds(data: Record<string, unknown>, vehs: Array<Record<string, unknown>>): Set<string> {
  const cfg = (data.reservablesCfg && typeof data.reservablesCfg === "object") ? data.reservablesCfg as Record<string, unknown> : {};
  const ids = new Set<string>();
  const vehIds = Array.isArray(cfg.vehicules) ? cfg.vehicules.map(String) : [];
  const grps = Array.isArray(cfg.groupes) ? cfg.groupes.map(String) : [];
  vehIds.forEach((id) => ids.add(id));
  if (grps.length) {
    for (const v of vehs) {
      const vg = Array.isArray(v.groupes) ? (v.groupes as unknown[]).map(String) : [];
      if (vg.some((g) => grps.includes(g))) ids.add(String(v.id));
    }
  }
  return ids;
}

// Un véhicule est-il libre sur [d0,f0] ? Autorité serveur, croise TOUTES les sources d'occupation :
//   • statut (hors flotte / entretien / sinistre) + immobilisation manuelle ;
//   • table `reservations` : demandes EN ATTENTE + créneaux BLOQUÉS (les 'confirmee' vivent, elles,
//     dans settings.reservations → comptées ci-dessous, pas en double) ;
//   • settings.reservations : réservations CONFIRMÉES (liste de travail d'Emprunt véhicule), par plaque ;
//   • emprunts EN COURS (non rendus) : véhicule dehors, retour inconnu → indisponible.
function vehiculeLibre(v: Record<string, unknown>, data: Record<string, unknown>, resas: Array<Record<string, unknown>>, emprunts: Array<Record<string, unknown>>, vehId: string, immat: string, d0: number, f0: number): boolean {
  const st = statutNorm(v.statut);
  if (HORS.includes(st) || st === "entretien" || st === "sinistre") return false;
  try {
    const imm = (data.vehImmobilise && typeof data.vehImmobilise === "object") ? (data.vehImmobilise as Record<string, { since?: string; leveLe?: string }>)[vehId] : null;
    if (imm && imm.since && !imm.leveLe) return false;
  } catch { /* ignore */ }
  const ni = nImmat(immat || v.immat);
  // 1) Table `reservations` — seules les demandes en attente et les blocages manuels tiennent le créneau.
  for (const r of resas) {
    if (String(r.vehicule_id || "") !== vehId) continue;
    if (r.deleted_at) continue;
    const s = statutNorm(r.statut);
    if (s !== "en_attente" && s !== "bloc") continue;
    const rd = ts(r.debut), rf = ts(r.fin);
    if (rd == null || rf == null) continue;
    if (d0 < rf && f0 > rd) return false;   // chevauchement
  }
  // 2) Réservations CONFIRMÉES internes (settings.reservations), rapprochées par plaque normalisée.
  try {
    const internal = Array.isArray(data.reservations) ? data.reservations as Array<Record<string, unknown>> : [];
    for (const r of internal) {
      if (!ni || nImmat(r.vehicule) !== ni) continue;
      const rd = instantParis(r.debut, r.heureDebut, false), rf = instantParis(r.fin || r.debut, r.heureFin, true);
      if (rd == null || rf == null) continue;
      if (d0 < rf && f0 > rd) return false;
    }
  } catch { /* ignore */ }
  // 3) Emprunt EN COURS (non rendu) → véhicule dehors, retour inconnu → indisponible sur tout créneau.
  try {
    for (const e of emprunts) {
      if (!ni || nImmat(e.vehicule) !== ni) continue;
      if (!e.date_retour) return false;
    }
  } catch { /* ignore */ }
  return true;
}

// ─── Push + e-mail au(x) gestionnaire(s) (repris de offre-achat) ───
let _vapid: boolean | null = null;
function vapidReady(): boolean {
  if (_vapid !== null) return _vapid;
  const pub = Deno.env.get("VAPID_PUBLIC_KEY") || "", priv = Deno.env.get("VAPID_PRIVATE_KEY") || "";
  const subj = Deno.env.get("VAPID_SUBJECT") || "mailto:contact@parc-pilot.fr";
  if (!pub || !priv) { _vapid = false; return false; }
  try { webpush.setVapidDetails(subj, pub, priv); _vapid = true; } catch { _vapid = false; }
  return _vapid;
}
async function sendPush(db: ReturnType<typeof createClient>, societe: string, payload: { title: string; body: string; url?: string; tag?: string }) {
  try {
    if (!vapidReady()) return;
    const { data } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("societe", societe);
    if (!Array.isArray(data) || !data.length) return;
    const body = JSON.stringify({ title: payload.title || "Parc Pilot", body: payload.body || "", url: payload.url || "./pages/emprunts.html", tag: payload.tag, icon: "./assets/icons/icon-192.png" });
    await Promise.all((data as Array<Record<string, string>>).map(async (s) => {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body); }
      catch (e) { const c = e && (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) { try { await db.from("push_subscriptions").delete().eq("id", s.id); } catch { /* ignore */ } } }
    }));
  } catch { /* best-effort */ }
}
async function societeConfig(db: ReturnType<typeof createClient>, societe: string, data: Record<string, unknown>): Promise<{ from: string; replyTo: string; to: string[]; nomSoc: string }> {
  const envFrom = expediteurPlateforme(Deno.env.get("EMAIL_FROM"));
  const p = (data.profil && typeof data.profil === "object") ? data.profil as Record<string, unknown> : {};
  const exp = String(p.mailExpediteur || "").trim();
  const copie = String(p.mailCopie || "").trim();
  const to = Array.from(new Set([exp, copie].filter(Boolean)));
  let nomSoc = String((data.societe && (data.societe as Record<string, unknown>).nom) || "").replace(/[<>"]/g, "").trim();
  if (/^parc\s*pilot$/i.test(nomSoc)) nomSoc = "";
  return { ...expediteurSociete(p, nomSoc, envFrom), to, nomSoc };
}
async function sendEmail(key: string, from: string, to: string[], subject: string, html: string, text: string, replyTo?: string) {
  if (!key || !to.length) return;
  const payload: Record<string, unknown> = { from, to, subject, html, text };
  if (replyTo) payload.reply_to = replyTo;
  try { await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(payload) }); } catch { /* best-effort */ }
}
function mailWrap(titre: string, corps: string, lang = "fr"): string {
  const ppLogo = '<span style="font-weight:900;font-style:italic;font-size:16px;color:#ffffff">Parc</span><span>&#160;</span><span style="font-weight:900;font-style:italic;font-size:16px;color:#F97316">Pilot</span>';
  return '<!DOCTYPE html><html lang="' + lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="color-scheme" content="only light"><meta name="supported-color-schemes" content="only light"></head>'
    + '<body style="margin:0;padding:0;background:#EEF2F7;color:#0F1E3D">'
    + '<div style="font-family:Inter,-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:480px;margin:0 auto">'
    + '<div style="background-color:#0B1220;background-image:linear-gradient(135deg,#0B1220,#1E293B);color:#fff;padding:20px 22px;border-radius:14px 14px 0 0">'
    + '<div>' + ppLogo + '</div><div style="font-size:19px;font-weight:800;font-style:italic;margin-top:14px">' + titre + '</div></div>'
    + '<div style="height:4px;background:#F97316;line-height:4px;font-size:0">&nbsp;</div>'
    + '<div style="border:1px solid #E7EBF0;border-top:none;padding:20px;border-radius:0 0 14px 14px">' + corps + '</div></div></body></html>';
}

// Messages d'erreur renvoyés au visiteur, bilingues (FR/EN). La langue vient de ?lang= (page publique)
// puis, en POST, de body.lang. Repli FR. Pour que l'erreur suive la langue choisie, reserver.html ajoute
// &lang=<fr|en> à ses requêtes GET et envoie lang dans le POST.
const ERRT: Record<string, Record<string, string>> = {
  fr: {
    service: "Service indisponible (configuration serveur).",
    lienGet: "Lien de réservation invalide ou désactivé.",
    reqInvalide: "Requête invalide.",
    actionInconnue: "Action inconnue.",
    lienPost: "Lien invalide ou désactivé.",
    creneauManque: "Créneau ou véhicule manquant.",
    finAvant: "La fin doit être après le début.",
    nomRequis: "Nom et prénom requis.",
    emailInvalide: "E-mail invalide.",
    contactRequis: "Indiquez un e-mail ou un téléphone pour qu'on puisse vous répondre.",
    vehNonPropose: "Ce véhicule n'est pas proposé à la réservation.",
    vehPris: "Désolé, ce véhicule vient d'être pris sur ce créneau. Choisissez un autre créneau ou véhicule.",
    echecEnreg: "Échec de l'enregistrement. Réessayez.",
    methode: "Méthode non autorisée.",
    serveur: "Erreur serveur.",
  },
  en: {
    service: "Service unavailable (server configuration).",
    lienGet: "Reservation link invalid or disabled.",
    reqInvalide: "Invalid request.",
    actionInconnue: "Unknown action.",
    lienPost: "Link invalid or disabled.",
    creneauManque: "Missing time slot or vehicle.",
    finAvant: "The end must be after the start.",
    nomRequis: "First and last name required.",
    emailInvalide: "Invalid email.",
    contactRequis: "Enter an email or a phone number so we can reply.",
    vehNonPropose: "This vehicle is not offered for booking.",
    vehPris: "Sorry, this vehicle was just taken for this slot. Choose another slot or vehicle.",
    echecEnreg: "Save failed. Please try again.",
    methode: "Method not allowed.",
    serveur: "Server error.",
  },
};
function errMsg(key: string, lang: string): string {
  const l = (lang === "en") ? "en" : "fr";
  return (ERRT[l] && ERRT[l][key]) || ERRT.fr[key] || key;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const db = admin();
  // Langue de la réponse d'erreur : ?lang= au départ (sera affinée par body.lang en POST).
  let reqLang = "fr";
  try { const _u = new URL(req.url); if (String(_u.searchParams.get("lang") || "").toLowerCase() === "en") reqLang = "en"; } catch (_) { /* défaut fr */ }
  if (!db) return json({ error: errMsg("service", reqLang) }, 500);

  try {
    // ---------- GET : société + véhicules réservables disponibles sur le créneau ----------
    if (req.method === "GET") {
      const url = new URL(req.url);
      const token = clean(url.searchParams.get("t") || "", 120);
      const ctx = await resoudreToken(db, token);
      if (!ctx) return json({ error: errMsg("lienGet", reqLang) }, 404);
      const cfg = await societeConfig(db, ctx.societe, ctx.data);
      const d0 = ts(url.searchParams.get("debut")), f0 = ts(url.searchParams.get("fin"));

      const { data: vehsRaw } = await db.from("vehicules").select("id,immat,marque,modele,categorie,carburant,boite,photo_url,groupes,statut").eq("societe", ctx.societe);
      const vehs = Array.isArray(vehsRaw) ? vehsRaw as Array<Record<string, unknown>> : [];
      const okIds = reservableIds(ctx.data, vehs);
      let resas: Array<Record<string, unknown>> = [];
      let emprunts: Array<Record<string, unknown>> = [];
      if (d0 != null && f0 != null) {
        const { data: r } = await db.from("reservations").select("vehicule_id,debut,fin,statut,deleted_at").eq("societe", ctx.societe); resas = Array.isArray(r) ? r as Array<Record<string, unknown>> : [];
        const { data: em } = await db.from("emprunts").select("vehicule,date_retour").eq("societe", ctx.societe); emprunts = Array.isArray(em) ? em as Array<Record<string, unknown>> : [];
      }

      const avail = vehs.filter((v) => okIds.has(String(v.id)))
        .filter((v) => (d0 != null && f0 != null) ? vehiculeLibre(v, ctx.data, resas, emprunts, String(v.id), String(v.immat || ""), d0, f0) : !HORS.includes(statutNorm(v.statut)));

      // Photos : photo principale + photos d'ÉTAT DES LIEUX (images), des véhicules disponibles → signées.
      const availIds = avail.map((v) => String(v.id));
      const photosByVeh: Record<string, string[]> = {};
      if (availIds.length) {
        try {
          const { data: docs } = await db.from("documents").select("vehicule_id,type,url").eq("societe", ctx.societe).in("vehicule_id", availIds);
          (Array.isArray(docs) ? docs : []).forEach((d: Record<string, unknown>) => {
            const u = String(d.url || "");
            if (statutNorm(d.type) === "etat-des-lieux" && RE_IMG.test(u)) {
              const id = String(d.vehicule_id);
              (photosByVeh[id] = photosByVeh[id] || []).push(u);
            }
          });
        } catch { /* ignore */ }
      }
      const CAP = 12; // on borne le nombre de photos par véhicule (réponse légère)
      const toSign: string[] = [];
      avail.forEach((v) => {
        const id = String(v.id);
        const main = String(v.photo_url || "");
        const arr: string[] = [];
        if (main && (RE_IMG.test(main) || /^https?:\/\//.test(main))) arr.push(main); // photo principale en 1er
        (photosByVeh[id] || []).forEach((u) => { if (arr.indexOf(u) < 0) arr.push(u); });
        photosByVeh[id] = arr.slice(0, CAP);
        photosByVeh[id].forEach((u) => { if (toSign.indexOf(u) < 0) toSign.push(u); });
      });
      const signed = await signPhotos(db, toSign, ctx.societe);

      const list = avail.map((v) => {
        const photos = (photosByVeh[String(v.id)] || []).map((u) => signed.get(u) || "").filter(Boolean);
        return { id: v.id, immat: v.immat || "", marque: v.marque || "", modele: v.modele || "", categorie: v.categorie || "", carburant: v.carburant || "", boite: v.boite || "", photoUrl: photos[0] || "", photos };
      });
      return json({ ok: true, societe: cfg.nomSoc || "", vehicules: list, total: okIds.size });
    }

    // ---------- POST : demande de réservation ----------
    if (req.method === "POST") {
      let body: Record<string, unknown> = {};
      try { body = await req.json(); } catch { return json({ error: errMsg("reqInvalide", reqLang) }, 400); }
      // La langue du demandeur (body.lang) affine la langue des messages d'erreur.
      if (String(body.lang || "").toLowerCase() === "en") reqLang = "en";
      if (String(body.action || "") !== "submit") return json({ error: errMsg("actionInconnue", reqLang) }, 400);
      const token = clean(body.t, 120);
      const ctx = await resoudreToken(db, token);
      if (!ctx) return json({ error: errMsg("lienPost", reqLang) }, 404);

      const vehId = clean(body.vehiculeId, 80);
      const d0 = ts(body.debut), f0 = ts(body.fin);
      const nom = clean(body.nom, 120), email = clean(body.email, 160), tel = clean(body.tel, 40), motif = clean(body.motif, 400);
      // Langue choisie par le demandeur (déjà appliquée à reqLang ci-dessus) ; réutilisée pour l'e-mail.
      const lang = reqLang;
      if (!vehId || d0 == null || f0 == null) return json({ error: errMsg("creneauManque", reqLang) }, 400);
      if (f0 <= d0) return json({ error: errMsg("finAvant", reqLang) }, 400);
      // E-mail FACULTATIF (comme le téléphone) : on exige le nom + AU MOINS un moyen de contact
      // (e-mail valide OU téléphone) pour que le gestionnaire puisse répondre (WhatsApp/SMS/e-mail).
      if (!nom) return json({ error: errMsg("nomRequis", reqLang) }, 400);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: errMsg("emailInvalide", reqLang) }, 400);
      if (!email && !tel) return json({ error: errMsg("contactRequis", reqLang) }, 400);

      // Véhicule de CETTE société, réservable, et LIBRE (autorité serveur, anti-concurrence).
      const { data: vehsRaw, error: vehErr } = await db.from("vehicules").select("id,immat,marque,modele,groupes,statut").eq("societe", ctx.societe);
      const vehs = Array.isArray(vehsRaw) ? vehsRaw as Array<Record<string, unknown>> : [];
      if (vehErr) return json({ error: errMsg("echecEnreg", reqLang) }, 503);
      const veh = vehs.find((v) => String(v.id) === vehId);
      if (!veh || !reservableIds(ctx.data, vehs).has(vehId)) return json({ error: errMsg("vehNonPropose", reqLang) }, 400);
      const { data: r, error: rErr } = await db.from("reservations").select("vehicule_id,debut,fin,statut,deleted_at").eq("societe", ctx.societe);
      const resas = Array.isArray(r) ? r as Array<Record<string, unknown>> : [];
      const { data: em, error: emErr } = await db.from("emprunts").select("vehicule,date_retour").eq("societe", ctx.societe);
      const emprunts = Array.isArray(em) ? em as Array<Record<string, unknown>> : [];
      // Base muette : une liste non lue n'est pas une liste vide → on ne réserve pas.
      if (rErr || emErr) return json({ error: errMsg("echecEnreg", reqLang) }, 503);
      if (!vehiculeLibre(veh, ctx.data, resas, emprunts, vehId, String(veh.immat || ""), d0, f0)) return json({ error: errMsg("vehPris", reqLang) }, 409);

      const rec = {
        id: genId("RES"), societe: ctx.societe, vehicule_id: vehId, immat: String(veh.immat || ""),
        demandeur_nom: nom, demandeur_email: email, demandeur_tel: tel, motif,
        debut: new Date(d0).toISOString(), fin: new Date(f0).toISOString(),
        statut: "en_attente", verifie: false, source: "public",
      };
      // LE GUICHET : la base revérifie ET enregistre d'un seul coup (deux demandes au même instant : une seule passe).
      // Fonction pas encore dans la base → ancien chemin (vérification ci-dessus, puis ajout).
      const g = await db.rpc("fp_reserver", { p_societe: ctx.societe, p_type: "demande", p_resa: rec });
      if (g.error && /^(PGRST202|42883)$/.test(String(g.error.code || ""))) {
        const ins = await db.from("reservations").insert(rec);
        if (ins.error) return json({ error: errMsg("echecEnreg", reqLang) }, 500);
      } else if (g.error || !g.data) return json({ error: errMsg("echecEnreg", reqLang) }, 503);
      else if (!g.data.ok) return g.data.motif === "pris" ? json({ error: errMsg("vehPris", reqLang) }, 409) : json({ error: errMsg("echecEnreg", reqLang) }, 500);

      const vehLbl = [veh.marque, veh.modele].filter(Boolean).join(" ") || String(veh.immat || "le véhicule");
      const per = quandParis(d0) + " → " + quandParis(f0);
      // Notifie le(s) gestionnaire(s)
      await sendPush(db, ctx.societe, { title: "🚗 Nouvelle demande de réservation", body: nom + " — " + vehLbl + " (" + per + ")", url: "./pages/emprunts.html", tag: "resa-" + rec.id });
      const key = Deno.env.get("RESEND_API_KEY") || "";
      const cfg = await societeConfig(db, ctx.societe, ctx.data);
      if (cfg.to.length) {
        const corps = '<p style="margin:0 0 12px;line-height:1.55"><b>' + esc(nom) + '</b> demande à réserver :</p>'
          + '<div style="background:#f8fafc;border-radius:10px;padding:11px 14px;margin:0 0 12px;font-size:13px;color:#334155">🚗 <b>' + esc(vehLbl) + '</b> · ' + esc(String(veh.immat || "")) + '<br>📅 ' + esc(per) + (motif ? '<br>📝 ' + esc(motif) : '') + '</div>'
          + '<p style="margin:0 0 4px;font-size:13px">Contact : ' + esc([email, tel].filter(Boolean).join(" · ") || "—") + '</p>'
          + '<p style="margin:14px 0 0;font-size:12px;color:#64748b">À valider dans <b>Parc Pilot → Emprunt véhicule → Réservations</b>.</p>';
        await sendEmail(key, cfg.from, cfg.to, "Demande de réservation — " + vehLbl, mailWrap("🚗 Demande de réservation", corps), nom + " demande à réserver " + vehLbl + " (" + per + "). À valider dans Parc Pilot.", cfg.replyTo || email);
      }
      // Confirme la réception au demandeur — UNIQUEMENT s'il a laissé un e-mail (désormais facultatif).
      // Dans la LANGUE qu'il a choisie sur la page publique (FR/EN) : corps, objet, titre, texte et date localisés.
      if (key && email) {
        const perReq = quandParis(d0, lang) + " → " + quandParis(f0, lang);
        const prenom = esc(nom.split(" ")[0] || "");
        const corpsD = lang === "en"
          ? '<p style="margin:0 0 12px;line-height:1.55">Hi ' + prenom + ',</p>'
            + '<p style="margin:0 0 12px;line-height:1.55">Your booking request has been received:</p>'
            + '<div style="background:#f8fafc;border-radius:10px;padding:11px 14px;margin:0 0 12px;font-size:13px;color:#334155">🚗 <b>' + esc(vehLbl) + '</b><br>📅 ' + esc(perReq) + '</div>'
            + '<p style="margin:0;line-height:1.55">It is <b>awaiting approval</b> by the manager. You\'ll get a confirmation as soon as it\'s accepted.</p>'
          : '<p style="margin:0 0 12px;line-height:1.55">Bonjour ' + prenom + ',</p>'
            + '<p style="margin:0 0 12px;line-height:1.55">Ta demande de réservation a bien été reçue :</p>'
            + '<div style="background:#f8fafc;border-radius:10px;padding:11px 14px;margin:0 0 12px;font-size:13px;color:#334155">🚗 <b>' + esc(vehLbl) + '</b><br>📅 ' + esc(perReq) + '</div>'
            + '<p style="margin:0;line-height:1.55">Elle est <b>en attente de validation</b> par le gestionnaire. Tu recevras une confirmation dès qu\'elle est acceptée.</p>';
        const subjReq = lang === "en" ? ("Your booking request — " + vehLbl) : ("Votre demande de réservation — " + vehLbl);
        const titleReq = lang === "en" ? "🚗 Request received" : "🚗 Demande reçue";
        const textReq = lang === "en"
          ? ("Your booking request for " + vehLbl + " (" + perReq + ") is awaiting approval.")
          : ("Ta demande de réservation de " + vehLbl + " (" + perReq + ") est en attente de validation.");
        await sendEmail(key, cfg.from, [email], subjReq, mailWrap(titleReq, corpsD, lang), textReq, cfg.replyTo || "");
      }
      return json({ ok: true });
    }

    return json({ error: errMsg("methode", reqLang) }, 405);
  } catch (e) {
    return json({ error: (e && (e as Error).message) || errMsg("serveur", reqLang) }, 500);
  }
});
