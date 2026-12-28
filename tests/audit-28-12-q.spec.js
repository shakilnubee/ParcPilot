// AUDIT DU 28/12 (relecture 4) — Sinistres : accord puis refus de l'assureur. Le reste à charge est le coût moins l'argent
// réellement reçu, partout le même. Données 100 % inventées (plaques « Z… »).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-A', AN = String(new Date().getFullYear()), PROFILS = [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S)]];
const V = (n) => ({ id: 'V' + n, immat: 'ZZ-10' + n + '-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', societe: S });
const SIN = (id, n) => ({ id, type: 'sinistre', societe: S, vehiculeImmat: 'ZZ-10' + n + '-ZZ', date: AN + '-01-0' + n, description: 'Choc ' + id, montantTTC: 1000 });
const net = (t) => String(t).replace(/[\s\u202f\u00a0]+/g, ' ').trim(), recu = (montant) => [{ date: AN + '-01-06', montant }];
const lignes = (r) => Object.entries(r).flatMap(([collection, m]) => Object.entries(m).map(([cle, valeur]) => ({ collection, cle, valeur }))).map((x, i) => ({ id: i + 1, societe: S, ordre: i, ...x }));
const base = (context, factures, reglages, profil = compte(S, 'admin')) => installerFausseBase(context, { profil, active: S, tables: { vehicules: [1, 2, 3].map(V), factures, settings_items: lignes(reglages) } });
const aller = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 }); await page.waitForTimeout(400); };
const fiche = async (page, id) => { await page.locator('.sin-mini[data-sel="' + id + '"]').click(); await page.locator('#sin-preview [data-sin-open="' + id + '"]').click(); };
const onglets = (page, o) => page.locator('.sin-dtab2[data-tab="' + o + '"]').click();
const kpi = async (page, re) => net(await page.locator('.sin-k', { hasText: re }).locator('.v').innerText());
const dec = (page, v) => page.locator('.sin-doss[data-k="decisionStatut"][value="' + v + '"]').click();
const reste = (page) => page.evaluate(() => FP.resteChargeSinistre(FP_DATA.factures));
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

for (const [nom, profil] of PROFILS) test('Accord de 400 € puis refus, par le bouton puis par le menu : 1 000 € à charge ; retour à l’accord : 600 € (' + nom + ')', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], { sinistreStatut: { s1: 'attente' }, sinistreAssurance: { s1: { decisionStatut: 'accord', pecConfirmee: 400 } } }, profil);
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1'); const puce = page.locator('.sin-hero-chip'), charge = () => kpi(page, /Reste à charge/i); expect(await charge()).toBe('600,00 €');
  const refuse = async () => { await expect(puce).toContainText('Refusé'); expect(await charge()).toBe('1 000,00 €'); expect(await kpi(page, /Prise en charge/i)).toBe('Refusé · 0 € (400,00 € accordés avant le refus)'); expect(net(await page.locator('#kpi-reste').innerText())).toBe('1 000 €'); expect(net(await page.locator('#fs-rcprev').innerText())).toBe('1 000 €'); expect(net(await page.locator('#fs-pec').innerText())).toBe('0 €'); };
  await dec(page, 'refus'); await refuse(); await expect(page.locator('.sin-decblock')).toContainText('gardé, mais ne compte plus');
  await dec(page, 'accord'); await expect.poll(charge).toBe('600,00 €'); await expect(page.locator('.sin-doss[data-k="pecConfirmee"]')).toHaveValue('400');
  await onglets(page, 'histo'); await page.locator('.sin-stat').selectOption('refuse'); await refuse();
  await onglets(page, 'fin'); await dec(page, 'accord'); await expect.poll(charge).toBe('600,00 €');
});

