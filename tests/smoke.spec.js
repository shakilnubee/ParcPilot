// Tests « fumée » (smoke) RENFORCÉS — Parc Pilot.
// Pour CHAQUE page de l'app, en DESKTOP et en MOBILE (390px), on échoue automatiquement si :
//   1) erreur JS applicative (pageerror) ou console.error applicatif,
//   2) « [object Object] », « NaN » ou « undefined » VISIBLE dans le texte de la page (KPI cassé),
//   3) (mobile) débordement horizontal du body (scroll latéral involontaire).
//   4) l'élément clé de la page est absent (page blanche / JS mort).
// LECTURE SEULE : pages servies en local avec la flotte FICTIVE (tests/fixtures/flotte-fictive.js, servie à la
// place du data.js vide), aucune donnée de prod touchée ni même contactée (cf. playwright.config.js).
import { test, expect } from '@playwright/test';
import { servirFlotteFictive } from './fixtures/flotte-fictive.js';

// Contournement du garde d'authentification (jeton factice : la page REND depuis la flotte fictive/cache ;
// les appels Supabase échouent en silence, ce qui n'empêche pas de tester la santé du JS).
const AUTH = () => {
  try {
    const tok = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 't' } };
    localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify(tok));
    localStorage.setItem('fp_remember_me', '1');
    localStorage.setItem('fp_societe', 'PXP');
  } catch (e) {}
};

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
  ['/pages/parametres.html', 'body'],
  ['/pages/aide.html', 'body'],
  ['/pages/manuel.html', 'body'],
];

// Bruits d'environnement à ignorer (hors-ligne / bac à sable), PAS de vrais bugs applicatifs.
// Le harness tourne HORS-LIGNE avec un jeton factice → la couche Supabase échoue forcément
// (JWT invalide, PGRST301, FP.db/FP.persist, loadAll…). Ces erreurs sont ATTENDUES ici et ne sont
// PAS des bugs applicatifs : on les ignore, tout comme le bruit navigateur (vibrate, fonts, CORS…).
// Un vrai bug JS se manifeste par un pageerror non filtré, ou un console.error hors de cette famille.
const IGNORE = /Chart is not defined|localStorage|Failed to load resource|net::ERR|supabase|Failed to fetch|lucide|google|maps|jspdf|jsPDF|ResizeObserver|Permission|clipboard|AbortError|The play\(\) request|NotAllowedError|downloadable font|preload|CORS|Service ?Worker|sw\.js|manifest|JWT|PGRST|FP\.db|FP\.persist|enregistrement différé|loadAll|navigator\.vibrate|vibrate|chromestatus|user hasn't tapped/i;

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

        await page.addInitScript(AUTH);
        await servirFlotteFictive(page);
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
