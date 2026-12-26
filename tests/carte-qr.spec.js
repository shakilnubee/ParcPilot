// QR VÉHICULE (carte.html) — la fiche publique marche SANS connexion et SANS copie de la flotte dans un
// fichier public : la seule source est la base (un seul véhicule à la fois, celui du QR).
// Réponses de la base SIMULÉES, plaque inventée (la série « Z… » n'a jamais été attribuée).
import { test, expect } from '@playwright/test';

const PLAQUE = 'ZA-123-BC';
const VEHICULE = { immat: PLAQUE, marque: 'PEUGEOT', modele: '5008', categorie: 'SUV', carburant: 'Essence', km: 42000,
  prochain_ct: '2027-03-14', date_mise_en_circulation: '2021-05-02', statut: 'actif', version: 'Allure' };

// Simule les deux sources publiques : `rpc` et `vue` = lignes renvoyées, ou un code d'erreur HTTP.
async function base(page, { rpc, vue }) {
  const appels = [];
  const repondre = (nom, etat) => (r) => {
    appels.push(nom);
    const v = typeof etat === 'function' ? etat() : etat;
    return typeof v === 'number' ? r.fulfill({ status: v, contentType: 'application/json', body: '{}' })
      : r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(v) });
  };
  await page.route('**/rest/v1/rpc/vehicule_public_par_plaque*', repondre('rpc', rpc));
  await page.route('**/rest/v1/vehicules_public*', repondre('vue', vue));
  return appels;
}

test('le QR affiche la fiche du véhicule, sans charger aucun fichier de données', async ({ page }) => {
  const erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message));
  const fichiers = []; page.on('request', (r) => { if (/\/assets\/js\//.test(r.url())) fichiers.push(r.url()); });
  const appels = await base(page, { rpc: [VEHICULE], vue: [] });
  await page.goto('/carte.html?v=' + PLAQUE);
  await expect(page.locator('.plate .num')).toHaveText(PLAQUE);
  await expect(page.locator('#card')).toContainText('PEUGEOT 5008');
  await expect(page.locator('#card')).toContainText('14/03/2027');
  await expect(page.locator('#card')).toContainText('En service');
  expect(appels).toEqual(['rpc']);
  expect(fichiers, 'aucun fichier de données chargé').toEqual([]);
  expect(erreurs).toEqual([]);
});

test('plaque inconnue → « Véhicule introuvable » (même si la vue de repli est refusée)', async ({ page }) => {
  const appels = await base(page, { rpc: [], vue: 401 });
  await page.goto('/carte.html?v=ZZ-999-ZZ');
  await expect(page.locator('#card')).toContainText('Véhicule introuvable');
  await expect(page.locator('#retry')).toHaveCount(0);
  expect(appels).toEqual(['rpc', 'vue']);
});

test('la première source est en panne → repli sur la vue', async ({ page }) => {
  await base(page, { rpc: 500, vue: [VEHICULE] });
  await page.goto('/carte.html?v=' + PLAQUE);
  await expect(page.locator('.plate .num')).toHaveText(PLAQUE);
});

test('base injoignable → on le dit, et « Réessayer » recharge la fiche', async ({ page }) => {
  let panne = true;
  await base(page, { rpc: () => (panne ? 503 : [VEHICULE]), vue: () => (panne ? 503 : []) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/carte.html?v=' + PLAQUE);
  await expect(page.locator('#card')).toContainText('Fiche momentanément indisponible');
  await expect(page.locator('#card')).not.toContainText('introuvable');
  const boite = await page.locator('#retry').boundingBox();
  expect(boite.height, 'bouton assez grand au doigt').toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth)).toBeLessThanOrEqual(0);
  panne = false;
  await page.locator('#retry').click();
  await expect(page.locator('.plate .num')).toHaveText(PLAQUE);
});

test('QR sans plaque → « QR code invalide », sans interroger la base', async ({ page }) => {
  const appels = await base(page, { rpc: [VEHICULE], vue: [VEHICULE] });
  await page.goto('/carte.html');
  await expect(page.locator('#card')).toContainText('QR code invalide');
  expect(appels).toEqual([]);
});
