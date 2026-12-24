// FAUSSE BASE — simule Supabase DANS le navigateur de test : aucun appel ne sort de la machine.
//  • mêmes appels que la vraie bibliothèque (tables, filtres, écritures, fonctions, session, stockage) ;
//  • mêmes DROITS que les règles d'accès de la base : le CEO (is_admin, sans société) voit et écrit tout ; tout
//    autre compte ne voit et n'écrit que SA société, une écriture ailleurs est REFUSÉE (code 42501) ;
//  • la base vit dans localStorage : partagée entre onglets, conservée au rechargement, relue par le test ;
//  • journal de tout ce qui a été lu et écrit, avec la société visée (`journal(page)`).
//
//   const base = await installerFausseBase(context, { tables, profil, active: 'SOC-B', delai: 50 });
//   await page.goto('/dashboard.html');  …  await base.table(page, 'app_settings')
//
// Données : toujours FICTIVES (dépôt public). `tables` = { nom_de_table: [lignes] }, colonnes comme en base
// (snake_case) ou comme dans l'application (camelCase) — converties toutes seules.

const COLONNES = { montantHT: 'montant_ht', montantTVA: 'montant_tva', montantTTC: 'montant_ttc', changerCG: 'changer_cg',
  prochainCT: 'prochain_ct', dateDernierCT: 'date_dernier_ct', autonomie: 'note_pneus', version: 'type_pneus' };
const enBase = (ligne) => Object.fromEntries(Object.entries(ligne).map(([k, v]) => [COLONNES[k] || k.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase()), v]));

export const CEO = { is_admin: true, societe: null, role: 'admin' };
export const compte = (societe, role = 'gestionnaire') => ({ is_admin: false, societe, role });

