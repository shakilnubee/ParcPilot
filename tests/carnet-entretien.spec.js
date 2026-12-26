// Carnet d'entretien visible sur TOUTES les fiches (achetées ET louées), consigne 14/12/2026.
// Bug : le bloc disparaissait quand il n'y avait aucune facture d'entretien (véhicules en leasing dont
// l'entretien est inclus au loyer) → la fiche semblait ne pas avoir de carnet. Désormais : état vide
// « Aucun entretien enregistré », et les interventions enregistrées (même à 0 €) s'affichent.
// Données fictives (fausse base) → aucune donnée de prod.
import { test, expect } from '@playwright/test';
import { installerFausseBase } from './fixtures/fausse-base.js';

const TABLES = {
  vehicules: [
    { id: 'VA', immat: 'ZA-100-ZA', marque: 'Renault', modele: 'Clio', km: 50000 },   // acheté, AVEC entretien
    { id: 'VL', immat: 'ZB-200-ZB', marque: 'Peugeot', modele: '208', km: 30000 },     // loué, SANS facture d'entretien
  ],
  factures: [
    { id: 'FE1', vehiculeImmat: 'ZA100ZA', date: '2026-11-01', type: 'entretien', description: 'Révision + vidange', fournisseur: 'Garage A', km: 49000, montantTTC: 345 },
    { id: 'FE2', vehiculeImmat: 'ZA100ZA', date: '2026-05-01', type: 'reparation', description: 'Réparation train avant', fournisseur: 'Garage B', km: 42000, montantTTC: 629 },
    // intervention prise en charge par le loueur sur le véhicule LOUÉ (montant 0 à la société) :
    { id: 'FE3', vehiculeImmat: 'ZB200ZB', date: '2026-10-10', type: 'entretien', description: 'Entretien pris en charge loueur', fournisseur: 'Loueur A', km: 28000, montantTTC: 0 },
  ],
};

async function openFiche(page, vehId) {
  // Ouvre la fiche via la carte véhicule (délégation sur #veh-cartes/#veh-galerie, .veh-appcard[data-id]).
  await page.waitForFunction((id) => !!document.querySelector('.veh-appcard[data-id="' + id + '"]'), vehId, { timeout: 15000 });
  await page.click('.veh-appcard[data-id="' + vehId + '"]');
  await page.waitForFunction(() => /Carnet d'entretien/.test(document.body.innerText), { timeout: 10000 });
}

/** Ouvre Véhicules avec ces factures (toutes par défaut). */
async function ouvrir(page, factures = TABLES.factures) {
  await installerFausseBase(page.context(), { active: 'PXP', tables: { ...TABLES, factures } });
  await page.goto('/pages/vehicules.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.FP && window.FP_DATA && Array.isArray(FP_DATA.vehicules) && FP_DATA.vehicules.length >= 2, { timeout: 15000 });
}

test('① véhicule avec historique → le carnet liste ses entretiens (date, km, montant)', async ({ page }) => {
  await ouvrir(page);
  await openFiche(page, 'VA');
  const txt = await page.evaluate(() => document.body.innerText);
  expect(txt).toContain('Carnet d\'entretien');
  expect(txt).toContain('Révision + vidange');
  expect(txt).toContain('49 000 km');       // km de la facture (espace fine insécable de FP.num)
  expect(txt).not.toContain('Aucun entretien enregistré');
});

test('② véhicule loué SANS facture d\'entretien → « Aucun entretien enregistré » (le bloc reste visible)', async ({ page }) => {
  await ouvrir(page, TABLES.factures.filter((f) => f.id !== 'FE3'));
  await openFiche(page, 'VL');
  const txt = await page.evaluate(() => document.body.innerText);
  expect(txt).toContain('Carnet d\'entretien');
  expect(txt).toContain('Aucun entretien enregistré');
});

test('③ intervention prise en charge par le loueur (0 €) → elle APPARAÎT dans le carnet du véhicule loué', async ({ page }) => {
  await ouvrir(page);
  await openFiche(page, 'VL');
  const txt = await page.evaluate(() => document.body.innerText);
  expect(txt).toContain('Entretien pris en charge loueur');
  expect(txt).not.toContain('Aucun entretien enregistré');
});
