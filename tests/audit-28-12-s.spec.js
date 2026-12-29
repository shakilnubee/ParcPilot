// Contre-audit de la PR 1839, points 1 à 4 et 7 à 9 : les vrais gestes, fiche ouverte, et le vrai code de km-collect et edl-sign. Sans réseau.
// Tous les cas de la règle : tests/unit/audit-28-12-s.mjs. Noms et plaques inventés.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-S', jour = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), J = jour(0), M = 'Melchior TEST', I = 'Isabeau ESSAI', CONF = { debutAConfirmer: true };
const V = (o) => ({ id: 'V-1', immat: 'ZZ-903-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 10, chauffeur: '', dateMiseEnCirculation: '2020-01-02', groupes: ['non-classe'], societe: S, ...o });
const C = (prenom, nom) => ({ key: (prenom + '-' + nom).toLowerCase(), name: prenom + ' ' + nom, prenom, nom, tel: '', email: prenom.toLowerCase() + '@exemple.test', societe: S });
const A = (id, conducteur, debut, fin, o = {}, extra = {}) => ({ id, societe: S, veh_id: 'V-1', ordre: id, conducteur, debut, fin, extra, deleted_at: null, ...o });
const installer = (context, veh, vehicle_assignments = [], profil = compte(S, 'gestionnaire')) => installerFausseBase(context, { profil, active: S, tables: { app_settings: [{ id: S, data: { societe: { nom: S } } }], conducteurs: [C('Melchior', 'TEST'), C('Isabeau', 'ESSAI')], vehicules: veh ? [V(veh)] : [], vehicle_assignments } });
const ouvrir = async (page, chemin = '/pages/vehicules.html?veh=V-1') => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement && FP.baseLue(), null, { timeout: 20000 }); await page.waitForTimeout(300); };
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });
const periodes = (base) => base.table('vehicle_assignments').filter((p) => !p.deleted_at).sort((a, b) => a.ordre - b.ordre).map((p) => [p.conducteur, p.debut, p.fin ?? null, p.km_debut ?? null, p.km_fin ?? null]);
const vehicule = (base) => { const v = base.table('vehicules')[0]; return [v.chauffeur || '', v.km]; };
const stable = async (page, base, fois = 2) => { const avant = [periodes(base), vehicule(base)]; for (let i = 0; i < fois; i++) { await ouvrir(page); await page.waitForTimeout(200); } expect([periodes(base), vehicule(base)], 'inchangé après rechargements').toEqual(avant); };
const clic = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
// L'assistant « Changer de conducteur », étape par étape.
const assistant = async (page, { rendu, renduKm, qui, debut, km }) => {
  await clic(page, '[data-cc-btn]'); const suite = () => page.click('#fp-cc-ov [data-cc-next]');
  if (rendu) { await page.fill('[data-cc="restDate"]', rendu); await page.fill('[data-cc="restKm"]', String(renduKm)); } await suite();
  await page.fill('[data-cc-pick]', qui.split(' ')[0]); await page.locator('.fp-cp-it:visible').first().click(); await expect(page.locator('#fp-cc-ov')).toContainText(qui); await suite();
  await page.fill('[data-cc="startDate"]', debut || ''); if (km != null) await page.fill('[data-cc="startKm"]', String(km)); await suite(); await suite(); await suite(); await expect(page.locator('#fp-cc-ov')).toBeHidden();
};

