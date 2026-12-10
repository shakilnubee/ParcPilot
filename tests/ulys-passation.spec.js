// Badge Ulys NOMINATIF : passation datée (réattribution) — les anciens trajets restent à l'ancien
// titulaire, les nouveaux vont au nouveau, et le nom de l'ancien est conservé même si sa fiche est
// supprimée. Teste le VRAI code d'app.js (reattribuerCarte + titulaireCarteALaDate + condKeyDeConso),
// sur le système EXISTANT cartePeriodes — AUCUNE donnée de prod, AUCUN nouveau système badgeHistory.
import { test, expect } from '@playwright/test';
import path from 'path';

async function loadApp(page) {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: path.resolve('assets/js/app.js') });
}

test('réattribution datée : anciens trajets figés à l\'ancien, nouveaux au nouveau, nom conservé si fiche supprimée', async ({ page }) => {
  await loadApp(page);
  const out = await page.evaluate(() => {
    let store = {};
    window.FP.settings = { get: () => store, save: (s) => { store = s; return true; } };
    let fiches = [{ key: 'samira', name: 'Samira BEOUCHE', prenom: 'Samira' }, { key: 'karim', name: 'Karim HADDAD', prenom: 'Karim' }];
    window.FP.conducteursTous = () => fiches.slice();
    window.FP.conducteurs = Object.assign({}, window.FP.conducteurs, { displayName: (c) => c.name || c.key, list: () => fiches.slice() });

    const BADGE = '2500493555000009';
    const r = {};
    // Passation : Samira → Karim le 01/06/2026
    r.reattr = window.FP.reattribuerCarte('condBadgeUlys', BADGE, 'karim', '2026-06-01', 'samira');

    // Attribution DATÉE (source: titulaireCarteALaDate)
    r.avant = (window.FP.titulaireCarteALaDate('condBadgeUlys', BADGE, '2026-03-10') || {}).key;   // Samira
    r.apres = (window.FP.titulaireCarteALaDate('condBadgeUlys', BADGE, '2026-08-10') || {}).key;   // Karim

    // Rattachement d'un TRAJET Ulys (condKeyDeConso) par date — le pipeline réel de conso
    r.txAvant = window.FP.condKeyDeConso({ badge: 'ULYS-' + BADGE, date_tx: '2026-03-10' }); // samira
    r.txApres = window.FP.condKeyDeConso({ badge: 'ULYS-' + BADGE, date_tx: '2026-08-10' }); // karim

    // Suppression de la fiche Samira → le nom FIGÉ dans l'historique doit rester
    fiches = fiches.filter(c => c.key !== 'samira');
    const tt = window.FP.titulaireCarteALaDate('condBadgeUlys', BADGE, '2026-03-10');
    r.apresSuppr_key = tt && tt.key;
    r.apresSuppr_nom = tt && tt.name;
    r.txApresSuppr = window.FP.condKeyDeConso({ badge: 'ULYS-' + BADGE, date_tx: '2026-03-10' }); // toujours samira (key)
    return r;
  });
  expect(out.reattr).toBe(true);
  expect(out.avant).toBe('samira');
  expect(out.apres).toBe('karim');
  expect(out.txAvant).toBe('samira');     // trajet d'avant → Samira
  expect(out.txApres).toBe('karim');      // trajet d'après → Karim
  expect(out.apresSuppr_key).toBe('samira');
  expect(out.apresSuppr_nom).toBe('Samira BEOUCHE'); // nom conservé malgré la fiche supprimée
  expect(out.txApresSuppr).toBe('samira'); // les anciens trajets restent à Samira
});
