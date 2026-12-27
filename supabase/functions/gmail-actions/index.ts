// ============================================================================
//  Parc Pilot — AUTOMATISATION GMAIL : moteur serveur (lecture → tri → file « À vérifier »)
// ============================================================================
//  Lit les NOUVEAUX mails de chaque boîte connectée (boîte principale + libellé
//  « Parc Pilot », même archivés), les TRIE avec le moteur partagé (_shared/triage.mjs),
//  et écrit des PROPOSITIONS dans la file gmail_a_verifier. ⚠️ NE MODIFIE JAMAIS un
//  dossier : il ne fait que proposer. L'exécution reste humaine (écran « À vérifier »)
//  et reprend les parcours manuels FP.* (Phase 5).
//
//  SÉCURITÉ / GARDES :
//   • DORMANT par défaut : le mode 'run' ne fait rien tant que GMAIL_ACTIONS_ENABLED
//     n'est pas posé (= '1'/'true'). Déployer la fonction n'a donc aucun effet.
//   • 'simulate' : classe des messages FICTIFS fournis dans la requête et renvoie les
//     propositions SANS rien écrire (pour valider le tri avant toute reprise réelle).
//   • Auth : en-tête x-cron-secret (GMAIL_ACTIONS_SECRET ou KM_RELANCE_SECRET) OU JWT CEO.
//   • Jeton Gmail (refresh_token) et clés restent CÔTÉ SERVEUR. Scope lecture seule.
//   • Idempotence : table gmail_traites (claim) → un messageId traité une seule fois ;
//     une nouvelle réponse (nouveau messageId) reste traitable. Insertion de la
//     proposition en upsert(id) ignore-duplicates → aucun doublon même en cas de relance.
//
//  Actions (POST { action }):
//   • 'status'   → { ok, configured, enabled }
//   • 'simulate' → { ok, simulate:true, results:[{id, decision, proposal}] }  (aucune écriture)
//   • 'run'      → lit Gmail + remplit la file (exige enabled). { ok, run:true, par_societe:[…] }
// ============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { T } from "../_shared/triage.mjs";
import { R } from "../_shared/regles-mails.mjs";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

// --- échange refresh_token → access_token (lecture seule), comme gmail-read ---
async function accessTokenFrom(refresh: string, clientId: string, clientSecret: string): Promise<string> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refresh, grant_type: "refresh_token" }),
  });
  const d = await r.json().catch(() => null) as Record<string, unknown> | null;
  if (!r.ok || !d || !d.access_token) throw new Error("Jeton Google invalide ou révoqué.");
  return String(d.access_token);
}

