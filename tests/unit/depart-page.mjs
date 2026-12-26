#!/usr/bin/env node
// UNE PAGE = UN COMPTE + UNE SOCIÉTÉ — script de tête scripts/depart-page.inline.js (recopié dans toutes les pages).
// Il décide, avant tout affichage : quel compte, quelle société, faut-il effacer la mémoire d'un autre compte, et la page
// a-t-elle les données de CETTE société. On exécute le vrai script dans un faux navigateur.  node tests/unit/depart-page.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const SCRIPT = fs.readFileSync(new URL('../../scripts/depart-page.inline.js', import.meta.url), 'utf8').replace(/^\s*<script>|<\/script>\s*$/g, '');
const REF = fs.readFileSync(new URL('../../assets/js/supabase-client.js', import.meta.url), 'utf8').match(/https:\/\/([a-z]{20})\.supabase\.co/)[1];
const JETON = 'sb-' + REF + '-auth-token';
const memoire = (init) => { const m = new Map(Object.entries(init || {})); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, cles: () => [...m.keys()].sort() }; };
const session = (uid, expireDans = 3600) => JSON.stringify({ access_token: 't', expires_at: Math.floor(Date.now() / 1000) + expireDans, user: { id: uid } });
const profil = (uid, p) => JSON.stringify({ uid, ...p });
const CEO = { is_admin: true, societe: null }, compte = (societe) => ({ is_admin: false, societe });
const copies = (soc, uid) => ({ ['auto_flotte_settings_' + soc]: '{}', ['auto_flotte_settings_' + soc + '::soc']: soc, ['auto_flotte_settings_' + soc + '::uid']: uid, ['fp_data_cache_v4_' + soc]: '{}', ['fp_data_cache_v4_' + soc + '::ok']: uid });
const connecte = (uid, p, plus) => ({ [JETON]: session(uid), fp_remember_me: '1', fp_last_uid: uid, fp_cache_uid: uid, fp_profile: profil(uid, p), ...plus });

function ouvrir(local, { onglet = {}, page = '/pages/vehicules.html' } = {}) {
  const localStorage = memoire(local), sessionStorage = memoire({ fp_session_alive: '1', ...onglet });
  const location = { pathname: page, search: '', hash: '', vers: null, replace(u) { this.vers = u; } };
  const ctx = { localStorage, sessionStorage, location, navigator: { onLine: true }, document: { documentElement: { style: {} }, write() {} }, Date, JSON, encodeURIComponent };
  ctx.window = ctx; vm.runInNewContext(SCRIPT, ctx);
  return { uid: ctx.__fpUid, soc: ctx.__fpSoc, vers: location.vers, local: localStorage, onglet: sessionStorage, ctx };
}
let ok = 0, ko = 0;
const test = (n, f) => { try { f(); ok++; } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + String(e.message).split('\n').slice(0, 4).join('\n     ')); } };