// ───── 1 ─────
for (const [role, profil] of [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S, 'gestionnaire')]]) test('#1 relève par l\'assistant, fiche ouverte, km rendu au-dessus du compteur : pas de période fantôme (' + role + ')', async ({ page, context }) => {
  const base = await installer(context, {}, [], profil); await ouvrir(page); await assistant(page, { qui: M, debut: '2026-03-01', km: 10 }); await expect.poll(() => periodes(base)).toEqual([[M, '2026-03-01', null, 10, null]]);
  // Au moment où le km monte (la fiche se redessine), la relève est déjà faite.
  await page.evaluate(() => { window.vus = []; document.addEventListener('fp:veh-km', () => window.vus.push([FP.vehById('V-1').chauffeur, FP.affectations.forVeh('V-1').map((p) => !!p.fin)])); });
  await assistant(page, { rendu: J, renduKm: 50000, qui: I }); await expect.poll(() => periodes(base)).toEqual([[M, '2026-03-01', J, 10, 50000], [I, null, null, 50000, null]]); await expect.poll(() => vehicule(base)).toEqual([I, 50000]);
  expect(await page.evaluate(() => window.vus)).toEqual([[I, [true, false]]]); await expect(page.locator('#veh-affect-body .fp-aff-card')).toHaveCount(2); await stable(page, base, role === 'gestionnaire' ? 2 : 1);
  expect(await page.evaluate((j) => [['2021-03-04'], ['2026-05-05'], [j]].map(([d]) => { const h = FP.conducteurHistoriqueVeh('ZZ-903-ZZ', d); return [h.statut, h.nom]; }), J)).toEqual([['inconnu', ''], ['certain', M], ['certain', M]]);
});
const MEL = (o = {}, extra) => A(1, M, '2026-03-01', null, { km_debut: 10, debut_manuel: true, ...o }, extra);
const corriger = async (page, fin, km) => { await page.evaluate(([f, k]) => { document.querySelector('[data-affect-edit]').click(); document.querySelector('[data-affect-fin]').value = f; document.querySelector('[data-affect-kmfin]').value = k; document.querySelector('[data-affect-save]').click(); }, [fin, km]); };
for (const [cas, nom, periode] of [['même nom', M, M], ['nom écrit autrement sur le véhicule', 'Melchior', M], ['Dépôt', 'Dépôt', 'Dépôt']])
  test('#1 « Corriger les dates / km », fin et km au-dessus du compteur : rien n\'est rouvert, le véhicule est libéré — ' + cas, async ({ page, context }) => {
    const base = await installer(context, { chauffeur: nom }, [MEL({ conducteur: periode })]); await ouvrir(page); await corriger(page, jour(-3), '50000');
    await expect.poll(() => vehicule(base)).toEqual(['', 50000]); expect(periodes(base)).toEqual([[periode, '2026-03-01', jour(-3), 10, 50000]]); await stable(page, base);
  });
test('#1 nom resté sur un véhicule déjà rendu : ouvrir la fiche ne rouvre rien ; le donner à Isabeau ne rend pas Melchior une 2e fois', async ({ page, context }) => {
  const base = await installer(context, { chauffeur: M, km: 50000 }, [MEL({ fin: jour(-9), km_fin: 50000 })]); await ouvrir(page); await stable(page, base);
  await clic(page, '[data-cc-btn]'); await expect(page.locator('#fp-cc-ov')).toContainText('sans conducteur'); await clic(page, '[data-cc-x]');
  await assistant(page, { qui: I, debut: jour(-2) }); await expect.poll(() => periodes(base)).toEqual([[M, '2026-03-01', jour(-9), 10, 50000], [I, jour(-2), null, 50000, null]]);
});

// ───── 2 ─────
const DEUX = [A(1, I, jour(-20), null, { km_debut: 40000 }), A(2, M, null, null, {}, CONF)];
test('#2 période de Melchior restée ouverte, véhicule à Isabeau : lien, contact, demande de km et assistant désignent Isabeau', async ({ page, context }) => {
  const base = await installer(context, { chauffeur: I, km: 50000 }, DEUX); await ouvrir(page);
  await expect(page.locator('#drawer-chauffeur a')).toHaveAttribute('href', /cond=isabeau-essai/);
  expect(await page.evaluate((n) => { const v = FP.vehById('V-1'); return [FP.conducteurContact(n, v).email, FP.kmCollecte.emailDe(v), FP.condFicheDeVehicule(v).key]; }, I)).toEqual(['isabeau@exemple.test', 'isabeau@exemple.test', 'isabeau-essai']);
  await clic(page, '[data-cc-btn]'); await expect(page.locator('#fp-cc-ov')).toContainText('On clôt l\'affectation de ' + I); await clic(page, '[data-cc-x]');
  await assistant(page, { rendu: J, renduKm: 51000, qui: M, debut: J }); await expect.poll(() => periodes(base)[0]).toEqual([I, jour(-20), J, 40000, 51000]);
});
test('#2 « Clôturer » sur la carte de Melchior ne clôt que Melchior : Isabeau garde le véhicule', async ({ page, context }) => {
  const base = await installer(context, { chauffeur: I, km: 50000 }, DEUX); await ouvrir(page); await page.evaluate((n) => [...document.querySelectorAll('.fp-aff-card')].find((c) => c.textContent.includes(n)).querySelector('[data-affect-cloturer]').click(), M);
  await page.uncheck('#clot-pdf'); await page.fill('#clot-km', ''); await page.click('#clot-ok'); await expect(page.locator('body')).toContainText(I + ' garde le véhicule'); await expect.poll(() => periodes(base).map((p) => p[2])).toEqual([null, J]); expect(vehicule(base)[0]).toBe(I);
});

