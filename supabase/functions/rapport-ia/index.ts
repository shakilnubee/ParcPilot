// ============================================================================
//  Parc Pilot — SYNTHÈSE DU RAPPORT MENSUEL (rédigée par l'IA)
//
//  But : écrire la SEULE partie rédigée du rapport mensuel — un court paragraphe de synthèse
//  en français — à partir des CHIFFRES DÉJÀ AGRÉGÉS côté client (FP.rapportMensuel.statsBrutes).
//  Les montants, eux, viennent UNIQUEMENT des données Parc Pilot (jamais de l'IA).
//
//  CONFIDENTIALITÉ : on n'envoie à l'IA que des NOMBRES et des libellés agrégés (coûts, nombres
//  d'échéances/anomalies, mois). AUCUN nom de personne, aucune donnée brute, aucune plaque isolée.
//
//  RÈGLES IA : ne RIEN inventer (aucun chiffre, date, nom ajouté) ; se baser UNIQUEMENT sur les
//  chiffres fournis ; 3 à 5 phrases, ton professionnel de gestion de flotte, factuel, en français.
//  En cas d'échec IA → ok:false (l'appelant affiche le rapport SANS la synthèse, jamais de texte inventé).
//
//  ⚠️ FONCTION SELF-CONTAINED (même pattern que translate-text / scan-doc : pas de _shared).
//  Sécurité : verify_jwt → re-validé auprès de Supabase (fail-closed). Plafond IA par société
//  (MIROIR de `assistant`/`translate-text`, FAIL-OPEN). Secret : ANTHROPIC_API_KEY (déjà présent).
//  Déploiement : automatique (deploy-edge-functions.yml au push sur main).
// ============================================================================

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
// Haiku d'abord (rédaction courte, rapide/éco). Surcharge : RAPPORT_MODEL ou ANTHROPIC_MODEL.
const MODELS = (Deno.env.get("RAPPORT_MODEL") || Deno.env.get("ANTHROPIC_MODEL")
  || "claude-haiku-4-5-20251001,claude-sonnet-5,claude-3-5-sonnet-20241022,claude-3-5-sonnet-latest")
  .split(",").map((s) => s.trim()).filter(Boolean);

