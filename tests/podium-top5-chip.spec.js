// Podium des conducteurs — étiquette « Top N » en puce dorée « trophée » (style choisi le 14/12).
// Source unique : FP.podiumTop5Chip(n) → passée en sec.chipHtml de FP.galerie3d (podium Amendes + Dashboard).
// Non-régression : sans chipHtml, galerie3d garde « ● Titre Nb » (Véhicules/Conducteurs inchangés).
// LECTURE SEULE : page locale (jeton factice).
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } }));
    localStorage.setItem('fp_remember_me', '1'); localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/amendes.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.FP && FP.galerie3d && typeof FP.podiumTop5Chip === 'function', { timeout: 15000 });
});

test('① FP.podiumTop5Chip : puce dorée « 🏆 Top N » dynamique', async ({ page }) => {
  const r = await page.evaluate(() => ({ t5: FP.podiumTop5Chip(5), t3: FP.podiumTop5Chip(3), vide: FP.podiumTop5Chip() }));
  expect(r.t5).toContain('🏆 Top 5');
  expect(r.t5).toContain('linear-gradient');     // fond doré (style C)
  expect(r.t5).toContain('#F3D27A');             // bordure dorée
  expect(r.t3).toContain('🏆 Top 3');            // nombre dynamique
  expect(r.vide).toContain('🏆 Top 5');          // défaut 5 si non fourni
});

test('② galerie3d rend chipHtml quand fourni (podium), et « ● Titre Nb » sinon (autres usages)', async ({ page }) => {
  const r = await page.evaluate(() => {
    const host1 = document.createElement('div'); document.body.appendChild(host1);
    FP.galerie3d.mount(host1, [{ title: 'Top', color: '#D4A017', count: 5, chipHtml: FP.podiumTop5Chip(5), cardsHtml: ['<div class="pod-card">A</div>', '<div class="pod-card">B</div>'] }], { empty: '—' });
    const h1 = host1.querySelector('.fpg-sec-h').innerHTML;
    const host2 = document.createElement('div'); document.body.appendChild(host2);
    FP.galerie3d.mount(host2, [{ title: 'Tous les véhicules', color: '#f97316', count: 42, cardsHtml: ['<div class="veh-card">A</div>', '<div class="veh-card">B</div>'] }], { empty: '—' });
    const h2 = host2.querySelector('.fpg-sec-h').innerHTML;
    return { h1, h2 };
  });
  // Podium : puce dorée, PAS le dot+titre+compte brut.
  expect(r.h1).toContain('🏆 Top 5');
  expect(r.h1).not.toContain('fpg-sec-t');
  // Véhicules (sans chipHtml) : rendu classique conservé (dot + titre + compte + nav).
  expect(r.h2).toContain('fpg-dot');
  expect(r.h2).toContain('Tous les véhicules');
  expect(r.h2).toContain('42');
  expect(r.h2).toContain('fpg-nav');            // les flèches restent présentes
});
