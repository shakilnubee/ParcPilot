// 2e RELECTURE DE L'AUDIT DU 28/12, points 1, 4, 8 et 9 — vrais écrans et vrai code des fonctions serveur, sans réseau. Données fictives.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-K', jour = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), J = jour(0);
const V = (o) => ({ id: 'V-1', immat: 'ZZ-901-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 50000, chauffeur: '', dateMiseEnCirculation: '2020-01-02', groupes: ['non-classe'], societe: S, ...o });
const C = (prenom, nom) => ({ key: (prenom + '-' + nom).toLowerCase(), name: prenom, prenom, nom, tel: '', email: '', societe: S });
const A = (id, conducteur, debut, fin, o = {}, extra = {}) => ({ id, societe: S, veh_id: 'V-1', ordre: id, conducteur, debut, fin, extra, deleted_at: null, ...o });
const installer = (context, tables = {}, profil = compte(S, 'admin')) => installerFausseBase(context, { profil, active: S, tables: { app_settings: [{ id: S, data: { societe: { nom: S } } }], conducteurs: [C('Léa', 'TEST'), C('Bob', 'ESSAI')], ...tables } });
const ouvrir = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement && FP.baseLue(), null, { timeout: 15000 }); await page.waitForTimeout(300); };
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

const periodes = (base) => base.table('vehicle_assignments').sort((a, b) => a.ordre - b.ordre).map((p) => [p.conducteur, p.debut, p.km_debut ?? null, p.km_fin ?? null, !!(p.extra || {}).debutAConfirmer]);
const donner = async (page, qui) => { await ouvrir(page, '/pages/vehicules.html'); await page.evaluate(() => window._openChecklist('prise', FP.vehById('V-1'))); await page.fill('#proc-newcond', qui); await page.fill('#proc-km', ''); await page.evaluate(() => document.getElementById('proc-ok').click());
  await page.waitForFunction(() => FP.affectations._aConfirmer('V-1') >= 0); await page.evaluate(() => { FP.affectations.proposerDepart(FP.vehById('V-1')); }); await page.click('#fp-dep-cancel'); };   // « Plus tard »
const etatDesLieux = async (page, o) => { await page.evaluate((x) => FP.edl.open(FP.vehById('V-1'), x), o); await page.fill('#edl-km', o.km); const t = page.waitForEvent('download'); await page.locator('[data-edl-dl]').click(); await t; };

