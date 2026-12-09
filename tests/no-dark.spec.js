// Thème CLAIR UNIQUE (09/12/2026) — le mode sombre a été retiré de toute l'app.
// Garde de non-régression : même avec un ANCIEN choix sombre (fp_dark_mode='1') ET un système en mode
// sombre, aucune page d'app ne doit partir en sombre, et la bascule 🌙 ne doit plus exister.
import { test, expect } from '@playwright/test';

const PRESET = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
    localStorage.setItem('fp_dark_mode', '1');   // l'utilisateur AVAIT choisi le sombre
  } catch (e) {}
};

const PAGES = ['/dashboard.html', '/pages/parametres.html', '/pages/vehicules.html', '/pages/amendes.html', '/mes-societes.html', '/pages/espace-salarie.html'];

for (const path of PAGES) {
  test(`clair forcé : ${path} (ancien choix sombre + système sombre)`, async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'dark' });   // SYSTÈME en sombre
    const page = await ctx.newPage();
    await page.addInitScript(PRESET);
    await page.goto(path, { waitUntil: 'commit', timeout: 20000 });
    await page.waitForTimeout(1500);
    const r = await page.evaluate(() => ({
      htmlDark: document.documentElement.classList.contains('fp-dark'),
      bodyDark: document.body.classList.contains('fp-dark'),
      dataTheme: document.documentElement.getAttribute('data-theme'),
      toggle: document.querySelectorAll('.fp-dark-toggle').length,
      lsDark: (() => { try { return localStorage.getItem('fp_dark_mode'); } catch (e) { return '?'; } })(),
      isDark: (() => { try { return !!(window.FP && FP.settings && FP.settings.isDark && FP.settings.isDark()); } catch (e) { return false; } })(),
    }));
    expect(r.htmlDark, 'html ne doit pas porter fp-dark').toBe(false);
    expect(r.bodyDark, 'body ne doit pas porter fp-dark').toBe(false);
    expect(r.dataTheme, 'data-theme doit être "light"').toBe('light');
    expect(r.toggle, 'la bascule sombre ne doit plus exister').toBe(0);
    expect(r.lsDark, 'le cache fp_dark_mode doit être remis à 0').toBe('0');
    expect(r.isDark, 'FP.settings.isDark() doit être false').toBe(false);
    await ctx.close();
  });
}

test('FP.darkMode : API neutralisée (toujours clair)', async ({ browser }) => {
  const ctx = await browser.newContext({ colorScheme: 'dark' });
  const page = await ctx.newPage();
  await page.route('**/login.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><title>x</title><body>' }));
  await page.addInitScript(() => { try { localStorage.setItem('fp_dark_mode', '1'); } catch (e) {} });
  await page.goto('/login.html', { waitUntil: 'load' });
  await page.addScriptTag({ url: '/assets/js/supabase-client.js' });
  await page.addScriptTag({ url: '/assets/js/app.min.js' });
  await page.waitForFunction(() => window.FP && FP.darkMode && FP.settings);
  const r = await page.evaluate(() => {
    FP.darkMode.set(true);          // tentative d'activer le sombre → doit rester clair
    const afterSet = FP.darkMode.get();
    const afterToggle = FP.darkMode.toggle();
    return { get: FP.darkMode.get(), afterSet, afterToggle, isDark: FP.settings.isDark(), ls: (() => { try { return localStorage.getItem('fp_dark_mode'); } catch (e) { return '?'; } })() };
  });
  expect(r.get).toBe(false);
  expect(r.afterSet).toBe(false);
  expect(r.afterToggle).toBe(false);
  expect(r.isDark).toBe(false);
  expect(r.ls).toBe('0');   // set() a forcé le cache à clair
  await ctx.close();
});
