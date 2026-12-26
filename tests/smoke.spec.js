// Tests « fumée » (smoke) RENFORCÉS — Parc Pilot.
// Pour CHAQUE page de l'app, en DESKTOP et en MOBILE (390px), on échoue automatiquement si :
//   1) erreur JS applicative (pageerror) ou console.error applicatif,
//   2) « [object Object] », « NaN » ou « undefined » VISIBLE dans le texte de la page (KPI cassé),
//   3) (mobile) débordement horizontal du body (scroll latéral involontaire).
//   4) l'élément clé de la page est absent (page blanche / JS mort).
// LECTURE SEULE : pages servies en local avec la flotte FICTIVE (tests/fixtures/flotte-fictive.js) et la fausse base,
// aucune donnée de prod touchée ni même contactée (cf. playwright.config.js).
import { test, expect } from '@playwright/test';
import { installerFausseBase } from './fixtures/fausse-base.js';
import { flotteFictive } from './fixtures/flotte-fictive.js';

// page → un sélecteur qui DOIT exister (présent dans le DOM, même replié) si la page est saine.
// 'body' = on vérifie juste que la page se charge sans erreur (pour les écrans sans ancre évidente).
const PAGES = [
  ['/dashboard.html', '#sc-btn'],
  ['/pages/vehicules.html', '#btn-compare'],
  ['/pages/budget.html', 'text=Contrats & abonnements'],
  ['/pages/statistiques.html', '#cmp-annee'],
  ['/pages/amendes.html', 'body'],
  ['/pages/factures.html', 'body'],
  ['/pages/conducteurs.html', '#e-adr-rue'],
  ['/pages/sinistres.html', 'body'],
  ['/pages/contrats.html', 'body'],
  ['/pages/notifications.html', 'body'],
  ['/pages/controle.html', 'body'],
  ['/pages/fiscalite.html', 'body'],
  ['/pages/entretiens.html', 'body'],
  ['/pages/emprunts.html', 'body'],
  ['/pages/taches.html', 'body'],
  ['/pages/a-vendre.html', 'body'],
  ['/pages/calendrier.html', 'body'],
  ['/pages/renouvellements.html', 'body'],
  ['/pages/facturation.html', 'body'],
  ['/pages/scanner.html', 'body'],
  ['/pages/rapport.html', 'body'],
  ['/pages/espace-salarie.html', 'body'],
  ['/mes-societes.html', '#ms-list'],
  ['/pages/parametres.html', 'body'],
  ['/pages/aide.html', 'body'],
  ['/pages/manuel.html', 'body'],
];

// Bruits du bac à sable à ignorer (internet coupé : polices, cartes ; mode hors ligne désactivé). Tout le reste est un bug :
// la fausse base répond comme la vraie, une erreur de lecture ou d'enregistrement ici serait réelle.
const IGNORE = /Failed to load resource|net::ERR_|ResizeObserver loop/;

// Détection de valeurs cassées VISIBLES (jamais légitimes dans l'UI FR).
// [object Object] = TOUJOURS un bug. NaN / undefined = token isolé seulement (évite les faux positifs).
function scanBroken(text) {
  const hits = [];
  if (/\[object Object\]/.test(text)) hits.push('[object Object]');
  // « NaN € », « NaN km », « NaN » isolé (pas « …NaNxx » d'un mot) :
  if (/(^|[\s(>€/])NaN([\s)<€%/.,]|$)/.test(text)) hits.push('NaN');
  // « undefined » comme mot isolé visible (un champ vide mal rendu `${x}`) :
  if (/(^|[\s(>:/])undefined([\s)<.,/]|$)/.test(text)) hits.push('undefined');
  return hits;
}

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 900, mobile: false },
  { name: 'mobile', width: 390, height: 844, mobile: true },
];

for (const vp of VIEWPORTS) {
  test.describe(`smoke ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    for (const [path, sel] of PAGES) {
      test(`${vp.name} ${path}`, async ({ page }) => {
        const jsErr = [];
        page.on('pageerror', (e) => { if (!IGNORE.test(e.message)) jsErr.push('pageerror: ' + e.message); });
        page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) jsErr.push('console.error: ' + m.text()); });

        await installerFausseBase(page.context(), { active: 'PXP', tables: { ...flotteFictive('PXP'), app_settings: [{ id: 'PXP', data: { societe: { nom: 'PXP' } } }] } });
        await page.goto(path, { waitUntil: 'commit', timeout: 25000 });
        await page.waitForTimeout(2800);

        // 1) Élément clé présent (page rendue)
        expect(await page.locator(sel).count(), `élément clé manquant (${sel})`).toBeGreaterThan(0);

        // 2) Aucune erreur JS applicative
        expect(jsErr, 'erreurs JS : ' + jsErr.join(' | ')).toEqual([]);

        // 3) Pas de valeur cassée visible (KPI NaN / [object Object] / undefined)
        const txt = await page.evaluate(() => document.body ? document.body.innerText : '');
        const broken = scanBroken(txt);
        expect(broken, 'valeurs cassées visibles : ' + broken.join(', ')).toEqual([]);

        // Toute fonction « FP.module.fonction( » écrite dans la page ou ses scripts existe vraiment (nom mal écrit, bloc effacé).
        if (!vp.mobile) expect(await page.evaluate(async () => {
          const textes = await Promise.all([...document.scripts].map((s) => (s.src ? (s.src.startsWith(location.origin) && !s.src.includes('/vendor/') ? fetch(s.src).then((r) => r.text()) : '') : s.textContent)));
          const noms = new Set(textes.flatMap((t) => [...t.matchAll(/(?<![\w.])FP\.(\w+)\.(\w+)\(/g)].map((m) => m[1] + '.' + m[2])));
          return [...noms].filter((n) => { const [a, b] = n.split('.'), o = window.FP && FP[a]; return o != null && typeof o[b] !== 'function'; });
        }), 'fonctions inexistantes').toEqual([]);

        // 4) (mobile) pas de débordement horizontal du body
        if (vp.mobile) {
          const overflow = await page.evaluate(() => {
            const el = document.scrollingElement || document.documentElement;
            return el.scrollWidth - el.clientWidth;
          });
          expect(overflow, `débordement horizontal mobile de ${overflow}px`).toBeLessThanOrEqual(2);
        }
      });
    }
  });
}
