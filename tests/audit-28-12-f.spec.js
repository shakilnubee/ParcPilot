// INVITATION ET PREMIÈRE CONNEXION — de l'e-mail envoyé par la vraie fonction « manage-users » jusqu'au tableau de bord, avec la vraie bibliothèque Supabase.
// Le service de connexion est simulé (tests/fixtures/service-connexion.js) : un lien ne sert qu'une fois, et un antivirus de messagerie peut l'ouvrir avant son destinataire.
import { test, expect } from '@playwright/test';
import { Service, SITE_LIENS, REF } from './fixtures/service-connexion.js';

const JETON = 'sb-' + REF + '-auth-token', NEUF = 'neuf@exemple.test';
const connecte = (page) => page.evaluate((k) => { try { return JSON.parse(localStorage.getItem(k)).user.email; } catch (e) { return null; } }, JETON);
const prete = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 });
const depart = async (context) => { const S = new Service(); await S.brancher(context); S.ceo = S.compte('ceo@exemple.test', { is_admin: true, role: 'admin', societe: null }); S.autre = S.compte('autre@exemple.test', { is_admin: false, role: 'admin', societe: 'SOC-A' }, 'motdepasse-a'); return S; };
const inviter = async (S, info, o = {}) => { const r = await S.gestionComptes(info, S.ceo, { action: 'invite', email: ' Neuf@Exemple.TEST ', acces: 'gestionnaire', societe: 'SOC-B', redirectTo: 'http://127.0.0.1/login.html', ...o }); expect(r).toMatchObject({ s: 200, ok: true, emailSent: true }); return S.dernierLien(); };
/** Clic sur un lien : ceux du service de connexion passent d'abord par lui, puis reviennent sur le site. */
const cliquer = (page, S, lien) => page.goto((new URL(lien).hostname === REF + '.supabase.co' ? S.ouvrir(lien) : lien).replace(SITE_LIENS, ''));
const ancienLien = (S, email = NEUF) => 'https://' + REF + '.supabase.co/auth/v1/verify?token=' + S.lien(email) + '&type=recovery&redirect_to=' + SITE_LIENS + '/login.html';   // « Mot de passe oublié », invitations déjà parties
const choisir = async (page, mdp) => { await page.fill('#pwd-new', mdp); await page.click('#btn-pwd'); };
const seConnecter = async (page, email, mdp) => { await page.fill('#email', email); await page.fill('#password', mdp); await page.click('#btn-login'); await page.waitForURL(/dashboard\.html$/); await prete(page); };
let erreurs;
test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); });
test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

for (const [acces, societe] of [['gestionnaire', 'SOC-B'], ['admin', 'SOC-VIDE'], ['ceo', null]]) test('invitation (' + acces + ') : antivirus passé avant, choix du mot de passe, espace ouvert, puis reconnexion', async ({ page, context }, info) => {
  const S = await depart(context), lien = await inviter(S, info, { acces, societe }); expect(lien).toContain(SITE_LIENS + '/login.html?'); expect(S.mails[0].to).toEqual([NEUF]);
  S.scanner(lien); await cliquer(page, S, lien); await expect(page.locator('#pwd-form')).toBeVisible(); await expect(page.locator('#login-form')).toBeHidden(); expect(await connecte(page)).toBe(null);
  await page.waitForTimeout(500); expect(S.journal.filter((l) => /verify/.test(l)), 'ouvrir la page n\'use pas le lien').toEqual([]); await page.reload();
  await choisir(page, 'nouveau-mdp-1'); await page.waitForURL(acces === 'ceo' ? /mes-societes\.html$/ : /dashboard\.html$/, { timeout: 15000 }); if (acces !== 'ceo') await prete(page); expect(await connecte(page)).toBe(NEUF); expect(await page.evaluate(() => window.__fpSoc)).toBe(societe || '');
  if (acces === 'ceo') return;
  await page.evaluate(() => { FP.auth.signOut(); }); await page.waitForURL(/login\.html$/); await seConnecter(page, ' NEUF@Exemple.test ', 'nouveau-mdp-1'); expect(await page.evaluate(() => window.__fpSoc)).toBe(societe);
});

for (const [cas, autre] of [['personne n\'est connecté', false], ['la session d\'un autre compte est ouverte', true]]) test('lien mort alors que ' + cas + ' : c\'est expliqué, et rien d\'autre ne s\'ouvre', async ({ page, context }, info) => {
  const S = await depart(context), premier = await inviter(S, info); if (autre) { await page.goto('/login.html'); await seConnecter(page, 'autre@exemple.test', 'motdepasse-a'); }
  const vieux = ancienLien(S); S.scanner(vieux); await cliquer(page, S, vieux); await expect(page.locator('#login-error')).toContainText('Ce lien ne fonctionne plus'); await page.waitForTimeout(1200); expect(page.url()).toMatch(/login\.html$/);
  await cliquer(page, S, premier); await choisir(page, 'nouveau-mdp-1'); await expect(page.locator('#login-error')).toContainText('Ce lien ne fonctionne plus'); await expect(page.locator('#login-form')).toBeVisible();   // remplacé par le lien plus récent
  expect(await connecte(page)).toBe(autre ? 'autre@exemple.test' : null); expect(S.autre.mdp).toBe('motdepasse-a');
});

