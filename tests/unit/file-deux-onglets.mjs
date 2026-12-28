// DEUX ONGLETS de la même société : une saisie faite dans l'un n'efface jamais celle de l'autre dans la file des enregistrements en attente.
// Chaque onglet a SA copie de la mémoire du navigateur ; ce que l'autre écrit n'y arrive qu'un peu après (comme dans un vrai navigateur) : `partager()`.
// Bloc extrait tel quel de app.js. Usage : node tests/unit/file-deux-onglets.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';

const bloc = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8').match(/\/\*<persist-file>\*\/([\s\S]*?)\/\*<\/persist-file>\*\//)[1];
const client = fs.readFileSync(new URL('../../assets/js/supabase-client.js', import.meta.url), 'utf8').match(/\/\*<saisies-confirmees>\*\/([\s\S]*?)\/\*<\/saisies-confirmees>\*\//);
console.error = () => {};
const SOC = 'SOC-B', VIEILLE = 'fp_pending_writes_soc-b';

function navigateur(depart = {}) {
  const disque = new Map(Object.entries(depart)), onglets = []; let courrier = [];
  const base = { lignes: {}, vus: [], panne: false }, verrous = new Map();
  const locks = { request: (nom, o, fn) => { const p = (verrous.get(nom) || Promise.resolve()).then(() => fn()); verrous.set(nom, p.catch(() => {})); return p; } };
  function onglet() {
    const vu = new Map(disque), ecoutes = [];
    const change = (k, v) => { const avant = vu.has(k) ? vu.get(k) : null; if (v === null) vu.delete(k); else vu.set(k, v); if (v === null) disque.delete(k); else disque.set(k, v); courrier.push({ de: o, key: k, oldValue: avant, newValue: v }); };
    const localStorage = { getItem: (k) => (vu.has(k) ? vu.get(k) : null), setItem: (k, v) => change(k, String(v)), removeItem: (k) => { if (vu.has(k)) change(k, null); }, key: (i) => [...vu.keys()][i] ?? null, get length() { return vu.size; } };
    const panne = () => (base.panne ? { error: { message: 'Failed to fetch' } } : null), fin = () => new Promise((r) => setTimeout(r, 1));
    const FP = { activeSociete: () => SOC, notifyError() {}, societeDe: (l) => l.societe, _syncDataCacheSoon() {}, supabase: {}, settings: { _enAttente: () => false, _envoyer: async () => {} },
      db: { insert: async (t, l) => { await fin(); base.vus.push('ajout ' + l.id); if (panne()) return panne(); if (base.lignes[l.id]) return { error: { code: '23505', message: 'duplicate key' } }; base.lignes[l.id] = { ...l, societe: SOC }; return { error: null }; },
        ligne: async (t, l) => ({ data: base.lignes[l.id] || null, error: null }),
        update: async (t, id, f) => { await fin(); base.vus.push('modif ' + id + ' ' + JSON.stringify(f)); if (panne()) return panne(); Object.assign(base.lignes[id], f); return { error: null }; } } };
    new Function('FP', 'localStorage', 'navigator', bloc)(FP, localStorage, { locks });
    if (client) new Function('FP', 'SOC', 'window', client[1])(FP, SOC, { addEventListener: (ev, fn) => ecoutes.push(fn) });
    const o = { FP, P: FP.persist, localStorage, recevoir: (m) => { if (m.newValue === null) vu.delete(m.key); else vu.set(m.key, m.newValue); ecoutes.forEach((f) => f(m)); } };
    onglets.push(o); return o;
  }
  const partager = () => { const l = courrier; courrier = []; l.forEach((m) => onglets.forEach((o) => { if (o !== m.de) o.recevoir(m); })); };
  return { onglet, partager, base, disque };
}
const ajout = (id) => ({ op: 'insert', table: 'vehicules', row: { id, immat: 'ZZ-90' + id.slice(-1) + '-ZZ' } });
const ids = (o) => o.P._loadQ().map((x) => (x.row || {}).id || x.id).sort();

let ko = 0; const test = async (nom, fn) => { try { await fn(); console.log('  ✅ ' + nom); } catch (e) { ko++; console.log('  ❌ ' + nom + '\n     ' + (e.message || e)); } };

await test('deux saisies au même instant, une par onglet : les deux restent, même après fermeture des onglets', () => {
  const n = navigateur(), a = n.onglet(), b = n.onglet();
  a.P._enqueue(ajout('V1')); b.P._enqueue(ajout('V2')); n.partager();
  assert.deepEqual(ids(n.onglet()), ['V1', 'V2']); assert.deepEqual(ids(a), ['V1', 'V2']); assert.deepEqual(ids(b), ['V1', 'V2']);
});
await test('un onglet finit d\'envoyer pendant que l\'autre saisit : la nouvelle saisie reste, l\'envoyée ne revient pas', async () => {
  const n = navigateur(), a = n.onglet(), b = n.onglet();
  a.P._enqueue(ajout('V1')); n.partager();
  const envoi = a.P._pomper('vehicules|V1'); b.P._enqueue(ajout('V2')); await envoi; n.partager();
  assert.deepEqual(ids(n.onglet()), ['V2']);
});
await test('un échec noté dans un onglet n\'efface pas la saisie de l\'autre, ni l\'inverse', async () => {
  const n = navigateur(), a = n.onglet(), b = n.onglet(); a.P._enqueue(ajout('V1')); n.partager();
  a.P._echec(a.P._loadQ(), { message: 'Failed to fetch' }); b.P._enqueue(ajout('V2')); n.partager();
  const q = n.onglet().P._loadQ(); assert.deepEqual(q.map((x) => [x.row.id, x.tries]), [['V1', 1], ['V2', 0]]);
});
await test('saisies croisées dans deux onglets, réseau coupé puis rétabli : tout arrive en base, une seule fois', async () => {
  const n = navigateur(), a = n.onglet(), b = n.onglet(); n.base.panne = true;
  const w = []; for (let i = 0; i < 9; i++) w.push((i % 2 ? a : b).P.insert('vehicules', ajout('V' + i).row)); await Promise.all(w); n.partager();
  n.base.panne = false; n.base.vus.length = 0; await a.P.flush(); n.partager(); await b.P.flush(); n.partager();
  assert.equal(Object.keys(n.base.lignes).length, 9); assert.equal(n.base.vus.length, 9); assert.equal(n.onglet().P.pendingCount(), 0);
});
await test('même fiche modifiée dans les deux onglets : l\'ordre des saisies est gardé, la dernière gagne', async () => {
  const n = navigateur(), a = n.onglet(), b = n.onglet(); n.base.lignes.V1 = { id: 'V1', societe: SOC, km: 0 };
  const m = (km) => ({ op: 'update', table: 'vehicules', id: 'V1', fields: { km } }), pause = () => new Promise((r) => setTimeout(r, 3));
  a.P._enqueue(m(1)); a.P._enqueue(m(2)); await pause(); b.P._enqueue(m(3)); await pause(); a.P._enqueue(m(4)); n.partager();
  assert.deepEqual(b.P._loadQ().map((x) => x.fields.km), [1, 2, 3, 4]); await b.P.flush(); assert.equal(n.base.lignes.V1.km, 4);
});
await test('l\'autre onglet sait qu\'une saisie vient d\'être confirmée ; ni un ajout ni un refus abandonné ne comptent', async () => {
  const n = navigateur(), a = n.onglet(), b = n.onglet(); a.P._enqueue(ajout('V1')); n.partager(); assert.equal(b.FP._faites.length, 0);
  await a.P.flush(); n.partager(); assert.deepEqual(b.FP._faites.map((x) => x.row.id), ['V1']);
  a.P._enqueue(Object.assign(ajout('V2'), { failed: true })); n.partager(); a.P._abandonnerEchecs(); n.partager(); assert.equal(b.FP._faites.length, 1);
});
await test('ce qui attendait dans l\'ancien rangement est repris, dans l\'ordre, et un onglet pas encore à jour peut encore y écrire', async () => {
  const vieux = (id, t) => ({ ...ajout(id), _uid: 'w' + id, ts: t, tries: 0, _soc: SOC }), t0 = Date.now() - 9000;
  const n = navigateur({ [VIEILLE]: JSON.stringify([vieux('V1', t0), vieux('V2', t0)]) }), a = n.onglet(); a.P._enqueue(ajout('V3'));
  assert.deepEqual(a.P._loadQ().map((x) => x.row.id), ['V1', 'V2', 'V3']); assert.equal(a.P.enAttentePour(SOC), 3);
  const l = JSON.parse(a.localStorage.getItem(VIEILLE)); a.localStorage.setItem(VIEILLE, JSON.stringify(l.concat(vieux('V4', Date.now() + 5)))); assert.equal(a.P.pendingCount(), 4);
  await a.P.flush(); assert.deepEqual(n.base.vus, ['ajout V1', 'ajout V2', 'ajout V3', 'ajout V4']); assert.equal(a.P.pendingCount(), 0); assert.deepEqual([...n.disque.keys()], []);
});
await test('une société dont le nom commence pareil ne voit pas ces saisies ; une case illisible ne bloque pas les autres', () => {
  const n = navigateur(), a = n.onglet(); a.P._enqueue(ajout('V1')); a.localStorage.setItem([...n.disque.keys()][0].replace(/w[0-9a-z]+$/, 'wabime'), '{abîmé');
  assert.deepEqual(ids(a), ['V1']); assert.equal(a.P.enAttentePour('SOC'), 0); assert.equal(a.P.enAttentePour('SOC-B2'), 0);
});
await test('mémoire du navigateur pleine : la saisie reste dans la page, celles déjà rangées aussi', () => {
  const n = navigateur(), a = n.onglet(); a.P._enqueue(ajout('V1')); const poser = a.localStorage.setItem; a.FP.allegerMemoire = () => {}; a.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  a.P._enqueue(ajout('V2')); assert.deepEqual(ids(a), ['V1', 'V2']); a.localStorage.setItem = poser; a.P._echec(a.P._loadQ(), { message: 'Failed to fetch' }); assert.deepEqual(ids(n.onglet()), ['V1', 'V2']);
});
if (ko) { console.log(`❌ ${ko} échec(s)`); process.exit(1); }
console.log('✅ Deux onglets : aucune saisie en attente ne se perd.'); process.exit(0);