// ───── 1 ─────
for (const [role, profil] of [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S, 'gestionnaire')]]) test('Bob rend, Léa reçoit le même jour sans date, remise à 50 000 km : le km va à Léa (' + role + ')', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V()], vehicle_assignments: [A(1, 'Bob ESSAI', '2026-01-01', J, { km_debut: 10, km_fin: 50000 })] }, profil);
  await donner(page, 'Léa TEST'); await expect.poll(() => periodes(base).at(-1)).toEqual(['Léa TEST', null, null, null, true]);
  await etatDesLieux(page, { sens: 'remise', conducteur: 'Léa TEST', km: '50000' });
  await expect.poll(() => periodes(base)).toEqual([['Bob ESSAI', '2026-01-01', 10, 50000, false], ['Léa TEST', J, 50000, null, false]]); expect(base.table('vehicle_assignments').find((p) => p.conducteur === 'Bob ESSAI').km_debut_manuel).toBeFalsy();
  await ouvrir(page, '/pages/vehicules.html?veh=V-1'); await expect(page.locator('#veh-affect-body')).toContainText(/49.990/); await expect.poll(() => periodes(base).map((p) => p[2])).toEqual([10, 50000]);
});
test('véhicule au Dépôt puis donné à Léa : le km va à Léa, avec « à confirmer » comme avec la date du jour, même déposé et repris le même jour', async ({ page, context }) => {
  const depot = (debut) => A(2, 'Dépôt', debut, J, { km_debut: 49000 }), BOB = A(1, 'Bob ESSAI', '2026-01-01', J, { km_debut: 10, km_fin: 49000 }), LEA = A(3, 'Léa TEST', null, null, {}, { debutAConfirmer: true });
  const base = await installer(context, { vehicules: [V({ chauffeur: 'Léa TEST' })], vehicle_assignments: [] }), kms = () => periodes(base).map((p) => [p[0], p[2]]);
  for (const L of [[{ ...BOB, fin: jour(-20) }, depot(jour(-20)), LEA], [BOB, depot(J), LEA], [{ ...BOB, fin: jour(-20) }, depot(jour(-20)), { ...LEA, debut: J, extra: {} }]]) {
    base.tables.vehicle_assignments = structuredClone(L); base.tables.app_settings[0].data = { societe: { nom: S } }; await ouvrir(page, '/pages/vehicules.html'); await etatDesLieux(page, { sens: 'remise', conducteur: 'Léa TEST', km: '50000' });
    await expect.poll(kms).toEqual([['Bob ESSAI', 10], ['Dépôt', 49000], ['Léa TEST', 50000]]); expect(periodes(base)[2][1]).toBe(J);
  }
});
test('personne n\'a encore le véhicule : rien n\'est écrit chez Bob, un message le dit, et Léa reprend le km quand on le lui donne', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V()], vehicle_assignments: [A(1, 'Bob ESSAI', '2026-01-01', J, { km_debut: 10, km_fin: 50000 })] });
  await ouvrir(page, '/pages/vehicules.html'); await etatDesLieux(page, { sens: 'remise', conducteur: '', km: '50000' }); await expect(page.locator('body')).toContainText('on ne sait pas à qui est cet état des lieux');
  await expect.poll(() => (base.reglages(S).inspections || {})['V-1']?.[0]?.km).toBe(50000); expect(periodes(base)).toEqual([['Bob ESSAI', '2026-01-01', 10, 50000, false]]);
  await donner(page, 'Léa TEST'); await ouvrir(page, '/pages/vehicules.html'); await expect.poll(() => periodes(base)).toEqual([['Bob ESSAI', '2026-01-01', 10, 50000, false], ['Léa TEST', J, 50000, null, false]]);
});
const importer = async (page, qui, lu) => { await page.evaluate((r) => { FP.uploadScan = async () => 'https://exemple.test/edl.pdf'; FP.scanEdlKm = async () => r; }, lu); const choix = page.waitForEvent('filechooser'); await page.evaluate((q) => [...document.querySelectorAll('#veh-affect-body [data-edl-import][data-sens="remise"]')].find((b) => b.dataset.cond === q).click(), qui); await (await choix).setFiles({ name: 'edl.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }); };
const IMPORT = { vehicules: [V({ chauffeur: 'Léa TEST' })], vehicle_assignments: [A(1, 'Bob ESSAI', '2026-01-01', jour(-10), { km_debut: 10, km_fin: 50000 }), A(2, 'Léa TEST', null, null, {}, { debutAConfirmer: true })] };
test('import d\'une remise signée, date non lue : km seul, le départ reste « à confirmer », même après rechargement', async ({ page, context }) => {
  const base = await installer(context, IMPORT); await ouvrir(page, '/pages/vehicules.html?veh=V-1'); await importer(page, 'Léa TEST', { km: 50000, date: null, sens: 'remise' });
  await expect.poll(() => periodes(base)[1]).toEqual(['Léa TEST', null, 50000, null, true]); await ouvrir(page, '/pages/vehicules.html'); await page.waitForTimeout(500); expect(periodes(base)[1]).toEqual(['Léa TEST', null, 50000, null, true]);
});
test('import d\'une remise signée, date lue : c\'est le départ de Léa, Bob ne change pas', async ({ page, context }) => {
  const base = await installer(context, IMPORT); await ouvrir(page, '/pages/vehicules.html?veh=V-1'); await importer(page, 'Léa TEST', { km: 50000, date: jour(-10), sens: 'remise' });
  await expect.poll(() => periodes(base)).toEqual([['Bob ESSAI', '2026-01-01', 10, 50000, false], ['Léa TEST', jour(-10), 50000, null, false]]);
});

// ───── 8 ─────
test('deux périodes « Dépôt » restées ouvertes : la fiche montre Léa comme conducteur actuel', async ({ page, context }) => {
  await installer(context, { vehicules: [V({ chauffeur: 'Léa TEST' })], vehicle_assignments: [A(1, 'Dépôt', '2026-02-01', null), A(2, 'Dépôt', '2026-03-01', null), A(3, 'Léa TEST', null, null, {}, { debutAConfirmer: true })] });
  await ouvrir(page, '/pages/vehicules.html?veh=V-1'); expect(await page.evaluate(() => FP.affectations.courante('V-1').conducteur)).toBe('Léa TEST');
});

// ───── 9 ─────
test('« Corriger les dates » : date de début effacée → « début à confirmer », la vieille amende n\'est plus pour lui', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V({ chauffeur: 'Léa TEST' })], vehicle_assignments: [A(1, 'Léa TEST', '2026-02-01', null, { debut_manuel: true })] }); await ouvrir(page, '/pages/vehicules.html?veh=V-1');
  await page.evaluate(() => document.querySelector('[data-affect-edit]').click()); await page.evaluate(() => { document.querySelector('[data-affect-debut]').value = ''; document.querySelector('[data-affect-save]').click(); });
  await expect.poll(() => periodes(base)[0]).toEqual(['Léa TEST', null, null, null, true]); await expect(page.locator('#veh-affect-body')).toContainText('début à confirmer');
  await ouvrir(page, '/pages/amendes.html'); expect(await page.evaluate(() => FP.conducteurHistoriqueVeh('ZZ-901-ZZ', '2021-03-04').statut)).toBe('inconnu'); expect(periodes(base)[0][4]).toBe(true);
});

