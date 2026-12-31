// FAUSSE BASE — imite Supabase pour les tests : aucun appel ne sort de la machine.
//  • elle vit dans le test (Node), pas dans le navigateur : plusieurs onglets, et même plusieurs navigateurs (deux
//    appareils, deux comptes), partagent la MÊME base ;
//  • mêmes DROITS que les règles d'accès de la vraie : le CEO (is_admin, sans société) lit et écrit tout ; tout autre
//    compte ne lit et n'écrit que SA société ; une ligne sans société vaut « PXP » ; une écriture ailleurs est REFUSÉE ;
//  • mêmes REFUS : colonne qui n'existe pas dans la table (PGRST204), identifiant déjà pris (23505), texte dans une colonne de date (22007), réglage précieux vidé d'un coup (P0001, liste relue dans la migration) ;
//  • journal de tout ce qui est lu et écrit, avec la société visée.
//
//   const base = await installerFausseBase(context, { tables, active: 'SOC-B' });      // CEO, dans SOC-B
//   await installerFausseBase(autreNavigateur, { base, profil: compte('SOC-A') });     // 2e appareil, même base
//   base.table('app_settings') · base.reglages('SOC-B') · base.journal() · base.panne(true)
//
// Données : toujours FICTIVES (dépôt public). `tables` = { nom_de_table: [lignes] }, colonnes comme dans l'application
// (camelCase) ou comme en base (snake_case). null au lieu d'une liste = cette table n'existe pas en base.
import { readFileSync } from 'node:fs';
import { COLONNES_TABLES } from './colonnes-tables.js';
import { guichet } from './guichet.js';

const PROJET = 'tzjuptlzoywjeigmyfuj';
const COLONNES = { montantHT: 'montant_ht', montantTVA: 'montant_tva', montantTTC: 'montant_ttc', changerCG: 'changer_cg',
  prochainCT: 'prochain_ct', dateDernierCT: 'date_dernier_ct' };
// Fiche véhicule seulement : deux colonnes portent un autre nom dans l'application (un dossier d'achat a sa propre colonne « version »).
const COLONNES_VEHICULE = { autonomie: 'note_pneus', version: 'type_pneus' };
const enBase = (table, ligne) => Object.fromEntries(Object.entries(ligne).map(([k, v]) => [(table === 'vehicules' && COLONNES_VEHICULE[k]) || COLONNES[k] || k.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase()), v]));
const copie = (x) => (x === undefined ? null : JSON.parse(JSON.stringify(x)));
const cleDe = (t) => ({ conducteurs: 'key', edl_signatures: 'token', controle_findings: 'societe', gmail_connexions: 'societe' })[t] || 'id';
const TELLES_QUELLES = ['app_settings', 'settings_items', 'driver_absences', 'vehicle_assignments', 'lease_contracts', 'lease_overrides'];

export const CEO = { is_admin: true, societe: null, role: 'admin' };
export const compte = (societe, role = 'gestionnaire') => ({ is_admin: false, societe, role });

