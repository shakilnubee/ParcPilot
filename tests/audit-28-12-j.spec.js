// RELECTURE DE L'AUDIT DU 28/12 — le mot de passe choisi depuis un lien ne va QUE au compte du lien ; case de sélection multiple échappée ;
// boutons flottants sans calcul pendant le défilement ; homonymes distingués dans Sinistres. Données inventées.
import { test, expect } from '@playwright/test';
import { Service, SITE_LIENS, REF } from './fixtures/service-connexion.js';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

let erreurs;
test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); });
test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

// ───────── 15. Mot de passe : toujours celui du compte du lien ─────────
const JETON = 'sb-' + REF + '-auth-token', A = 'autre@exemple.test', B = 'neuf@exemple.test', MDP = 'mot-choisi-pour-b';
const prete = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 });
const connecte = (page) => page.evaluate((k) => { try { return JSON.parse(localStorage.getItem(k)).user.email; } catch (e) { return null; } }, JETON);
const arrive = async (page) => { await page.waitForURL(/dashboard\.html$/, { timeout: 15000 }); await prete(page); };
const seConnecter = async (page, email, mdp) => { await page.fill('#email', email); await page.fill('#password', mdp); await page.click('#btn-login'); await arrive(page); };
/** Deux comptes de deux sociétés ; A est (ou non) déjà connecté dans ce navigateur. */
const depart = async (page, context, { aConnecte = true } = {}) => {
  const S = new Service(); await S.brancher(context); S.a = S.compte(A, { is_admin: false, role: 'admin', societe: 'SOC-A' }, 'motdepasse-a'); S.b = S.compte(B, { is_admin: false, role: 'gestionnaire', societe: 'SOC-B' }, 'mdp-b-initial');
  if (aConnecte) { await page.goto('/login.html'); await seConnecter(page, A, 'motdepasse-a'); } return S;
};
const ancien = (S, email = B) => S.ouvrir('https://x.test/auth/v1/verify?token=' + S.lien(email) + '&redirect_to=' + SITE_LIENS + '/login.html').replace(SITE_LIENS, '');   // « Mot de passe oublié » : #access_token=…
const nouveau = (S, email = B) => '/login.html?type=recovery&token_hash=' + S.lien(email);                                                                                 // e-mails de Parc Pilot
const FORMATS = [['ancien lien', ancien], ['nouveau lien', nouveau]];
const form = (page) => page.locator('#pwd-form'), choisir = async (page, mdp = MDP) => { await page.fill('#pwd-new', mdp); await page.click('#btn-pwd'); };
const mdps = (S) => ({ a: S.a.mdp, b: S.b.mdp }), BON = { a: 'motdepasse-a', b: MDP }, RIEN = { a: 'motdepasse-a', b: 'mdp-b-initial' };

