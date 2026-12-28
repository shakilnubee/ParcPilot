// AUDIT DU 28/12 (relecture 3) — Sinistres : ce que porte un dossier se déplace d'un bloc (associer, détacher, supprimer, Annuler),
// « Refusé » après un versement, alerte sans réponse, versement passé au garage. Données 100 % inventées (plaques « Z… »).
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-A', PROFILS = [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S)]];
const V = (n) => ({ id: 'V' + n, immat: 'ZZ-10' + n + '-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', societe: S });
const SIN = (id, n, o = {}) => ({ id, type: 'sinistre', societe: S, vehiculeImmat: 'ZZ-10' + n + '-ZZ', date: '2026-11-0' + n, description: 'Choc ' + id, montantTTC: 1000, ...o });
const net = (t) => String(t).replace(/[\s\u202f\u00a0]+/g, ' ').trim();
// Réglages { collection: { clé: valeur } } → lignes de la base
const lignes = (r) => Object.entries(r).flatMap(([collection, m]) => Object.entries(m).map(([cle, valeur]) => ({ collection, cle, valeur }))).map((x, i) => ({ id: i + 1, societe: S, ordre: i, ...x }));
const base = (context, factures, reglages, o = {}) => installerFausseBase(context, { profil: compte(S, 'admin'), active: S, ...o, tables: { vehicules: [1, 2, 3, 4].map(V), factures, settings_items: lignes(reglages), ...(o.tables || {}) } });
const aller = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 }); await page.waitForTimeout(400); };
const fiche = async (page, id, onglet) => { await page.locator('.sin-mini[data-sel="' + id + '"]').click(); await page.locator('#sin-preview [data-sin-open="' + id + '"]').click(); if (onglet) await onglets(page, onglet); };
const onglets = (page, o) => page.locator('.sin-dtab2[data-tab="' + o + '"]').click();
const reglage = (page, c) => page.evaluate((c) => JSON.parse(JSON.stringify(FP.settings.get()[c] || {})), c);
const enBase = (b, c) => Object.fromEntries(b.table('settings_items').filter((l) => l.collection === c && !l.deleted_at).map((l) => [l.cle, l.valeur]));
const associer = async (page, id) => { await onglets(page, 'histo'); await page.locator('[data-sin-assoc]').click(); await page.locator('.sin-assoc-pick').selectOption(id); await page.locator('[data-sin-assoc-ok]').click(); };
const total = (page) => page.evaluate(() => FP.sinistresARecevoir(FP_DATA.factures).total);
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });
const dlg = (page) => page.locator('.fp-dlg-card'), etat = async (page) => [await total(page), await page.evaluate(() => FP.resteChargeSinistre(FP_DATA.factures))];
const tout = async (page) => Object.fromEntries(await Promise.all(['sinistreGroupes', 'sinistreAssurance', 'sinistreStatut'].map(async (c) => [c, await reglage(page, c)])));
const detacher = async (page, id) => { await onglets(page, 'histo'); await page.locator('[data-sin-detach="' + id + '"]').click(); };
const annuler = (page) => page.getByText('↶ Annuler').first().click();
const A = { numeroDossier: 'REF-A', decisionStatut: 'accord', pecConfirmee: 900 }, B = { numeroDossier: 'REF-B', decisionStatut: 'accord', pecConfirmee: 400, versements: [{ date: '2026-11-20', montant: 150 }] };
const TROIS = () => [SIN('s1', 1), SIN('s2', 1, { date: '2026-11-05' }), SIN('s3', 1, { date: '2026-11-07', montantTTC: 200 })];

for (const [nom, profil] of PROFILS) test('9. « Remboursé » à la main associé à un accord de 900 € : la question est posée, 900 € restent attendus, et tout revient (' + nom + ')', async ({ page, context }) => {
  const R = { sinistreStatut: { s1: 'rembourse' }, sinistreAssurance: { s2: A } }, b = await base(context, TROIS().slice(0, 2), R, { profil });
  await aller(page, '/pages/sinistres.html'); const avant = await etat(page); expect(avant[0]).toBe(900); await fiche(page, 's2'); await associer(page, 's1');
  await expect(dlg(page)).toContainText('REF-A'); await expect(dlg(page)).toContainText('Remboursé'); await dlg(page).getByText('Garder celui de cette fiche').click();
  await expect.poll(async () => Object.keys(await reglage(page, 'sinistreGroupes')).length).toBe(2); expect(await total(page)).toBe(900); await expect(page.locator('.sin-hero-chip')).toContainText('En attente');
  await onglets(page, 'fin'); await expect(page.locator('.sin-acote')).toContainText('Remboursé');
  await page.waitForTimeout(500); await aller(page, '/dashboard.html'); await expect(page.locator('#kpi-sin-rembours')).toHaveText(/^900\s€$/);
  await aller(page, '/pages/sinistres.html'); await fiche(page, (await reglage(page, 'sinistreGroupes')).s1); await detacher(page, 's1');
  await expect.poll(() => tout(page)).toEqual({ sinistreGroupes: {}, ...R }); expect(await etat(page)).toEqual(avant); await expect.poll(() => [Object.keys(enBase(b, 'sinistreGroupes')).length, enBase(b, 'sinistreStatut')]).toEqual([0, R.sinistreStatut]);
});

