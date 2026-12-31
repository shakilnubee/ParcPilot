// PRESTATAIRES carte carburant / badge de péage — le catalogue est commun, mais chaque société n'affiche que ceux qu'elle a
// activés ou dont elle a déjà des données. Une société neuve n'en a aucun : ni menu, ni tableau, ni fiche, ni liste.
import { test, expect } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';
import { flotteFictive } from './fixtures/flotte-fictive.js';

const NOMS = /total ?energies|total fleet|\bulys\b|\bsanef\b|\bdkv\b/i;
const cond = (soc) => [{ key: 'alpha-test', name: 'Alpha TEST', prenom: 'Alpha', nom: 'TEST', manuel: true, masque: false, societe: soc }];
const attendre = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 });
const menu = (page) => page.evaluate(() => [...document.querySelectorAll('.fp-subnav[data-for="controle.html"] .fp-subnav-item')].map((a) => a.textContent.trim()));
const ouvrir = async (page, chemin) => { await page.goto(chemin); await attendre(page); };
const neuve = (context, acces = 'admin', o = {}) => installerFausseBase(context, { profil: compte('SOC-C', acces), tables: { app_settings: [{ id: 'SOC-C', data: { societe: { nom: 'SOC-C' } } }], conducteurs: cond('SOC-C') }, ...o });
let erreurs;
test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); });
test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

test('société neuve : aucun prestataire dans le menu, et leurs noms n\'apparaissent sur aucune page', async ({ context }) => {
  test.setTimeout(120000);
  await neuve(context);
  const pages = ['/dashboard.html'].concat(readdirSync('pages').filter((f) => /\.html$/.test(f) && !/^(manuel|guide|aide)\.html$/.test(f)).map((f) => '/pages/' + f));   // le mode d'emploi, lui, les explique
  const vus = [];
  await Promise.all([0, 1, 2, 3].map(async (n) => {
    const page = await context.newPage();
    for (const chemin of pages.filter((_, i) => i % 4 === n)) {
      await page.goto(chemin); await attendre(page).catch(() => {}); await page.waitForTimeout(400);
      const texte = await page.evaluate(() => document.body.innerText); const m = texte.match(new RegExp('.{0,30}(?:' + NOMS.source + ').{0,30}', 'i'));
      if (m) vus.push(chemin + ' : ' + m[0].replace(/\s+/g, ' '));
      const barre = await menu(page); if (barre.length) expect(barre, chemin).toEqual(['Contrôle', 'Cartes & badges', 'Relevé KM']);
    }
  }));
  expect(vus).toEqual([]);
});

test('activer un prestataire du catalogue : menu, tableau et fiche suivent, et c\'est gardé pour cette société seulement', async ({ page, context }) => {
  const base = await neuve(context); await ouvrir(page, '/pages/controle.html?tab=cartes');
  await expect(page.locator('#cb-presta-manage')).toContainText('Aucune carte carburant ni badge de péage'); await expect(page.locator('#cb-search')).toBeHidden();
  await page.click('[data-presta-add]'); const f = page.locator('#fp-presta-ov'); await expect(f).toBeVisible();
  await expect(f.locator('[data-np]')).toHaveCount(4); await expect(f, 'fenêtre entièrement apparue').toHaveCSS('opacity', '1'); await page.keyboard.press('Escape'); await expect(f).toHaveCount(0);
  await page.click('[data-presta-add]'); await f.locator('[data-np="total"]').click();
  await expect(page.locator('#pane-total')).toBeVisible(); expect(await menu(page)).toEqual(['Total Fleet', 'Contrôle', 'Cartes & badges', 'Relevé KM']);
  await page.waitForFunction(() => !FP.persist.stuckCount || !FP.persist.stuckCount()); await expect.poll(() => (base.reglages('SOC-C').prestatairesNatifs || {}).total).toBe('actif');
  await ouvrir(page, '/pages/controle.html?tab=cartes'); await expect(page.locator('#cb-body')).toContainText('Carte TotalEnergies'); await expect(page.locator('#cb-body')).not.toContainText('Ulys');
  await ouvrir(page, '/pages/conducteurs.html?cond=alpha-test'); await expect(page.locator('#drawer-body')).toContainText('Carte carburant TotalEnergies'); await expect(page.locator('#drawer-body')).not.toContainText('Ulys');
});