for (const [nom, lien] of FORMATS) test('coupure réseau, session d\'un autre compte ouverte (' + nom + ') : on réessaie, et seul le compte du lien change', async ({ page, context }) => {
  const S = await depart(page, context), u = lien(S); S.coupe = true; await page.goto(u); await expect(form(page)).toBeVisible(); if (nom === 'ancien lien') await expect(page.locator('#pwd-compte')).toContainText(B);
  await choisir(page); await expect(page.locator('#pwd-error')).toContainText('connexion à internet', { timeout: 15000 }); expect(mdps(S)).toEqual(RIEN); expect(await connecte(page), 'l\'autre session n\'est pas touchée').toBe(A);
  await page.reload(); await expect(form(page)).toBeVisible(); S.coupe = false; await choisir(page); await arrive(page); expect(mdps(S)).toEqual(BON); expect(await connecte(page)).toBe(B);
});
test('une seule lecture du compte échoue : le mot de passe de l\'autre compte ouvert ne change pas', async ({ page, context }) => {
  const S = await depart(page, context), u = ancien(S); let n = 0; await page.route('**/auth/v1/user', (r) => r.request().method() === 'GET' && !n++ ? r.abort() : r.fallback());
  await page.goto(u); await expect(form(page)).toBeVisible(); await page.waitForTimeout(500); expect(n, 'la lecture a bien été coupée').toBeGreaterThan(0); await expect(page.locator('#pwd-compte')).toContainText(B); await choisir(page); await arrive(page); expect(mdps(S)).toEqual(BON);
});
for (const [nom, lien] of FORMATS) test('deux onglets (' + nom + ') : un autre compte se connecte à côté pendant que le formulaire est ouvert', async ({ page, context }) => {
  const S = await depart(page, context, { aConnecte: false }); await page.goto(lien(S)); await expect(form(page)).toBeVisible();
  const p2 = await context.newPage(); await p2.goto('/login.html'); await expect(p2.locator('#login-form')).toBeVisible(); await seConnecter(p2, A, 'motdepasse-a');
  await choisir(page); await arrive(page); expect(mdps(S)).toEqual(BON); expect(await connecte(page)).toBe(B);
});
for (const [nom, lien] of FORMATS) test('rechargement (' + nom + ') : après un mot de passe refusé, le formulaire reste celui du même compte', async ({ page, context }) => {
  const S = await depart(page, context); S.compromis = ['motdepasse123']; await page.goto(lien(S)); await choisir(page, 'motdepasse123'); await expect(page.locator('#pwd-error')).toContainText('trop facile'); await expect(page.locator('#pwd-compte')).toContainText(B);
  await page.reload(); await expect(form(page)).toBeVisible(); await expect(page.locator('#pwd-compte')).toContainText(B); await expect(page.locator('#pwd-compte')).not.toContainText(A);
  await choisir(page); await arrive(page); expect(mdps(S)).toEqual(BON);
});
test('adresse du formulaire sans son lien (autre onglet, autre compte, lien fermé par le service) : aucun mot de passe ne peut être changé', async ({ page, context }) => {
  const S = await depart(page, context), mort = page.locator('#login-error');
  for (const q of ['1', S.a.id]) { await page.goto('/login.html?motdepasse=' + q); await expect(mort).toContainText('Ce lien ne fonctionne plus'); await expect(form(page)).toBeHidden(); }
  await page.goto('about:blank'); await page.goto(ancien(S)); await expect(form(page)).toBeVisible(); await page.goto('/login.html?motdepasse=' + S.a.id); await expect(mort).toContainText('Ce lien ne fonctionne plus'); await expect(form(page)).toBeHidden();
  const u = ancien(S); S.jetons = {}; await page.goto('about:blank'); await page.goto(u); await expect(mort).toContainText('Ce lien ne fonctionne plus'); await expect(form(page)).toBeHidden(); expect(mdps(S)).toEqual(RIEN);
});
test('deux liens de deux comptes à la suite dans le même onglet : le dernier ouvert compte', async ({ page, context }) => {
  const S = await depart(page, context, { aConnecte: false }); await page.goto(ancien(S, A)); await expect(page.locator('#pwd-compte')).toContainText(A); S.coupe = true; const u = nouveau(S); await page.goto(u); await expect(form(page)).toBeVisible(); await expect(page.locator('#pwd-compte')).not.toContainText(A);
  S.coupe = false; await choisir(page); await arrive(page); expect(mdps(S)).toEqual(BON);
});
test('mot de passe enregistré mais ouverture de l\'espace coupée : on le dit, sans entrer chez l\'autre compte', async ({ page, context }) => {
  const S = await depart(page, context); await page.goto(ancien(S)); await expect(form(page)).toBeVisible(); await page.waitForTimeout(400);
  await page.route('**/auth/v1/user', (r) => r.request().method() === 'GET' ? r.abort() : r.fallback()); await choisir(page);
  await expect(page.locator('#login-error')).toContainText('Ton mot de passe est enregistré', { timeout: 15000 }); await expect(page.locator('#email')).toHaveValue(B); expect(page.url()).toMatch(/login\.html$/); expect(mdps(S)).toEqual(BON);
  await page.unroute('**/auth/v1/user'); await seConnecter(page, B, MDP); expect(await connecte(page)).toBe(B);
});
for (const [nom, lien] of FORMATS) test('le jeton du lien (' + nom + ') ne reste ni dans l\'adresse, ni dans l\'historique, ni dans l\'onglet, et ne part vers aucun autre site', async ({ page, context }) => {
  const S = await depart(page, context, { aConnecte: false }), fuites = []; let secret = '';
  page.on('request', async (r) => { const h = new URL(r.url()).hostname; if (/^127\.|localhost|supabase\.co$/.test(h) || !secret) return; const t = r.url() + JSON.stringify(await r.allHeaders().catch(() => r.headers())) + (r.postData() || ''); if (t.includes(secret)) fuites.push(r.url()); });
  const u = lien(S); secret = nom === 'ancien lien' ? new URLSearchParams(u.split('#')[1]).get('access_token') : u.split('token_hash=')[1]; await page.goto(u); await expect(form(page)).toBeVisible();
  const traces = () => page.evaluate((s) => [location.href, ...(window.navigation ? navigation.entries().map((e) => e.url) : [])].filter((x) => x.includes(s) || /refresh_token/.test(x)), secret);
  if (nom === 'ancien lien') expect(await traces(), 'déjà utilisé : retiré dès l\'ouverture').toEqual([]);
  await choisir(page); await arrive(page); expect(await traces()).toEqual([]); expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => /lien/.test(k)))).toEqual([]); expect(fuites).toEqual([]);
});
test('hors ligne avec un lien : on ne passe pas dans l\'espace du compte déjà ouvert', async ({ page, context }) => {
  const S = await depart(page, context), u = ancien(S); await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false })); await page.goto(u); await expect(form(page)).toBeVisible(); await expect(page.locator('#pwd-compte')).toContainText(B); expect(page.url()).toContain('login.html');
});
test('téléphone : l\'adresse du compte, même longue, tient à l\'écran', async ({ page, context }, info) => {
  await page.setViewportSize({ width: 390, height: 740 }); const S = await depart(page, context, { aConnecte: false }), long = 'prenom.nom-de-famille-tres-long@societe-au-nom-interminable.exemple.test'; S.compte(long, { is_admin: false, role: 'admin', societe: 'SOC-A' });
  await page.goto(ancien(S, long)); await expect(page.locator('#pwd-compte')).toContainText(long); await page.waitForTimeout(1300); await page.screenshot({ path: info.outputPath('compte-390.png') });
  await expect(page.locator('#btn-pwd')).toBeInViewport({ ratio: 1 }); expect(await page.evaluate(() => { const c = document.getElementById('pwd-compte'); return [document.documentElement.scrollWidth - document.documentElement.clientWidth, c.scrollWidth - c.clientWidth]; })).toEqual([0, 0]);
});

