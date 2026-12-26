// Relevés KM reçus des conducteurs, affichés dans « Contrôle → Relevé KM » (FP.releveKmInbox, table declarations_conducteur) :
// ceux de la société ouverte, « à traiter » d'abord, avec le véhicule et l'action « Marquer traité ».
import { test, expect } from '@playwright/test';
import { installerFausseBase } from './fixtures/fausse-base.js';

const releve = (o) => ({ type: 'km', societe: 'PXP', plaque: 'ZA901ZA', statut: 'nouveau', photos: [], created_at: '2026-12-10T08:00:00Z', ...o });
async function encart(page, lignes) {
  const base = await installerFausseBase(page.context(), { active: 'PXP', tables: { vehicules: [{ id: 'V1', immat: 'ZA-901-ZA', marque: 'Fiat', modele: 'Panda', chauffeur: 'Bob', groupes: ['non-classe'] }], declarations_conducteur: lignes } });
  await page.goto('/pages/controle.html'); await page.waitForFunction(() => window.FP && FP.depart, null, { timeout: 15000 });
  const html = await page.evaluate(async () => { const box = document.createElement('div'); box.id = 'essai'; document.querySelector('main').prepend(box); await FP.releveKmInbox.mount(box); await new Promise((r) => setTimeout(r, 60)); return box.innerHTML; });
  return { base, html, box: page.locator('#essai') };
}

test('les relevés reçus : plaque, « à traiter » d\'abord, et « Marquer traité » est enregistré', async ({ page }) => {
  const { base, html, box } = await encart(page, [releve({ id: 'K1', description: '128 400 km' }), releve({ id: 'K2', statut: 'traite', description: '120 000 km', created_at: '2026-11-01T08:00:00Z' }), releve({ id: 'K3', societe: 'SOC-B', plaque: 'ZB902ZB', description: '55 555 km' }), releve({ id: 'S1', type: 'sinistre', description: 'accrochage' })]);
  for (const t of ['Relevés KM reçus', 'ZA-901-ZA', '📸 Relevé KM', '128 400 km', 'Marquer traité', 'Voir le véhicule', 'Voir les traités (1)']) expect(html).toContain(t);
  expect(html).not.toContain('120 000 km');                              // déjà traité : replié
  expect(html, 'relevé d\'une autre société').not.toMatch(/55 555 km|ZB-?902-?ZB/); expect(html).not.toContain('accrochage');
  await box.getByText('Marquer traité').first().click(); await expect.poll(() => base.table('declarations_conducteur').find((l) => l.id === 'K1').statut).toBe('traite');
  expect(base.table('declarations_conducteur').find((l) => l.id === 'K3').statut).toBe('nouveau');
});

test('aucun relevé reçu → aucun encart', async ({ page }) => { expect((await encart(page, [])).html.trim()).toBe(''); });
