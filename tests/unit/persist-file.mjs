#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — Tests de la FILE D'ÉCRITURE (FP.persist.flush, assets/js/app.js)
// ============================================================================
//  La file garde chaque écriture tant qu'elle n'est pas confirmée par la base. Pendant un renvoi
//  (flush), la file peut changer : nouvel enregistrement, écriture plus récente qui en remplace une
//  ancienne. Vérifie qu'aucun élément ajouté pendant l'envoi n'est perdu, qu'une version périmée
//  (remplacée entre-temps) n'est jamais renvoyée par-dessus la récente, qu'un AJOUT n'écrase jamais une
//  ligne existante, que deux écritures sur la même ligne partent l'une après l'autre, et que chaque
//  société a SA file : une saisie faite dans l'une ne part jamais dans une autre.
//  Le bloc testé est extrait tel quel de app.js (entre /*<persist-file>*/ et /*</persist-file>*/).
//  Zéro dépendance. Usage : node tests/unit/persist-file.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<persist-file>\*\/([\s\S]*?)\/\*<\/persist-file>\*\//);
if (!m) { console.error('❌ Bloc <persist-file> introuvable dans app.js'); process.exit(1); }

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};
console.error = () => {};

// Base simulée : chaque appel RPC attend qu'on le libère (pour agir PENDANT l'envoi).
function nouveauFP(societe = 'PXP', garder) {
  if (!garder) store.clear();
  const messages = [];
  const FP = { activeSociete: () => societe, notifyError: (m) => messages.push(m || 'refus'), societeDe: (l) => (l && l.societe) || 'PXP', _syncDataCacheSoon() {},
    settings: { _enAttente: () => false, _envoyer: async () => {} } };
  const envois = [];
  const attente = [];
  FP.supabase = { rpc: (fn, args) => new Promise((res) => { envois.push(args.v); attente.push(res); }) };
  FP.db = { upsert: async () => ({ error: null }), update: async () => ({ error: null }), delete: async () => ({ error: null }) };
  new Function('FP', m[1])(FP);
  const P = FP.persist;
  const libere = async (err) => { while (!attente.length) await new Promise(r => setTimeout(r, 0)); attente.shift()({ error: err || null }); await new Promise(r => setTimeout(r, 0)); };
  const file = () => P._loadQ().map(it => it.args && it.args.v);
  return { FP, P, envois, libere, file, messages };
}
const it_ = (v, remplace) => ({ op: 'rpc', fn: 'f', args: { v }, table: 't', remplace: remplace || null });

let ok = 0, ko = 0;
const test = async (nom, fn) => { try { await fn(); ok++; console.log('  ✅ ' + nom); } catch (e) { ko++; console.log('  ❌ ' + nom + '\n     ' + (e.message || e)); } };

