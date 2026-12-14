// Paramètres → Intégrations Google : l'écran reflète l'ÉTAT RÉEL des services Maps.
//  • aucune clé → bandeau « non activé » (neutre) + services « Inactif » (jamais « OK »)
//  • clé valide → « actifs » + état réel (OK)
//  • clé en erreur → cause en clair (sans clé) + services « Indisponible »
//  • lecture impossible → bandeau « indisponible »
// LECTURE SEULE : page locale, FP.googleQuota.status stubbé (aucun appel réseau).
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
    localStorage.setItem('fp_profile', JSON.stringify({ is_admin: true, role: 'ceo', societe: 'PXP' }));
  } catch (e) {}
};

const APIS = [
  { api: 'geocoding', label: 'Geocoding (adresse → GPS)', palier: 'Essentials', plafond: 10000, compteur: 0, pct: 0, alerte: false, suspendu: false },
  { api: 'maps_js', label: 'Carte interactive (Maps JS)', palier: 'Essentials', plafond: 10000, compteur: 0, pct: 0, alerte: false, suspendu: false },
];

async function renderWith(page, state) {
  return await page.evaluate(async (st) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (fn) => { for (let i = 0; i < 50; i++) { try { if (fn()) return true; } catch (e) {} await wait(50); } return false; };
    window.FP.googleQuota.status = async () => st;
    // Forcer un re-render : passer par un autre onglet puis revenir sur « google ».
    const tabs = document.getElementById('settings-tabs');
    const other = tabs && tabs.querySelector('.set-tab[data-sec="affichage"]');
    const gg = tabs && tabs.querySelector('.set-tab[data-sec="google"]');
    if (other) other.click(); await wait(60);
    if (gg) gg.click();
    await until(() => { const b = document.getElementById('google-quota-box'); return b && !/Chargement/.test(b.textContent) && b.textContent.trim().length > 20; });
    const box = document.getElementById('google-quota-box');
    return box ? box.innerText : '';
  }, state);
}

test('Intégrations Google : les 3 états s\'affichent correctement', async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/parametres.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForTimeout(2800);
  await page.evaluate(async () => { for (let i = 0; i < 60 && !(window.FP && window.FP.googleQuota); i++) await new Promise(r => setTimeout(r, 50)); });

  // 1) AUCUNE clé → « non activé » + « Inactif », jamais « OK »
  const t1 = await renderWith(page, { ok: true, configured: false, cleConfiguree: false, erreur: null, apis: APIS, reset: '2027-01-01T00:00:00Z' });
  expect(t1, 'bandeau non activé').toMatch(/non activé/i);
  expect(t1, 'services Inactif').toMatch(/Inactif/);
  expect(t1, 'pas de « OK » quand inactif').not.toMatch(/\bOK\b/);

  // 2) clé VALIDE → « actifs » + « OK »
  const t2 = await renderWith(page, { ok: true, configured: true, cleConfiguree: true, erreur: null, apis: APIS, reset: '2027-01-01T00:00:00Z' });
  expect(t2, 'bandeau actifs').toMatch(/actifs/i);
  expect(t2, 'services OK').toMatch(/\bOK\b/);
  expect(t2, 'pas d\'Inactif quand actif').not.toMatch(/Inactif/);

  // 3) clé EN ERREUR → cause affichée (sans clé) + « Indisponible »
  const t3 = await renderWith(page, { ok: true, configured: false, cleConfiguree: true, erreur: 'Clé Google Maps détectée, mais le suivi de consommation n\'est pas initialisé (comptage indisponible).', apis: APIS });
  expect(t3, 'bandeau erreur').toMatch(/en erreur/i);
  expect(t3, 'cause affichée').toMatch(/suivi de consommation/i);
  expect(t3, 'services Indisponible').toMatch(/Indisponible/);

  // 4) lecture impossible → « indisponible »
  const t4 = await renderWith(page, { ok: false, apis: [] });
  expect(t4, 'bandeau indisponible').toMatch(/indisponible/i);
});
