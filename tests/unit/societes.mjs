#!/usr/bin/env node
// REGISTRE DES SOCIÉTÉS (FP.societes, assets/js/app.js) — création NEUVE, archivage, suppression.
// Règle (incident « société clonée », 12/2026) : une société créée contient son nom et RIEN d'autre ; on n'écrit jamais dans
// la ligne d'une autre ; un compte client ne connaît que la sienne. Le vrai code est extrait et branché sur une base
// simulée (lignes app_settings avec leur numéro de version).  node tests/unit/societes.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const a = src.indexOf("FP.SOCIETES_KEY = 'fp_societes_list';"), b = src.indexOf('// Comptes et accès (fonction serveur manage-users)');
assert.ok(a > 0 && b > a, 'bloc FP.societes introuvable dans app.js');
const PLEINE = { societe: { nom: 'PXP', siret: 'FICTIF' }, loueurs: [{ id: 'l1' }], assureurs: [{ id: 'a1' }], groupes: { siege: { label: 'Siège' } }, taches: [{ id: 't1' }], prestataires: { p1: {} }, contratsCadre: [{ id: 'c1' }], vehRdvGarage: { V1: {} } };
const copie = (x) => JSON.parse(JSON.stringify(x));

function monter({ ceo = true, active = 'PXP', lignes, comptes = [], profils = [] } = {}) {
  const T = copie(lignes || [{ id: 'global', data: PLEINE }, { id: 'PXP', data: PLEINE }, { id: 'jis_billing', data: { prix: 1 } }]).map((l) => ({ rev: 0, ...l })), stock = new Map(), ecritures = [], comptesTouches = [], dits = [];
  globalThis.localStorage = { getItem: (k) => (stock.has(k) ? stock.get(k) : null), setItem: (k, v) => stock.set(k, String(v)), removeItem: (k) => stock.delete(k) };
  globalThis.location = { href: '' };
  const from = (table) => {
    const q = { f: [], op: 'lire' };
    const retenu = (l) => q.f.every(([c, v]) => String(l[c]) === String(v));
    const jouer = async () => {
      if (table === 'profiles') return { data: ceo ? profils : [], error: null };
      const permis = (l) => ceo || l.id === active;
      if (q.op === 'insert') { if (T.some((l) => l.id === q.v.id)) return { data: null, error: { code: '23505' } }; ecritures.push(['insert', q.v.id, Object.keys(q.v.data)]); T.push({ rev: 0, ...copie(q.v) }); return { data: [{ id: q.v.id }], error: null }; }
      if (q.op === 'update') { const L = T.filter((l) => permis(l) && retenu(l)); L.forEach((l) => { ecritures.push(['update', l.id, Object.keys(q.v.data)]); l.data = copie(q.v.data); l.rev++; }); return { data: L.map((l) => ({ id: l.id })), error: null }; }
      const L = T.filter((l) => permis(l) && retenu(l));
      if (q.unique) return { data: L[0] ? copie(L[0]) : null, error: null };
      return { data: L.map((l) => ({ id: l.id, identite: l.data.societe || null, archivee: l.data.archivee ?? null, supprimees: l.data.societesDeleted || null })), error: null };
    };
    const p = { select: () => p, order: () => p, eq: (c, v) => { q.f.push([c, v]); return p; }, maybeSingle: () => { q.unique = 1; return p; }, insert: (v) => { q.op = 'insert'; q.v = v; return p; }, update: (v) => { q.op = 'update'; q.v = v; return p; }, then: (x, y) => jouer().then(x, y) };
    return p;
  };
  const FP = { isSuperAdmin: () => ceo, activeSociete: () => active, supabase: { from }, onboardingLog() {}, userEmail: 'ceo@exemple.test', societeDe: () => 'PXP', toast: (m) => dits.push(m), notifyError: (m) => dits.push('⚠ ' + m), confirm: async (m) => { dits.push('? ' + m); return FP.oui !== false; }, setActiveSociete: (s) => { active = s; },
    storageSlug: vraiSlug,
    gestionComptes: async (d) => { if (d.action === 'list') return { users: comptes }; comptesTouches.push(d); return FP.refus ? { error: 'refusé' } : { ok: true }; } };
  new Function('FP', src.slice(a, b))(FP);
  return { FP, T, ecritures, comptesTouches, dits, ligne: (id) => T.find((l) => l.id === id) };
}
// La vraie fonction de l'application (elle remplace un accent par un tiret : « garage-lan »).
function vraiSlug(s) { const F = {}; new Function('FP', src.match(/^FP\.storageSlug = [\s\S]*?;$/m)[0])(F); vraiSlug = F.storageSlug; return F.storageSlug(s); }
let ok = 0, ko = 0;
const test = async (n, f) => { try { await f(); ok++; } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + String(e.message).split('\n').slice(0, 5).join('\n     ')); } };

