// Parc Pilot — client Supabase (backend)
// Le SDK officiel doit être chargé AVANT ce fichier via :
//   <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>

(function () {
  const SUPABASE_URL = 'https://tzjuptlzoywjeigmyfuj.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_KC3TZ1zda-ja-0wkyjHUlg_aKohD6tq';

  if (typeof window === 'undefined' || !window.supabase || !window.supabase.createClient) {
    console.error('[supabase-client] Le SDK @supabase/supabase-js n\'est pas chargé. Ajoute <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script> avant ce fichier.');
    return;
  }

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  window.FP = window.FP || {};
  FP.supabase = client;

  // ===== UNE PAGE = UN COMPTE + UNE SOCIÉTÉ =====
  // Décidés tout en haut de la page par le script « pp-depart » (scripts/depart-page.inline.js), puis FIGÉS. Tout le
  // code lit la société ICI (FP.activeSociete) : elle ne change JAMAIS pendant la vie de la page. Changer de société =
  // ouvrir une autre page. '' = société inconnue → rien n'est lu, affiché ni enregistré (jamais de société « par défaut »).
  const UID = window.__fpUid || '', SOC = window.__fpSoc || '';
  const TOKEN = 'sb-tzjuptlzoywjeigmyfuj-auth-token';
  const estCeo = (p) => !!p && p.is_admin === true && !p.societe;
  const lireJson = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  FP.activeSociete = () => SOC;
  // Choisit la société de la PROCHAINE page (l'appelant navigue ou recharge aussitôt). La page en cours garde la
  // sienne : un enregistrement encore en route part donc toujours dans la société où il a été saisi.
  FP.setActiveSociete = (s) => {
    try { sessionStorage.setItem('fp_societe', s || ''); } catch (e) {}
    try { localStorage.setItem('fp_societe', s || ''); } catch (e) {}
  };
  // CEO avec plusieurs onglets sur des sociétés différentes : un lien ouvert dans un NOUVEL onglet s'ouvre dans la
  // société de l'onglet d'où il vient (= celui que l'on est en train d'utiliser).
  if (SOC) ['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, () => {
    try { if (sessionStorage.getItem('fp_societe') !== null && sessionStorage.getItem('fp_societe') !== SOC) return; if (localStorage.getItem('fp_societe') !== SOC) localStorage.setItem('fp_societe', SOC); } catch (e) {}
  }, { capture: true, passive: true }));

  // Saisies confirmées par la base, d'ici (FP.persist._noter) ou d'un autre onglet (sorties de la file commune) : une lecture commencée avant elles
  // ne les contient pas encore, il faut les remettre dessus (FP.persist.aRejouer).
  /*<saisies-confirmees>*/
  FP._faites = [];
  window.addEventListener('storage', (e) => {
    const file = 'fp_pending_writes_' + String(SOC || '').toLowerCase(), k = e.key || '';
    if (SOC && FP.persist && k.startsWith(file + '::')) FP.persist._ailleurs(k, e.newValue);
    if (!SOC || !e.oldValue || (k !== file && !(k.startsWith(file + '::') && e.newValue === null))) return;   // une case par saisie ; `file` seule = rangement d'avant
    const lire = (v) => { try { return [].concat(JSON.parse(v || '[]') || []).filter(Boolean); } catch (x) { return []; } }, reste = new Set(lire(e.newValue).map((it) => it._uid)), le = Date.now();
    if (k === file && FP.persist) lire(e.oldValue).forEach((it) => { if (it._uid && !reste.has(it._uid)) FP.persist._ailleurs(file + '::' + it._uid, null); });
    FP._faites = FP._faites.slice(-5000).concat(lire(e.oldValue).filter((it) => !it.failed && !reste.has(it._uid)).map((it) => ({ ...it, _le: le })));
  });
  /*</saisies-confirmees>*/

  // Efface tout ce que ce navigateur garde des données du compte (déconnexion, changement de compte). Source unique :
  // window.__fpPurger (pp-depart), qui le fait aussi AVANT tout affichage quand un autre compte ouvre une page.
  // Jamais effacé : la file des saisies pas encore envoyées (rangée par société, renvoyée à la prochaine ouverture).
  FP.purgeTenantCache = function () {
    try { if (window.__fpPurger) window.__fpPurger(); } catch (e) {}
  };

  const masquer = () => { document.documentElement.style.display = 'none'; };
  // PAGE PÉRIMÉE : le compte — ou sa société — a changé dans un autre onglet. Cette page n'a plus le droit d'enregistrer
  // (FP.persist et FP.settings s'arrêtent, les saisies en attente restent dans leur file) : on le dit, puis on repart.
  FP.pagePerimee = function (raison) {
    if (FP._perimee) return;
    FP._perimee = raison;
    if (raison === 'deconnecte') { masquer(); window.location.replace(loginPath); return; }
    const msg = raison === 'compte' ? 'Un autre compte s\'est connecté dans un autre onglet.' : 'La société ouverte a changé dans un autre onglet.';
    const repartir = () => window.location.reload();
    try { FP.alert(msg + '\n\nCette page va se recharger pour n\'afficher que ses données.', { okText: 'Recharger' }).then(repartir, repartir); } catch (e) { repartir(); }
  };
  const uidStocke = () => { const t = lireJson(TOKEN); return (t && t.user && t.user.id) || ''; };
  function verifierIdentite() {
    if (!UID || FP._sortie) return;
    const u = uidStocke();
    if (u !== UID) return FP.pagePerimee(u ? 'compte' : 'deconnecte');
    const p = lireJson('fp_profile');
    if (p && p.uid === UID && SOC && !estCeo(p) && (p.societe || '') !== SOC) FP.pagePerimee('societe');
  }
  window.addEventListener('storage', (e) => { if (e.key === TOKEN || e.key === 'fp_profile' || e.key === null) verifierIdentite(); });
  // Session fermée par le serveur (compte supprimé, « déconnecter partout »…) : plus rien ne pourrait être lu ni enregistré ici, on repart de la connexion.
  // (Simple panne de réseau : la bibliothèque garde le jeton et n'émet pas cet événement.)
  try { client.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT' && UID && !FP._sortie) FP.pagePerimee('deconnecte'); }); } catch (e) {}
  // Page ressortie telle quelle de la mémoire du navigateur (bouton Précédent) : même contrôle, et si l'onglet est
  // passé à une autre société entre-temps, on recharge — un onglet n'affiche qu'une société à la fois. Déconnecté entre-temps :
  // rien ne doit réapparaître à l'écran.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    if (UID && (FP._sortie || uidStocke() !== UID)) { masquer(); window.location.reload(); return; }
    verifierIdentite();
    try { const s = sessionStorage.getItem('fp_societe'); if (!FP._perimee && SOC && s && s !== SOC && estCeo(lireJson('fp_profile'))) window.location.reload(); } catch (err) {}
  });

  // Envoi d'e-mail via l'Edge Function 'send-email' (la clé Resend reste SECRÈTE côté serveur).
  // Rejette si la fonction n'est pas (encore) déployée → l'appelant peut alors se replier sur Gmail.
  // msg = { to, cc?, subject, html?, text?, replyTo?, from? }
  // ⚠️ Expéditeur PAR SOCIÉTÉ : si l'appelant ne fixe pas `from`, on envoie depuis l'adresse
  // d'envoi configurée de la société active (FP.societeProfil().mailExpediteur), affichée
  // « <Nom société> <adresse> ». Le destinataire reçoit donc le mail DE l'adresse de la société.
  // (Resend n'accepte que les adresses d'un domaine vérifié → chaque société doit vérifier le sien.)
  // Découpe une liste d'adresses « a@x.fr, b@y.fr ; c@z.fr » en tableau propre (garde ce qui a un @).
  const _parseEmails = (v) => String(v == null ? '' : v).split(/[,;]+/).map(s => s.trim()).filter(s => s.includes('@'));
  FP.sendEmail = async (msg) => {
    msg = msg || {};
    if (!msg.societe && FP.activeSociete) msg.societe = FP.activeSociete() || undefined;   // le serveur refuse si le compte est passé sur une autre société
    try {
      const prof = (FP.societeProfil && FP.societeProfil()) || {};
      // ⚠️ COPIE SYSTÉMATIQUE (traçabilité légale) : toute personne configurée dans Paramètres →
      // Société → « E-mails toujours en copie » (prof.mailCopie) est mise en copie de TOUT e-mail
      // envoyé par la plateforme — amendes, états des lieux, RÉPONSES AUX DEMANDES CONDUCTEUR, accès
      // véhicule, relances… — pas seulement les amendes. On fusionne avec un éventuel cc explicite,
      // on dédoublonne (insensible à la casse) et on retire les adresses déjà destinataires (to) pour
      // ne pas copier deux fois. Centralisé ICI = aucun point d'envoi ne peut l'oublier (source unique).
      try {
        const seen = new Set(_parseEmails(msg.to).map(a => a.toLowerCase()));
        const merged = [];
        _parseEmails(msg.cc).concat(_parseEmails(prof.mailCopie)).forEach(a => {
          const k = a.toLowerCase();
          if (!seen.has(k)) { seen.add(k); merged.push(a); }
        });
        msg.cc = merged.join(', ');
      } catch (e) {}
      const exp = String(prof.mailExpediteur || '').trim();
      if (exp) {
        // Réponses → la VRAIE adresse de la société (même quand on envoie via un domaine dédié).
        if (!msg.replyTo) msg.replyTo = exp;
        if (!msg.from) {
          // Le FROM doit être sur le DOMAINE VÉRIFIÉ dans Resend. Si un domaine d'envoi est
          // configuré (Paramètres → Société → « Domaine d'envoi vérifié »), on garde la même
          // partie locale sur ce domaine (ex. contact@envoi.exemple.fr) →
          // Resend accepte l'envoi, et la réponse part vers l'adresse réelle (reply-to).
          const dom = String(prof.mailDomaineEnvoi || '').trim().replace(/^@/, '');
          const fromAddr = dom ? (exp.split('@')[0] + '@' + dom) : 'envoi@parc-pilot.fr';   // sans domaine vérifié : adresse commune (sinon l'envoi est refusé), réponses chez la société
          // Nom d'expéditeur = nom de la société (Paramètres → Société), JAMAIS « Parc Pilot ».
          let nom = ''; try { nom = (FP.settings.get().societe && FP.settings.get().societe.nom) || ''; } catch (e) {}
          nom = String(nom).replace(/[<>"]/g, '').trim();
          if (/^parc\s*pilot$/i.test(nom)) nom = '';
          msg.from = nom ? `${nom} <${fromAddr}>` : fromAddr;
        }
      }
    } catch (e) {}
    if (client.functions && typeof client.functions.invoke === 'function') {
      const { data, error } = await client.functions.invoke('send-email', { body: msg });
      if (error) {
        // Le message par défaut ("Edge Function returned a non-2xx status code") est générique :
        // on va lire le VRAI message d'erreur renvoyé par la fonction (souvent une erreur Resend).
        let m = (error && error.message) || 'Erreur d\'envoi';
        try { const ctx = error.context && (await error.context.json()); if (ctx && ctx.error) m = ctx.error; } catch (e) {}
        throw new Error(m);
      }
      if (data && data.error) throw new Error(data.error);
      return data;
    }
    // Repli : appel direct de l'endpoint avec le jeton de l'utilisateur connecté
    let jwt = SUPABASE_KEY;
    try { const t = JSON.parse(localStorage.getItem('sb-tzjuptlzoywjeigmyfuj-auth-token') || '{}'); if (t && t.access_token) jwt = t.access_token; } catch (_) {}
    const res = await fetch(SUPABASE_URL + '/functions/v1/send-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY, 'Authorization': 'Bearer ' + jwt },
      body: JSON.stringify(msg),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || (d && d.error)) throw new Error((d && d.error) || ('HTTP ' + res.status));
    return d;
  };

  // ===== Authentification =====
  // Détermine le chemin vers login.html selon le contexte (racine vs sous-dossier pages/)
  const loginPath = window.location.pathname.includes('/pages/') ? '../login.html' : 'login.html';

  FP.auth = {
    async getUser() {
      const { data: { session } } = await client.auth.getSession();
      return session ? session.user : null;
    },
    async getSession() {
      const { data: { session } } = await client.auth.getSession();
      return session;
    },
    async signOut() {
      // Déconnexion : plus d'ancienne transition « hyperspace » — on redirige vers login.html
      // où la scène d'orage joue un DÉLUGE d'éclairs (drapeau fp_logout_burst lu au chargement).
      try { sessionStorage.setItem('fp_logout_burst', '1'); } catch (e) {}
      // Envoie d'abord ce qui attend encore, puis efface les données du compte de ce navigateur. `_sortie` : en
      // quittant la page, plus rien ne doit être réécrit (avant, la copie des listes revenait juste après la purge).
      try { if (FP.persist && FP.persist.pendingCount() > 0) await Promise.race([FP.persist.flush(), new Promise((r) => setTimeout(r, 2500))]); } catch (e) {}
      // Cet appareil ne doit plus recevoir les notifications de la société (il faut encore être connecté pour retirer l'abonnement).
      try { if (FP.push && FP.push.permission() === 'granted') await Promise.race([FP.push.unsubscribe(), new Promise((r) => setTimeout(r, 2000))]); } catch (e) {}
      FP._sortie = true;
      try { FP.purgeTenantCache(); } catch (e) {}
      // La session de CE navigateur est effacée quoi qu'il arrive : réseau coupé ou muet, on n'attend pas le serveur plus de 2 s.
      try { await Promise.race([client.auth.signOut(), new Promise((r) => setTimeout(r, 2000))]); } catch (e) {}
      try { localStorage.removeItem(TOKEN); } catch (e) {}
      masquer();                                                   // « Précédent » ne doit pas ressortir les données de la société
      window.location.href = loginPath;
    },
    /** Photo d'avatar de l'utilisateur (cosmétique) — stockée dans user_metadata.avatar_url.
     *  (Pas un champ de sécurité → OK dans user_metadata, contrairement au rôle/société.) */
    async updateAvatar(url) {
      const { data, error } = await client.auth.updateUser({ data: { avatar_url: url || null } });
      if (error) throw error;
      return data && data.user;
    },
    /** La session est-elle encore rangée dans ce navigateur (même si elle n'a pas pu être renouvelée : hors ligne, panne) ? */
    enMemoire: () => uidStocke() === UID,
    /** Force la présence d'une session, sinon redirige vers /login.html. Hors ligne ou service de connexion en panne : on reste, avec la copie locale. */
    async requireAuth() {
      const user = await this.getUser();
      if (!user && !this.enMemoire()) {
        window.location.href = loginPath;
        return null;
      }
      return user;
    },
  };

  // Pas de session valable (jeton refusé par le serveur) → connexion. L'absence de session est déjà traitée en haut
  // de la page (pp-depart), avant tout affichage.
  if (UID) FP.auth.requireAuth();

  // ===== Mappings snake_case ↔ camelCase =====
  // Le cas général : snake_case → camelCase par split-_ + capitalize.
  // Quelques colonnes ont des sigles (HT, TVA, TTC, CG) où la convention historique
  // utilisée par le frontend est `montantTTC`, `montantHT`, etc. — il faut un override.
  const SNAKE_TO_CAMEL_OVERRIDES = {
    'montant_ht':           'montantHT',
    'montant_tva':          'montantTVA',
    'montant_ttc':          'montantTTC',
    'changer_cg':           'changerCG',
    // CT = Contrôle Technique : sans override, on obtiendrait "prochainCt" / "dateDernierCt"
    // (petit t) alors que le frontend lit "prochainCT" / "dateDernierCT".
    'prochain_ct':          'prochainCT',
    'date_dernier_ct':      'dateDernierCT',
  };
  // Colonnes d'UNE table qui portent un autre nom dans l'application. Fiche véhicule : la colonne "note_pneus" (champ retiré)
  // range l'autonomie, et "type_pneus" (champ retiré) la version / finition. Les autres tables ont leurs propres colonnes :
  // « version » d'un dossier d'achat est une vraie colonne, l'envoyer dans "type_pneus" la perdait.
  const COLONNES_PAR_TABLE = { vehicules: { note_pneus: 'autonomie', type_pneus: 'version' } };
  const CHAMPS_PAR_TABLE = {};
  Object.entries(COLONNES_PAR_TABLE).forEach(([t, c]) => { CHAMPS_PAR_TABLE[t] = Object.fromEntries(Object.entries(c).map(([s, k]) => [k, s])); });
  const CAMEL_TO_SNAKE_OVERRIDES = {};
  Object.entries(SNAKE_TO_CAMEL_OVERRIDES).forEach(([s, c]) => { CAMEL_TO_SNAKE_OVERRIDES[c] = s; });

  function snakeToCamel(key, table) {
    const propre = (COLONNES_PAR_TABLE[table] || {})[key]; if (propre) return propre;
    if (SNAKE_TO_CAMEL_OVERRIDES[key]) return SNAKE_TO_CAMEL_OVERRIDES[key];
    return key.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
  }
  function camelToSnake(key, table) {
    const propre = (CHAMPS_PAR_TABLE[table] || {})[key]; if (propre) return propre;
    if (CAMEL_TO_SNAKE_OVERRIDES[key]) return CAMEL_TO_SNAKE_OVERRIDES[key];
    return key.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
  }

  function remapKeys(obj, fn, table) {
    if (!obj || typeof obj !== 'object') return obj;
    const out = {};
    for (const [k, v] of Object.entries(obj)) out[fn(k, table)] = v;
    return out;
  }
  const toClient = (table, row) => remapKeys(row, snakeToCamel, table);
  // Date ou nombre vidé à l'écran (« » ou « — ») = pas de valeur : la base refuse ces textes dans une colonne de date ou de nombre,
  // et TOUTE la ligne serait perdue (véhicule remis par « Annuler » ou par la Corbeille).
  const SANS_TEXTE = /^(date(_.+)?|derniere_revision|prochain_ct|anti_pollution|permis_(obtention|expiration)|km(_dernier_releve)?|montant(_.+)?|points|retrait_points|co2|puissance_fiscale|prix_vente|valeur_achat)$/;
  const toDb     = (table, row) => { const o = remapKeys(row, camelToSnake, table); for (const k in o) if ((o[k] === '' || o[k] === '—') && SANS_TEXTE.test(k)) o[k] = null; if (table === 'vehicules' && !FP.CENTIMES_VEHICULE) for (const k of ['prix_vente', 'valeur_achat']) if (o[k] != null && !Number.isInteger(o[k]) && isFinite(o[k])) o[k] = Math.round(o[k]); return o; };   // prix d'un véhicule : colonnes ENTIÈRES, une décimale ferait refuser toute la ligne

  // Cohérence compteur : le « km à jour » ne peut jamais être INFÉRIEUR au « km de la dernière
  // révision » (un véhicule roule toujours vers l'avant). Certaines lignes importées ont un
  // km à jour resté en dessous du km de révision → on le remonte pour TOUTES les pages, dès le
  // chargement (pas d'écriture en base : la correction se persiste au prochain enregistrement).
  function reconcileVehKm(v) {
    try { const rev = Number(v.kmDernierReleve) || 0, cur = Number(v.km) || 0; if (rev > cur) v.km = rev; } catch (e) {}
    return v;
  }

  // ===== Multi-sociétés (étiquette « societe » par ligne) =====
  // Lignes d'avant le multi-sociétés : sans étiquette = PXP, la seule société d'alors (même règle que la base :
  // COALESCE(societe, 'PXP')). Ce n'est PAS une société de secours : on n'enregistre plus jamais de ligne sans étiquette.
  const HISTORIQUE = 'PXP';
  FP.societeDe = (ligne) => (ligne && ligne.societe) || HISTORIQUE;
  // Lignes de la société de la page. Le filtre est posé DANS LA REQUÊTE : le CEO a le droit de lire (et d'écrire) dans
  // toutes les sociétés, la base seule ne l'arrêterait pas. Vaut aussi pour les modifications et les suppressions.
  FP.deLaSociete = (q) => SOC === HISTORIQUE ? q.or('societe.is.null,societe.eq.' + SOC) : q.eq('societe', SOC);
  const surLaSociete = (table, q) => table === 'app_settings' ? q : FP.deLaSociete(q);
  // Deuxième barrière, à la réception.
  function filterSociete(rows) { return SOC ? (rows || []).filter((r) => FP.societeDe(r) === SOC) : []; }
  // Identifiants FABRIQUÉS à partir du contenu (clé « prénom-nom » d'un conducteur, n° de facture ou de relevé) : deux
  // sociétés peuvent fabriquer le même, or un identifiant est unique dans TOUTE la base. Pour une société autre que PXP
  // (la première : ses lignes existent déjà), la base reçoit « identifiant@société ». L'application ne voit jamais ce
  // suffixe : il est posé et retiré ICI, nulle part ailleurs.
  const ID_FABRIQUE = new Set(['conducteurs', 'factures', 'total_conso', 'total_conso_tx', 'ulys_conso']);
  const suffixe = (table, soc) => (ID_FABRIQUE.has(table) && soc && soc !== HISTORIQUE) ? '@' + soc : '';
  const idBase = (table, id, soc) => { const x = suffixe(table, soc || SOC); return (x && id != null && !String(id).endsWith(x)) ? id + x : id; };
  // Ligne visée par une modification ou une suppression : une fiche créée avant ce rangement n'a pas le suffixe, on la
  // reconnaît aussi (la requête est déjà limitée à la société de la page).
  const surLaLigne = (q, table, id) => { const x = idBase(table, id); return x === id ? q.eq(pkColumn(table), id) : q.in(pkColumn(table), [id, x]); };
  // Identifiant sous lequel la société de la page a DÉJÀ enregistré cette ligne (avec ou sans suffixe), ou null.
  const idConnu = async (table, id) => {
    if (!suffixe(table, SOC) || id == null) return { id: null };
    const cle = pkColumn(table), r = await surLaLigne(FP.deLaSociete(client.from(table).select(cle)), table, id).limit(1);
    return r.error ? { error: r.error } : { id: (r.data && r.data[0]) ? r.data[0][cle] : null };
  };
  const pourAppli = (table, ligne) => {
    const x = suffixe(table, SOC), cle = pkColumn(table);
    if (x && ligne && typeof ligne[cle] === 'string' && ligne[cle].endsWith(x)) ligne[cle] = ligne[cle].slice(0, -x.length);
    return ligne;
  };
  // Ligne prête à enregistrer : étiquetée (société explicite de la ligne > société décidée à la saisie > société de la page).
  const pourBase = (table, row, pin) => {
    const snake = toDb(table, row), cle = pkColumn(table);
    if (table === 'app_settings') return snake;
    if (snake.societe == null) snake.societe = pin || SOC;
    if (snake[cle] != null) snake[cle] = idBase(table, snake[cle], snake.societe);
    return snake;
  };
  const SANS_SOCIETE = { message: 'Société inconnue : enregistrement refusé. Recharge la page.', code: 'PP001' };

  // ⚠️ ANTI-PERTE — écriture RÉSILIENTE à une colonne inconnue (schéma en retard sur le code).
  // Bug vécu : le code enregistrait `immatriculation` dans `amendes`, mais la colonne n'existait pas
  // → PostgREST renvoyait « Could not find the 'immatriculation' column of 'amendes' in the schema
  // cache » et TOUTE l'amende était PERDUE. Désormais, plutôt que de perdre la ligne entière à cause
  // d'un seul champ en trop, on RETIRE automatiquement la colonne fautive et on réécrit la ligne sans
  // elle (la donnée principale est sauvée ; le champ manquant est juste ignoré + signalé en console).
  // Marche pour insert / upsert / update. Borné (12 passes) pour ne jamais boucler.
  async function writeResilient(table, snake, run) {
    let payload = Object.assign({}, snake), res, guard = 0;
    while (guard++ < 12) {
      res = await run(payload);
      if (!res || !res.error) return res;
      const m = String(res.error.message || '').match(/could not find the '([^']+)' column/i);
      if (!m || !(m[1] in payload)) return res;          // autre erreur, ou colonne déjà absente → on rend la main
      delete payload[m[1]];
      try { console.warn(`[FP.db ${table}] colonne inconnue « ${m[1]} » ignorée (schéma en retard sur le code) — la ligne est quand même enregistrée.`); } catch (e) {}
      // ⚠️ M7 — la perte d'un champ ne doit PAS être SILENCIEUSE (règle 0-perte ③). La ligne est
      // sauvée, mais l'utilisateur doit SAVOIR qu'un champ n'a pas pu être enregistré (base à mettre
      // à jour). On le signale visiblement, une seule fois par champ/table (anti-spam).
      try {
        const _k = table + ':' + m[1];
        window.__fpColWarned = window.__fpColWarned || {};
        if (window.FP && FP.notifyError && !window.__fpColWarned[_k]) {
          window.__fpColWarned[_k] = 1;
          FP.notifyError('Un champ (« ' + m[1] + ' ») n\'a pas pu être enregistré : la base n\'est pas à jour. La fiche est sauvegardée sans ce champ — préviens le support pour l\'ajouter.');
        }
      } catch (e) {}
      if (!Object.keys(payload).length) return res;        // plus rien à écrire → on arrête
    }
    return res;
  }

  // Clé primaire par table : la table "conducteurs" est indexée par "key" (pas de colonne "id").
  // Clé primaire réelle par table (sinon 'id'). ⚠️ edl_signatures a pour PK `token` (PAS d'`id`) →
  // sans ça, le tri par `id` renvoyait un 400 « column id does not exist » à CHAQUE lecture (spam
  // console + requête inutile relancée). conducteurs → `key`.
  const PK_BY_TABLE = { conducteurs: 'key', edl_signatures: 'token' };
  function pkColumn(table) { return PK_BY_TABLE[table] || 'id'; }

  // LECTURE d'une table, société de la page seulement, TOUTES les lignes : la base plafonne une réponse à 1000 lignes, on
  // boucle par pages, toujours triées (sans tri, une ligne peut manquer ou revenir deux fois d'une page à l'autre).
  // `applyFilters(q)` ajoute des filtres, `orderCol` change le tri, `cols` limite les colonnes. Renvoie { data, error }.
  // À utiliser partout plutôt qu'un `FP.supabase.from(t).select()` direct. opts.toutes : toutes les sociétés, lignes
  // brutes (sauvegarde complète du CEO, et rien d'autre).
  FP.selectAllPaged = async function (table, applyFilters, orderCol, cols, opts) {
    const PAGE = 1000, toutes = !!(opts && opts.toutes);
    let from = 0, out = [];
    if (!SOC && !toutes) return { data: [], error: null };
    for (;;) {
      let q = client.from(table).select(cols || '*');
      if (!toutes) q = surLaSociete(table, q);
      if (typeof applyFilters === 'function') q = applyFilters(q) || q;
      const res = await q.order(orderCol || pkColumn(table), { ascending: true }).range(from, from + PAGE - 1);
      if (res.error) return { data: out, error: res.error };
      const rows = res.data || [];
      out = out.concat(toutes ? rows : rows.map((r) => pourAppli(table, r)));
      if (rows.length < PAGE) break;
      from += PAGE;
    }
    return { data: out, error: null };
  };

  // ===== API publique =====
  FP.db = {
    /** Charge les 3 tables et retourne { vehicules, amendes, factures } en camelCase */
    async loadAll() {
      // Tri explicite par id : sans ça, PostgreSQL renvoie les lignes dans l'ordre
      // du tas (heap), et toute ligne modifiée passe en dernier → ordre instable.
      const [v, a, f, c, iv] = await Promise.all([
        FP.selectAllPaged('vehicules'),
        FP.selectAllPaged('amendes'),
        FP.selectAllPaged('factures'),
        FP.selectAllPaged('conducteurs'),
        FP.selectAllPaged('interventions'),    // entretien SANS facture ; NON bloquant
      ]);
      const errors = [v.error, a.error, f.error].filter(Boolean); // conducteurs/interventions non bloquants
      if (errors.length) {
        console.error('[FP.db.loadAll] erreurs :', errors);
        throw new Error(errors.map(e => e.message).join(' | '));
      }
      return {
        vehicules: filterSociete((v.data || []).map((r) => toClient('vehicules', r)).map(reconcileVehKm)),
        amendes:   filterSociete((a.data || []).map((r) => toClient('amendes', r))),
        factures:  filterSociete((f.data || []).map((r) => toClient('factures', r))),
        // ⚠️ conducteurs = requête NON bloquante : en cas d'erreur (blip réseau sur CETTE table seule), on
        // renvoie null (PAS []) → l'appelant ne doit PAS écraser les conducteurs déjà chargés par un tableau
        // vide (sinon disparition en mémoire + cache, bug « 46 → 0 »). Les gardes Array.isArray + ecrireCopie
        // (repli sur window.FP_DATA) préservent l'existant.
        conducteurs: c.error ? null : filterSociete((c.data || []).map((r) => toClient('conducteurs', r))),
        // interventions (entretien inclus leasing, sans facture) : non bloquant, même règle (erreur → null, on garde l'existant).
        interventions: iv.error ? null : filterSociete((iv.data || []).map((r) => toClient('interventions', r))),
      };
    },

    /** Met à jour partiellement une ligne de la société de la page. Renvoie { error } si échec. */
    async update(table, id, fields) {
      if (!SOC) return { data: null, error: SANS_SOCIETE };
      const res = await writeResilient(table, toDb(table, fields), p => surLaLigne(surLaSociete(table, client.from(table).update(p)), table, id).select(pkColumn(table)));
      // Aucune ligne touchée = rien d'enregistré : c'est un échec, à signaler comme tel.
      if (!res.error && res.data && !res.data.length) res.error = { code: 'PP005', message: 'élément introuvable (supprimé entre-temps, ou accès refusé)' };
      if (res.error) console.error(`[FP.db.update ${table}#${id}]`, res.error);
      return res;
    },

    /** Insère une nouvelle ligne (la base refuse si l'identifiant existe déjà : jamais d'écrasement). */
    async insert(table, row, pinOverride) {
      const snake = pourBase(table, row, pinOverride);
      if (table !== 'app_settings' && !snake.societe) return { data: null, error: SANS_SOCIETE };
      const la = await idConnu(table, row[pkColumn(table)]);
      if (la.error || la.id) return { data: null, error: la.error || { code: '23505', message: 'duplicate key : cette ligne existe déjà' } };
      const res = await writeResilient(table, snake, p => client.from(table).insert(p));
      if (res.error) console.error(`[FP.db.insert ${table}]`, res.error);
      return res;
    },

    /** Lit toutes les lignes d'une table pour la société de la page (converties en camelCase). */
    async select(table) {
      const res = await FP.selectAllPaged(table);
      if (res.error) { console.error(`[FP.db.select ${table}]`, res.error); return { data: [], error: res.error }; }
      return { data: filterSociete((res.data || []).map((r) => toClient(table, r))), error: null };
    },

    /** Insère ou met à jour (upsert) une ligne par sa clé primaire. */
    async upsert(table, row, pinOverride) {
      const snake = pourBase(table, row, pinOverride);
      if (table !== 'app_settings' && !snake.societe) return { data: null, error: SANS_SOCIETE };
      const la = await idConnu(table, row[pkColumn(table)]);
      if (la.error) return { data: null, error: la.error };
      if (la.id) snake[pkColumn(table)] = la.id;                    // ligne d'avant les suffixes : on met à jour CELLE-LÀ, jamais une 2e à côté
      // Conflit sur la VRAIE clé primaire (ex. conducteurs → 'key', sinon 'id')
      const res = await writeResilient(table, snake, p => client.from(table).upsert(p, { onConflict: pkColumn(table) }));
      if (res.error) console.error(`[FP.db.upsert ${table}]`, res.error);
      return res;
    },

    /** Supprime une ligne de la société de la page par sa clé primaire (id, ou `key` pour conducteurs). */
    async delete(table, id) {
      if (!SOC) return { data: null, error: SANS_SOCIETE };
      const cle = pkColumn(table), res = await surLaLigne(surLaSociete(table, client.from(table).delete()), table, id).select(cle);
      // Rien d'effacé : déjà supprimé (c'est réussi), sauf si l'élément existe chez une autre société — à signaler, jamais à oublier.
      if (!res.error && res.data && !res.data.length) {
        const la = await client.from(table).select(cle).eq(cle, id).limit(1);
        if (la.data && la.data.length) res.error = { code: 'PP005', message: 'cet élément appartient à une autre société : ouvre-la pour le supprimer' };
      }
      if (res.error) console.error(`[FP.db.delete ${table}#${id}]`, res.error);
      return res;
    },

    /** La ligne de la base qui porte déjà l'identifiant de `row` (data null si aucune), quelle que soit sa société. */
    async ligne(table, row) {
      const snake = pourBase(table, row || {}), cle = pkColumn(table);
      if (snake[cle] == null) return { data: null, error: null };
      const la = await idConnu(table, row[cle]);
      if (la.error) return { data: null, error: la.error };
      const r = await client.from(table).select('*').eq(cle, la.id || snake[cle]).maybeSingle();
      return { data: r.data ? pourAppli(table, toClient(table, r.data)) : null, error: r.error || null };
    },
  };
  FP._clientLoaded = true; // marqueur : supabase-client.js a bien fini de s'initialiser

  // Remplace le CONTENU d'un array sans changer sa référence
  // (important pour que les `const data = window.FP_DATA` capturés par les pages
  // voient toujours les bons éléments)
  function replaceArrayInPlace(target, source) {
    if (!Array.isArray(target)) return;
    target.length = 0;
    for (const item of source) target.push(item);
  }

  // ⚠️ SOURCE UNIQUE — signature LÉGÈRE des champs AFFICHÉS quelque part : si les données live sont
  // identiques à ce qui est déjà affiché, on évite un re-rendu inutile (« grisaille »/page qui se remet).
  // Utilisée au chargement (loadDataFromSupabase) ET à la re-synchro au 1er plan (FP.refreshData). ⚠️ Doit
  // couvrir TOUS les champs affichés, sinon modifier un champ hors-liste ne déclenche pas 'fp:data-ready'
  // et l'écran garde l'ancienne valeur (cf. règle anti « cache périmé »).
  function _fpDataSig(d) {
    const f = (arr, ks) => (arr || []).map(x => ks.map(k => (x[k] ?? '')).join('|')).join(';');
    return f(d.vehicules, ['id','immat','marque','modele','version','km','kmDernierReleve','statut','chauffeur','prochainCT','dateDernierCT','derniereRevision','proprietaire','carburant','co2','puissanceFiscale','dateMiseEnCirculation','valeurAchat','prix','assurance','vin','couleur','boite','prixVente','groupes','categorie','pipelineStatut','autonomie','critAir','antiPollution','commentaire','photoUrl','dimensionPneus','sanef','cleSiege','cleSalarie','cgOrigSiege','cgOrigSalarie','cgUrl','cgFileId','dateChangementPneus','entiteRattachement','paysImmat','modeDetention'])
         + '~' + (d.vehicules || []).map(v => (v.id || '') + ':' + (v.etatDesLieux ? JSON.stringify(v.etatDesLieux) : '')).join(';')
         + '#' + f(d.amendes, ['id','statut','montant','montantTTC','montantMinore','montantForfaitaire','montantMajore','majoree','points','date','prenom','motif','numeroAvis','numeroTelepaiement','cle','avisUrl','justifUrl','commentaire','archived'])
         + '#' + (d.amendes || []).map(a => (a.id || '') + ':' + ((a.pieces || []).length) + ':' + ((a.pieces || []).map(p => (p && (p.id || p.url)) || '').join(','))).join(';')
         + '#' + f(d.factures, ['id','montantHT','montantTVA','montantTTC','type','date','vehiculeImmat','fournisseur','numeroFacture','km','description','categorie','source','conducteur','fileName','fileId','archived','url','fileUrl'])
         + '#' + (d.factures || []).map(x => (x.id || '') + ':' + ((x.pieces || []).length) + ':' + ((x.pieces || []).map(p => (p && (p.id || p.url)) || '').join(','))).join(';')
         + '#' + f(d.conducteurs, ['key','name','nom','prenom','masque','dateNaissance','poste','tel','email','adresse','permisNumero','permisExpiration','permisObtention','permisType','note'])
         + '#' + f(d.interventions, ['id','immat','date','km','garage','travaux','revision','pneus','typeEntretien','source','docUrl']);
  }

  // ===== Copie locale des listes (premier affichage de chaque page) — SOURCE UNIQUE =====
  // Rangée PAR SOCIÉTÉ. La marque « ::ok » (= le compte) n'est posée que si TOUTES les listes ont été écrites : sans
  // elle, la page suivante passe par chargement.html au lieu de démarrer sur des listes incomplètes.
  const LISTES = ['vehicules', 'amendes', 'factures', 'conducteurs', 'interventions'];
  window.FP_CACHE_KEY = 'fp_data_cache_v4_' + SOC;
  window.FP_DATA = (function depart() {
    const c = SOC ? lireJson(window.FP_CACHE_KEY) : null, d = {};
    FP._listesAbsentes = LISTES.filter((k) => !(c && Array.isArray(c[k])));   // listes pas encore connues de cette page
    LISTES.forEach((k) => { d[k] = filterSociete(c && Array.isArray(c[k]) ? c[k] : []); });
    return d;
  })();
  // Mémoire du navigateur pleine : on libère d'abord ce qui existe ailleurs — anciennes versions locales des réglages
  // (doublées par l'historique du serveur) et copies d'autres sociétés. Jamais la file des saisies en attente.
  // `tout` (dernier recours, pour ne pas perdre une saisie) : la copie des listes de CETTE société aussi, elle se relit dans la base.
  FP.allegerMemoire = function (tout) {
    try {
      if (tout) { sansCopie(); [window.FP_CACHE_KEY, window.FP_CACHE_KEY + '::ok'].forEach((k) => localStorage.removeItem(k)); }
      for (const k of Object.keys(localStorage)) {   // liste prise d'abord : effacer pendant le parcours en saute
        if (k.indexOf('fp_bak_') === 0) { const l = lireJson(k); if (Array.isArray(l) && l.length > 2) localStorage.setItem(k, JSON.stringify(l.slice(0, 2))); }
        else if (/^(fp_data_cache_v4_|fp_ctrl_|fp_docs_cache|fp_cond_cache)/.test(k) && k.indexOf('_' + SOC) < 0) localStorage.removeItem(k);
      }
    } catch (e) {}
  };
  // Une copie n'a pas pu être rangée : la page suivante démarre quand même (elle lira la base), sans repasser en boucle
  // par la page de chargement.
  const sansCopie = () => { try { sessionStorage.setItem('fp_sans_cache', UID + '|' + SOC); } catch (e) {} };
  function ecrireCopie(data, lue) {
    if (!SOC || FP._sortie || FP._perimee) return;
    // Une liste jamais reçue n'écrase JAMAIS la copie existante par du vide (page quittée avant l'arrivée des données). Base lue (`lue`) mais une
    // liste illisible : on range les autres, et la page suivante démarre sans elle au lieu de repasser sans fin par l'écran de chargement.
    const absentes = FP._listesAbsentes; if (absentes.length && !lue) return;
    if (absentes.length) sansCopie();
    const CK = window.FP_CACHE_KEY, D = window.FP_DATA || {}, copie = {};
    // Une ligne ajoutée à l'instant n'a pas encore son étiquette : sans elle, la page suivante la prendrait pour une ligne de PXP.
    LISTES.filter((k) => !absentes.includes(k)).forEach((k) => { copie[k] = (Array.isArray(data && data[k]) ? data[k] : (D[k] || [])).map((l) => (l && !l.societe ? { ...l, societe: SOC } : l)); });
    const poser = (o, complet) => { localStorage.removeItem(CK + '::ok'); localStorage.setItem(CK, JSON.stringify(o)); if (complet) localStorage.setItem(CK + '::ok', UID); };
    try { poser(copie, !absentes.length); return; } catch (e) { FP.allegerMemoire(); }
    try { poser(copie, !absentes.length); return; } catch (e) {}
    // Toujours trop gros : on garde l'essentiel (sans les factures) et la page suivante démarre quand même.
    sansCopie();
    try { const { factures, ...reste } = copie; poser(reste, false); } catch (e) { try { localStorage.removeItem(CK); } catch (e2) {} }
  }
  // La copie qui ouvre cette page a-t-elle été confirmée par la base il y a moins de 5 min, dans cet onglet et pour CETTE société ? (sinon ses chiffres
  // datent peut-être d'une autre visite : le tableau de bord attend la base pour les afficher)
  FP.copieRecente = (() => { try { const [qui, le] = JSON.parse(sessionStorage.getItem('fp_lu') || '[]'); return !!SOC && qui === UID + '|' + SOC && Math.abs(Date.now() - le) < 300000; } catch (e) { return false; } })();
  FP.refreshDataCache = () => { try { ecrireCopie(window.FP_DATA); } catch (e) {} };

  // ===== Lecture de la base, puis mise à jour de la page =====
  // La page est « construite » quand tous ses scripts ont tourné ET que ses écouteurs DOMContentLoaded sont passés.
  // Rien de ce qui arrive de la base n'est appliqué avant : sinon app.js (plus gros) n'est pas encore là — les
  // réglages étaient alors rangés au mauvais endroit et l'enregistrement suivant écrasait ceux de la société —, et la
  // page manquait l'événement « fp:data-ready » (elle restait figée sur ses valeurs de départ).
  const pageConstruite = new Promise((res) => {
    const fin = () => setTimeout(res, 0);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fin, { once: true }); else fin();
  });
  // `bubbles` : l'événement est émis sur document ; sans ça, les écouteurs posés sur window n'étaient jamais appelés.
  const annoncer = (detail) => { try { document.dispatchEvent(new CustomEvent('fp:data-ready', { detail, bubbles: true })); } catch (e) {} };
  const saisieEnCours = () => {
    const a = document.activeElement;
    if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) && !/^(checkbox|radio|button|submit|search)$/.test(a.type || '')) return true;
    return [...document.querySelectorAll('.modal-backdrop, .drawer-backdrop, .fp-dlg-backdrop, .drawer.open, [role="dialog"]')].some((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).opacity !== '0');
  };
  // Relit la base quand personne n'est en train de saisir (sinon on attend, 5 min au plus), pour ne changer ni les données ni l'écran d'une fiche ouverte.
  const lireQuandLibre = async (lire) => {
    for (let n = 0; ;) {
      while (saisieEnCours() && n < 150) { n++; await new Promise((r) => setTimeout(r, 2000)); }
      const lu = await lire();
      if (n >= 150 || !saisieEnCours()) return lu;
    }
  };

  // La base a-t-elle été LUE dans cette page (listes ET réglages de la société) ? Feu vert obligatoire de tout
  // traitement AUTOMATIQUE qui enregistre (reprise « une seule fois », semis, tâches auto, synchro…) : avant, il
  // travaillerait sur une copie périmée et enregistrerait — ou effacerait — à tort.
  FP.baseLue = () => !!(FP.depart && FP.depart.donnees && FP.depart.reglages && !FP._perimee && !window.__fpChargement);
  FP.quandBaseLue = (fn) => { FP.dbReady.then(() => { if (FP.baseLue()) fn(); else document.addEventListener('fp:data-ready', function f() { if (FP.baseLue()) { document.removeEventListener('fp:data-ready', f); fn(); } }); }); };

  const lireTables = () => pageConstruite.then(() => (FP.projections ? FP.projections.charger(client, SOC).catch(() => null) : null));
  // { lu: true, data } (data null = société sans réglages) ; { lu: false } = lecture en échec → on garde l'existant.
  async function lireReglages() {
    try {
      const r = await client.from('app_settings').select('data').eq('id', SOC).maybeSingle();
      if (!r || r.error) return { lu: false };
      return { lu: true, data: (r.data && r.data.data && typeof r.data.data === 'object') ? r.data.data : null };
    } catch (e) { return { lu: false }; }
  }
  // Réglages tels qu'ils sont EN BASE à l'instant (+ les saisies de ce poste pas encore envoyées), sans toucher à l'écran : à relire
  // juste avant de valider ce qui dépend d'un autre poste. FP.refreshSettings, lui, attend que plus aucune fenêtre ne soit ouverte.
  // null = pas lus (réseau, session perdue) : à l'appelant de décider.
  FP.reglagesEnBase = async function () {
    const debut = Date.now(), r = SOC && !FP._perimee ? await lireReglages() : null;
    return r && r.lu && r.data ? _reconcileServerSettings(r.data, null, SOC, FP.persist.aRejouer(debut)) : null;
  };
  // Lecture en échec (réseau capricieux), ou liste illisible : on retente, de plus en plus espacé ; un retour au 1er plan relance aussi.
  let listesARelire = [], essaisRates = 0;
  const donneesARelire = () => !FP.depart.donnees || listesARelire.length > 0;
  const retenter = () => {
    if (FP._perimee || FP._sortie || (FP.depart.reglages && !donneesARelire())) return;
    setTimeout(async () => { if (!FP.depart.reglages) await FP.refreshSettings(); if (donneesARelire()) await FP.refreshData(); retenter(); }, Math.min(3000 * 2 ** essaisRates++, 60000));
  };
  // Range les réglages reçus (chargement ET re-synchro — source unique) : écritures en attente ré-appliquées, tables
  // dédiées projetées, copie locale marquée société + compte, repère de fusion. Renvoie true si quelque chose a changé.
  function rangerReglages(data, tables, debut) {
    const avant = FP.settings._readLocal(), saisies = FP.persist.aRejouer(debut);
    let r = _reconcileServerSettings(data, avant, SOC, saisies);
    try { if (FP.projections) r = FP.projections.projeter(r, tables, SOC, saisies); } catch (e) {}
    const apres = JSON.stringify(r), canon = (o) => FP.elementsReglages.canon(o);
    // La base renvoie les champs dans un autre ordre que celui d'ici : ce n'est pas un changement.
    let change = avant !== apres; if (change) { try { change = canon(JSON.parse(avant)) !== canon(r); } catch (e) {} }
    FP.history.horsAction(() => FP.settings._ecrireLocal(apres));   // « Annuler » ne défait jamais ce qu'un autre appareil a saisi
    if (FP.settings._mem !== null) sansCopie();
    if (!change) return false;
    try { FP.settings.applyTheme(); FP.applyCustomNavLabels(); FP.applyNavOrder(); FP.applyNavVisibility(); FP.applyCustomTexts(); } catch (e) {}
    return true;
  }
  function rangerDonnees(data, debut) {
    // Saisies absentes de cette lecture, remises dessus : confirmées depuis qu'elle a commencé (`debut`), ou encore en file.
    // Sinon un élément supprimé « revient », et un ajout disparaît de l'écran.
    try { FP.persist.applyTo(data, FP.persist.aRejouer(debut)); } catch (e) {}
    if (FP.normalizeVehicleNames) FP.normalizeVehicleNames(data.vehicules);
    // Une liste jamais reçue qui arrive VIDE est aussi un changement : l'écran passe de « — » à 0.
    const change = _fpDataSig(window.FP_DATA) !== _fpDataSig(data) || FP._listesAbsentes.some((k) => Array.isArray(data[k]));
    FP.history.horsAction(() => LISTES.forEach((k) => { if (Array.isArray(data[k])) { replaceArrayInPlace(window.FP_DATA[k], data[k]); FP._listesAbsentes = FP._listesAbsentes.filter((x) => x !== k); } }));
    if (FP._prestaRelire) FP._prestaRelire();   // prestataires reconnus d'après les factures
    listesARelire = LISTES.filter((k) => !Array.isArray(data[k]));
    ecrireCopie(data, true);
    return change;
  }

  // Le compte et SA société, confirmés par le serveur. false : la page doit repartir ; null : pas de session, rien de ce qui est lu n'est vrai (rien n'est
  // appliqué dans les deux cas).
  async function confirmerIdentite(pageOuverte) {
    let u = null;
    try { const { data: { session } } = await client.auth.getSession(); u = session && session.user; } catch (e) {}
    if (!u) return null;                                          // session absente ou pas renouvelée (réseau) : la base répond comme à un inconnu, des listes VIDES
    if (u.id !== UID) { FP.pagePerimee('compte'); return false; }
    try { const em = String(u.email || '').toLowerCase(); localStorage.setItem('fp_email', em); FP.userEmail = em; } catch (e) {}
    let pr = null; try { pr = await client.from('profiles').select('societe,is_admin,role').eq('id', u.id).maybeSingle(); } catch (e) {}
    FP._sansProfil = !!pr && !pr.error && !pr.data;               // la base a répondu : ce compte n'a pas de profil
    if (!pr || pr.error || !pr.data) return true;                 // profil illisible (réseau) → on garde celui déjà connu
    const avant = lireJson('fp_profile'), p = { uid: UID, societe: pr.data.societe || null, is_admin: pr.data.is_admin === true, role: pr.data.role || null };
    try { localStorage.setItem('fp_profile', JSON.stringify(p)); } catch (e) {}
    FP.profile = p;
    // La page n'a pas été ouverte dans la bonne société (compte déplacé, 1re page après connexion) → on repart, sans
    // rien appliquer. Anti-boucle : au 3e essai en 20 s, on s'arrête (la page de chargement l'explique).
    let choisie = ''; try { choisie = sessionStorage.getItem('fp_societe') || localStorage.getItem('fp_societe') || ''; } catch (e) {}
    const neutre = /mes-societes\.html$/.test(location.pathname);  // page du CEO, sans société ouverte
    const attendue = estCeo(p) ? (SOC || (neutre ? '' : choisie)) : (p.societe || '');
    if (attendue === SOC && (!avant || estCeo(avant) === estCeo(p))) return true;
    if (pageOuverte) { FP.pagePerimee('societe'); return false; }  // quelqu'un s'en sert : on le dit avant de recharger
    let L = []; try { L = (JSON.parse(sessionStorage.getItem('fp_relances') || '[]')).filter((x) => Date.now() - x < 20000); } catch (e) {}
    if (L.length >= 3) return true;
    try { sessionStorage.setItem('fp_relances', JSON.stringify(L.concat(Date.now()))); } catch (e) {}
    FP._sortie = true;
    window.location.reload();
    return false;
  }

  FP.dbReady = (async function chargerDepuisLaBase() {
    if (!UID) return null;
    // Tout part en même temps (un aller-retour de moins) ; rien n'est appliqué tant que l'identité n'est pas confirmée.
    const debut = Date.now(), listes = SOC ? FP.db.loadAll().catch((e) => ({ erreur: e })) : null, reglages = SOC ? lireReglages() : null, tables = SOC ? lireTables() : null;
    const etape = (n) => { if (window.__fpChargement) document.dispatchEvent(new CustomEvent('fp:etape', { detail: n })); };   // avancement affiché par chargement.html
    const identite = await confirmerIdentite();
    if (identite === false) return new Promise(() => {});          // la page repart : plus rien ne doit s'exécuter ici
    await pageConstruite; etape(1);
    if (!SOC) return null;                                         // CEO sans société ouverte (« Mes sociétés »), compte non rattaché
    reglages.then(() => etape(2));
    let [data, r, lus] = await Promise.all([listes, reglages, tables]);
    if (!identite) { data = { erreur: new Error('session non renouvelée') }; r = { lu: false }; }
    if (FP._perimee) return null;
    etape(3);
    let reglagesChanges = false, donneesChangees = false;
    if (r.lu) reglagesChanges = rangerReglages(r.data, lus, debut);
    if (!data.erreur) donneesChangees = rangerDonnees(data, debut);
    FP.depart = { donnees: !data.erreur, reglages: r.lu };
    if (!data.erreur && r.lu) { try { sessionStorage.setItem('fp_lu', JSON.stringify([UID + '|' + SOC, Date.now()])); } catch (e) {} }
    retenter();
    if (data.erreur) {
      console.warn('[FP.db] Supabase indisponible, on reste sur les données en mémoire (copie du navigateur) :', data.erreur);
      annoncer({ source: 'local', error: String(data.erreur.message || data.erreur) });
      return null;
    }
    console.log(`[FP.db] Chargé depuis Supabase : ${data.vehicules.length} véhicules, ${data.amendes.length} amendes, ${data.factures.length} factures`);
    // Rien n'a changé (listes et réglages identiques à la copie affichée) → pas d'événement, donc pas de clignotement.
    if (donneesChangees || reglagesChanges) annoncer({ source: 'supabase', settingsChanged: reglagesChanges, counts: { vehicules: data.vehicules.length, amendes: data.amendes.length, factures: data.factures.length } });
    return data;
  })();

  // ⚠️⚠️ SOURCE UNIQUE — réconcilie les réglages SERVEUR avec le local NON ENCORE CONFIRMÉ, AVANT
  // d'écraser le cache local. Utilisé au chargement (loadAll) ET à chaque re-synchro (refreshSettings :
  // focus / online / 3 s). Sans ça, un pull serveur écrase EN BLOC :
  //  • les accusés d'alerte « ✓ Vu » (alertesVues/alertesMasquees/alertesMasqueesInfo) cochés à l'instant
  //    → l'alerte REVIENT sans raison (bug « les notifs reviennent trop souvent ») ;
  //  • un réglage saisi juste avant (profil e-mails, rappels km `notif`, couleurs, date de cycle…) encore
  //    dans la file d'écriture durable → la valeur « repart » à l'ancienne (bug « ça remet une autre valeur »).
  // Règle : (1) accusés d'alerte = UNION local∪serveur ; (2) écritures app_settings ENCORE EN ATTENTE de CE
  // poste (file durable) ré-appliquées PAR-DESSUS le serveur (objets = fusion champ par champ ; scalaires /
  // tableaux = valeur en attente). Non destructif : la file finit d'envoyer ces écritures juste après.
  // `rowId` = ligne app_settings qu'on vient de lire : seules les écritures en attente visant CETTE ligne
  // sont ré-appliquées (une écriture restée en file pour une AUTRE ligne — ex. l'ancienne 'global' — ne doit
  // JAMAIS être recopiée par-dessus les réglages de la société : ce serait réinjecter une vieille copie).
  function _reconcileServerSettings(shared, prevRaw, rowId, saisies) {
    shared = (shared && typeof shared === 'object') ? shared : {};
    try {
      const lp = prevRaw ? JSON.parse(prevRaw) : null;
      if (lp && typeof lp === 'object') {
        if (lp.alertesVues && typeof lp.alertesVues === 'object') shared.alertesVues = Object.assign({}, shared.alertesVues || {}, lp.alertesVues);
        if (Array.isArray(lp.alertesMasquees)) shared.alertesMasquees = Array.from(new Set([].concat(Array.isArray(shared.alertesMasquees) ? shared.alertesMasquees : [], lp.alertesMasquees)));
        if (lp.alertesMasqueesInfo && typeof lp.alertesMasqueesInfo === 'object') shared.alertesMasqueesInfo = Object.assign({}, shared.alertesMasqueesInfo || {}, lp.alertesMasqueesInfo);
      }
    } catch (_) {}
    try {
      // Écritures app_settings absentes de cette lecture (`saisies`) pour cette ligne, rejouées dans l'ordre sur la version serveur fraîche
      // avec la MÊME règle que leur renvoi (FP._fusion.rejouer) : seules les clés réellement modifiées par ce poste
      // sont appliquées ; une copie sans repère ne fait que combler des trous. ⚠️ Avant, la copie en attente était
      // recopiée clé par clé PAR-DESSUS le serveur : une copie de réglages par défaut (cache vide à la connexion)
      // remplaçait alors les vrais réglages à l'affichage, puis au prochain enregistrement.
      if (window.FP && FP._fusion && FP._fusion.rejouer) {
        (saisies || []).forEach(it => {
          if (it && it.op === 'upsert' && it.table === 'app_settings' && it.row && it.row.data && typeof it.row.data === 'object'
              && (!rowId || it.row.id === rowId)) shared = FP._fusion.rejouer(shared, it);
        });
      }
    } catch (_) {}
    return shared;
  }

  // ============================================================
  // RE-SYNCHRO DES RÉGLAGES — anti « cache périmé » (congés / leasing / loueurs / assureurs… vivent
  // dans app_settings, pas dans les tables véhicules/amendes/factures). RE-LIT le serveur et rafraîchit
  // l'affichage UNIQUEMENT si ça diffère. ⚠️ NE FAIT AUCUNE ÉCRITURE (lecture seule) → aucun risque
  // d'écraser le serveur. But : un client n'a JAMAIS besoin de vider son cache pour retrouver ses données.
  FP.refreshSettings = async function () {
    if (!SOC || FP._perimee || FP._refreshingSettings || !FP.settings || !FP.depart) return false;   // avant la 1re lecture : rien à re-synchroniser
    FP._refreshingSettings = true;
    try {
      const [debut, ok, r, lus] = await lireQuandLibre(() => Promise.all([Date.now(), confirmerIdentite(true), lireReglages(), lireTables()]));
      if (!ok || !r.lu || !r.data || FP._perimee || FP._sortie) return false;    // rien de fiable → on garde l'existant
      const change = rangerReglages(r.data, lus, debut), rattrapage = !FP.depart.reglages;
      FP.depart.reglages = true;
      if (change || rattrapage) annoncer({ source: 'settings-refresh', settingsChanged: change });
      return change;
    } catch (e) { console.warn('[FP.refreshSettings]', e); return false; }
    finally { FP._refreshingSettings = false; }
  };

  // ⚠️ RE-SYNCHRO DES DONNÉES (tables véhicules/amendes/factures/conducteurs) au retour du réseau ou d'une page
  // ressortie de la mémoire du navigateur : une action faite ailleurs qui vit dans une TABLE (statut d'amende, pièce
  // jointe, facture…) restait périmée à l'écran jusqu'à un rechargement à la main. Lecture seule ; l'événement ne part
  // que si quelque chose a changé (ou si la première lecture avait échoué). Anti-concurrence via FP._refreshingData.
  FP.refreshData = async function () {
    if (!SOC || FP._perimee || FP._refreshingData || !FP.depart) return false;
    FP._refreshingData = true;
    try {
      const [debut, ok, data] = await lireQuandLibre(() => Promise.all([Date.now(), confirmerIdentite(true), FP.db.loadAll()]));
      if (!ok || FP._perimee || FP._sortie) return false;          // société du compte changée ailleurs : ses listes seraient vides ici
      const change = rangerDonnees(data, debut), rattrapage = !FP.depart.donnees;
      FP.depart.donnees = true;
      if (change || rattrapage) annoncer({ source: 'data-refresh', settingsChanged: false });
      return change;
    } catch (e) { return false; }
    finally { FP._refreshingData = false; }
  };

  // Déclencheurs de re-synchro : retour de l'appli au 1er plan (crucial sur mobile/PWA ET sur PC via le
  // bfcache quand on revient avec « précédent »), retour du réseau. Anti-rafale (8 s) pour ne pas spammer.
  // On re-synchronise RÉGLAGES **et** DONNÉES (sinon une modif faite ailleurs qui vit dans une table reste
  // à l'écran jusqu'à un rechargement manuel).
  (function wireSettingsAutoRefresh() {
    // PERF navigation : au simple retour au 1er plan (focus / onglet redevenu visible), on ne relance QUE
    // les RÉGLAGES (léger) — PAS un rechargement complet des données. En effet, chaque navigation fait déjà
    // un loadAll() au chargement de la page ; un focus juste après doublait inutilement ~7-8 requêtes. Le
    // rechargement complet des DONNÉES reste déclenché par les vrais signaux « on a pu rater des écritures
    // ailleurs » : retour du réseau (online) et restauration via bfcache (pageshow persisted).
    let lastS = 0, lastD = 0;
    const settingsOnly = () => { const now = Date.now(); if (now - lastS < 8000) return; lastS = now; try { FP.refreshSettings(); if (FP.depart && donneesARelire()) FP.refreshData(); } catch (e) {} };
    const full = () => { settingsOnly(); const now = Date.now(); if (now - lastD < 8000) return; lastD = now; try { FP.refreshData(); } catch (e) {} };
    try { document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') settingsOnly(); }); } catch (e) {}
    try { window.addEventListener('focus', settingsOnly); } catch (e) {}
    try { window.addEventListener('online', full); } catch (e) {}   // réseau revenu → resync complet (anti-rafale 8 s)
    try { window.addEventListener('pageshow', (e) => { if (e && e.persisted) { lastD = 0; lastS = 0; full(); } }); } catch (e) {} // retour via bfcache (mobile)
  })();
})();
