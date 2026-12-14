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

test('② bloc e-mail : bouton CENTRÉ + réfs télépaiement (n° + clé) sélectionnables, hors URL', async ({ page }) => {
  const r = await page.evaluate(() => {
    const blk = FP._amPayBlock({ motif: 'Excès de vitesse', numeroTelepaiement: '33312345678901', cle: '42' });
    return blk;
  });
  expect(r.html).toContain('Payer sur le site officiel');
  expect(r.html).toContain('https://www.amendes.gouv.fr/fr/tai');
  expect(r.html).toContain('réponds à ce mail avec le justificatif');
  // Bouton CENTRÉ (conteneur text-align:center).
  expect(r.html).toMatch(/text-align:center[^>]*>\s*<a [^>]*>Payer sur le site officiel/);
  // Réfs affichées (n° fiable, 14 chiffres) : n° FORMATÉ + clé, texte sélectionnable (user-select:all).
  expect(r.html).toContain('N° de télépaiement');
  expect(r.html).toContain('3331 2345 6789 01');   // formaté par fmtTel
  expect(r.html).toContain('Clé de télépaiement');
  expect(r.html).toContain('user-select:all');
  expect(r.text).toContain('N° de télépaiement : 3331 2345 6789 01');
  expect(r.text).toContain('Clé de télépaiement : 42');
  // L'URL ne contient NI le n° (brut) NI la clé (aucun préremplissage).
  expect(r.html).not.toContain('tai?');
  expect(r.html).not.toContain('cle=42');
  expect(r.text).toContain('Payer sur le site officiel : https://www.amendes.gouv.fr/fr/tai');
});

test('②bis réfs : n° DOUTEUX (mauvais format) → PAS de numéro affiché, renvoi à l\'avis', async ({ page }) => {
  const r = await page.evaluate(() => FP._amPayBlock({ motif: 'Excès de vitesse', numeroTelepaiement: '12345' }));
  expect(r.html).toContain('Payer sur le site officiel');          // bouton toujours là
  expect(r.html).not.toContain('1234 5');                          // on n'affiche JAMAIS un n° douteux
  expect(r.html).not.toContain('12345');
  expect(r.html).toContain('figurent sur l’avis joint');           // on dit où le trouver
});

test('②ter réfs : n° ABSENT → renvoi à l\'avis, pas de ligne « N° de télépaiement »', async ({ page }) => {
  const r = await page.evaluate(() => FP._amPayBlock({ motif: 'Excès de vitesse' }));
  expect(r.html).not.toContain('N° de télépaiement :');
  expect(r.html).toContain('figurent sur l’avis joint');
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
