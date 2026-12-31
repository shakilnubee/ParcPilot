// AUDIT DU 31/12 — V02 (texte du doublon), V03 (photo ajoutée depuis la fiche sinistre), V04 (amendes importées depuis un fichier CSV). Données inventées.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const S = 'SOC-A', GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const TABLES = { vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Exemple', modele: 'Un', km: 1500, statut: 'actif', societe: S }], conducteurs: [{ key: 'zoe', name: 'Zoé', prenom: 'Zoé', manuel: true, societe: S }], amendes: [],
  factures: [{ id: 'F1', type: 'entretien', date: '2026-11-02', fournisseur: 'Garage Exemple', numeroFacture: 'EX-1001', montantTTC: 13.76, vehiculeImmat: 'ZZ-101-ZZ', societe: S }, { id: 's1', type: 'sinistre', date: '2026-11-05', vehiculeImmat: 'ZZ-101-ZZ', description: 'Choc exemple', montantTTC: 100, societe: S }] };
let erreurs, base; test.beforeEach(({ page }) => { page.setDefaultTimeout(8000); erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs).toEqual([]); });
const ouvrir = async (page, context, chemin) => { base = await installerFausseBase(context, { profil: compte(S, 'admin'), active: S, tables: TABLES }); await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 }); await page.waitForTimeout(300); };

test('V02 : le message de doublon dit ce qui est comparé et ce qui sera créé ; la fiche existante ne bouge pas', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/vehicules.html');
  const demander = (rec) => page.evaluate((rec) => { window.__g = FP.dupe.guard('vehicules', { id: 'N', ...rec }, FP_DATA.vehicules); }, rec), dlg = page.locator('[role="dialog"]', { hasText: 'Doublon possible' });
  await demander({ immat: 'zz101zz', marque: 'Autre' });
  await expect(dlg).toContainText('même immatriculation'); await expect(dlg).toContainText('crée une deuxième ligne, sans rien changer à celle qui existe'); await expect(dlg).toContainText('rien à compléter'); await expect(dlg).not.toContainText('scanné');
  await dlg.getByText('Annuler', { exact: true }).click(); expect((await page.evaluate(() => __g)).action).toBe('cancel');
  await demander({ immat: 'ZZ-101-ZZ', vin: 'VF100000000000001' }); await expect(dlg).toContainText('complète seulement les cases vides'); await dlg.getByText('Ajouter quand même', { exact: true }).click(); expect((await page.evaluate(() => __g)).action).toBe('add');
  expect(await page.evaluate(() => [FP_DATA.vehicules[0].marque, FP_DATA.vehicules[0].vin || ''])).toEqual(['Exemple', '']);
  const texte = (rec) => page.evaluate((rec) => { let t = ''; const c = FP.confirm; FP.confirm = async (m) => { t = m; return false; }; return FP.dupe.confirmAdd('factures', rec, FP_DATA.factures).then(() => { FP.confirm = c; return t; }); }, rec);
  const a = await texte({ numeroFacture: 'EX-1001', montantTTC: 13.76 }), b = await texte({ fournisseur: 'Garage Exemple', date: '2026-11-02', montantTTC: 13.76 });
  expect(a).toContain('même numéro de facture et même montant TTC'); expect(a.replace(/\s/g, ' ')).toContain('13,76 €'); expect(b).toContain('même fournisseur, même date et même montant TTC');
});
test('V03 : « Ajouter des photos » d\'un sinistre ouvre le sélecteur, au clic et au clavier, et range la photo', async ({ page, context }) => {
  page.on('filechooser', () => {});   // écoute permanente : Playwright la coupe entre deux attentes et manquait parfois la seconde ouverture
  await ouvrir(page, context, '/pages/sinistres.html'); await page.locator('.sin-mini[data-sel="s1"]').click(); await page.locator('#sin-preview [data-sin-open="s1"]').click(); await page.locator('.sin-dtab2[data-tab="docs"]').click();
  const b = page.locator('.sin-addphotos-btn').first(); await expect(b).toBeVisible();
  const [c1] = await Promise.all([page.waitForEvent('filechooser'), b.click()]); expect(c1.isMultiple()).toBe(true);
  await b.focus(); const [c2] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
  await c2.setFiles({ name: '11-photo-vehicule.gif', mimeType: 'image/gif', buffer: GIF }); await expect.poll(() => base.table('documents').length).toBe(1); expect(base.table('documents')[0].type).toBe('sinistre-doc');
});
test('V04 : « Importer un tableau » des amendes accepte un fichier CSV choisi sur l\'ordinateur', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/amendes.html');
  await page.locator('button:visible', { hasText: /Importer \/ Exporter/ }).first().click(); await page.click('#fp-xc-tab-imp'); await page.locator('#fp-xc-imp-list button', { hasText: 'Importer un tableau' }).click();
  const [c] = await Promise.all([page.waitForEvent('filechooser'), page.locator('label:has(#fp-io-file)').click()]);
  await c.setFiles({ name: '22-amendes.csv', mimeType: 'text/csv', buffer: Buffer.from('Date;Conducteur;Motif;Montant (€);Points retirés;N° avis;Statut\n02/04/2026;Zoé;Stationnement;35,50;0;1234567890;à payer\n') });
  await expect(page.locator('#fp-io-text')).toHaveValue(/1234567890/); await page.click('#fp-io-import'); await expect.poll(() => base.table('amendes').map((a) => Number(a.montant))).toEqual([35.5]);
});
