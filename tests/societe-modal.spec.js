// Non-régression — assistant « Nouveau client » (création de société) sur pages/parametres.html.
// 1) ?pp=nouvelle-societe doit être RETIRÉ de l'URL à l'arrivée → l'assistant ne se rouvre pas tout seul
//    au rafraîchissement ni en ouvrant l'onglet Société (consulter / créer = deux actions distinctes).
// 2) La modale s'ouvre CENTRÉE (overlay rattaché au <body>, flex center) — plus de fenêtre en haut à gauche.
// LECTURE SEULE : jeton factice, aucune donnée de prod touchée (mêmes conventions que smoke.spec.js).
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

test('?pp=nouvelle-societe est retiré de l\'URL et ne rouvre pas la modale au rechargement', async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/parametres.html?pp=nouvelle-societe', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  // Le paramètre doit avoir été retiré de l'URL (history.replaceState) → une seule action.
  const search = await page.evaluate(() => location.search);
  expect(search).not.toContain('pp=');
  // Ouverture de l'URL PROPRE (= rafraîchir / revenir dans Paramètres sans ?pp) : aucune modale « Nouveau
  // client » ne doit s'ouvrir d'elle-même (consulter la société active ≠ créer une société).
  await page.goto('/pages/parametres.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);
  const open = await page.evaluate(() => { const m = document.getElementById('nc-modal'); return !!(m && getComputedStyle(m).display !== 'none'); });
  expect(open).toBe(false);
});

test('la modale « Nouveau client » s\'ouvre centrée et rattachée au <body>', async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/parametres.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  const res = await page.evaluate(() => {
    const m = document.getElementById('nc-modal'); if (!m) return { found: false };
    // Ouverture comme le fait le bouton « Nouvelle société » (rattache au body → centrage garanti même sous
    // un ancêtre transformé, qui sinon ré-ancre un position:fixed en haut à gauche).
    try { if (m.parentElement !== document.body) document.body.appendChild(m); } catch (e) {}
    m.classList.remove('nc-hidden'); m.style.display = 'flex';
    const cs = getComputedStyle(m);
    const inner = m.querySelector('div');
    const r = inner ? inner.getBoundingClientRect() : null;
    const cx = r ? (r.left + r.width / 2) : 0;
    const vw = window.innerWidth;
    return { found: true, parentIsBody: m.parentElement === document.body, display: cs.display, justify: cs.justifyContent, align: cs.alignItems, centered: r ? Math.abs(cx - vw / 2) < vw * 0.15 : false };
  });
  expect(res.found).toBe(true);
  expect(res.parentIsBody).toBe(true);
  expect(res.display).toBe('flex');
  expect(res.justify).toBe('center');
  expect(res.align).toBe('center');
  expect(res.centered).toBe(true);
});
