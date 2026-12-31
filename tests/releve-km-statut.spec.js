// « Contrôle → Relevé KM » : un km saisi n'importe où (fiche, lot) rend le véhicule « à jour », comme dans Suivi, Relances et la relance automatique.
// Sinon l'écran proposait de redemander son km à un conducteur qui venait de le donner. Noms et plaques inventés, sans réseau.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const S = 'SOC-K', jour = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), fr = (n) => jour(n).split('-').reverse().join('/');
const V = (n, prenom) => ({ id: 'V-' + n, immat: 'ZZ-90' + n + '-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 5000, chauffeur: prenom + ' TEST', groupes: ['non-classe'], societe: S });
const C = (prenom) => ({ key: prenom.toLowerCase() + '-test', name: prenom + ' TEST', prenom, nom: 'TEST', email: prenom.toLowerCase() + '@exemple.test', societe: S });
const ouvrir = async (page, context, role, chemin) => {
  const erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message));
  await installerFausseBase(context, { profil: compte(S, role), active: S, tables: { vehicules: [V(1, 'Melchior'), V(2, 'Isabeau')], conducteurs: [C('Melchior'), C('Isabeau')], km_requests: [], app_settings: [{ id: S, data: { societe: { nom: S }, kmMajDates: { 'ZZ-901-ZZ': jour(-2), 'ZZ-902-ZZ': jour(-200) } } }] } });
  await page.goto(chemin); return erreurs;
};
const ligne = (page, id) => page.locator('.rk-item[data-rk-veh="' + id + '"]');

for (const role of ['admin', 'gestionnaire']) test('km saisi sur la fiche : à jour, daté, et plus de demande proposée (' + role + ')', async ({ page, context }) => {
  const erreurs = await ouvrir(page, context, role, '/pages/controle.html?tab=relevekm');
  await expect(ligne(page, 'V-1').locator('.rk-pill')).toHaveText('À jour', { timeout: 15000 }); await expect(ligne(page, 'V-1').locator('.rk-last')).toContainText(fr(-2)); await expect(ligne(page, 'V-1').locator('.rk-last')).toContainText('il y a 2 j · saisi dans Parc Pilot'); await expect(ligne(page, 'V-1').locator('[data-rk-ask]')).toHaveCount(0);
  await expect(ligne(page, 'V-2').locator('.rk-pill')).toHaveText('À relancer'); await expect(ligne(page, 'V-2').locator('[data-rk-ask]')).toHaveCount(1); expect(erreurs).toEqual([]);
});
test('ancien lien vers « Suivi & alertes → Relevé KM » : ouvre l\'écran de Contrôle, et les autres onglets marchent', async ({ page, context }) => {
  const erreurs = await ouvrir(page, context, 'admin', '/pages/notifications.html?tab=relevekm'); await page.waitForURL(/controle\.html\?tab=relevekm/); await expect(ligne(page, 'V-1')).toBeVisible({ timeout: 15000 });
  await page.goto('/pages/notifications.html'); await page.waitForFunction(() => window.FP && FP.depart && FP.baseLue());
  for (const o of ['alertes', 'anomalies', 'avenir', 'relances', 'echeances', 'complet', 'suivi', 'decisions']) { await page.locator('#tab-' + o).click(); await expect(page.locator('#tab-' + o)).toHaveClass(/active/); await expect(page).toHaveURL(new RegExp('tab=' + o)); }
  expect(erreurs).toEqual([]);
});
