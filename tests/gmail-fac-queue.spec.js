// Clôture d'un lot de factures « À vérifier (mails) » = suit UNIQUEMENT les pièces COCHÉES (la file), jamais
// toutes les factures du mail. Consigne 14/12/2026 : je coche 1 facture sur 2 → dès son enregistrement le mail
// passe « Traité » ; les pièces non cochées (même factures) ne bloquent pas. On teste le helper RÉEL
// window.__fpFacQueueState (source unique utilisée par openGmailFacture ET la clôture après enregistrement).
// LECTURE SEULE : page locale (jeton factice), aucune donnée de prod.
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } }));
    localStorage.setItem('fp_remember_me', '1'); localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/factures.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => typeof window.__fpFacQueueState === 'function', { timeout: 15000 });
});

test('1 facture cochée sur 2 : dès qu\'elle est enregistrée, le lot est clôturé (l\'autre ne bloque pas)', async ({ page }) => {
  const r = await page.evaluate(() => {
    const A = { attachmentId: 'F634' };               // la SEULE cochée (le mail a aussi F635 non cochée)
    const avant = window.__fpFacQueueState([A], []);  // rien encore fait
    const apres = window.__fpFacQueueState([A], ['F634']);  // F634 enregistrée
    return { avantAllDone: avant.allDone, avantNext: avant.next && avant.next.attachmentId, avantTotal: avant.total,
             apresAllDone: apres.allDone, apresNext: apres.next, apresDone: apres.doneInQueue };
  });
  expect(r.avantTotal).toBe(1);          // N = pièces cochées (1), pas le nombre de factures du mail (2)
  expect(r.avantAllDone).toBe(false);
  expect(r.avantNext).toBe('F634');
  expect(r.apresAllDone).toBe(true);     // la cochée faite → mail clôturé immédiatement
  expect(r.apresNext).toBe(null);
  expect(r.apresDone).toBe(1);
});

test('plusieurs cochées : le lot ne se clôt qu\'après la dernière cochée (compteur borné au lot)', async ({ page }) => {
  const r = await page.evaluate(() => {
    const q = [{ attachmentId: 'A' }, { attachmentId: 'B' }];   // 2 cochées (le mail peut en avoir 3)
    const s0 = window.__fpFacQueueState(q, []);
    const s1 = window.__fpFacQueueState(q, ['A']);              // 1re faite
    const s2 = window.__fpFacQueueState(q, ['A', 'B']);         // 2e faite
    return { t0: s0.total, done0: s0.doneInQueue, all0: s0.allDone, next1: s1.next.attachmentId, done1: s1.doneInQueue, all1: s1.allDone, all2: s2.allDone, next2: s2.next };
  });
  expect(r.t0).toBe(2); expect(r.done0).toBe(0); expect(r.all0).toBe(false);
  expect(r.next1).toBe('B'); expect(r.done1).toBe(1); expect(r.all1).toBe(false);  // « 1 sur 2 », passe à la suivante
  expect(r.all2).toBe(true); expect(r.next2).toBe(null);                           // 2 sur 2 → clôturé
});

test('des pièces faites HORS de la file (pièces non cochées) n\'empêchent pas la clôture', async ({ page }) => {
  const r = await page.evaluate(() => {
    // file = seulement B ; des entrées « done » parasites (A, C non cochées) ne doivent rien casser.
    const st = window.__fpFacQueueState([{ attachmentId: 'B' }], ['A', 'B', 'C']);
    return { all: st.allDone, total: st.total, done: st.doneInQueue };
  });
  expect(r.total).toBe(1);        // N = file cochée
  expect(r.all).toBe(true);       // B faite → clôturé, A/C ignorées
  expect(r.done).toBe(1);
});
