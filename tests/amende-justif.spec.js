// Rattachement d'un justificatif de PAIEMENT à une amende (consigne 09/12/2026), depuis « À vérifier ».
// Teste la SOURCE UNIQUE de décision réellement utilisée en prod : FP._amJustifVerdict (dans pages/amendes.html),
// qui tranche entre :
//   • 'full'     → règlement intégral prouvé → l'amende passe « payée » + relances arrêtées ;
//   • 'review'   → partiel / illisible / pas une preuve → reçu joint + « Paiement à vérifier » (reste « à payer ») ;
//   • 'mismatch' → le reçu porte un AUTRE n° d'avis → corriger le rattachement avant de continuer.
// LECTURE SEULE : page chargée en local (jeton factice), aucune donnée de prod touchée.
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/amendes.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.FP && typeof FP._amJustifVerdict === 'function', { timeout: 15000 });
});

test('① reçu VALIDE (paiement intégral) → « full » (→ amende payée, relances arrêtées)', async ({ page }) => {
  const r = await page.evaluate(() => {
    const avis = '3872946360', base = 45;
    return {
      exact: FP._amJustifVerdict({ estPaiement: true, montantPaye: 45, numeroAvis: avis }, base, avis).kind,
      trop:  FP._amJustifVerdict({ estPaiement: true, montantPaye: 60, numeroAvis: avis }, base, avis).kind,   // payé ≥ dû
      centime: FP._amJustifVerdict({ estPaiement: true, montantPaye: 44.6, numeroAvis: avis }, base, avis).kind, // tolérance 0,5 €
    };
  });
  expect(r.exact).toBe('full');
  expect(r.trop).toBe('full');
  expect(r.centime).toBe('full');
});

test('② PDF AMBIGU → « review » (reçu joint, « Paiement à vérifier », reste à payer)', async ({ page }) => {
  const r = await page.evaluate(() => {
    const base = 45;
    const illisible = FP._amJustifVerdict({ estPaiement: true, montantPaye: null, numeroAvis: null }, base, '3872946360');
    const partiel   = FP._amJustifVerdict({ estPaiement: true, montantPaye: 20, numeroAvis: null }, base, '3872946360');
    const pasPreuve = FP._amJustifVerdict({ estPaiement: false, montantPaye: null, numeroAvis: null }, base, '3872946360');
    return { illisible, partiel, pasPreuve };
  });
  expect(r.illisible.kind).toBe('review');
  expect(r.illisible.reason).toContain('illisible');
  expect(r.partiel.kind).toBe('review');
  expect(r.partiel.reason).toContain('à vérifier');     // « montant à vérifier — payé 20 €, avis affiche 45 € » (pas de « reste »)
  expect(r.partiel.paye).toBe(20);                       // on CONSERVE le montant réellement payé
  expect(r.pasPreuve.kind).toBe('review');
  expect(r.pasPreuve.reason).toContain('prouve');       // le document ne prouve pas un règlement
});

test('⑤ FPS : reçu « préfixe + n° d\'avis » + clé séparée → RAPPROCHE le bon avis (pas de mismatch, pas de boucle)', async ({ page }) => {
  // Cas réel Daniel DIKOUME : reçu stationnement.gouv.fr = « 2193005140011 261330666036 » + clé « 90 » ;
  // l'amende PP porte « 26 1 330 666 036 90 ». Le CŒUR de l'avis (261330666036) est commun → rapprochement OK.
  const r = await page.evaluate(() => {
    const avisAmende = '26 1 330 666 036 90', base = 34;
    return {
      // reçu : n° d'avis = préfixe de paiement + cœur d'avis, clé lue séparément
      avecCle: FP._amJustifVerdict({ estPaiement: true, montantPaye: 24, numeroAvis: '2193005140011261330666036', cleTelepaiement: '90' }, base, avisAmende),
      // même cas mais la clé n'a pas été lue sur le reçu → le cœur d'avis (12 ch.) suffit
      sansCle: FP._amJustifVerdict({ estPaiement: true, montantPaye: 24, numeroAvis: '2193005140011261330666036', cleTelepaiement: null }, base, avisAmende),
      // un VRAI autre avis (aucun cœur commun) → mismatch (on ne rattache pas à tort)
      autre: FP._amJustifVerdict({ estPaiement: true, montantPaye: 24, numeroAvis: '2193005140011999888777666', cleTelepaiement: '12' }, base, avisAmende),
    };
  });
  // rapprochement reconnu → PAS de mismatch ; montant payé (24) < dû (34) → « à vérifier » + montant conservé
  expect(r.avecCle.kind).toBe('review');
  expect(r.avecCle.reason).toContain('à vérifier');
  expect(r.avecCle.paye).toBe(24);
  expect(r.sansCle.kind).toBe('review');     // le cœur d'avis seul (≥ 10 ch.) suffit à rapprocher
  expect(r.sansCle.paye).toBe(24);
  expect(r.autre.kind).toBe('mismatch');     // aucun cœur commun → on bloque bien
});

test('⑥ anti-boucle : finalizeJustif ne repropose PAS de corriger quand l\'amende a été choisie (picked)', async ({ page }) => {
  // Le garde « picked » (choix explicite via justifPicker) évite la boucle mismatch → confirm → picker → mismatch.
  const src = await page.evaluate(async () => (await fetch('/pages/amendes.html').then(r => r.text())));
  expect(src).toContain('finalizeJustif = async (a, file, picked)');   // le flag est bien propagé
  expect(src).toContain('verdict.kind === \'mismatch\' && !picked');    // on ne propose de corriger qu'au 1er passage auto
  expect(src).toContain('applyTo(a, file, true)');                      // le picker marque le choix comme explicite
});

test('③ AUTRE n° d\'avis → « mismatch » (corriger le rattachement) ; accents/espaces/casse tolérés', async ({ page }) => {
  const r = await page.evaluate(() => {
    const base = 45;
    const autre = FP._amJustifVerdict({ estPaiement: true, montantPaye: 45, numeroAvis: '9999999999' }, base, '3872946360');
    // Même avis écrit avec des espaces → PAS un mismatch (normalisation).
    const memeEspaces = FP._amJustifVerdict({ estPaiement: true, montantPaye: 45, numeroAvis: '387 294 6360' }, base, '3872946360');
    // Pas de n° lu sur le reçu → on NE bloque pas (on tranche sur le montant).
    const sansAvis = FP._amJustifVerdict({ estPaiement: true, montantPaye: 45, numeroAvis: null }, base, '3872946360');
    return { autre, memeEspaces, sansAvis };
  });
  expect(r.autre.kind).toBe('mismatch');
  expect(r.autre.avis).toBe('9999999999');
  expect(r.memeEspaces.kind).toBe('full');
  expect(r.sansAvis.kind).toBe('full');
});

test('④ anti-doublon : le garde « déjà payée + reçu joint » est présent dans finalizeJustif', async ({ page }) => {
  // On vérifie la PRÉSENCE du garde idempotent (un double-clic / une reprise ne recrée pas un 2e paiement
  // ni une 2e copie du reçu). Le garde vit dans finalizeJustif ; on le contrôle par le code servi.
  const src = await page.evaluate(async () => (await fetch('/pages/amendes.html').then(r => r.text())));
  expect(src).toContain('a.justifUrl && isPaid');                 // garde anti-doublon
  expect(src).toContain('Reçu déjà rattaché');                    // message idempotent
});