test('10. Le document dont le dossier comptait est détaché : l’autre accord compte de nouveau ; Annuler remet tout', async ({ page, context }) => {
  await base(context, TROIS(), { sinistreStatut: { s1: 'attente', s2: 'attente', s3: 'attente' }, sinistreAssurance: { s1: A, s2: B } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1'); await associer(page, 's3'); await expect.poll(() => etat(page)).toEqual([1150, 900]);
  await associer(page, 's2'); await dlg(page).getByText('Garder celui du sinistre rattaché').click(); await expect.poll(() => total(page)).toBe(250); const avant = await tout(page);
  await detacher(page, 's2'); await expect.poll(() => etat(page)).toEqual([1150, 900]); await expect(page.locator('.sin-detail')).toBeVisible(); await expect(page.locator('.sin-acote')).toHaveCount(0);
  await annuler(page); await expect.poll(() => tout(page)).toEqual(avant); expect(await total(page)).toBe(250);
});

test('10. Deux dossiers de côté quand celui qui compte s’en va : la question est posée, Échap ne change rien', async ({ page, context }) => {
  await base(context, TROIS(), { sinistreGroupes: { s1: 'grp_1', s2: 'grp_1', s3: 'grp_1' }, sinistreStatut: { grp_1: 'attente', s1: 'attente', s3: 'attente' }, sinistreAssurance: { grp_1: { ...B, ligneOrigine: 's2' }, s1: A, s3: { numeroDossier: 'REF-C', pecConfirmee: 70 } } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 'grp_1'); const avant = await tout(page); await detacher(page, 's2'); await expect(dlg(page)).toContainText('REF-A'); await expect(dlg(page)).toContainText('REF-C');
  await page.keyboard.press('Escape'); await expect(dlg(page)).toHaveCount(0); expect(await tout(page)).toEqual(avant);
  if (!(await page.locator('.sin-detail').isVisible())) await fiche(page, 'grp_1');
  await detacher(page, 's2'); const [ok, alt] = [dlg(page).getByText('Le premier', { exact: true }), dlg(page).getByText('Le second', { exact: true })]; await expect(ok).toBeVisible();
  await (/premier : n° REF-C/.test(await dlg(page).innerText()) ? ok : alt).click(); await expect.poll(() => total(page)).toBe(320); await onglets(page, 'fin'); await expect(page.locator('.sin-acote')).toContainText('REF-A');
});

test('11. Statut « Remboursé » à la main, sans dossier d’assurance : jamais écrasé en associant puis détachant la fiche', async ({ page, context }) => {
  const R = { sinistreStatut: { s1: 'attente', s2: 'rembourse' } }; await base(context, TROIS().slice(0, 2), R);
  await aller(page, '/pages/sinistres.html'); const avant = await etat(page); await fiche(page, 's1'); await associer(page, 's2'); await expect(page.locator('.sin-hero-chip')).toContainText('Remboursé');
  await detacher(page, 's1'); await expect.poll(() => tout(page)).toEqual({ sinistreGroupes: {}, sinistreAssurance: {}, ...R }); expect(await etat(page)).toEqual(avant);
});

test('Supprimer un document : le dossier reste à l’incident, un dossier qui part est annoncé, Annuler remet la facture et tout le reste', async ({ page, context }) => {
  const b = await base(context, TROIS(), { sinistreStatut: { s1: 'attente', s2: 'attente' }, sinistreAssurance: { s1: A, s2: B } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1'); await associer(page, 's3'); await expect.poll(async () => Object.keys(await reglage(page, 'sinistreGroupes')).length).toBe(2); const avant = await tout(page), chiffres = await etat(page);
  await onglets(page, 'histo'); await page.locator('[data-sin-del="s1"]').click(); await expect(dlg(page)).not.toContainText('part avec lui'); await dlg(page).locator('.fp-dlg-ok').click();
  await expect.poll(() => reglage(page, 'sinistreAssurance')).toEqual({ s3: A, s2: B }); expect(await total(page)).toBe(1150);
  await annuler(page); await expect.poll(() => tout(page)).toEqual(avant); expect(await etat(page)).toEqual(chiffres); await expect.poll(() => b.table('factures').length).toBe(3); expect(await page.evaluate(() => FP.trash.list().length)).toBe(0);
  await page.waitForTimeout(600); await aller(page, '/pages/sinistres.html'); expect(await tout(page)).toEqual(avant); expect(await etat(page)).toEqual(chiffres); await fiche(page, avant.sinistreGroupes.s1);
  await associer(page, 's2'); await dlg(page).getByText('Garder celui de cette fiche').click(); await expect.poll(() => total(page)).toBe(900); await onglets(page, 'histo');
  await page.locator('[data-sin-del="s2"]').click(); await expect(dlg(page)).toContainText(/part avec lui : n° REF-B.*400,00.*150,00/); await page.keyboard.press('Escape'); await expect(dlg(page)).toHaveCount(0); expect((await reglage(page, 'sinistreAssurance')).s2).toEqual(B);
});

test('13. « Refusé » choisi au menu après un versement : il tient, reste à charge inchangé ; un nouveau versement le contredit', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], { sinistreStatut: { s1: 'attente' }, sinistreAssurance: { s1: { numeroDossier: 'X', versements: [{ date: '2026-11-20', montant: 150 }] } } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1', 'histo'); const menu = page.locator('.sin-stat'), puce = page.locator('.sin-hero-chip'); expect((await etat(page))[1]).toBe(850);
  await menu.selectOption('refuse'); await expect(puce).toContainText('Refusé'); await expect(menu).toHaveValue('refuse'); expect((await etat(page))[1]).toBe(850);
  await menu.selectOption('rembourse'); await expect(puce).toContainText('Remboursé'); expect((await reglage(page, 'sinistreAssurance')).s1.refusChoisi).toBe(undefined);
  await menu.selectOption('refuse'); await onglets(page, 'fin'); await page.locator('.sin-rembours-open').last().click(); await page.fill('#sin-remb-montant', '50'); await page.click('.sin-remb-save'); await expect(puce).toContainText('Remboursé');
});

test('14. Refus puis accord avec montant : pas d’alerte « sans réponse de l’assureur » ; un vrai silence alerte toujours', async ({ page, context }) => {
  await base(context, [SIN('s1', 1), SIN('s2', 2)], { sinistreStatut: { s1: 'refuse', s2: 'attente' }, sinistreAssurance: { s1: { decisionStatut: 'refus' } } });
  await page.addInitScript(() => { const D = Date, t = D.parse('2026-12-28T10:00:00Z') - D.now(); window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(D.now() + t); } static now() { return D.now() + t; } }; });
  const alerte = () => page.evaluate(() => FP.buildAlertes(FP_DATA).filter((n) => /sans réponse/.test(n.message)).flatMap((n) => n.vehicules.map((v) => v.label.slice(0, 9))));
  await aller(page, '/pages/sinistres.html'); expect(await alerte()).toEqual(['ZZ-102-ZZ']); await fiche(page, 's1'); await page.locator('.sin-doss[data-k="decisionStatut"][value="accord"]').click();
  const pec = page.locator('.sin-doss[data-k="pecConfirmee"]'); await pec.fill('400'); await pec.press('Tab'); await expect.poll(() => total(page)).toBe(400); expect(await alerte()).toEqual(['ZZ-102-ZZ']);
});

test('15. Facture supprimée depuis Factures : l’accord reste à l’incident et reste visible après un autre rattachement', async ({ page, context }) => {
  await base(context, [...TROIS().slice(0, 2), SIN('s5', 1, { date: '2026-11-06' })], { sinistreStatut: { s1: 'attente', s2: 'attente', s5: 'attente' }, sinistreAssurance: { s2: B, s5: A } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1'); await associer(page, 's2'); await expect.poll(async () => Object.keys(await reglage(page, 'sinistreGroupes')).length).toBe(2); await page.waitForTimeout(500);
  await aller(page, '/pages/factures.html?facture=s2'); await page.locator('#drawer-delete').click(); await expect(dlg(page)).not.toContainText('part avec elle'); await dlg(page).locator('.fp-dlg-ok').click(); await expect.poll(() => reglage(page, 'sinistreGroupes')).toEqual({}); await page.waitForTimeout(500);
  await aller(page, '/pages/sinistres.html'); expect(await total(page)).toBe(1150); await fiche(page, 's1'); await associer(page, 's5'); await dlg(page).getByText('Garder celui du sinistre rattaché').click(); await expect.poll(() => total(page)).toBe(900);
  await onglets(page, 'fin'); await expect(page.locator('.sin-acote')).toContainText('REF-B');
});

test('16. Versement « société » corrigé en « garage » alors que le champ contient déjà ce paiement : la question est posée', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], { sinistreStatut: { s1: 'attente' }, sinistreAssurance: { s1: { decisionStatut: 'accord', pecConfirmee: 700, pecGarage: 300, versements: [{ date: '2026-11-20', montant: 300 }] } } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1'); await page.locator('.sin-rembours-open').last().click(); await page.locator('.sin-remb-edit').click(); await page.selectOption('#sin-remb-dest', 'garage'); await page.click('.sin-remb-save');
  await dlg(page).getByText('Oui, le même').click(); await expect.poll(() => total(page)).toBe(400); expect((await reglage(page, 'sinistreAssurance')).s1.pecGarage).toBe(undefined);
  await page.locator('.sin-remb-edit').click(); await page.fill('#sin-remb-montant', '350'); await page.click('.sin-remb-save'); await expect.poll(() => total(page)).toBe(350); await expect(dlg(page)).toHaveCount(0);   // déjà au garage : rien à demander
});