await test('créée depuis PXP : une ligne à elle, avec son seul nom ; PXP intacte', async () => {
  const x = monter(); assert.deepEqual(await x.FP.societes.creer('  Transports   Martin '), { nom: 'Transports Martin' });
  assert.deepEqual(x.ligne('Transports Martin').data, { societe: { nom: 'Transports Martin' } }); assert.deepEqual(x.ecritures, [['insert', 'Transports Martin', ['societe']]]); assert.deepEqual(x.ligne('PXP').data, PLEINE);
});
await test('nom déjà pris (majuscules, accents, tirets compris) → rien n\'est écrit, on dit laquelle existe', async () => {
  const x = monter({ lignes: [{ id: 'PXP', data: PLEINE }, { id: 'Garage Élan', data: { societe: { nom: 'Garage Élan' } } }] });
  for (const n of ['pxp', 'garage elan', 'GARAGE-ÉLAN']) assert.ok((await x.FP.societes.creer(n)).existe); assert.deepEqual(x.ecritures, []);
});
await test('noms refusés : vide, « global », « __all__ », sans lettre, trop long ; et création réservée au CEO', async () => {
  const x = monter(); for (const n of ['', '  ', 'global', '__all__', '—', 'x'.repeat(81)]) await assert.rejects(x.FP.societes.creer(n), /invalide/);
  await assert.rejects(monter({ ceo: false }).FP.societes.creer('Neuve'), /Réservé/); assert.deepEqual(x.ecritures, []);
});
await test('liste : ni « global », ni les lignes de la plateforme, ni les archivées ; une société qui n\'a encore qu\'un compte y figure', async () => {
  const x = monter({ lignes: [{ id: 'global', data: PLEINE }, { id: 'PXP', data: { ...PLEINE, societesDeleted: ['Ancienne'] } }, { id: 'jis_billing', data: {} }, { id: 'SOC-B', data: { societe: { nom: 'SOC-B' }, archivee: { le: 'x' } } }, { id: 'Ancienne', data: { societe: { nom: 'Ancienne' } } }], profils: [{ societe: 'SOC-C' }, { societe: null }] });
  assert.deepEqual(await x.FP.societes.charger(), ['PXP', 'SOC-C']);
});
await test('un compte client ne connaît que la sienne', async () => { const x = monter({ ceo: false, active: 'SOC-B' }); localStorage.setItem('fp_societes_list', '["PXP","SOC-C"]'); assert.deepEqual(x.FP.getSocietes(), ['SOC-B']); assert.deepEqual(await x.FP.societes.charger(), ['SOC-B']); });
const DEUX = [{ id: 'PXP', data: PLEINE }, { id: 'SOC-B', data: { societe: { nom: 'SOC-B' }, loueurs: [{ id: 'b1' }] } }];
await test('archiver puis rouvrir : seule l\'information d\'archivage change, dans SA ligne', async () => {
  const x = monter({ lignes: DEUX }); await x.FP.societes.archiver('SOC-B'); assert.ok(x.ligne('SOC-B').data.archivee.le); assert.deepEqual(x.ligne('SOC-B').data.loueurs, [{ id: 'b1' }]); assert.ok(!x.FP.getSocietes().includes('SOC-B'));
  await x.FP.societes.reactiver('SOC-B'); assert.equal(x.ligne('SOC-B').data.archivee, false); assert.deepEqual(x.ligne('PXP').data, PLEINE); assert.ok(x.ecritures.every((e) => e[1] === 'SOC-B'));
});
const COMPTES = [{ id: 'u1', acces: 'admin', societe: 'SOC-B', societes: ['SOC-B'] }, { id: 'u2', acces: 'gestionnaire', societe: 'SOC-B', societes: ['SOC-B', 'SOC-C'] }, { id: 'ceo', acces: 'ceo', societe: null, self: true }, { id: 'u4', acces: 'admin', societe: 'PXP', societes: ['PXP'] }];
await test('supprimer : compte seul retiré, compte partagé détaché, société archivée, données gardées', async () => {
  const x = monter({ lignes: DEUX, comptes: COMPTES }); assert.equal(await x.FP.societes.supprimer('SOC-B'), true);
  assert.deepEqual(x.comptesTouches, [{ action: 'delete', id: 'u1' }, { action: 'set_societes', id: 'u2', societes: ['SOC-C'] }]); assert.ok(x.ligne('SOC-B').data.archivee); assert.deepEqual(x.ligne('SOC-B').data.loueurs, [{ id: 'b1' }]);
});
await test('supprimer : annulé, ou un compte n\'a pas pu être retiré → société PAS archivée, et on le dit ; la première société ne se supprime pas', async () => {
  const x = monter({ lignes: DEUX, comptes: COMPTES }); x.FP.oui = false; assert.equal(await x.FP.societes.supprimer('SOC-B'), false); assert.deepEqual(x.comptesTouches, []);
  x.FP.oui = true; x.FP.refus = true; assert.equal(await x.FP.societes.supprimer('SOC-B'), false); assert.ok(!x.ligne('SOC-B').data.archivee); assert.match(x.dits.at(-1), /PAS été supprimée/); assert.equal(await x.FP.societes.supprimer('PXP'), false); assert.deepEqual(x.ecritures, []);
});
await test('deux appareils : une modification faite entre-temps n\'est pas écrasée', async () => {
  const x = monter({ lignes: DEUX }), from = x.FP.supabase.from; let n = 0;
  x.FP.supabase.from = (t) => { const p = from(t), up = p.update; p.update = (v) => { if (!n++) { const l = x.ligne('SOC-B'); l.data.loueurs.push({ id: 'b2' }); l.rev++; } return up(v); }; return p; };
  await x.FP.societes.archiver('SOC-B'); assert.deepEqual(x.ligne('SOC-B').data.loueurs, [{ id: 'b1' }, { id: 'b2' }]); assert.ok(x.ligne('SOC-B').data.archivee);
});

console.log(`societes : ${ok} réussi(s), ${ko} échoué(s)`); if (ko) process.exit(1);
