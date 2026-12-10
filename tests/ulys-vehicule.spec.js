// Badge Ulys : le VÉHICULE est indicatif et éditable. L'override (ulysBadgeVeh) écrit par « Changer » /
// « Délier » est PRIORITAIRE sur l'immatriculation renvoyée par Ulys — sinon « Changer » resterait sans effet.
// Teste le vrai matchBadge + setVehBadge/clearVehBadge d'app.js, et le rendu du panneau (boutons présents).
import { test, expect } from '@playwright/test';
import path from 'path';

async function loadApp(page) {
  await page.setContent('<!doctype html><html><head></head><body><div id="ulys-api-panel"></div></body></html>');
  await page.addScriptTag({ path: path.resolve('assets/js/app.js') });
}

test('override véhicule prioritaire sur l\'immat Ulys : Changer prend effet, Délier = aucun véhicule', async ({ page }) => {
  await loadApp(page);
  const out = await page.evaluate(() => {
    window.FP_DATA = { vehicules: [{ id: 'v1', immat: 'GR-302-HP', marque: 'A', modele: '' }, { id: 'v2', immat: 'HL-724-CD', marque: 'B', modele: '' }], factures: [] };
    let store = {};
    window.FP.settings = { get: () => store, save: (s) => { store = s; return true; } };
    window.FP.conducteursTous = () => [];
    window.FP.conducteurs = Object.assign({}, window.FP.conducteurs, { displayName: c => c.name || c.key, list: () => [] });
    const BADGE = '25004935550000008';
    const b = { badgeNumber: BADGE, state: 'Actif', detailBadge: { immatriculation: 'GR-302-HP' } }; // Ulys donne GR-302-HP
    const r = {};
    r.defautImmat = (window.FP.ulysApi.matchBadge(b).veh || {}).immat;             // GR-302-HP (défaut Ulys)
    window.FP.ulysApi.setVehBadge(BADGE, 'v2');                                     // Changer → HL-724-CD
    r.apresChanger = (window.FP.ulysApi.matchBadge(b).veh || {}).immat;             // HL-724-CD (override gagne)
    window.FP.ulysApi.setVehBadge(BADGE, '');                                       // Délier → aucun
    const m2 = window.FP.ulysApi.matchBadge(b);
    r.apresDelier_veh = m2.veh;                                                     // null
    r.apresDelier_none = m2.vehForcedNone;                                          // true
    window.FP.ulysApi.clearVehBadge(BADGE);                                         // retour défaut
    r.apresClear = (window.FP.ulysApi.matchBadge(b).veh || {}).immat;               // GR-302-HP (immat Ulys de nouveau)
    return r;
  });
  expect(out.defautImmat).toBe('GR-302-HP');
  expect(out.apresChanger).toBe('HL-724-CD');   // « Changer » prend RÉELLEMENT effet
  expect(out.apresDelier_veh).toBe(null);       // « Délier » → plus aucun véhicule
  expect(out.apresDelier_none).toBe(true);
  expect(out.apresClear).toBe('GR-302-HP');     // override retiré → défaut Ulys
});

test('le panneau affiche Changer + Délier sur une ligne avec véhicule (plaque Ulys), et « — aucun » après Délier', async ({ page }) => {
  await loadApp(page);
  const html = await page.evaluate(() => {
    window.FP_DATA = { vehicules: [{ id: 'v1', immat: 'GR-302-HP', marque: 'A', modele: '' }], factures: [] };
    let store = {};
    window.FP.settings = { get: () => store, save: (s) => { store = s; return true; } };
    window.FP.conducteursTous = () => [];
    window.FP.conducteurs = Object.assign({}, window.FP.conducteurs, { displayName: c => c.name || c.key, list: () => [] });
    window.FP.ulysApiEnabled = () => true;
    window.FP.ulysApi.cache = () => ({ badges: [{ badgeNumber: '25004935550000008', state: 'Actif', detailBadge: { immatriculation: 'GR-302-HP' } }], at: '2026-12-10T00:00:00Z' });
    window.FP.ulysApi.anomalies = () => [];
    const el = document.getElementById('ulys-api-panel');
    window.FP.ulysRenderPanel(el);
    const a = { avant: el.innerHTML };
    window.FP.ulysApi.setVehBadge('25004935550000008', ''); // Délier
    window.FP.ulysRenderPanel(el);
    a.apres = el.innerHTML;
    return a;
  });
  expect((html.avant.match(/data-uls-chgveh=/g) || []).length).toBe(1); // Changer présent (plaque Ulys)
  expect((html.avant.match(/data-uls-unveh=/g) || []).length).toBe(1);  // Délier présent MÊME sans lien local
  expect(html.apres.includes('— aucun')).toBe(true);                    // après Délier → aucun véhicule
});
