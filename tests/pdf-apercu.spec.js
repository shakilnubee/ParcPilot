// ============================================================================
//  Parc Pilot — APERÇU / GÉNÉRATION PDF (moteur partagé FP.fiche) — anti-régression
// ----------------------------------------------------------------------------
//  Toutes les pages qui proposent « Aperçu PDF » / « Rapport PDF » passent par le MÊME moteur
//  partagé (FP.fiche). Deux chemins :
//    1) modale classique FP.fiche.open(...) → clic « Aperçu PDF » (#fp-fiche-apercu)
//    2) FP.fiche.pdfPreview(contexte) direct (utilisé par le Centre d'export FP.exportCenter)
//  Ce test exerce les DEUX et vérifie qu'un VRAI PDF (blob) est produit et affiché.
//  Il aurait attrapé la régression #1475 : `#fp-fiche-apercu`.onclick = openPreview (sans
//  parenthèses) → l'objet Event du clic était pris pour un contexte → makeDoc(Event) plantait →
//  l'aperçu ne s'ouvrait jamais (Total Fleet, Ulys, Amendes, Entretiens, Véhicules, Contrats…).
// ============================================================================
import { test, expect } from '@playwright/test';

const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

// Config d'export réaliste (colonnes Total Fleet, dont un getter stressé par une valeur manquante).
const FICHE_CFG = {
  key: 'test-pdf', title: 'Relevé Total Fleet — carburant & péages',
  rows: [
    { nom: 'Thomas', carb: 9311, litres: 5200, peage: 18, ttc: 9591 },
    { nom: 'Ligne sans litres', carb: 120, litres: undefined, peage: null, ttc: 120 },
  ],
  cols: [
    { id: 'nom', label: 'Conducteur / Véhicule', def: true },
    { id: 'carb', label: 'Carburant', def: true, align: 'right' },
    { id: 'litres', label: 'Litres', def: true, align: 'right' },
    { id: 'peage', label: 'Péage', def: true, align: 'right' },
    { id: 'ttc', label: 'TTC', def: true, align: 'right' },
  ],
};

async function bootstrap(page) {
  await page.addInitScript(AUTH);
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  await page.goto('/pages/controle.html?tab=total', { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => window.FP && window.FP.fiche && window.FP.ensureJsPDF, { timeout: 20000 });
  await page.evaluate(async () => { await window.FP.ensureJsPDF(); });
  await page.waitForFunction(() => window.jspdf && window.jspdf.jsPDF, { timeout: 20000 });
  // Pousse la config en global pour la réutiliser dans les evaluate (getters reconstruits côté page).
  await page.evaluate((cfg) => {
    cfg.cols.forEach(c => {
      if (c.id === 'nom') c.get = r => r.nom;
      else { c.get = r => FP.euro(r[c.id]); c.sum = r => r[c.id]; }
    });
    cfg.cols[2].get = r => FP.num(Math.round(r.litres)) + ' L'; // litres → stress NaN
    cfg.cols[2].sum = r => r.litres;
    cfg.cols[2].fmt = t => FP.num(Math.round(t)) + ' L';
    window.__pdfCfg = cfg;
  }, FICHE_CFG);
  return errs;
}

test('Aperçu PDF — modale classique FP.fiche.open → le blob PDF est généré et affiché', async ({ page }) => {
  const errs = await bootstrap(page);
  await page.evaluate(() => window.FP.fiche.open(window.__pdfCfg));
  // le bouton Aperçu PDF doit exister dans la modale
  await page.waitForSelector('#fp-fiche-apercu', { timeout: 10000 });
  await page.evaluate(() => document.getElementById('fp-fiche-apercu').click());
  // la couche d'aperçu s'affiche ET l'iframe reçoit un blob PDF (poll, pas de délai fixe)
  await page.waitForFunction(() => {
    const pv = document.getElementById('fp-fiche-prev');
    const f = document.getElementById('fp-prev-frame');
    return pv && getComputedStyle(pv).display !== 'none' && f && (f.src || '').startsWith('blob:');
  }, { timeout: 10000 });
  const blob = await page.evaluate(() => (document.getElementById('fp-prev-frame') || {}).src || '');
  expect(blob.startsWith('blob:'), 'un vrai blob PDF est affiché dans l\'aperçu').toBeTruthy();
  expect(errs, 'aucune erreur JS pendant l\'aperçu').toEqual([]);
});

test('Aperçu PDF — chemin direct FP.fiche.pdfPreview (Centre d\'export) → blob généré', async ({ page }) => {
  const errs = await bootstrap(page);
  await page.evaluate(() => {
    const cfg = window.__pdfCfg;
    FP.fiche.pdfPreview(Object.assign({ today: new Date().toLocaleDateString('fr-FR') }, { title: cfg.title, cols: cfg.cols, rows: cfg.rows }), {});
  });
  await page.waitForFunction(() => {
    const f = document.getElementById('fp-prev-frame');
    return f && (f.src || '').startsWith('blob:');
  }, { timeout: 10000 });
  const blob = await page.evaluate(() => (document.getElementById('fp-prev-frame') || {}).src || '');
  expect(blob.startsWith('blob:')).toBeTruthy();
  expect(errs).toEqual([]);
});

test('Génération PDF — le document jsPDF est produit sans erreur (téléchargement)', async ({ page }) => {
  await bootstrap(page);
  // Reproduit ce que fait « Télécharger le PDF » : construit le doc jsPDF via le moteur et vérifie
  // qu'il produit bien des octets (pas d'exception dans makeDoc / autotable).
  const okLen = await page.evaluate(() => {
    const cfg = window.__pdfCfg;
    let n = 0;
    try {
      FP.fiche.pdfPreview(Object.assign({ today: '01/01/2026' }, { title: cfg.title, cols: cfg.cols, rows: cfg.rows }), {});
      const f = document.getElementById('fp-prev-frame');
      n = (f && f.src && f.src.startsWith('blob:')) ? 1 : 0;
    } catch (e) { n = -1; }
    return n;
  });
  expect(okLen, 'le PDF se génère sans exception').toBe(1);
});