test('créer, renommer, désactiver, réactiver et supprimer un prestataire à soi', async ({ page, context }) => {
  const base = await neuve(context); await ouvrir(page, '/pages/controle.html?tab=cartes');
  const perso = () => base.reglages('SOC-C').prestatairesPerso || [], ligne = page.locator('.cb-pr'), dire = async (t) => { await page.fill('.fp-dlg-input', t); await page.keyboard.press('Enter'); };
  await page.click('[data-presta-add]'); await page.click('#fp-np-ok'); await expect(page.locator('#fp-np-err')).toContainText('Donne le nom');
  await page.fill('#fp-np-nom', 'Péage Express'); await page.check('[name="fp-np-type"][value="peage"]'); await page.press('#fp-np-nom', 'Enter');
  await expect.poll(perso).toEqual([{ id: 'p_peageexpress', nom: 'Péage Express', type: 'peage', statut: 'actif' }]); expect(await menu(page)).toEqual(['Péage Express', 'Contrôle', 'Cartes & badges', 'Relevé KM']);
  await page.evaluate(() => switchTab('cartes', true)); await expect(ligne).toContainText('Péage Express');
  await ligne.locator('[data-presta-nom]').click(); await dire('Badges Nord'); await expect(ligne).toContainText('Badges Nord'); await expect.poll(() => perso()[0].alias).toEqual(['Péage Express']);
  expect(await page.evaluate(() => (FP.prestataireParFournisseur('PEAGE EXPRESS SAS') || {}).id), 'factures à l\'ancien nom reconnues').toBe('p_peageexpress');
  await ligne.locator('[data-presta-off]').click(); await expect(ligne).toContainText('Désactivé'); expect(await menu(page)).toEqual(['Contrôle', 'Cartes & badges', 'Relevé KM']); await expect(page.locator('#cb-search')).toBeHidden();
  await ligne.locator('[data-presta-on]').click(); await expect(ligne).toContainText('Actif'); expect(await menu(page)).toContain('Badges Nord');
  await ligne.locator('[data-rm-presta]').click(); await page.locator('.fp-dlg-btn').last().click(); await expect(page.locator('#cb-presta-manage')).toContainText('Aucune carte carburant'); await expect.poll(perso).toEqual([]);
});

test('société qui a déjà des données : ses prestataires sont affichés sans rien régler, et s\'archivent sans rien perdre', async ({ page, context }) => {
  const f = flotteFictive('PXP'); f.factures.push({ ...f.factures[0], id: 'T1', fournisseur: 'TotalEnergies Marketing', type: 'carburant', source: null, societe: 'PXP' }, { ...f.factures[0], id: 'S1', fournisseur: 'Sanef', type: 'peage', source: 'sanef', societe: 'PXP' });
  const base = await installerFausseBase(context, { profil: compte('PXP', 'admin'), tables: { ...f, app_settings: [{ id: 'PXP', data: { societe: { nom: 'PXP' }, condBadgeUlys: { 'alpha-test01': '12345678' }, prestatairesPerso: [{ id: 'p_dkv', nom: 'DKV', type: 'carburant' }] } }] } });
  await ouvrir(page, '/pages/controle.html?tab=cartes'); expect(await menu(page)).toEqual(['Total Fleet', 'Ulys', 'Sanef', 'DKV', 'Contrôle', 'Cartes & badges', 'Relevé KM']);
  expect(base.reglages('PXP').prestatairesNatifs, 'rien n\'est enregistré tout seul').toBeUndefined();
  const total = page.locator('.cb-pr', { hasText: 'TotalEnergies' }); await expect(total.locator('[data-rm-presta]')).toHaveCount(0); await expect(total.locator('[data-presta-off]')).toHaveText('Archiver');
  const factures = await page.evaluate(() => FP_DATA.factures.length); await total.locator('[data-presta-off]').click(); await expect(total).toContainText('Archivé');
  expect(await menu(page)).toEqual(['Ulys', 'Sanef', 'DKV', 'Contrôle', 'Cartes & badges', 'Relevé KM']); expect(await page.evaluate(() => FP_DATA.factures.length)).toBe(factures);
  await ouvrir(page, '/pages/controle.html?tab=total'); await expect(page.locator('#pane-total')).toBeHidden(); await expect(page.locator('#pane-cartes')).toBeVisible();   // ancien lien : on retombe sur le dernier onglet consulté, pas sur une page vide
});

