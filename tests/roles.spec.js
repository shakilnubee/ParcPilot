// RÔLES À L'ÉCRAN — un gestionnaire ne se voit pas proposer la configuration (la base la refuserait), et garde tous ses gestes de travail.
// Les droits eux-mêmes sont essayés dans la base : tests/securite/roles.sql. Comptes et données : tests/serveur-societe.spec.js.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const V = (id, o = {}) => ({ id, immat: 'ZZ-10' + id.slice(-1) + '-ZZ', marque: 'Renault', modele: 'Clio', statut: 'actif', km: 1000, societe: 'SOC-A', groupes: ['direction'], ...o });
const REGLAGES = () => ({ societe: { nom: 'SOC-A' }, notif: { ctJours: 45 }, groupes: { direction: { label: 'Direction', color: '#123456', custom: true } } });
const ouvrir = async (page, context, role, url, o = {}) => {
  const base = await installerFausseBase(context, { profil: compte('SOC-A', role), tables: { vehicules: [V('V1'), V('V2')], app_settings: [{ id: 'SOC-A', data: REGLAGES() }], ...o } });
  await page.goto(url); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); await page.waitForTimeout(400); return base;
};
const onglet = (page, s) => page.click('#settings-tabs .set-tab[data-sec="' + s + '"]');
const refus = (base) => base.journal().filter((x) => x.refuse).map((x) => x.table + ':' + x.refuse);
let erreurs;
test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); });
test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

test('Paramètres : le gestionnaire voit les groupes et les seuils sans pouvoir les changer ; l\'admin le peut', async ({ page, context }) => {
  const base = await ouvrir(page, context, 'gestionnaire', '/pages/parametres.html'); await onglet(page, 'groupes');
  expect(await page.locator('#groupes-form input').evaluateAll((L) => L.map((i) => i.value).join())).toContain('Direction');
  for (const s of ['#btn-add-groupe', '#btn-reset-groupes', '#btn-save-groupes', '[data-grp-del]']) await expect(page.locator(s + ':visible')).toHaveCount(0);
  await onglet(page, 'notifications'); for (const s of ['#btn-save-notif', '#btn-reset-notif', '#cron-super']) await expect(page.locator(s)).toBeHidden();
  expect(await page.evaluate(() => [FP.groupes.create('Chantier'), FP.groupes.create('direction').key])).toEqual([null, 'direction']);   // réutiliser un groupe existant reste possible
  await page.waitForTimeout(500); expect(base.table('vehicules').map((v) => v.groupes)).toEqual([['direction'], ['direction']]); expect(base.reglages('SOC-A').groupes).toEqual(REGLAGES().groupes); expect(refus(base)).toEqual([]);
  const b2 = await (async () => { const c = await context.browser().newContext({ baseURL: test.info().project.use.baseURL }), p = await c.newPage(); const b = await ouvrir(p, c, 'admin', '/pages/parametres.html'); await onglet(p, 'groupes'); await expect(p.locator('#btn-add-groupe')).toBeVisible(); await expect(p.locator('[data-grp-del]').first()).toBeVisible();
    expect(await p.evaluate(() => FP.groupes.create('Chantier').created)).toBe(true); await expect.poll(() => Object.keys(b.reglages('SOC-A').groupes)).toContain('chantier');
    await onglet(p, 'notifications'); await expect(p.locator('#cron-super')).toBeHidden(); await c.close(); return b; })(); expect(refus(b2)).toEqual([]);
});

test('Compte : replier puis déplier la carte garde « Utilisateurs & accès » pour l\'admin', async ({ page, context }) => {
  await ouvrir(page, context, 'admin', '/pages/parametres.html'); await onglet(page, 'compte');
  const bloc = page.locator('[data-collapse-keep]').filter({ hasText: 'Utilisateurs' }).first(), fleche = page.locator('.settings-section[data-sec="compte"] .fp-card-collapse').first();
  await expect(bloc).toBeVisible(); await fleche.click(); await expect(bloc).toBeHidden(); await fleche.click(); await expect(bloc).toBeVisible();
  await fleche.click(); await page.reload(); await page.waitForFunction(() => window.FP && !window.__fpChargement); await onglet(page, 'compte'); await expect(bloc).toBeHidden(); await fleche.click(); await expect(bloc).toBeVisible();
});

test('Domaine d\'envoi : l\'admin le voit, seul le CEO le change', async ({ page, context }) => {
  const base = await ouvrir(page, context, 'admin', '/pages/parametres.html'); await onglet(page, 'societe');
  await expect(page.locator('#prof-mailDomaineEnvoi')).toHaveAttribute('readonly', ''); await expect(page.locator('#prof-mailExpediteur')).not.toHaveAttribute('readonly', '');
  await page.evaluate(() => { const s = FP.settings.get(); s.profil = { ...s.profil, mailDomaineEnvoi: 'autre.test' }; FP.settings.save(s); }); await expect.poll(() => refus(base).length).toBeGreaterThan(0); expect((base.reglages('SOC-A').profil || {}).mailDomaineEnvoi).toBeFalsy();
});

test('Véhicules : le gestionnaire ne crée ni ne renomme un groupe, mais peut en masquer un', async ({ page, context }) => {
  const base = await ouvrir(page, context, 'gestionnaire', '/pages/vehicules.html'); await expect(page.locator('#grp-add-btn')).toHaveCount(0); await expect(page.locator('#bulk-add-groupe option[value="__new__"]')).toHaveCount(0);
  await page.locator('[data-grp-gear="direction"]').click({ force: true }); await expect(page.locator('#grp-label')).toBeDisabled(); await expect(page.locator('#grp-color')).toBeDisabled();
  await page.check('#grp-hidden', { force: true }); await page.click('#grp-save'); await expect.poll(() => base.reglages('SOC-A').groupesHidden).toEqual(['direction']); expect(base.reglages('SOC-A').groupes).toEqual(REGLAGES().groupes); expect(refus(base)).toEqual([]);
});