console.log('\nRenvoi de la file (flush)');
await test('envoi réussi → retiré de la file ; échec → reste en file, avec le nombre d\'essais', async () => {
  const { P, libere, file } = nouveauFP();
  P._enqueue(it_('A')); P._enqueue(it_('B'));
  const f = P.flush(); await libere(); await libere({ message: 'Failed to fetch' }); await f;
  assert.deepEqual(file(), ['B']);
  assert.equal(P._loadQ()[0].tries, 1);
});
await test('élément ajouté PENDANT l\'envoi → conservé (n\'est plus effacé sans avoir été envoyé)', async () => {
  const { P, libere, file } = nouveauFP();
  P._enqueue(it_('A'));
  const f = P.flush();
  P._enqueue(it_('C'));            // enregistrement fait pendant que A part (son propre envoi n'a pas abouti)
  await libere(); await f;
  assert.deepEqual(file(), ['C']);
});
await test('écriture plus récente de même clé pendant l\'envoi → l\'ancienne n\'est pas renvoyée par-dessus', async () => {
  const { P, envois, libere, file } = nouveauFP();
  P._enqueue(it_('B')); P._enqueue(it_('ancien', 'k'));
  const f = P.flush();
  // Pendant l'envoi de B, l'utilisateur modifie la même donnée : « ancien » est remplacé par « récent ».
  const w = P.rpc('f', { v: 'récent' }, { table: 't', remplace: 'k' });
  await libere();                  // B
  await libere({ message: 'Failed to fetch' });   // « récent » (son propre envoi échoue : il doit rester en file)
  await f; await w;
  assert.ok(!envois.includes('ancien'), 'la version périmée a été renvoyée : ' + envois.join(', '));
  assert.deepEqual(file(), ['récent']);
});
await test('élément déjà envoyé ailleurs pendant le flush → pas renvoyé une deuxième fois', async () => {
  const { P, envois, libere, file } = nouveauFP();
  P._enqueue(it_('B')); const uid = P._enqueue(it_('A'));
  const f = P.flush();
  P._sortir([{ _uid: uid }]);      // ex. confirmé par un autre onglet
  await libere(); await f;
  assert.deepEqual(envois, ['B']);
  assert.deepEqual(file(), []);
});
await test('échec définitif non retenté automatiquement, retenté au clic (force)', async () => {
  const { P, envois, libere, file } = nouveauFP();
  P._enqueue(Object.assign(it_('X'), { failed: true }));
  await P.flush(); assert.deepEqual(envois, []); assert.deepEqual(file(), ['X']);
  const f = P.flush({ force: true }); await libere(); await f;
  assert.deepEqual(file(), []);
});
await test('ancienne file sans identifiant → traitée sans perte', async () => {
  const { P, libere, file } = nouveauFP();
  localStorage.setItem('fp_pending_writes_pxp', JSON.stringify([it_('A'), it_('B')]));
  const f = P.flush(); await libere(); await libere({ message: 'Failed to fetch' }); await f;
  assert.deepEqual(file(), ['B']);
});
await test('ancienne file sans identifiant, réveillée par une saisie sur la même donnée → chacune part une fois', async () => {
  const { P, envois, libere, file } = nouveauFP();
  localStorage.setItem('fp_pending_writes_pxp', JSON.stringify([{ ...it_('A'), remplace: 'k' }, it_('B')]));
  const w = P._write({ ...it_('C', 'k') }); for (let i = 0; i < 3; i++) await libere(); await w; await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(envois, ['A', 'C', 'B']); assert.deepEqual(file(), []);
});

// Base simulée par lignes (table → id → ligne), pour les ajouts, modifications et suppressions.
function avecBase(x, lignes) {
  const T = lignes, vus = [];
  x.FP.db = {
    insert: async (t, l, soc) => { vus.push(['ajout', l.id, soc]); if (T[l.id]) return { error: { code: '23505', message: 'duplicate key' } }; T[l.id] = { ...l, societe: l.societe || soc }; return { error: null }; },
    ligne: async (t, l) => ({ data: T[l.id] || null, error: null }),
    update: async (t, id, f) => { vus.push(['modif', id, Object.keys(f).join()]); if (!T[id]) return { error: { code: 'PP005', message: 'élément introuvable' } }; Object.assign(T[id], f); return { error: null }; },
    delete: async (t, id) => { vus.push(['suppr', id]); delete T[id]; return { error: null }; },
    upsert: async (t, l) => { T[l.id] = { ...T[l.id], ...l }; return { error: null }; },
  };
  return { T, vus };
}
console.log('\nAjouts, modifications, suppressions');
await test('un AJOUT n\'écrase jamais une ligne existante : la nôtre = déjà enregistrée, celle d\'un autre = refus visible', async () => {
  const x = nouveauFP('SOC-B'), b = avecBase(x, { V1: { id: 'V1', immat: 'ZZ-901-ZZ', societe: 'PXP' }, V2: { id: 'V2', immat: 'ZZ-902-ZZ', societe: 'SOC-B', km: 5 } });
  assert.equal(await x.P.insert('vehicules', { id: 'V2', immat: 'ZZ902ZZ', km: 9 }), true); assert.equal(b.T.V2.km, 5);
  assert.equal(await x.P.insert('vehicules', { id: 'V1', immat: 'ZZ-901-ZZ' }), false); assert.equal(b.T.V1.societe, 'PXP'); assert.equal(x.messages.length, 1); assert.equal(x.P.failedCount(), 1);
});
await test('ajout puis modifications de la même ligne : envoyés dans l\'ordre, une écriture à la fois, seuls les champs changés', async () => {
  const x = nouveauFP(), b = avecBase(x, {});
  await Promise.all([x.P.insert('vehicules', { id: 'V1', immat: 'ZZ-901-ZZ' }), x.P.update('vehicules', 'V1', { km: 10 }), x.P.update('vehicules', 'V1', { km: 20 })]);
  assert.deepEqual(b.vus, [['ajout', 'V1', 'PXP'], ['modif', 'V1', 'km'], ['modif', 'V1', 'km']]); assert.equal(b.T.V1.km, 20); assert.equal(x.P.pendingCount(), 0);
});
await test('modification d\'un élément supprimé ailleurs → signalée comme NON enregistrée', async () => {
  const x = nouveauFP(); avecBase(x, {}); assert.equal(await x.P.update('vehicules', 'V9', { km: 1 }), false); assert.equal(x.messages.length, 1);
});
await test('ajout refusé puis supprimé par l\'utilisateur → plus rien n\'attend, la ligne de l\'autre est intacte', async () => {
  const x = nouveauFP('SOC-B'), b = avecBase(x, { V1: { id: 'V1', immat: 'ZZ-901-ZZ', societe: 'PXP' } });
  await x.P.insert('vehicules', { id: 'V1', immat: 'ZZ-999-ZZ' }); await x.P.delete('vehicules', 'V1'); assert.equal(x.P.pendingCount(), 0); assert.ok(b.T.V1);
});

