// FACTURATION des clients de Parc Pilot (réservée au propriétaire). Ses clients = les sociétés, sans la première ; un prix
// ou un paiement saisi ici n'écrase jamais ce qu'un autre appareil vient d'enregistrer, et une panne ne fait rien perdre.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';
import { flotteFictive } from './fixtures/flotte-fictive.js';

test.use({ timezoneId: 'Europe/Paris' });   // les mois sont ceux d'ici (un décalage d'une heure faisait disparaître le mois en cours)
const n = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' })), mois = (i) => { const d = new Date(n.getFullYear(), n.getMonth() - i, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const FACT = () => ({ 'SOC-B': { prix: 100, actif: true, pay: { [mois(1)]: true } }, 'SOC-C': { prix: 200, siren: '999', pay: { [mois(0)]: true } } });
const soc = (nom) => ({ id: nom, data: { societe: { nom } } });
const PROPRIETAIRE = readFileSync('assets/js/app.js', 'utf8').match(/JIS_OWNERS = \['([^']+)'/)[1];
const serveur = (nom, c) => (nom !== 'manage-users' ? null : c.action === 'list' ? { data: { users: [{ id: 'u1', email: 'seul@exemple.test', acces: 'admin', societe: 'SOC-B', societes: ['SOC-B'] }] }, error: null } : { data: { ok: true }, error: null });
let erreurs;
async function ouvrir(page, tables = {}, o = {}) {
  erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message));
  const base = await installerFausseBase(page.context(), { active: 'PXP', serveur, local: { fp_email: PROPRIETAIRE }, utilisateur: { id: 'uid-test', email: PROPRIETAIRE }, ...o,
    tables: { ...flotteFictive('PXP'), app_settings: [soc('PXP'), soc('SOC-B'), soc('SOC-C'), { id: 'jis_billing', data: FACT() }], jis_private_settings: null, ...tables } });
  await page.goto('/pages/facturation.html'); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); await page.waitForTimeout(500); return base;
}
const ligne = (base, id = 'jis_billing', t = 'app_settings') => (base.table(t).find((x) => x.id === id) || {}).data;
test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

test('clients, montants et mois affichés ; une saisie ne touche que sa case', async ({ page }) => {
  const base = await ouvrir(page), liste = page.locator('#fa-tbody');
  await expect(liste).toContainText('SOC-B'); await expect(liste).toContainText('SOC-C'); await expect(liste).not.toContainText('PXP'); await expect(page.locator('#kpi-mrr')).toContainText('300');
  expect(await page.locator('#fa-pay-body .fa-payh').evaluateAll((l) => l.slice(0, 6).map((x) => x.dataset.m))).toEqual([5, 4, 3, 2, 1, 0].map(mois));
  await expect(page.locator('#kpi-enc')).toContainText('200'); await expect(page.locator('#kpi-enc-delta')).toContainText('1 impayé');
  base.ailleurs('jis_billing', (d) => { d['SOC-C'].prix = 250; });                                     // un autre appareil vient de changer SOC-C
  const champ = page.locator('.fa-prix[data-soc="SOC-B"]'); await champ.fill(''); await champ.pressSequentially('155,50', { delay: 30 });
  await expect.poll(() => ligne(base)['SOC-B'].prix).toBe(155.5); expect(ligne(base)['SOC-C']).toMatchObject({ prix: 250, siren: '999' }); expect(ligne(base)['SOC-B'].pay[mois(1)]).toBe(true);
  expect(base.journal().filter((x) => x.op === 'ecriture' && x.cible === 'jis_billing'), 'une seule écriture pour six touches').toHaveLength(1);
  await page.uncheck('.fa-paye[data-soc="SOC-C"]'); await expect.poll(() => ligne(base)['SOC-C'].pay[mois(0)]).toBe(false); await expect(page.locator('#kpi-enc-delta')).toContainText('2 impayés');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('jis_billing_attente'))).toBeNull();
});

test('base coupée : dit, rien d\'écrasé, et la saisie part à la réouverture', async ({ page }) => {
  const base = await ouvrir(page); base.panne(true); await page.fill('.fa-prix[data-soc="SOC-B"]', '180'); await expect(page.locator('body')).toContainText('échec d\'enregistrement');
  base.panne(false); expect(ligne(base)).toEqual(FACT()); await page.reload();
  await expect.poll(() => ligne(base)['SOC-B'].prix, { timeout: 10000 }).toBe(180); expect(ligne(base)['SOC-C'].prix).toBe(200);
});

test('table privée créée plus tard, encore vide : tout est repris de l\'ancienne ligne, qui reste intacte', async ({ page }) => {
  const base = await ouvrir(page, { jis_private_settings: [] }); await expect(page.locator('#kpi-mrr')).toContainText('300'); await page.fill('.fa-prix[data-soc="SOC-C"]', '210');
  await expect.poll(() => ((ligne(base, 'billing', 'jis_private_settings') || {})['SOC-C'] || {}).prix).toBe(210); expect(ligne(base, 'billing', 'jis_private_settings')['SOC-B'].prix).toBe(100); expect(ligne(base)).toEqual(FACT());
});

test('supprimer un client : compte retiré, société archivée, historique gardé, PXP intacte', async ({ page }) => {
  const base = await ouvrir(page, {}, { active: 'SOC-C' }), avant = base.reglages('PXP');
  await page.click('.fa-del[data-soc="SOC-B"]'); await expect(page.locator('.fp-dlg-backdrop').last()).toContainText('1 compte(s) supprimé'); await page.locator('.fp-dlg-ok').last().click();
  await expect(page.locator('#fa-tbody')).not.toContainText('SOC-B'); expect(base.journal().filter((x) => x.op === 'serveur' && x.corps.action === 'delete')).toHaveLength(1);
  expect(base.reglages('SOC-B').archivee).toBeTruthy(); expect(base.reglages('PXP')).toEqual(avant); expect(ligne(base)['SOC-B'].pay[mois(1)]).toBe(true);
});

test('un compte client n\'y voit rien, et rien n\'est demandé au serveur', async ({ page }) => {
  const base = await ouvrir(page, {}, { profil: compte('SOC-B', 'admin') }); await expect(page.locator('#fa-locked')).toBeVisible(); await expect(page.locator('#fa-app')).toBeHidden();
  expect(await page.content()).not.toContain('SOC-C'); expect(base.journal().filter((x) => /jis_/.test(x.cible || '') || x.table === 'jis_private_settings')).toEqual([]);
});

test.describe('téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('facture numérotée, puis e-mail pré-rempli, sans rien garder sur l\'appareil', async ({ page }) => {
    await ouvrir(page, { jis_private_settings: [{ id: 'billing', data: FACT() }] }); expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('.fa-send[data-soc="SOC-C"]')]); expect(d.suggestedFilename()).toContain('facture-' + n.getFullYear() + '-0001-SOC-C');
    await page.waitForURL(/onboarding/); await expect(page.locator('body')).toContainText('facture pré-rempli — SOC-C'); expect(await page.evaluate(() => localStorage.getItem('pp_facture_to_mail') || sessionStorage.getItem('pp_facture_to_mail'))).toBeNull();
  });
});