/** Exécuté dans la page à la place de la bibliothèque Supabase. `cfg` = { delai } (ms, nombre ou { table: ms, '*': ms }). */
function bibliotheque(cfg) {
  const lire = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const ecrire = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const SANS_SOCIETE = ['profiles', 'cron_runs'];                       // tables sans colonne « societe »
  const RESEAU = { message: 'TypeError: Failed to fetch' };
  const REFUS = { code: '42501', message: 'new row violates row-level security policy' };
  const profil = () => lire('__fb_profil', {}), compteId = () => (lire('__fb_user', {}) || {}).id;
  const ceo = () => profil().is_admin === true && !profil().societe;
  const societeDe = (t, l) => (t === 'app_settings' ? l.id : l.societe);
  const permis = (t, l) => (t === 'profiles' ? l.id === compteId() || ceo() : SANS_SOCIETE.includes(t) || ceo() || societeDe(t, l) === profil().societe);
  const cleDe = (t) => (t === 'conducteurs' ? 'key' : 'id');
  const noter = (e) => ecrire('__fb_journal', lire('__fb_journal', []).concat([Object.assign({ page: location.pathname }, e)]));
  const attendre = (t) => new Promise((r) => setTimeout(r, typeof cfg.delai === 'object' ? (cfg.delai[t] ?? cfg.delai['*'] ?? 0) : (cfg.delai || 0)));
  const copie = (x) => (x === undefined ? null : JSON.parse(JSON.stringify(x)));

  function executer(t, q) {
    if (lire('__fb_panne', false)) return { data: null, error: RESEAU, count: null };
    const tables = lire('__fb_tables', {}), lignes = tables[t] || [];
    const retenue = (l) => q.filtres.every((f) => f(l));
    const rendre = (sel) => {
      let r = sel; if (q.tri) r = r.slice().sort((a, b) => String(a[q.tri] ?? '').localeCompare(String(b[q.tri] ?? '')));
      const total = r.length; r = copie(r.slice(q.debut, q.fin + 1));
      if (q.unique) return r.length || q.unique === 'peut-etre' ? { data: r[0] || null, error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } };
      return { data: q.tete ? null : r, error: null, count: total };
    };
    if (q.op === 'select') {
      noter({ op: 'lecture', table: t, cible: q.cible });
      if (t === 'profiles') return rendre([Object.assign({ id: compteId() }, profil())]);
      return rendre(lignes.filter((l) => permis(t, l) && retenue(l)));
    }
    if (q.op === 'insert' || q.op === 'upsert') {
      const nouvelles = [].concat(q.valeur), refuse = nouvelles.some((l) => !permis(t, l));
      noter({ op: 'ecriture', table: t, cible: societeDe(t, nouvelles[0] || {}), refuse, n: nouvelles.length });
      if (refuse) return { data: null, error: REFUS };
      nouvelles.forEach((l) => { const i = lignes.findIndex((x) => x[cleDe(t)] === l[cleDe(t)]); if (i >= 0) lignes[i] = Object.assign({}, lignes[i], l, { rev: (lignes[i].rev || 0) + 1 }); else lignes.push(Object.assign({ rev: 1 }, l)); });
      tables[t] = lignes; ecrire('__fb_tables', tables); return rendre(nouvelles);
    }
    const visees = lignes.filter((l) => permis(t, l) && retenue(l));
    noter({ op: q.op === 'delete' ? 'suppression' : 'ecriture', table: t, cible: q.cible, n: visees.length });
    if (q.op === 'delete') tables[t] = lignes.filter((l) => !visees.includes(l));
    else visees.forEach((l) => Object.assign(l, q.valeur, { rev: (l.rev || 0) + 1 }));
    ecrire('__fb_tables', tables); return rendre(visees);
  }

  function requete(t) {
    const q = { op: 'select', filtres: [], debut: 0, fin: 999, tri: null, unique: null, tete: false, valeur: null, cible: null };
    const filtre = (col, f) => { q.filtres.push((l) => f(l[col])); };
    const methodes = {
      select: (_c, o) => { if (o && o.head) q.tete = true; }, insert: (v) => { q.op = 'insert'; q.valeur = copie(v); }, upsert: (v) => { q.op = 'upsert'; q.valeur = copie(v); },
      update: (v) => { q.op = 'update'; q.valeur = copie(v); }, delete: () => { q.op = 'delete'; },
      eq: (c, v) => { if (c === 'id' || c === 'societe') q.cible = v; filtre(c, (x) => String(x) === String(v)); }, neq: (c, v) => filtre(c, (x) => String(x) !== String(v)),
      in: (c, l) => filtre(c, (x) => l.map(String).includes(String(x))), is: (c, v) => filtre(c, (x) => (x ?? null) === v),
      gte: (c, v) => filtre(c, (x) => x != null && x >= v), lte: (c, v) => filtre(c, (x) => x != null && x <= v), gt: (c, v) => filtre(c, (x) => x != null && x > v), lt: (c, v) => filtre(c, (x) => x != null && x < v),
      order: (c) => { q.tri = q.tri || c; }, range: (a, b) => { q.debut = a; q.fin = b; }, limit: (n) => { q.fin = q.debut + n - 1; },
    };
    const executerApres = () => attendre(t).then(() => executer(t, q));
    const p = new Proxy({}, { get: (_o, m) => {
      if (m === 'then') return (a, b) => executerApres().then(a, b);
      if (m === 'catch') return (b) => executerApres().catch(b);
      if (m === 'single' || m === 'maybeSingle') return () => { q.unique = m === 'single' ? 'oui' : 'peut-etre'; return p; };
      return (...args) => { if (methodes[m]) methodes[m](...args); return p; };                 // méthode inconnue : ignorée, chaînable
    } });
    return p;
  }

  // Fonctions de la base (RPC) : celles des réglages par élément agissent pour de vrai, les autres sont notées.
  async function fonction(nom, a) {
    await attendre('rpc'); a = a || {};
    if (lire('__fb_panne', false)) return { data: null, error: RESEAU };
    const soc = a.p_societe, refuse = soc !== undefined && !(ceo() || soc === profil().societe);
    noter({ op: 'fonction', nom, cible: soc, collection: a.p_collection, cle: a.p_cle, refuse }); if (refuse) return { data: null, error: REFUS };
    if (nom === 'fp_element_enregistrer' || nom === 'fp_element_archiver') {
      const tables = lire('__fb_tables', {}), L = (tables.settings_items || []).filter((x) => !(x.societe === soc && x.collection === a.p_collection && x.cle === a.p_cle));
      if (nom === 'fp_element_enregistrer') L.push({ id: 'i' + Date.now() + L.length, societe: soc, collection: a.p_collection, cle: a.p_cle, valeur: a.p_valeur, ordre: a.p_ordre, archived_at: null });
      tables.settings_items = L; ecrire('__fb_tables', tables);
    }
    return { data: 1, error: null };
  }

  const session = () => { const u = lire('__fb_user', null); return u ? { user: u, access_token: 't', refresh_token: 'r' } : null; };
  const canal = () => { const c = { on: () => c, subscribe: () => c, unsubscribe() {} }; return c; };
  window.supabase = { createClient: () => ({
    from: requete, rpc: (n, a) => fonction(n, a),
    auth: { getSession: async () => ({ data: { session: session() }, error: null }), getUser: async () => ({ data: { user: (session() || {}).user || null }, error: null }), refreshSession: async () => ({ data: { session: session() }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({ error: null }), updateUser: async () => ({ data: {}, error: null }) },
    functions: { invoke: async (nom) => { noter({ op: 'serveur', nom }); return { data: { ok: true }, error: null }; } },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }), upload: async () => ({ data: null, error: REFUS }), list: async () => ({ data: [], error: null }) }) },
    channel: canal, removeChannel() {},
  }) };
}

