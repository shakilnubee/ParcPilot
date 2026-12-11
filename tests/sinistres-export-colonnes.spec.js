// Export PDF des sinistres — les colonnes « Recours » et « Impact cotisation » sont RETIRÉES du sélecteur
// et du PDF, y compris si une ANCIENNE config enregistrée les contient encore (ignorées au chargement et
// après « Tout » / « Réinitialiser »). Les autres colonnes, leur ordre et la personnalisation sont conservés.
// LECTURE SEULE : page chargée en local, aucun appel de prod.
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
    const factures = [
      { id: 'sin1', type: 'sinistre', montantTTC: 1200, societe: 'PXP', vehiculeImmat: 'FF-304-GL', date: '2026-11-12', description: 'Rétroviseur' },
      { id: 'sin2', type: 'sinistre', montantTTC: 800, societe: 'PXP', vehiculeImmat: 'HL-832-TL', date: '2026-09-30', description: 'Choc' },
    ];
    localStorage.setItem('fp_data_cache_v4_PXP', JSON.stringify({ vehicules: [{ id: 'v1', immat: 'FF-304-GL', societe: 'PXP' }, { id: 'v2', immat: 'HL-832-TL', societe: 'PXP' }], amendes: [], factures, conducteurs: [] }));
  } catch (e) {}
};

test('Sinistres export : « Recours » et « Impact cotisation » retirés (même avec une ancienne config)', async ({ page }) => {
  await page.addInitScript(AUTH);
  await page.goto('/pages/sinistres.html', { waitUntil: 'commit', timeout: 20000 });
  await page.waitForTimeout(2800);

  const r = await page.evaluate(async () => {
    const out = {}; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (fn) => { for (let i = 0; i < 50; i++) { try { if (fn()) return true; } catch (e) {} await wait(50); } return false; };
    out.hasCenter = !!(window.FP && window.FP.exportCenter);
    // ANCIENNE config enregistrée contenant les 2 colonnes retirées + d'autres, dans un ordre précis
    // (on mute l'objet réglages EN MÉMOIRE, sans écriture réseau).
    try {
      const s = FP.settings.get();
      s.ficheCols = s.ficheCols || {}; s.ficheColsOrder = s.ficheColsOrder || {};
      s.ficheCols.sinistres = ['date', 'vehiculeImmat', 'recours', 'resteCharge', 'impact'];
      s.ficheColsOrder.sinistres = ['recours', 'date', 'impact', 'vehiculeImmat', 'resteCharge'];
      s.ficheFavoris = s.ficheFavoris || {};
      s.ficheFavoris.sinistres = [{ name: 'Ancien', cols: ['date', 'recours', 'impact', 'resteCharge'] }];
    } catch (e) {}
    // Ouvre le centre d'export
    const btn = document.querySelector('#sin-io-mount .fp-export-btn'); out.exportBtn = !!btn; if (btn) btn.click();
    out.centerOpen = await until(() => { const ov = document.getElementById('fp-xc-ov'); return ov && getComputedStyle(ov).display !== 'none'; });
    await until(() => document.querySelectorAll('#fp-xc-collist .fp-xc-colrow').length > 0);
    const labels = () => Array.from(document.querySelectorAll('#fp-xc-collist .fp-xc-colrow .lb')).map(e => e.textContent.trim());
    out.cols0 = labels();
    // Applique l'ancien favori (qui contient recours/impact)
    const fav = document.querySelector('#fp-xc-favs .fp-xc-fav'); if (fav) fav.click();
    await wait(200); out.colsFav = labels();
    // Bouton « Tout »
    const all = document.getElementById('fp-xc-all'); if (all) all.click();
    await wait(200); out.colsAll = labels();
    // Bouton « Réinitialiser »
    const reset = document.getElementById('fp-xc-reset'); if (reset) reset.click();
    await wait(200); out.colsReset = labels();
    return out;
  });

  expect(r.hasCenter, 'FP.exportCenter doit exister').toBe(true);
  expect(r.exportBtn, 'bouton Exporter présent').toBe(true);
  expect(r.centerOpen, 'le centre d\'export doit s\'ouvrir').toBe(true);
  for (const [phase, cols] of [['chargement', r.cols0], ['ancien favori', r.colsFav], ['Tout', r.colsAll], ['Réinitialiser', r.colsReset]]) {
    expect(Array.isArray(cols) && cols.length, 'colonnes listées (' + phase + ')').toBeTruthy();
    expect(cols, '« Recours » absent (' + phase + ')').not.toContain('Recours');
    expect(cols, '« Impact cotisation » absent (' + phase + ')').not.toContain('Impact cotisation');
    expect(cols, '« Reste à charge » conservé (' + phase + ')').toContain('Reste à charge');
  }
  // La personnalisation marche toujours : d'autres colonnes restent disponibles.
  expect(r.cols0, 'colonne Véhicule présente').toContain('Véhicule');
  expect(r.cols0, 'colonne Date sinistre présente').toContain('Date sinistre');
});
