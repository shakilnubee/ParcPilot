// « À vérifier (mails) » : quand la connexion Gmail est cassée (jeton révoqué), l'onglet affiche un BANDEAU
// clair + lien « Reconnecter Gmail » au lieu du silencieux « Rien à vérifier ». Teste le vrai gmail-a-verifier.js.
import { test, expect } from '@playwright/test';
import path from 'path';

function stubFP(status) {
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const suite = () => { const q = { then: (a, b) => Promise.resolve({ data: [], count: 0, error: null }).then(a, b) }; ['select', 'or', 'eq', 'order', 'limit', 'range'].forEach((m) => { q[m] = () => q; }); return q; };
  window.FP = {
    esc: esc,
    isCEO: () => true, canManageSociete: () => true, activeSociete: () => 'PXP',
    toast() {}, notifyError() {}, deLaSociete: (q) => q,
    supabase: {
      from: suite,
      functions: { invoke: () => Promise.resolve({ data: status }) }
    }
  };
}

async function loadAndRender(page, status) {
  await page.setContent('<!doctype html><html><head></head><body><div id="host"></div></body></html>');
  await page.evaluate(stubFP, status);
  await page.addScriptTag({ path: path.resolve('assets/js/gmail-a-verifier.js') });
  await page.evaluate(() => window.FP_AVERIFIER.render(document.getElementById('host')));
  await page.waitForTimeout(250); // laisse _loadConn + re-paint se faire
  return page.evaluate(() => document.getElementById('host').innerText);
}

test('jeton révoqué → bandeau « Connexion Gmail à renouveler » + lien reconnecter', async ({ page }) => {
  const txt = await loadAndRender(page, { ok: true, configured: true, connected: true, revoked: true, syncErreur: 'Jeton Google invalide ou révoqué.' });
  expect(txt).toContain('Connexion Gmail à renouveler');
  expect(txt).toContain('Reconnecter Gmail');
  expect(txt).not.toMatch(/Rien à vérifier pour le moment\.\s*Les mails de flotte détectés apparaîtront ici\./); // plus le message « tout va bien »
});

test('connexion OK → pas de bandeau, message normal', async ({ page }) => {
  const txt = await loadAndRender(page, { ok: true, configured: true, connected: true, revoked: false, syncErreur: null, suiviActif: true });
  expect(txt).not.toContain('Connexion Gmail à renouveler');
  expect(txt).toContain('Rien à vérifier');
});

test('boîte non connectée → bandeau « Aucune boîte Gmail connectée »', async ({ page }) => {
  const txt = await loadAndRender(page, { ok: true, configured: true, connected: false });
  expect(txt).toContain('Aucune boîte Gmail connectée');
});
