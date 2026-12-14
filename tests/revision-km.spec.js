// Km « à la dernière révision » repris de la facture-révision (consigne 14/12/2026, cas Kadjar GH-994-AR).
// Bug : à l'import d'une facture de révision, FP.applyFactureToVehicule mettait à jour la DATE et le km relevé
// mais PAS settings.revisionKmRef → une vieille réf (138 400) restait prioritaire sur le km de la facture
// (140 485) et faussait « dernière révision à X km » + « prochaine révision ». On teste la SOURCE UNIQUE
// réellement utilisée en prod : FP.applyFactureToVehicule + FP.kmRevision + FP.derniereRevision.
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
  await page.goto('/pages/vehicules.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.FP && typeof FP.applyFactureToVehicule === 'function' && typeof FP.derniereRevision === 'function' && typeof FP.setRevisionKmRef === 'function', { timeout: 15000 });
});

test('① facture-révision avec km fiable → cale revisionKmRef sur le km de la facture (140 485, pas l\'ancien 138 400)', async ({ page }) => {
  const r = await page.evaluate(() => {
    const s = FP.settings.get(); s.revisionKmRef = Object.assign({}, s.revisionKmRef, { V1: 138400 }); s.revisionOverride = {}; FP.settings.save(s);
    const v = { id: 'V1', immat: 'GH-994-AR', km: 147000, kmDernierReleve: 138400, derniereRevision: '2026-06-01' };
    const fac = { id: 'F1', vehiculeImmat: 'GH994AR', date: '2026-12-13', km: 140485, type: 'entretien', description: 'Revision + pneus AV/AR' };
    FP.applyFactureToVehicule(fac, [v]);
    const kmRef = (FP.settings.get().revisionKmRef || {}).V1;
    const dr = FP.derniereRevision(v, [fac]);
    return { kmRef, drDate: dr.date, drKm: dr.km, drAV: !!dr.kmAVerifier, vKm: v.km, vKmReleve: v.kmDernierReleve, vRev: v.derniereRevision };
  });
  expect(r.kmRef).toBe(140485);          // réf calée sur la facture (plus l'ancien 138 400)
  expect(r.drDate).toBe('2026-12-13');   // dernière révision = date facture
  expect(r.drKm).toBe(140485);           // km à la révision = celui de la facture
  expect(r.drAV).toBe(false);
  expect(r.vKm).toBe(147000);            // compteur NON abaissé (reste 147 000)
  expect(r.vKmReleve).toBe(140485);      // dernier relevé = km facture
});

test('② facture-révision plus récente SANS km lisible → efface la réf (« km à vérifier », jamais l\'ancien km)', async ({ page }) => {
  const r = await page.evaluate(() => {
    const s = FP.settings.get(); s.revisionKmRef = Object.assign({}, s.revisionKmRef, { V2: 138400 }); s.revisionOverride = {}; FP.settings.save(s);
    const v = { id: 'V2', immat: 'AA-111-BB', km: 150000, kmDernierReleve: 138400, derniereRevision: '2026-06-01' };
    const fac = { id: 'F2', vehiculeImmat: 'AA111BB', date: '2026-12-13', km: null, type: 'entretien', description: 'Revision constructeur' };
    FP.applyFactureToVehicule(fac, [v]);
    const kmRef = (FP.settings.get().revisionKmRef || {}).V2;
    const dr = FP.derniereRevision(v, [fac]);
    return { kmRef, drDate: dr.date, drKm: dr.km, drAV: !!dr.kmAVerifier };
  });
  expect(r.kmRef == null).toBe(true);    // réf effacée (plus de 138 400 trompeur)
  expect(r.drDate).toBe('2026-12-13');
  expect(r.drKm == null).toBe(true);     // km inconnu → null
  expect(r.drAV).toBe(true);             // → « Kilométrage à vérifier »
});

test('③ facture de PNEUS seule → ne touche ni la révision ni revisionKmRef', async ({ page }) => {
  const r = await page.evaluate(() => {
    const s = FP.settings.get(); s.revisionKmRef = Object.assign({}, s.revisionKmRef, { V3: 138400 }); s.revisionOverride = {}; FP.settings.save(s);
    const v = { id: 'V3', immat: 'CC-222-DD', km: 150000, kmDernierReleve: 138400, derniereRevision: '2026-06-01' };
    const fac = { id: 'F3', vehiculeImmat: 'CC222DD', date: '2026-12-13', km: 145000, type: 'pneus', description: 'Remplacement 4 pneus Bridgestone' };
    FP.applyFactureToVehicule(fac, [v]);
    const kmRef = (FP.settings.get().revisionKmRef || {}).V3;
    const dr = FP.derniereRevision(v, [fac]);
    return { kmRef, drDate: dr.date, dChgtPneus: v.dateChangementPneus };
  });
  expect(r.kmRef).toBe(138400);          // réf révision INCHANGÉE (un pneu n'est pas une révision)
  expect(r.drDate).toBe('2026-06-01');   // dernière révision inchangée (pas de facture-révision)
  expect(r.dChgtPneus).toBe('2026-12-13'); // mais la date pneus, elle, est bien reprise
});

test('④ facture MIXTE (révision + pneus) → met à jour révision ET pneus en une seule facture', async ({ page }) => {
  const r = await page.evaluate(() => {
    const s = FP.settings.get(); s.revisionKmRef = {}; s.revisionOverride = {}; FP.settings.save(s);
    const v = { id: 'V4', immat: 'EE-333-FF', km: 0, kmDernierReleve: 0, derniereRevision: null };
    const fac = { id: 'F4', vehiculeImmat: 'EE333FF', date: '2026-12-13', km: 140485, type: 'entretien', description: 'Revision + pneus AV/AR' };
    FP.applyFactureToVehicule(fac, [v]);
    return { rev: v.derniereRevision, pneus: v.dateChangementPneus, kmRef: (FP.settings.get().revisionKmRef || {}).V4, drKm: FP.derniereRevision(v, [fac]).km };
  });
  expect(r.rev).toBe('2026-12-13');      // révision reprise
  expect(r.pneus).toBe('2026-12-13');    // pneus repris (même facture)
  expect(r.kmRef).toBe(140485);          // km à la révision calé
  expect(r.drKm).toBe(140485);
});
