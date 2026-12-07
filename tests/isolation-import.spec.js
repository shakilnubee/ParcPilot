// Isolation multi-sociétés — IMPORT lié à la société de DESTINATION (consigne explicite).
// Vérifie, contre le VRAI code (assets/js/supabase-client.js + app.min.js servis en statique), que :
//   A) une écriture lancée après avoir FIGÉ la société (FP.importScope.begin) reste rattachée à CETTE
//      société même si on bascule sur une autre pendant le traitement (ex. 2e onglet — localStorage partagé) ;
//   B) en vue « Toutes les sociétés » (__all__) l'import est BLOQUÉ (begin() -> null, aucun pin) ;
//   C) le chemin de stockage des pièces jointes (storageDossierSociete) suit la société figée ;
//   D) pour PXP, l'import figé étiquette explicitement 'PXP' (immunité), mais hors import on laisse
//      l'étiquette nulle (comportement historique préservé ; filterSociete traite null == 'PXP').
// Aucune donnée de prod touchée : client Supabase STUBBÉ (capture les écritures en mémoire).
const { test, expect } = require('@playwright/test');

// Stub du client Supabase + graine localStorage, injecté AVANT tout script de page.
function initStub() {
  window.__ins = [];
  const chain = (t) => ({
    insert: (x) => { window.__ins.push({ t, p: x }); return Promise.resolve({ data: [x], error: null }); },
    upsert: (x) => { window.__ins.push({ t, p: x }); return Promise.resolve({ data: [x], error: null }); },
    update: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
    delete: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
    select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }), order: () => Promise.resolve({ data: [], error: null }) }), order: () => Promise.resolve({ data: [], error: null }), maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
  });
  window.supabase = { createClient: () => ({
    from: chain,
    auth: { getUser: () => Promise.resolve({ data: { user: null } }), getSession: () => Promise.resolve({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
    storage: { from: () => ({ createSignedUrl: () => Promise.resolve({ data: null, error: null }), upload: () => Promise.resolve({ data: null, error: null }) }) },
    channel: () => ({ on: () => ({ subscribe() {} }) }),
  }) };
  try { localStorage.setItem('fp_societe', 'PXP'); localStorage.removeItem('fp_profile'); } catch (e) {}
}

test('import : la société de destination est figée et résiste au changement en cours de traitement', async ({ page }) => {
  // Page blanche nommée login.html → requireAuth() (supabase-client) est sautée (isLoginPage).
  await page.route('**/login.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><title>iso</title><body>' }));
  await page.addInitScript(initStub);
  await page.goto('/login.html', { waitUntil: 'load' });
  await page.addScriptTag({ url: '/assets/js/supabase-client.js' });
  await page.addScriptTag({ url: '/assets/js/app.min.js' });
  await page.waitForFunction(() => window.FP && FP.db && FP.importScope && FP.storageSlug);

  const r = await page.evaluate(async () => {
    const out = {}; const slug = (s) => FP.storageSlug(s);
    const socOf = (immat) => { const h = window.__ins.find(x => ((x.p.immatriculation || x.p.immat) === immat)); return h ? (h.p.societe === undefined ? null : h.p.societe) : null; };
    // A — figée à Alpha, bascule Beta pendant l'import
    window.__ins = []; FP.setActiveSociete('Alpha'); out.beginRet = FP.importScope.begin('x');
    FP.setActiveSociete('Beta');
    await FP.db.insert('vehicules', { immat: 'AA111AA' }); out.A_pinned = socOf('AA111AA');
    FP.importScope.end();
    await FP.db.insert('vehicules', { immat: 'BB222BB' }); out.A_afterEnd = socOf('BB222BB');
    // B — __all__ bloque
    FP.setActiveSociete('__all__'); out.B_block = FP.importScope.begin('x'); out.B_cur = FP.importScope.current();
    // C — chemin storage figé
    FP.setActiveSociete('Alpha'); FP.importScope.begin('x'); FP.setActiveSociete('Beta');
    out.C_pin = FP.storageDossierSociete(); out.C_expect = 'societes/' + slug('Alpha');
    FP.importScope.end(); out.C_afterEnd = FP.storageDossierSociete(); out.C_afterExpect = 'societes/' + slug('Beta');
    out.C_arg = FP.storageDossierSociete('Gamma'); out.C_argExpect = 'societes/' + slug('Gamma');
    // D — PXP figé = étiquette explicite ; hors import = nul (legacy)
    window.__ins = []; FP.setActiveSociete('PXP'); FP.importScope.begin('x'); FP.setActiveSociete('Beta');
    await FP.db.insert('vehicules', { immat: 'CC333CC' }); out.D_pxpPinned = socOf('CC333CC');
    FP.importScope.end();
    window.__ins = []; FP.setActiveSociete('PXP');
    await FP.db.insert('vehicules', { immat: 'DD444DD' }); out.D_pxpNoImport = socOf('DD444DD');
    return out;
  });

  expect(r.beginRet).toBe('Alpha');
  expect(r.A_pinned).toBe('Alpha');        // écriture figée malgré le switch vers Beta
  expect(r.A_afterEnd).toBe('Beta');       // après end(), on reprend la société active
  expect(r.B_block).toBeNull();            // __all__ : import bloqué
  expect(r.B_cur).toBeNull();              // aucun pin posé
  expect(r.C_pin).toBe(r.C_expect);        // storage figé = societes/<Alpha>
  expect(r.C_afterEnd).toBe(r.C_afterExpect);
  expect(r.C_arg).toBe(r.C_argExpect);
  expect(r.D_pxpPinned).toBe('PXP');       // PXP figé = étiquette explicite (immunité)
  expect(r.D_pxpNoImport).toBeNull();      // PXP hors import = étiquette nulle (legacy préservé)
});
