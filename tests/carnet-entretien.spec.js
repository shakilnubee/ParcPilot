// Carnet d'entretien visible sur TOUTES les fiches (achetées ET louées), consigne 14/12/2026.
// Bug : le bloc disparaissait quand il n'y avait aucune facture d'entretien (véhicules en leasing dont
// l'entretien est inclus au loyer) → la fiche semblait ne pas avoir de carnet. Désormais : état vide
// « Aucun entretien enregistré », et les interventions enregistrées (même à 0 €) s'affichent.
// On SEED le cache local (données fictives) → aucune donnée de prod.
import { test, expect } from '@playwright/test';

const seed = () => {
  try {
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } }));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
    const vehicules = [
      { id: 'VA', immat: 'AA-100-AA', marque: 'Renault', modele: 'Clio', km: 50000, societe: 'PXP' },   // acheté, AVEC entretien
      { id: 'VL', immat: 'BB-200-BB', marque: 'Peugeot', modele: '208', km: 30000, societe: 'PXP' },     // loué, SANS facture d'entretien
    ];
    const factures = [
      { id: 'FE1', vehiculeImmat: 'AA100AA', date: '2026-11-01', type: 'entretien', description: 'Révision + vidange', fournisseur: 'EUROMASTER', km: 49000, montantTTC: 345, societe: 'PXP' },
      { id: 'FE2', vehiculeImmat: 'AA100AA', date: '2026-05-01', type: 'reparation', description: 'Réparation train avant', fournisseur: 'CWCF', km: 42000, montantTTC: 629, societe: 'PXP' },
      // intervention prise en charge par le loueur sur le véhicule LOUÉ (montant 0 à notre société) :
      { id: 'FE3', vehiculeImmat: 'BB200BB', date: '2026-10-10', type: 'entretien', description: 'Entretien pris en charge loueur', fournisseur: 'Ayvens', km: 28000, montantTTC: 0, societe: 'PXP' },
    ];
    const cache = { vehicules, factures, amendes: [{ id: 'AM1', societe: 'PXP' }], conducteurs: [{ id: 'C1', key: 'x', societe: 'PXP' }] };
    localStorage.setItem('fp_data_cache_v4_PXP', JSON.stringify(cache));
  } catch (e) {}
};

async function openFiche(page, vehId) {
  // Ouvre la fiche via la carte véhicule (délégation sur #veh-cartes/#veh-galerie, .veh-appcard[data-id]).
  await page.waitForFunction((id) => !!document.querySelector('.veh-appcard[data-id="' + id + '"]'), vehId, { timeout: 15000 });
  await page.click('.veh-appcard[data-id="' + vehId + '"]');
  await page.waitForFunction(() => /Carnet d'entretien/.test(document.body.innerText), { timeout: 10000 });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(seed);
  await page.goto('/pages/vehicules.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.FP && window.FP_DATA && Array.isArray(FP_DATA.vehicules) && FP_DATA.vehicules.length >= 2, { timeout: 15000 });
});

test('① véhicule avec historique → le carnet liste ses entretiens (date, km, montant)', async ({ page }) => {
  await openFiche(page, 'VA');
  const txt = await page.evaluate(() => document.body.innerText);
  expect(txt).toContain('Carnet d\'entretien');
  expect(txt).toContain('Révision + vidange');
  expect(txt).toContain('49 000 km');       // km de la facture (espace fine insécable de FP.num)
  expect(txt).not.toContain('Aucun entretien enregistré');
});

test('② véhicule loué SANS facture d\'entretien → « Aucun entretien enregistré » (le bloc reste visible)', async ({ page }) => {
  // On retire l'intervention du véhicule loué pour tester l'état VIDE.
  await page.evaluate(() => { try { FP_DATA.factures = FP_DATA.factures.filter(f => f.id !== 'FE3'); } catch (e) {} });
  await openFiche(page, 'VL');
  const txt = await page.evaluate(() => document.body.innerText);
  expect(txt).toContain('Carnet d\'entretien');
  expect(txt).toContain('Aucun entretien enregistré');
});

test('③ intervention prise en charge par le loueur (0 €) → elle APPARAÎT dans le carnet du véhicule loué', async ({ page }) => {
  await openFiche(page, 'VL');
  const txt = await page.evaluate(() => document.body.innerText);
  expect(txt).toContain('Entretien pris en charge loueur');
  expect(txt).not.toContain('Aucun entretien enregistré');
});
