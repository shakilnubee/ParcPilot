// TARIFS — le site est public : ce qui n'est pas affiché sur prix.html (logiciel seul, mise en service, suppléments) ne vit que dans la base.
// Barème, devis et contrat le lisent là ; sans réponse, ils le disent au lieu d'afficher 0 €. Montants inventés.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installerFausseBase } from './fixtures/fausse-base.js';

const PRIVE = { mes: 111, tauxHoraire: 12, appMin: 333, appVeh: 14, misePlace: 777, supplements: [{ key: 'opt0', label: 'Prestation inventée', prix: 99, unite: 'forfait' }] };
const ouvrir = async (page, context, url, lignes = [{ id: 'bareme', data: { refVeh: 65, minMensuel: 590, r1: 65, r2: 60, r3: 54, surDevisMin: 80, ...PRIVE } }], o = {}) => {
  const base = await installerFausseBase(context, { active: 'SOC-A', utilisateur: { id: 'uid-test', email: 'jis.nubee@gmail.com' }, tables: { app_settings: lignes }, ...o });
  await page.goto(url); await page.waitForFunction(() => window.PP_BAREME && PP_BAREME.etat() !== 'chargement', null, { timeout: 15000 }); return base;
};
const ligne = (base) => (base.table('app_settings').find((l) => l.id === 'bareme') || {}).data;
let erreurs;
test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); });
test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

test('fichiers publics : aucun tarif privé, aucune vraie proposition commerciale', () => {
  const b = readFileSync('assets/js/bareme.js', 'utf8'), defauts = b.slice(b.indexOf('var DEFAULTS'), b.indexOf('var PRIVES'));
  for (const k of ['mes', 'mesMin', 'tauxHoraire', 'appMin', 'appVeh', 'misePlace', 'prix:']) expect(defauts, k).not.toMatch(new RegExp('\\b' + k)); expect(defauts).toMatch(/supplements: \[\]/);
  expect(readFileSync('onboarding.html', 'utf8')).not.toMatch(/\d ?€ ?\/ ?mois|\d ?€, facturée/);
  for (const f of ['devis.html', 'contrat.html']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/(appMin|appVeh|misePlace|tauxHoraire|\bmes)\s*(:|\|\|)\s*[1-9]/);
});

test('Mon barème : les montants viennent de la base ; un champ vidé garde sa valeur ; l\'enregistrement est confirmé par la base', async ({ page, context }) => {
  const base = await ouvrir(page, context, '/bareme.html'); await expect(page.locator('#f-appmin')).toHaveValue('333'); await expect(page.locator('#sup-list .lbl')).toHaveValue('Prestation inventée'); await expect(page.locator('#pp-bareme-alerte')).toHaveCount(0);
  await page.fill('#f-appmin', '444'); await page.fill('#f-taux', ''); await page.click('#b-save'); await expect(page.locator('#b-status')).toContainText('Enregistré'); expect(ligne(base)).toMatchObject({ ...PRIVE, appMin: 444 });
  await page.fill('#f-r1', '1'); await page.click('#b-reset'); await expect(page.locator('#f-r1')).toHaveValue('65'); await expect(page.locator('#f-appmin')).toHaveValue('444'); expect(ligne(base).appMin).toBe(444);
  base.panne(true); await page.fill('#f-appmin', '555'); await page.click('#b-save'); await expect(page.locator('#b-status')).toContainText('non enregistré'); base.panne(false); expect(ligne(base).appMin).toBe(444);
});

test('barème illisible : dit à l\'écran, et rien ne peut l\'écraser', async ({ page, context }) => {
  const base = await ouvrir(page, context, '/bareme.html'); await page.evaluate(() => localStorage.removeItem('pp_bareme')); base.panne(true); await page.reload(); await page.waitForFunction(() => window.PP_BAREME && PP_BAREME.etat() === 'erreur');
  await expect(page.locator('#pp-bareme-alerte')).toContainText('n\'a pas pu être chargé'); base.panne(false); await page.click('#b-save'); await expect(page.locator('#b-status')).toContainText('recharge la page'); expect(ligne(base)).toMatchObject(PRIVE);
});

test('jamais enregistré : signalé, et la saisie crée le barème', async ({ page, context }) => {
  const base = await ouvrir(page, context, '/bareme.html', []); await expect(page.locator('#pp-bareme-alerte')).toContainText('pas encore enregistrés');
  for (const [id, v] of [['mes', 111], ['taux', 12], ['appmin', 333], ['appveh', 14], ['miseplace', 777]]) await page.fill('#f-' + id, String(v)); await page.click('#b-save'); await expect(page.locator('#b-status')).toContainText('Enregistré'); await expect(page.locator('#pp-bareme-alerte')).toHaveCount(0); expect(ligne(base)).toMatchObject({ appMin: 333, misePlace: 777 });
});

for (const [nom, url, mes] of [['devis', '/devis.html', '#f-mes-montant'], ['contrat', '/contrat.html', '#f-mes']]) test(`${nom} : formule « logiciel seul » avec les montants de la base ; sans eux, un avertissement`, async ({ page, context }) => {
  await ouvrir(page, context, url); const formule = () => page.evaluate(() => { const b = [...document.querySelectorAll('button[data-v], button[data-formule], button')].find((x) => /logiciel seul/i.test(x.textContent)); b.click(); });
  await expect(page.locator(mes)).toHaveValue('111'); await formule(); await expect(page.locator(mes)).toHaveValue('777'); expect(await page.evaluate(() => [PP_BAREME.tarifAppMensuel(10), PP_BAREME.tarifAppMensuel(30)])).toEqual([333, 420]); await expect(page.locator('body')).toContainText('333');
  const c = await context.browser().newContext({ baseURL: test.info().project.use.baseURL }), p = await c.newPage(); await ouvrir(p, c, url, []); await expect(p.locator('#pp-bareme-alerte')).toBeVisible();
  // Sans tarif, le document ne doit pas exister : il afficherait « 0 € » ou « mise en service offerte ».
  await expect(p.locator('#doc')).toBeHidden(); await expect(p.locator('#pp-doc-attente')).toContainText('tarifs manquent'); for (const q of ['#btn-dl', '.btn-print', '#btn-mail']) await expect(p.locator(q), q).toBeDisabled(); await c.close();
  await expect(page.locator('#doc')).toBeVisible(); await expect(page.locator('#btn-dl')).toBeEnabled(); await expect(page.locator('#doc')).toContainText('777');
  await page.setViewportSize({ width: 390, height: 844 }); expect(await page.evaluate(() => document.documentElement.scrollWidth), 'largeur sur téléphone').toBeLessThanOrEqual(390);
});

test('E-mails commerciaux : le modèle s\'ouvre rempli, avec des champs à compléter', async ({ page, context }) => {
  await installerFausseBase(context, { active: 'SOC-A', utilisateur: { id: 'uid-test', email: 'jis.nubee@gmail.com' }, tables: {} }); await page.goto('/onboarding.html');
  await expect.poll(() => page.locator('#mail-body').inputValue()).toMatch(/Bonjour \[Prénom\]/);
});
