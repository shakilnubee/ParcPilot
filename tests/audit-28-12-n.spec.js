// RELECTURE FINALE DE L'AUDIT DU 28/12, défauts 1 à 8 : à qui est un état des lieux. Vrais écrans et vrai code de km-collect et edl-sign, sans réseau.
// Tous les cas de la règle : tests/unit/audit-28-12-n.mjs. Noms et plaques inventés.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const S = 'SOC-N', jour = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), J = jour(0), BOB = 'Bob ESSAI', LEA = 'Léa TEST';
const V = (o) => ({ id: 'V-1', immat: 'ZZ-902-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 49000, chauffeur: '', dateMiseEnCirculation: '2020-01-02', groupes: ['non-classe'], societe: S, ...o });
const C = (prenom, nom) => ({ key: (prenom + '-' + nom).toLowerCase(), name: prenom, prenom, nom, tel: '', email: '', societe: S });
const A = (id, conducteur, debut, fin, o = {}, extra = {}) => ({ id, societe: S, veh_id: 'V-1', ordre: id, conducteur, debut, fin, extra, deleted_at: null, ...o });
const installer = (context, chauffeur, vehicle_assignments) => installerFausseBase(context, { profil: compte(S, 'gestionnaire'), active: S, tables: { app_settings: [{ id: S, data: { societe: { nom: S } } }], conducteurs: [C('Léa', 'TEST'), C('Bob', 'ESSAI')], vehicules: [V({ chauffeur })], vehicle_assignments } });
const ouvrir = async (page, chemin = '/pages/vehicules.html') => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement && FP.baseLue(), null, { timeout: 15000 }); await page.waitForTimeout(300); };
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });
const periodes = (base) => base.table('vehicle_assignments').sort((a, b) => a.ordre - b.ordre).map((p) => [p.conducteur, p.debut, p.fin ?? null, p.km_debut ?? null, p.km_fin ?? null]);
const remplir = async (page, km) => { await page.fill('#edl-km', km); const t = page.waitForEvent('download'); await page.locator('[data-edl-dl]').click(); await t; };
const etatDesLieux = async (page, sens, conducteur, km) => { await page.evaluate((x) => FP.edl.open(FP.vehById('V-1'), x), { sens, conducteur }); await remplir(page, km); };

for (const [cas, enPlace, avant] of [['Bob', BOB, [A(1, BOB, '2026-01-01', null, { km_debut: 10 })]], ['le Dépôt', 'Dépôt', [A(1, BOB, '2026-01-01', jour(-20), { km_debut: 10, km_fin: 49000 }), A(2, 'Dépôt', jour(-20), null, { km_debut: 49000 })]]])
  test('#1 checklist de remise, état des lieux de Léa rempli AVANT « Terminer » : ' + cas + ' ne change pas, Léa reçoit son km', async ({ page, context }) => {
    const base = await installer(context, enPlace, avant), depart = structuredClone(periodes(base)); await ouvrir(page);
    await page.evaluate(() => window._openChecklist('prise', FP.vehById('V-1'))); await page.fill('#proc-newcond', LEA); await page.evaluate(() => document.getElementById('proc-edl').click()); await expect(page.locator('#edl-employe')).toHaveValue(LEA);
    await remplir(page, '50000'); await expect(page.locator('body')).toContainText('au nom de Léa TEST, qui n\'a pas ce véhicule en ce moment'); await expect.poll(() => (base.reglages(S).inspections || {})['V-1']?.[0]?.pour).toBe(LEA); expect(periodes(base)).toEqual(depart);
    await page.evaluate(() => document.getElementById('proc-ok').click()); await expect.poll(() => periodes(base).at(-1)).toEqual([LEA, J, null, 50000, null]);
    expect(periodes(base).slice(0, -1).map((p) => p[3])).toEqual(depart.map((p) => p[3])); const fin = periodes(base); for (let i = 0; i < 2; i++) await ouvrir(page); expect(periodes(base)).toEqual(fin);
  });
