// AUDIT DU 31/12 — la réponse à un signalement va à celui qui l'a envoyé (conducteur du jour de l'envoi), jamais au nouveau conducteur ; dans le doute, rien ne part
// et le gestionnaire choisit. Vrais écrans, aucun e-mail envoyé. Données 100 % inventées.
import { test, expect } from '@playwright/test';
import { installerFausseBase } from './fixtures/fausse-base.js';

const S = 'SOC-Z', jour = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const C = (key, prenom, nom, o = {}) => ({ key, name: prenom, prenom, nom, tel: '', email: key + '@exemple.test', societe: S, ...o });
const CONDUCTEURS = [C('zoe-test', 'Zoé', 'TEST', { tel: '0600000001' }), C('paul-essai', 'Paul', 'ESSAI', { tel: '0600000002' })];
const P = (ordre, conducteur, debut, fin, extra = {}) => ({ id: ordre, societe: S, veh_id: 'V1', ordre, conducteur, debut, fin, extra, deleted_at: null });
const PASSATION = [P(1, 'Paul ESSAI', '2026-01-01', jour(-10)), P(2, 'Zoé TEST', jour(-9), null)];
const DECL = { id: 'D1', societe: S, vehicule_id: 'V1', plaque: 'ZZ-101-ZZ', type: 'probleme', description: 'Bruit au freinage', statut: 'nouveau', photos: [] };
async function ouvrir(page, context, { periodes = PASSATION, chauffeur = 'Zoé TEST', decl = {}, conducteurs = CONDUCTEURS, reglages = {}, url = '/pages/sinistres.html' } = {}) {
  const base = await installerFausseBase(context, { active: S, tables: { app_settings: [{ id: S, data: { societe: { nom: 'Transports Zed' }, condLangues: { 'paul-essai': 'en' }, profil: { nom: 'Transports Zed', mailExpediteur: 'contact@zed.test' }, ...reglages } }],
    vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Peugeot', modele: '208', chauffeur, statut: 'actif', km: 50000, societe: S }], conducteurs, vehicle_assignments: periodes, declarations_conducteur: [{ ...DECL, ...decl }] } });
  await page.goto(url); await page.waitForFunction(() => window.FP && FP.depart && FP.msg && FP.baseLue() && !window.__fpChargement, null, { timeout: 20000 });
  await page.evaluate(() => { Object.assign(window, { PARTIS: [], TOASTS: [], OUVERTS: [] }); FP.sendEmail = async (m) => { PARTIS.push(JSON.parse(JSON.stringify(m))); }; FP.toast = (t) => { TOASTS.push(String(t)); }; FP.msg.open = (o) => { OUVERTS.push(JSON.parse(JSON.stringify(o))); }; });
  return base;
}
const a = (n, h = '10:00:00Z') => jour(n) + 'T' + h, vu = (page) => page.evaluate(() => ({ partis: PARTIS, toasts: TOASTS.join(' | '), ouverts: OUVERTS }));
const boite = '.fp-dlg-card', carte = '[data-decl="D1"]';
async function repondre(page) {   // → le texte affiché avant d'écrire
  await page.locator('[data-decl-reply="D1"]').waitFor({ state: 'attached' }); await page.evaluate(() => document.querySelector('[data-decl-reply="D1"]').click());
  await page.locator(boite + ' textarea').fill('Garage prévu mardi.'); const t = await page.locator(boite).innerText(); await page.locator(boite + ' .fp-dlg-ok').click(); return t;
}
const ecrire = (page) => page.evaluate(() => document.querySelector('[data-decl="D1"] [data-msg-open]').click());

test('conducteur inchangé : la réponse part à lui, comme avant', async ({ page, context }) => {
  const base = await ouvrir(page, context, { decl: { created_at: a(-2) } }); expect(await repondre(page)).toContain('Mes signalements');
  await expect.poll(async () => (await vu(page)).toasts).toContain('Réponse envoyée au conducteur'); const { partis } = await vu(page);
  expect(partis.map((m) => m.to)).toEqual(['zoe-test@exemple.test']); expect(partis[0].subject).toContain('Réponse à ton signalement'); expect(partis[0].html).toContain('Garage prévu mardi.');
  expect(base.table('declarations_conducteur')[0].reponse).toBe('Garage prévu mardi.'); await expect(page.locator(carte)).toContainText('Zoé TEST');
  await ecrire(page); await expect.poll(async () => (await vu(page)).ouverts.length).toBe(1); expect((await vu(page)).ouverts[0]).toMatchObject({ phone: '0600000001', email: 'zoe-test@exemple.test', nom: 'Zoé', lang: 'fr' });
});

test('véhicule passé à un autre : la réponse part à l\'ancien conducteur, dans sa langue, et rien au nouveau', async ({ page, context }) => {
  await ouvrir(page, context, { decl: { created_at: a(-20) } }); expect(await repondre(page)).toContain('Paul ESSAI');
  await expect.poll(async () => (await vu(page)).toasts).toContain('Paul ESSAI'); const { partis } = await vu(page);
  expect(partis.map((m) => m.to)).toEqual(['paul-essai@exemple.test']); expect(partis[0].subject).toContain('Reply to your report'); expect(partis[0].html).not.toMatch(/Zoé|TEST/);
  await expect(page.locator(carte)).toContainText('Paul ESSAI'); await expect(page.locator(carte)).not.toContainText('Zoé');
  await ecrire(page); await expect.poll(async () => (await vu(page)).ouverts.length).toBe(1); const o = (await vu(page)).ouverts[0]; expect(o).toMatchObject({ phone: '0600000002', email: 'paul-essai@exemple.test', nom: 'Paul', lang: 'en' }); expect(o.text).toMatch(/^Hello Paul,/);
});
test('l\'ancien conducteur n\'a pas d\'e-mail : rien ne part, et c\'est dit', async ({ page, context }) => {
  await ouvrir(page, context, { decl: { created_at: a(-20) }, conducteurs: [CONDUCTEURS[0], { ...CONDUCTEURS[1], email: '' }] }); await repondre(page);
  await expect.poll(async () => (await vu(page)).toasts).toContain('pas envoyée : aucune adresse e-mail connue pour Paul ESSAI'); expect((await vu(page)).partis).toEqual([]);
});

// ───── Doute : rien ne part tout seul, la raison est dite, le gestionnaire choisit ─────
const ALEX = [C('alex-un', 'Alex', 'UN'), C('alex-deux', 'Alex', 'DEUX'), ...CONDUCTEURS], MEMES = [C('alex-1', 'Alex', 'PAREIL'), C('alex-2', 'Alex', 'PAREIL'), ...CONDUCTEURS];
for (const [cas, o, raison] of [
  ['passé d\'une main à l\'autre le même jour', { periodes: [P(1, 'Paul ESSAI', '2026-01-01', jour(-10)), P(2, 'Zoé TEST', jour(-10), null)], decl: { created_at: a(-10) } }, 'a changé de conducteur ce jour-là'],
  ['homonymes : la période ne porte qu\'un prénom partagé', { periodes: [P(1, 'Alex', '2026-01-01', null)], chauffeur: 'Alex', conducteurs: ALEX, decl: { created_at: a(-5) } }, 'plusieurs conducteurs portent le nom'],
  ['homonymes : mêmes prénom et nom, le même jour', { periodes: [P(1, 'Alex PAREIL', '2026-01-01', jour(-5), { conducteurKey: 'alex-1' }), P(2, 'Alex PAREIL', jour(-5), null, { conducteurKey: 'alex-2' })], chauffeur: 'Alex PAREIL', conducteurs: MEMES, decl: { created_at: a(-5) } }, 'deux conducteurs du même nom'],
  ['véhicule libre ce jour-là', { periodes: [P(1, 'Paul ESSAI', '2026-01-01', jour(-20)), P(2, 'Zoé TEST', jour(-3), null)], decl: { created_at: a(-10) } }, 'personne n\'avait ce véhicule'],
  ['véhicule au Dépôt', { periodes: [P(1, 'Paul ESSAI', '2026-01-01', jour(-20)), P(2, 'Dépôt', jour(-20), null)], chauffeur: 'Dépôt', decl: { created_at: a(-10) } }, 'libre ce jour-là'],
  ['aucun historique', { periodes: [], decl: { created_at: a(-10) } }, 'pas d\'historique'],
  ['départ à confirmer', { periodes: [P(1, 'Zoé TEST', null, null, { debutAConfirmer: true })], decl: { created_at: a(-10) } }, 'à confirmer'],
  ['faits datés d\'avant la passation', { decl: { created_at: a(-2), date_incident: jour(-30).split('-').reverse().join('/') + ' à 10:00' } }, 'les faits datent d\'avant'],
  ['véhicule mis au nom d\'un autre sans clore la période', { periodes: [P(1, 'Paul ESSAI', '2026-01-01', null)], decl: { created_at: a(-10) } }, 'historique dit encore Paul ESSAI'],
]) test('doute, ' + cas + ' : aucun envoi automatique, raison dite, destinataire au choix', async ({ page, context }) => {
  const base = await ouvrir(page, context, o); await expect(page.locator(carte)).toContainText('conducteur à vérifier');
  expect(await repondre(page)).toContain(raison); const choix = page.locator(boite + ' select'); await expect(choix).toHaveValue(''); await expect(page.locator(boite).last()).toContainText(raison); expect((await vu(page)).partis).toEqual([]);
  await page.locator(boite + ' .fp-dlg-cancel').last().click(); await expect.poll(async () => (await vu(page)).toasts).toContain('aucun e-mail envoyé'); expect((await vu(page)).partis).toEqual([]); expect(base.table('declarations_conducteur')[0].reponse).toBe('Garage prévu mardi.');
  await expect(page.locator(boite)).toHaveCount(0); await repondre(page); await choix.selectOption('paul-essai'); await page.locator(boite + ' .fp-dlg-ok').last().click();
  await expect.poll(async () => (await vu(page)).partis.map((m) => m.to)).toEqual(['paul-essai@exemple.test']); await expect(page.locator(boite)).toHaveCount(0);
  await ecrire(page); await choix.waitFor(); expect((await vu(page)).ouverts).toEqual([]); await choix.selectOption('zoe-test'); await page.locator(boite + ' .fp-dlg-ok').click();
  await expect.poll(async () => (await vu(page)).ouverts.length).toBe(1); expect((await vu(page)).ouverts[0]).toMatchObject({ email: 'zoe-test@exemple.test', nom: 'Zoé', lang: 'fr' }); expect((await vu(page)).ouverts[0].text).toMatch(/^Bonjour Zoé,/);
});

test('envoi à 23 h 30 UTC : c\'est déjà le lendemain à Paris, donc le conducteur du lendemain', async ({ page, context }) => {
  await ouvrir(page, context, { decl: { created_at: a(-10, '23:30:00Z') } }); expect(await page.evaluate((created_at) => FP.auteurSignalement({ plaque: 'ZZ-101-ZZ', created_at }), a(-10, '23:30:00Z'))).toMatchObject({ nom: 'Zoé TEST', doute: '' });
});

// ───── Rapport PDF et relevé km ─────
for (const [cas, le, attendu, absent] of [['véhicule passé à un autre', a(-20), 'Paul ESSAI', 'Zoé'], ['doute', a(-300, '10:00:00Z').replace(/^\d{4}/, '2025'), 'vérifier', 'Zoé'], ['conducteur inchangé', a(-2), 'Zoé TEST', 'Paul']]) test('rapport PDF, ' + cas + ' : le bon conducteur', async ({ page, context }) => {
  await ouvrir(page, context, { decl: { created_at: le } }); await page.locator('[data-decl-pdf="D1"]').waitFor({ state: 'attached' });
  await page.evaluate(async () => { await FP.ensureJsPDF(); window.ECRITS = []; const J = jspdf.jsPDF; jspdf.jsPDF = function (...x) { const d = new J(...x), t = d.text.bind(d); d.text = (s, ...r) => { ECRITS.push([].concat(s).join(' ')); return t(s, ...r); }; d.save = () => { window.FINI = true; }; return d; }; document.querySelector('[data-decl-pdf="D1"]').click(); });
  await page.waitForFunction(() => window.FINI, null, { timeout: 15000 }); const t = await page.evaluate(() => ECRITS.join(' | ')); expect(t).toContain(attendu); expect(t).not.toContain(absent);
});
for (const [cas, le, attendu] of [['véhicule passé à un autre', a(-20), { nom: 'Paul', email: 'paul-essai@exemple.test' }], ['conducteur inchangé', a(-2), { nom: 'Zoé', email: 'zoe-test@exemple.test' }], ['jour sans conducteur', '2025-03-03T10:00:00Z', null]]) test('relevé km reçu, ' + cas + ' : l\'accusé de réception va à celui qui l\'a envoyé', async ({ page, context }) => {
  await ouvrir(page, context, { decl: { type: 'km', created_at: le } }); await page.evaluate(() => { const d = document.createElement('div'); d.id = 'boite-km'; document.body.prepend(d); return FP.releveKmInbox.mount(d); });
  const b = page.locator('#boite-km [data-msg-open]'); await b.waitFor({ state: 'attached' }); await page.evaluate(() => document.querySelector('#boite-km [data-msg-open]').click());
  if (attendu) { await expect.poll(async () => (await vu(page)).ouverts.length).toBe(1); expect((await vu(page)).ouverts[0]).toMatchObject(attendu); }
  else { await expect(page.locator('#boite-km')).toContainText('conducteur à vérifier'); await expect(page.locator(boite)).toContainText('personne n\'avait ce véhicule'); expect((await vu(page)).ouverts).toEqual([]); }
});
