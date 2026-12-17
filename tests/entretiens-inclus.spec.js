// Page Entretiens — les interventions « incluses dans le leasing » (table dédiée, 0 €) apparaissent
// dans la LISTE et le COMPTEUR « Total interventions », mais JAMAIS dans le coût.
// On charge la vraie page, on injecte une intervention incluse dans FP_DATA, on redéclenche le rendu
// (fp:data-ready) et on vérifie le compteur (+1), le coût (inchangé) et l'étiquette « inclus leasing ».
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

test('intervention incluse au leasing : comptée dans la page Entretiens, exclue du coût', async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/entretiens.html', { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => window.FP && window.FP_DATA && typeof window.FP.interventions === 'object', { timeout: 20000 });
  // Attendre que les KPI soient rendus (pas un délai fixe : on attend le vrai élément).
  await page.waitForFunction(() => { const el = document.getElementById('kpi-total'); return el && el.textContent.trim() !== ''; }, { timeout: 20000 });

  // Robuste anti-flaky : (1) on attend que le compteur soit STABILISÉ (plus de re-render de fond en cours),
  // (2) on injecte + redéclenche, (3) on SONDE l'apparition réelle de la ligne (au lieu d'un délai fixe de 400 ms
  //     qui pouvait expirer avant le re-render sur un runner lent → échec intermittent).
  const res = await page.evaluate(() => new Promise((resolve) => {
    const countEl = () => parseInt((document.getElementById('kpi-total') || {}).textContent || '0', 10) || 0;
    const costEl = () => (document.getElementById('kpi-cout') || {}).textContent || '';
    let last = countEl(), stableSince = Date.now();
    const settle = () => {
      const now = countEl();
      if (now !== last) { last = now; stableSince = Date.now(); return setTimeout(settle, 250); }
      if (Date.now() - stableSince < 500) return setTimeout(settle, 150); // stable depuis < 500 ms → on patiente
      step2();
    };
    function step2() {
      const before = { count: countEl(), cost: costEl() };
      // Injecte une intervention INCLUSE (sans facture, montant implicite 0).
      window.FP_DATA.interventions = (window.FP_DATA.interventions || []).concat([{
        id: 'INT-TEST-1', immat: 'ZZ-999-ZZ', date: '2026-10-05', travaux: 'Révision incluse (test)',
        garage: 'Garage Loueur', km: 30000, typeEntretien: 'entretien', revision: true, docUrl: ''
      }]);
      document.dispatchEvent(new Event('fp:data-ready')); // redéclenche le recalcul + rendu (comme un chargement Supabase)
      const t0 = Date.now();
      const tick = () => {
        const html = (document.getElementById('tbody') || {}).innerHTML || '';
        if (html.indexOf('Révision incluse (test)') >= 0 || Date.now() - t0 > 6000) {
          resolve({ before, after: { count: countEl(), cost: costEl() }, tableHtml: html });
        } else setTimeout(tick, 100);
      };
      setTimeout(tick, 80);
    }
    setTimeout(settle, 250);
  }));

  // Compteur « Total interventions » = +1 (l'intervention incluse est comptée)
  expect(res.after.count, 'le compteur augmente de 1').toBe(res.before.count + 1);
  // Coût inchangé (0 € pour la société)
  expect(res.after.cost, 'le coût total ne bouge pas').toBe(res.before.cost);
  // L'étiquette « inclus leasing » est visible dans le tableau
  expect(res.tableHtml, 'étiquette « inclus leasing » présente').toContain('inclus leasing');
  expect(res.tableHtml).toContain('Révision incluse (test)');
});
