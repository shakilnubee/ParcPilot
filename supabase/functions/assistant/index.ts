// ============================================================
//  Edge Function : assistant
//  Repli IA de l'assistant « langage naturel » de Parc Pilot.
//
//  RÔLE STRICT : traduire une question libre en une INTENTION (routeur). L'IA ne
//  calcule et ne renvoie AUCUN chiffre — c'est le CLIENT qui calcule la réponse
//  avec ses helpers canoniques (source unique). Ici on reçoit la question + le
//  catalogue d'intentions, on renvoie { intent, plaque, nom, periode }.
//
//  - Garde la clé IA côté serveur. N'accepte que les utilisateurs connectés (JWT).
//  - Compté dans le PLAFOND IA par société (fp_ia_consommer) : 1 unité par
//    question interprétée. FAIL-OPEN : toute erreur de quota → on interprète quand
//    même (le repli IA ne doit pas « bloquer » bêtement), SAUF refus explicite du
//    plafond → on renvoie { plafond:true } et le client propose les suggestions.
//  Secrets : ANTHROPIC_API_KEY (requis pour le repli), ANTHROPIC_MODEL (option).
// ============================================================

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const MODELS = (Deno.env.get("ANTHROPIC_MODEL") || "claude-haiku-5-5,claude-haiku-4-5-20251001,claude-3-5-sonnet-20241022,claude-3-5-sonnet-latest")
  .split(",").map((s) => s.trim()).filter(Boolean);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status?: number) {
  return new Response(JSON.stringify(body), { status: status || 200, headers: { ...CORS, "content-type": "application/json" } });
}
function extractJson(txt: string): Record<string, unknown> | null {
  if (!txt) return null;
  const m = txt.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch (_) { return null; }
}

