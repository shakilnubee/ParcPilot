// PRESTATAIRES carte carburant / badge de péage — le catalogue est commun, mais chaque société n'affiche que ceux qu'elle a
// activés ou dont elle a déjà des données. Une société neuve n'en a aucun : ni menu, ni tableau, ni fiche, ni liste.
import { test, expect } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';
import { flotteFictive } from './fixtures/flotte-fictive.js';

const NOMS = /total ?energies|total fleet|\bulys\b|\bsanef\b|\bdkv\b/i;
const cond = (soc) => [{ key: 'alpha-test', name: 'Alpha TEST', prenom: 'Alpha', nom: 'TEST', manuel: true, masque: false, societe: soc }];
const attendre = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 });
const menu = (page) => page.evaluate(() => [...document.querySelectorAll('.fp-subnav[data-for="controle.html"] .fp-subnav-item')].map((a) => a.textContent.trim()));
const ouvrir = async (page, chemin) => { await page.goto(chemin); await attendre(page); };
const neuve = (context, acces = 'admin', o = {}) => installerFausseBase(context, { profil: compte('SOC-C', acces), tables: { app_settings: [{ id: 'SOC-C', data: { societe: { nom: 'SOC-C' } } }], conducteurs: cond('SOC-C') }, ...o });
let erreurs;
test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); });
test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

test('société neuve : aucun prestataire dans le menu, et leurs noms n\'apparaissent sur aucune page', async ({ context }) => {
  test.setTimeout(120000);
  await neuve(context);
  const pages = ['/dashboard.html'].concat(readdirSync('pages').filter((f) => /\.html$/.test(f) && !/^(manuel|guide|aide)\.html$/.test(f)).map((f) => '/pages/' + f));   // le mode d'emploi, lui, les explique
  const vus = [];
  await Promise.all([0, 1, 2, 3].map(async (n) => {
    const page = await context.newPage();
    for (const chemin of pages.filter((_, i) => i % 4 === n)) {
      await page.goto(chemin); await attendre(page).catch(() => {}); await page.waitForTimeout(400);
      const texte = await page.evaluate(() => document.body.innerText); const m = texte.match(new RegExp('.{0,30}(?:' + NOMS.source + ').{0,30}', 'i'));
      if (m) vus.push(chemin + ' : ' + m[0].replace(/\s+/g, ' '));
      const barre = await menu(page); if (barre.length) expect(barre, chemin).toEqual(['Contrôle', 'Cartes & badges', 'Relevé KM']);
    }
  }));
  expect(vus).toEqual([]);
});

test('activer un prestataire du catalogue : menu, tableau et fiche suivent, et c\'est gardé pour cette société seulement', async ({ page, context }) => {
  const base = await neuve(context); await ouvrir(page, '/pages/controle.html?tab=cartes');
  await expect(page.locator('#cb-presta-manage')).toContainText('Aucune carte carburant ni badge de péage'); await expect(page.locator('#cb-search')).toBeHidden();
  await page.click('[data-presta-add]'); const f = page.locator('#fp-presta-ov'); await expect(f).toBeVisible();
  await expect(f.locator('[data-np]')).toHaveCount(4); await expect(f, 'fenêtre entièrement apparue').toHaveCSS('opacity', '1'); await page.keyboard.press('Escape'); await expect(f).toHaveCount(0);
  await page.click('[data-presta-add]'); await f.locator('[data-np="total"]').click();
  await expect(page.locator('#pane-total')).toBeVisible(); expect(await menu(page)).toEqual(['Total Fleet', 'Contrôle', 'Cartes & badges', 'Relevé KM']);
  await page.waitForFunction(() => !FP.persist.stuckCount || !FP.persist.stuckCount()); await expect.poll(() => (base.reglages('SOC-C').prestatairesNatifs || {}).total).toBe('actif');
  await ouvrir(page, '/pages/controle.html?tab=cartes'); await expect(page.locator('#cb-body')).toContainText('Carte TotalEnergies'); await expect(page.locator('#cb-body')).not.toContainText('Ulys');
  await ouvrir(page, '/pages/conducteurs.html?cond=alpha-test'); await expect(page.locator('#drawer-body')).toContainText('Carte carburant TotalEnergies'); await expect(page.locator('#drawer-body')).not.toContainText('Ulys');
});

