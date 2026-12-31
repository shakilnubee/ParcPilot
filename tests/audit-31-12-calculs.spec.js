// AUDIT DU 31/12 — Leasing (A07), compteurs de véhicules (A14, V05) et prix au centime (A09).
// Données 100 % inventées (plaques « Z… »).
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-A', IM = (n) => 'ZZ-10' + n + '-ZZ';
const V = (n, o = {}) => ({ id: 'V' + n, immat: IM(n), marque: 'Exemple', modele: 'Un', statut: 'actif', km: 1000, societe: S, ...o });
const net = (t) => String(t).replace(/[\s\u202f\u00a0]+/g, ' ').trim();
const lignes = (r) => Object.entries(r).flatMap(([collection, m]) => Object.entries(m).map(([cle, valeur]) => ({ collection, cle, valeur }))).map((x, i) => ({ id: i + 1, societe: S, ordre: i, ...x }));
const base = (context, vehicules, reglages = {}, tables = {}, profil = compte(S, 'admin')) => installerFausseBase(context, { profil, active: S, tables: { vehicules, settings_items: lignes(reglages), ...tables } });
const aller = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 }); await page.waitForTimeout(400); };
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

test('A07 — un leasing ajouté dans Contrats compte dans le rapport du mois où il commence, et pas avant', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-12-31T10:00:00Z'));
  const c = (n, debut, dureeMois, loyerTTC) => ({ id: n, societe: S, contrat_id: 'k' + n, ordre: n, contrat: { id: 'k' + n, immat: IM(n), debut, dureeMois, loyerTTC }, deleted_at: null }), f = (n, forfait) => ({ id: n, societe: S, cle: IM(n), forfait, deleted_at: null });
  await base(context, [V(1), V(2), V(3), V(4)], {}, { lease_contracts: [c(1, '2024-12-28', 36, 360), c(2, '2024-02-27', 36, 300), c(3, '2026-12-01', 12, 250)],
    factures: ['2026-11-05', '2026-12-05'].map((date, i) => ({ id: 'F' + i, societe: S, type: 'entretien', vehiculeImmat: IM(4), date, montantTTC: 100 })),
    lease_overrides: [f(1, { debut: '2024-12-28', loyer: 360, dureeMois: 36 }), f(2, { debut: '2024-02-27', loyer: 300, dureeMois: 36 })] });
  await aller(page, '/pages/rapport.html'); const r = async () => net(await page.locator('#rap-root').innerText());
  await page.selectOption('#rap-mois', '2026-12'); await expect.poll(r).toContain('3 véhicules en leasing'); expect(await r()).toMatch(/910(,00)? €/);
  await page.selectOption('#rap-mois', '2026-11'); await expect.poll(r).toContain('2 véhicules en leasing'); expect(await r()).toMatch(/660(,00)? €/);
  expect(await page.evaluate(() => [FP.leasingAnnuelFlotte(FP_DATA) / 12, FP.leasingEnCours(FP_DATA).loyer])).toEqual([910, 910]);
  await aller(page, '/pages/contrats.html'); await expect(page.locator('#kpi-bpce-nb')).toHaveText('3'); await expect(page.locator('#kpi-bpce-mens')).toHaveText(/^910\s€$/);
});

test('A14 — filtre « Actifs » : autant de lignes que le compteur, même si le statut est écrit autrement', async ({ page, context }) => {
  await base(context, [V(1), V(2, { statut: 'Actif' }), V(3, { statut: 'ACTIF ' }), V(4, { statut: 'Entretien' }), V(5, { statut: 'A vendre' }), V(6, { statut: 'vendu' }), V(7, { statut: 'hors service' })]);
  await aller(page, '/pages/vehicules.html'); const nb = async () => parseInt(await page.locator('#result-count').innerText(), 10);
  for (const [filtre, kpi, attendu] of [['actif', '#kpi-actifs', 3], ['entretien', '#kpi-entretien', 1], ['all', '#kpi-total', 6]]) {
    await expect(page.locator(kpi)).toHaveText(String(attendu)); await page.locator('.kpi-filter[data-statut-filter="' + filtre + '"]').click(); await expect.poll(nb, filtre).toBe(attendu);
  }
  await page.locator('.filter-chip[data-value="à vendre"]').click(); await expect.poll(nb).toBe(1);
  expect(await page.evaluate(() => FP.statutBadge('Actif'))).toContain('badge-ok');
});

test('V05 — tableau de bord et page Véhicules : l’écart entre les deux totaux est écrit', async ({ page, context }) => {
  await base(context, [V(1), V(2), V(6, { statut: 'vendu' }), V(7, { statut: 'hors service' })]);
  await aller(page, '/dashboard.html'); await expect(page.locator('#kpi-vehicules')).toHaveText('2'); await expect(page.locator('#kpi-vehicules-note')).toHaveText('+ 1 hors service');
  await aller(page, '/pages/vehicules.html'); await expect(page.locator('#kpi-total')).toHaveText('3'); await expect(page.locator('#kpi-total-note')).toHaveText('véhicules, dont 1 hors service');
});