const PRECIEUSES = (() => {
  const sql = readFileSync('supabase/migrations/20261017120000_app_settings_anti_vidage.sql', 'utf8')      /* (tests lancés depuis la racine du projet) */;
  return [...sql.match(/precieuses text\[\] := array\[([\s\S]*?)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
})();
// Configuration réservée à l'admin, et réglages réservés au CEO : mêmes listes que la garde de la vraie base.
const GARDE = readFileSync('supabase/migrations/20261228190000_droits_par_role.sql', 'utf8');
const listeSql = (motif) => [...GARDE.match(motif)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
export const CONFIG = listeSql(/config text\[\] := array\[([\s\S]*?)\]/), RESERVE_CEO = listeSql(/foreach k in array array\[('archivee'[^\]]*)\]/);
const pareil = (a, b) => JSON.stringify(trier(a ?? null)) === JSON.stringify(trier(b ?? null));
function gardeReglages(p, avant, apres) {
  if (!p || (p.is_admin && !p.societe)) return null;
  const a = avant || {}, b = apres || {}, non = (k) => ({ data: null, count: null, error: { code: '42501', message: 'Configuration societe (' + k + ') reservee a l\'administrateur.' } }), dom = (x) => (x.profil && x.profil.mailDomaineEnvoi) || '';
  const k = RESERVE_CEO.find((c) => !pareil(a[c], b[c])) || (dom(a) !== dom(b) && 'domaine d\'envoi'); if (k) return non(k);
  if (p.role === 'admin') return null;
  const c = CONFIG.find((x) => !pareil(a[x], b[x])); if (c) return non(c);
  const sans = (x) => { const { logoUrl, ...r } = x.profil || {}; return r; }; return pareil(sans(a), sans(b)) ? null : non('profil');
}
// Colonnes de date : la vraie base refuse un texte (« » ou « — »), et toute la ligne avec.
const DATE_BASE = /^(date(_.+)?|derniere_revision|prochain_ct|anti_pollution|permis_(obtention|expiration))$/;
const malTypee = (t, l) => { const k = TELLES_QUELLES.includes(t) ? null : Object.keys(l).find((c) => DATE_BASE.test(c) && typeof l[c] === 'string' && !/^\d{4}-\d{2}-\d{2}/.test(l[c])); return k ? { data: null, count: null, error: { code: '22007', message: 'invalid input syntax for type date: "' + l[k] + '" (' + t + '.' + k + ')' } } : null; };
// Colonne absente de la table : toute la ligne est refusée, avec le message exact de la vraie base.
const inconnue = (t, l) => { const c = COLONNES_TABLES[t] && COLONNES_TABLES[t].split(' '), k = c && Object.keys(l).find((x) => !c.includes(x)); return k ? { data: null, count: null, error: { code: 'PGRST204', message: "Could not find the '" + k + "' column of '" + t + "' in the schema cache" } } : null; };
const taille = (v) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0);

// La vraie base ne garde pas l'ordre des clés d'un objet (jsonb : les plus courtes d'abord, puis l'ordre alphabétique).
const trier = (v) => (Array.isArray(v) ? v.map(trier) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map((k) => [k, trier(v[k])])) : v);
const commeJsonb = (l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, trier(v)]));

class Base {
  constructor(tables = {}) {
    this.tables = Object.fromEntries(Object.entries(tables).map(([t, L]) => [t, L && L.map((l) => (t === 'app_settings' ? { rev: 0, ...copie(l) } : TELLES_QUELLES.includes(t) ? { deleted_at: null, ...copie(l) } : enBase(t, copie(l))))]));
    this.comptes = {}; this.notes = []; this.enPanne = false; this.fichiers = {}; this.n = 1000;
  }
  table(nom) { return copie(this.tables[nom] || []); }
  reglages(societe) { return (this.table('app_settings').find((l) => l.id === societe) || {}).data || null; }
  journal() { return copie(this.notes); }
  /** Un autre appareil change les réglages (la version avance, comme en base : un enregistrement parti d'avant est refait). */
  ailleurs(societe, fn) { const l = this.tables.app_settings.find((x) => x.id === societe); fn(l.data); l.rev = (l.rev || 0) + 1; }
  panne(oui) { this.enPanne = !!oui; }

  // ----- droits -----
  _ceo(uid) { const p = this.comptes[uid]; return !!p && p.is_admin === true && !p.societe; }
  _permis(uid, t, l) {
    if (this._ceo(uid)) return true;
    const p = this.comptes[uid]; if (!p || !p.societe) return false;
    if (['cron_runs', 'jis_mail_templates', 'jis_private_settings', 'support_messages'].includes(t)) return false;
    return (t === 'app_settings' ? l.id : (l.societe ?? 'PXP')) === p.societe;
  }