/** Remplit la base et ouvre la session, une seule fois par navigateur (les rechargements gardent l'état). */
function amorcer(o) {
  try {
    if (localStorage.getItem('__fb_tables')) return;
    const poser = (k, v) => localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    poser('__fb_tables', o.tables); poser('__fb_profil', o.profil); poser('__fb_user', o.utilisateur); poser('__fb_journal', '[]'); if (o.panne) poser('__fb_panne', 'true');
    poser('sb-' + o.projet + '-auth-token', { access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, user: o.utilisateur });
    poser('fp_remember_me', '1'); poser('fp_last_uid', o.utilisateur.id); poser('fp_profile', o.profil); if (o.active) poser('fp_societe', o.active);
    Object.entries(o.local || {}).forEach(([k, v]) => poser(k, v));
  } catch (e) { /* page sans stockage (about:blank) */ }
}

/**
 * Branche la fausse base sur un navigateur de test. `options` :
 *   tables, profil (CEO par défaut), active (société ouverte), utilisateur, delai, panne (base injoignable au départ),
 *   local (autres clés du navigateur), retards ({ 'app.min.js': 1200 } = fichier lent à arriver).
 */
export async function installerFausseBase(context, options = {}) {
  const o = { profil: CEO, utilisateur: { id: 'uid-test', email: 'essai@exemple.test' }, delai: 20, retards: {}, ...options };
  const tables = Object.fromEntries(Object.entries(o.tables || {}).map(([t, L]) => [t, L.map((l) => (t === 'app_settings' || t === 'settings_items' ? { rev: 1, archived_at: null, ...l } : enBase(l)))]));
  await context.addInitScript(amorcer, { tables, profil: o.profil, utilisateur: o.utilisateur, active: o.active, panne: !!o.panne, local: o.local, projet: 'tzjuptlzoywjeigmyfuj' });
  await context.route('**/*', async (r) => {
    const url = new URL(r.request().url());
    if (!/^(127\.0\.0\.1|localhost)$/.test(url.hostname)) return r.abort();                       // rien ne sort de la machine
    if (url.pathname.endsWith('/vendor/supabase.js')) return r.fulfill({ contentType: 'application/javascript; charset=utf-8', body: `(${bibliotheque})(${JSON.stringify({ delai: o.delai })});` });
    const lent = Object.keys(o.retards).find((f) => url.pathname.endsWith('/' + f));
    if (lent) await new Promise((z) => setTimeout(z, o.retards[lent]));
    return r.continue().catch(() => {});
  });
  const relire = (page, cle) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), cle);
  return {
    table: async (page, nom) => ((await relire(page, '__fb_tables')) || {})[nom] || [],
    reglages: async (page, societe) => ((((await relire(page, '__fb_tables')) || {}).app_settings || []).find((l) => l.id === societe) || {}).data || null,
    journal: async (page) => (await relire(page, '__fb_journal')) || [],
    panne: (page, oui) => page.evaluate((v) => localStorage.setItem('__fb_panne', JSON.stringify(v)), !!oui),
  };
}