test('Modifier la fiche d’un véhicule hors service lui laisse son statut', async ({ page, context }) => {
  const b = await base(context, [V(7, { statut: 'hors service' })]);
  await aller(page, '/pages/vehicules.html?veh=V7'); await page.locator('#drawer-edit').click();
  await expect(page.locator('#f-statut')).toHaveValue('hors service'); await page.locator('#f-modele').fill('Deux'); await page.evaluate(() => document.getElementById('f-modele').form.requestSubmit());
  await expect.poll(() => { const v = b.table('vehicules')[0]; return [v.modele, v.statut]; }).toEqual(['Deux', 'hors service']);
});

for (const [nom, profil] of [['CEO', CEO], ['gestionnaire', compte(S)]]) test('A09 — prix visé avec des centimes : arrondi à l’euro le plus proche, et le site le dit (' + nom + ')', async ({ page, context }) => {
  const b = await base(context, [V(1, { statut: 'à vendre' })], {}, {}, profil); await aller(page, '/pages/a-vendre.html');
  const champ = page.locator('.price-input[data-id="V1"]'); await champ.fill('7599.50'); await champ.dispatchEvent('change');
  await expect(page.getByText('Ce prix se garde sans les centimes')).toBeVisible(); await expect.poll(() => b.table('vehicules')[0].prix_vente).toBe(7600);
  await expect(page.locator('.veh-card .price')).toHaveText(/7\s600\s€/);
});

test('A09 — prix de vente réel « 7 599,50 » : ni tronqué ni multiplié par 100, gardé au centime dans la cession', async ({ page, context }) => {
  const b = await base(context, [V(1, { statut: 'à vendre', prix_vente: 8000 })]); await aller(page, '/pages/a-vendre.html');
  await page.evaluate(() => { FP.prompt = async () => '7 599,50 €'; }); await page.selectOption('.status-select[data-id="V1"]', 'vendu');
  await expect.poll(() => { const v = b.table('vehicules')[0]; return [v.statut, v.prix_vente]; }).toEqual(['vendu', 7600]);
  await expect(page.locator('#kpi-encaisse')).toHaveText(/^7\s599,50\s€$/); await expect(page.locator('.veh-card .price')).toHaveText(/7\s599,50\s€/);
  expect(await page.evaluate(() => FP.settings.get().vehCession.V1.prix)).toBe(7599.5);
});

test('A09 — le jour où la base accepte les centimes, un seul réglage suffit : saisie, affichage, offre', async ({ page, context }) => {
  await base(context, [V(1, { statut: 'à vendre' })]); await aller(page, '/pages/a-vendre.html');
  const r = await page.evaluate(() => { FP.CENTIMES_VEHICULE = true; return ['7 599,50 €', '7599.5', '7.599', '7.599,50', '', 'abc', '-5', '0'].map((x) => FP.prixVehicule(x)); });
  expect(r).toEqual([7599.5, 7599.5, 7599, 7599.5, null, null, null, null]); expect(net(await page.evaluate(() => FP.euroExact(7599.5) + '|' + FP.euroExact(7599)))).toBe('7 599,50 €|7 599 €');
});

test('Budget entretien d’un véhicule et prime de la flotte : les centimes restent', async ({ page, context }) => {
  await base(context, [V(1)], {}, {}); await aller(page, '/pages/contrats.html');
  await page.evaluate(() => { const s = FP.settings.get(); s.assurancePrimeAnnuelle = 4321.75; FP.settings.save(s); document.dispatchEvent(new CustomEvent('fp:data-ready')); });
  await expect(page.locator('#assur-prime')).toHaveValue('4321,75');
  await aller(page, '/pages/vehicules.html?veh=V1'); const bud = page.locator('input.veh-budget'); await bud.waitFor({ state: 'attached' }); await bud.evaluate((e) => { e.value = '1200.50'; e.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(await page.evaluate(() => FP.settings.get().budgets.V1)).toBe(1200.5);
});

test('A09 — dossier d’achat à 21 600,50 € : le véhicule est créé (une décimale faisait refuser toute la ligne)', async ({ page, context }) => {
  const b = await base(context, [V(1)]); await aller(page, '/pages/a-vendre.html');
  await page.evaluate(() => FP.persist.insert('vehicules', { id: 'V9', immat: 'ZZ-109-ZZ', statut: 'actif', valeurAchat: 21600.5, prixVente: '7599.5' }));
  await expect.poll(() => { const v = b.table('vehicules').find((x) => x.id === 'V9'); return v && [v.valeur_achat, v.prix_vente]; }).toEqual([21601, 7600]);
  await page.evaluate(() => FP.db.insert('offres_achat', { id: 'OF1', token: 't1', prix: 7599.5, statut: 'recu' })); await expect.poll(() => (b.table('offres_achat')[0] || {}).prix).toBe(7599.5);
});
