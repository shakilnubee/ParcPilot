// Cycle de vie d'un conducteur (parcours) — Parc Pilot.
// Teste le VRAI code d'app.js chargé dans un navigateur, FP.settings stubbé en mémoire (aucune prod touchée) :
//   1) RELIER un badge Ulys → le conducteur devient « relié » (résolveur direct) ;
//   2) RENOMMER → migrateCondKey déplace TOUTES les données keyées (congés, cartes, badges, docs…)
//      vers la nouvelle clé → plus d'orphelin (bug réel « Charles FAVREAU ») ;
//   3) SUPPRIMER → purgeCondKey retire ces données → un homonyme recréé N'HÉRITE PAS d'elles
//      (bug réel « doublon Eugénie / données fantômes »).
import { test, expect } from '@playwright/test';
import path from 'path';

async function loadApp(page) {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: path.resolve('assets/js/app.js') });
  // Stubs minimaux : persistance réseau neutralisée, société factice, aucun prestataire perso.
  await page.evaluate(() => {
    window.FP_DATA = { vehicules: [], factures: [], amendes: [], conducteurs: [] };
    window.FP.persist = { rpc: () => {}, update: () => {}, insert: () => {}, delete: () => {} };
    window.FP.congesTable = { FN_RENOMMER: 'fp_conges_renommer', FN_REMPLACER: 'fp_conges_remplacer' };
    window.FP._condSocForDb = () => 'TEST';
    window.FP.prestataires = () => [];
  });
}

test('relier → renommer (migre les données keyées) → purger (ne laisse pas d\'orphelin)', async ({ page }) => {
  await loadApp(page);
  const out = await page.evaluate(() => {
    // Store initial : « alpha » a déjà des congés, une carte Total, des docs.
    let store = {
      condConges: { alpha: [{ from: '2026-07-01', to: '2026-07-15' }] },
      condCarteTotal: { alpha: '704310.0100000001' },
      condDocs: { alpha: [{ type: 'permis', url: 'x' }] },
      condBadgeUlys: {},
    };
    window.FP.settings = { get: () => store, save: (s) => { store = s; return true; } };
    window.FP.conducteursTous = () => ([{ key: 'alpha', name: 'Alpha TEST', prenom: 'Alpha' }]);
    window.FP.conducteurs = Object.assign({}, window.FP.conducteurs, { displayName: (c) => (c && (c.name || c.key)) || '' });
    const r = {};

    // 1) RELIER un badge Ulys
    r.relier = window.FP.ulysApi.relier('alpha', '25004935550000123');
    r.badgeStocke = store.condBadgeUlys.alpha;
    r.resoluAvant = !!window.FP.conducteurParBadgeUlysDirect('25004935550000123');

    // 2) RENOMMER alpha → alpha-favreau : toutes les données keyées doivent suivre
    window.FP.migrateCondKey('alpha', 'alpha-favreau');
    r.congesMigres = !!(store.condConges['alpha-favreau'] && !store.condConges.alpha);
    r.carteMigree = store.condCarteTotal['alpha-favreau'] === '704310.0100000001' && !store.condCarteTotal.alpha;
    r.badgeMigre = store.condBadgeUlys['alpha-favreau'] && !store.condBadgeUlys.alpha;
    r.docsMigres = !!(store.condDocs['alpha-favreau'] && !store.condDocs.alpha);

    // 3) SUPPRIMER (purge) alpha-favreau : plus aucune donnée keyée ne subsiste
    window.FP.purgeCondKey('alpha-favreau');
    r.congesPurges = store.condConges['alpha-favreau'] === undefined;
    r.cartePurgee = store.condCarteTotal['alpha-favreau'] === undefined;
    r.badgePurge = store.condBadgeUlys['alpha-favreau'] === undefined;
    r.docsPurges = store.condDocs['alpha-favreau'] === undefined;
    return r;
  });

  expect(out.relier, 'relier renvoie vrai').toBe(true);
  expect(String(out.badgeStocke)).toContain('25004935550000123');
  expect(out.resoluAvant, 'après relier, le badge résout le conducteur').toBe(true);

  expect(out.congesMigres, 'congés migrés vers la nouvelle clé').toBe(true);
  expect(out.carteMigree, 'carte Total migrée').toBe(true);
  expect(out.badgeMigre, 'badge Ulys migré').toBe(true);
  expect(out.docsMigres, 'docs migrés').toBe(true);

  expect(out.congesPurges, 'congés purgés à la suppression').toBe(true);
  expect(out.cartePurgee, 'carte purgée').toBe(true);
  expect(out.badgePurge, 'badge purgé').toBe(true);
  expect(out.docsPurges, 'docs purgés').toBe(true);
});
