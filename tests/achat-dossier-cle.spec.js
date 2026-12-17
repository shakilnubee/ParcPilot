// Dossier d'achat → dossier documentaire : clé STABLE = identifiant véhicule une fois intégré,
// sinon id provisoire du dossier d'achat. Verrouille la cause racine du doublon « Achat … » /
// « OF-PX-101 » : les documents ajoutés APRÈS intégration doivent atterrir sur le VÉHICULE.
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

test('clé du dossier documentaire : véhicule si intégré, sinon id dossier d\'achat', async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/a-vendre.html', { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => window.__fpTest && typeof window.__fpTest.achatFolderId === 'function', { timeout: 20000 });
  const r = await page.evaluate(() => ({
    provisoire: window.__fpTest.achatFolderId({ id: 'ACH-abc' }),
    integre: window.__fpTest.achatFolderId({ id: 'ACH-abc', vehiculeId: 'V-123' }),
    vide: window.__fpTest.achatFolderId(null),
  }));
  expect(r.provisoire, 'dossier non intégré → id provisoire').toBe('ACH-abc');
  expect(r.integre, 'dossier intégré → id véhicule STABLE (pas l\'id achat)').toBe('V-123');
  expect(r.vide).toBe('');
});

test('« Rattacher à un véhicule » : la modale s\'ouvre avec un sélecteur de véhicule', async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/a-vendre.html', { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => window.__fpTest && typeof window.__fpTest.openRattacherModal === 'function', { timeout: 20000 });
  await page.evaluate(() => window.__fpTest.openRattacherModal({ id: 'ACH-x', marque: 'MG', modele: 'ZS' }));
  // la modale existe, avec un sélecteur de véhicule et un bouton Rattacher
  await page.waitForSelector('#ach-link-ov', { timeout: 5000 });
  expect(await page.locator('#ach-link-ov #rl-veh').count(), 'sélecteur de véhicule présent').toBeGreaterThan(0);
  const okText = await page.textContent('#ach-link-ov #rl-ok');
  expect(okText).toContain('Rattacher');
  // un dossier DÉJÀ intégré ne doit PAS ouvrir la modale
  await page.evaluate(() => { const o=document.getElementById('ach-link-ov'); if(o)o.remove(); window.__fpTest.openRattacherModal({ id: 'ACH-y', vehiculeId: 'V-1' }); });
  expect(await page.locator('#ach-link-ov').count()).toBe(0);
});