test('#2 Léa prend et rend le véhicule le même jour, Bob l\'a eu avant : son km de restitution est enregistré', async ({ page, context }) => {
  const base = await installer(context, LEA, [A(1, BOB, '2026-01-01', jour(-8), { km_debut: 10, km_fin: 49000 }), A(2, LEA, J, null, { km_debut: 49500 })]); await ouvrir(page); await etatDesLieux(page, 'restitution', LEA, '50000');
  await expect.poll(() => periodes(base)).toEqual([[BOB, '2026-01-01', jour(-8), 10, 49000], [LEA, J, null, 49500, 50000]]); await expect(page.locator('body')).not.toContainText('Km non ajouté');
});
test('#3 restitution de Bob faite après coup : remplace le km automatique, jamais un km saisi à la main', async ({ page, context }) => {
  const base = await installer(context, '', [A(1, BOB, '2026-01-01', jour(-2), { km_debut: 10, km_fin: 49000 })]); await ouvrir(page); await etatDesLieux(page, 'restitution', BOB, '50000'); await expect.poll(() => periodes(base)[0][4]).toBe(50000);
  base.tables.vehicle_assignments = [A(1, BOB, '2026-01-01', jour(-2), { km_debut: 10, km_fin: 49000, km_fin_manuel: true })]; base.tables.app_settings[0].data = { societe: { nom: S } }; await ouvrir(page); await etatDesLieux(page, 'restitution', BOB, '50000');
  await expect(page.locator('body')).toContainText('gardé : 49000 km, saisi à la main'); expect(periodes(base)[0][4]).toBe(49000);
});
test('#4 fiche : la restitution tardive de Bob ne réduit pas les km parcourus de Léa', async ({ page, context }) => {
  const base = await installer(context, LEA, [A(1, BOB, '2026-01-01', jour(-8), { km_debut: 10, km_fin: 50000 }), A(2, LEA, jour(-8), null, { km_debut: 50000 })]); base.tables.vehicules[0].km = 52000; base.tables.app_settings[0].data.inspections = { 'V-1': [{ id: 'I1', date: jour(-6), sens: 'Sortie', km: 50010, pour: BOB }] };
  await ouvrir(page, '/pages/vehicules.html?veh=V-1'); expect(await page.evaluate(() => FP.affectations.forVeh('V-1').map((p) => FP.affectations.kmPeriode(FP.vehById('V-1'), p)))).toEqual([49990, 2000]);
});

// ───── Suites de la contre-vérification : aucun km compté chez deux personnes ─────
test('remise de Léa signée il y a 10 jours, puis « Modifier » → Léa sans date : Bob finit ce jour-là, à ce km', async ({ page, context }) => {
  const base = await installer(context, BOB, [A(1, BOB, '2026-01-01', null, { km_debut: 10 })]); base.tables.vehicules[0].km = 51500; base.tables.app_settings[0].data.inspections = { 'V-1': [{ id: 'I1', date: jour(-10), sens: 'Entrée', km: 50000, pour: LEA }] };
  await ouvrir(page, '/pages/vehicules.html?veh=V-1'); await page.locator('#drawer-edit').click(); await page.fill('#f-chauffeur', LEA); await page.keyboard.press('Escape'); await page.evaluate(() => document.getElementById('vehicule-form').requestSubmit());
  const attendu = [[BOB, '2026-01-01', jour(-10), 10, 50000], [LEA, jour(-10), null, 50000, null]]; await expect.poll(() => periodes(base)).toEqual(attendu); for (let i = 0; i < 2; i++) await ouvrir(page); expect(periodes(base)).toEqual(attendu);
  expect(await page.evaluate(() => FP.affectations.forVeh('V-1').map((p) => FP.affectations.kmPeriode(FP.vehById('V-1'), p)))).toEqual([49990, 1500]);
});
test('restitution de Bob faite 20 jours après, Léa a roulé : son km de fin est proposé, et un km trop haut est refusé en le disant', async ({ page, context }) => {
  const depart = [A(1, BOB, '2026-01-01', jour(-20), { km_debut: 10, km_fin: 49900 }), A(2, LEA, jour(-20), null, { km_debut: 50000 })], base = await installer(context, LEA, depart); base.tables.vehicules[0].km = 53000; const avant = structuredClone(periodes(base)); await ouvrir(page);
  await page.evaluate((x) => FP.edl.open(FP.vehById('V-1'), x), { sens: 'restitution', conducteur: BOB }); await expect(page.locator('#edl-km')).toHaveValue('49900'); await remplir(page, '53000');
  await expect(page.locator('body')).toContainText('plus que le départ de Léa TEST'); for (let i = 0; i < 2; i++) await ouvrir(page); expect(periodes(base)).toEqual(avant);
  await page.evaluate((x) => FP.edl.open(FP.vehById('V-1'), x), { sens: 'restitution', conducteur: LEA }); await expect(page.locator('#edl-km')).toHaveValue('53000');
});
for (const [cas, tape, attendu] of [['km laissé tel quel : le km signé passe devant', null, 50000], ['km tapé : il est gardé', '49500', 49500]])
  test('checklist de remise, date changée après l\'état des lieux, ' + cas, async ({ page, context }) => {
    const base = await installer(context, BOB, [A(1, BOB, '2026-01-01', null, { km_debut: 10 })]); await ouvrir(page); await page.evaluate(() => window._openChecklist('prise', FP.vehById('V-1'))); await page.fill('#proc-newcond', LEA);
    await page.evaluate(() => document.getElementById('proc-edl').click()); await remplir(page, '50000'); await page.evaluate(([d, km]) => { document.getElementById('proc-date').value = d; if (km) document.getElementById('proc-km').value = km; document.getElementById('proc-ok').click(); }, [jour(-2), tape]);
    await expect.poll(() => periodes(base).at(-1)).toEqual([LEA, jour(-2), null, attendu, null]); const fin = periodes(base); await ouvrir(page); expect(periodes(base)).toEqual(fin);
  });