// ───── Société vide ─────
test('admin d\'une société vide : véhicules et fiche sans erreur', async ({ page, context }) => {
  await installer(context, { vehicules: [], conducteurs: [], vehicle_assignments: [] }); await ouvrir(page, '/pages/vehicules.html'); expect(await page.evaluate(() => [FP.affectations.courante('X'), FP.affectations.applyEdlKm('X', 'remise', 1, '2026-01-01')])).toEqual([null, false]);
});

// ───── 4 : vrai code de km-collect et edl-sign, fausse base ─────
const FAUX = `const S = () => globalThis.SRVK;
export const createClient = () => ({ rpc: async () => ({ data: null, error: {} }), storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: (p) => ({ data: { publicUrl: 'https://x.test/' + p } }), createSignedUrl: async (p) => ({ data: { signedUrl: 'https://x.test/s/' + p } }), download: async () => ({ data: new Blob(['%PDF']) }) }) },
  from(t) { const q = { op: 'select', f: [], un: false }, p = {}; for (const op of ['insert', 'update', 'upsert', 'delete']) p[op] = (v) => { q.op = op; q.v = v; return p; };
    Object.assign(p, { select: () => p, eq: (c, v) => { q.f.push((r) => String(r[c]) === String(v)); return p; }, maybeSingle: () => { q.un = true; return p; },
      then: (a, b) => Promise.resolve().then(() => { const T = (S().db[t] = S().db[t] || []), L = T.filter((r) => q.f.every((f) => f(r))); if (q.op === 'insert') T.push(...[].concat(structuredClone(q.v))); if (q.op === 'update') L.forEach((r) => Object.assign(r, structuredClone(q.v))); return { data: q.un ? structuredClone(L[0]) || null : structuredClone(L), error: null }; }).then(a, b) });
    for (const m of ['order', 'limit', 'gte', 'lte', 'is', 'not', 'or', 'neq', 'in', 'ilike']) p[m] = () => p; return p; } });
export default { setVapidDetails() {}, sendNotification: async () => {} };
export const PDFDocument = { load: async () => ({ getPages: () => [], embedFont: async () => null, save: async () => new Uint8Array(4) }) }, StandardFonts = {}, rgb = () => 0;`;
const VUES = {}, vraiFetch = globalThis.fetch;
async function charger(info, nom) {
  if (VUES[nom]) return VUES[nom]; const faux = info.outputPath('faux.mjs'), copie = info.outputPath(nom + '.ts'); writeFileSync(faux, FAUX); writeFileSync(info.outputPath('package.json'), '{"type":"module"}');
  const D = path.resolve('supabase/functions', nom); writeFileSync(copie, readFileSync(path.join(D, 'index.ts'), 'utf8').replace(/from "([^"]+)"/g, (m, x) => 'from ' + JSON.stringify(pathToFileURL(/^\./.test(x) ? path.resolve(D, x) : faux).href)));
  let f; globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: 'https://base.test', SUPABASE_SERVICE_ROLE_KEY: 'x' })[k] }, serve: (x) => { f = x; } }; await import(pathToFileURL(copie).href); return (VUES[nom] = f);
}
test.afterAll(() => { globalThis.fetch = vraiFetch; delete globalThis.Deno; delete globalThis.SRVK; });
const U = 'https://x.test/storage/v1/object/public/scans/societes/soc-k/', aff = (ordre, conducteur, debut, fin, extra = {}) => ({ societe: S, veh_id: 'V-1', ordre, conducteur, debut, fin, extra, deleted_at: null }), CONF = { debutAConfirmer: true };
const doc = (n, label, depose, periode) => ({ id: n, vehicule_id: 'V-1', societe: S, type: 'etat-des-lieux', label, url: U + n + '.jpg', created_at: depose + 'T08:00:00Z', meta: periode ? { periode } : {} }), alex = (debut = '') => ({ conducteurKey: 'alex', debut });
const poser = (vehicle_assignments, documents = [], o = {}) => { globalThis.SRVK = { db: { app_settings: [{ id: S, data: {} }], vehicules: [V()], km_qr: [{ token: 'q', vehicule_id: 'V-1', plaque: 'ZZ-901-ZZ', societe: S }], vehicle_assignments, documents, ...o } }; globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => [], text: async () => '', arrayBuffer: async () => new ArrayBuffer(4) }); };
const portail = async (f) => (await (await f(new Request('https://f.test/?q=q&full=1'))).json()).edl.map((e) => e.url.match(/(\w+)\.jpg/)[1]);

