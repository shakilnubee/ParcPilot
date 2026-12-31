// Bouton « ⟳ Récupérer les mails » (backfill) dans « À vérifier » : relance gmail-actions 'run' avec
// backfillDays sur la période choisie, puis recharge la file. Teste le vrai gmail-a-verifier.js.
import { test, expect } from '@playwright/test';
import path from 'path';

async function loadRender(page) {
  await page.setContent('<!doctype html><html><head></head><body><div id="host"></div></body></html>');
  await page.evaluate(() => {
    const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    window.__calls = [];
    const suite = () => { const q = { then: (a, b) => Promise.resolve({ data: [], count: 0, error: null }).then(a, b) }; ['select', 'or', 'eq', 'order', 'limit', 'range'].forEach((m) => { q[m] = () => q; }); return q; };
    window.FP = {
      esc: esc, isCEO: () => true, canManageSociete: () => true, activeSociete: () => 'PXP', deLaSociete: (q) => q, toast() {}, notifyError() {}, busy() {}, busyStop() {},
      supabase: {
        from: suite,
        functions: {
          invoke: (name, opts) => {
            window.__calls.push({ name: name, body: opts && opts.body });
            var action = opts && opts.body && opts.body.action;
            if (action === 'status') return Promise.resolve({ data: { ok: true, configured: true, connected: true, revoked: false, suiviActif: true } });
            if (action === 'run') return Promise.resolve({ data: { ok: true, run: true, par_societe: [{ societe: 'PXP', proposes: 3, lus: 5 }] } });
            return Promise.resolve({ data: {} });
          }
        }
      }
    };
  });
  await page.addScriptTag({ path: path.resolve('assets/js/gmail-a-verifier.js') });
  await page.evaluate(() => window.FP_AVERIFIER.render(document.getElementById('host')));
  await page.waitForTimeout(200);
}

test('le bouton « Récupérer les mails » lance gmail-actions run avec backfillDays et recharge', async ({ page }) => {
  await loadRender(page);
  // présence du bouton + sélecteur de période
  expect(await page.locator('#gav-backfill').count()).toBe(1);
  expect(await page.locator('#gav-bf-days').count()).toBe(1);
  // choisir 1 an puis cliquer
  await page.selectOption('#gav-bf-days', '365');
  await page.click('#gav-backfill');
  await page.waitForTimeout(250);
  const runCall = await page.evaluate(() => (window.__calls || []).filter(c => c.name === 'gmail-actions' && c.body && c.body.action === 'run')[0] || null);
  expect(runCall).not.toBeNull();
  expect(runCall.body.backfillDays).toBe(365);
  expect(runCall.body.societe).toBe('PXP');
});

test('mode « Dates précises » : envoie backfillSince / backfillUntil (Du → Au)', async ({ page }) => {
  await loadRender(page);
  await page.selectOption('#gav-bf-days', 'custom');
  // les champs de dates apparaissent
  expect(await page.locator('#gav-bf-range').evaluate(el => getComputedStyle(el).display)).not.toBe('none');
  await page.fill('#gav-bf-du', '2025-03-01');
  await page.fill('#gav-bf-au', '2025-06-30');
  await page.click('#gav-backfill');
  await page.waitForTimeout(250);
  const runCall = await page.evaluate(() => (window.__calls || []).filter(c => c.name === 'gmail-actions' && c.body && c.body.action === 'run')[0] || null);
  expect(runCall).not.toBeNull();
  expect(runCall.body.backfillSince).toBe('2025-03-01');
  expect(runCall.body.backfillUntil).toBe('2025-06-30');
  expect(runCall.body.backfillDays).toBeUndefined();
});

// ── Fenêtre de récupération ANNULABLE (Échap + bouton « Annuler ») ──
async function loadRenderHang(page) {
  await page.setContent('<!doctype html><html><head></head><body><div id="host"></div></body></html>');
  await page.evaluate(() => {
    const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    window.__toasts = [];
    const suite = () => { const q = { then: (a, b) => Promise.resolve({ data: [], count: 0, error: null }).then(a, b) }; ['select', 'or', 'eq', 'order', 'limit', 'range'].forEach((m) => { q[m] = () => q; }); return q; };
    window.FP = {
      esc: esc, isCEO: () => true, canManageSociete: () => true, activeSociete: () => 'PXP', deLaSociete: (q) => q, toast(m) { window.__toasts.push(m); }, notifyError() {}, busy() {}, busyStop() {},
      supabase: {
        from: suite,
        functions: {
          invoke: (name, opts) => {
            var action = opts && opts.body && opts.body.action;
            if (action === 'status') return Promise.resolve({ data: { ok: true, label: '09. Voiture' } });
            if (action === 'run') return new Promise(() => {});   // ne se résout JAMAIS → overlay reste
            return Promise.resolve({ data: {} });
          }
        }
      }
    };
  });
  await page.addScriptTag({ path: path.resolve('assets/js/gmail-a-verifier.js') });
  await page.evaluate(() => window.FP_AVERIFIER.render(document.getElementById('host')));
  await page.waitForTimeout(200);
}

test('Échap ferme la fenêtre de récupération et rend la main', async ({ page }) => {
  await loadRenderHang(page);
  await page.click('#gav-backfill');
  await page.waitForTimeout(150);
  expect(await page.locator('#gav-bf-overlay').count()).toBe(1);          // overlay affiché
  expect(await page.locator('#gav-backfill').evaluate(b => b.disabled)).toBe(true);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  expect(await page.locator('#gav-bf-overlay').count()).toBe(0);          // overlay fermé
  expect(await page.locator('#gav-backfill').evaluate(b => b.disabled)).toBe(false); // main rendue
  const t = await page.evaluate(() => (window.__toasts || []).join(' | '));
  expect(t).toMatch(/interrompue/i);
});

test('le bouton « Annuler » ferme la fenêtre de récupération', async ({ page }) => {
  await loadRenderHang(page);
  await page.click('#gav-backfill');
  await page.waitForTimeout(150);
  expect(await page.locator('#gav-bf-cancel').count()).toBe(1);
  await page.click('#gav-bf-cancel');
  await page.waitForTimeout(150);
  expect(await page.locator('#gav-bf-overlay').count()).toBe(0);
  expect(await page.locator('#gav-backfill').evaluate(b => b.disabled)).toBe(false);
});