test('pas connecté → connexion, aucune société', () => { const r = ouvrir({ fp_societe: 'PXP' }); assert.equal(r.vers, '../login.html'); assert.equal(r.soc, ''); });
test('compte client → la société de SON profil, même si le navigateur en désigne une autre', () => {
  const r = ouvrir(connecte('u-b', compte('SOC-B'), { fp_societe: 'PXP', ...copies('SOC-B', 'u-b') }), { onglet: { fp_societe: 'PXP' } });
  assert.equal(r.soc, 'SOC-B'); assert.equal(r.vers, null);
});
test('CEO → la société ouverte dans CET onglet, sinon la dernière utilisée', () => {
  const l = connecte('ceo', CEO, { fp_societe: 'SOC-C', ...copies('SOC-B', 'ceo'), ...copies('SOC-C', 'ceo') });
  assert.equal(ouvrir(l, { onglet: { fp_societe: 'SOC-B' } }).soc, 'SOC-B'); assert.equal(ouvrir(l).soc, 'SOC-C');
});
test('CEO sans société choisie, ancien « toutes les sociétés », ou profil inconnu → AUCUNE société (jamais une par défaut)', () => {
  for (const l of [connecte('ceo', CEO), connecte('ceo', CEO, { fp_societe: '__all__' }), { ...connecte('u', CEO), fp_profile: profil('autre', CEO), fp_societe: 'PXP' }]) { const r = ouvrir(l); assert.equal(r.soc, ''); assert.match(r.vers, /^\.\.\/chargement\.html#/); }
});
test('un compte « admin » d\'un client n\'est pas un CEO : sa société l\'emporte', () => assert.equal(ouvrir(connecte('u', { is_admin: true, societe: 'SOC-B' }, { fp_societe: 'PXP' })).soc, 'SOC-B'));
test('données de la société absentes, ou copie faite par un autre compte ou pour une autre société → passe par chargement.html', () => {
  const base = connecte('u-b', compte('SOC-B')), c = copies('SOC-B', 'u-b');
  for (const x of [{}, { ...c, 'fp_data_cache_v4_SOC-B::ok': 'autre' }, { ...c, 'auto_flotte_settings_SOC-B::uid': 'autre' }, { ...c, 'auto_flotte_settings_SOC-B::soc': 'PXP' }]) assert.equal(ouvrir({ ...base, ...x }).vers, '../chargement.html#' + encodeURIComponent('/pages/vehicules.html'));
  assert.equal(ouvrir({ ...base, ...c }).vers, null);
});
test('jeton expiré → chargement.html le renouvelle', () => assert.match(ouvrir({ ...connecte('u-b', compte('SOC-B'), copies('SOC-B', 'u-b')), [JETON]: session('u-b', -10) }).vers, /chargement/));
test('« Mes sociétés » n\'ouvre aucune société ; ni elle ni chargement.html ne redirigent', () => {
  const l = connecte('ceo', CEO, { fp_societe: 'SOC-B' }); const m = ouvrir(l, { page: '/mes-societes.html' }); assert.equal(m.soc, ''); assert.equal(m.vers, null); assert.equal(ouvrir(l, { page: '/chargement.html' }).vers, null);
});
test('société et compte figés : rien ne les change ensuite', () => {
  const r = ouvrir(connecte('u-b', compte('SOC-B'), copies('SOC-B', 'u-b'))); try { r.ctx.__fpSoc = 'PXP'; } catch (e) {} r.local.setItem('fp_societe', 'PXP'); assert.equal(r.ctx.__fpSoc, 'SOC-B');
});
test('« Se souvenir de moi » décoché, navigateur rouvert → on repart de la connexion', () => {
  const l = connecte('u-b', compte('SOC-B'), copies('SOC-B', 'u-b')); delete l.fp_remember_me; assert.equal(ouvrir(l, { onglet: { fp_session_alive: '0' } }).vers, '../login.html'); assert.equal(ouvrir(l).vers, null);
});
test('AUTRE COMPTE sur le même navigateur → tout est effacé avant l\'affichage, sauf connexion, appareil et saisies en attente', () => {
  const anciennes = { ...copies('PXP', 'u-a'), fp_societe: 'PXP', fp_societes_list: '["PXP"]', fp_email: 'a@exemple.test', fp_cle_inventee_demain: 'x', jis_billing_v1: '{}', fp_dark_mode: '0', fp_pending_writes_pxp: '[1]' };
  const r = ouvrir({ ...anciennes, [JETON]: session('u-b'), fp_remember_me: '1', fp_last_uid: 'u-a', fp_cache_uid: 'u-a', fp_profile: profil('u-a', compte('PXP')) }, { onglet: { fp_fiche_ouverte: 'V-1' } });
  assert.deepEqual(r.local.cles(), ['fp_cache_uid', 'fp_dark_mode', 'fp_last_uid', 'fp_pending_writes_pxp', 'fp_remember_me', JETON].sort()); assert.equal(r.onglet.getItem('fp_fiche_ouverte'), null); assert.equal(r.soc, '');
});
test('même compte → sa mémoire est gardée', () => { const l = connecte('u-b', compte('SOC-B'), { fp_cle: 'x', ...copies('SOC-B', 'u-b') }); assert.equal(ouvrir(l).local.getItem('fp_cle'), 'x'); });
test('toutes les pages de l\'application portent CETTE version du script', () => {
  const corps = SCRIPT.trim(), pages = ['dashboard.html', 'mes-societes.html', 'chargement.html', ...fs.readdirSync('pages').filter((f) => f.endsWith('.html')).map((f) => 'pages/' + f)];
  const sans = pages.filter((p) => { const t = fs.readFileSync(p, 'utf8'); return /supabase-client\.js/.test(t) && !t.includes(corps); }); assert.deepEqual(sans, []);
});

console.log(`depart-page : ${ok} réussi(s), ${ko} échoué(s)`); if (ko) process.exit(1);