console.log('\nUne file par société');
await test('saisie faite hors ligne dans SOC-B, page suivante ouverte dans PXP → elle attend ; elle part à la prochaine page de SOC-B', async () => {
  const b1 = nouveauFP('SOC-B'); b1.FP.db.insert = async () => ({ error: { message: 'TypeError: Failed to fetch' } });
  assert.equal(await b1.P.insert('vehicules', { id: 'V1', immat: 'ZZ-901-ZZ' }), undefined);
  const p = nouveauFP('PXP', true), bp = avecBase(p, {}); await p.P.flush({ force: true }); assert.deepEqual(bp.vus, []); assert.equal(p.P.pendingCount(), 0); assert.equal(p.P.enAttentePour('SOC-B'), 1);
  const b2 = nouveauFP('SOC-B', true), bb = avecBase(b2, {}); await b2.P.flush(); assert.deepEqual(bb.vus, [['ajout', 'V1', 'SOC-B']]); assert.equal(bb.T.V1.societe, 'SOC-B'); assert.equal(b2.P.pendingCount(), 0);
});
await test('aucune société ouverte → rien n\'est enregistré, et on le dit', async () => {
  const x = nouveauFP(''), b = avecBase(x, {}); assert.equal(await x.P.insert('vehicules', { id: 'V1' }), false); assert.deepEqual(b.vus, []); assert.match(x.messages[0], /Aucune société/); assert.equal(store.size, 0);
});
await test('réglages : la ligne d\'une autre société est refusée, celles de la plateforme (« jis_… ») passent', async () => {
  const x = nouveauFP('SOC-B'); avecBase(x, {}); assert.equal(await x.P.upsert('app_settings', { id: 'PXP', data: {} }), false); assert.equal(await x.P.upsert('app_settings', { id: 'jis_essai', data: {} }), true);
});
await test('mémoire du navigateur pleine → la saisie part quand même', async () => {
  const x = nouveauFP(), b = avecBase(x, {}), poser = localStorage.setItem; x.FP.allegerMemoire = () => {}; localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  try { assert.equal(await x.P.insert('vehicules', { id: 'V1' }), true); assert.ok(b.T.V1); } finally { localStorage.setItem = poser; }
});

console.log(`\n${ok} réussi(s), ${ko} échoué(s)`);
if (ko) process.exit(1);
console.log('✅ File d\'écriture : rien de perdu ni écrasé, et chaque société a la sienne.');
process.exit(0);
