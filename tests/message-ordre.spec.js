// Ordre des paragraphes d'un message conducteur (consigne 09/12/2026) — teste le VRAI code servi
// (assets/js/supabase-client.js + app.min.js) : FP.composerMsgConducteur + FP.fillTags + FP.MAIL_DEFAUT.
// Règle : salutation + infos principales → infos PRATIQUES (lieu/horaire) → NOTE → FORMULE DE FIN du modèle.
// AUCUNE donnée de prod : client Supabase stubbé.
const { test, expect } = require('@playwright/test');

function initStub() {
  window.supabase = { createClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }), order: () => Promise.resolve({ data: [], error: null }) }), order: () => Promise.resolve({ data: [], error: null }), maybeSingle: () => Promise.resolve({ data: null, error: null }) }), insert: () => Promise.resolve({ data: [], error: null }), upsert: () => Promise.resolve({ data: [], error: null }), update: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }), delete: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) }),
    auth: { getUser: () => Promise.resolve({ data: { user: null } }), getSession: () => Promise.resolve({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
    storage: { from: () => ({ createSignedUrl: () => Promise.resolve({ data: null, error: null }), upload: () => Promise.resolve({ data: null, error: null }) }) },
    channel: () => ({ on: () => ({ subscribe() {} }) }),
  }) };
  try { localStorage.setItem('fp_societe', 'PXP'); localStorage.removeItem('fp_profile'); } catch (e) {}
}

test.beforeEach(async ({ page }) => {
  await page.route('**/login.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><title>msg</title><body>' }));
  await page.addInitScript(initStub);
  await page.goto('/login.html', { waitUntil: 'load' });
  await page.addScriptTag({ url: '/assets/js/supabase-client.js' });
  await page.addScriptTag({ url: '/assets/js/app.min.js' });
  await page.waitForFunction(() => window.FP && FP.composerMsgConducteur && FP.fillTags && FP.MAIL_DEFAUT);
});

test('RDV garage : Lieu + note AVANT la formule de fin (cas carrosserie de la capture)', async ({ page }) => {
  const msg = await page.evaluate(() => FP.composerMsgConducteur(
    FP.MAIL_DEFAUT.rdvgarage,
    { prenom: 'Ilhem', immat: 'HL-832-TL', motif: 'Carrosserie', date: '14 déc. 2026' },
    { infos: ['Lieu : RDV au siège'], note: 'Ilhem, si tu peux venir entre 9h et 9h30 au HQ.', avecFin: true }
  ));
  const iMotif = msg.indexOf('Motif : Carrosserie');
  const iLieu = msg.indexOf('Lieu : RDV au siège');
  const iNote = msg.indexOf('venir entre 9h et 9h30');
  const iRappel = msg.indexOf('rappel la veille');
  const iQuestion = msg.indexOf('moindre question');
  // Ordre STRICT : Motif < Lieu < Note < « rappel la veille » < « moindre question »
  expect(iMotif).toBeGreaterThan(-1);
  expect(iLieu).toBeGreaterThan(iMotif);
  expect(iNote).toBeGreaterThan(iLieu);
  expect(iRappel).toBeGreaterThan(iNote);        // la formule de fin vient APRÈS lieu + note (le bug corrigé)
  expect(iQuestion).toBeGreaterThan(iRappel);
  // Le message se TERMINE par les 2 phrases de fin, dans l'ordre.
  expect(msg.trimEnd().endsWith('Et n’hésite pas si tu as la moindre question !') || msg.trimEnd().endsWith("Et n'hésite pas si tu as la moindre question !")).toBe(true);
  expect(msg).not.toContain('{infos}');
});

test('RDV garage SANS lieu ni note : message propre (pas de {infos}, pas de double saut)', async ({ page }) => {
  const msg = await page.evaluate(() => FP.composerMsgConducteur(
    FP.MAIL_DEFAUT.rdvgarage, { prenom: 'Alex', immat: 'AA-123-AA', motif: 'Révision', date: '05/10/2026' }, {}
  ));
  expect(msg).not.toContain('{infos}');
  expect(msg).not.toMatch(/\n\n\n/);
  // Motif directement suivi (ligne vide) de la formule de fin.
  expect(msg).toContain('Motif : Révision');
  expect(msg.indexOf('rappel la veille')).toBeGreaterThan(msg.indexOf('Motif : Révision'));
});

test('fillTags neutralise {infos} quand non fourni (parcours fiche véhicule)', async ({ page }) => {
  const msg = await page.evaluate(() => FP.fillTags(FP.MAIL_DEFAUT.rdvgarage, { prenom: 'Sam', immat: 'BB-222-BB', motif: 'Pneus', date: '01/02/2026' }));
  expect(msg).not.toContain('{infos}');
  expect(msg).toContain('Motif : Pneus');
});

test('Demande de RDV : lieu + note AVANT « Merci à toi ! »', async ({ page }) => {
  const msg = await page.evaluate(() => FP.composerMsgConducteur(
    FP.MAIL_DEFAUT.demandeRdv, { prenom: 'Léa', immat: 'CC-333-CC', motif: 'Révision' },
    { infos: ['Lieu : Garage Nord'], note: 'Dispo le matin de préférence.', avecFin: true }
  ));
  const iLieu = msg.indexOf('Lieu : Garage Nord');
  const iNote = msg.indexOf('Dispo le matin');
  const iMerci = msg.indexOf('Merci à toi');
  expect(iLieu).toBeGreaterThan(-1);
  expect(iNote).toBeGreaterThan(iLieu);
  expect(iMerci).toBeGreaterThan(iNote);   // la formule de fin reste la dernière
});

test('Message SIMPLE (sans formule de fin) : lieu + note à la suite', async ({ page }) => {
  const msg = await page.evaluate(() => {
    const base = 'Bonjour Max,\n\nIntervention à prévoir\nVéhicule : DD-444-DD';
    return FP.composerMsgConducteur(base, {}, { infos: ['Lieu : Dépôt'], note: 'Merci de confirmer.', avecFin: false });
  });
  const iVeh = msg.indexOf('Véhicule : DD-444-DD');
  const iLieu = msg.indexOf('Lieu : Dépôt');
  const iNote = msg.indexOf('Merci de confirmer');
  expect(iLieu).toBeGreaterThan(iVeh);
  expect(iNote).toBeGreaterThan(iLieu);
});

test('Ancien modèle personnalisé (sans {infos}) : lieu + note insérés AVANT la formule de fin', async ({ page }) => {
  const msg = await page.evaluate(() => {
    const custom = 'Bonjour {prenom},\n\nRendez-vous pour {immat} le {date}.\nMotif : {motif}\n\nÀ très vite ! 🙂';
    return FP.composerMsgConducteur(custom, { prenom: 'Zoé', immat: 'EE-555-EE', motif: 'CT', date: '03/03/2026' },
      { infos: ['Lieu : Centre CT'], note: 'Apporte la carte grise.', avecFin: true });
  });
  const iMotif = msg.indexOf('Motif : CT');
  const iLieu = msg.indexOf('Lieu : Centre CT');
  const iNote = msg.indexOf('Apporte la carte grise');
  const iFin = msg.indexOf('À très vite');
  expect(iLieu).toBeGreaterThan(iMotif);
  expect(iNote).toBeGreaterThan(iLieu);
  expect(iFin).toBeGreaterThan(iNote);   // formule de fin conservée en dernier
});
