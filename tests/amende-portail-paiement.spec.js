// Bouton « Payer sur le site officiel » dans les e-mails de paiement/relance (consigne 14/12/2026).
// Source UNIQUE du portail = FP.portailPaiement (fiche + e-mails) ; bloc e-mail = FP._amPayBlock.
// Règles : contravention FR / FPS majoré → amendes.gouv.fr/fr/tai ; FPS non majoré → stationnement.gouv.fr/fps ;
// étranger/incertain → pas de bouton, « suivre l'avis ». Désignation → aucun bouton (géré par _amDesign, testé
// via l'absence d'appel au bloc). LECTURE SEULE : page locale (jeton factice).
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } }));
    localStorage.setItem('fp_remember_me', '1'); localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/amendes.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.FP && typeof FP.portailPaiement === 'function' && typeof FP._amPayBlock === 'function', { timeout: 15000 });
});

test('① portail : contravention FR → amendes.gouv.fr/fr/tai ; FPS non majoré → stationnement.gouv.fr/fps ; FPS majoré → tai', async ({ page }) => {
  const r = await page.evaluate(() => {
    const contrav = FP.portailPaiement({ motif: 'Excès de vitesse', numeroTelepaiement: '33312345678901' });
    const fps = FP.portailPaiement({ motif: 'Stationnement payant non réglé' });
    const fpsMaj = FP.portailPaiement({ motif: 'Forfait post-stationnement', majoree: true, montantMajore: 75 });
    const etr = FP.portailPaiement({ motif: 'Excès de vitesse', pays: 'Italie' });
    return { contrav, fps, fpsMaj, etr };
  });
  expect(r.contrav.url).toBe('https://www.amendes.gouv.fr/fr/tai');
  expect(r.contrav.certain).toBe(true);
  expect(r.fps.url).toBe('https://www.stationnement.gouv.fr/fps');
  expect(r.fps.certain).toBe(true);
  expect(r.fpsMaj.url).toBe('https://www.amendes.gouv.fr/fr/tai');   // FPS majoré → portail national
  expect(r.etr.url == null).toBe(true);                             // étranger → incertain
  expect(r.etr.certain).toBe(false);
});

test('② bloc e-mail : bouton « Payer sur le site officiel » + consigne, URL sans n° ni clé', async ({ page }) => {
  const r = await page.evaluate(() => {
    const blk = FP._amPayBlock({ motif: 'Excès de vitesse', numeroTelepaiement: '33312345678901', cle: '42' });
    return blk;
  });
  expect(r.html).toContain('Payer sur le site officiel');
  expect(r.html).toContain('https://www.amendes.gouv.fr/fr/tai');
  expect(r.html).toContain('réponds à ce mail avec le justificatif');
  // L'URL ne contient NI le n° de télépaiement NI la clé (aucun préremplissage).
  expect(r.html).not.toContain('33312345678901');
  expect(r.html).not.toContain('cle=42');
  expect(r.text).toContain('Payer sur le site officiel : https://www.amendes.gouv.fr/fr/tai');
});

test('③ portail incertain (étranger) → PAS de bouton, « suivre les modalités de l\'avis »', async ({ page }) => {
  const r = await page.evaluate(() => FP._amPayBlock({ motif: 'Excès de vitesse', pays: 'Belgique' }));
  expect(r.html).not.toContain('Payer sur le site officiel');
  expect(r.html).toContain('Suis les modalités de paiement indiquées sur l’avis joint');
  expect(r.text).toContain('Suis les modalités de paiement');
});

test('④ la désignation n\'appelle JAMAIS le bloc paiement (gardé par _amDesign dans le code)', async ({ page }) => {
  // On vérifie la PRÉSENCE du garde dans le code servi : le bloc paiement n'est calculé que si NON désignation.
  const src = await page.evaluate(async () => (await fetch('/pages/amendes.html').then(r => r.text())));
  expect(src).toContain('const _pay = _amDesign ? null : amPayBlock(a)');   // ouvrirMail : jamais pour une désignation
  expect(src).toContain('Ne paie pas cet avis');                             // le modèle de désignation garde l'avertissement
});
