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
// deno-lint-ignore no-explicit-any
function collectPdfs(payload: any, out: Array<{ filename: string; attachmentId: string; size: number }>): void {
  if (!payload || typeof payload !== "object") return;
  const fn = String(payload.filename || ""), mt = String(payload.mimeType || "");
  const attId = payload.body && payload.body.attachmentId ? String(payload.body.attachmentId) : "";
  if (attId && fn && (mt === "application/pdf" || /\.pdf$/i.test(fn))) {
    out.push({ filename: fn, attachmentId: attId, size: Number((payload.body && payload.body.size) || 0) });
  }
  const parts = Array.isArray(payload.parts) ? payload.parts : [];
  for (const p of parts) collectPdfs(p, out);
}
// deno-lint-ignore no-explicit-any
function parseFull(msg: any) {
  const payload = (msg && msg.payload) || {};
  const headers = payload.headers || [];
  const from = headerOf(headers, "From");
  const pdfs: Array<{ filename: string; attachmentId: string; size: number }> = [];
  collectPdfs(payload, pdfs);
  let dateISO: string | null = null;
  const intd = msg && msg.internalDate ? Number(msg.internalDate) : NaN;
  if (!isNaN(intd)) { try { dateISO = new Date(intd).toISOString(); } catch (_) { dateISO = null; } }
  return {
    id: String((msg && msg.id) || ""), threadId: String((msg && msg.threadId) || ""),
    from, fromEmail: emailOf(from), subject: headerOf(headers, "Subject"),
    snippet: String((msg && msg.snippet) || ""), dateISO,
    headers: { references: headerOf(headers, "References"), inReplyTo: headerOf(headers, "In-Reply-To") },
    labels: Array.isArray(msg && msg.labelIds) ? msg.labelIds : [],
    // Marqueur « envoyé par Parc Pilot » (en-tête posé par send-email / km-relance) → la copie reçue est
    // exclue de la file « À vérifier » (par message, pas par adresse/objet). Cf. triage T.classify.
    ppOutgoing: !!headerOf(headers, "X-Parc-Pilot-Sent"),
    pdfs, hasPdf: pdfs.length > 0,
  };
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
      const res = { societe: soc, lus: 0, proposes: 0, ignores: 0, deja: 0, erreurs: 0 };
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
        // DOSSIERS SINISTRES de la société → auto-rattachement par RÉFÉRENCE ASSUREUR / plaque dès le tri
        // (sinon le mail restait « sinistre à vérifier » sans dossier). MIROIR de la logique du site :
        //   • base = factures type='sinistre' (chaque facture = un sinistre, porte la plaque) ;
        //   • clé de DOSSIER = app_settings.sinistreGroupes[idFacture] || idFacture (regroupement d'incidents) ;
        //   • référence assureur = app_settings.sinistreAssurance[clé].numeroDossier.
        // Best-effort : toute erreur ⇒ liste vide (comportement d'avant). Lecture seule.
        let sinistres: Array<{ key: string; plaque: string; refAssureur: string }> = [];
        try {
          const cfgRow = (cfgRows || []).find((r: Record<string, unknown>) => r.id === soc)
            || (cfgRows || []).find((r: Record<string, unknown>) => r.id === "global");
          const data = (cfgRow && cfgRow.data && typeof cfgRow.data === "object") ? cfgRow.data as Record<string, unknown> : {};
          const grp = (data.sinistreGroupes && typeof data.sinistreGroupes === "object") ? data.sinistreGroupes as Record<string, unknown> : {};
          const assur = (data.sinistreAssurance && typeof data.sinistreAssurance === "object") ? data.sinistreAssurance as Record<string, Record<string, unknown>> : {};
          const seen = new Set<string>();
          for (const f of (sinFacts || [])) {
            const key = String((grp as Record<string, unknown>)[String(f.id)] || f.id);
            if (seen.has(key)) continue; seen.add(key);
            const a = (assur[key] || {}) as Record<string, unknown>;
            sinistres.push({ key, plaque: String(f.vehicule_immat || ""), refAssureur: String(a.numeroDossier || "") });
          }
        } catch (_) { sinistres = []; }
        const ctx = {
          vehicules: (vehs || []).map((v: Record<string, unknown>) => ({ immat: v.immat })),
          amendes: (ams || []).map((a: Record<string, unknown>) => ({ numeroAvis: a.numero_avis })),
          sinistres,
          knownSenders,                          // e-mails connus de la société → indice « expéditeur connu »
          watchLabelId: ovLabelId || c.watch_label_id || null, // libellé surveillé → « force » (jamais écarté, même archivé)
        };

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
          const decision = T.classify(parsed, ctx);
          res.lus++;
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
          await admin.from("gmail_a_verifier").upsert(prop, { onConflict: "id", ignoreDuplicates: true });
          // Backfill : un mail autrefois « ignoré » redevient une proposition → on aligne son claim.
          if (!isNew) { try { await admin.from("gmail_traites").update({ resultat: "propose", action: decision.action }).eq("dedup_key", dkey); } catch (_) { /* best-effort */ } }
          res.proposes++;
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