const IA_PLAFOND_DEFAUT = 1000;
// Réserve 1 unité de quota IA (plafond par société). { autorise:boolean }. FAIL-OPEN.
async function reserverQuotaIA(callerId: string, destSociete: string) {
  try {
    const SUPA = Deno.env.get("SUPABASE_URL");
    const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!SUPA || !SERVICE || !callerId) return { autorise: true };
    const H = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` };
    let profSoc = "", isCeo = false, lu = false;
    try {
      const pr = await fetch(`${SUPA}/rest/v1/profiles?id=eq.${encodeURIComponent(callerId)}&select=societe,role,is_admin`, { headers: H });
      const rows = pr.ok ? (await pr.json().catch(() => null)) : null; lu = Array.isArray(rows);
      const p = Array.isArray(rows) ? rows[0] : null;
      profSoc = String((p && p.societe) || "").trim();
      isCeo = !!(p && (p.is_admin === true || String(p.role || "").toLowerCase() === "ceo"));
    } catch (_) { /* fail-open */ }
    const societe = (isCeo && destSociete.trim()) ? destSociete.trim() : profSoc;
    if (!societe) return (lu && !isCeo) ? { autorise: false, sansSociete: true } : { autorise: true };   // profil illisible (panne) = on laisse passer
    let plafond = IA_PLAFOND_DEFAUT;
    try {
      const lire = async (id: string) => {
        const r = await fetch(`${SUPA}/rest/v1/app_settings?id=eq.${encodeURIComponent(id)}&select=data`, { headers: H });
        const rows = r.ok ? (await r.json().catch(() => [])) : [];
        const d = Array.isArray(rows) && rows[0] ? rows[0].data : null;
        const v = d && (d.iaPlafondMensuel ?? d.iaPlafond);
        return (v != null && Number.isFinite(Number(v))) ? Math.max(0, Math.floor(Number(v))) : null;
      };
      const p = await lire(societe);
      if (p != null) plafond = p;
    } catch (_) { /* défaut */ }
    if (!plafond || plafond <= 0) return { autorise: true };
    const rpc = await fetch(`${SUPA}/rest/v1/rpc/fp_ia_consommer`, {
      method: "POST", headers: { ...H, "content-type": "application/json" },
      body: JSON.stringify({ p_societe: societe, p_unites: 1, p_plafond: plafond }),
    });
    if (!rpc.ok) return { autorise: true };
    const out = await rpc.json().catch(() => null);
    const row = Array.isArray(out) ? out[0] : out;
    if (!row || typeof row.autorise !== "boolean") return { autorise: true };
    return { autorise: row.autorise };
  } catch (_) { return { autorise: true }; }
}

async function callClaude(key: string, prompt: string) {
  for (const model of MODELS) {
    try {
      const res = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model, max_tokens: 200, messages: [{ role: "user", content: prompt }] }),
      });
      if (res.status === 404) continue; // modèle indisponible → suivant
      if (!res.ok) { const t = await res.text().catch(() => ""); return { ok: false, err: "HTTP " + res.status + " " + t.slice(0, 120) }; }
      const j = await res.json().catch(() => null);
      const txt = (j && Array.isArray(j.content)) ? j.content.map((b: Record<string, unknown>) => (b && b.type === "text" ? String(b.text || "") : "")).join(" ") : "";
      return { ok: true, txt, model };
    } catch (e) { return { ok: false, err: (e as Error).message }; }
  }
  return { ok: false, err: "aucun modèle disponible" };
}

// Système par défaut (repli ; le client envoie normalement le sien, plus détaillé).
const DEFAULT_SYSTEM =
  "Tu es l'assistant de gestion de flotte automobile Parc Pilot. Réponds en français, de façon concise et professionnelle. " +
  "Utilise TOUJOURS les outils fournis pour tout chiffre ou donnée — tu n'inventes JAMAIS un nombre. Applique STRICTEMENT les filtres " +
  "demandés (conducteur, véhicule, période, statut). Si un conducteur ou un véhicule est ambigu ou introuvable, demande une précision " +
  "au lieu de deviner ou d'ignorer le filtre. Rappelle la période et les filtres utilisés, et propose le lien vers la page quand un outil en donne un.";

// Appel Claude AVEC OUTILS (tool use). Un seul tour : renvoie la réponse brute (stop_reason + content) pour
// que le CLIENT exécute les outils (les données de flotte ne sont JAMAIS envoyées ici) puis rappelle avec les
// résultats. Repli de modèle en cascade (404 → suivant), comme l'ancien routeur.
async function callClaudeTools(key: string, system: string, messages: unknown[], tools: unknown[]) {
  for (const model of MODELS) {
    try {
      const res = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model, max_tokens: 1024, system, tools, messages }),
      });
      if (res.status === 404) continue;
      if (!res.ok) { const t = await res.text().catch(() => ""); return { ok: false, err: "HTTP " + res.status + " " + t.slice(0, 160) }; }
      const j = await res.json().catch(() => null);
      if (!j || !Array.isArray(j.content)) return { ok: false, err: "réponse vide" };
      return { ok: true, stop_reason: String(j.stop_reason || ""), content: j.content, model };
    } catch (e) { return { ok: false, err: (e as Error).message }; }
  }
  return { ok: false, err: "aucun modèle disponible" };
}

// Vrai si le DERNIER message est un tour utilisateur NEUF (une question), pas une relance d'outils.
// Tamper-résistant : indépendant de tout flag fourni par le client. Un message `user` de continuation
// porte des blocs { type:"tool_result" } ; une question est un `user` en texte (string) ou sans tool_result.
function isNewUserTurn(messages: unknown[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as Record<string, unknown> | null;
    if (!m || m.role !== "user") continue;
    const c = (m as { content?: unknown }).content;
    if (Array.isArray(c)) {
      const hasToolResult = c.some((b) => b && typeof b === "object" && (b as { type?: string }).type === "tool_result");
      return !hasToolResult;
    }
    return true; // content string = texte libre = nouveau tour
  }
  return true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    const reqH = req.headers.get("Access-Control-Request-Headers") || CORS["Access-Control-Allow-Headers"];
    return new Response("ok", { headers: { ...CORS, "Access-Control-Allow-Headers": reqH } });
  }
  try {
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    const auth = req.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return json({ error: "unauthorized" }, 401);
    let callerId = "";
    const token = auth.replace(/^Bearer\s+/i, "").trim();
    const SUPA = Deno.env.get("SUPABASE_URL"); const ANON = Deno.env.get("SUPABASE_ANON_KEY");
    if (!SUPA || !ANON) return json({ error: "unauthorized" }, 401);
    try {
      const u = await fetch(`${SUPA}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: ANON } });
      if (!u.ok) return json({ error: "unauthorized" }, 401);
      const uj = await u.json().catch(() => null);
      callerId = (uj && (uj.id || (uj.user && uj.user.id))) || "";
    } catch (_) { return json({ error: "unauthorized" }, 401); }

    const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!anthropicKey) return json({ op: "unknown", raison: "IA non configurée" }, 200);

    let payload: Record<string, unknown> = {};
    try { payload = await req.json(); } catch (_) { return json({ error: "corps invalide" }, 400); }

    // ── MOTEUR CONVERSATIONNEL (tool use) : le client pilote la boucle, exécute les outils via FP.* et
    //    rappelle avec les tool_result. On ne reçoit JAMAIS de données de flotte, seulement la conversation
    //    (question + résultats d'outils déjà calculés côté client) + le catalogue d'outils. ──
    if (Array.isArray(payload.messages)) {
      const messages = payload.messages as unknown[];
      if (!messages.length || messages.length > 60) return json({ error: "messages invalides" }, 400);
      const tools = Array.isArray(payload.tools) ? payload.tools : [];
      const systemTxt = (typeof payload.system === "string" && payload.system.trim()) ? String(payload.system).slice(0, 8000) : DEFAULT_SYSTEM;
      // Quota IA : 1 unité par TOUR utilisateur (la question), pas à chaque aller-retour d'outil. ⚠️ SÉCURITÉ :
      // on NE se fie PLUS au flag client `firstTurn` (contournable : un client pouvait l'omettre pour appeler
      // l'IA sans être compté). On DÉRIVE le « nouveau tour » de la structure des messages : un dernier message
      // `user` qui NE contient PAS de bloc tool_result = une vraie question (compte) ; une relance d'outils
      // (tool_result) = continuation du même tour (ne compte pas).
      if (isNewUserTurn(messages)) {
        const q = await reserverQuotaIA(callerId, String(payload.societe || ""));
        if (q.sansSociete) return json({ error: "Ce compte n'est rattaché à aucune société." }, 403);
        if (q && q.autorise === false) return json({ plafond: true }, 200);
      }
      const r = await callClaudeTools(anthropicKey, systemTxt, messages, tools);
      if (!r.ok) return json({ error: r.err }, 200);
      return json({ stop_reason: r.stop_reason, content: r.content, model: r.model }, 200);
    }

    const question = String(payload.question || "").slice(0, 400).trim();
    if (!question) return json({ op: "unknown" }, 200);
    const catalogue = Array.isArray(payload.catalogue) ? payload.catalogue : [];

    // Plafond IA par société (1 unité/question). Refus explicite → le client affiche les suggestions.
    const q = await reserverQuotaIA(callerId, String(payload.societe || ""));
    if (q.sansSociete) return json({ error: "Ce compte n'est rattaché à aucune société." }, 403);
    if (q && q.autorise === false) return json({ op: "unknown", plafond: true }, 200);

    const memoire = Array.isArray(payload.memoire) ? payload.memoire : [];
    const liste = catalogue.map((c: Record<string, unknown>) => {
      const ent: string[] = [];
      if (c.plaque) ent.push("plaque"); if (c.marque) ent.push("marque"); if (c.fournisseur) ent.push("fournisseur");
      if (c.nom) ent.push("nom"); if (c.periode) ent.push("periode"); if (c.statut) ent.push("statut");
      return "- " + String(c.id) + " : " + String(c.desc || "") + (ent.length ? "  [entités: " + ent.join(", ") + "]" : "");
    }).join("\n");
    const histo = memoire.length
      ? "\nContexte de la conversation (du plus ancien au plus récent), pour résoudre les questions de suivi (« qui les conduit », « et cette année ? », « lequel ») :\n" +
        memoire.map((t: Record<string, unknown>) => "  • Q: " + String(t.q || "") + (t.op ? "  → op=" + String(t.op) : "") + (t.filtres ? "  filtres=" + JSON.stringify(t.filtres) : "")).join("\n") + "\n"
      : "";
    const prompt = [
      "Tu es le planificateur d'un assistant de gestion de flotte automobile. Tu COMPRENDS la question de l'utilisateur",
      "(fautes d'orthographe, abréviations, langage familier, synonymes, phrases incomplètes, majuscules/minuscules) et tu la traduis",
      "en une OPÉRATION + des ENTITÉS. Tu ne calcules RIEN et tu n'inventes RIEN : les chiffres sont calculés ailleurs.",
      "",
      "Opérations possibles (id : description [entités utiles]) :",
      liste,
      histo,
      "Question actuelle : « " + question + " »",
      "",
      "Réponds UNIQUEMENT par un objet JSON valide, sans texte autour :",
      '{ "op": "<id EXACT d\'une opération, ou \\"unknown\\" si vraiment aucune ne convient>",',
      '  "marque": "<marque de véhicule citée (ex. BYD, Tesla) ou null>",',
      '  "plaque": "<immatriculation citée ou null>",',
      '  "nom": "<nom/prénom de conducteur cité ou null>",',
      '  "fournisseur": "<fournisseur cité (Total, DKV, Ulys, Sanef, un garage) ou null>",',
      '  "statut": "<pour les amendes: apayer | payee | recues ; sinon null>",',
      '  "periode": "<période citée en texte: ex septembre, ce mois, mois dernier, 3 derniers mois, depuis janvier, 2026, ou null>" }',
      "Pour une question de SUIVI, réutilise les entités du contexte ci-dessus (ex. après « combien de BYD », « qui les conduit » = les véhicules BYD).",
      "Mets null pour toute entité absente. N'invente aucune valeur.",
    ].join("\n");

    const r = await callClaude(anthropicKey, prompt);
    if (!r.ok) return json({ op: "unknown", erreur: r.err }, 200);
    const fields = extractJson(r.txt || "");
    const opRaw = fields && (fields.op || fields.intent);
    if (!fields || !opRaw) return json({ op: "unknown" }, 200);
    const ids = new Set(catalogue.map((c: Record<string, unknown>) => String(c.id)));
    const op = ids.has(String(opRaw)) ? String(opRaw) : "unknown";
    const clean = (x: unknown) => { const s = (x == null ? "" : String(x)).trim(); return (!s || s.toLowerCase() === "null") ? null : s.slice(0, 80); };
    const st = clean(fields.statut); const stOk = st && ["apayer", "payee", "recues"].includes(st.toLowerCase()) ? st.toLowerCase() : null;
    return json({ op, marque: clean(fields.marque), plaque: clean(fields.plaque), nom: clean(fields.nom), fournisseur: clean(fields.fournisseur), statut: stOk, periode: clean(fields.periode), model: r.model }, 200);
  } catch (e) {
    return json({ op: "unknown", erreur: (e as Error).message }, 200);
  }
});
