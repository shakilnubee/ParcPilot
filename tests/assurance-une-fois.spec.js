// Une facture d'assurance rangée à côté du contrat : la dépense n'est comptée qu'une fois dans le coût par véhicule, et sa taxe n'est pas
// de la TVA récupérable. Sans prime connue, c'est la facture qui compte (relecture du 26/12/2026).
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';
const S = 'SOC-A', V = (n) => ({ id: 'V-' + n, immat: 'ZZ-90' + n + '-ZZ', marque: 'MG', modele: 'HS', statut: 'actif', groupes: ['non-classe'], societe: S }), A = new Date().getFullYear();
test('facture d\'assurance : une seule fois dans le TCO, jamais dans la TVA récupérable', async ({ page, context }) => {
  page.on('pageerror', (e) => { throw e; }); const F = (id, n) => ({ id, type: 'assurance', date: A + '-01-05', vehicule_immat: 'ZZ90' + n + 'ZZ', fournisseur: 'Assurance Exemple', numero_facture: id, montant_ht: 1200, montant_tva: 228, montant_ttc: 1428, societe: S });
  await installerFausseBase(context, { profil: compte(S), tables: { vehicules: [V(1), V(2)], factures: [F('FA-1', 1), F('FA-2', 2), { ...F('FA-3', 1), type: 'entretien', montant_ht: 100, montant_tva: 20, montant_ttc: 120 }], app_settings: [{ id: S, data: { societe: { nom: S } } }], settings_items: [{ societe: S, collection: 'assurancePrimes', cle: 'ZZ-901-ZZ', valeur: { ht: null, ttc: 1428 } }] } });
  const pret = () => page.waitForFunction(() => window.FP && FP.baseLue && FP.baseLue(), null, { timeout: 15000 });
  await page.goto('/pages/statistiques.html'); await pret();
  await expect(page.locator('#tco-tbody tr', { hasText: 'ZZ-901-ZZ' }).first()).toBeAttached({ timeout: 10000 });
  await expect.poll(async () => { const l = await page.locator('#tco-tbody tr', { hasText: 'ZZ-901-ZZ' }).first().evaluate((r) => [...r.cells].map((c) => c.textContent.replace(/[^\d]/g, ''))); return [l.filter((x) => x === '1428').length, l.includes('120'), l.includes('1548') || l.length]; }, { timeout: 8000 }).toEqual([1, true, expect.anything()]);
  expect((await page.locator('#tco-tbody tr', { hasText: 'ZZ-902-ZZ' }).first().evaluate((r) => [...r.cells].map((c) => c.textContent.replace(/[^\d]/g, '')))).includes('1428')).toBe(true);
  await page.goto('/pages/factures.html'); await pret(); await expect.poll(async () => (await page.locator('#cp-tva-total').textContent()).replace(/[^\d]/g, '')).toBe('20');
});
