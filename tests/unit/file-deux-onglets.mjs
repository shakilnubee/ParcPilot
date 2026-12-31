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
  const tenus = new Map(), locks = { request: (nom, o, fn) => {
    if (o.ifAvailable && tenus.get(nom)) return Promise.resolve(fn(null)); tenus.set(nom, (tenus.get(nom) || 0) + 1);
    const p = (verrous.get(nom) || Promise.resolve()).then(() => fn({})).finally(() => tenus.set(nom, tenus.get(nom) - 1)); verrous.set(nom, p.catch(() => {})); return p; } };
  function onglet() {
    const vu = new Map(disque), ecoutes = [];
    const change = (k, v) => { const avant = vu.has(k) ? vu.get(k) : null; if (v === null) vu.delete(k); else vu.set(k, v); if (v === null) disque.delete(k); else disque.set(k, v); courrier.push({ de: o, key: k, oldValue: avant, newValue: v }); };
    const localStorage = { getItem: (k) => (vu.has(k) ? vu.get(k) : null), setItem: (k, v) => change(k, String(v)), removeItem: (k) => { if (vu.has(k)) change(k, null); }, key: (i) => [...vu.keys()][i] ?? null, get length() { return vu.size; } };
    const panne = () => (base.panne ? { error: { message: 'Failed to fetch' } } : null), fin = () => new Promise((r) => setTimeout(r, base.lent || 1));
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
  await a.P.flush(); assert.deepEqual(n.base.vus, ['ajout V1', 'ajout V2', 'ajout V3', 'ajout V4']); assert.equal(a.P.pendingCount(), 0); assert.equal(a.P.enAttentePour(SOC), 0); assert.equal(n.disque.has(VIEILLE), false);
});
await test('une société dont le nom commence pareil ne voit pas ces saisies ; une case illisible ne bloque pas les autres', () => {
  const n = navigateur(), a = n.onglet(); a.P._enqueue(ajout('V1')); a.localStorage.setItem([...n.disque.keys()][0].replace(/w[0-9a-z]+$/, 'wabime'), '{abîmé');
  assert.deepEqual(ids(a), ['V1']); assert.equal(a.P.enAttentePour('SOC'), 0); assert.equal(a.P.enAttentePour('SOC-B2'), 0);
});
await test('mémoire du navigateur pleine : la saisie reste dans la page, celles déjà rangées aussi', () => {
  const n = navigateur(), a = n.onglet(); a.P._enqueue(ajout('V1')); const poser = a.localStorage.setItem; a.FP.allegerMemoire = () => {}; a.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  a.P._enqueue(ajout('V2')); assert.deepEqual(ids(a), ['V1', 'V2']); a.localStorage.setItem = poser; a.P._echec(a.P._loadQ(), { message: 'Failed to fetch' }); assert.deepEqual(ids(n.onglet()), ['V1', 'V2']);
});
const modif = (km, o) => ({ op: 'update', table: 'vehicules', id: 'V1', fields: { km }, ...o }), fiche = (n) => { n.base.lignes.V1 = { id: 'V1', societe: SOC, km: 0 }; return n; };
const porte = () => { let ouvrir; const p = new Promise((r) => { ouvrir = r; }); return { p, ouvrir }; };
await test('horloge du PC reculée entre deux saisies : l\'ordre reste celui des saisies', async () => {
  const n = fiche(navigateur()), a = n.onglet(), b = n.onglet(), vraie = Date.now; const pause = () => new Promise((r) => setTimeout(r, 4)); b.P._enqueue(ajout('V7')); await pause(); a.P._enqueue(ajout('V8')); n.partager(); await pause();
  a.P._enqueue(modif(1)); n.partager(); try { Date.now = () => vraie() - 60000; b.P._enqueue(modif(2)); } finally { Date.now = vraie; } n.partager();
  assert.deepEqual(a.P._loadQ().filter((x) => x.fields).map((x) => x.fields.km), [1, 2]);
});
await test('onglet resté bloqué pendant que l\'autre envoyait la saisie et une plus récente : l\'ancienne ne repart pas', async () => {
  const n = fiche(navigateur()), a = n.onglet(), b = n.onglet(), g = porte(); a.P._verrou = b.P._verrou = (nom, fn) => fn();            // verrou expiré, ou navigateur sans verrous
  a.P._enqueue(modif(1)); n.partager(); a.P._session = () => g.p; const lent = a.P._pomper('vehicules|V1'); await new Promise((r) => setTimeout(r, 2));
  b.P._enqueue(modif(2)); await b.P._pomper('vehicules|V1'); n.partager(); g.ouvrir(); await lent; assert.equal(n.base.lignes.V1.km, 2); assert.equal(n.base.vus.length, 2);
});
await test('« Réessayer » cliqué pendant qu\'une valeur plus récente part : la plus récente reste', async () => {
  const n = fiche(navigateur()), a = n.onglet(); a.P._enqueue(modif(1)); a.P._echec(a.P._loadQ(), { code: '42501' }); assert.equal(a.P.failedCount(), 1);
  const g = porte(), envoyer = a.FP.db.update; let parti; const depart = new Promise((r) => { parti = r; }); a.FP.db.update = async (...x) => { a.FP.db.update = envoyer; const r = await envoyer(...x); parti(); await g.p; return r; };
  const w = a.P._write(modif(2)); await depart; const f = a.P.flush({ force: true }); g.ouvrir(); await w; await f; assert.equal(n.base.lignes.V1.km, 2); assert.equal(a.P.pendingCount(), 0);
});
await test('un document ajouté dans l\'autre onglet, arrivé après une saisie plus récente, n\'est pas oublié', () => {
  const n = fiche(navigateur()), a = n.onglet(); a.P._enqueue({ op: 'update', table: 'vehicules', id: 'V1', fields: { km: 1, docs: ['d1'] }, avant: { docs: [] } }); const r = modif(2); r.fields.docs = ['d2']; a.P._enqueue(r);
  a.P._sortir([r]); a.P._depasser(r); assert.deepEqual(a.P._loadQ().map((x) => x.fields), [{ docs: ['d1'] }]);
});
await test('retrait appris en retard : une saisie confirmée par l\'autre onglet, réécrite ici après un échec, ne revient pas', async () => {
  const n = fiche(navigateur()), a = n.onglet(), b = n.onglet(); a.P._enqueue(modif(1)); n.partager(); await a.P.flush();                // B n'a pas encore appris la sortie
  b.P._echec(b.P._loadQ(), { message: 'Failed to fetch' }); n.partager(); n.partager(); assert.equal(b.P.pendingCount(), 0); assert.equal(n.onglet().P.pendingCount(), 0);
});
await test('mémoire pleine au moment de noter un échec, puis envoi par l\'autre onglet : la copie gardée ici ne repart pas', async () => {
  const n = fiche(navigateur()), a = n.onglet(), b = n.onglet(); a.P._enqueue(modif(1)); n.partager(); const poser = a.localStorage.setItem; a.FP.allegerMemoire = () => {}; a.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  a.P._echec(a.P._loadQ(), { message: 'Failed to fetch' }); a.localStorage.setItem = poser; await b.P.flush(); n.partager(); assert.equal(a.P.pendingCount(), 0);
});
await test('ancien rangement, mémoire pleine, saisie refusée par la base : un seul envoi, et le refus est noté', async () => {
  const n = navigateur({ [VIEILLE]: JSON.stringify([{ ...ajout('V1'), _uid: 'wv1', ts: 5 }]) }), a = n.onglet(); a.FP.allegerMemoire = () => {}; a.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  let envois = 0; a.FP.db.insert = async () => { if (++envois > 5) await new Promise(() => {}); return { error: { code: '42501', message: 'refus' } }; };
  await Promise.race([a.P.flush(), new Promise((r) => setTimeout(r, 200))]); assert.equal(envois, 1); assert.equal(a.P.failedCount(), 1);
});
await test('ancien rangement vidé par deux onglets à la fois : aucune saisie envoyée ne revient', async () => {
  const u = (id, km) => ({ ...modif(km), id, _uid: 'w' + id, ts: 5 }), n = navigateur({ [VIEILLE]: JSON.stringify([u('V1', 5), u('V2', 6)]) }); n.base.lignes = { V1: { id: 'V1' }, V2: { id: 'V2' } }; const a = n.onglet(), b = n.onglet();
  await Promise.all([a.P._pomper('vehicules|V1'), b.P._pomper('vehicules|V2')]); n.partager(); assert.equal(n.onglet().P.pendingCount(), 0); assert.equal(n.base.vus.length, 2);
});
await test('liste « remplace tout » : supprimer un élément pendant que son ajout part encore le supprime vraiment', async () => {
  const n = navigateur(), a = n.onglet(), b = n.onglet(), g = porte(); let liste = [], n1 = 0;
  [a, b].forEach((o) => { o.FP.projections = { liste: [{ FN_REMPLACER: 'f', ARG_LISTE: 'l', relire: async () => liste.slice(), fusionner3: (base, avant, apres) => base.filter((x) => apres.includes(x) || !avant.includes(x)).concat(apres.filter((x) => !avant.includes(x) && !base.includes(x))) }] };
    o.FP.supabase = { rpc: async (fn, args) => { liste = args.l; if (++n1 === 1) await g.p; return { error: null }; } }; });
  const w = a.P.rpc('f', { l: ['c'] }, { table: 't', remplace: 'k', avant: [] }); await new Promise((r) => setTimeout(r, 3)); assert.deepEqual(liste, ['c']); n.partager();
  const s = b.P.rpc('f', { l: [] }, { table: 't', remplace: 'k', avant: ['c'] }); g.ouvrir(); await w; n.partager(); await s; assert.deepEqual(liste, []);
});
await test('ancien rangement, échec réécrit ici sans que l\'autre onglet le voie : la valeur déjà envoyée ne repart pas, même après réouverture', async () => {
  const n = fiche(navigateur({ [VIEILLE]: JSON.stringify([{ ...modif(1), _uid: 'wx', ts: 5 }]) })), a = n.onglet(), b = n.onglet();
  b.P._echec(b.P._loadQ(), { message: 'Failed to fetch' }); await a.P.flush(); await a.P._write(modif(2)); n.partager(); await b.P.flush(); n.partager(); await n.onglet().P.flush(); assert.equal(n.base.lignes.V1.km, 2);
});