test('VITESSE : sur toute la flotte, chaque nom n\'est cherché qu\'une fois dans les fiches ; une fiche renommée est vue aussitôt', async ({ page, context }) => {
  await installer(context, LEA, [A(1, BOB, '2026-01-01', jour(-8)), A(2, LEA, jour(-8), null)]); await ouvrir(page);
  expect(await page.evaluate(([J, B, L]) => { const s = FP.settings.get(), V = []; for (let i = 0; i < 40; i++) { const id = 'W' + i; V.push({ id, km: 9000 }); s.affectations[id] = [{ conducteur: B, debut: '2026-01-01', fin: J }, { conducteur: L, debut: J, fin: null }]; s.inspections = s.inspections || {}; s.inspections[id] = ['Entrée', 'Sortie'].flatMap((sens) => [B, L].map((pour) => ({ date: J, sens, km: 5, pour }))); }
    let n = 0; const f = FP.condGroupKey; FP.condGroupKey = (...x) => { n++; return f(...x); }; V.forEach((v) => s.affectations[v.id].forEach((p) => FP.affectations.kmPeriode(v, p))); FP.kmParConducteur({ vehicules: V }); FP.condGroupKey = f; const c = FP.conducteursTous().find((x) => x.nom === 'TEST'); c.key = 'autre-cle'; return [n <= 2, FP.affectations._cle(L)]; }, [jour(-30), BOB, LEA])).toEqual([true, 'autre-cle']);
});