test('« À vérifier (mails) » : le gestionnaire a l\'onglet, sa pastille et la carte du tableau de bord, sans la récupération réservée au CEO', async ({ page, context }) => {
  const mail = { id: 'm1', message_id: 'g1', societe: 'SOC-A', statut: 'a_verifier', domaine: 'facture', objet: 'Facture de révision', expediteur: 'garage@exemple.test', recu_le: '2026-12-20T09:00:00Z', cree_le: '2026-12-20T09:00:00Z', pieces: [] };
  await ouvrir(page, context, 'gestionnaire', '/pages/notifications.html?tab=averifier', { gmail_a_verifier: [mail, { ...mail, id: 'm2', societe: 'SOC-B', objet: 'Mail de SOC-B' }] });
  await expect(page.locator('#tab-averifier')).toBeVisible(); await expect(page.locator('#tab-averifier')).toContainText('1'); await expect(page.locator('#suivi-averifier')).toContainText('Facture de révision'); await expect(page.locator('#suivi-averifier')).not.toContainText('SOC-B');
  await expect(page.locator('#gav-backfill')).toHaveCount(0); expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.goto('/dashboard.html'); await page.waitForFunction(() => window.FP && !window.__fpChargement); await expect(page.locator('#dash-mails-card')).toBeVisible(); await expect(page.locator('#dash-mails-list')).toContainText('Facture de révision');
});

test('Gmail, assureurs : rien de réservé à l\'admin n\'est proposé au gestionnaire', async ({ page, context }) => {
  await ouvrir(page, context, 'gestionnaire', '/pages/factures.html'); await expect(page.locator('#btn-gmail-box')).toBeHidden(); await expect(page.locator('#btn-import-lot')).toBeVisible();
  await page.goto('/pages/contrats.html'); await page.waitForFunction(() => window.FP && !window.__fpChargement); await page.waitForTimeout(600); await expect(page.locator('[data-assur-cta]')).toHaveCount(0);
});

test('Admin : l\'onglet « À vérifier » s\'ouvre, et « Ajouter un assureur » ouvre bien le panneau', async ({ page, context }) => {
  await ouvrir(page, context, 'admin', '/pages/notifications.html?tab=averifier'); await expect(page.locator('#suivi-averifier')).toBeVisible();
  await page.goto('/pages/contrats.html'); await page.waitForFunction(() => window.FP && !window.__fpChargement); await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector('[data-assur-cta]').click()); expect(await page.evaluate(() => document.getElementById('assur-config').classList.contains('hidden'))).toBe(false);
});

test('Connexion Gmail : un lien reçu, non demandé depuis Parc Pilot, ne branche aucune boîte', async ({ page, context }) => {
  await ouvrir(page, context, 'admin', '/pages/aide.html'); let appels = 0; await page.route('**/functions/v1/gmail-oauth', (r) => { appels++; return r.fulfill({ json: { ok: true, email: 'boite@exemple.test' } }); });
  await page.goto('/gmail-callback.html?code=x&state=SOC-A::a'); await expect(page.locator('#err')).toBeVisible(); expect(appels).toBe(0);
  await page.evaluate(() => sessionStorage.setItem('fp_gmail_state', 'SOC-A::a')); await page.goto('/gmail-callback.html?code=x&state=SOC-A::a'); await expect(page.locator('#ok')).toBeVisible(); expect(appels).toBe(1);
});

test('Notifications : un compte passé dans une autre société pendant que sa page est ouverte est réinscrit dans la nouvelle, sans changer d\'onglet', async ({ page, context }) => {
  await context.addInitScript(() => {
    const sub = { endpoint: 'https://push.test/1', toJSON: () => ({ endpoint: 'https://push.test/1', keys: { p256dh: 'k', auth: 'a' } }), unsubscribe: async () => true }, reg = { pushManager: { getSubscription: async () => sub, subscribe: async () => sub } };
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register: async () => reg, ready: Promise.resolve(reg), getRegistration: async () => reg, addEventListener() {} } });
    window.PushManager = window.PushManager || function () {}; const N = function () {}; N.permission = 'granted'; N.requestPermission = async () => 'granted'; window.Notification = N;
  });
  const base = await ouvrir(page, context, 'gestionnaire', '/pages/aide.html', { app_settings: ['SOC-A', 'SOC-B'].map((id) => ({ id, data: { societe: { nom: id } } })), push_subscriptions: [{ id: 'd1', societe: 'SOC-A', user_id: 'uid-test', endpoint: 'https://push.test/1' }] });
  await page.evaluate(() => localStorage.setItem('fp_push_uid', window.__fpUid)); await page.reload(); await page.waitForFunction(() => /SOC-A/.test(sessionStorage.getItem('fp_push_vu') || ''), null, { timeout: 15000 });
  base.comptes['uid-test'].societe = 'SOC-B'; base.tables.push_subscriptions = [];                      // ce que fait le serveur quand le compte change de société
  await page.reload(); await expect.poll(() => base.table('push_subscriptions').map((x) => x.societe), { timeout: 20000 }).toEqual(['SOC-B']);
});
