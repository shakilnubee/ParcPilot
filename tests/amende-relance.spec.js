// Relance d'amende (consigne 09/12/2026) — « Relancer » suit la DÉMARCHE EN COURS.
// Teste la SOURCE UNIQUE FP.amendeRelanceCible (app.min.js réel) :
//  payée/désignée/contestée → 'termine' ; FPS à payer → 'paiement' (jamais désignation) ;
//  à payer non-FPS → la démarche mémorisée (paiement/désignation) ; sinon 'ambigu'.
const { test, expect } = require('@playwright/test');

function initStub() {
  window.supabase = { createClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null }), order: () => Promise.resolve({ data: [] }) }), order: () => Promise.resolve({ data: [] }), maybeSingle: () => Promise.resolve({ data: null }) }), insert: () => Promise.resolve({ data: [] }), upsert: () => Promise.resolve({ data: [] }), update: () => ({ eq: () => Promise.resolve({ data: [] }) }), delete: () => ({ eq: () => Promise.resolve({ data: [] }) }) }),
    auth: { getUser: () => Promise.resolve({ data: { user: null } }), getSession: () => Promise.resolve({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    functions: { invoke: () => Promise.resolve({ data: null }) },
    storage: { from: () => ({ createSignedUrl: () => Promise.resolve({ data: null }) }) },
    channel: () => ({ on: () => ({ subscribe() {} }) }),
  }) };
  try { localStorage.setItem('fp_societe', 'PXP'); } catch (e) {}
}

test.beforeEach(async ({ page }) => {
  await page.route('**/login.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><title>am</title><body>' }));
  await page.addInitScript(initStub);
  await page.goto('/login.html', { waitUntil: 'load' });
  await page.addScriptTag({ url: '/assets/js/supabase-client.js' });
  await page.addScriptTag({ url: '/assets/js/app.min.js' });
  await page.waitForFunction(() => window.FP && FP.amendeRelanceCible && FP.amendeStatut && FP.estFps);
});

test('cible de relance selon statut / FPS / démarche mémorisée', async ({ page }) => {
  const r = await page.evaluate(() => {
    // on pilote la démarche mémorisée via un stub de FP.settings.get
    const demarche = {};
    FP.settings = FP.settings || {};
    FP.settings.get = () => ({ amendeDemarche: demarche });
    FP.settings.save = () => {};
    const cible = (a) => FP.amendeRelanceCible(a);
    const out = {};
    // payée / désignée / contestée → terminé
    out.payee = cible({ id: '1', statut: 'payée', motif: 'Excès de vitesse' });
    out.designee = cible({ id: '2', statut: 'designee', motif: 'Excès de vitesse' });
    out.contestee = cible({ id: '3', statut: 'contestee', motif: 'Excès de vitesse' });
    // FPS à payer → paiement (jamais désignation)
    out.fps = cible({ id: '4', statut: 'à payer', motif: 'Stationnement — forfait post-stationnement (FPS)' });
    // à payer non-FPS, aucune démarche → ambigu
    out.ambigu = cible({ id: '5', statut: 'à payer', motif: 'Excès de vitesse' });
    // à payer non-FPS, démarche mémorisée
    demarche['6'] = 'designation'; out.design = cible({ id: '6', statut: 'à payer', motif: 'Excès de vitesse' });
    demarche['7'] = 'paiement';    out.pay = cible({ id: '7', statut: 'à payer', motif: 'Excès de vitesse' });
    // FPS même si une désignation avait été (à tort) mémorisée → reste paiement
    demarche['8'] = 'designation'; out.fpsForce = cible({ id: '8', statut: 'à payer', motif: 'FPS' });
    return out;
  });
  expect(r.payee).toBe('termine');
  expect(r.designee).toBe('termine');
  expect(r.contestee).toBe('termine');
  expect(r.fps).toBe('paiement');
  expect(r.ambigu).toBe('ambigu');
  expect(r.design).toBe('designation');
  expect(r.pay).toBe('paiement');
  expect(r.fpsForce).toBe('paiement');
});

test('amendeDemarcheSet/Get : écrit et relit la démarche', async ({ page }) => {
  const r = await page.evaluate(() => {
    const store = { amendeDemarche: {} };
    FP.settings.get = () => store;
    FP.settings.save = (s) => { store.amendeDemarche = s.amendeDemarche; };
    FP.amendeDemarcheSet('X1', 'designation');
    const a = FP.amendeDemarcheGet('X1');
    FP.amendeDemarcheSet('X1', '');   // effacement
    const b = FP.amendeDemarcheGet('X1');
    return { a, b };
  });
  expect(r.a).toBe('designation');
  expect(r.b).toBe('');
});
