// Factures — filtres MULTI-sélection (catégories + types d'intervention).
// Vérifie la sémantique demandée : aucune valeur = tout ; OU dans une famille ; ET entre familles ;
// et surtout une facture à PLUSIEURS interventions apparaît UNE SEULE fois (pas de double comptage).
// Teste le VRAI filtered() de la page via le hook window.__fpTest.facFilter (jeu de données injecté).
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

const ROWS = [
  { fileId: 'A', type: 'entretien', date: '2026-05-01', interventions: [{ type: 'revision' }, { type: 'pneus' }] },
  { fileId: 'B', type: 'réparation', date: '2026-05-02', interventions: [{ type: 'freins' }] },
  { fileId: 'C', type: 'achat', date: '2026-05-03', interventions: [] },
  { fileId: 'D', type: 'entretien', date: '2026-05-04', interventions: [{ type: 'pneus' }] },
];
const run = (page, opts) => page.evaluate(({ rows, o }) => window.__fpTest.facFilter(rows, o).slice().sort(), { rows: ROWS, o: opts });

test('filtres multi catégories + interventions : OU / ET / pas de double comptage', async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/factures.html', { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => window.__fpTest && typeof window.__fpTest.facFilter === 'function', { timeout: 20000 });

  // Aucune valeur cochée = toutes les lignes.
  expect(await run(page, {})).toEqual(['A', 'B', 'C', 'D']);

  // Catégorie seule : entretien-reparation → A, B, D (pas l'achat C).
  expect(await run(page, { types: ['entretien-reparation'] })).toEqual(['A', 'B', 'D']);

  // Catégories multiples = OU dans la famille : entretien-reparation OU achat → tout.
  expect(await run(page, { types: ['entretien-reparation', 'achat'] })).toEqual(['A', 'B', 'C', 'D']);

  // Intervention « pneus » → A et D, chacune UNE seule fois (A a aussi révision, pas de doublon).
  expect(await run(page, { intervs: ['pneus'] })).toEqual(['A', 'D']);

  // Deux interventions cochées (révision OU pneus) : A matche sur les deux mais n'apparaît qu'UNE fois.
  expect(await run(page, { intervs: ['revision', 'pneus'] })).toEqual(['A', 'D']);

  // ET entre familles : achat ET pneus → aucune (l'achat C n'a pas d'intervention pneus).
  expect(await run(page, { types: ['achat'], intervs: ['pneus'] })).toEqual([]);

  // ET entre familles cohérent : entretien-reparation ET freins → B seulement.
  expect(await run(page, { types: ['entretien-reparation'], intervs: ['freins'] })).toEqual(['B']);
});