function headerOf(headers: Array<{ name?: string; value?: string }> | undefined, name: string): string {
  const h = (headers || []).find((x) => (x.name || "").toLowerCase() === name.toLowerCase());
  return (h && h.value) ? String(h.value) : "";
}
function emailOf(from: string): string {
  const m = /<([^>]+)>/.exec(from || ""); if (m) return m[1].trim();
  const m2 = /([^\s<>]+@[^\s<>]+)/.exec(from || ""); return m2 ? m2[1].trim() : "";
}
// Collecte des pièces jointes = collecteur UNIQUE partagé T.collectPieces (PDF + images + Office + ZIP).
//  (L'ancien collectPdfs local, limité au PDF, a été retiré — source de vérité centralisée dans triage.mjs.)
// Décodage base64url (corps Gmail) → texte UTF-8.
function b64urlToText(data: string): string {
  try {
    const b64 = String(data).replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8").decode(bytes);
  } catch (_) { return ""; }
}
// deno-lint-ignore no-explicit-any
function collectBody(payload: any, acc: { plain: string[]; html: string[] }): void {
  if (!payload || typeof payload !== "object") return;
  const mt = String(payload.mimeType || "");
  const data = payload.body && payload.body.data;
  if (data) {
    if (mt === "text/plain") acc.plain.push(b64urlToText(String(data)));
    else if (mt === "text/html") acc.html.push(b64urlToText(String(data)));
  }
  const parts = Array.isArray(payload.parts) ? payload.parts : [];
  for (const p of parts) collectBody(p, acc);
}
// CORPS COMPLET du mail (texte) — ⚠️ le snippet Gmail ne donne que ~100 caractères : une plaque / un
// « véhicule » plus bas dans le corps était invisible pour le tri. On privilégie text/plain, repli HTML nettoyé.
// deno-lint-ignore no-explicit-any
function bodyTextOf(payload: any): string {
  const acc = { plain: [] as string[], html: [] as string[] };
  collectBody(payload, acc);
  let txt = acc.plain.join("\n").trim();
  if (!txt && acc.html.length) {
    txt = acc.html.join("\n")
      .replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&#39;/g, "'").replace(/&quot;/gi, '"')
      .replace(/\s+/g, " ").trim();
  }
  return txt.slice(0, 8000);
}
// deno-lint-ignore no-explicit-any
function parseFull(msg: any) {
  const payload = (msg && msg.payload) || {};
  const headers = payload.headers || [];
  const from = headerOf(headers, "From");
  const pdfs = T.collectPieces(payload) as Array<{ filename: string; attachmentId: string; size: number; mimeType?: string; kind?: string; analysable?: boolean }>;
  let dateISO: string | null = null;
  const intd = msg && msg.internalDate ? Number(msg.internalDate) : NaN;
  if (!isNaN(intd)) { try { dateISO = new Date(intd).toISOString(); } catch (_) { dateISO = null; } }
  return {
    id: String((msg && msg.id) || ""), threadId: String((msg && msg.threadId) || ""),
    from, fromEmail: emailOf(from), subject: headerOf(headers, "Subject"),
    snippet: String((msg && msg.snippet) || ""), bodyText: bodyTextOf(payload), dateISO,
    headers: { references: headerOf(headers, "References"), inReplyTo: headerOf(headers, "In-Reply-To") },
    labels: Array.isArray(msg && msg.labelIds) ? msg.labelIds : [],
    // Marqueur « envoyé par Parc Pilot » (en-tête posé par send-email / km-relance) → la copie reçue est
    // exclue de la file « À vérifier » (par message, pas par adresse/objet). Cf. triage T.classify.
    ppOutgoing: !!headerOf(headers, "X-Parc-Pilot-Sent"),
    pdfs, hasPdf: pdfs.length > 0,
  };
}

// ── LECTURE IA DE LA PLAQUE DANS LE PDF ──────────────────────────────────────────────────────────────
//  Quand un mail avec PDF a été « ignoré » (aucune plaque dans l'objet/corps/nom de PDF) et reste un
//  candidat flotte plausible (T.besoinLecturePdf), on fait LIRE le PDF par l'IA (Anthropic, même clé que
//  scan-doc) pour n'en extraire QUE les plaques, et on ne garde QUE celles CONNUES de la société. Le mail
//  n'entre dans la file que si une plaque connue est réellement lue → les mails hors flotte restent dehors.
//  Best-effort, borné (taille PDF, 1re pièce) : toute erreur ⇒ null (comportement d'avant).
const ANTHROPIC_PLAQUE_MODELS = (Deno.env.get("ANTHROPIC_MODEL") || "claude-haiku-5-5,claude-haiku-4-5-20251001,claude-3-5-sonnet-20241022,claude-3-5-sonnet-latest").split(",").map((s) => s.trim()).filter(Boolean);
const PLAQUE_PROMPT = "Tu lis un document de flotte automobile (facture, rapport de contrôle, courrier). Donne UNIQUEMENT un objet JSON { \"plaques\": [ ... ] } listant TOUTES les plaques d'immatriculation françaises visibles (format AA-123-BB ou variantes). N'invente rien : si aucune plaque, renvoie { \"plaques\": [] }. Aucun texte autour du JSON.";

