// « Enregistrer l'entretien uniquement » — INTERVENTIONS (entretien sans facture, inclus au leasing).
// Consigne 14/12/2026 : garder date/km/garage/travaux dans le carnet SANS créer de facture, SANS impact
// KPI/dépenses/TCO. On teste les helpers canoniques réellement utilisés (FP.interventions,
// applyInterventionToVehicule, carnetEntretien, derniereRevision) via le navigateur (app.js = IIFE).
// LECTURE SEULE : page locale (jeton factice), aucune donnée de prod, écritures réseau avortées (optimiste).
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } }));
    localStorage.setItem('fp_remember_me', '1'); localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/vehicules.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.FP && FP.interventions && typeof FP.applyInterventionToVehicule === 'function' && typeof FP.carnetEntretien === 'function', { timeout: 15000 });
});

test('① une intervention incluse met à jour révision (date + km) SANS créer de facture', async ({ page }) => {
  const r = await page.evaluate(() => {
    window.FP_DATA = window.FP_DATA || {}; FP_DATA.interventions = []; FP_DATA.vehicules = FP_DATA.vehicules || [];
    const s = FP.settings.get(); s.revisionKmRef = {}; s.revisionOverride = {}; FP.settings.save(s);
    const v = { id: 'VL', immat: 'BB-200-BB', km: 30000, kmDernierReleve: 25000, derniereRevision: '2026-01-01' };
    FP_DATA.vehicules = [v];
    const it = { id: 'INT-1', immat: 'BB200BB', date: '2026-12-10', km: 31000, garage: 'Ayvens', travaux: 'Révision constructeur', revision: true, pneus: false, source: 'leasing-inclus' };
    FP_DATA.interventions.push(it);
    FP.applyInterventionToVehicule(it, [v]);
    const dr = FP.derniereRevision(v, []);
    return { rev: v.derniereRevision, kmRef: (FP.settings.get().revisionKmRef || {}).VL, drDate: dr.date, drKm: dr.km, drInter: !!dr.intervention, vKmReleve: v.kmDernierReleve };
  });
  expect(r.rev).toBe('2026-12-10');     // dernière révision calée sur l'intervention
  expect(r.kmRef).toBe(31000);          // km de révision = celui de l'intervention
  expect(r.drDate).toBe('2026-12-10');
  expect(r.drKm).toBe(31000);
  expect(r.drInter).toBe(true);         // la source est bien l'intervention (pas une facture)
  expect(r.vKmReleve).toBe(31000);
});

test('② l\'intervention apparaît dans le carnet (inclus au leasing) SANS montant → zéro impact financier', async ({ page }) => {
  const r = await page.evaluate(() => {
    window.FP_DATA = window.FP_DATA || {}; FP_DATA.vehicules = FP_DATA.vehicules || [];
    const v = { id: 'VL2', immat: 'CC-300-CC', km: 40000 };
    FP_DATA.vehicules = [v];
    FP_DATA.interventions = [{ id: 'INT-2', immat: 'CC300CC', date: '2026-11-15', km: 39000, garage: 'Temsys', travaux: 'Vidange + filtres', revision: true, pneus: false }];
    FP_DATA.factures = [];   // aucune facture → carnet UNIQUEMENT l'intervention
    const ev = FP.carnetEntretien(v, []);
    const inc = ev.find(e => e.interventionId === 'INT-2') || null;
    const total = ev.filter(e => !e.jalon).reduce((s, e) => s + (e.montant || 0), 0);
    return { has: !!inc, inclusLeasing: inc && inc.inclusLeasing, montant: inc && inc.montant, label: inc && inc.label, km: inc && inc.km, total };
  });
  expect(r.has).toBe(true);
  expect(r.inclusLeasing).toBe(true);
  expect(r.montant == null).toBe(true);   // JAMAIS de montant
  expect(r.label).toBe('Vidange + filtres');
  expect(r.km).toBe(39000);
  expect(r.total).toBe(0);                // aucun montant → pas d'impact sur le total entretien
});

test('③ une FACTURE réelle plus récente prime sur l\'intervention pour la dernière révision', async ({ page }) => {
  const r = await page.evaluate(() => {
    window.FP_DATA = window.FP_DATA || {}; FP_DATA.vehicules = FP_DATA.vehicules || [];
    const s = FP.settings.get(); s.revisionKmRef = {}; s.revisionOverride = {}; FP.settings.save(s);
    const v = { id: 'VL3', immat: 'DD-400-DD', km: 60000, derniereRevision: null };
    FP_DATA.vehicules = [v];
    FP_DATA.interventions = [{ id: 'INT-3', immat: 'DD400DD', date: '2026-06-01', km: 50000, garage: 'Loueur', travaux: 'Révision', revision: true }];
    const facRev = { id: 'F9', vehiculeImmat: 'DD400DD', date: '2026-12-01', km: 58000, type: 'entretien', description: 'Révision constructeur' };
    FP_DATA.factures = [facRev];
    const info = FP.derniereRevisionInfo(v, [facRev]);
    return { date: info.date, fromFacture: !!info.facture, fromInter: !!info.intervention };
  });
  expect(r.date).toBe('2026-12-01');   // la facture (plus récente) gagne
  expect(r.fromFacture).toBe(true);
  expect(r.fromInter).toBe(false);
});

test('④ intervention PNEUS seule → met à jour le suivi pneus, pas la révision', async ({ page }) => {
  const r = await page.evaluate(() => {
    window.FP_DATA = window.FP_DATA || {}; FP_DATA.vehicules = FP_DATA.vehicules || [];
    const v = { id: 'VL4', immat: 'EE-500-EE', km: 70000, derniereRevision: '2026-03-01' };
    FP_DATA.vehicules = [v]; FP_DATA.interventions = [];
    const it = { id: 'INT-4', immat: 'EE500EE', date: '2026-12-05', km: 71000, garage: 'Euromaster', travaux: '4 pneus', revision: false, pneus: true };
    FP_DATA.interventions.push(it);
    FP.applyInterventionToVehicule(it, [v]);
    return { pneus: v.dateChangementPneus, rev: v.derniereRevision };
  });
  expect(r.pneus).toBe('2026-12-05');   // suivi pneus mis à jour
  expect(r.rev).toBe('2026-03-01');     // révision INCHANGÉE (un pneu n'est pas une révision)
});
