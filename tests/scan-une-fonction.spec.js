// Lecture de documents : une seule fonction serveur (« scan-doc »). Un refus (plafond de la société atteint) n'est jamais contourné par une autre.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

test('un scan, le test de l\'IA et un plafond atteint ne s\'adressent qu\'à scan-doc', async ({ page, context }) => {
  const erreurs = [], appels = []; page.on('pageerror', (e) => erreurs.push(e.message)); let plafond = false;
  const serveur = (nom, corps) => { appels.push([nom, corps.docType]); if (!/^scan-doc$/i.test(nom)) return null; return plafond ? { data: { ok: false, error: 'Plafond mensuel de scans IA atteint pour cette société (1000/1000).' }, error: null } : { data: { ok: true, fields: { numeroFacture: 'F1' }, model: 'm' }, error: null }; };
  await installerFausseBase(context, { profil: compte('SOC-A', 'admin'), active: 'SOC-A', tables: {}, serveur }); await page.goto('/pages/factures.html'); await page.waitForFunction(() => window.FP && FP.depart && FP.baseLue());
  const scan = () => page.evaluate(() => FP.scanIA(new File([Uint8Array.from(atob(FP._AI_PIXEL), (c) => c.charCodeAt(0))], 'a.png', { type: 'image/png' }), 'facture')); appels.length = 0;
  expect(await scan()).toEqual({ numeroFacture: 'F1' }); expect(await page.evaluate(() => FP.aiHealth())).toMatchObject({ ok: true }); expect(appels).toEqual([['scan-doc', 'facture'], ['scan-doc', 'ping']]);
  plafond = true; appels.length = 0; expect(await scan()).toBeNull(); expect(appels).toEqual([['scan-doc', 'facture']]); expect(await page.evaluate(() => FP._scanPlafond)).toBe(true); await expect(page.getByText(/Plafond mensuel de scans IA atteint/).first()).toBeVisible(); expect(erreurs).toEqual([]);
});
