// SOCIÉTÉS — « Mes sociétés », création d'un client, Paramètres, suppression, import. Une société neuve ne contient que son
// nom ; consulter ses paramètres n'ouvre jamais « Nouveau client » ; rien de ce qui se passe dans l'une ne touche l'autre.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';
import { flotteFictive } from './fixtures/flotte-fictive.js';

const REGLAGES = () => [
  { id: 'PXP', data: { societe: { nom: 'PXP', siret: '111', adresse: '1 rue A, 75001 Paris' }, groupes: { siege: { label: 'Siège', color: '#123456' } }, condConges: { a: [1], b: [2] }, profil: { mailExpediteur: 'envoi@exemple.test' } } },
  { id: 'SOC-B', data: { societe: { nom: 'SOC-B' } } }, { id: 'SOC-C', data: { societe: { nom: 'SOC-C' } } },
  { id: 'global', data: { societe: { nom: 'PXP' } } }, { id: 'jis_billing', data: { x: 1 } },   // lignes techniques : jamais proposées comme sociétés
];
const COMPTES = [{ id: 'u1', email: 'seul@exemple.test', acces: 'admin', societe: 'SOC-B', societes: ['SOC-B'] }, { id: 'u2', email: 'double@exemple.test', acces: 'gestionnaire', societe: 'SOC-B', societes: ['SOC-B', 'SOC-C'] }, { id: 'u3', email: 'ceo@exemple.test', acces: 'ceo', societe: null, societes: [], self: true }];
/** Fonction serveur « manage-users ». refus = nombre de créations de compte refusées avant d'accepter. */
const serveur = (refus = 0) => (nom, c) => {
  if (nom !== 'manage-users') return null;
  if (c.action === 'onboarding_status') return { data: { users: [{ email: 'g@exemple.test', societe: 'PXP', acces: 'gestionnaire', lastSignInAt: '2026-12-01T08:00:00Z', createdAt: '2026-11-01T08:00:00Z' }] }, error: null };
  if (c.action === 'list') return { data: { users: COMPTES, callerAcces: 'ceo', mySociete: null }, error: null };
  return c.action === 'create' && refus-- > 0 ? { data: { error: 'Cet e-mail a déjà un compte.' }, error: null } : { data: { ok: true }, error: null };
};
const installer = async (context, o = {}) => { const base = await installerFausseBase(context, { active: '', tables: { ...flotteFictive('PXP'), app_settings: REGLAGES() }, serveur: serveur(), ...o }); return base; };
const attendre = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 });
const onglet = (page, s) => page.click('#settings-tabs .set-tab[data-sec="' + s + '"]');
const appels = (base, re) => base.journal().filter((x) => x.op === 'serveur' && x.corps && re.test(x.corps.action)).map((x) => x.corps);
const debordement = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
let erreurs;
test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); });
test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

test('« Mes sociétés » : la liste vient du serveur, sans les lignes techniques, et aucune société n\'est ouverte', async ({ page, context }) => {
  await installer(context); await page.goto('/mes-societes.html'); await page.waitForSelector('.ms-chip.active');
  const liste = await page.locator('#ms-list').innerText();
  expect(liste).toMatch(/PXP[\s\S]*SOC-B[\s\S]*SOC-C/); expect(liste).not.toMatch(/jis_|global/); expect(await page.evaluate(() => window.__fpSoc)).toBe('');
  await page.click('[data-detail="PXP"]'); await expect(page.locator('#ms-mail')).toContainText('envoi@exemple.test');
});

test('créer un client : son nom et rien d\'autre, tout est vide, les autres sociétés ne bougent pas', async ({ page, context }) => {
  const base = await installer(context); await page.goto('/mes-societes.html'); await page.waitForSelector('.ms-chip.active');
  await page.click('#ms-add'); const saisir = async (nom) => { await page.fill('#fp-ns-nom', nom); await page.fill('#fp-ns-email', 'a@exemple.test'); await page.fill('#fp-ns-mdp', 'motdepasse1'); };
  const boite = await page.locator('#fp-nouveau-client-modal > *').first().boundingBox(), vue = page.viewportSize(); expect(Math.abs(boite.x + boite.width / 2 - vue.width / 2), 'fenêtre centrée').toBeLessThan(3);
  await saisir('soc b'); await page.click('#fp-ns-ok'); await expect(page.locator('#fp-ns-err')).toContainText('existe déjà');       // même nom écrit autrement
  await page.keyboard.press('Escape'); await expect(page.locator('#fp-nouveau-client-modal')).toHaveCount(0);
  await page.click('#ms-add'); await saisir('  Garage   Martin '); await page.keyboard.press('Enter'); await page.waitForURL(/parametres\.html/); await attendre(page);
  await expect(page.locator('#onboard-welcome')).toBeVisible();
  expect(await page.evaluate(() => [window.__fpSoc, FP_DATA.vehicules.length, FP_DATA.conducteurs.length, FP_DATA.amendes.length, FP_DATA.factures.length])).toEqual(['Garage Martin', 0, 0, 0, 0]);
  const { lastTab, ...neuve } = base.reglages('Garage Martin'); expect(neuve).toEqual({ societe: { nom: 'Garage Martin' } });
  expect(await page.inputValue('#f-societe-nom')).toBe('Garage Martin'); expect(appels(base, /^create$/).map((c) => c.societe)).toEqual(['Garage Martin']);
  for (const l of REGLAGES()) expect(base.reglages(l.id)).toEqual(l.data);
});