for (const format of ['nouveau lien', 'ancien lien']) test('mot de passe refusé (' + format + ') : dit en français, on recommence, même après avoir rechargé la page', async ({ page, context }, info) => {
  const S = await depart(context); S.compromis = ['motdepasse123']; const l = await inviter(S, info); await cliquer(page, S, format === 'ancien lien' ? ancienLien(S) : l); await expect(page.locator('#pwd-form')).toBeVisible();
  await choisir(page, 'court'); await expect(page.locator('#pwd-error')).toHaveText('Il faut au moins 8 caractères.');
  await choisir(page, 'motdepasse123'); await expect(page.locator('#pwd-error')).toContainText('trop facile à deviner'); await page.mouse.click(5, 5); await expect(page.locator('#pwd-form')).toBeVisible();
  await page.reload(); await expect(page.locator('#pwd-form')).toBeVisible(); await choisir(page, 'nouveau-mdp-1'); await page.waitForURL(/dashboard\.html$/); expect(S.par(NEUF).mdp).toBe('nouveau-mdp-1');
});

test('coupure de réseau au moment d\'enregistrer : le lien reste bon, on réessaie', async ({ page, context }, info) => {
  const S = await depart(context); await cliquer(page, S, await inviter(S, info)); S.coupe = true; await choisir(page, 'nouveau-mdp-1'); await expect(page.locator('#pwd-error')).toContainText('connexion à internet', { timeout: 15000 });
  S.coupe = false; await page.click('#btn-pwd'); await page.waitForURL(/dashboard\.html$/); expect(S.par(NEUF).mdp).toBe('nouveau-mdp-1');
});

test('invitation ouverte sur le navigateur d\'un autre compte : c\'est l\'invité qui change son mot de passe et entre chez lui', async ({ page, context }, info) => {
  const S = await depart(context), lien = await inviter(S, info); await page.goto('/login.html'); await seConnecter(page, 'autre@exemple.test', 'motdepasse-a');
  await cliquer(page, S, lien); await choisir(page, 'nouveau-mdp-1'); await page.waitForURL(/dashboard\.html$/); await prete(page);
  expect([await connecte(page), await page.evaluate(() => window.__fpSoc), S.autre.mdp]).toEqual([NEUF, 'SOC-B', 'motdepasse-a']); expect(await page.evaluate(() => Object.entries(localStorage).filter(([k, v]) => (k + v).includes('SOC-A')).map(([k, v]) => k + '=' + v.slice(0, 300)))).toEqual([]);
});

test('compte sans profil : on dit qu\'il n\'est rattaché à aucune société, pas que la base est en panne', async ({ page, context }) => {
  const S = await depart(context); S.compte(NEUF, null, 'nouveau-mdp-1'); await page.goto('/login.html'); await page.fill('#email', NEUF); await page.fill('#password', 'nouveau-mdp-1'); await page.click('#btn-login');
  await expect(page.locator('#ch-titre')).toHaveText('Ton compte n\'est rattaché à aucune société', { timeout: 15000 });
});

test('téléphone : le choix du mot de passe tient à l\'écran et s\'affiche en clair à la demande', async ({ page, context }, info) => {
  await page.setViewportSize({ width: 390, height: 700 }); const S = await depart(context); await cliquer(page, S, await inviter(S, info)); await page.fill('#pwd-new', 'nouveau-mdp-1'); await page.check('#pwd-voir'); await expect(page.locator('#pwd-new')).toHaveAttribute('type', 'text');
  await page.waitForTimeout(1300); await page.screenshot({ path: info.outputPath('mdp-390.png') }); await expect(page.locator('#btn-pwd')).toBeInViewport({ ratio: 1 }); expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

// ---------- mémoire du navigateur ----------
test('changement de compte : il ne reste AUCUNE copie de l\'ancien, quel que soit le nombre d\'éléments en mémoire', async ({ page, context }) => {
  const S = await depart(context); await page.goto('/login.html'); await seConnecter(page, 'autre@exemple.test', 'motdepasse-a');
  const restes = await page.evaluate(() => { const r = []; for (let n = 0; n < 120; n++) { for (let i = 0; i < 5 + n % 40; i++) localStorage.setItem('fp_essai_' + n + '_' + i * 7919, 'SOC-A'); window.__fpPurger(); r.push(...Object.keys(localStorage).filter((k) => /^(fp_essai_|fp_data_cache|auto_flotte_settings|fp_profile)/.test(k))); } return r; });
  expect(restes).toEqual([]); expect(await connecte(page), 'la connexion reste').toBe('autre@exemple.test'); expect(S.autre.mdp).toBe('motdepasse-a');
});