test('créer, renommer, désactiver, réactiver et supprimer un prestataire à soi', async ({ page, context }) => {
  const base = await neuve(context); await ouvrir(page, '/pages/controle.html?tab=cartes');
  const perso = () => base.reglages('SOC-C').prestatairesPerso || [], ligne = page.locator('.cb-pr'), dire = async (t) => { await page.fill('.fp-dlg-input', t); await page.keyboard.press('Enter'); };
  await page.click('[data-presta-add]'); await page.click('#fp-np-ok'); await expect(page.locator('#fp-np-err')).toContainText('Donne le nom');
  await page.fill('#fp-np-nom', 'Péage Express'); await page.check('[name="fp-np-type"][value="peage"]'); await page.press('#fp-np-nom', 'Enter');
  await expect.poll(perso).toEqual([{ id: 'p_peageexpress', nom: 'Péage Express', type: 'peage', statut: 'actif' }]); expect(await menu(page)).toEqual(['Péage Express', 'Contrôle', 'Cartes & badges', 'Relevé KM']);
  await page.evaluate(() => switchTab('cartes', true)); await expect(ligne).toContainText('Péage Express');
  await ligne.locator('[data-presta-nom]').click(); await dire('Badges Nord'); await expect(ligne).toContainText('Badges Nord'); await expect.poll(() => perso()[0].alias).toEqual(['Péage Express']);
  expect(await page.evaluate(() => (FP.prestataireParFournisseur('PEAGE EXPRESS SAS') || {}).id), 'factures à l\'ancien nom reconnues').toBe('p_peageexpress');
  await ligne.locator('[data-presta-off]').click(); await expect(ligne).toContainText('Désactivé'); expect(await menu(page)).toEqual(['Contrôle', 'Cartes & badges', 'Relevé KM']); await expect(page.locator('#cb-search')).toBeHidden();
  await ligne.locator('[data-presta-on]').click(); await expect(ligne).toContainText('Actif'); expect(await menu(page)).toContain('Badges Nord');
  await ligne.locator('[data-rm-presta]').click(); await page.locator('.fp-dlg-btn').last().click(); await expect(page.locator('#cb-presta-manage')).toContainText('Aucune carte carburant'); await expect.poll(perso).toEqual([]);
});

test('société qui a déjà des données : ses prestataires sont affichés sans rien régler, et s\'archivent sans rien perdre', async ({ page, context }) => {
  const f = flotteFictive('PXP'); f.factures.push({ ...f.factures[0], id: 'T1', fournisseur: 'TotalEnergies Marketing', type: 'carburant', source: null, societe: 'PXP' }, { ...f.factures[0], id: 'S1', fournisseur: 'Sanef', type: 'peage', source: 'sanef', societe: 'PXP' });
  const base = await installerFausseBase(context, { profil: compte('PXP', 'admin'), tables: { ...f, app_settings: [{ id: 'PXP', data: { societe: { nom: 'PXP' }, condBadgeUlys: { 'alpha-test01': '12345678' }, prestatairesPerso: [{ id: 'p_dkv', nom: 'DKV', type: 'carburant' }] } }] } });
  await ouvrir(page, '/pages/controle.html?tab=cartes'); expect(await menu(page)).toEqual(['Total Fleet', 'Ulys', 'Sanef', 'DKV', 'Contrôle', 'Cartes & badges', 'Relevé KM']);
  expect(base.reglages('PXP').prestatairesNatifs, 'rien n\'est enregistré tout seul').toBeUndefined();
  const total = page.locator('.cb-pr', { hasText: 'TotalEnergies' }); await expect(total.locator('[data-rm-presta]')).toHaveCount(0); await expect(total.locator('[data-presta-off]')).toHaveText('Archiver');
  const factures = await page.evaluate(() => FP_DATA.factures.length); await total.locator('[data-presta-off]').click(); await expect(total).toContainText('Archivé');
  expect(await menu(page)).toEqual(['Ulys', 'Sanef', 'DKV', 'Contrôle', 'Cartes & badges', 'Relevé KM']); expect(await page.evaluate(() => FP_DATA.factures.length)).toBe(factures);
  await ouvrir(page, '/pages/controle.html?tab=total'); await expect(page.locator('#pane-total')).toBeHidden(); await expect(page.locator('#pane-cartes')).toBeVisible();   // ancien lien : on retombe sur le dernier onglet consulté, pas sur une page vide
});

test('un gestionnaire voit les prestataires de sa société, sans pouvoir les changer', async ({ page, context }) => {
  const base = await neuve(context, 'gestionnaire', { tables: { app_settings: [{ id: 'SOC-C', data: { societe: { nom: 'SOC-C' }, prestatairesNatifs: { ulys: 'actif' } } }], conducteurs: cond('SOC-C') } });
  await ouvrir(page, '/pages/controle.html?tab=cartes'); await expect(page.locator('.cb-pr')).toContainText('Ulys'); await expect(page.locator('.cb-pr button')).toHaveCount(0); await expect(page.locator('[data-presta-add]')).toHaveCount(0);
  expect(base.reglages('SOC-C').prestatairesNatifs).toEqual({ ulys: 'actif' });
});

test('fenêtre d\'ajout et panneau : rien ne dépasse sur un téléphone, en clair comme en sombre', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await neuve(context); await ouvrir(page, '/pages/controle.html?tab=cartes');
  for (const sombre of [false, true]) {
    await page.evaluate((s) => document.body.classList.toggle('fp-dark', s), sombre); await page.click('[data-presta-add]');
    expect(await page.evaluate(() => [...document.querySelectorAll('#fp-presta-ov *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length)).toBe(0); await page.click('#fp-np-cancel');
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