test('société neuve : zéro partout, et aucune alerte sur des véhicules qui n\'existent pas', async ({ page, context }) => {
  await installer(context, { active: 'SOC-C' }); await page.goto('/dashboard.html'); await attendre(page); await page.waitForTimeout(600);
  expect(await page.evaluate(() => FP.buildAlertes(FP_DATA).filter((a) => a.vehicule || a.vehicules || a.immat).length)).toBe(0);
  expect(await page.evaluate(() => (FP.settings.get().taches || []).length)).toBe(0);
  const chiffres = await page.evaluate(() => [...document.querySelectorAll('[id^="kpi-"]')].filter((e) => e.getClientRects().length && !e.children.length).map((e) => e.id + '=' + e.textContent.trim()));
  expect(chiffres.length).toBeGreaterThan(2); expect(chiffres.filter((c) => /[1-9]/.test(c.split('=')[1])), 'chiffres non nuls').toEqual([]);
});

test('société neuve : ouvrir une page n\'enregistre rien', async ({ context }) => {
  const base = await installer(context, { profil: compte('SOC-C', 'admin') });
  await Promise.all(['dashboard.html', 'pages/taches.html', 'pages/vehicules.html', 'pages/conducteurs.html', 'pages/controle.html', 'pages/sinistres.html'].map(async (u) => { const p = await context.newPage(); await p.goto('/' + u); await attendre(p); await p.waitForTimeout(2600); }));   // reprises et semis partent jusqu'à 2 s après
  expect(base.journal().filter((e) => /ecriture|suppression|fonction/.test(e.op)).map((e) => e.page + ' ' + (e.table || e.nom))).toEqual([]); expect(base.reglages('SOC-C')).toEqual({ societe: { nom: 'SOC-C' } });
});

test('compte refusé pendant la création : expliqué, puis corrigé sans créer la société deux fois', async ({ page, context }) => {
  const base = await installer(context, { serveur: serveur(1) }); await page.goto('/mes-societes.html'); await page.waitForSelector('.ms-soc [data-open]');
  await page.click('#ms-add'); await page.fill('#fp-ns-nom', 'Soc D'); await page.fill('#fp-ns-email', 'pris@exemple.test'); await page.fill('#fp-ns-mdp', 'motdepasse1'); await page.click('#fp-ns-ok');
  await expect(page.locator('#fp-ns-err')).toContainText('est créée, mais pas le compte');
  await page.fill('#fp-ns-email', 'libre@exemple.test'); await page.click('#fp-ns-ok'); await page.waitForURL(/parametres\.html/);
  expect(base.table('app_settings').filter((l) => /soc d/i.test(l.id))).toHaveLength(1);
});

test('un compte client n\'a pas accès à « Mes sociétés » ; un profil inconnu du navigateur est d\'abord relu', async ({ page, context, browser, baseURL }) => {
  await installer(context, { profil: compte('SOC-B') }); await page.goto('/mes-societes.html'); await page.waitForURL(/dashboard\.html/);
  const autre = await browser.newContext({ baseURL, serviceWorkers: 'block' }); await installer(autre); const p = await autre.newPage();
  await p.goto('/chargement.html'); await p.evaluate(() => localStorage.removeItem('fp_profile')); await p.goto('/mes-societes.html'); await p.waitForSelector('.ms-soc [data-open]'); expect(p.url()).toMatch(/mes-societes/); await autre.close();
});

test('Paramètres : seul le champ modifié est enregistré, ce qu\'un collègue vient de changer est gardé', async ({ page, context }) => {
  const base = await installer(context, { active: 'PXP' }); await page.goto('/pages/parametres.html'); await attendre(page);
  await onglet(page, 'societe'); await page.fill('#f-societe-siret', '222'); base.ailleurs('PXP', (d) => { d.societe.adresse = '9 rue Neuve, 69000 Lyon'; });
  await page.click('#btn-save-societe'); await expect.poll(() => base.reglages('PXP').societe.siret).toBe('222');
  expect(base.reglages('PXP').societe.adresse).toContain('Lyon'); expect(Object.keys(base.reglages('PXP').profil), 'aucun modèle d\'e-mail figé au passage').toEqual(['mailExpediteur']);
  expect((await page.locator('#soc-switch option').allInnerTexts())).toEqual(['PXP', 'SOC-B', 'SOC-C']);
});

test('Paramètres ne s\'ouvre jamais sur « Nouveau client », même avec l\'ancienne adresse ?pp=nouvelle-societe', async ({ page, context }) => {
  await installer(context, { active: 'SOC-B' });
  for (const url of ['/pages/parametres.html?pp=nouvelle-societe', '/pages/parametres.html']) {
    await page.goto(url); await attendre(page); await onglet(page, 'societe'); await page.waitForTimeout(900);
    await expect(page.locator('#fp-nouveau-client-modal')).toHaveCount(0); expect(await page.inputValue('#f-societe-nom')).toBe('SOC-B');
  }
});

