// Lot 2 Factures/Scan — UI « interventions détaillées » sur le formulaire de facture.
// Vérifie, contre le VRAI code servi (factures.html + app.min.js) : (A) le bloc d'interventions n'apparaît
// QUE pour la catégorie « Entretien et réparation » ; (B) changer la catégorie le masque/affiche ; (C) cocher
// un type le marque actif. Lecture seule : aucune donnée de prod touchée (page servie localement).
const { test, expect } = require('@playwright/test');

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
    localStorage.setItem('fp_last_uid', 't');
  } catch (e) {}
};

test('Lot 2 — le picker d\'interventions suit la catégorie « Entretien et réparation »', async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/factures.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1500);

  // Ouvre le formulaire d'ajout
  await page.click('#btn-import-facture');
  await page.waitForSelector('#fa-type', { state: 'visible', timeout: 8000 });

  const block = page.locator('#fa-interv-block');
  const chips = page.locator('#fa-interv-chips [data-iv]');

  // (A) à l'ouverture, type = entretien → bloc visible + des chips présents
  await expect(block).toBeVisible();
  expect(await chips.count()).toBeGreaterThan(5);

  // (B) catégorie Leasing → bloc masqué
  await page.selectOption('#fa-type', 'leasing');
  await expect(block).toBeHidden();

  // retour Entretien et réparation → bloc re-visible
  await page.selectOption('#fa-type', 'entretien');
  await expect(block).toBeVisible();

  // (C) cocher le 1er type → il devient actif
  const first = chips.first();
  await expect(first).not.toHaveClass(/active/);
  await first.click();
  await expect(first).toHaveClass(/active/);
  // re-clic → inactif (toggle)
  await first.click();
  await expect(first).not.toHaveClass(/active/);
});