test('espace conducteur : deux « Alex » qui se suivent sans date de départ → le second ne voit rien du premier', async ({}, info) => {
  const f = await charger(info, 'km-collect'), docs = [doc('premier', 'Entrée', '2026-05-10', alex()), doc('gestion', 'État des lieux — remise — 2026-05-10', '2026-05-10'), doc('sortie', 'État des lieux — restitution — 2026-11-01', '2026-11-01')];
  for (const [a, b] of [[CONF, CONF], [{}, {}], [{}, CONF], [CONF, {}]]) { poser([aff(0, 'Alex', null, '2026-11-01', a), aff(1, 'Alex', null, null, b)], docs); expect(await portail(f), JSON.stringify([a, b])).toEqual([]); }
  poser([aff(0, 'Alex', null, null, CONF), aff(1, 'Alex', null, null, CONF)], docs); expect(await portail(f), 'deux périodes ouvertes').toEqual([]);
});
test('espace conducteur : date du second « Alex » renseignée → les siens seulement, jamais ceux déposés avant ou le jour de la relève', async ({}, info) => {
  const f = await charger(info, 'km-collect'), docs = [doc('avant', 'Entrée', '2026-05-10', alex()), doc('releve', 'Sortie', '2026-11-01', alex()), doc('apres', 'Entrée', '2026-11-05', alex()), doc('date', 'Entrée', '2026-11-06', alex('2026-11-01'))];
  poser([aff(0, 'Alex', null, '2026-11-01', CONF), aff(1, 'Alex', '2026-11-01', null)], docs); expect(await portail(f)).toEqual(['apres', 'date']);
  poser([aff(0, 'Alex', '2026-11-01', '2026-11-01'), aff(1, 'Alex', '2026-11-01', null)], docs); expect(await portail(f), 'même prénom et même date de départ').toEqual(['apres']);
});
test('espace conducteur : cas certains gardés — conducteur seul de ce prénom, avec ou sans date', async ({}, info) => {
  const f = await charger(info, 'km-collect'), docs = [doc('mien', 'Entrée', '2026-11-01', alex())], BOB = aff(0, 'Bob ESSAI', '2026-01-01', '2026-11-01');
  for (const l of [[aff(1, 'Alex', null, null, CONF)], [BOB, aff(1, 'Alex', null, null, CONF)], [BOB, aff(1, 'Alex', '2026-11-01', null)]]) { poser(l, docs); expect(await portail(f)).toEqual(['mien']); }
  poser([aff(0, 'Alex', null, null)], [doc('ancien', 'État des lieux — remise — 2025-01-01', '2025-01-01')]); expect(await portail(f), 'seul conducteur, jamais de date').toEqual(['ancien']);
  poser([BOB, aff(1, 'Alex', null, null)], [doc('deBob', 'État des lieux — remise — 2026-01-01', '2026-01-01'), doc('rendu', 'État des lieux — restitution — 2026-11-01', '2026-11-01'), doc('neuf', 'État des lieux — remise — 2026-11-03', '2026-11-03')]); expect(await portail(f), 'ancienne période sans date après Bob').toEqual(['neuf']);
  poser([aff(0, 'Dépôt', '2026-02-01', null), aff(1, 'Alex', null, null, CONF)], docs); expect(await portail(f), 'dépôt resté ouvert').toEqual(['mien']);
});
test('QR public d\'un véhicule sans conducteur : ni nom, ni amende, ni classement, ni ancien état des lieux ; tout revient avec un conducteur', async ({}, info) => {
  const f = await charger(info, 'km-collect'), docs = [doc('ancien', 'État des lieux — restitution — 2026-11-01', '2026-11-01'), doc('stampe', 'Entrée', '2026-05-10', alex('2026-01-01'))], loin = '2099-01-01';
  const o = { conducteurs: [{ key: 'alex', name: 'Alex TEST', prenom: 'Alex', nom: 'TEST', poste: 'Livreur', tel: '0100000000', societe: S }], amendes: [{ id: 'M1', prenom: 'Alex', montant: 45, numero_avis: '1', date: '2026-05-01', societe: S }] };
  const lire = async (chauffeur, l) => { poser(l, docs, { ...o, vehicules: [{ ...V(), chauffeur }] }); return (await f(new Request('https://f.test/?q=q&full=1'))).json(); };
  for (const [chauffeur, l] of [['', [aff(0, 'Alex TEST', '2026-01-01', '2026-11-01')]], ['—', [aff(0, 'Alex TEST', '2026-01-01', '2026-11-01')]], [null, []]]) {
    const d = await lire(chauffeur, l); expect(d.ok).toBe(true); expect(d.veh.marque, 'le véhicule reste visible').toBeTruthy(); expect([d.edl, d.amendes, d.podium, d.conducteur]).toEqual([[], [], [], { langue: 'fr' }]); expect(JSON.stringify(d)).not.toMatch(/Alex|TEST|Livreur|0100000000/);
  }
  for (const [chauffeur, l] of [['Alex TEST', [aff(0, 'Alex TEST', '2026-01-01', null)]], ['', [aff(0, 'Alex TEST', '2026-01-01', null)]], ['', [aff(0, 'Alex TEST', '2026-01-01', loin)]]]) { const d = await lire(chauffeur, l); expect(d.conducteur.prenom).toBe('Alex'); expect(d.podium).toHaveLength(1); }
});
test('PDF signé après la relève : la restitution de Bob n\'est pas mise au nom de Léa', async ({}, info) => {
  const e = await charger(info, 'edl-sign'), f = await charger(info, 'km-collect'), BOB = aff(0, 'Bob ESSAI', '2026-01-01', '2026-11-01');
  const signer = async (sens, date, lignes) => { poser(lignes, [], { edl_signatures: [{ token: 'd', vehicule_id: 'V-1', societe: S, plaque: 'P', sens, date, pdf_url: U + 'edl.pdf', statut: 'en_attente', signataires: [{ role: 'employe', email: 'e@exemple.test', nom: 'E' }] }] });
    expect((await (await e(new Request('https://f.test/', { method: 'POST', body: JSON.stringify({ action: 'sign', t: 'd', who: 'employe', signature: 'data:image/png;base64,iVBORw0KGgo=' }) }))).json()).ok).toBe(true); expect(SRVK.db.documents).toHaveLength(1); SRVK.db.documents[0].created_at = '2026-11-02T08:00:00Z'; return [SRVK.db.documents[0].meta, (await (await f(new Request('https://f.test/?q=q&full=1'))).json()).edl.length]; };
  const LEA = [aff(1, 'Léa TEST', null, null, CONF), { conducteurKey: 'leatest', debut: '' }], LEAD = [aff(1, 'Léa TEST', '2026-11-01', null), { conducteurKey: 'leatest', debut: '2026-11-01' }];
  for (const [ligne, periode] of [LEA, LEAD]) { expect(await signer('restitution', '2026-11-01', [BOB, ligne])).toEqual([{}, 0]); expect(await signer('remise', '2026-11-01', [BOB, ligne])).toEqual([{ periode }, 1]); }
  expect(await signer('remise', '2026-11-01', [BOB, aff(1, 'Zoé TEST', '2026-11-01', '2026-11-01'), aff(2, 'Léa TEST', null, null, CONF)])).toEqual([{}, 0]); expect(await signer('remise', '2026-01-01', [aff(0, 'Bob ESSAI', '2026-01-01', null)])).toEqual([{ periode: { conducteurKey: 'bobessai', debut: '2026-01-01' } }, 1]);
});