async function fetchAttachmentBase64(access: string, messageId: string, attachmentId: string, maxBytes: number): Promise<string | null> {
  try {
    const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`, { headers: { Authorization: `Bearer ${access}` } });
    if (!r.ok) return null;
    const j = await r.json().catch(() => null) as Record<string, unknown> | null;
    const data = j && typeof j.data === "string" ? j.data : "";
    if (!data) return null;
    // base64url → base64 standard (attendu par Anthropic). Borne de taille (approx. 4/3 en base64).
    const b64 = data.replace(/-/g, "+").replace(/_/g, "/");
    if (b64.length > Math.ceil(maxBytes * 1.37)) return null;
    return b64;
  } catch (_) { return null; }
}

// Renvoie la plaque CONNUE (format d'origine) lue dans le PDF OU l'IMAGE, ou null. `knownByNorm` = Map(normImmat → immat).
async function plaqueConnueDansPdf(
  access: string, messageId: string, pdfs: Array<{ filename: string; attachmentId: string; size: number; mimeType?: string; kind?: string; analysable?: boolean }>,
  knownByNorm: Map<string, string>, anthropicKey: string,
): Promise<string | null> {
  if (!anthropicKey || !pdfs || !pdfs.length || !knownByNorm.size) return null;
  const MAX = 9 * 1024 * 1024; // ~9 Mo : au-delà on ne lit pas (coût/latence)
  // On ne lit que les pièces ANALYSABLES par la vision IA (PDF + images raster) ; HEIC/TIFF/Office/Archive exclus.
  const lisibles = pdfs.filter((p) => p.attachmentId && (p.analysable !== false) && (p.kind === "pdf" || p.kind === "image" || (!p.kind && /\.pdf$/i.test(p.filename || ""))));
  for (const pj of lisibles.slice(0, 2)) {
    if (pj.size && pj.size > MAX) continue;
    const b64 = await fetchAttachmentBase64(access, messageId, pj.attachmentId, MAX);
    if (!b64) continue;
    // Bloc Anthropic adapté au format : image → { type:image }, sinon document (PDF).
    const kind = pj.kind || (/\.pdf$/i.test(pj.filename || "") ? "pdf" : "pdf");
    const mt = String(pj.mimeType || "").toLowerCase();
    const docBlock = kind === "image"
      ? { type: "image", source: { type: "base64", media_type: (/^image\/(jpeg|png|webp|gif)$/.test(mt) ? mt : "image/jpeg"), data: b64 } }
      : { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } };
    for (const model of ANTHROPIC_PLAQUE_MODELS) {
      try {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": anthropicKey, "anthropic-version": "2023-06-01" },
          body: JSON.stringify({
            model, max_tokens: 400,
            messages: [{ role: "user", content: [
              docBlock,
              { type: "text", text: PLAQUE_PROMPT },
            ] }],
          }),
        });
        if (res.status === 404) continue; // modèle absent → suivant
        if (!res.ok) break;               // autre erreur → abandon pour ce PDF
        const j = await res.json().catch(() => null) as Record<string, unknown> | null;
        // deno-lint-ignore no-explicit-any
        const blocks: Array<Record<string, unknown>> = Array.isArray((j as any)?.content) ? (j as any).content : [];
        const txt = blocks.map((b) => (b && b.type === "text" ? String(b.text || "") : "")).join(" ");
        const mJson = txt.match(/\{[\s\S]*\}/);
        let plaques: string[] = [];
        if (mJson) { try { const o = JSON.parse(mJson[0]); if (Array.isArray(o.plaques)) plaques = o.plaques.map((x: unknown) => String(x)); } catch (_) { /* ignore */ } }
        if (!plaques.length) { const m2 = txt.match(/\b[A-Z]{2}[-\s]?\d{3}[-\s]?[A-Z]{2}\b/gi); if (m2) plaques = m2; }
        for (const p of plaques) { const k = T.normImmat(p); if (k.length >= 5 && knownByNorm.has(k)) return knownByNorm.get(k) as string; }
        break; // IA a répondu (plaques lues mais aucune connue) → inutile d'essayer un autre modèle
      } catch (_) { /* modèle suivant */ }
    }
  }
  return null;
}

// --- Notification PUSH (Web Push / VAPID) — MÊME mécanisme que l'EDL et le scan QR (km-collect, edl-sign).
//     Lit push_subscriptions de la société et envoie. Best-effort : si les clés VAPID manquent ou l'envoi
//     échoue, la synchronisation réussit quand même (jamais bloquante).
let _vapidReady: boolean | null = null;
function vapidReady(): boolean {
  if (_vapidReady !== null) return _vapidReady;
  const pub = Deno.env.get("VAPID_PUBLIC_KEY") || "";
  const priv = Deno.env.get("VAPID_PRIVATE_KEY") || "";
  const subj = Deno.env.get("VAPID_SUBJECT") || "mailto:contact@parc-pilot.fr";
  if (!pub || !priv) { _vapidReady = false; return false; }
  try { webpush.setVapidDetails(subj, pub, priv); _vapidReady = true; }
  catch { _vapidReady = false; }
  return _vapidReady;
}
async function sendPush(
  db: ReturnType<typeof createClient>,
  societe: string,
  payload: { title: string; body: string; url?: string; tag?: string },
) {
  try {
    if (!vapidReady()) return;
    const soc = societe || "PXP";
    const { data } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("societe", soc);
    if (!Array.isArray(data) || !data.length) return;
    const body = JSON.stringify({
      title: payload.title || "Parc Pilot",
      body: payload.body || "",
      url: payload.url || "./pages/notifications.html",
      tag: payload.tag || undefined,
      icon: "./assets/icons/icon-192.png",
    });
    await Promise.all((data as Array<Record<string, string>>).map(async (s) => {
      const sub = { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } };
      try {
        await webpush.sendNotification(sub, body);
      } catch (e) {
        // 404/410 = abonnement expiré (appareil désinstallé / permission retirée) → on le supprime.
        const code = e && (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          try { await db.from("push_subscriptions").delete().eq("id", s.id); } catch { /* ignore */ }
        }
      }
    }));
  } catch { /* push best-effort : ne bloque jamais la synchro */ }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const SUPA = Deno.env.get("SUPABASE_URL");
  const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!SUPA || !SERVICE) return json({ error: "Configuration serveur incomplète." }, 500);
  const CLIENT_ID = (Deno.env.get("GMAIL_OAUTH_CLIENT_ID") || "").trim();
  const CLIENT_SECRET = (Deno.env.get("GMAIL_OAUTH_CLIENT_SECRET") || "").trim();
  const configured = !!(CLIENT_ID && CLIENT_SECRET);
  const enabled = /^(1|true|oui|on)$/i.test((Deno.env.get("GMAIL_ACTIONS_ENABLED") || "").trim());
  const admin = createClient(SUPA, SERVICE, { auth: { autoRefreshToken: false, persistSession: false } });

  // ---- Authentification : secret cron OU JWT CEO ----
  const CRON = (Deno.env.get("GMAIL_ACTIONS_SECRET") || Deno.env.get("KM_RELANCE_SECRET") || "").trim();
  const given = (req.headers.get("x-cron-secret") || "").trim();
  let authed = !!(CRON && given && given === CRON);
  if (!authed) {
    const tok = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (tok) {
      try {
        const { data: { user } } = await admin.auth.getUser(tok);
        if (user) {
          const { data: me } = await admin.from("profiles").select("is_admin").eq("id", user.id).maybeSingle();
          if (me && me.is_admin) authed = true; // CEO uniquement pour un test manuel
        }
      } catch (_) { /* noop */ }
    }
  }
  if (!authed) return json({ error: "Non autorisé." }, 401);

  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const action = String((body as Record<string, unknown>).action || "status");

  if (action === "status") return json({ ok: true, configured, enabled });

  // ---- simulate : classe des messages fictifs, N'ÉCRIT RIEN (sûr même si désactivé) ----
  if (action === "simulate") {
    const msgs = Array.isArray((body as Record<string, unknown>).messages) ? (body as Record<string, unknown>).messages as unknown[] : [];
    const ctx = ((body as Record<string, unknown>).ctx as Record<string, unknown>) || {};
    const results = msgs.map((m) => {
      const decision = T.classify(m, ctx);
      const proposal = T.buildProposal(m, decision, (ctx.societe as string) || "SIMU");
      return { id: (m as Record<string, unknown>).id, decision, proposal };
    });
    return json({ ok: true, simulate: true, count: results.length, results });
  }

  // ---- run : lecture réelle + remplissage de la file (DORMANT si non activé) ----
  if (action === "run") {
    if (!enabled) return json({ ok: true, run: false, enabled: false, info: "Traitement réel désactivé (GMAIL_ACTIONS_ENABLED absent)." });
    if (!configured) return json({ ok: true, run: false, configured: false, info: "Secrets Gmail absents." });

    const startedAt = new Date().toISOString();
    const onlySoc = String((body as Record<string, unknown>).societe || "").trim();
    // BACKFILL (rattrapage) : fenêtre en jours (0 = synchro normale depuis la date de connexion). En backfill
    // on IGNORE le plancher created_at (on remonte plus loin) ET on RE-TRIE même les mails déjà « ignorés »
    // (la règle de tri a pu changer, ex. Ulys) — sans jamais dupliquer une proposition (upsert id ignore-dup).
    const backfillDays = Math.min(Math.max(Number((body as Record<string, unknown>).backfillDays || 0) || 0, 0), 400);
    // PÉRIODE PRÉCISE (Du → Au) : backfillSince / backfillUntil (YYYY-MM-DD ou ISO) priment sur backfillDays.
    // ⚠️ HEURE DE PARIS : une date « AAAA-MM-JJ » désigne la JOURNÉE à Paris (pas UTC) — sinon la 1re heure
    //    (00:00→01:00 Paris) du jour « Du » serait manquée et la dernière heure du jour « Au » fuirait sur
    //    le lendemain. On décale donc de l'offset Paris réel de CETTE date (gère l'heure d'été/hiver).
    const _parisOffsetSec = (ymd: string): number => {
      try {
        const d = new Date(ymd + "T12:00:00Z");   // midi UTC = évite les bascules DST à minuit
        const p = new Date(d.toLocaleString("en-US", { timeZone: "Europe/Paris" }));
        const u = new Date(d.toLocaleString("en-US", { timeZone: "UTC" }));
        return Math.round((p.getTime() - u.getTime()) / 1000);   // secondes dont Paris est en avance sur UTC
      } catch { return 3600; }
    };
    const _day = (s: string, endOfDay = false): number => {
      const v = String(s || "").trim(); if (!v) return 0;
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
        const base = Math.floor(Date.parse(v + "T00:00:00Z") / 1000) - _parisOffsetSec(v);   // minuit Paris
        return base + (endOfDay ? 86400 : 0);                                                  // minuit Paris du lendemain = fin de journée incluse
      }
      const ms = Date.parse(v); return isNaN(ms) ? 0 : Math.floor(ms / 1000);
    };
    const bfSinceUnix = _day(String((body as Record<string, unknown>).backfillSince || ""));
    const bfUntilUnix = _day(String((body as Record<string, unknown>).backfillUntil || ""), true);   // inclut toute la journée « Au » (Paris)
    const backfill = backfillDays > 0 || bfSinceUnix > 0;
    // Libellé surveillé TRANSMIS par l'appli (ex. « Récupérer les mails » depuis À vérifier) → il PRIME sur la
    // config enregistrée, pour que « Récupérer » utilise EXACTEMENT la même source que « Tester la config »
    // (même si le libellé n'a pas encore été enregistré dans gmail_connexions). Vide = on garde la config.
    const ovLabelName = String((body as Record<string, unknown>).labelName || "").trim();
    const ovLabelId = String((body as Record<string, unknown>).labelId || "").trim();
    const maxMsg = Math.min(Math.max(Number((body as Record<string, unknown>).max || 40) || 40, 1), backfill ? 120 : 60);

    // select('*') → tolère l'absence des colonnes de config (watch_label_*, suivi_actif…) avant migration.
    let q = admin.from("gmail_connexions").select("*");
    if (onlySoc) q = q.eq("societe", onlySoc);
    const { data: conns } = await q;
    const parSociete: Array<Record<string, unknown>> = [];

    for (const c of (conns || [])) {
      const soc = String(c.societe);
      const res = { societe: soc, lus: 0, proposes: 0, ignores: 0, ecartes: 0, deja: 0, erreurs: 0 };
      // Suivi EN PAUSE pour cette société (suivi_actif === false) → on ne lit rien. NULL (boîte connectée
      // avant la config) = surveillée par défaut, comme aujourd'hui.
      if (c.suivi_actif === false) { (res as Record<string, unknown>).pause = true; parSociete.push(res); continue; }
      try {
        const access = await accessTokenFrom(String(c.refresh_token), CLIENT_ID, CLIENT_SECRET);
        // Plancher : date précise « Du » > fenêtre N jours > date de connexion (synchro normale).
        const since = bfSinceUnix
          ? bfSinceUnix
          : (backfill
            ? (Math.floor(Date.now() / 1000) - backfillDays * 86400)
            : Math.floor(new Date(c.created_at || Date.now()).getTime() / 1000));
        // Sources = « Principale » + libellé surveillé propre à la société (même archivé), Promotions /
        // Réseaux sociaux TOUJOURS exclus — requête SOURCE UNIQUE partagée avec le « Tester la config ».
        // Borne haute « Au » (before:) si une période précise Du → Au est demandée.
        let query = T.gmailQuery({ sinceUnix: since, labelName: ovLabelName || c.watch_label_name || "" });
        if (bfUntilUnix) query += " before:" + bfUntilUnix;
        const lr = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxMsg}&q=${encodeURIComponent(query)}`, { headers: { Authorization: `Bearer ${access}` } });
        const ld = await lr.json().catch(() => null) as Record<string, unknown> | null;
        const ids: string[] = (ld && Array.isArray(ld.messages)) ? (ld.messages as Array<{ id: string }>).map((m) => m.id) : [];
        const uniq = ids.filter((x, i) => ids.indexOf(x) === i);

        // Contexte société (vehicules + amendes + expéditeurs connus + DOSSIERS SINISTRES).
        const [{ data: vehs }, { data: ams }, { data: conds }, { data: sinFacts }, { data: cfgRows }, { data: factPdf }] = await Promise.all([
          admin.from("vehicules").select("immat").eq("societe", soc),
          admin.from("amendes").select("numero_avis").eq("societe", soc),
          admin.from("conducteurs").select("email").eq("societe", soc),
          admin.from("factures").select("id,vehicule_immat").eq("societe", soc).eq("type", "sinistre"),
          admin.from("app_settings").select("id,data").in("id", [soc, "global"]),
          admin.from("factures").select("numero_facture,file_id").eq("societe", soc),
        ]);
        // GARDE ANTI-DOUBLON (backfill surtout) : ne pas re-proposer une facture DÉJÀ ENREGISTRÉE **ET COMPLÈTE**
        // (file_id présent = PDF attaché). ⚠️ On garde celles SANS PDF (ex. factures Ulys créées par l'API) pour
        // que le mail remonte et qu'on puisse rattacher son PDF. Match par n° de facture (≥ 7 car. = distinctif).
        const factNumAvecPdf = new Set<string>();
        (factPdf || []).forEach((f: Record<string, unknown>) => {
          if (String(f.file_id || "").trim()) {
            const n = String(f.numero_facture || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
            if (n.length >= 7) factNumAvecPdf.add(n);
          }
        });
        const knownSenders = (conds || [])
          .map((c2: Record<string, unknown>) => String(c2.email || "").toLowerCase().trim())
          .filter((e: string) => e.indexOf("@") > 0);
        // Dossiers sinistres de la société → rattachement par référence assureur / plaque dès le tri. Best-effort : une erreur = liste vide.
        let sinistres: Array<{ key: string; plaque: string; refAssureur: string }> = [];
        try { sinistres = T.dossiersSinistres(sinFacts || [], ((cfgRows || []).find((r: Record<string, unknown>) => r.id === soc) || {}).data, soc); } catch (_) { sinistres = []; }
        const ctx = {
          vehicules: (vehs || []).map((v: Record<string, unknown>) => ({ immat: v.immat })),
          amendes: (ams || []).map((a: Record<string, unknown>) => ({ numeroAvis: a.numero_avis })),
          sinistres,
          knownSenders,                          // e-mails connus de la société → indice « expéditeur connu »
          watchLabelId: ovLabelId || c.watch_label_id || null, // libellé surveillé → « force » (jamais écarté, même archivé)
        };
        // Plaques connues (normalisées → format d'origine) pour la lecture IA de la plaque DANS le PDF.
        const knownByNorm = new Map<string, string>();
        for (const v of (vehs || [])) {
          const immat = String((v as Record<string, unknown>).immat || "");
          const k = T.normImmat(immat);
          if (k.length >= 5 && !knownByNorm.has(k)) knownByNorm.set(k, immat);
        }
        const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY") || "";
        let aiBudget = backfill ? 20 : 8;   // lectures IA de PDF max par synchro (coût/latence bornés)
        // ===== PLAFOND IA MENSUEL DE LA SOCIÉTÉ (garde-fou de coût, partagé avec les scans manuels) =====
        //  L'extraction IA de plaque dans un PDF compte dans le MÊME plafond que les scans explicites.
        //  Plafond lu dans app_settings (déjà chargé ci-dessus), défaut 1000. FAIL-OPEN : toute erreur ⇒
        //  on laisse passer (ne jamais casser une synchro à cause du garde-fou).
        let iaPlafond = 1000;
        try {
          const cfgRow = (cfgRows || []).find((r: Record<string, unknown>) => r.id === soc)
            || (cfgRows || []).find((r: Record<string, unknown>) => r.id === "global");
          const d = (cfgRow && cfgRow.data && typeof cfgRow.data === "object") ? cfgRow.data as Record<string, unknown> : {};
          const v = (d.iaPlafondMensuel ?? d.iaPlafond) as unknown;
          if (v != null && Number.isFinite(Number(v))) iaPlafond = Math.max(0, Math.floor(Number(v)));
        } catch (_) { /* défaut 1000 */ }
        // Réserve 1 unité de quota IA pour CETTE société (atomique). true = autorisé (ou fail-open).
        const reserverIA = async (): Promise<boolean> => {
          try {
            if (!iaPlafond || iaPlafond <= 0) return true; // 0 = illimité
            const { data: qr, error: qe } = await admin.rpc("fp_ia_consommer", { p_societe: soc, p_unites: 1, p_plafond: iaPlafond });
            if (qe) return true; // fonction absente (prod pas migrée) / erreur → fail-open
            const row = Array.isArray(qr) ? qr[0] : qr;
            return !row || typeof row.autorise !== "boolean" ? true : row.autorise;
          } catch (_) { return true; }
        };

        // Règles « ne plus proposer » de CETTE société (table absente ou illisible = aucune règle : on propose, on n'écarte jamais à l'aveugle).
        let regles: Array<Record<string, unknown>> = [];
        try { const { data: rg } = await admin.from("gmail_regles").select("*").eq("societe", soc).eq("actif", true); regles = (rg || []) as Array<Record<string, unknown>>; } catch (_) { regles = []; }

        for (const id of uniq) {
          const dkey = T.cleIdempotence(id, null);
          // Claim idempotent : n'insère la clé que si neuve (sinon déjà traité). En BACKFILL, on RE-TRIE même
          // un mail déjà claimé (la règle de tri a pu changer) : on ne saute pas, mais on ne duplique jamais
          // une proposition (upsert gmail_a_verifier par id, ignore-duplicates).
          const { data: claimed } = await admin.from("gmail_traites")
            .upsert({ dedup_key: dkey, societe: soc, message_id: id, resultat: "propose" }, { onConflict: "dedup_key", ignoreDuplicates: true })
            .select();
          const isNew = !!(claimed && claimed.length);
          if (!isNew && !backfill) { res.deja++; continue; }

          const mr = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`, { headers: { Authorization: `Bearer ${access}` } });
          if (!mr.ok) { res.erreurs++; continue; }
          const mj = await mr.json().catch(() => null);
          if (!mj) { res.erreurs++; continue; }
          const parsed = parseFull(mj);
          let decision = T.classify(parsed, ctx);
          res.lus++;
          // ── Plaque DANS le PDF : mail « ignoré » mais candidat flotte plausible avec PDF → l'IA lit le PDF
          //    et n'extrait QUE les plaques ; on ne retient QUE celles CONNUES de la société. Si une plaque
          //    connue est lue, on la réinjecte dans le texte et on re-classifie → le mail entre dans la file
          //    (facture / « nature à préciser »), avec ses pièces. Sinon le mail reste écarté (file propre).
          if (decision.action === "ignore" && anthropicKey && aiBudget > 0 && T.besoinLecturePdf(parsed, decision) && (await reserverIA())) {
            aiBudget--;
            try {
              const plaquePdf = await plaqueConnueDansPdf(access, id, parsed.pdfs, knownByNorm, anthropicKey);
              if (plaquePdf) {
                const parsed2 = Object.assign({}, parsed, { bodyText: (parsed.bodyText || "") + " [plaque] " + plaquePdf });
                const d2 = T.classify(parsed2, ctx);
                if (d2.action !== "ignore") { decision = d2; decision.motif = (decision.motif || "À vérifier") + " · plaque « " + plaquePdf + " » lue dans le PDF"; }
              }
            } catch (_) { /* best-effort : aucune lecture → comportement d'avant */ }
          }
          if (decision.domaine === "horsflotte" || decision.action === "ignore") {
            res.ignores++;
            await admin.from("gmail_traites").update({ resultat: "ignore", action: decision.action }).eq("dedup_key", dkey);
            continue;
          }
          // ANTI-DOUBLON facture : si un n° de facture lisible dans l'objet/snippet correspond à une facture
          // DÉJÀ ENREGISTRÉE AVEC SON PDF → on ne re-propose pas (évite d'encombrer la file sur un gros backfill).
          // Les factures sans PDF (Ulys…) ne sont PAS dans le set → elles remontent toujours pour rattacher le PDF.
          if (decision.domaine === "facture" && factNumAvecPdf.size) {
            const hayNum = (String(parsed.subject || "") + " " + String(parsed.snippet || "")).toUpperCase().replace(/[^A-Z0-9]/g, "");
            let dejaComplet = false;
            if (hayNum) { for (const n of factNumAvecPdf) { if (hayNum.indexOf(n) !== -1) { dejaComplet = true; break; } } }
            if (dejaComplet) {
              res.deja++;
              await admin.from("gmail_traites").update({ resultat: "ignore", action: "doublon-pdf" }).eq("dedup_key", dkey);
              continue;
            }
          }
          const prop = T.buildProposal(parsed, decision, soc);
          // Mail que l'utilisateur ne veut plus voir : gardé avec son motif (« Mails écartés », restaurable), jamais proposé ni notifié.
          const regle = R.trouver(regles, prop);
          if (regle) {
            prop.statut = "ecarte"; prop.motif_blocage = "Règle « " + String(regle.nom) + " »";
            prop.payload = Object.assign({}, prop.payload, { regleId: regle.id, motifAvant: decision.motif || null });   // rendu à la restauration
          }
          // Une entrée déjà connue (retirée, traitée, écartée) n'est jamais recréée ni remise à vérifier.
          const { data: ajoutee, error: refus } = await admin.from("gmail_a_verifier").upsert(prop, { onConflict: "id", ignoreDuplicates: true }).select("id");
          // La base n'a pas pris le mail : il n'est PAS « déjà présent ». On relâche sa marque pour que la prochaine synchro le reprenne.
          if (refus) { res.erreurs++; if (isNew) { try { await admin.from("gmail_traites").delete().eq("dedup_key", dkey); } catch (_) { /* sera repris par « Récupérer » */ } } continue; }
          // Backfill : un mail autrefois « ignoré » redevient une proposition → on aligne son claim.
          if (!isNew) { try { await admin.from("gmail_traites").update({ resultat: "propose", action: decision.action }).eq("dedup_key", dkey); } catch (_) { /* best-effort */ } }
          if (!ajoutee || !ajoutee.length) res.deja++; else if (regle) res.ecartes++; else res.proposes++;
        }
        // Nouveaux mails « à vérifier » détectés → NOTIFICATION PUSH au(x) gestionnaire(s) de la société
        // (même mécanisme que l'EDL / le scan QR). Une seule notif par synchro et par société ; best-effort.
        if (res.proposes > 0) {
          await sendPush(admin, soc, {
            title: "📨 Mails à vérifier",
            body: `${res.proposes} nouveau${res.proposes > 1 ? "x" : ""} mail${res.proposes > 1 ? "s" : ""} de flotte à vérifier dans Parc Pilot.`,
            url: "./pages/notifications.html?tab=averifier",
            tag: "gmail-averifier",
          });
        }
        // Synchro réussie → horodatage + effacement d'une éventuelle erreur (tolère l'absence de colonne).
        try { await admin.from("gmail_connexions").update({ derniere_sync: new Date().toISOString(), sync_erreur: null }).eq("societe", soc); } catch (_) { /* avant migration */ }
      } catch (e) {
        res.erreurs++;
        const msg = String((e as Error).message || e);
        (res as Record<string, unknown>).message = msg;
        // Erreur (souvent jeton révoqué) → mémorisée pour afficher « boîte à reconnecter » côté client.
        try { await admin.from("gmail_connexions").update({ sync_erreur: msg }).eq("societe", soc); } catch (_) { /* avant migration */ }
      }
      parSociete.push(res);
    }

    // Supervision best-effort (compteurs non sensibles uniquement).
    try {
      await admin.from("cron_runs").insert({ job: "gmail-actions", status: "ok", started_at: startedAt, finished_at: new Date().toISOString(), detail: { par_societe: parSociete } });
    } catch (_) { /* noop */ }

    return json({ ok: true, run: true, par_societe: parSociete });
  }

  return json({ error: "Action inconnue : " + action }, 400);
});
