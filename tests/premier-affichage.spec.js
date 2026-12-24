// PREMIER AFFICHAGE SANS AUCUNE DONNÉE EN MÉMOIRE (navigateur neuf, juste après la connexion).
// Depuis que data.js est vide (aucune donnée de société dans un fichier public), la page part de zéro : elle doit
// DIRE qu'elle charge, puis afficher les vrais chiffres ; et si la base ne répond pas, ne JAMAIS laisser croire à
// une flotte vide (« ajoutez votre premier véhicule »).
import { test, expect } from '@playwright/test';
import { flotteFictive } from './fixtures/flotte-fictive.js';
import { installerFausseBase } from './fixtures/fausse-base.js';

const REGLAGES = [{ id: 'PXP', data: { societe: { nom: 'PXP' }, societes: ['PXP'], onboardingDone: true } }];
const pastille = (page) => page.locator('#fp-sync-badge');

test('aucune donnée de flotte n’est servie à un visiteur non connecté', async ({ request }) => {
  const r = await request.get('/assets/js/data.js');
  expect(r.ok()).toBeTruthy();
  const donnees = new Function('window', (await r.text()) + '; return window.FP_DATA;')({});
  expect(donnees).toEqual({ vehicules: [], amendes: [], factures: [], conducteurs: [] });
});

test('base lente : « Chargement de tes données… », puis les vrais chiffres', async ({ page, context }) => {
  await installerFausseBase(context, { active: 'PXP', delai: 900, tables: { ...flotteFictive('PXP'), app_settings: REGLAGES } });
  await page.goto('/pages/vehicules.html');
  await expect(pastille(page)).toContainText('Chargement de tes données');
  await expect.poll(() => page.evaluate(() => FP_DATA.vehicules.length), { timeout: 15000 }).toBe(58);
  await expect(page.locator('main')).toContainText('57 véhicules');           // 58 dont 1 vendu
  await expect(pastille(page)).not.toContainText('Chargement');
  // 2e visite : les données sont en mémoire → affichage immédiat, plus de message de chargement.
  await page.goto('/pages/vehicules.html');
  expect(await page.evaluate(() => ({ n: FP_DATA.vehicules.length, depuisLeCache: !!window.__fpSeeded, message: FP._chargement || null }))).toEqual({ n: 58, depuisLeCache: true, message: null });
  await expect(page.locator('main')).toContainText('57 véhicules');
});

for (const [nom, viewport] of [['ordinateur', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  test(`base injoignable (${nom}) : on le dit, on ne propose pas d’ajouter un premier véhicule, et « réessayer » marche`, async ({ page, context }) => {
    const base = await installerFausseBase(context, { active: 'PXP', panne: true, tables: { ...flotteFictive('PXP'), app_settings: REGLAGES } });
    await page.setViewportSize(viewport);
    await page.goto('/dashboard.html');
    await expect(pastille(page)).toContainText('Données non chargées');
    await expect(page.locator('#onboarding')).toBeHidden();
    const boite = await pastille(page).boundingBox();
    expect(boite.x, 'message entièrement visible').toBeGreaterThanOrEqual(0);
    expect(boite.x + boite.width).toBeLessThanOrEqual(viewport.width);
    // La base répond de nouveau : un appui recharge la page et les vrais chiffres arrivent.
    await base.panne(page, false);
    await pastille(page).dispatchEvent('click');
    await expect(page.locator('#kpi-vehicules')).toHaveText('57', { timeout: 15000 });
    await expect(pastille(page)).not.toContainText('Données non chargées');
  });
}

test('base injoignable : aucun traitement automatique ne se marque « fait » ni n’enregistre', async ({ page, context }) => {
  const base = await installerFausseBase(context, { active: 'PXP', panne: true, tables: { ...flotteFictive('PXP'), app_settings: REGLAGES } });
  await page.goto('/pages/vehicules.html');
  await expect(pastille(page)).toContainText('Données non chargées');
  await page.waitForTimeout(2500);                                            // les reprises partent 1,2 s et 1,6 s après
  const s = await page.evaluate(() => { const r = FP.settings.get(); return { revisions: !!r.revisionFix1, km: !!r.revisionKmRefInit, enFile: FP.persist._loadQ().filter((q) => q.table === 'app_settings').length }; });
  expect(s).toEqual({ revisions: false, km: false, enFile: 0 });
  // La base revient : les reprises se font, une seule fois, à partir des vraies données.
  await base.panne(page, false);
  await page.reload();
  await expect.poll(async () => !!((await base.reglages(page, 'PXP')) || {}).revisionKmRefInit, { timeout: 15000 }).toBe(true);
  expect(Object.keys((await base.reglages(page, 'PXP')).revisionKmRef || {}).length, 'km de référence posés').toBeGreaterThan(0);
});

test('société vraiment vide : ni message d’erreur, ni chargement sans fin', async ({ page, context }) => {
  await installerFausseBase(context, { active: 'SOC-NEUVE', tables: { app_settings: [{ id: 'SOC-NEUVE', data: { societe: { nom: 'SOC-NEUVE' } } }] } });
  await page.goto('/dashboard.html');
  await page.evaluate(() => FP.dbReady);
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => FP._chargement || null)).toBeNull();
  await expect(pastille(page)).not.toContainText('Données non chargées');
  await expect(pastille(page)).not.toContainText('Chargement');
});
