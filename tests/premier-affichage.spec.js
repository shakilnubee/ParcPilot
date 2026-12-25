// PREMIER AFFICHAGE SANS AUCUNE DONNÉE EN MÉMOIRE (navigateur neuf, juste après la connexion). data.js est vide (aucune
// donnée de société dans un fichier public) : la page demandée passe par chargement.html, qui DIT qu'il lit, puis l'ouvre
// avec les vrais chiffres. Si la base ne répond pas, on le dit — jamais une flotte à zéro, jamais « ajoute ton premier véhicule ».
import { test, expect } from '@playwright/test';
import { flotteFictive } from './fixtures/flotte-fictive.js';
import { installerFausseBase } from './fixtures/fausse-base.js';

const REGLAGES = [{ id: 'PXP', data: { societe: { nom: 'PXP' }, rapportVu: true } }];   // premiers pas tous faits, une fois les données lues
const pleine = (o = {}) => ({ active: 'PXP', tables: { ...flotteFictive('PXP'), app_settings: REGLAGES }, ...o });
const pastille = (page) => page.locator('#fp-sync-badge'), titre = (page) => page.locator('#ch-titre');

test('aucune donnée de flotte n’est servie à un visiteur non connecté', async ({ request }) => {
  const r = await request.get('/assets/js/data.js');
  expect(r.ok()).toBeTruthy();
  const donnees = new Function('window', (await r.text()) + '; return window.FP_DATA;')({});
  expect(donnees).toEqual({ vehicules: [], amendes: [], factures: [], conducteurs: [] });
});

test('base lente : on dit quelle société s’ouvre, puis la page demandée arrive avec les vrais chiffres', async ({ page, context }) => {
  await installerFausseBase(context, pleine({ froid: true, delai: 700 }));
  await page.goto('/pages/vehicules.html?tab=vendus', { waitUntil: 'commit' }); await expect(titre(page)).toHaveText('Ouverture de PXP');
  await page.waitForURL(/vehicules\.html\?tab=vendus$/); await expect(page.locator('main')).toContainText('57 véhicules');           // 58 dont 1 vendu ; adresse complète gardée
  await expect(pastille(page)).not.toContainText('Chargement');
  // 2e visite : les données sont en mémoire → affichage immédiat, sans repasser par le chargement.
  const adresses = []; page.on('framenavigated', (f) => adresses.push(f.url()));
  await page.goto('/pages/vehicules.html'); expect(await page.evaluate(() => [FP_DATA.vehicules.length, FP._chargement || null])).toEqual([58, null]); expect(adresses.filter((u) => /chargement/.test(u))).toEqual([]);
});

for (const [nom, viewport] of [['ordinateur', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  test(`base injoignable (${nom}) : on le dit, on ne montre pas une flotte vide, et « Réessayer » marche`, async ({ page, context }) => {
    const base = await installerFausseBase(context, pleine({ froid: true, panne: true }));
    await page.setViewportSize(viewport); await page.goto('/dashboard.html'); await expect(titre(page)).toHaveText('Tes données n\'ont pas pu être lues');
    const boite = await page.locator('.ch').boundingBox(); expect(boite.x).toBeGreaterThanOrEqual(0); expect(boite.x + boite.width).toBeLessThanOrEqual(viewport.width);
    base.panne(false); await page.click('#ch-retry'); await expect(page.locator('#kpi-vehicules')).toHaveText('57', { timeout: 15000 }); await expect(page.locator('#onboarding')).toBeHidden();
  });
}

test('mémoire du navigateur trop pleine pour garder les données : la page s’ouvre quand même et dit si la base ne répond pas', async ({ page, context }) => {
  const base = await installerFausseBase(context, pleine({ froid: true, panne: true }));
  await page.addInitScript(() => { try { sessionStorage.setItem('fp_sans_cache', 'uid-test|PXP'); } catch (e) {} });
  await page.goto('/dashboard.html'); await expect(pastille(page)).toContainText('Données non chargées'); await expect(page.locator('#onboarding')).toBeHidden();
  base.panne(false); await pastille(page).dispatchEvent('click'); await expect(page.locator('#kpi-vehicules')).toHaveText('57', { timeout: 15000 }); await expect(pastille(page)).not.toContainText('Données non chargées');
});

test('base injoignable : aucun traitement automatique ne se marque « fait » ni n’enregistre', async ({ page, context }) => {
  const base = await installerFausseBase(context, pleine({ panne: true }));          // données en mémoire, base muette
  await page.goto('/pages/vehicules.html'); await page.waitForFunction(() => window.FP && document.readyState === 'complete'); await page.waitForTimeout(2500);      // les reprises partent 1,2 s et 1,6 s après
  expect(await page.evaluate(() => { const r = FP.settings.get(); return { revisions: !!r.revisionFix1, km: !!r.revisionKmRefInit, enFile: FP.persist._loadQ().length }; })).toEqual({ revisions: false, km: false, enFile: 0 });
  // La base revient : les reprises se font, une seule fois, à partir des vraies données.
  base.panne(false); await page.reload(); await expect.poll(() => (base.reglages('PXP') || {}).revisionKmRefInit, { timeout: 15000 }).toBeTruthy();
  expect(Object.keys(base.reglages('PXP').revisionKmRef || {}).length, 'km de référence posés').toBeGreaterThan(0);
});

test('société vraiment vide : ni message d’erreur, ni chargement sans fin', async ({ page, context }) => {
  await installerFausseBase(context, { active: 'SOC-NEUVE', froid: true }); await page.goto('/dashboard.html'); await page.waitForURL(/dashboard\.html$/); await page.waitForFunction(() => window.FP && FP.depart); await page.waitForTimeout(900);
  expect(await page.evaluate(() => FP._chargement || null)).toBeNull();
  await expect(pastille(page)).not.toContainText('Données non chargées'); await expect(pastille(page)).not.toContainText('Chargement');
});
