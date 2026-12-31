// Gestes de tous les jours qui perdaient une donnée (relecture du 26/12/2026) : chaque essai échouait avant sa correction.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-A', V = (id, plus = {}) => ({ id, immat: 'ZZ-90' + id.slice(-1) + '-ZZ', marque: 'Fiat', modele: 'Panda', km: 9000, statut: 'actif', groupes: ['non-classe'], societe: S, ...plus });
const F = (id, plus = {}) => ({ id: id + '@' + S, societe: S, date: '2026-12-01', annee: '2026', vehiculeImmat: 'ZZ-901-ZZ', fournisseur: 'Parking', numeroFacture: id, description: 'Parking', type: 'autre', montantHT: 10, montantTVA: 2, montantTTC: 12, fileId: 'IMP-' + id, ...plus });
const reglages = (soc, plus = {}) => ({ id: soc, data: { societe: { nom: soc }, ...plus } });
async function ouvrir(context, page, url, o = {}) {
  const base = await installerFausseBase(context, { profil: compte(o.soc || S), ...o.options, tables: { vehicules: [], conducteurs: [], amendes: [], factures: [], interventions: [], app_settings: [reglages(o.soc || S, o.reglages)], ...o.tables } });
  await page.goto(url); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement && FP.baseLue(), null, { timeout: 15000 }); return base;
}
const calme = (page) => page.waitForFunction(() => !FP.persist.pendingCount(), null, { timeout: 8000 });
const ctrl = async (page, k) => { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.keyboard.press('Control+' + k); };
const fiche = (base, id = 'V-1') => { const v = base.table('vehicules').find((x) => x.id === id); return [v.derniere_revision, v.km_dernier_releve, v.date_changement_pneus]; };

