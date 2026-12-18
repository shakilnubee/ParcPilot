// Régression navigation : « Modifier » sur une fiche véhicule ouverte VIA URL (recherche globale/latérale,
// lien d'une amende/sinistre/conducteur…) ne doit PLUS renvoyer à la page précédente.
// Cause du bug : le bouton « Modifier » appelait closeDrawer() qui, pour une fiche ouverte via ?veh=
// (_vehOpenedViaUrl), faisait history.back()/location=referrer → le formulaire n'apparaissait qu'un instant
// avant de repartir (vers Paramètres, qui est la page par défaut). Correctif : closeDrawer(false) = fermeture
// SILENCIEUSE (on reste sur la page) pour Modifier et Suppression ; les GESTES (croix, backdrop, Échap)
// gardent le retour-origine. On SEED des données fictives → aucune donnée de prod.
import { test, expect } from '@playwright/test';

const seed = () => {
  try {
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } }));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
    const vehicules = [
      { id: 'VA', immat: 'AA-100-AA', marque: 'Renault', modele: 'Clio', km: 50000, statut: 'actif', societe: 'PXP' },
      { id: 'VB', immat: 'BB-200-BB', marque: 'Peugeot', modele: '208', km: 30000, statut: 'actif', societe: 'PXP' },
    ];
    const cache = { vehicules, factures: [], amendes: [{ id: 'AM1', societe: 'PXP' }], conducteurs: [{ id: 'C1', key: 'x', societe: 'PXP' }] };
    localStorage.setItem('fp_data_cache_v4_PXP', JSON.stringify(cache));
  } catch (e) {}
};

// Arrive sur vehicules.html?veh=VA DEPUIS une autre page same-origin → document.referrer renseigné
// (sameApp = true) → _vehOpenedViaUrl = true (le cas qui déclenchait le bug).
async function openFicheViaUrl(page) {
  await page.addInitScript(seed);
  await page.goto('/pages/amendes.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.FP && window.FP_DATA, { timeout: 15000 });
  await page.evaluate(() => { location.href = 'vehicules.html?veh=VA'; });  // navigation interne → referrer = amendes.html
  await page.waitForFunction(() => window.FP_DATA && Array.isArray(FP_DATA.vehicules) && FP_DATA.vehicules.length >= 1, { timeout: 15000 });
  await page.waitForFunction(() => { const d = document.getElementById('drawer'); return d && d.classList.contains('open'); }, { timeout: 15000 });
}

test('« Modifier » sur une fiche ouverte via URL ouvre le formulaire et NE redirige PAS', async ({ page }) => {
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await openFicheViaUrl(page);

  // Référence : on est bien sur la page Véhicules, fiche ouverte via URL.
  expect(await page.evaluate(() => location.pathname)).toContain('vehicules.html');
  expect(await page.evaluate(() => !!(window.FP && typeof FP !== 'undefined'))).toBeTruthy();

  await page.click('#drawer-edit');            // clic « Modifier »
  await page.waitForTimeout(700);              // le bug naviguait via un setTimeout ~250ms → on laisse passer

  // ✅ Toujours sur la page Véhicules (pas de redirection involontaire)
  expect(await page.evaluate(() => location.pathname)).toContain('vehicules.html');
  // ✅ Le formulaire de modification est bien ouvert et renseigné
  await expect(page.locator('#modal-backdrop')).toHaveClass(/open/);
  expect(await page.evaluate(() => document.getElementById('modal-title').textContent)).toContain('Modifier');
  expect(await page.evaluate(() => document.getElementById('f-immat').value)).toBe('AA-100-AA');
  // ✅ Aucune erreur JS pendant le parcours
  expect(errs, 'erreurs console: ' + errs.join(' | ')).toEqual([]);
});

test('le GESTE de fermeture (Échap) garde bien le retour à la page d\'origine', async ({ page }) => {
  await openFicheViaUrl(page);
  expect(await page.evaluate(() => location.pathname)).toContain('vehicules.html');
  await page.keyboard.press('Escape');         // geste de fermeture → doit QUITTER la fiche vers l'origine
  await page.waitForFunction(() => /amendes\.html/.test(location.pathname), { timeout: 8000 });
  expect(await page.evaluate(() => location.pathname)).toContain('amendes.html');
});