test('150 € déjà reçus : « Refusé » et 850 € par le bouton, avec ou sans montant accordé ; retour à l’accord : comme avant', async ({ page, context }) => {
  await base(context, [SIN('s1', 1), SIN('s2', 2)], { sinistreStatut: { s1: 'rembourse', s2: 'rembourse' }, sinistreAssurance: { s1: { decisionStatut: 'accord', pecConfirmee: 400, versements: recu(150) }, s2: { decisionStatut: 'accord', versements: recu(150) } } });
  await aller(page, '/pages/sinistres.html'); const puce = page.locator('.sin-hero-chip');
  for (const [id, avant, charge] of [['s1', 'Partiellement remboursé', '600,00 €'], ['s2', 'Remboursé', 'À déterminer']]) {
    await fiche(page, id); await expect(puce).toContainText(avant); expect(await kpi(page, /Reste à charge/i)).toBe(charge);
    await dec(page, 'refus'); await expect(puce).toContainText('Refusé'); expect(await kpi(page, /Reste à charge/i)).toBe('850,00 €'); await expect(page.locator('.sin-decblock')).toContainText(/moins 150,00\s€ déjà reçus/);
    await dec(page, 'accord'); await expect(puce).toContainText(avant); expect(await kpi(page, /Reste à charge/i)).toBe(charge); await page.locator('.sin-detail-back').first().click();
  }
});

test('Données déjà enregistrées : liste, synthèse, export, Budget, coût complet, rapport, statistiques, fiche véhicule et assistant disent 1 850 €', async ({ page, context }) => {
  await base(context, [SIN('s1', 1), SIN('s2', 2)], { sinistreStatut: { s1: 'refuse', s2: 'rembourse' }, sinistreAssurance: { s1: { pecConfirmee: 400, franchiseAppliquee: 300 }, s2: { decisionStatut: 'refus', pecConfirmee: 400, versements: recu(150) } } });
  await aller(page, '/pages/sinistres.html'); expect(net(await page.locator('#kpi-reste').innerText())).toBe('1 850 €'); expect(net(await page.locator('#fs-rcprev').innerText())).toBe('1 850 €'); await expect(page.locator('.sin-mini[data-sel="s2"]')).toContainText('Refusé');
  await page.locator('#sin-io-mount .fp-export-btn').click(); await page.locator('#fp-xc-all').click(); await page.locator('.fp-xc-card[data-fmt="csv"]').click();
  const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#fp-xc-do').click()]), L = readFileSync(await d.path(), 'utf8').replace(/"/g, '').split(/\r?\n/), h = L.findIndex((x) => x.includes('Montant réglé')), H = L[h].split(';').map(net);
  const col = (im, re) => net(L.find((x) => x.includes(im)).split(';')[H.findIndex((c) => re.test(c))]);
  for (const [im, charge, regle] of [['ZZ-101', /^1 ?000/, /^—?$/], ['ZZ-102', /^850/, /^150/]]) { expect(col(im, /Reste à charge/)).toMatch(charge); expect(col(im, /Prise en charge/)).toMatch(/^0/); expect(col(im, /Franchise/)).toMatch(/^—?$/); expect(col(im, /Montant réglé/)).toMatch(regle); expect(col(im, /Suivi/)).toBe('Refusé'); expect(col(im, /État du dossier/)).toBe('Refus de prise en charge'); }
  const c = await page.evaluate((an) => ({ complet: FP.coutCompletFlotte(an + '-01').postes.find((p) => p.key === 'sinistres').montant, rapport: FP.rapportMensuel(an + '-01').coutComplet.postes.find((p) => p.key === 'sinistres').montant, annee: FP_DATA.vehicules.map((v) => FP.coutExploitAnnee(v, an)).filter(Boolean), parts: FP_DATA.factures.map((f) => FP.coutSinistre(f)), dossiers: FP.sinistresDossiers(FP_DATA.factures).reduce((t, x) => t + x.resteCharge, 0), attendu: FP.sinistresARecevoir(FP_DATA.factures).total }), AN);
  expect({ ...c, annee: c.annee.sort(), parts: c.parts.sort() }).toEqual({ complet: 1850, rapport: 1850, annee: [1000, 850], parts: [1000, 850], dossiers: 1850, attendu: 0 });
  expect(net(await page.evaluate(() => JSON.stringify(FP.assistant._toolSinistres ? FP.assistant._toolSinistres({}) : null)))).toContain('"reste_a_charge_eur":1850');
  await aller(page, '/pages/statistiques.html'); await expect(page.locator('#kpi-sin-cout')).toHaveText(/1\s850\s€/);
  await aller(page, '/pages/budget.html'); await expect(page.locator('main')).toContainText(/Sinistres \(reste à charge\)[\s\S]*?1\s850\s€/);
  await aller(page, '/dashboard.html'); await expect(page.locator('#kpi-sin-rembours')).toHaveText(/^0\s€$/);
});