test('sauvegarde complète et export : signés, et jamais réimportés dans une autre société', async ({ page, context }) => {
  const base = await installer(context, { active: 'PXP' }); await page.goto('/pages/parametres.html'); await attendre(page); await onglet(page, 'donnees');
  const fichier = async (bouton) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(bouton)]); return { nom: d.suggestedFilename(), contenu: JSON.parse(readFileSync(await d.path(), 'utf8')) }; };
  const tout = await fichier('#btn-backup'); expect(tout.nom).toContain('toutes-societes'); expect(tout.contenu.app_settings).toHaveLength(5); expect(tout.contenu.vehicules).toHaveLength(58);
  expect((await fichier('#btn-export-all')).contenu._parcPilot.societe).toBe('PXP');
  const poser = (o) => page.setInputFiles('#import-file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(o)) });
  await poser({ _parcPilot: { societe: 'SOC-B' }, loueurs: [{ id: 'x', nom: 'L' }] }); await expect(page.getByText('ne peuvent pas être importés')).toBeVisible(); await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  await poser({ type: 'sauvegarde-complete', vehicules: [1] }); await expect(page.getByText('C\'est une sauvegarde complète')).toBeVisible();
  expect(base.reglages('PXP').loueurs).toBeUndefined(); expect(base.reglages('PXP').vehicules).toBeUndefined();
});

test('supprimer une société : conséquences annoncées, comptes retirés, données gardées, les autres intactes', async ({ page, context }) => {
  const base = await installer(context, { active: 'SOC-B' }); await page.goto('/pages/parametres.html'); await attendre(page);
  await onglet(page, 'societe'); await page.click('#btn-del-societe'); await page.locator('.fp-dlg-backdrop input').fill('soc-b'); await page.keyboard.press('Enter');
  await expect(page.locator('.fp-dlg-backdrop').last()).toContainText(/1 compte\(s\) supprimé\(s\), 1 compte\(s\) partagé/); await page.locator('.fp-dlg-ok').last().click();
  await page.waitForURL(/mes-societes/); await page.waitForSelector('.ms-soc [data-open]');
  expect(appels(base, /delete|set_societes/)).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'delete', id: 'u1' }), expect.objectContaining({ action: 'set_societes', id: 'u2', societes: ['SOC-C'] })]));
  expect(base.reglages('SOC-B').archivee).toBeTruthy(); expect(base.reglages('PXP')).toEqual(REGLAGES()[0].data); await expect(page.locator('#ms-list')).not.toContainText('SOC-B');
});

test('administrateur d\'un client : aucun nom d\'une autre société, ni sélecteur, ni sauvegarde complète', async ({ page, context }) => {
  await installer(context, { profil: compte('SOC-B', 'admin'), serveur: () => ({ data: { users: [], callerAcces: 'admin', mySociete: 'SOC-B' }, error: null }) }); await page.goto('/pages/parametres.html'); await attendre(page); await page.waitForTimeout(400);
  expect(await page.content()).not.toContain('SOC-C'); await expect(page.locator('#soc-switch-block')).toHaveCount(0); await expect(page.locator('#backup-card')).toHaveCount(0);
  expect(await page.locator('#groupes-form [data-grp-label]').evaluateAll((l) => l.map((x) => x.value))).toEqual(['À vendre', 'Non classé']);
});

test('import en masse : la destination est écrite sur le bouton et respectée', async ({ page, context }) => {
  const base = await installer(context, { active: 'SOC-B' }); await page.goto('/pages/parametres.html'); await attendre(page); await onglet(page, 'donnees');
  await expect(page.locator('#imp-run-nom')).toHaveText('Importer dans SOC-B');
  await page.fill('#imp-text', 'Immatriculation;Marque\nZZ-901-ZZ;Essai\nZZ-902-ZZ;Essai'); await page.click('#imp-analyze'); await page.click('#imp-run');
  await expect.poll(() => base.table('vehicules').filter((v) => v.societe === 'SOC-B').length).toBe(2); expect(base.table('vehicules')).toHaveLength(60);
});

test.describe('téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('rien ne dépasse : « Mes sociétés », « Nouveau client » et chaque onglet des Paramètres', async ({ page, context }) => {
    await installer(context); await page.goto('/mes-societes.html'); await page.waitForSelector('.ms-chip.active'); expect(await debordement(page)).toBeLessThanOrEqual(0); await page.click('#ms-add'); expect(await debordement(page)).toBeLessThanOrEqual(0); await page.keyboard.press('Escape');
    await page.evaluate(() => FP.setActiveSociete('PXP')); await page.goto('/pages/parametres.html'); await attendre(page); const trop = [];
    for (const s of await page.locator('#settings-tabs .set-tab[data-sec]').evaluateAll((l) => l.map((b) => b.dataset.sec))) { await onglet(page, s); await page.waitForTimeout(100); if (await debordement(page) > 0) trop.push(s); }
    expect(trop).toEqual([]);
  });
});