const MAIN = { derniereRevision: '2026-04-22', kmDernierReleve: 7900, dateChangementPneus: '2026-03-03' };
test('supprimer ou corriger un parking ne touche pas à la révision, au km et aux pneus saisis à la main', async ({ page, context }) => {
  const base = await ouvrir(context, page, '/pages/factures.html', { tables: { vehicules: [V('V-1', MAIN)], factures: [F('P1'), F('P2')] } });
  await page.evaluate(() => { const f = FP_DATA.factures, v = FP_DATA.vehicules[0], p = f.splice(0, 1); FP.recomputeVehiculeFromFactures(v, f, p); const avant = { ...f[0] }; f[0].km = 100; FP.recomputeVehiculeFromFactures(v, f, [avant]); }); await calme(page);
  expect(fiche(base)).toEqual(['2026-04-22', 7900, '2026-03-03']);
  await page.reload(); await page.waitForFunction(() => window.FP && FP.depart && FP.baseLue()); await page.locator('#factures-tbody tr, #fa-tbody tr, table tbody tr').filter({ hasText: 'P2' }).first().click(); await page.waitForSelector('#drawer.open'); await page.locator('#drawer-delete').click(); await page.locator('.fp-dlg-backdrop, #fp-dlg-backdrop').last().getByRole('button', { name: /^(OK|Confirmer|Supprimer)$/ }).click();
  await expect.poll(() => base.table('factures').length).toBe(1); await calme(page); expect(fiche(base)).toEqual(['2026-04-22', 7900, '2026-03-03']);
});
test('supprimer la facture d\'où viennent la révision, le km et les pneus revient à la précédente', async ({ page, context }) => {
  const R = (id, date, km) => F(id, { date, km, type: 'entretien', description: 'Révision + 4 pneus' });
  const base = await ouvrir(context, page, '/pages/factures.html', { tables: { vehicules: [V('V-1', { derniereRevision: '2026-10-10', kmDernierReleve: 8000, dateChangementPneus: '2026-10-10' })], factures: [R('R1', '2026-02-02', 3000), R('R2', '2026-10-10', 8000)] } });
  const enlever = () => page.evaluate(() => { const f = FP_DATA.factures, i = f.findIndex((x) => x.date === f.map((y) => y.date).sort().at(-1)), p = f.splice(i, 1); FP.recomputeVehiculeFromFactures(FP_DATA.vehicules[0], f, p); });
  await enlever(); await calme(page); expect(fiche(base)).toEqual(['2026-02-02', 3000, '2026-02-02']);
  await enlever(); await calme(page); expect(fiche(base)).toEqual([null, null, null]);
});
test('véhicule sans date de contrôle technique : supprimé puis remis par « Annuler », il est bien en base', async ({ page, context }) => {
  const base = await ouvrir(context, page, '/pages/vehicules.html', { tables: { vehicules: [V('V-1')] } });
  await page.evaluate(() => { const v = FP_DATA.vehicules[0]; Object.assign(v, { prochainCT: '—', antiPollution: '', dateMiseEnCirculation: '' }); FP.history.commit(); FP_DATA.vehicules.splice(0, 1); FP.persist.delete('vehicules', v.id, v); }); await calme(page);
  expect(base.table('vehicules')).toHaveLength(0); await ctrl(page, 'z'); await calme(page);
  expect(base.table('vehicules').map((v) => [v.id, v.prochain_ct, v.anti_pollution])).toEqual([['V-1', null, null]]); expect(base.journal().filter((e) => e.refuse)).toEqual([]);
});
const A = (n) => ({ id: 'A-' + n, societe: S, date: '2026-12-0' + n, prenom: 'Alpha', numeroAvis: '000' + n, montant: 35, statut: 'à payer', vehiculeImmat: 'ZZ-901-ZZ', motif: 'Stationnement' });
test('« Annuler » après « Payées » sur 3 amendes : tout revient, sans message d\'erreur', async ({ page, context }) => {
  const base = await ouvrir(context, page, '/pages/amendes.html', { tables: { amendes: [A(1), A(2), A(3)], vehicules: [V('V-1')] } });
  for (let i = 0; i < 3; i++) await page.locator('#amendes-tbody .am-cb').nth(i).check(); await page.click('#am-bulk-pay'); await calme(page);
  await expect.poll(() => (base.reglages(S).amendesJustifWatch || []).length).toBe(3);
  await ctrl(page, 'z'); await expect.poll(() => (base.reglages(S).amendesJustifWatch || []).length).toBe(0);
  await expect.poll(() => base.table('amendes').map((a) => a.statut)).toEqual(['à payer', 'à payer', 'à payer']); await expect(page.getByText('Par sécurité, une liste')).toHaveCount(0);
});
test('« Annuler » avec la fiche ouverte : la fiche affiche la valeur revenue', async ({ page, context }) => {
  await ouvrir(context, page, '/pages/amendes.html?amende=A-1', { tables: { amendes: [A(1)], vehicules: [V('V-1')] } }); await page.waitForSelector('#drawer.open');
  await page.locator('#am-montant-val').click(); const i = page.locator('#drawer input:focus'); await i.fill('77'); await i.press('Enter'); await expect(page.locator('#am-montant-val')).toContainText('77');
  await ctrl(page, 'z'); await expect(page.locator('#am-montant-val')).toContainText('35');
});
test('ajout de l\'ancienne version dont la réponse s\'était perdue : reconnu, la suite part', async ({ page, context }) => {
  const am = { ...A(1), societe: 'PXP' };
  const base = await ouvrir(context, page, '/dashboard.html', { soc: 'PXP', tables: { amendes: [am] } });
  // la file telle que l'ancienne version la laissait : société de PXP notée « vide »
  await page.evaluate((r) => localStorage.setItem('fp_pending_writes', JSON.stringify([{ op: 'insert', table: 'amendes', row: r, _soc: null, _uid: 'w1', ts: Date.now() }])), am); await page.reload(); await page.waitForFunction(() => window.FP && FP.depart && FP.baseLue()); await calme(page);
  await page.evaluate(() => FP.persist.update('amendes', 'A-1', { statut: 'payée' })); await calme(page); expect(base.table('amendes').map((a) => a.statut)).toEqual(['payée']);
});
test('CEO : supprimer l\'élément d\'une autre société est refusé et signalé, pas oublié', async ({ page, context }) => {
  const base = await ouvrir(context, page, '/dashboard.html', { options: { profil: CEO, active: S }, tables: { amendes: [{ ...A(1), societe: 'SOC-B' }], app_settings: [reglages(S), reglages('SOC-B')] } });
  expect(await page.evaluate(async () => (await FP.db.delete('amendes', 'A-1')).error.code)).toBe('PP005'); expect(base.table('amendes')).toHaveLength(1);
  expect(await page.evaluate(async () => (await FP.db.delete('amendes', 'inconnue')).error)).toBe(null);
});
test('Ulys : une facture dont le détail est en base n\'est jamais relue', async ({ page, context }) => {
  await ouvrir(context, page, '/dashboard.html', { soc: 'PXP', tables: { ulys_conso: [{ id: 'ULYSC-2026-11-alpha', societe: 'PXP', mois: '2026-11', conducteur: 'Alpha', total_ttc: 60, numero_facture: 'ULY11' }], total_conso_tx: [{ id: 'T1', carte: 'ULYS-1', facnum: 'ULY10' }] } });
  const lues = await page.evaluate(async () => { const L = []; window.__ulysImportConsoCsv = async () => ({ tx: 1 }); const f = FP.supabase.functions.invoke; FP.supabase.functions.invoke = async (n, o) => { if (o.body.action === 'invoices') return { data: { data: ['ULY09', 'ULY10', 'ULY11'].map((i) => ({ invoiceId: i, invoiceDate: '2026-11-30' })) } }; if (o.body.action === 'transactions') { L.push(o.body.invoiceId); return { data: { data: 'x'.repeat(40) } }; } return f(n, o); };
    await FP.ulysApi.importInvoices(); return L; });
  expect(lues).toEqual(['ULY09']);
});
test('exports : une colonne « nombre » sans calcul propre ne bloque plus le fichier', async ({ page, context }) => {
  await ouvrir(context, page, '/pages/statistiques.html', { tables: { vehicules: [V('V-1')], factures: [F('P1')] } });
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.evaluate(async () => { FP.exportCenter.open({ key: 'essai', title: 'Essai', cols: [{ id: 'a', label: 'Total', def: true, num: true, get: () => 12 }], getRows: () => [{}] }); await new Promise((r) => setTimeout(r, 600)); document.querySelector('.fp-xc-card[data-fmt="csv"]').click(); document.querySelector('#fp-xc-do').click(); })]);
  expect(fichier.suggestedFilename()).toMatch(/\.csv$/);
});
