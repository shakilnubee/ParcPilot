// ============================================================================
//  Parc Pilot — Gestion des comptes / accès (CEO · Admin · Gestionnaire)
//  Créer / modifier / supprimer des utilisateurs DEPUIS la page Paramètres,
//  sans passer par Supabase. Tout est automatique et sécurisé.
//
//  ⚠️ SÉCURITÉ : cette fonction utilise la clé service_role (toute-puissante),
//     lue depuis l'environnement Supabase (JAMAIS dans le code du site public).
//     Elle vérifie D'ABORD que le demandeur est bien CEO ou Admin, et applique
//     sa PORTÉE : un Admin ne peut agir QUE dans sa propre société et ne peut
//     PAS créer de CEO. Un gestionnaire n'a aucun accès à cette fonction.
//
//  Déploiement (une fois) :
//    Supabase → Edge Functions → « Deploy a new function » → nom : manage-users
//    → colle ce fichier → Deploy.
//    (SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement par
//     Supabase à toutes les Edge Functions — rien à configurer.)
// ============================================================================

import { expediteurPlateforme } from "../_shared/societe.mjs";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Traduit un « accès » (ce que choisit l'utilisateur) en colonnes de la table profiles.
function accesToProfile(acces: string, societe: string | null) {
  if (acces === "ceo") return { is_admin: true, role: "admin", societe: null };
  if (acces === "gestionnaire") return { is_admin: false, role: "gestionnaire", societe };
  return { is_admin: false, role: "admin", societe }; // 'admin' (client)
}
function profileToAcces(p: { is_admin?: boolean; role?: string } | null) {
  // FAIL-CLOSED : aucun profil = AUCUN accès (avant : "admin" par défaut → un compte sans ligne
  // profiles, ex. orphelin d'une création/suppression interrompue, était traité comme Admin client).
  if (!p) return "";
  if (p.is_admin) return "ceo";
  return p.role === "gestionnaire" || p.role === "admin" ? p.role : "";   // rôle vide ou inconnu = aucun accès
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Configuration serveur incomplète." }, 500);

  // Client « admin » (service_role) : lit/écrit auth + profiles en contournant la RLS.
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  // 1) Qui appelle ? On valide le jeton (Bearer) de l'utilisateur connecté.
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "Non connecté." }, 401);
  const { data: { user: caller } } = await admin.auth.getUser(token);
  if (!caller) return json({ error: "Session expirée — reconnecte-toi." }, 401);

  // 3) Droits du demandeur (source de vérité = profiles)
  const { data: me } = await admin.from("profiles").select("is_admin,role,societe").eq("id", caller.id).maybeSingle();
  const callerAcces = profileToAcces(me);
  const isCEO = callerAcces === "ceo";
  const isAdmin = callerAcces === "admin";
  if (!isCEO && !isAdmin) return json({ error: "Accès refusé : réservé au CEO et aux administrateurs." }, 403);
  const mySociete = me?.societe || null;
  if (!isCEO && !mySociete) return json({ error: "Ton compte n'est rattaché à aucune société." }, 403);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json({ error: "Corps JSON invalide." }, 400); }
  const action = String(body.action || "");

  // Garde-fou de PORTÉE : un Admin est limité à SA société et ne peut pas fabriquer de CEO.
  const guardScope = (acces: string, societe: string | null): string | null => {
    if (isCEO) return null;
    if (acces === "ceo") return "Un administrateur ne peut pas créer de compte CEO.";
    if (societe && mySociete && societe !== mySociete) return "Un administrateur ne peut agir que dans sa propre société.";
    return null;
  };
  // Vérifie qu'une cible existante est bien dans le périmètre du demandeur.
  const canTouchTarget = async (targetId: string): Promise<string | null> => {
    if (isCEO) return null;
    if (targetId === caller.id) return null;
    const { data: t } = await admin.from("profiles").select("is_admin,societe").eq("id", targetId).maybeSingle();
    if (!t) return "Compte introuvable.";
    if (t.is_admin) return "Vous ne pouvez pas modifier un compte CEO.";
    if ((t.societe || null) !== mySociete) return "Ce compte n'appartient pas à votre société.";
    // Compte partagé avec une AUTRE société : changer son mot de passe ouvrirait aussi l'autre. Rattachements illisibles = refus.
    const { data: us, error } = await admin.from("user_societes").select("societe").eq("user_id", targetId);
    if (error) return "Vérification du compte impossible — réessaie.";
    if ((us || []).some((r: { societe: string }) => r.societe !== mySociete)) return "Ce compte travaille aussi pour une autre société : seul Parc Pilot peut le modifier.";
    return null;
  };

  // Sociétés auxquelles un compte est rattaché en plus de la sienne (null = lecture impossible).
  const rattachements = async (id: string): Promise<string[] | null> => {
    const { data, error } = await admin.from("user_societes").select("societe").eq("user_id", id);
    return error ? null : (data || []).map((r: { societe: string }) => r.societe);
  };
  // Changement d'accès : ce qui n'est plus autorisé est retiré (rattachements, et appareils qui recevraient encore les notifications).
  const appliquerAcces = async (id: string, acces: string, societe: string | null): Promise<Response | null> => {
    const avant = await rattachements(id);
    if (!avant) return json({ error: "Vérification du compte impossible — réessaie." }, 500);
    if (acces === "admin" && avant.some((s) => s !== societe)) return json({ error: "Ce compte travaille pour plusieurs sociétés : il ne peut être que gestionnaire. Retire-lui d'abord les autres sociétés." }, 400);
    const { error } = await admin.from("profiles").update(accesToProfile(acces, societe)).eq("id", id);
    if (error) return json({ error: error.message }, 500);
    const garde = acces !== "ceo" && societe && avant.includes(societe) ? avant : [];   // société déjà rattachée = simple changement de société active
    if (avant.length && !garde.length) {
      const { error: e } = await admin.from("user_societes").delete().eq("user_id", id);
      if (e) return json({ error: "Accès changé, mais ses anciennes sociétés n'ont pas pu être retirées — recommence." }, 500);
    }
    if (acces !== "ceo") await retirerAppareils(id, [societe || "", ...garde]);
    return null;
  };
  const retirerAppareils = async (id: string, autorisees: string[]) => {
    try {
      const { data } = await admin.from("push_subscriptions").select("id,societe").eq("user_id", id);
      for (const a of (data || []) as Array<{ id: string; societe: string }>) if (!autorisees.includes(a.societe)) await admin.from("push_subscriptions").delete().eq("id", a.id);
    } catch (_) { /* best-effort */ }
  };

  try {
    // -------- LISTER --------
    if (action === "list") {
      let q = admin.from("profiles").select("id,email,societe,is_admin,role").order("email");
      if (!isCEO) q = q.eq("societe", mySociete);
      const { data, error } = await q;
      if (error) return json({ error: error.message }, 500);
      // Rattachements multi-sociétés (table user_societes, écrite seulement ici). Carte id → [sociétés].
      const ids = (data || []).map((p) => p.id);
      const extra: Record<string, string[]> = {};
      if (ids.length) {
        const { data: us } = await admin.from("user_societes").select("user_id,societe").in("user_id", ids);
        for (const r of (us || []) as Array<{ user_id: string; societe: string }>) {
          (extra[r.user_id] = extra[r.user_id] || []).push(r.societe);
        }
      }
      const users = (data || []).map((p) => {
        // Ensemble des sociétés gérées = société active du profil ∪ rattachements. Trié, sans doublon.
        const set = new Set<string>([...(extra[p.id] || [])]);
        if (p.societe) set.add(p.societe);
        const visibles = isCEO ? [...set] : [...set].filter((s) => s === mySociete);   // un admin ne voit pas le nom des autres clients
        return {
          id: p.id, email: p.email, societe: p.societe,
          societes: visibles.sort(), acces: profileToAcces(p), self: p.id === caller.id,
        };
      });
      return json({ ok: true, users, callerAcces, mySociete });
    }

    // -------- RATTACHER UN GESTIONNAIRE À PLUSIEURS SOCIÉTÉS (CEO uniquement) --------
    // Le CEO peut donner à UN compte l'accès à plusieurs sociétés clientes distinctes. On remplace
    // l'ensemble des rattachements (table user_societes) et on pose la 1ʳᵉ comme société ACTIVE
    // (profiles.societe). Aucune policy RLS de données n'est touchée : l'utilisateur basculera sa
    // société active via fp_set_active_societe(), bornée à cet ensemble (voir migration multi_societe).
    if (action === "set_societes") {
      if (!isCEO) return json({ error: "Seul le CEO peut rattacher un compte à plusieurs sociétés." }, 403);
      const targetId = String(body.id || "");
      const liste = Array.isArray(body.societes) ? [...new Set(body.societes.map((s: unknown) => String(s || "").trim()).filter(Boolean))] : [];
      if (!targetId) return json({ error: "Compte cible manquant." }, 400);
      if (!liste.length) return json({ error: "Choisis au moins une société." }, 400);
      // Cible : ni CEO, ni soi-même (un CEO voit déjà toutes les sociétés).
      const { data: t } = await admin.from("profiles").select("id,is_admin").eq("id", targetId).maybeSingle();
      if (!t) return json({ error: "Compte introuvable." }, 400);
      if (t.is_admin) return json({ error: "Un compte CEO voit déjà toutes les sociétés." }, 400);
      if (targetId === caller.id) return json({ error: "Gère ton propre accès via « Mes sociétés »." }, 400);
      // Remplace l'ensemble des rattachements, puis pose la 1ʳᵉ société comme active + rôle gestionnaire.
      const { error: dErr } = await admin.from("user_societes").delete().eq("user_id", targetId);
      if (dErr) return json({ error: "Nettoyage des rattachements impossible : " + dErr.message }, 500);
      const rows = liste.map((s) => ({ user_id: targetId, societe: s }));
      const { error: iErr } = await admin.from("user_societes").insert(rows);
      if (iErr) return json({ error: "Rattachement impossible : " + iErr.message }, 500);
      const prof = (liste.length > 1)
        ? { is_admin: false, role: "gestionnaire", societe: liste[0] }  // multi-sociétés ⇒ gestionnaire
        : { societe: liste[0] };                                        // une seule ⇒ on ne force pas le rôle
      const { error: pErr } = await admin.from("profiles").update(prof).eq("id", targetId);
      if (pErr) return json({ error: "Société active non enregistrée : " + pErr.message }, 500);
      await retirerAppareils(targetId, liste as string[]);
      return json({ ok: true, societes: liste });
    }

    // -------- STATUT DE MISE EN ROUTE (lecture seule) --------
    // Pour la page CEO « Mes sociétés » : renvoie, par société, les comptes NON-CEO (gestionnaires/admins
    // clients) avec leur DERNIÈRE CONNEXION (auth.users.last_sign_in_at) et leur date de création. Permet
    // de distinguer « invité, en attente de 1ʳᵉ connexion » (jamais connecté) de « actif » (déjà connecté),
    // sans exposer la clé service_role côté client. CEO = toutes sociétés ; Admin = la sienne uniquement.
    if (action === "onboarding_status") {
      let q = admin.from("profiles").select("id,email,societe,is_admin,role").order("email");
      if (!isCEO) q = q.eq("societe", mySociete);
      const { data: profs, error: pErr } = await q;
      if (pErr) return json({ error: pErr.message }, 500);
      // Carte id → {last_sign_in_at, created_at} depuis auth (service_role). Paginé (borné, sécurité).
      const sign: Record<string, { lastSignInAt: string | null; createdAt: string | null }> = {};
      try {
        // perPage peut être plafonné par GoTrue : on s'arrête sur une page VIDE (pas sur « < perPage »),
        // sinon un plafond < perPage ferait manquer les pages suivantes. Borné à 50 pages (sécurité).
        for (let page = 1; page <= 50; page++) {
          const res = await admin.auth.admin.listUsers({ page, perPage: 200 });
          const arr = (res?.data?.users || []) as Array<{ id: string; last_sign_in_at?: string | null; created_at?: string | null }>;
          for (const u of arr) sign[u.id] = { lastSignInAt: u.last_sign_in_at || null, createdAt: u.created_at || null };
          if (arr.length === 0) break;
        }
      } catch (_e) { /* listUsers indisponible → on renvoie sans les dates (statut « connecté » inconnu) */ }
      const users = (profs || [])
        .filter((p) => p.is_admin !== true)                       // les CEO ne sont pas des « gestionnaires client »
        .map((p) => ({
          email: p.email, societe: p.societe, acces: profileToAcces(p),
          lastSignInAt: (sign[p.id] || {}).lastSignInAt || null,
          createdAt: (sign[p.id] || {}).createdAt || null,
        }));
      return json({ ok: true, users });
    }

    // -------- CRÉER --------
    if (action === "create") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const acces = String(body.acces || "gestionnaire");
      const societe = isCEO ? (body.societe ? String(body.societe) : null) : mySociete;
      if (!email || !password) return json({ error: "E-mail et mot de passe requis." }, 400);
      if (password.length < 8) return json({ error: "Le mot de passe doit faire au moins 8 caractères." }, 400);
      if (acces !== "ceo" && !societe) return json({ error: "Société requise pour un Admin/Gestionnaire." }, 400);
      const scopeErr = guardScope(acces, societe);
      if (scopeErr) return json({ error: scopeErr }, 403);

      const { data: created, error: cErr } = await admin.auth.admin.createUser({
        email, password, email_confirm: true,
      });
      if (cErr || !created?.user) return json({ error: cErr?.message || "Création impossible (e-mail déjà utilisé ?)." }, 400);
      const prof = accesToProfile(acces, societe);
      const { error: pErr } = await admin.from("profiles").upsert({ id: created.user.id, email, ...prof });
      if (pErr) return json({ error: "Compte créé mais profil non enregistré : " + pErr.message }, 500);
      return json({ ok: true, id: created.user.id });
    }

    // -------- INVITER PAR E-MAIL (le client choisit LUI-MÊME son mot de passe) --------
    // Crée le compte (mot de passe aléatoire, jamais communiqué), génère un lien personnel de
    // définition de mot de passe (type recovery → géré par login.html), et envoie un e-mail
    // « sauce Parc Pilot » via Resend. L'invitation part TOUJOURS de l'adresse plateforme
    // (INVITE_FROM / EMAIL_FROM) — jamais de l'adresse d'une société — car c'est Parc Pilot qui invite.
    if (action === "invite") {
      const email = String(body.email || "").trim().toLowerCase();
      const acces = String(body.acces || "gestionnaire");
      const societe = isCEO ? (body.societe ? String(body.societe) : null) : mySociete;
      // resetOnly = « Envoyer un lien de réinitialisation » à un compte EXISTANT : même mécanique (lien
      // recovery + e-mail Parc Pilot) mais on ne crée rien et on ne change AUCUN rôle/société.
      const resetOnly = body.resetOnly === true;
      // ⚠️ L'invité clique le lien sur SON appareil : il doit TOUJOURS viser le site en PRODUCTION, jamais
      // le localhost/dev de l'admin qui a lancé l'invitation (sinon « ERR_CONNECTION_REFUSED »). On n'accepte
      // donc un redirectTo fourni par le navigateur que s'il pointe sur le domaine de production ; sinon on
      // force l'URL canonique. (NB : Supabase remplace ce redirect par sa « Site URL » si l'URL n'est pas
      // dans la liste blanche « Redirect URLs » du projet → bien y mettre https://parc-pilot.fr/** et régler
      // la Site URL sur https://parc-pilot.fr.)
      const _rt = String(body.redirectTo || "").trim();
      const redirectTo = /^https:\/\/(www\.)?parc-pilot\.fr(\/|$)/i.test(_rt) ? _rt : "https://parc-pilot.fr/login.html";
      if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "E-mail valide requis." }, 400);

      // 1) Résoudre le compte.
      let userId = "";
      if (resetOnly) {
        // Réinitialisation d'un compte EXISTANT : on ne crée rien et on ne touche à aucun rôle.
        const { data: ex } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
        if (!ex?.id) return json({ error: "Compte introuvable pour cet e-mail." }, 400);
        const scopeErr2 = await canTouchTarget(ex.id);
        if (scopeErr2) return json({ error: scopeErr2 }, 403);
        userId = ex.id;
      } else {
        if (acces !== "ceo" && !societe) return json({ error: "Société requise pour un Admin/Gestionnaire." }, 400);
        const scopeErr = guardScope(acces, societe);
        if (scopeErr) return json({ error: scopeErr }, 403);
        // Créer le compte s'il n'existe pas (sinon = ré-invitation : on garde le compte, on met à jour le profil).
        // ⚠️ Mot de passe TEMPORAIRE (l'invité choisira le sien via le lien) : ≤ 72 caractères (limite bcrypt de
        // Supabase/GoTrue). Un seul UUID (122 bits d'entropie) + suffixe = 40 car., avec maj/min/chiffre/symbole.
        const rndPw = crypto.randomUUID() + "aA9!";
        const { data: created, error: cErr } = await admin.auth.admin.createUser({ email, password: rndPw, email_confirm: true });
        if (created?.user) {
          userId = created.user.id;
          const prof = accesToProfile(acces, societe);
          const { error: pErr } = await admin.from("profiles").upsert({ id: userId, email, ...prof });
          if (pErr) return json({ error: "Compte créé mais profil non enregistré : " + pErr.message }, 500);
        } else {
          const { data: ex } = await admin.from("profiles").select("id,is_admin,role,societe").eq("email", email).maybeSingle();
          if (!ex?.id) return json({ error: cErr?.message || "Compte existant introuvable." }, 400);
          // Déjà rattaché à plusieurs sociétés : l'invitation lui retirerait les autres sans le dire.
          const liees = await rattachements(ex.id);
          if (isCEO && liees && liees.length && !liees.includes(societe || "")) return json({ error: "Ce compte gère déjà : " + liees.join(", ") + ". Pour lui ajouter une société, utilise le bouton « société(s) » dans la liste des comptes." }, 400);
          // Inviter sa propre adresse, ou celle d'un CEO, retirerait ses droits sans le dire.
          if (ex.id === caller.id) return json({ error: "C'est ton propre compte : il a déjà un accès." }, 400);
          if (ex.is_admin && acces !== "ceo") return json({ error: "Ce compte est CEO. Change d'abord son accès dans la liste des comptes." }, 400);
          const scopeErr2 = await canTouchTarget(ex.id);
          if (scopeErr2) return json({ error: scopeErr2 }, 403);
          userId = ex.id;
          const refus = await appliquerAcces(userId, acces, societe);
          if (refus) return refus;
        }
      }

      // 2) Lien personnel de définition de mot de passe (login.html demande le mot de passe).
      const { data: linkData, error: lErr } = await admin.auth.admin.generateLink({
        type: "recovery", email, options: { redirectTo },
      });
      // Le lien mène DROIT à login.html, qui n'utilise le jeton qu'au moment où la personne enregistre son mot de passe. Le lien
      // « action_link » du service, lui, est usé dès qu'on l'ouvre : un antivirus de messagerie qui visite les liens le rendait
      // inutilisable avant son destinataire (et il dépendait en plus de la liste « Redirect URLs » du projet).
      const jeton = linkData?.properties?.hashed_token;
      const actionLink = jeton ? redirectTo.split(/[?#]/)[0] + "?type=recovery&token_hash=" + encodeURIComponent(jeton) : "";
      if (lErr || !actionLink) return json({ error: "Lien d'invitation impossible : " + (lErr?.message || "inconnu") }, 500);

      // 3) Envoi de NOTRE e-mail (sauce Parc Pilot) via Resend.
      const RESEND = Deno.env.get("RESEND_API_KEY");
      const from = expediteurPlateforme(Deno.env.get("INVITE_FROM") || Deno.env.get("EMAIL_FROM"));   // c'est Parc Pilot qui invite, jamais une société
      if (!RESEND) return json({ ok: true, id: userId, emailSent: false, warn: "Compte prêt, mais RESEND_API_KEY absent → e-mail non envoyé. Configure Resend puis renvoie l'invitation." });
      const esc = (s: string) => String(s).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] || c));
      // Message ÉDITABLE (Paramètres → E-mails → « invitation à un compte »), lu depuis la config société.
      // 🌐 Langue de l'invitation : passée par l'app (body.lang), défaut FR. Un invité anglophone doit
      //     recevoir l'anglais → on lit AUSSI les champs *_en configurés par l'admin (miroir FP.mailModeleProfilL).
      const lang = (String(body.lang || "").toLowerCase() === "en") ? "en" : "fr";
      let inviteMsg = "";
      let inviteObjet = "";
      try {
        const { data: st } = societe ? await admin.from("app_settings").select("data").eq("id", societe).maybeSingle() : { data: null };   // sans société : message standard
        const pr = (st && st.data && typeof st.data === "object" ? (st.data as Record<string, unknown>).profil : null) as Record<string, unknown> | null;
        if (pr) {
          const mk = lang === "en" ? "mailModeleInvitation_en" : "mailModeleInvitation";
          const ok = lang === "en" ? "mailObjetInvitation_en" : "mailObjetInvitation";
          if (pr[mk]) inviteMsg = String(pr[mk]);
          else if (lang === "en" && pr.mailModeleInvitation) inviteMsg = String(pr.mailModeleInvitation); // repli FR si EN non configuré
          if (pr[ok]) inviteObjet = String(pr[ok]);
          else if (lang === "en" && pr.mailObjetInvitation) inviteObjet = String(pr.mailObjetInvitation);
        }
      } catch (_) { /* repli défaut */ }
      const DEF_INVITE = lang === "en"
        ? "Hello,\n\nWelcome to Parc Pilot! 🎉 Your access to the fleet management platform is ready.\n\nChoose your password in one click (button just below) and you can log in right away. Everything in one place, simple and fast.\n\nYour login: {email}\n\nSee you soon! 🚗"
        : "Bonjour,\n\nBienvenue sur Parc Pilot ! 🎉 Ton accès à la plateforme de gestion de flotte est prêt.\n\nChoisis ton mot de passe en un clic (bouton juste en dessous) et tu pourras te connecter tout de suite. Tout est réuni au même endroit, simple et rapide.\n\nTon identifiant : {email}\n\nÀ très vite ! 🚗";
      const DEF_RESET = lang === "en"
        ? "Hello,\n\nA reset of your Parc Pilot password has been requested.\n\nChoose a new password in one click (button just below).\n\nYour login: {email}\n\nIf you didn't request this, simply ignore this email."
        : "Bonjour,\n\nUne réinitialisation de ton mot de passe Parc Pilot a été demandée.\n\nChoisis un nouveau mot de passe en un clic (bouton juste en dessous).\n\nTon identifiant : {email}\n\nSi tu n'es pas à l'origine de cette demande, ignore simplement cet e-mail.";
      // Libellés fixes de l'e-mail, localisés (le design NE change pas, seul le texte suit la langue).
      const L = lang === "en"
        ? { title: resetOnly ? "New password" : "Welcome!", btn: "Set my password →", note: "This link is personal and temporary; if it has expired, use « Forgot password » on the login page.", textCta: "Set your password here:", subj: resetOnly ? "Reset your Parc Pilot password" : "Your Parc Pilot access · set your password" }
        : { title: resetOnly ? "Nouveau mot de passe" : "Bienvenue !", btn: "Définir mon mot de passe →", note: "Ce lien est personnel et temporaire ; s'il a expiré, utilise « Mot de passe oublié » sur la page de connexion.", textCta: "Définis ton mot de passe ici :", subj: resetOnly ? "Réinitialise ton mot de passe Parc Pilot" : "Ton accès à Parc Pilot · définis ton mot de passe" };
      // Résolution des balises : {email} rempli ; toute AUTRE balise {…} est RETIRÉE (jamais affichée brute — P3-2).
      const fillTags = (s: string) => String(s)
        .replace(/ ?\{email\}/gi, email ? " " + email : "")
        .replace(/\{[a-zA-Z_]+\}/g, "")
        .replace(/\n{3,}/g, "\n\n").trim();
      // En réinitialisation, on utilise TOUJOURS le message dédié (le modèle d'invitation parle de « bienvenue »).
      const inviteBody = fillTags((inviteMsg && inviteMsg.trim() && !resetOnly) ? inviteMsg : (resetOnly ? DEF_RESET : DEF_INVITE));
      const inviteBodyHtml = '<div style="white-space:pre-wrap;line-height:1.55">' + esc(inviteBody).replace(/\n/g, "<br>") + "</div>";
      // Design BRANDÉ (même en-tête sombre que le relevé km / les amendes), robuste au mode sombre Gmail
      // (background-color solide → le texte blanc reste blanc).
      // Logo Parc Pilot « en dur » (barres orange + « Parc » blanc + « Pilot » orange) — identique au site.
      const ppLogo =
        '<span style="display:inline-block;vertical-align:middle;line-height:0;margin-right:9px">' +
        '<span style="display:block;width:17px;height:4px;background:#F8A24A;border-radius:3px"></span>' +
        '<span style="display:block;width:26px;height:4px;background:#F97316;border-radius:3px;margin-top:3px"></span>' +
        '<span style="display:block;width:11px;height:4px;background:#F97316;border-radius:3px;margin-top:3px"></span>' +
        '</span>' +
        '<span style="font-weight:900;font-style:italic;font-size:16px;color:#ffffff;vertical-align:middle">Parc</span>' +
        '<span style="vertical-align:middle">&#160;</span>' +
        '<span style="font-weight:900;font-style:italic;font-size:16px;color:#F97316;vertical-align:middle">Pilot</span>';
      // Document forçant le SCHÉMA CLAIR → mêmes couleurs en clair ET en sombre (pas d'inversion Gmail).
      const mailDoc = (inner: string) => '<!DOCTYPE html><html lang="' + lang + '"><head><meta charset="utf-8">'
        + '<meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<meta name="color-scheme" content="only light"><meta name="supported-color-schemes" content="only light">'
        + '</head><body style="margin:0;padding:0;background:#EEF2F7;color:#0F1E3D">' + inner + '</body></html>';
      const html = mailDoc(
        '<div style="font-family:Inter,-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:480px;margin:0 auto;color:#0F1E3D">' +
        '<div style="background-color:#0B1220;background-image:linear-gradient(135deg,#0B1220,#1E293B);color:#ffffff;padding:22px 24px;border-radius:14px 14px 0 0">' +
        '<div>' + ppLogo + '</div>' +
        '<div style="font-size:20px;font-weight:800;font-style:italic;margin-top:16px;line-height:1.25;color:#ffffff">' + esc(L.title) + '</div>' +
        '</div>' +
        '<div style="border:1px solid #E7EBF0;border-top:none;padding:22px;color:#0F1E3D">' +
        inviteBodyHtml +
        '<p style="text-align:center;margin:22px 0"><a href="' + esc(actionLink) + '" style="display:inline-block;background:#0B1220;color:#ffffff;padding:14px 30px;border-radius:10px;text-decoration:none;font-weight:800;font-size:15px">' + esc(L.btn) + '</a></p>' +
        '<p style="font-size:12.5px;line-height:1.5;color:#64748b;margin:12px 0 0">' + esc(L.note) + '</p>' +
        '</div>' +
        '<div style="background-color:#0B1220;padding:18px 22px;border-radius:0 0 14px 14px;text-align:center">' +
        '<div>' + ppLogo + '</div>' +
        '</div></div>');
      const text = inviteBody + "\n\n" + L.textCta + "\n" + actionLink + "\n\nParc Pilot · parc-pilot.fr";
      // Objet ÉDITABLE (Paramètres → E-mails → « Objet — invitation », + variante EN), balise {email} ; repli défaut.
      const inviteSubject = String((inviteObjet && inviteObjet.trim() && !resetOnly) ? inviteObjet : L.subj)
        .replace(/ ?\{email\}/gi, email ? " " + email : "").replace(/\{[a-zA-Z_]+\}/g, "").replace(/[ \t]{2,}/g, " ").trim();
      try {
        const r = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { "Authorization": `Bearer ${RESEND}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [email], subject: inviteSubject, html, text }),
        });
        const rd = await r.json().catch(() => ({}));
        if (!r.ok) return json({ ok: true, id: userId, emailSent: false, warn: "Compte prêt, mais e-mail non envoyé : " + (rd?.message || "erreur Resend") + " (domaine d'envoi vérifié ?)." });
        return json({ ok: true, id: userId, emailSent: true });
      } catch (e) {
        return json({ ok: true, id: userId, emailSent: false, warn: "Compte prêt, mais e-mail non envoyé (réseau Resend) : " + String(e) });
      }
    }

    // -------- CHANGER L'ACCÈS / LA SOCIÉTÉ --------
    if (action === "updateRole") {
      const id = String(body.id || "");
      const acces = String(body.acces || "");
      if (!id || !acces) return json({ error: "Paramètres manquants." }, 400);
      const scopeErr0 = await canTouchTarget(id);
      if (scopeErr0) return json({ error: scopeErr0 }, 403);
      // Société cible : si non fournie, on CONSERVE celle du compte (pas d'effacement involontaire).
      const { data: tgt } = await admin.from("profiles").select("societe").eq("id", id).maybeSingle();
      const societe = acces === "ceo"
        ? null
        : (isCEO ? (body.societe != null ? String(body.societe) : (tgt?.societe || null)) : mySociete);
      const scopeErr = guardScope(acces, societe);
      if (scopeErr) return json({ error: scopeErr }, 403);
      if (id === caller.id && acces !== callerAcces)
        return json({ error: "Vous ne pouvez pas changer votre propre niveau d'accès." }, 400);
      const refus = await appliquerAcces(id, acces, societe);
      return refus || json({ ok: true });
    }

    // -------- RÉINITIALISER LE MOT DE PASSE --------
    if (action === "resetPassword") {
      const id = String(body.id || "");
      const password = String(body.password || "");
      if (!id || password.length < 8) return json({ error: "Mot de passe d'au moins 8 caractères requis." }, 400);
      const scopeErr = await canTouchTarget(id);
      if (scopeErr) return json({ error: scopeErr }, 403);
      const { error } = await admin.auth.admin.updateUserById(id, { password });
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    // -------- SUPPRIMER --------
    if (action === "delete") {
      const id = String(body.id || "");
      if (!id) return json({ error: "Identifiant manquant." }, 400);
      if (id === caller.id) return json({ error: "Vous ne pouvez pas supprimer votre propre compte." }, 400);
      const scopeErr = await canTouchTarget(id);
      if (scopeErr) return json({ error: scopeErr }, 403);
      // Ordre : compte AUTH d'abord, PUIS le profil. Si la suppression auth échoue, on n'a pas
      // laissé un compte auth orphelin sans profil (qui, même en fail-closed, n'aurait plus accès).
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) return json({ error: error.message }, 500);
      // On VÉRIFIE aussi la suppression du profil : sinon une ligne `profiles` orpheline (sans compte auth)
      // pouvait subsister en silence. Inoffensive (fail-closed) mais on respecte « chaque écriture vérifie son erreur ».
      const { error: profErr } = await admin.from("profiles").delete().eq("id", id);
      if (profErr) return json({ error: "Compte supprimé, mais le profil n'a pas pu être retiré : " + profErr.message, code: "profile_delete" }, 500);
      // Ses appareils ne doivent plus recevoir les notifications de la société.
      try { await admin.from("push_subscriptions").delete().eq("user_id", id); } catch (_) { /* best-effort */ }
      return json({ ok: true });
    }

    return json({ error: "Action inconnue." }, 400);
  } catch (e) {
    return json({ error: "Erreur serveur : " + String(e) }, 500);
  }
});