// ─── PLAFOND IA par société (garde-fou de coût) — MIROIR de l'edge `translate-text`. FAIL-OPEN. ───
const IA_PLAFOND_DEFAUT = 1000;
async function reserverQuotaIA(callerId: string, destSociete: string): Promise<{ autorise: boolean; sansSociete?: boolean }> {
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
    if (!plafond || plafond <= 0) return { autorise: true };   // 0 = illimité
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

// ─── Appel Claude : rédige la synthèse FR à partir des chiffres agrégés. ───
async function aiSynthese(apiKey: string, stats: Record<string, unknown>): Promise<{ ok: boolean; texte: string; error?: string }> {
  const prompt =
    "Tu es un analyste de gestion de flotte automobile. À partir UNIQUEMENT des chiffres agrégés ci-dessous "
    + "(au format JSON), rédige une SYNTHÈSE du mois en FRANÇAIS, de 3 à 5 phrases, factuelle et professionnelle, "
    + "destinée à la direction.\n"
    + "RÈGLES STRICTES :\n"
    + "- N'invente AUCUN chiffre, aucune date, aucun nom : utilise seulement les valeurs fournies.\n"
    + "- UNITÉS : les champs se terminant par `Pct` (deltaCoutPct, deltaCarburantPct, deltaEntretienPct) sont "
    + "des VARIATIONS EN POURCENTAGE (ex. 234 signifie +234 %, à écrire « en hausse de 234 % »). `variationCoutEuro` "
    + "est la variation EN EUROS. `coutExploitation`, `carburant`, `entretien`, `montantDuAmendes` sont des montants "
    + "en euros. N'écris JAMAIS un pourcentage comme un montant en euros, ni l'inverse.\n"
    + "- `coutExploitation` est le COÛT D'EXPLOITATION du mois (entretien, réparations, carburant, péages) — pas un "
    + "coût total toutes charges comprises. Nomme-le « coût d'exploitation », pas « coût total ».\n"
    + "- Mets en avant l'essentiel : le coût total et son évolution, les amendes, les échéances à venir "
    + "(contrôles techniques, restitutions LLD, assurances), et les anomalies à vérifier s'il y en a.\n"
    + "- Si une valeur est à 0 ou absente, ne l'invente pas et ne la mentionne pas comme un problème.\n"
    + "- Montants en euros, style sobre. N'ajoute ni titre, ni puces, ni introduction : juste le paragraphe.\n"
    + "- Réponds en TEXTE BRUT (pas de JSON, pas de Markdown).\n\n"
    + "Chiffres du mois : " + JSON.stringify(stats);
  let lastErr = "aucun modele disponible";
  for (const m of MODELS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    let apiRes: Response;
    try {
      apiRes = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: m, max_tokens: 500, messages: [{ role: "user", content: prompt }] }),
        signal: ctrl.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      lastErr = (e && (e as Error).name === "AbortError") ? "timeout IA" : ("appel IA echoue: " + ((e as Error)?.message || String(e)));
      continue;
    }
    clearTimeout(timer);
    const rawText = await apiRes.text();
    let parsed: any = null; try { parsed = JSON.parse(rawText); } catch (_) {}
    if (apiRes.ok && parsed) {
      const text = (parsed.content || []).filter((x: any) => x.type === "text").map((x: any) => x.text || "").join("").trim();
      if (text) return { ok: true, texte: text };
      lastErr = "reponse IA vide";
      return { ok: false, texte: "", error: lastErr };
    }
    lastErr = (parsed && parsed.error && parsed.error.message) || ("HTTP " + apiRes.status + " : " + rawText.slice(0, 200));
    if (apiRes.status === 404 && /model/i.test(lastErr)) continue; // modèle absent → suivant
    return { ok: false, texte: "", error: lastErr };
  }
  return { ok: false, texte: "", error: lastErr };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    const reqH = req.headers.get("Access-Control-Request-Headers") || CORS["Access-Control-Allow-Headers"];
    return new Response("ok", { headers: { ...CORS, "Access-Control-Allow-Headers": reqH } });
  }
  try { return await handle(req); }
  catch (e) { return json({ ok: false, error: "Erreur interne : " + ((e as Error)?.message || String(e)) }, 500); }
});

async function handle(req: Request) {
  if (req.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);
  // SÉCURITÉ : on VALIDE le jeton auprès de Supabase (fail-closed si variables absentes) — miroir translate-text.
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ ok: false, error: "unauthorized" }, 401);
  let callerId = "";
  {
    const token = auth.replace(/^Bearer\s+/i, "").trim();
    const SUPA = Deno.env.get("SUPABASE_URL"); const ANON = Deno.env.get("SUPABASE_ANON_KEY");
    if (!SUPA || !ANON) return json({ ok: false, error: "unauthorized" }, 401);
    try {
      const u = await fetch(`${SUPA}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: ANON } });
      if (!u.ok) return json({ ok: false, error: "unauthorized" }, 401);
      const uj = await u.json().catch(() => null);
      callerId = (uj && (uj.id || (uj.user && uj.user.id))) || "";
    } catch (_) { return json({ ok: false, error: "unauthorized" }, 401); }
  }

  let payload: any;
  try { payload = await req.json(); } catch (_) { return json({ ok: false, error: "corps invalide" }, 400); }
  const stats = (payload && typeof payload.stats === "object" && payload.stats) ? payload.stats : null;
  if (!stats) return json({ ok: false, error: "stats manquantes" }, 400);

  const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!anthropicKey) return json({ ok: false, error: "Aucune clé IA configurée (ANTHROPIC_API_KEY)" });

  // Plafond IA par société (garde-fou de coût) — compté AVANT l'appel IA.
  const q = await reserverQuotaIA(callerId, String(payload.societe || ""));
  if (q.sansSociete) return json({ error: "Ce compte n'est rattaché à aucune société." }, 403);
  if (q && q.autorise === false) {
    return json({ ok: false, plafond: true, error: "Plafond IA mensuel atteint pour cette société" });
  }

  const res = await aiSynthese(anthropicKey, stats);
  if (res.ok) return json({ ok: true, texte: res.texte });
  return json({ ok: false, error: res.error || "synthèse impossible" });
}
