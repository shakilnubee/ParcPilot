// Relevés KM déplacés de Sinistres → « Contrôle des consommations → Suivi des relevés » (14/12).
// FP.releveKmInbox (app.js) lit declarations_conducteur type='km' et les rend dans Contrôle, avec
// statut (traité / à traiter) et « Voir le véhicule ». LECTURE SEULE : page locale, Supabase stubé.
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } }));
    localStorage.setItem('fp_remember_me', '1'); localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/controle.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.FP && FP.releveKmInbox && typeof FP.releveKmInbox.mount === 'function', { timeout: 15000 });
});

test('① l\'inbox KM rend les relevés reçus (plaque, tag « Relevé KM », action traité)', async ({ page }) => {
  const html = await page.evaluate(async () => {
    window.FP_DATA = window.FP_DATA || {};
    FP_DATA.vehicules = [{ id: 'V1', immat: 'HL-724-CD', marque: 'Hyundai', modele: 'Tucson', chauffeur: 'Ahmed' }];
    // Stub de la chaîne Supabase utilisée par mount() : from().select().eq().order() → {data,error}.
    const rows = [
      { id: 'K1', type: 'km', societe: 'PXP', plaque: 'HL724CD', statut: 'nouveau', description: '128 400 km', date_incident: '2026-12-10', created_at: '2026-12-10T08:00:00Z', photos: [] },
      { id: 'K2', type: 'km', societe: 'PXP', plaque: 'HL724CD', statut: 'traite', description: '120 000 km', created_at: '2026-11-01T08:00:00Z', photos: [] }
    ];
    const res = { data: rows, error: null };
    const chain = { select() { return this; }, eq() { return this; }, order() { return Promise.resolve(res); } };
    FP.supabase = FP.supabase || {}; FP.supabase.from = () => chain;
    const box = document.createElement('div'); document.body.appendChild(box);
    await FP.releveKmInbox.mount(box);
    await new Promise(r => setTimeout(r, 50));
    return box.innerHTML;
  });
  expect(html).toContain('Relevés KM reçus');
  expect(html).toContain('HL-724-CD');              // plaque formatée (ou brute) présente
  expect(html).toContain('📸 Relevé KM');
  expect(html).toContain('128 400 km');             // le relevé non traité
  expect(html).toContain('Marquer traité');         // action sur le non-traité
  expect(html).toContain('Voir le véhicule');
  // Par défaut seuls les « à traiter » sont affichés → le traité K2 (120 000) n'apparaît pas tant qu'on ne déplie pas.
  expect(html).not.toContain('120 000 km');
  expect(html).toContain('Voir les traités (1)');
});

test('② aucun relevé KM → pas d\'encart (le Suivi des relevés reste seul en dessous)', async ({ page }) => {
  const html = await page.evaluate(async () => {
    const chain = { select() { return this; }, eq() { return this; }, order() { return Promise.resolve({ data: [], error: null }); } };
    FP.supabase = FP.supabase || {}; FP.supabase.from = () => chain;
    const box = document.createElement('div'); document.body.appendChild(box);
    await FP.releveKmInbox.mount(box);
    await new Promise(r => setTimeout(r, 40));
    return box.innerHTML;
  });
  expect(html.trim()).toBe('');   // vide : pas d'encart parasite
});
