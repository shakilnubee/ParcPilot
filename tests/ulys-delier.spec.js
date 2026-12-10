// Badges Ulys — bouton « Délier » : détacher un badge rattaché par erreur à un conducteur.
// Teste le VRAI code d'app.js (FP.ulysApi.delier + FP.conducteurParBadgeUlysDirect + carteParts/normCarte)
// chargé dans un navigateur, avec FP.settings stubbé en mémoire — AUCUNE donnée de prod touchée.
// Reproduit le cas réel « Samira » : condBadgeUlys[samira] porte un badge qui n'est pas vraiment le sien.
import { test, expect } from '@playwright/test';
import path from 'path';

async function loadApp(page) {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: path.resolve('assets/js/app.js') });
}

test('délier retire le badge du conducteur (match exact), sans toucher la conso ni les autres badges', async ({ page }) => {
  await loadApp(page);
  const out = await page.evaluate(() => {
    let store = { condBadgeUlys: { samira: '25004935550000009', depot: '25004935550000010, 25004935550000011' } };
    window.FP.settings = { get: () => store, save: (s) => { store = s; return true; } };
    window.FP.conducteursTous = () => ([{ key: 'samira', name: 'Samira', prenom: 'Samira' }, { key: 'depot', name: 'Dépôt', prenom: 'Dépôt' }]);
    window.FP.conducteurs = Object.assign({}, window.FP.conducteurs, { displayName: (c) => c.name || c.key });
    const r = {};
    // 1) le résolveur « direct » voit bien le lien (= pourquoi le panneau affiche « relié » vert)
    r.avantDirect = !!window.FP.conducteurParBadgeUlysDirect('25004935550000009');
    // 2) délier avec la valeur réellement stockée (= b.badgeNumber que le bouton passe)
    r.rExact = window.FP.ulysApi.delier('samira', '25004935550000009');
    r.samiraSupprime = store.condBadgeUlys.samira === undefined;
    r.apresDirect = !!window.FP.conducteurParBadgeUlysDirect('25004935550000009');
    // 3) multi-badges : délier un seul badge garde l'autre
    r.rMulti = window.FP.ulysApi.delier('depot', '25004935550000010');
    r.depotReste = store.condBadgeUlys.depot;
    // 4) re-délier → plus rien → false (idempotent, pas d'erreur)
    r.rRien = window.FP.ulysApi.delier('samira', '25004935550000009');
    return r;
  });
  expect(out.avantDirect).toBe(true);        // affiché « relié » avant
  expect(out.rExact).toBe(true);             // détaché
  expect(out.samiraSupprime).toBe(true);     // entrée retirée de condBadgeUlys
  expect(out.apresDirect).toBe(false);       // n'est plus « relié »
  expect(out.rMulti).toBe(true);
  expect(out.depotReste).toBe('25004935550000011'); // l'autre badge du dépôt est conservé
  expect(out.rRien).toBe(false);             // idempotent
});