// Listes « remplace tout » (périodes d'un véhicule), avec la vraie fusion. La base refuse un km trop grand, comme la vraie.
const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8'), pris = (nom) => src.match(new RegExp('/\\*<' + nom + '>\\*/([\\s\\S]*?)/\\*</' + nom + '>\\*/'))[1];
const p = (conducteur, kmFin) => ({ conducteur, debut: '2026-01-01', fin: '2026-06-01', kmDebut: 1, kmFin }), FAUX = 99999999999;
function periodes(depart, net = true) {
  const n = navigateur(), o = n.onglet(), FP = o.FP, e = { base: depart, net, porte: null, P: o.P };
  new Function('FP', pris('fusion-reglages'))(FP); new Function('FP', pris('affectations-table'))(FP); const T = FP.affectationsTable; FP.projections = { liste: [T] };
  T.relire = async () => { if (!e.net) throw { message: 'Failed to fetch' }; return e.base.map((x) => T.normaliser(x)); };
  FP.supabase = { rpc: async (fn, x) => { if (!e.net) return { error: { message: 'Failed to fetch' } }; if (e.porte) await e.porte; if (x.p_periodes.some((y) => y.kmFin > 2147483647)) return { error: { code: '22003', message: 'integer out of range' } }; e.base = JSON.parse(JSON.stringify(x.p_periodes)); return { error: null }; } };
  e.saisir = (avant, apres) => o.P.rpc(T.FN_REMPLACER, { p_societe: SOC, p_veh_id: 'V', p_periodes: apres }, { table: 'vehicle_assignments', remplace: 'aff:V', avant });
  const vue = (l) => l.map((x) => x.conducteur + ':' + x.kmFin).sort(); e.enBase = () => vue(e.base); e.ecran = () => vue(T.appliquerFile({ V: e.base.map((x) => T.normaliser(x)) }, o.P._loadQ(), SOC).V || []); return e;
}
await test('km mal tapé, refusé, puis corrigé (hors ligne, pendant l\'envoi, après le refus) : une seule période, la bonne', async () => {
  for (const cas of ['hors ligne', 'pendant', 'après']) {
    const e = periodes([p('A', null)], cas !== 'hors ligne'); let ouvrir; if (cas === 'pendant') e.porte = new Promise((r) => { ouvrir = r; });
    const w = e.saisir([p('A', null)], [p('A', FAUX)]); if (cas === 'pendant') await new Promise((r) => setTimeout(r, 3)); else await w;
    const v = e.saisir([p('A', FAUX)], [p('A', 5000)]); if (ouvrir) ouvrir(); await w; await v; e.net = true; await e.P.flush();
    assert.deepEqual([cas, e.enBase(), e.ecran(), e.P.pendingCount()], [cas, ['A:5000'], ['A:5000'], 0]);
  }
});
await test('trois saisies de suite, les deux premières refusées : la dernière arrive seule', async () => {
  const e = periodes([p('A', null)], false); await e.saisir([p('A', null)], [p('A', FAUX)]); await e.saisir([p('A', FAUX)], [p('A', FAUX + 1)]); await e.saisir([p('A', FAUX + 1)], [p('A', 7)]); e.net = true; await e.P.flush(); assert.deepEqual(e.enBase(), ['A:7']); assert.equal(e.P.pendingCount(), 0);
});
await test('supprimer après une saisie refusée : la suppression tient, à l\'écran comme en base', async () => {
  const depart = async () => { const e = periodes([], false); await e.saisir([], [p('B', FAUX)]); await e.saisir([p('B', FAUX)], [p('B', FAUX), p('C', 7)]); e.net = true; await e.P.flush(); return e; };
  let e = await depart(); await e.saisir([p('C', 7), p('B', FAUX)], [p('B', FAUX)]); assert.deepEqual(e.ecran(), ['B:' + FAUX]); assert.deepEqual(e.enBase(), []);
  e = await depart(); await e.saisir([p('C', 7), p('B', FAUX)], []); assert.deepEqual([e.enBase(), e.ecran(), e.P.pendingCount()], [[], [], 0]);
});
await test('saisie refusée, mais la suivante vient d\'un autre onglet qui ne la voyait pas : elle reste signalée, l\'autre est enregistrée', async () => {
  const e = periodes([p('A', 1)], false); await e.saisir([p('A', 1)], [p('A', 1), p('B', FAUX)]); await e.saisir([p('A', 1)], [p('A', 1), p('D', 3)]); e.net = true; await e.P.flush(); assert.deepEqual(e.enBase(), ['A:1', 'D:3']); assert.equal(e.P.failedCount(), 1);
});
await test('« Réessayer » une modification refusée ne supprime pas les documents déjà en base', async () => {
  const n = fiche(navigateur()), a = n.onglet(); new Function('FP', pris('fusion-reglages'))(a.FP); n.base.lignes.V1.docs = ['p1']; const refus = { op: 'update', table: 'vehicules', id: 'V1', fields: { km: 5, docs: ['p1', 'p2'] }, avant: { docs: ['p1'] } };
  a.P._enqueue(refus); a.P._echec(a.P._loadQ(), { code: '42501' }); await a.P.update('vehicules', 'V1', { docs: ['p1', 'p3'] }, { docs: ['p1'] }); assert.deepEqual(n.base.lignes.V1.docs, ['p1', 'p3']);
  assert.deepEqual(a.P.applyTo({ vehicules: [{ id: 'V1', docs: ['p1', 'p3'] }] }).vehicules[0].docs, ['p1', 'p3']); await a.P.flush({ force: true }); assert.deepEqual(n.base.lignes.V1.docs, ['p1', 'p3']); assert.equal(n.base.lignes.V1.km, 5);
});
await test('mémoire pleine puis libérée : la saisie gardée dans la page est rangée dès la suivante', () => {
  const n = navigateur(), a = n.onglet(), poser = a.localStorage.setItem; a.FP.allegerMemoire = () => {}; a.localStorage.setItem = () => { throw new Error('QuotaExceededError'); }; a.P._enqueue(ajout('V1')); a.localStorage.setItem = poser;
  a.P._enqueue(ajout('V2')); assert.deepEqual(ids(n.onglet()), ['V1', 'V2']);
});
await test('retour du réseau dans deux onglets, retraits appris juste après le verrou : rien n\'est renvoyé', async () => {
  const n = fiche(navigateur()), a = n.onglet(), b = n.onglet(); a.P._enqueue(modif(1)); a.P._enqueue(modif(2)); n.partager(); const t = setInterval(n.partager, 25);
  n.base.lent = 6; await Promise.all([b.P.flush(), a.P.flush()]); clearInterval(t); assert.equal(n.base.lignes.V1.km, 2); assert.equal(n.base.vus.length, 2);
});
await test('« Réessayer » un import refusé n\'écrase pas une modification plus récente et ne recrée pas une fiche supprimée', async () => {
  const depart = async () => { const n = fiche(navigateur()), a = n.onglet(); a.FP.db.upsert = async (t, l) => { n.base.lignes[l.id] = { ...n.base.lignes[l.id], ...l }; return { error: null }; }; a.FP.db.delete = async (t, id) => { delete n.base.lignes[id]; return { error: null }; };
    a.P._enqueue({ op: 'upsert', table: 'vehicules', row: { id: 'V1', km: 1, marque: 'Fiat' } }); a.P._echec(a.P._loadQ(), { code: '42501' }); return { n, a }; };
  let { n, a } = await depart(); await a.P.update('vehicules', 'V1', { km: 2 }); await a.P.flush({ force: true }); assert.deepEqual([n.base.lignes.V1.km, n.base.lignes.V1.marque], [2, 'Fiat']);
  ({ n, a } = await depart()); await a.P._write({ op: 'delete', table: 'vehicules', id: 'V1' }); await a.P.flush({ force: true }); assert.equal(n.base.lignes.V1, undefined); assert.equal(a.P.pendingCount(), 0);
});
await test('ajout refusé, supprimé, puis refait avec le même identifiant : le nouveau part', async () => {
  const n = navigateur(), a = n.onglet(), inserer = a.FP.db.insert; a.FP.db.insert = async (t, l) => (l.km < 0 ? { error: { code: '42501' } } : inserer(t, l));
  a.P._enqueue({ op: 'insert', table: 'vehicules', row: { id: 'V4', km: -1 } }); a.P._enqueue({ op: 'delete', table: 'vehicules', id: 'V4' }); a.P._enqueue({ op: 'insert', table: 'vehicules', row: { id: 'V4', km: 4 } });
  await a.P.flush(); assert.equal((n.base.lignes.V4 || {}).km, 4); assert.equal(a.P.pendingCount(), 0);
});
await test('saisie refusée, une autre venue d\'un onglet qui ne la voyait pas, puis la correction : une seule période', async () => {
  const e = periodes([p('A', 1), p('B', 2)], false); await e.saisir([p('A', 1), p('B', 2)], [p('A', 1), p('B', FAUX)]); await e.saisir([p('A', 1), p('B', 2)], [p('A', 33), p('B', 2)]); await e.saisir([p('A', 33), p('B', FAUX)], [p('A', 33), p('B', 50)]);
  e.net = true; await e.P.flush(); assert.deepEqual([e.enBase(), e.ecran(), e.P.pendingCount()], [['A:33', 'B:50'], ['A:33', 'B:50'], 0]);
});
if (ko) { console.log(`❌ ${ko} échec(s)`); process.exit(1); }
console.log('✅ Deux onglets : aucune saisie en attente ne se perd.'); process.exit(0);