// ───── 3 et 4 ─────
test('#3 deux périodes identiques : la fiche et le classement montrent les km une fois', async ({ page, context }) => {
  await installer(context, { chauffeur: M, km: 50000 }, [MEL(), { ...MEL(), id: 2, ordre: 2 }]); await ouvrir(page); await expect(page.locator('#veh-affect-body')).toContainText(/49.990 km parcourus/);
  expect(await page.evaluate(() => FP.kmParConducteur().map((c) => c.km))).toEqual([49990]);
});
test('#4 « Régulariser » validé tel quel : la date de fin saisie reste, et la fiche est à jour', async ({ page, context }) => {
  const base = await installer(context, { chauffeur: M, km: 50000 }, [MEL({ fin: jour(-3), km_fin: 50000 }), A(2, M, null, null, {}, CONF)]); await ouvrir(page); await clic(page, '[data-cc-regul]');
  await expect(page.locator('.rg-reopen')).not.toBeChecked(); await page.click('[data-rg-apply]'); await expect.poll(() => periodes(base)).toEqual([[M, '2026-03-01', jour(-3), 10, 50000]]);
  await expect(page.locator('#veh-affect-body .fp-aff-card')).toHaveCount(1); await expect(page.locator('[data-cc-regul]')).toHaveCount(0); await stable(page, base);
});
test('#4 véhicule redonné à une date connue : la case reste cochée d\'office', async ({ page, context }) => {
  await installer(context, { chauffeur: M, km: 50000 }, [MEL({ fin: jour(-3), km_fin: 50000 }), A(2, M, jour(-3), null)]); await ouvrir(page); await clic(page, '[data-cc-regul]'); await expect(page.locator('.rg-reopen')).toBeChecked();
});

// ───── 7 ─────
test('#7 « Clôturer — restitution définitive » : le km monte au compteur, la fiche entière est à jour, rien n\'est rouvert', async ({ page, context }) => {
  const base = await installer(context, { chauffeur: M }, [MEL()]); await ouvrir(page); await expect(page.locator('#drawer-chauffeur')).toContainText('Melchior'); await clic(page, '[data-affect-cloturer]'); await page.uncheck('#clot-pdf'); await page.fill('#clot-km', '50000'); await page.click('#clot-ok');
  await expect.poll(() => vehicule(base)).toEqual(['', 50000]); expect(periodes(base)).toEqual([[M, '2026-03-01', J, 10, 50000]]); await expect(page.locator('#drawer-chauffeur')).not.toContainText('Melchior'); await stable(page, base);
});
test('admin d\'une société vide : véhicules, conducteurs et statistiques sans erreur', async ({ page, context }) => {
  await installer(context, null, [], compte(S, 'admin')); for (const p of ['vehicules', 'conducteurs', 'statistiques']) await ouvrir(page, '/pages/' + p + '.html'); expect(await page.evaluate(() => [FP.affectations.courante('X'), FP.condFicheDeVehicule({ id: 'X', chauffeur: '' }), FP.kmParConducteur()])).toEqual([null, null, []]);
});