// ───────── 12, 13, 14 ─────────
const SOC = 'SOC-A', V = (n, o = {}) => ({ id: 'V' + n, immat: 'ZZ-20' + n + '-ZZ', marque: 'Alpha', modele: 'Un', statut: 'actif', km: 1000, groupes: ['non-classe'], societe: SOC, ...o });
const F = (id, n = 1) => ({ id, fournisseur: 'Garage Exemple', numeroFacture: 'EX-' + n, date: '2026-11-05', type: 'entretien', montantHT: 100, montantTVA: 20, montantTTC: 120, vehiculeImmat: 'ZZ-201-ZZ', description: 'Ligne ' + n, societe: SOC });
const ouvrir = async (page, context, url, tables = {}) => {
  const base = await installerFausseBase(context, { profil: compte(SOC, 'admin'), active: SOC, tables: { vehicules: [V(1)], app_settings: [{ id: SOC, data: { societe: { nom: SOC } } }], ...tables } });
  await page.goto(url); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); await page.waitForTimeout(400); return base;
};
test('sélection multiple : un identifiant piégé reste du texte, et la case le garde exact', async ({ page, context }) => {
  const id = 'a"><img src=x onerror="window.__xss=1">'; await ouvrir(page, context, '/pages/factures.html', { factures: [F(id), F('FA-2', 2)] }); await expect(page.locator('#factures-tbody .fp-bulk-cb')).toHaveCount(2);
  expect(await page.evaluate(() => [...document.querySelectorAll('#factures-tbody .fp-bulk-cb')].map((c) => c.dataset.id).sort())).toEqual(['FA-2', id].sort()); expect(await page.evaluate(() => window.__xss)).toBe(undefined);
  await page.evaluate((i) => [...document.querySelectorAll('.fp-bulk-cb')].find((c) => c.dataset.id === i).click(), id); await expect(page.locator('.fp-bulk-n').first()).toHaveText('1');
});
test('boutons flottants : aucun calcul de position pendant le défilement, un seul à l\'arrêt', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await ouvrir(page, context, '/pages/factures.html', { factures: Array.from({ length: 200 }, (_, i) => F('FA-' + i, i)) }); await page.waitForTimeout(1200);
  const r = await page.evaluate(async () => {
    const vrai = document.elementsFromPoint.bind(document); let n = 0; document.elementsFromPoint = (x, y) => { n++; return vrai(x, y); };
    for (let i = 0; i < 90; i++) { window.scrollBy(0, 25); await new Promise(requestAnimationFrame); } const pendant = n; await new Promise((f) => setTimeout(f, 900)); return { pendant, ensuite: n - pendant };
  });
  expect(r.pendant).toBe(0); expect(r.ensuite).toBeGreaterThan(0); expect(r.ensuite).toBeLessThanOrEqual(2 * 36 * 3);
});
const C = (key, prenom, nom) => ({ key, name: prenom, prenom, nom, societe: SOC }), aff = (n, k) => ({ id: 'a' + n, societe: SOC, veh_id: 'V' + n, ordre: 0, conducteur: 'Alex', debut: '2026-01-01', fin: null, extra: { conducteurKey: k }, deleted_at: null });
const DEUX = { conducteurs: [C('alex-demonstration', 'Alex', 'DEMONSTRATION'), C('alex-modele', 'Alex', 'MODELE'), C('sam', 'Sam', 'FICTIF')], vehicules: [['Alex', 1], ['Alex', 2], ['Sam FICTIF', 3]].map(([chauffeur, n]) => V(n, { chauffeur, prochainCT: '2026-01-10' })), vehicle_assignments: [aff(1, 'alex-demonstration'), aff(2, 'alex-modele')] };
test('homonymes dans Sinistres : dossiers par véhicule et déclarations des conducteurs', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/sinistres.html', { ...DEUX, documents: [1, 2, 3].map((n) => ({ id: 'D' + n, type: 'photo-sinistre', ref: 'ZZ-20' + n + '-ZZ', nom: 'Photo', url: 'https://exemple.test/' + n + '.jpg', societe: SOC })),
    declarations_conducteur: [1, 2].map((n) => ({ id: 'DC' + n, plaque: 'ZZ-20' + n + '-ZZ', type: 'sinistre', message: 'Choc', statut: 'nouveau', created_at: '2026-12-0' + n + 'T10:00:00Z', societe: SOC })) });
  expect(await page.evaluate(() => { const o = {}; document.querySelectorAll('.drive-folder[data-folder]').forEach((d) => { o[d.dataset.folder] = d.querySelectorAll('.drive-folder-sub')[1]?.textContent; }); return o; })).toEqual({ 'ZZ-201-ZZ': 'Alex D.', 'ZZ-202-ZZ': 'Alex M.', 'ZZ-203-ZZ': 'Sam' });
  expect(await page.locator('[title="Conducteur attribué à ce véhicule"]').allTextContents()).toEqual(expect.arrayContaining(['Alex D.', 'Alex M.']));
});
test('homonymes dans Alertes → Relances : contrôle technique à prévoir', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/notifications.html?tab=relances', DEUX); const r = page.locator('#relances'); await expect(r).toContainText('Alex D.'); await expect(r).toContainText('Alex M.'); await expect(r).toContainText('Sam'); await expect(r).not.toContainText('Sam F.');
});