// ───── 5 et 6 : vrai code de km-collect et edl-sign, fausse base ─────
const FAUX = `const S = () => globalThis.SRVN;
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
test.afterAll(() => { globalThis.fetch = vraiFetch; delete globalThis.Deno; delete globalThis.SRVN; });
const U = 'https://x.test/storage/v1/object/public/scans/societes/soc-n/', doc = (id, sens, date, meta = {}) => ({ id, vehicule_id: 'V-1', societe: S, type: 'etat-des-lieux', label: 'État des lieux — ' + sens + ' — ' + date, url: U + id + '.jpg', created_at: date + 'T08:00:00Z', meta });
const poser = (vehicle_assignments, documents = [], o = {}) => { globalThis.SRVN = { db: { app_settings: [{ id: S, data: {} }], vehicules: [V()], km_qr: [{ token: 'q', vehicule_id: 'V-1', plaque: 'ZZ-902-ZZ', societe: S }], vehicle_assignments, documents, ...o } }; globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => [], text: async () => '', arrayBuffer: async () => new ArrayBuffer(4) }); };
const portail = async (f) => (await (await f(new Request('https://f.test/?q=q&full=1'))).json()).edl.map((e) => (e.url.match(/([\w-]+)\.(?:jpg|pdf)/) || [])[1]);

test('#5 espace de Léa : ni la remise de Zoé le même jour, ni la restitution tardive de Bob ; les siens restent', async ({}, info) => {
  const f = await charger(info, 'km-collect');
  poser([A(0, 'Zoé TEST', '2026-12-10', '2026-12-10'), A(1, LEA, '2026-12-10', null)], [doc('deZoe', 'remise', '2026-12-10'), doc('nomZoe', 'remise', '2026-12-10', { nom: 'Zoé TEST' }), doc('nomLea', 'remise', '2026-12-10', { nom: LEA })]); expect(await portail(f)).toEqual(['nomLea']);
  poser([A(0, BOB, '2026-01-01', '2026-12-01'), A(1, LEA, '2026-12-01', null)], [doc('deBob', 'restitution', '2026-12-03'), doc('nomBob', 'restitution', '2026-12-03', { nom: BOB }), doc('sienne', 'remise', '2026-12-01'), doc('prochain', 'remise', '2026-12-20', { nom: 'Zoé TEST' })]); expect(await portail(f)).toEqual(['sienne']);
  poser([A(0, LEA, '2026-01-01', '2026-06-01'), A(1, LEA, '2026-06-01', null)], [doc('seule', 'restitution', '2026-12-03')]); expect(await portail(f), 'revenue, personne d\'autre').toEqual(['seule']);
  poser([A(1, LEA, '2026-12-01', null)], [doc('seule', 'restitution', '2026-12-20'), doc('remise', 'remise', '2026-12-01')]); expect(await portail(f), 'seule conductrice').toEqual(['seule', 'remise']);
});
test('#6 PDF signé par lien : au nom du salarié signataire, jamais du conducteur en place', async ({}, info) => {
  const e = await charger(info, 'edl-sign'), f = await charger(info, 'km-collect'), LIGNES = [A(0, BOB, '2026-01-01', '2026-12-01'), A(1, LEA, '2026-12-01', null)];
  const signer = async (employe, sens, date, lignes = LIGNES) => { poser(lignes, [], { edl_signatures: [{ token: 'd', vehicule_id: 'V-1', societe: S, plaque: 'P', employe, sens, date, pdf_url: U + 'edl.pdf', statut: 'en_attente', signataires: [{ role: 'employe', email: 'e@exemple.test', nom: employe }] }] });
    expect((await (await e(new Request('https://f.test/', { method: 'POST', body: JSON.stringify({ action: 'sign', t: 'd', who: 'employe', signature: 'data:image/png;base64,iVBORw0KGgo=' }) }))).json()).ok).toBe(true); SRVN.db.documents[0].created_at = date + 'T08:00:00Z'; return [SRVN.db.documents[0].meta, (await portail(f)).length]; };
  const DE_LEA = { periode: { conducteurKey: 'leatest', debut: '2026-12-01' } };
  expect(await signer(BOB, 'restitution', '2026-12-03')).toEqual([{ nom: BOB }, 0]); expect(await signer('', 'restitution', '2026-12-03')).toEqual([{}, 0]);
  expect(await signer(LEA, 'remise', '2026-12-01')).toEqual([DE_LEA, 1]); expect(await signer(LEA, 'restitution', '2026-12-20')).toEqual([DE_LEA, 1]);
  expect(await signer('Léa', 'restitution', '2026-12-20'), 'prénom seul').toEqual([DE_LEA, 1]); expect(await signer('Léa', 'restitution', '2026-12-20', [A(0, 'Léa AUTRE', '2026-01-01', '2026-12-01'), LIGNES[1]]), 'deux Léa').toEqual([{ nom: 'Léa' }, 0]);
  expect(await signer(LEA, 'remise', '2026-12-01', [A(0, BOB, '2026-01-01', null)]), 'signée avant la relève').toEqual([{ nom: LEA }, 0]); SRVN.db.vehicle_assignments = LIGNES; expect(await portail(f), 'Léa la voit une fois affectée').toHaveLength(1);
});