test('Choisir « Remboursé » au menu alors que la décision est un refus : le site dit quoi changer', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], { sinistreStatut: { s1: 'refuse' }, sinistreAssurance: { s1: { decisionStatut: 'refus', pecConfirmee: 400 } } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1'); await onglets(page, 'histo'); await page.locator('.sin-stat').selectOption('rembourse');
  await expect(page.getByText('change d’abord sa décision')).toBeVisible(); await expect(page.locator('.sin-hero-chip')).toContainText('Refusé'); expect(await reste(page)).toBe(1000);
});

test('Ancien « Refusé » du menu, sans décision enregistrée : la fiche dit « Refus », rien à recevoir ; le menu rechoisi garde 850 €', async ({ page, context }) => {
  await base(context, [SIN('s1', 1), SIN('s2', 2)], { sinistreStatut: { s1: 'refuse', s2: 'refuse' }, sinistreAssurance: { s1: { franchiseAppliquee: 300 }, s2: { versements: recu(150), refusChoisi: true } } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1'); const bloc = page.locator('.sin-decblock');
  await expect(page.locator('.sin-doss[data-k="decisionStatut"][value="refus"]')).toBeChecked(); await expect(bloc).toContainText('Refus de prise en charge'); await expect(bloc).toContainText(/Franchise saisie avant le refus \(300,00\s€\)/); expect(await kpi(page, /Reste à recevoir/i)).toBe('0,00 €');
  await page.locator('.sin-detail-back').first().click(); await fiche(page, 's2'); expect(await kpi(page, /Reste à charge/i)).toBe('850,00 €');
  await onglets(page, 'histo'); await page.locator('.sin-stat').evaluate((e) => e.dispatchEvent(new Event('change', { bubbles: true }))); await expect(page.locator('.sin-hero-chip')).toContainText('Refusé'); expect(await reste(page)).toBe(1850);
  await onglets(page, 'fin'); await dec(page, ''); await expect(page.locator('.sin-hero-chip')).toContainText('Remboursé'); expect(await page.evaluate(() => FP.sinistreFin('s2', FP_DATA.factures).refus)).toBe(false);
});

test('Mobile, clair et sombre : la prise en charge refusée tient dans l’écran', async ({ page, context }, info) => {
  await page.setViewportSize({ width: 390, height: 844 }); await base(context, [SIN('s1', 1)], { sinistreStatut: { s1: 'refuse' }, sinistreAssurance: { s1: { decisionStatut: 'refus', pecConfirmee: 400, franchiseAppliquee: 300, versements: recu(150) } } });
  await aller(page, '/pages/sinistres.html'); await page.evaluate(() => document.querySelector('[data-sin-open="s1"]').click()); await expect(page.locator('.sin-hero-chip')).toContainText('Refusé');
  for (const theme of ['clair', 'sombre']) { await page.evaluate((s) => [document.documentElement, document.body].forEach((e) => e.classList.toggle('fp-dark', s)), theme === 'sombre'); await page.locator('.sin-k', { hasText: 'Prise en charge' }).screenshot({ path: info.outputPath(theme + '-carte.png') }); await page.locator('.sin-decblock').screenshot({ path: info.outputPath(theme + '-bloc.png') }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); }
});

test('Société vide : zéro partout, aucune erreur', async ({ page, context }) => {
  await base(context, [], {}); await aller(page, '/pages/sinistres.html'); expect(net(await page.locator('#kpi-reste').innerText())).toBe('0 €'); expect(await reste(page)).toBe(0);
});
