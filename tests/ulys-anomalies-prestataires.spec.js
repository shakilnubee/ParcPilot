// (1) Plus de fausse alerte « absente de la flotte » pour un véhicule qui existe (même vendu/sorti) ou un
//     badge délié volontairement. (2) Registre prestataires 100% dynamique (addPrestataire → apparaît).
// Teste le vrai app.js (ulysApi.anomalies + FP.vehByImmat + FP.prestataires/prestatairesActifs/addPrestataire).
import { test, expect } from '@playwright/test';
import path from 'path';

async function loadApp(page) {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: path.resolve('assets/js/app.js') });
}

test('pas de fausse alerte « absente de la flotte » si la plaque existe ou si le badge est délié', async ({ page }) => {
  await loadApp(page);
  const out = await page.evaluate(() => {
    // Flotte : GR-585-HP existe (vendu), BB-222-BB existe (actif). ZZ-999-ZZ n'existe nulle part.
    window.FP_DATA = { vehicules: [
      { id: 'v1', immat: 'GR-585-HP', statut: 'vendu' },
      { id: 'v2', immat: 'BB-222-BB', statut: 'actif' }
    ], factures: [] };
    let store = { ulysBadgeVeh: { '25004935550000050': '' } }; // badge 0050 délié volontairement
    window.FP.settings = { get: () => store, save: (s) => { store = s; return true; } };
    window.FP.conducteursTous = () => [];
    window.FP.conducteurs = Object.assign({}, window.FP.conducteurs, { displayName: c => c.name || c.key, list: () => [] });
    const anos = window.FP.ulysApi.anomalies([
      { badgeNumber: '25004935550000001', state: 'Actif', detailBadge: { immatriculation: 'GR-585-HP' } }, // vendu → PAS d'alerte
      { badgeNumber: '25004935550000050', state: 'Actif', detailBadge: { immatriculation: 'CC-333-CC' } }, // délié → PAS d'alerte
      { badgeNumber: '25004935550000099', state: 'Actif', detailBadge: { immatriculation: 'ZZ-999-ZZ' } }  // inconnue → ALERTE
    ]);
    const hf = anos.filter(a => a.type === 'hors-flotte').map(a => a.txt);
    return { nbHorsFlotte: hf.length, txt: hf.join(' | ') };
  });
  expect(out.nbHorsFlotte).toBe(1);               // seule la plaque vraiment inconnue
  expect(out.txt).toContain('ZZ-999-ZZ');
  expect(out.txt).not.toContain('GR-585-HP');     // vendu → plus d'alerte
  expect(out.txt).not.toContain('CC-333-CC');     // délié → plus d'alerte
});

test('registre prestataires dynamique : un nouveau prestataire apparaît automatiquement (sans carteProviders)', async ({ page }) => {
  await loadApp(page);
  const out = await page.evaluate(() => {
    let store = {};
    window.FP.settings = { get: () => store, save: (s) => { store = s; return true; } };
    const avant = (window.FP.prestatairesActifs() || []).map(p => p.nom);
    const rec = window.FP.addPrestataire('Shell', 'carburant');       // ajout dynamique
    const apres = (window.FP.prestatairesActifs() || []);
    const shell = apres.find(p => p.nom === 'Shell');
    return {
      avant,
      aNatifs: avant.length >= 2,                     // Total + Ulys toujours là
      shellPresent: !!shell,
      shellNumKey: shell && shell.numKey,             // condNum_<id> → map générique keyée providerId+condKey
      persiste: !!(store.prestatairesPerso || []).find(x => x.nom === 'Shell')
    };
  });
  expect(out.aNatifs).toBe(true);
  expect(out.shellPresent).toBe(true);               // apparaît tout seul
  expect(out.shellNumKey).toMatch(/^condNum_/);      // stockage générique par prestataire
  expect(out.persiste).toBe(true);                   // persisté dans app_settings.prestatairesPerso
});