  // ----- requêtes -----
  executer(uid, page, q) {
    const REFUS = { data: null, count: null, error: { code: '42501', message: 'new row violates row-level security policy for table "' + q.table + '"' } };
    const cible = (q.filtres.find((f) => f[1] === (q.table === 'app_settings' ? 'id' : 'societe') && f[0] === 'eq') || [])[2] ?? (q.filtres.some((f) => f[0] === 'or' && /societe\.eq\.PXP/.test(f[1])) ? 'PXP' : null);
    const noter = (e) => this.notes.push({ page, uid, table: q.table, ...e });
    if (q.table === 'profiles') {
      const L = Object.entries(this.comptes).map(([id, p]) => ({ id, ...p })).filter((l) => l.id === uid || this._ceo(uid));
      return this._rendre(q, L.filter((l) => this._retient(q, l)));
    }
    if (this.tables[q.table] === null) return { data: null, count: null, error: { code: 'PGRST205', message: 'Could not find the table "public.' + q.table + '" in the schema cache' } };
    const T = (this.tables[q.table] = this.tables[q.table] || []), cle = cleDe(q.table);
    if (q.op === 'select') { noter({ op: 'lecture', cible, colonnes: q.colonnes }); return this._rendre(q, T.filter((l) => this._permis(uid, q.table, l) && this._retient(q, l))); }
    if (q.op === 'insert' || q.op === 'upsert') {
      const lignes = [].concat(q.valeur), defaut = { created_at: '2026-12-24T09:00:00.000Z' };
      for (const l of lignes) { const e = inconnue(q.table, l) || malTypee(q.table, l); if (e) { noter({ op: 'ecriture', cible: l.societe ?? 'PXP', refuse: 'type' }); return e; } }
      const societe = q.table === 'app_settings' ? (lignes[0] || {}).id : ((lignes[0] || {}).societe ?? 'PXP');
      for (const l of lignes) {
        const deja = l[cle] == null ? null : T.find((x) => String(x[cle]) === String(l[cle]));
        if (deja && q.op === 'insert') { noter({ op: 'ecriture', cible: societe, refuse: 'doublon' }); return { data: null, count: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "' + q.table + '_pkey"' } }; }
        if (!this._permis(uid, q.table, l) || (deja && !this._permis(uid, q.table, deja))) { noter({ op: 'ecriture', cible: societe, refuse: 'droits' }); return REFUS; }
      }
      const faites = [];
      for (const l of lignes) {
        const deja = l[cle] == null ? null : T.find((x) => String(x[cle]) === String(l[cle]));
        if (deja) { const e = this._modifier(q.table, deja, l, uid); if (e) { noter({ op: 'ecriture', cible: societe, refuse: 'garde-fou' }); return e; } faites.push(deja); }
        else { const neuve = { ...(q.table === 'app_settings' ? { rev: 0 } : defaut), ...copie(l) }; if (neuve[cle] == null) neuve[cle] = 'auto-' + (this.n++); T.push(neuve); faites.push(neuve); }
      }
      noter({ op: 'ecriture', cible: societe, n: lignes.length }); return this._rendre(q, faites);
    }
    const visees = T.filter((l) => this._permis(uid, q.table, l) && this._retient(q, l));
    if (q.op === 'delete') { this.tables[q.table] = T.filter((l) => !visees.includes(l)); noter({ op: 'suppression', cible, n: visees.length }); return this._rendre(q, visees); }
    { const e = inconnue(q.table, q.valeur) || malTypee(q.table, q.valeur); if (e) { noter({ op: 'ecriture', cible, refuse: 'type' }); return e; } }
    for (const l of visees) {
      if (!this._permis(uid, q.table, { ...l, ...q.valeur })) { noter({ op: 'ecriture', cible, refuse: 'droits' }); return REFUS; }
      const e = this._modifier(q.table, l, q.valeur, uid); if (e) { noter({ op: 'ecriture', cible, refuse: 'garde-fou' }); return e; }
    }
    noter({ op: 'ecriture', cible, n: visees.length }); return this._rendre(q, visees);
  }
  _modifier(t, ligne, v, uid) {
    if (t === 'app_settings') {
      const g = v.data && gardeReglages(this.comptes[uid], ligne.data, v.data); if (g) return g;
      const vide = v.data && PRECIEUSES.find((k) => taille((ligne.data || {})[k]) >= 2 && taille(v.data[k]) === 0);
      if (vide) return { data: null, count: null, error: { code: 'P0001', message: 'Enregistrement refusé : la liste « ' + vide + ' » aurait été vidée d\'un coup.' } };
      ligne.rev = (ligne.rev || 0) + 1;
    }
    Object.assign(ligne, copie(v)); return null;
  }
  _condition(f, l) {
    const [op, col, v] = f, x = l[col] === undefined ? null : l[col], s = String(x), motif = () => new RegExp('^' + String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '[\\s\\S]*').replace(/_/g, '.') + '$', op === 'ilike' ? 'i' : '');
    switch (op) {
      case 'eq': return x !== null && s === String(v); case 'neq': return x !== null && s !== String(v);
      case 'is': return v === null || v === 'null' ? x === null : x === (v === true || v === 'true'); case 'in': return v.map(String).includes(s);
      case 'gt': return x !== null && x > v; case 'gte': return x !== null && x >= v; case 'lt': return x !== null && x < v; case 'lte': return x !== null && x <= v;
      case 'like': case 'ilike': return x !== null && motif().test(s);
      case 'not': return !this._condition([v, col, f[3]], l);
      case 'or': return col.split(/,(?=[\w>-]+\.)/).some((c) => { const m = c.match(/^([\w>-]+)\.(not\.)?(\w+)\.(.*)$/); const ok = this._condition([m[3], m[1], m[4]], l); return m[2] ? !ok : ok; });
      default: throw new Error('fausse base : filtre inconnu « ' + op + ' »');
    }
  }
  // « pieces->0->>v » : filtre sur une valeur rangée dans une colonne JSON, comparée comme du texte (comme la vraie base).
  _retient(q, l) {
    return q.filtres.every((f) => { if (typeof f[1] !== 'string' || !/->/.test(f[1]) || f[0] === 'or') return this._condition(f, l); const [col, ...k] = f[1].split(/->>?/), v = k.reduce((o, x) => (o == null ? null : o[x] ?? null), l[col]); return this._condition(f, { ...l, [f[1]]: v == null ? null : typeof v === 'object' ? JSON.stringify(v) : String(v) }); });
  }
  _rendre(q, sel) {
    let r = sel;
    if (q.tri.length) r = r.slice().sort((a, b) => { for (const [c, desc] of q.tri) { const x = a[c], y = b[c]; if (x === y) continue; const n = x == null ? 1 : y == null ? -1 : x < y ? -1 : 1; return desc ? -n : n; } return 0; });
    const total = r.length; r = r.slice(q.debut, q.fin + 1).map((l) => this._colonnes(q.colonnes, commeJsonb(q.table === 'amendes' ? { ...copie(l), pieces: l.pieces ?? [] } : copie(l))));
    if (q.unique) return r.length || q.unique === 'peut-etre' ? { data: r[0] || null, error: null, count: total } : { data: null, error: { code: 'PGRST116', message: 'no rows' }, count: 0 };
    return { data: q.tete || (q.op !== 'select' && !q.rend) ? null : r, error: null, count: total };
  }
  // « alias:data->cle » (les autres colonnes sont rendues telles quelles, toutes).
  _colonnes(c, l) {
    if (!c || !/->/.test(c)) return l;
    return Object.fromEntries(c.split(',').map((x) => { const [alias, chemin] = x.includes(':') ? x.split(':') : [x, x], [col, ...reste] = chemin.trim().split(/->>?/); return [alias.trim(), reste.reduce((o, k) => (o == null ? null : o[k] ?? null), l[col] ?? null)]; }));
  }

  // ----- fonctions de la base (celles qui rangent des données agissent pour de vrai) -----
  fonction(uid, page, nom, a = {}) {
    const soc = a.p_societe, refuse = soc !== undefined && !this._permis(uid, 'x', { societe: soc });
    this.notes.push({ page, uid, op: 'fonction', nom, cible: soc, collection: a.p_collection, cle: a.p_cle ?? a.p_cond_key ?? a.p_veh_id ?? a.p_id, ...(refuse ? { refuse: 'droits' } : {}) });
    if (refuse) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
    const table = (t) => (this.tables[t] = this.tables[t] || []), sans = (t, f) => { this.tables[t] = table(t).filter((l) => !(l.societe === soc && f(l))); }, id = () => this.n++;
    // Ordre null = celui de la base ne change pas (coalesce(p_ordre, ordre)).
    const poser = (t, cle, v) => { const l = table(t).find((x) => x.societe === soc && Object.keys(cle).every((k) => x[k] === cle[k])); if (l) Object.assign(l, v, a.p_ordre == null ? {} : { ordre: a.p_ordre }); else table(t).push({ id: id(), societe: soc, ...cle, ...v, ordre: a.p_ordre ?? 0, deleted_at: null }); };
    // Guichet des réservations. base.sansGuichet = true : la migration n'est pas encore passée.
    if (nom === 'fp_reserver') {
      if (this.sansGuichet) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fp_reserver' } };
      const ligne = table('app_settings').find((l) => l.id === soc);
      return { data: copie(guichet(ligne, table('reservations'), soc, a.p_type, a.p_resa, (L) => this._modifier('app_settings', ligne, { data: { ...ligne.data, reservations: L } }, uid))), error: null };
    }
    const actes = {
      fp_element_enregistrer: () => poser('settings_items', { collection: a.p_collection, cle: a.p_cle }, { valeur: a.p_valeur }),
      fp_element_archiver: () => sans('settings_items', (l) => l.collection === a.p_collection && l.cle === a.p_cle),
      fp_conges_remplacer: () => { sans('driver_absences', (l) => l.cond_key === a.p_cond_key); a.p_conges.forEach((c) => table('driver_absences').push({ id: id(), societe: soc, cond_key: a.p_cond_key, ...c, deleted_at: null })); },
      fp_conges_renommer: () => table('driver_absences').forEach((l) => { if (l.societe === soc && l.cond_key === a.p_ancienne) l.cond_key = a.p_nouvelle; }),
      fp_affectations_remplacer: () => { sans('vehicle_assignments', (l) => l.veh_id === a.p_veh_id); a.p_periodes.forEach((p, ordre) => { const { conducteur, debut, fin, kmDebut, kmFin, kmDebutManuel, kmFinManuel, debutManuel, ...extra } = p; table('vehicle_assignments').push({ id: id(), societe: soc, veh_id: a.p_veh_id, ordre, conducteur, debut, fin, km_debut: kmDebut ?? null, km_fin: kmFin ?? null, km_debut_manuel: !!kmDebutManuel, km_fin_manuel: !!kmFinManuel, debut_manuel: !!debutManuel, extra, deleted_at: null }); }); },
      fp_contrat_lld_enregistrer: () => poser('lease_contracts', { contrat_id: a.p_id }, { contrat: a.p_contrat }),
      fp_contrat_lld_archiver: () => sans('lease_contracts', (l) => l.contrat_id === a.p_id),
      fp_forfait_leasing_enregistrer: () => { sans('lease_overrides', (l) => l.cle === a.p_cle); table('lease_overrides').push({ id: id(), societe: soc, cle: a.p_cle, forfait: a.p_forfait, deleted_at: null }); },
      fp_forfait_leasing_archiver: () => sans('lease_overrides', (l) => l.cle === a.p_cle),
    };
    if (actes[nom]) actes[nom]();
    return { data: nom === 'fp_mes_societes' ? [] : 1, error: null };
  }
}

/** Exécuté dans la page À LA PLACE de la bibliothèque Supabase : mêmes appels, envoyés au test. */
function bibliotheque(projet) {
  const JETON = 'sb-' + projet + '-auth-token', jeton = () => { try { return JSON.parse(localStorage.getItem(JETON) || 'null'); } catch (e) { return null; } };
  const demander = async (sorte, corps) => {
    const t = jeton();
    try { const r = await fetch('/__fausse-base', { method: 'POST', keepalive: true, body: JSON.stringify({ sorte, uid: t && t.user && t.user.id, page: location.pathname, ...corps }) }); return await r.json(); }
    catch (e) { return { data: null, count: null, error: { message: 'TypeError: Failed to fetch' } }; }
  };
  function requete(table) {
    const q = { table, op: 'select', filtres: [], debut: 0, fin: 999, tri: [], unique: null, tete: false, rend: false, valeur: null, colonnes: null };
    const M = { select: (c, o) => { q.colonnes = c || null; q.rend = true; if (o && o.head) q.tete = true; }, insert: (v) => { q.op = 'insert'; q.valeur = v; }, upsert: (v) => { q.op = 'upsert'; q.valeur = v; }, update: (v) => { q.op = 'update'; q.valeur = v; }, delete: () => { q.op = 'delete'; },
      not: (c, op, v) => q.filtres.push(['not', c, op, v]), or: (e) => q.filtres.push(['or', e]), order: (c, o) => q.tri.push([c, !!(o && o.ascending === false)]), range: (a, b) => { q.debut = a; q.fin = b; }, limit: (n) => { q.fin = q.debut + n - 1; },
      single: () => { q.unique = 'oui'; }, maybeSingle: () => { q.unique = 'peut-etre'; }, abortSignal: () => {} };
    ['eq', 'neq', 'is', 'in', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike'].forEach((op) => { M[op] = (c, v) => q.filtres.push([op, c, v]); });
    const p = { then: (a, b) => demander('requete', { q }).then(a, b), catch: (b) => demander('requete', { q }).catch(b) };
    Object.keys(M).forEach((m) => { p[m] = (...x) => { M[m](...x); return p; }; });
    return p;
  }
  const session = () => { const t = jeton(); return t && t.user ? { user: t.user, access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at } : null; };
  const canal = () => { const c = { on: () => c, subscribe: () => c, unsubscribe() {} }; return c; };
  window.supabase = { createClient: () => ({
    from: requete, rpc: (nom, args) => demander('fonction', { nom, args }),
    auth: {
      getSession: async () => ({ data: { session: session() }, error: null }), getUser: async () => ({ data: { user: (session() || {}).user || null }, error: null }), refreshSession: async () => ({ data: { session: session() }, error: null }),
      signInWithPassword: async ({ email }) => { const r = await demander('connexion', { email }); if (r.user) localStorage.setItem(JETON, JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, user: r.user })); return r.user ? { data: { user: r.user, session: session() }, error: null } : { data: {}, error: { message: 'Invalid login credentials' } }; },
      signOut: async () => { localStorage.removeItem(JETON); return { error: null }; }, updateUser: async () => ({ data: {}, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    functions: { invoke: (nom, o) => demander('serveur', { nom, corps: o && o.body }) },
    storage: { from: (seau) => ({ createSignedUrl: async (c) => ({ data: { signedUrl: '/__fichier?' + c }, error: null }), getPublicUrl: (c) => ({ data: { publicUrl: 'https://' + projet + '.supabase.co/storage/v1/object/public/' + seau + '/' + c } }), upload: (c) => demander('fichier', { chemin: c }), remove: (l) => demander('fichiers-effaces', { chemins: l }), list: async () => ({ data: [], error: null }) }) },
    channel: canal, removeChannel() {},
  }) };
}

/** Ouvre la session, une seule fois par navigateur (les rechargements et les nouveaux onglets gardent l'état). */
function amorcer(o) {
  try {
    if (localStorage.getItem('sb-test-amorce')) return;
    const poser = (k, v) => localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)), u = o.utilisateur;
    poser('sb-test-amorce', '1');
    if (!u) return;
    poser('sb-' + o.projet + '-auth-token', { access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, user: u });
    poser('fp_remember_me', '1'); poser('fp_last_uid', u.id); poser('fp_cache_uid', u.id); poser('fp_profile', { uid: u.id, ...o.profil });
    const soc = o.profil.societe || o.active || ''; if (soc && !o.profil.societe) poser('fp_societe', soc);
    if (soc && o.copies) {                                                   // page déjà visitée : ses données sont en mémoire
      poser('fp_data_cache_v4_' + soc, o.copies.listes); poser('fp_data_cache_v4_' + soc + '::ok', u.id);
      poser('auto_flotte_settings_' + soc, o.copies.reglages); poser('auto_flotte_settings_' + soc + '::soc', soc); poser('auto_flotte_settings_' + soc + '::uid', u.id);
    }
    Object.entries(o.local || {}).forEach(([k, v]) => poser(k, v));
  } catch (e) { /* page sans stockage (about:blank) */ }
}

/**
 * Branche la fausse base sur un navigateur de test. `options` :
 *   base (partagée avec un autre navigateur) ou tables ; profil (CEO par défaut) ; active (société ouverte par le CEO) ;
 *   utilisateur ({ id, email }, null = pas connecté) ; froid (navigateur neuf : rien en mémoire, la page passe par
 *   chargement.html) ; delai (ms, nombre ou { table: ms, '*': ms }) ; panne ; local (autres clés du navigateur) ;
 *   retards ({ 'app.min.js': 1200 } = fichier lent à arriver) ;
 *   fiche: false (la société ouverte n'a pas de fiche en base = supprimée) ;
 *   serveur ((nom, corps, base) => ({ data, error })) = réponse des fonctions du serveur (manage-users…).
 */
export async function installerFausseBase(context, options = {}) {
  const o = { profil: CEO, utilisateur: { id: 'uid-test', email: 'essai@exemple.test' }, delai: 15, retards: {}, ...options };
  const base = o.base || new Base(o.tables), u = o.utilisateur, soc = o.profil.societe || o.active || '';
  // une société ouverte existe forcément : sans fiche fournie par le test, on lui en crée une à son nom (fiche: false pour l'éviter)
  if (soc && o.fiche !== false && !base.table('app_settings').some((l) => l.id === soc)) base.tables.app_settings = [...(base.tables.app_settings || []), { id: soc, rev: 0, data: { societe: { nom: soc } } }];
  if (u) base.comptes[u.id] = { email: u.email, ...o.profil };
  if (o.panne !== undefined) base.panne(o.panne);
  const duSien = (t) => ((o.tables || {})[t] || []).filter((l) => (l.societe ?? 'PXP') === soc);
  const copies = !o.froid && soc && !o.base ? { listes: Object.fromEntries(['vehicules', 'amendes', 'factures', 'conducteurs', 'interventions'].map((t) => [t, duSien(t)])), reglages: base.reglages(soc) || {} } : null;
  await context.addInitScript(amorcer, { profil: o.profil, utilisateur: u, active: o.active, local: o.local, projet: PROJET, copies });
  await context.route('**/*', async (r) => {
    const url = new URL(r.request().url());
    if (!/^(127\.0\.0\.1|localhost)$/.test(url.hostname)) return r.abort();                       // rien ne sort de la machine
    if (url.pathname === '/__fausse-base') {
      const d = r.request().postDataJSON(), t = d.q ? d.q.table : d.sorte, ms = typeof o.delai === 'object' ? (o.delai[t] ?? o.delai['*'] ?? 0) : o.delai;
      if (ms) await new Promise((z) => setTimeout(z, ms));
      if (base.enPanne) return r.abort().catch(() => {});
      let rep = { data: { ok: true }, error: null };
      if (d.sorte === 'requete') rep = base.executer(d.uid, d.page, d.q);
      else if (d.sorte === 'fonction') rep = base.fonction(d.uid, d.page, d.nom, d.args);
      else if (d.sorte === 'connexion') { const c = Object.entries(base.comptes).find(([, p]) => p.email === d.email); rep = { user: c ? { id: c[0], email: d.email } : null }; }
      else { base.notes.push({ page: d.page, uid: d.uid, op: d.sorte, nom: d.nom, corps: d.corps, chemins: d.chemins || (d.chemin ? [d.chemin] : undefined) }); if (d.sorte === 'fichier') rep = { data: { path: d.chemin }, error: null }; else if (d.sorte === 'serveur' && o.serveur) rep = o.serveur(d.nom, d.corps, base) || rep; }
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify(rep) }).catch(() => {});
    }
    if (url.pathname.endsWith('/vendor/supabase.js')) return r.fulfill({ contentType: 'application/javascript; charset=utf-8', body: `(${bibliotheque})(${JSON.stringify(PROJET)});` });
    const lent = Object.keys(o.retards).find((f) => url.pathname.endsWith('/' + f));
    if (lent) await new Promise((z) => setTimeout(z, o.retards[lent]));
    return r.continue().catch(() => {});
  });
  return base;
}
