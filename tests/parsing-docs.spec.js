// Tests de PARSING de documents (« LIRE, JAMAIS DEVINER ») — Parc Pilot.
// On charge la page réelle (parseurs inline dans leur closure) et on exerce le parseur sur un TEXTE
// de référence anonymisé (comme l'OCR d'un PDF). On verrouille les règles qui ont déjà causé des bugs :
//   - avis ANTAI : montant = MINORÉ (jamais le majoré) ; « amende forfaitaire majorée » de la grille
//     n'est PAS un avis de majoration ; plaque lue.
//   - facture : triplet auto-vérifiant HT + TVA = TTC.
import { test, expect } from '@playwright/test';
import fs from 'fs';

// Playwright lance depuis la racine du dépôt → chemin relatif direct vers les fixtures.
const fixture = (name) => fs.readFileSync('tests/fixtures/' + name, 'utf8');

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

test('avis ANTAI — montant minoré (jamais le majoré), pas de fausse majoration, plaque lue', async ({ page }) => {
  const txt = fixture('avis-antai.txt');
  await page.addInitScript(AUTH);
  await page.goto('/pages/amendes.html', { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => window.__fpTest && typeof window.__fpTest.parseAvis === 'function', { timeout: 20000 });
  const out = await page.evaluate((t) => window.__fpTest.parseAvis(t), txt);

  expect(out.montant, 'montant = minoré (45), JAMAIS le majoré (180)').toBe(45);
  expect(out.isMajoration, '« amende forfaitaire majorée » de la grille ≠ avis de majoration').toBe(false);
  expect(out.immat, 'plaque lue et normalisée').toBe('AA-123-AA');
  // numéro de télépaiement lu (chiffres), clé lue
  expect(String(out.numeroTelepaiement || '').replace(/\D/g, '')).toContain('3333859322');
  expect(out.cle).toBe('42');
});

test('facture entretien — triplet HT + TVA = TTC auto-vérifié', async ({ page }) => {
  const txt = fixture('facture-entretien.txt');
  await page.addInitScript(AUTH);
  await page.goto('/pages/factures.html', { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => window.__fpTest && typeof window.__fpTest.deriveTotals === 'function', { timeout: 20000 });
  const t = await page.evaluate((x) => window.__fpTest.deriveTotals(x), txt);

  expect(t, 'un triplet cohérent doit être trouvé').not.toBeNull();
  expect(t.ht).toBeCloseTo(307.41, 2);
  expect(t.tva).toBeCloseTo(64.54, 2);
  expect(t.ttc).toBeCloseTo(371.95, 2);
  expect(Math.abs(t.ht + t.tva - t.ttc), 'HT + TVA = TTC (tolérance 2 cts)').toBeLessThanOrEqual(0.02);
});