test('un gestionnaire voit les prestataires de sa société, sans pouvoir les changer', async ({ page, context }) => {
  const base = await neuve(context, 'gestionnaire', { tables: { app_settings: [{ id: 'SOC-C', data: { societe: { nom: 'SOC-C' }, prestatairesNatifs: { ulys: 'actif' } } }], conducteurs: cond('SOC-C') } });
  await ouvrir(page, '/pages/controle.html?tab=cartes'); await expect(page.locator('.cb-pr')).toContainText('Ulys'); await expect(page.locator('.cb-pr button')).toHaveCount(0); await expect(page.locator('[data-presta-add]')).toHaveCount(0);
  expect(base.reglages('SOC-C').prestatairesNatifs).toEqual({ ulys: 'actif' });
});

test('fenêtre d\'ajout et panneau : rien ne dépasse sur un téléphone, en clair comme en sombre', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await neuve(context); await ouvrir(page, '/pages/controle.html?tab=cartes');
  for (const sombre of [false, true]) {
    await page.evaluate((s) => document.body.classList.toggle('fp-dark', s), sombre); await page.click('[data-presta-add]');
    expect(await page.evaluate(() => [...document.querySelectorAll('#fp-presta-ov *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length)).toBe(0); await page.click('#fp-np-cancel');
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

// Société neuve qui a seulement importé une facture (aucun prestataire réglé).
const avecFacture = (context, o) => installerFausseBase(context, { profil: compte('SOC-C', 'admin'), tables: { app_settings: [{ id: 'SOC-C', data: { societe: { nom: 'SOC-C' } } }], conducteurs: cond('SOC-C'),
  factures: [{ ...flotteFictive('SOC-C').factures[0], id: 'F-TEST', date: '2026-11-05', type: 'carburant', ...o, societe: 'SOC-C' }] } });

test('lien vers un prestataire non activé : on propose de l\'activer, sans fenêtre surprise ; un gestionnaire est renvoyé vers l\'admin', async ({ page, context }) => {
  const base = await neuve(context); await ouvrir(page, '/pages/controle.html?tab=ulys');
  const avis = page.locator('.cb-pr-avis'); await expect(avis).toContainText('Ulys n\'est pas activé'); await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0);
  expect((base.reglages('SOC-C').prestatairesNatifs || {}).ulys, 'rien activé sans clic').toBeUndefined();
  await avis.locator('[data-presta-active]').click(); await expect(page.locator('#pane-ulys')).toBeVisible(); expect(await menu(page)).toContain('Ulys');
  await expect.poll(() => (base.reglages('SOC-C').prestatairesNatifs || {}).ulys).toBe('actif');
});
test('lien vers un prestataire non activé, vu par un gestionnaire : pas de bouton', async ({ page, context }) => {
  await neuve(context, 'gestionnaire'); await ouvrir(page, '/pages/controle.html?tab=total');
  await expect(page.locator('.cb-pr-avis')).toContainText('Demande à ton administrateur'); await expect(page.locator('[data-presta-active]')).toHaveCount(0);
});
test('premier passage sur un appareil : l\'onglet demandé s\'ouvre dès que les factures sont lues, sans dire « pas activé »', async ({ page, context }) => {
  await avecFacture(context, { numeroFacture: 'T1', fournisseur: 'TotalEnergies', source: 'presta-total' });
  await ouvrir(page, '/pages/controle.html?tab=total'); await expect(page.locator('#pane-total')).toBeVisible(); await expect(page.locator('.cb-pr-avis')).toHaveCount(0);
  expect(await menu(page)).toEqual(['Total Fleet', 'Contrôle', 'Cartes & badges', 'Relevé KM']);
});
test('facture DKV importée avant toute activation : son onglet existe, elle y est, et on peut le renommer ou l\'archiver', async ({ page, context }) => {
  const base = await avecFacture(context, { numeroFacture: 'D1', fournisseur: 'DKV EURO SERVICE', source: 'presta-dkv' });
  await ouvrir(page, '/pages/controle.html?tab=p_dkv'); await expect(page.locator('#pane-p_dkv')).toBeVisible(); await expect(page.locator('#pane-p_dkv')).toContainText('D1');
  await page.evaluate(() => switchTab('cartes', true)); const ligne = page.locator('.cb-pr'); await expect(ligne).toHaveCount(1); await expect(ligne).toContainText('1 facture');
  await ligne.locator('[data-presta-off]').click(); await expect(ligne).toContainText('Archivé'); expect(await menu(page)).not.toContain('DKV');
  await expect.poll(() => (base.reglages('SOC-C').prestatairesPerso || []).map((x) => x.id + ':' + x.statut)).toEqual(['p_dkv:desactive']);
  expect(await page.evaluate(() => { const s = FP.settings.get(); s.prestatairesPerso = [{ id: 'p_dkvmobility', nom: 'DKV Mobility', type: 'carburant', statut: 'actif' }]; return FP.prestatairesTous().filter((p) => /dkv/i.test(p.nom)).length; }), 'pas de second DKV').toBe(1);
});
test('société neuve : aucun assureur, loueur, garage ni fournisseur', async ({ page, context }) => {
  await neuve(context); await ouvrir(page, '/pages/contrats.html');
  const r = await page.evaluate(() => { const s = FP.settings.get(), n = (v) => Array.isArray(v) ? v.length : Object.keys(v || {}).length;
    return { assureurs: n(s.assureurs), loueurs: n(s.loueurs), garages: n(s.garages), prestataires: n(s.prestataires), persos: n(s.prestatairesPerso), actifs: FP.prestatairesActifs().length, contrats: n(s.localeaseContrats) }; });
  expect(r).toEqual({ assureurs: 0, loueurs: 0, garages: 0, prestataires: 0, persos: 0, actifs: 0, contrats: 0 });
});
test('menu de gauche : même hauteur au premier affichage, une fois les données lues, et au retour d\'une autre page', async ({ page, context }) => {
  await avecFacture(context, { numeroFacture: 'T1', fournisseur: 'TotalEnergies', source: 'presta-total' });
  const haut = () => page.evaluate(() => [...document.querySelectorAll('aside nav > a[data-nav]')].filter((a) => a.offsetParent).map((a) => a.dataset.nav + ':' + Math.round(a.getBoundingClientRect().top)).join(' '));
  await ouvrir(page, '/pages/factures.html'); const a = await haut(); await page.waitForTimeout(500); expect(await haut()).toBe(a);
  await page.goto('/pages/controle.html', { waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => document.querySelectorAll('aside nav > a[data-nav]').length > 3); const m0 = await menu(page), h0 = await haut();
  expect(m0, 'le prestataire est là dès le premier affichage').toContain('Total Fleet'); await attendre(page); await page.waitForTimeout(500); expect(await menu(page), 'mémoire déjà remplie : rien ne bouge').toEqual(m0); expect(await haut()).toBe(h0);
  await page.goBack(); await attendre(page); await page.waitForTimeout(300); expect(await haut()).toBe(a);
});
test('ticket carburant sans fournisseur lu : le fournisseur n\'est pas deviné, il est demandé, même chez PXP', async ({ page, context }) => {
  await installerFausseBase(context, { profil: compte('PXP', 'admin'), tables: { ...flotteFictive('PXP'), app_settings: [{ id: 'PXP', data: { societe: { nom: 'PXP' } } }] } });
  await ouvrir(page, '/pages/scanner.html');
  const f = await page.evaluate(async () => { const m = { type_document: 'facture_carburant', champs: [] }, v = { date: '2026-11-07', montantHT: '51,03', montantTVA: '10,21', montantTTC: '61,24' }, refus = await FP2.save(m, v, {}).then(() => '', (e) => e.message), n = FP_DATA.factures.length;
    const r = await FP2.save(m, { ...v, fournisseur: 'Station Exemple' }, {}), x = FP_DATA.factures.find((y) => y.id === r.id); return { refus, ajouts: FP_DATA.factures.length - n, fournisseur: x.fournisseur, type: x.type, ttc: x.montantTTC }; });
  expect(f).toEqual({ refus: 'il manque le fournisseur. Complète, puis enregistre.', ajouts: 1, fournisseur: 'Station Exemple', type: 'carburant', ttc: 61.24 });
});

// ---- renommage, mails, plusieurs postes ----
const natif = (page, id, nom) => page.evaluate(([i, n]) => FP.renommerPrestataire(i, n), [id, nom]);
test('Ulys renommé : un relevé importé ensuite reste dans son onglet', async ({ page, context }) => {
  await neuve(context); await ouvrir(page, '/pages/controle.html?tab=cartes');
  const r = await page.evaluate(() => { FP.addPrestataire('Ulys'); FP.renommerPrestataire('ulys', 'Badges autoroute');
    const f = { fournisseur: 'Badges autoroute', type: 'peage', source: 'presta-ulys' }, s = { fournisseur: 'Sanef', type: 'peage', source: 'sanef' };
    return [FP.estUlys(f), FP.estTotalFleet(f), FP.factureDuPresta(FP.prestataireById('ulys'), f), FP.estUlys({ fournisseur: 'DKV', type: 'peage', source: 'presta-p_dkv' }), FP.estCarburantPeage(s)]; });
  expect(r).toEqual([true, false, true, false, true]);
});
test('PXP : un passage Sanef est compté chez Sanef, pas aussi chez Total', async ({ page, context }) => {
  await installerFausseBase(context, { profil: compte('PXP', 'admin'), tables: { ...flotteFictive('PXP'), app_settings: [{ id: 'PXP', data: { societe: { nom: 'PXP' } } }] } }); await ouvrir(page, '/pages/aide.html');
  expect(await page.evaluate(() => { const s = { fournisseur: 'Sanef', type: 'peage', source: 'sanef' }; return [FP.estTotalFleet(s), FP.estCarburantPeage(s), FP.estTotalFleet({ fournisseur: '', type: 'carburant' })]; })).toEqual([false, true, true]);
});
test('prestataire renommé : ses mails sont toujours reconnus, et un relevé sans numéro n\'est pas compté deux fois', async ({ page, context }) => {
  const base = await neuve(context); await ouvrir(page, '/pages/controle.html?tab=cartes');
  await page.evaluate(() => { FP.addPrestataire('Shell', 'carburant'); });
  const importer = () => page.evaluate(() => { renderPrestaTabs(); return commitPrestaImport(new File(['%PDF'], 'r.pdf', { type: 'application/pdf' }), FP.prestataireById('p_shell'), { facture: { numero: '', date: '2026-11-30', montantHT: 100, montantTVA: 20, montantTTC: 120 }, tx: [] }); });
  await importer(); await natif(page, 'p_shell', 'Carburant Nord'); await importer(); expect(await page.evaluate(() => FP_DATA.factures.length)).toBe(1);
  await expect.poll(() => base.reglages('SOC-C').prestatairesPerso[0].nom).toBe('Carburant Nord');
  await ouvrir(page, '/pages/notifications.html');
  expect(await page.evaluate(() => { return FP_AVERIFIER.prestataireDeFacture({ objet: 'Votre facture Shell novembre', from_email: 'factures@shell.test', pieces: [{ filename: 'shell-nov.pdf' }] }); })).toEqual({ id: 'p_shell', nom: 'Carburant Nord' });
});
test('société neuve : un relevé Ulys reçu par mail peut être importé, son onglet apparaît ; archivé exprès, il n\'est plus proposé', async ({ page, context }) => {
  await neuve(context); await ouvrir(page, '/pages/controle.html');
  expect(await page.evaluate(() => [FP.prestatairesActifs().length, FP.prestatairesImportables().map((p) => p.id)])).toEqual([0, ['total', 'ulys']]);
  await page.evaluate(() => commitPrestaImport(new File(['%PDF'], 'r.pdf', { type: 'application/pdf' }), FP.prestataireById('ulys'), { facture: { numero: 'U77', date: '2026-11-30', montantHT: 100, montantTVA: 20, montantTTC: 120 }, tx: [] }));
  expect(await menu(page)).toEqual(['Ulys', 'Contrôle', 'Cartes & badges', 'Relevé KM']); await expect(page.locator('#tab-ulys')).not.toHaveClass(/hidden/);
  expect(await page.evaluate(() => { FP.setPrestataireStatut('ulys', 'desactive'); return FP.prestatairesImportables().map((p) => p.id); })).toEqual(['total']);
});
test('« Total » saisi à la main = TotalEnergies ; première activation annoncée comme un ajout', async ({ page, context }) => {
  await neuve(context); await ouvrir(page, '/pages/controle.html?tab=cartes'); await page.click('[data-presta-add]'); await page.fill('#fp-np-nom', 'Total'); await page.press('#fp-np-nom', 'Enter');
  await expect(page.locator('body')).toContainText('« TotalEnergies » est ajouté.'); expect(await page.evaluate(() => FP.prestatairesActifs().map((p) => p.id))).toEqual(['total']);
});
test('copie de l\'appareil dépassée : le prestataire est reconnu dès que la base est relue', async ({ page, context }) => {
  const base = await avecFacture(context, { fournisseur: '', source: null }); await ouvrir(page, '/pages/controle.html'); expect(await menu(page)).not.toContain('Total Fleet');
  base.tables.factures[0].fournisseur = 'TotalEnergies'; await ouvrir(page, '/pages/controle.html?tab=total');
  await expect(page.locator('#pane-total')).toBeVisible(); await expect(page.locator('.cb-pr-avis')).toHaveCount(0); expect(await menu(page)).toContain('Total Fleet');
});
test('deux postes : archiver sur l\'un garde le nom changé sur l\'autre', async ({ page, context }) => {
  const base = await neuve(context); await ouvrir(page, '/pages/controle.html?tab=cartes'); const lu = () => (base.reglages('SOC-C').prestatairesPerso || [])[0] || {};
  await page.evaluate(() => { FP.addPrestataire('DKV'); }); await expect.poll(() => lu().nom).toBe('DKV'); await page.waitForTimeout(300);
  base.ailleurs('SOC-C', (d) => { d.prestatairesPerso[0] = { ...d.prestatairesPerso[0], nom: 'Cartes Nord', alias: ['DKV'] }; });
  await page.evaluate(() => FP.setPrestataireStatut('p_dkv', 'desactive')); await expect.poll(lu).toMatchObject({ nom: 'Cartes Nord', alias: ['DKV'], statut: 'desactive' });
});
test('noms comparés par mots entiers : « Garage Ulysse », « Carrosserie Test », « montant total » ne sont pas des prestataires', async ({ page, context }) => {
  await neuve(context); await ouvrir(page, '/pages/notifications.html');
  const r = await page.evaluate(() => { const four = (f) => (FP.prestataireParFournisseur(f) || {}).id || null, mail = (m) => (FP_AVERIFIER.prestataireDeFacture(m) || {}).id || null, o = {};
    o.ulysse = [four('Garage Ulysse'), FP.estCarburantPeage({ fournisseur: 'Garage Ulysse', type: 'entretien' }), mail({ objet: 'Facture révision Fiat Ulysse', pieces: [{ filename: 'f.pdf' }] })];
    FP.addPrestataire('Total'); FP.renommerPrestataire('total', 'TE'); o.te = [four('Carrosserie Test'), four('Vitres Teintées'), four('TE France'), four('TOTAL ENERGIES MARKETING')];
    FP.renommerPrestataire('total', 'Total'); const garage = { objet: 'Facture entretien, montant total 340 EUR', from_email: 'contact@garage.test', pieces: [{ filename: 'facture-total.pdf' }] };
    o.total = [mail(garage), mail({ objet: 'Votre facture', from_email: 'factures@total.test', pieces: [{ filename: 'a.pdf' }] })];
    FP.addPrestataire('AS 24'); o.as24 = four('AS24 Tankservice'); return o; });
  expect(r).toEqual({ ulysse: [null, false, null], te: [null, null, 'total', 'total'], total: [null, 'total'], as24: 'p_as24' });
});
test('prestataire intégré renommé deux fois : les anciens noms restent reconnus ; un nom du catalogue est refusé', async ({ page, context }) => {
  const base = await neuve(context); await ouvrir(page, '/pages/controle.html?tab=cartes');
  const r = await page.evaluate(() => { FP.addPrestataire('Total'); FP.addPrestataire('Ulys'); return [FP.renommerPrestataire('total', 'Carte Nord'), FP.renommerPrestataire('total', 'Carte Sud'), FP.renommerPrestataire('total', 'DKV'), FP.renommerPrestataire('ulys', 'Badges autoroute'), FP.renommerPrestataire('ulys', 'Carte Nord'),
    FP.prestataireById('total').alias, FP.estTotalFleet({ fournisseur: 'Carte Nord', type: 'carburant' }), FP.estUlys({ fournisseur: 'Badges autoroute', type: 'peage' }), FP.estUlys({ fournisseur: 'Garage Ulysse' })]; });
  expect(r).toEqual([true, true, false, true, false, ['TotalEnergies', 'Carte Nord'], true, true, false]); await expect.poll(() => (base.reglages('SOC-C').prestatairesAlias || {}).total).toEqual(['TotalEnergies', 'Carte Nord']);
});
test('modifier un prestataire n\'enregistre pas les autres : un DKV renommé ailleurs reste renommé', async ({ page, context }) => {
  const base = await avecFacture(context, { fournisseur: 'DKV', source: 'presta-p_dkv' }); await ouvrir(page, '/pages/controle.html?tab=cartes'); const ids = () => (base.reglages('SOC-C').prestatairesPerso || []).map((x) => x.id + ':' + x.nom + ':' + x.statut).sort();
  await page.evaluate(() => { FP.addPrestataire('Shell'); }); await expect.poll(ids).toEqual(['p_shell:Shell:actif']); await page.waitForTimeout(300);
  base.ailleurs('SOC-C', (d) => { d.prestatairesPerso.push({ id: 'p_dkv', nom: 'Cartes Nord', type: 'carburant', statut: 'desactive', alias: ['DKV'] }); });
  await page.evaluate(() => FP.renommerPrestataire('p_shell', 'Shell France')); await expect.poll(ids).toEqual(['p_dkv:Cartes Nord:desactive', 'p_shell:Shell France:actif']);
});
test('relevé Ulys dont la facture existait sous « ASF » : une seule facture, et son onglet apparaît', async ({ page, context }) => {
  const base = await avecFacture(context, { fournisseur: 'ASF', type: 'peage', source: null, numeroFacture: 'U12345', numero_facture: 'U12345', montantTTC: 120, montant_ttc: 120 }); await ouvrir(page, '/pages/controle.html'); expect(await menu(page)).not.toContain('Ulys');
  await page.evaluate(() => { const f = FP_DATA.factures[0]; return commitPrestaImport(new File(['%PDF'], 'r.pdf', { type: 'application/pdf' }), FP.prestataireById('ulys'), { facture: { numero: f.numeroFacture, date: f.date, montantTTC: f.montantTTC }, tx: [] }); });
  expect(await page.evaluate(() => FP_DATA.factures.map((f) => f.source))).toEqual(['presta-ulys']); expect(await menu(page)).toContain('Ulys'); await expect.poll(() => base.table('factures')[0].source).toBe('presta-ulys');
});
