// Cartes carburant / badges = SOURCE UNIQUE = fiche CONDUCTEUR. Migration douce : un n° qui n'existait que
// côté véhicule (vehCarteCarb/vehBadge) est recopié sur le conducteur affecté, SANS écraser, SANS rien supprimer.
// Teste le vrai FP.migrerCartesVehVersCond d'app.js.
import { test, expect } from '@playwright/test';
import path from 'path';

async function loadApp(page) {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: path.resolve('assets/js/app.js') });
}

test('migration douce : n° véhicule-only recopié vers le conducteur, additif et idempotent', async ({ page }) => {
  await loadApp(page);
  const out = await page.evaluate(() => {
    window.FP_DATA = { vehicules: [{ id: 'v1', immat: 'AA-111-AA', chauffeur: 'Ahmed' }, { id: 'v2', immat: 'BB-222-BB', chauffeur: 'Karim' }], factures: [] };
    let store = {
      vehCarteCarb: { v1: '9572' },          // carte seulement côté véhicule v1
      vehBadge: { v2: '25004935550000020' },  // badge seulement côté véhicule v2
      condCarteTotal: { karim: 'KARIMCARD' }, // Karim a déjà une carte (ne doit pas être écrasée)
      condBadgeUlys: {}
    };
    window.FP.settings = { get: () => store, save: (s) => { store = s; return true; } };
    window.FP.conducteursTous = () => ([{ key: 'ahmed', name: 'Ahmed' }, { key: 'karim', name: 'Karim' }]);
    window.FP.conducteurs = Object.assign({}, window.FP.conducteurs, {
      displayName: c => c.name || c.key,
      list: () => ([{ key: 'ahmed', name: 'Ahmed' }, { key: 'karim', name: 'Karim' }]),
      find: (nom) => { const map = { 'Ahmed': 'ahmed', 'Karim': 'karim' }; const k = map[nom]; return k ? { key: k } : null; }
    });
    window.FP.baseLue = () => false; const avantLecture = window.FP.migrerCartesVehVersCond();   // base pas encore lue : rien n'est recopié
    window.FP.baseLue = () => true;
    window.FP.carteCondMap = () => ({ vehCarteCarb: 'condCarteTotal', vehBadge: 'condBadgeUlys' });
    let ls = {}; try { window.localStorage.clear(); } catch (e) {}

    const r = { avantLecture };
    r.n1 = window.FP.migrerCartesVehVersCond();           // 1re passe
    r.ahmedCarte = store.condCarteTotal.ahmed;            // '9572' recopié sur Ahmed
    r.karimCarte = store.condCarteTotal.karim;            // 'KARIMCARD' inchangé
    r.karimBadge = store.condBadgeUlys.karim;             // badge v2 recopié sur Karim
    r.vehCarteConservee = (store.vehCarteCarb || {}).v1;  // véhicule conservé (repli conso)
    r.n2 = window.FP.migrerCartesVehVersCond();           // 2e passe → idempotent (flag) → 0
    return r;
  });
  expect(out.avantLecture).toBe(0);
  expect(out.n1).toBeGreaterThanOrEqual(2);     // au moins 2 n° migrés
  expect(out.ahmedCarte).toBe('9572');          // carte véhicule-only → sur le conducteur
  expect(out.karimCarte).toBe('KARIMCARD');     // existant NON écrasé
  expect(out.karimBadge).toBe('25004935550000020'); // badge → sur le conducteur
  expect(out.vehCarteConservee).toBe('9572');   // donnée véhicule PRÉSERVÉE (0-perte)
  expect(out.n2).toBe(0);                        // idempotent
});
