// SESSION — se déconnecter déconnecte vraiment ; ni panne, ni horloge fausse, ni nouvel onglet ne bloquent ou ne ferment la session à tort.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';
import { vraieBibliotheque } from './fixtures/vraie-bibliotheque.js';

const V = (id, soc) => ({ id, immat: 'ZZ-90' + id.slice(-1) + '-ZZ', marque: 'Fiat', modele: 'Panda', km: 1000, statut: 'actif', groupes: ['non-classe'], societe: soc });
const JETON = 'sb-tzjuptlzoywjeigmyfuj-auth-token', jeton = (p) => p.evaluate((k) => !!localStorage.getItem(k), JETON);
const prete = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 });
const tables = () => ({ vehicules: [V('V-1', 'SOC-A')], conducteurs: [], amendes: [], factures: [], interventions: [], app_settings: [{ id: 'SOC-A', rev: 1, data: { societe: { nom: 'SOC-A' } } }] });
const suivre = (page) => { const v = []; page.on('framenavigated', (f) => { if (f === page.mainFrame()) v.push(new URL(f.url()).pathname.split('/').pop()); }); return v; };

for (const [cas, panne] of [['sans réseau', 'coupe'], ['alors que le réseau ne répond plus', 'muet']]) test('se déconnecter ' + cas + ' : session effacée, « Précédent » ne montre plus rien', async ({ page, context }) => {
  const e = await vraieBibliotheque(context, { tables: tables() }); await page.goto('/pages/vehicules.html'); await prete(page);
  e.auth = panne; await page.evaluate(() => { FP.auth.signOut(); }); await page.waitForURL(/login\.html/, { timeout: 8000 }); expect(await jeton(page)).toBe(false);
  e.auth = true; await page.goBack({ waitUntil: 'commit' }); await page.waitForURL(/login\.html/); await expect(page.getByText('ZZ-901-ZZ')).toHaveCount(0);
});
test('horloge de l\'ordinateur en avance de 2 h : pas de boucle', async ({ page, context }) => {
  await vraieBibliotheque(context, { tables: tables(), decalage: 2 * 3600e3 }); const vues = suivre(page);
  await page.goto('/dashboard.html'); await page.waitForTimeout(4000); expect(vues.length).toBeLessThan(5); expect(vues.at(-1)).toBe('dashboard.html');
});
test('service de connexion en panne : la page s\'ouvre quand même avec la copie de l\'appareil', async ({ page, context }) => {
  const e = await vraieBibliotheque(context, { tables: tables() }); await page.goto('/pages/vehicules.html'); await prete(page);
  await page.evaluate((k) => { const t = JSON.parse(localStorage.getItem(k)); t.expires_at = Math.floor(Date.now() / 1000) - 60; localStorage.setItem(k, JSON.stringify(t)); }, JETON);
  e.auth = '503'; await page.goto('/pages/vehicules.html'); await page.waitForURL(/pages\/vehicules\.html/, { timeout: 12000 }); await expect(page.locator('main :text("ZZ-901-ZZ"):visible').first()).toBeVisible(); expect(await jeton(page)).toBe(true);
});
test('session fermée par le serveur, page ouverte : retour à la connexion, copie intacte', async ({ page, context }) => {
  const e = await vraieBibliotheque(context, { tables: tables() }); await page.goto('/pages/vehicules.html'); await prete(page);
  e.auth = 'revoque'; await page.evaluate(() => { FP.supabase.auth.refreshSession(); }); await page.waitForURL(/login\.html/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('fp_data_cache_v4_SOC-A')).vehicules.length)).toBe(1);
});
test('« Se souvenir de moi » décoché : un lien ouvert dans un nouvel onglet ne déconnecte personne', async ({ context }) => {
  await installerFausseBase(context, { profil: compte('SOC-A'), tables: { vehicules: [V('V-1', 'SOC-A')] } });
  const un = await context.newPage(); await un.addInitScript(() => { try { if (!sessionStorage.getItem('zz')) { sessionStorage.setItem('zz', '1'); sessionStorage.setItem('fp_session_alive', '1'); } localStorage.setItem('fp_remember_me', '0'); } catch (e) {} });
  await un.goto('/dashboard.html'); await prete(un);
  const [deux] = await Promise.all([context.waitForEvent('page'), un.locator('a[href*="vehicules.html"]').first().click({ button: 'middle' })]);
  await deux.waitForURL(/vehicules\.html/); await prete(deux); expect(await jeton(un)).toBe(true); expect(un.url()).toContain('dashboard.html');
});
test('CEO : chaque onglet garde sa société, et revient à la précédente si la base tombe', async ({ context }) => {
  const base = await installerFausseBase(context, { active: 'SOC-A', tables: { vehicules: [V('V-1', 'SOC-A'), V('V-2', 'SOC-B')], app_settings: ['SOC-A', 'SOC-B', 'SOC-C'].map((s) => ({ id: s, data: { societe: { nom: s } } })) } });
  const un = await context.newPage(); await un.goto('/pages/vehicules.html'); await prete(un);
  const deux = await context.newPage(); await deux.goto('/mes-societes.html'); await deux.waitForSelector('.ms-soc [data-open]');
  await deux.evaluate(() => { FP.setActiveSociete('SOC-B'); location.href = 'dashboard.html'; }); await deux.waitForURL(/dashboard/); await prete(deux);
  await un.reload(); await prete(un); expect(await un.evaluate(() => [window.__fpSoc, FP_DATA.vehicules.map((v) => v.id).join()])).toEqual(['SOC-A', 'V-1']);
  base.panne(true); await un.evaluate(() => { FP.setActiveSociete('SOC-C'); location.href = '../dashboard.html'; });
  await un.getByRole('button', { name: /Revenir à SOC-/ }).click(); await un.waitForURL(/dashboard\.html$/); expect(await un.evaluate(() => window.__fpSoc)).toMatch(/^SOC-[AB]$/);
});
