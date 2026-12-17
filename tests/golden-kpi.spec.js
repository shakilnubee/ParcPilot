// Tests KPI « Golden Dataset » — Parc Pilot.
// On charge une VRAIE page (app.js chargé → tous les helpers FP.* réels), on injecte un jeu de
// données 100 % fictif, et on vérifie :
//   1) des INVARIANTS métier (montant dû = minoré sauf majoration, estAPayer tolérant, TVS exclut le vendu…),
//   2) un BALAYAGE « zéro KPI cassé » : aucun helper ne renvoie NaN / undefined / Infinity sur aucun véhicule,
//   3) la cohérence HT + TVA = TTC sur les factures.
// Objectif : qu'un bug de calcul (NaN affiché, majoré pris par défaut…) casse le build AUTOMATIQUEMENT.
import { test, expect } from '@playwright/test';
import { GOLDEN } from './fixtures/golden-dataset.js';

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

test('KPI golden — invariants + zéro NaN sur tous les helpers', async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/dashboard.html', { waitUntil: 'commit', timeout: 25000 });
  // Attendre que app.js ait défini les helpers.
  await page.waitForFunction(() => window.FP && typeof FP.montantDu === 'function' && typeof FP.tvsDetail === 'function', { timeout: 20000 });

  const fails = await page.evaluate((G) => {
    const fails = [];
    const ok = (cond, msg) => { if (!cond) fails.push(msg); };
    // Balayage récursif : tout nombre doit être fini (ni NaN, ni Infinity).
    const sweep = (val, path) => {
      if (typeof val === 'number') { if (!isFinite(val)) fails.push('NaN/Infinity: ' + path + ' = ' + val); }
      else if (val && typeof val === 'object') { for (const k of Object.keys(val)) sweep(val[k], path + '.' + k); }
    };

    // ---- 1) INVARIANTS ----
    // montant dû : minoré par défaut, majoré UNIQUEMENT si majorée
    const a1 = G.amendes.find(a => a.id === 'G-A1');
    const a3 = G.amendes.find(a => a.id === 'G-A3');
    ok(FP.montantDu(a1) === 45, 'montantDu(non majorée) doit = 45 (minoré), obtenu ' + FP.montantDu(a1));
    ok(FP.montantDu(a3) === 180, 'montantDu(majorée) doit = 180, obtenu ' + FP.montantDu(a3));
    // estAPayer tolérant accents / casse / espaces
    ok(FP.estAPayer({ statut: 'à payer' }) === true, 'estAPayer(à payer)=true');
    ok(FP.estAPayer({ statut: 'À Payer' }) === true, 'estAPayer(À Payer)=true');
    ok(FP.estAPayer({ statut: 'a payer ' }) === true, 'estAPayer(a payer )=true');
    ok(FP.estAPayer({ statut: 'payée' }) === false, 'estAPayer(payée)=false');
    // plaque : tolérance tirets/espaces/casse
    ok(FP.immatEq('AA-111-AA', 'aa 111 aa'), 'immatEq tolère tirets/espaces/casse');
    ok(FP.normImmat('AA-111-AA') === 'AA111AA', 'normImmat(AA-111-AA)=AA111AA');
    // vendu / hors flotte
    ok(FP.estVendu(G.vehicules.find(v => v.id === 'G-V2')) === true, 'estVendu(G-V2 vendu)=true');
    ok(FP.estVendu(G.vehicules.find(v => v.id === 'G-V1')) === false, 'estVendu(G-V1 actif)=false');
    ok(FP.horsFlotte(G.vehicules.find(v => v.id === 'G-V4')) === true, 'horsFlotte(G-V4 cédé)=true');

    // TVS : nombre fini ≥ 0, et une flotte 100 % électrique = 0
    const tvsFlotte = FP.tvsAnnuelleFlotte(G.vehicules);
    ok(isFinite(tvsFlotte) && tvsFlotte >= 0, 'tvsAnnuelleFlotte fini ≥ 0, obtenu ' + tvsFlotte);
    const elec = G.vehicules.find(v => v.id === 'G-V3');
    ok(FP.tvsAnnuelleFlotte([elec]) === 0, 'TVS flotte 100% électrique = 0, obtenu ' + FP.tvsAnnuelleFlotte([elec]));
    // TVS exclut le véhicule vendu (ajouter un vendu ne doit pas augmenter le total)
    const actifs = G.vehicules.filter(v => !FP.horsFlotte(v));
    const vendu = G.vehicules.find(v => v.id === 'G-V2');
    ok(FP.tvsAnnuelleFlotte(actifs) === FP.tvsAnnuelleFlotte(actifs.concat([vendu])),
      'TVS : ajouter un véhicule vendu ne change pas le total');

    // badge Ulys d'un conducteur supprimé → pas de plantage, pas de conducteur inventé
    let badgeRes; try { badgeRes = FP.conducteurParBadgeUlys(G.badgeUlysOrphelin); } catch (e) { fails.push('conducteurParBadgeUlys a planté: ' + e.message); }
    ok(!badgeRes || !badgeRes.key, 'badge Ulys orphelin → aucun conducteur inventé');

    // HT + TVA = TTC sur les factures (tolérance 2 cts)
    for (const f of G.factures) {
      const ecart = Math.abs((f.montantHT || 0) + (f.montantTVA || 0) - (f.montantTTC || 0));
      ok(ecart <= 0.02, 'HT+TVA=TTC facture ' + f.id + ' (écart ' + ecart.toFixed(2) + ')');
    }

    // ---- 2) BALAYAGE « zéro NaN » sur chaque véhicule ----
    const annee = 2026;
    for (const v of G.vehicules) {
      try { sweep(FP.tvsDetail(v), 'tvsDetail(' + v.id + ')'); } catch (e) { fails.push('tvsDetail a planté ' + v.id + ': ' + e.message); }
      try { const a = FP.aenDetail(v); if (a) sweep(a, 'aenDetail(' + v.id + ')'); } catch (e) { fails.push('aenDetail a planté ' + v.id + ': ' + e.message); }
      try { sweep(FP.tco(v, { annee, factures: G.factures }), 'tco(' + v.id + ')'); } catch (e) { fails.push('tco a planté ' + v.id + ': ' + e.message); }
      try { const c = FP.coutExploitAnnee(v, annee, G.factures); ok(isFinite(c) && c >= 0, 'coutExploitAnnee fini ≥ 0 ' + v.id + ' = ' + c); } catch (e) { fails.push('coutExploitAnnee a planté ' + v.id + ': ' + e.message); }
    }
    // montant dû fini pour toutes les amendes
    for (const a of G.amendes) { const m = FP.montantDu(a); ok(isFinite(m) && m >= 0, 'montantDu fini ≥ 0 ' + a.id + ' = ' + m); }

    // ---- 3) AGRÉGATS NIVEAU FLOTTE (Budget / Statistiques) : finis ≥ 0, jamais NaN ----
    const data = { vehicules: G.vehicules, factures: G.factures, amendes: G.amendes };
    const aggregats = [
      ['assuranceAnnuelle', () => FP.assuranceAnnuelle(G.vehicules)],
      ['leasingAnnuelFlotte', () => FP.leasingAnnuelFlotte(data)],
      ['aenAnnuelFlotte', () => FP.aenAnnuelFlotte(G.vehicules)],
      ['tvsAnnuelleFlotte', () => FP.tvsAnnuelleFlotte(G.vehicules)],
      ['contratsCadreAbonnementsAnnuel', () => FP.contratsCadreAbonnementsAnnuel()],
    ];
    for (const [nom, fn] of aggregats) {
      if (typeof FP[nom] !== 'function') continue;
      try { const v = Number(fn()); ok(isFinite(v) && v >= 0, 'agrégat ' + nom + ' fini ≥ 0, obtenu ' + v); }
      catch (e) { fails.push('agrégat ' + nom + ' a planté: ' + e.message); }
    }

    return fails;
  }, GOLDEN);

  expect(fails, 'KPI golden — échecs :\n' + fails.join('\n')).toEqual([]);
});
