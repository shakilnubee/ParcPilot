// Isolation multi-sociétés — CACHE DE RÉGLAGES LIÉ AU COMPTE (incident ROASTLAND 22/12).
// Reproduit la fuite réelle : un cache localStorage `auto_flotte_settings_ROASTLAND` contaminé par des
// DONNÉES DE TRAVAIL PXP (tâches + primes d'assurance), estampillé `::soc`='ROASTLAND' (donc le garde
// société NE le purge PAS) mais appartenant à un AUTRE compte (uid différent) ou sans estampille d'uid
// (legacy). FP.settings.get() DOIT l'ignorer et le purger → aucune donnée PXP visible pour ROASTLAND.
// Garde-fou : un cache du MÊME compte (même uid) est CONSERVÉ (on ne sur-purge pas).
// Aucune donnée de prod touchée : client Supabase stubbé, tout en localStorage local au test.
const { test, expect } = require('@playwright/test');

const UID_ROASTLAND = 'uid-roastland-0001';
const UID_CEO = 'uid-ceo-9999';
const PXP_SETTINGS = {
  taches: [{ id: 't1', titre: 'Révision Jimmy' }, { id: 't2', titre: 'Révision Lucie' }],
  assurancePrimes: { 'FZ301YZ': { docUrl: '' }, 'FF304GL': { docUrl: '' } },
  societe: { nom: 'PXP' }
};

function stub() {
  window.supabase = { createClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }), order: () => Promise.resolve({ data: [], error: null }) }), order: () => Promise.resolve({ data: [], error: null }), maybeSingle: () => Promise.resolve({ data: null, error: null }) }), insert: () => Promise.resolve({ data: [], error: null }), upsert: () => Promise.resolve({ data: [], error: null }) }),
    auth: { getUser: () => Promise.resolve({ data: { user: null } }), getSession: () => Promise.resolve({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
    storage: { from: () => ({ createSignedUrl: () => Promise.resolve({ data: null, error: null }) }) },
    channel: () => ({ on: () => ({ subscribe() {} }) }),
  }) };
}

async function bootFP(page) {
  await page.route('**/login.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><title>iso</title><body>' }));
  await page.addInitScript(stub);
  await page.goto('/login.html', { waitUntil: 'load' });
  await page.addScriptTag({ url: '/assets/js/supabase-client.js' });
  await page.addScriptTag({ url: '/assets/js/app.min.js' });
  await page.waitForFunction(() => window.FP && FP.settings && typeof FP.settings.get === 'function');
}

// Pose un cache de réglages contaminé pour ROASTLAND, estampillé société=ROASTLAND + un uid donné.
async function seed(page, stampUid) {
  await page.evaluate(({ data, stampUid, UID_ROASTLAND }) => {
    localStorage.setItem('fp_societe', 'ROASTLAND');
    localStorage.setItem('fp_last_uid', UID_ROASTLAND);           // compte connecté = admin ROASTLAND
    const k = 'auto_flotte_settings_ROASTLAND';
    localStorage.setItem(k, JSON.stringify(data));
    localStorage.setItem(k + '::soc', 'ROASTLAND');                // estampille société VALIDE (ne doit pas suffire)
    if (stampUid === null) localStorage.removeItem(k + '::uid');   // cas legacy : aucune estampille d'uid
    else localStorage.setItem(k + '::uid', stampUid);              // cas compte étranger / propre
  }, { data: PXP_SETTINGS, stampUid, UID_ROASTLAND });
}

test('cache contaminé d\'un AUTRE compte (uid étranger) → purgé, aucune donnée PXP', async ({ page }) => {
  await bootFP(page);
  await seed(page, UID_CEO); // cache écrit par le CEO, lu par l'admin ROASTLAND
  const r = await page.evaluate(() => {
    const s = FP.settings.get();
    return {
      taches: Array.isArray(s.taches) ? s.taches.length : 0,
      assur: s.assurancePrimes ? Object.keys(s.assurancePrimes).length : 0,
      removed: localStorage.getItem('auto_flotte_settings_ROASTLAND') === null
    };
  });
  expect(r.taches).toBe(0);   // tâches PXP (Jimmy/Lucie) PURGÉES
  expect(r.assur).toBe(0);    // primes PXP (FZ301YZ…) PURGÉES
  expect(r.removed).toBe(true); // cache contaminé retiré
});

test('cache legacy SANS estampille d\'uid → purgé (ferme la contamination héritée)', async ({ page }) => {
  await bootFP(page);
  await seed(page, null);
  const r = await page.evaluate(() => {
    const s = FP.settings.get();
    return { taches: Array.isArray(s.taches) ? s.taches.length : 0, assur: s.assurancePrimes ? Object.keys(s.assurancePrimes).length : 0 };
  });
  expect(r.taches).toBe(0);
  expect(r.assur).toBe(0);
});

test('cache du MÊME compte (même uid) → CONSERVÉ (pas de sur-purge)', async ({ page }) => {
  await bootFP(page);
  await seed(page, UID_ROASTLAND); // écrit par le même compte que celui connecté
  const r = await page.evaluate(() => {
    const s = FP.settings.get();
    return { taches: Array.isArray(s.taches) ? s.taches.length : 0, assur: s.assurancePrimes ? Object.keys(s.assurancePrimes).length : 0 };
  });
  expect(r.taches).toBe(2);   // données du compte lui-même conservées
  expect(r.assur).toBe(2);
});
