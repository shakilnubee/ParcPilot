// Config Playwright — tests de parcours (« fumée » + e2e). Rien n'est publié sur le site.
// - En LOCAL / dans cet environnement : on utilise le Chromium DÉJÀ présent (binaire headless_shell),
//   pour éviter un téléchargement. Surcharge possible via PW_CHROME.
// - En CI (GitHub Actions, variable CI=true) : on laisse Playwright utiliser SON navigateur, installé
//   par « npx playwright install chromium » dans le workflow.
import { defineConfig } from '@playwright/test';

const EN_CI = !!process.env.CI;
// Le serveur est toujours lancé DEPUIS CE DOSSIER (jamais réutilisé : il pourrait servir une autre copie du projet).
const PORT = process.env.PW_PORT || 8899, SITE = 'http://127.0.0.1:' + PORT;
// ⛔ Les tests ne contactent JAMAIS Supabase (la production est inscrite dans les pages) : son nom ne se résout
// pas dans le navigateur de test, et tout proxy est ignoré. Un test qui a besoin d'une réponse la simule
// (page.route) — la simulation passe avant la résolution du nom, donc elle fonctionne normalement.
const ARGS = ['--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server', '--host-resolver-rules=MAP *.supabase.co ~NOTFOUND'];
const CHROME_LOCAL = process.env.PW_CHROME || '/opt/pw-browsers/chromium_headless_shell-1194/chrome-linux/headless_shell';

export default defineConfig({
  testDir: './tests',
  timeout: 30000,
  fullyParallel: true,
  reporter: [['list']],
  // Sert le site en statique en local (lecture seule, aucune donnée de prod touchée).
  webServer: {
    command: 'python3 -m http.server ' + PORT,
    url: SITE + '/dashboard.html',
    reuseExistingServer: false,
    timeout: 20000,
  },
  use: {
    baseURL: SITE,
    // Pas de mode hors ligne (sw.js) pendant les tests : il servirait les fichiers depuis SON cache au 2e
    // chargement et contournerait les réponses simulées (page.route).
    serviceWorkers: 'block',
    launchOptions: EN_CI
      ? { args: ARGS }                                  // CI : navigateur de Playwright
      : { executablePath: CHROME_LOCAL, args: ARGS },   // local : binaire présent
  },
});