// ───── 8 et 9 : vrai code de km-collect et edl-sign, fausse base ─────
const FAUX = `const S = () => globalThis.SRVS;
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
test.afterAll(() => { globalThis.fetch = vraiFetch; delete globalThis.Deno; delete globalThis.SRVS; });
const U = 'https://x.test/storage/v1/object/public/scans/societes/soc-s/', doc = (id, sens, date, meta = {}) => ({ id, vehicule_id: 'V-1', societe: S, type: 'etat-des-lieux', label: 'État des lieux — ' + sens + ' — ' + date, url: U + id + '.jpg', created_at: date + 'T08:00:00Z', meta });
const poser = (vehicle_assignments, documents = [], o = {}) => { globalThis.SRVS = { db: { app_settings: [{ id: S, data: {} }], vehicules: [V({ chauffeur: poser.chauffeur || "" })], km_qr: [{ token: 'q', vehicule_id: 'V-1', plaque: 'ZZ-903-ZZ', societe: S }], vehicle_assignments, documents, ...o } }; globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => [], text: async () => '', arrayBuffer: async () => new ArrayBuffer(4) }); };
const portail = async (f) => (await (await f(new Request('https://f.test/?q=q&full=1'))).json()).edl.map((e) => (e.url.match(/([\w-]+)\.(?:jpg|pdf)/) || [])[1]);

test('#8 nom de famille corrigé sur la fiche : ses anciens états des lieux restent dans son espace, ceux d\'une autre non', async ({ page, context }, info) => {
  const base = await installer(context, { chauffeur: M }, [A(0, 'Bob AUTRE', '2026-01-01', '2026-03-01'), MEL()]); await ouvrir(page, '/pages/conducteurs.html?cond=melchior-test'); await clic(page, '#drawer-edit');
  await page.fill('#e-nom', 'NOUVEAU'); await page.evaluate(() => document.getElementById('edit-form').requestSubmit()); await expect.poll(() => periodes(base)[1][0]).toBe('Melchior NOUVEAU'); await expect.poll(() => vehicule(base)[0]).toBe('Melchior NOUVEAU');
  const f = await charger(info, 'km-collect'), e = await charger(info, 'edl-sign'), per = (debut) => ({ periode: { conducteurKey: 'melchiortest', debut } });
  const docs = [doc('pdf', 'remise', '2026-03-01', { nom: M }), doc('depot', 'restitution', '2026-05-01', per('2026-03-01')), doc('bob', 'restitution', '2026-03-01', { nom: 'Bob AUTRE' }), doc('autre', 'remise', '2026-04-01', { nom: 'Melchior AUTRE' }), doc('vieux', 'remise', '2026-01-01', per('2025-01-01'))];
  poser(base.table('vehicle_assignments'), docs); expect(await portail(f)).toEqual(['pdf', 'depot']);
  // Lien de signature envoyé avant la correction du nom, signé après.
  poser(base.table('vehicle_assignments'), [], { edl_signatures: [{ token: 'd', vehicule_id: 'V-1', societe: S, plaque: 'P', employe: M, sens: 'remise', date: '2026-03-01', pdf_url: U + 'edl.pdf', statut: 'en_attente', signataires: [{ role: 'employe', email: 'e@exemple.test', nom: M }] }] });
  expect((await (await e(new Request('https://f.test/', { method: 'POST', body: JSON.stringify({ action: 'sign', t: 'd', who: 'employe', signature: 'data:image/png;base64,iVBORw0KGgo=' }) }))).json()).ok).toBe(true); expect(await portail(f)).toHaveLength(1);
});
test('#9 et #2 espace conducteur : période en double, ou restée ouverte à un autre', async ({}, info) => {
  const f = await charger(info, 'km-collect'), d = '2026-03-01', dep = (id, cle) => doc(id, 'remise', d, { periode: { conducteurKey: cle, debut: d } });
  for (const [cas, lignes, chauffeur, docs, attendu] of [
    ['période en double', [A(1, M, d, null), A(2, M, d, null)], M, [dep('depot', 'melchiortest'), doc('pdf', 'remise', d, { nom: M })], ['depot', 'pdf']],
    ['période en double, prénom seul', [A(1, 'Alex', d, null), A(2, 'Alex', d, null)], 'Alex', [dep('depot', 'alex')], ['depot']],
    ['deux vraies personnes de même prénom', [A(1, 'Alex', d, null, {}, { conducteurKey: 'alex-a' }), A(2, 'Alex', d, null, {}, { conducteurKey: 'alex-b' })], 'Alex', [dep('depot', 'alex')], []],
    ['vraie période et période en trop', [A(1, M, d, null), A(2, M, null, null, {}, CONF)], M, [dep('depot', 'melchiortest')], ['depot']],
    ['Melchior resté ouvert, véhicule à Isabeau', [A(1, I, d, null), A(2, M, null, null, {}, CONF)], I, [dep('isa', 'isabeauessai'), dep('mel', 'melchiortest')], ['isa']],
  ]) { poser.chauffeur = chauffeur; poser(lignes, docs); expect(await portail(f), cas).toEqual(attendu); }
  poser.chauffeur = '';
});
