// AUDIT DU 31/12 — A02 : un document illisible ou non lu ne crée jamais de facture vide. Données et fichiers 100 % inventés.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const S = 'SOC-A', TABLES = { vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', societe: S }], conducteurs: [], factures: [] };
const PDF = (() => { const o = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>']; let t = '%PDF-1.4\n'; const p = o.map((x, i) => { const d = t.length; t += (i + 1) + ' 0 obj' + x + 'endobj\n'; return d; }), x = t.length; return Buffer.from(t + 'xref\n0 4\n0000000000 65535 f \n' + p.map((d) => String(d).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer<</Size 4/Root 1 0 R>>\nstartxref\n' + x + '\n%%EOF'); })();
const f = (name, buffer, mimeType) => ({ name, buffer, mimeType: mimeType || 'application/pdf' });
const ABIME = f('abime.pdf', Buffer.from('%PDF-1.4\nSPECIMEN : fichier volontairement abime')), VIDE = f('vide.pdf', Buffer.alloc(0)), TEXTE = f('note.docx', Buffer.from('bonjour'), 'application/msword'), FAUSSE_PHOTO = f('photo.jpg', Buffer.from('pas une image'), 'image/jpeg'), BON = f('bon.pdf', PDF);
/** lectures : ce que l'IA répond, par nom de fichier (absent = lecture coupée). `depots` compte les fichiers réellement envoyés au stockage. */
async function ouvrir(page, context, chemin, lectures) {
  await installerFausseBase(context, { profil: compte(S, 'admin'), active: S, tables: TABLES });
  await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement && FP.supabase, null, { timeout: 20000 });
  await page.evaluate((lectures) => {
    window.__m = []; window.__depots = []; window.__ajouts = 0; FP.notifyError = (m) => __m.push(m);
    FP.scanIA = async (file, type) => { const l = (lectures || {})[file.name]; return l ? (l[type] || null) : null; };
    FP.uploadScan = async (file) => { __depots.push(file.name); return 'https://exemple.test/' + file.name; };
    const i = FP.persist.insert; FP.persist.insert = async (t, r) => { if (t === 'factures') { __ajouts++; await new Promise((k) => setTimeout(k, 150)); } return i.call(FP.persist, t, r); };
  }, lectures);
}
const factures = (page) => page.evaluate(() => FP_DATA.factures.map((x) => ({ date: x.date, four: x.fournisseur, ttc: x.montantTTC, fichier: x.fileId })));
const lu = (o) => ({ detect: { type_document: 'facture_achat', qualite_document: 'bonne' }, facture_achat: { champs: Object.entries(o).map(([champ, v]) => ({ champ, valeur_normalisee: v, niveau_confiance: 'eleve' })) } });

for (const [quoi, fichier, message] of [['PDF abîmé', ABIME, 'abîmé'], ['fichier de 0 octet', VIDE, 'vide (0 octet)'], ['format non pris en charge', TEXTE, 'pas pris en charge'], ['fausse photo', FAUSSE_PHOTO, 'abîmé']]) test('scanner, ' + quoi + ' : refusé avec un message clair, rien n\'est envoyé', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/scanner.html'); await page.setInputFiles('#sc-file', fichier);
  await expect(page.locator('#sc-status')).toContainText(message); await expect(page.locator('#sc-save')).toHaveCount(0); expect(await page.evaluate(() => __depots)).toEqual([]); expect(await factures(page)).toEqual([]);
});
test('scanner, lecture coupée : les champs indispensables sont exigés, puis la saisie manuelle s\'enregistre une seule fois malgré le double clic', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/scanner.html'); await page.setInputFiles('#sc-file', BON);
  await expect(page.locator('#sc-nonlu')).toBeVisible(); await page.locator('#sc-save').click();
  expect(await page.evaluate(() => __m.join())).toContain('la date, le fournisseur, le montant TTC'); expect(await factures(page)).toEqual([]);
  await page.fill('[data-k="date"]', '2026-11-02'); await page.fill('[data-k="fournisseur"]', 'Garage Exemple'); await page.fill('[data-k="montantTTC"]', '13,76');
  await page.evaluate(() => { const b = document.getElementById('sc-save'); b.click(); b.click(); }); await expect(page.locator('#sc-result')).toContainText('Enregistré');
  expect(await factures(page)).toEqual([{ date: '2026-11-02', four: 'Garage Exemple', ttc: 13.76, fichier: 'https://exemple.test/bon.pdf' }]); expect(await page.evaluate(() => __ajouts)).toBe(1);
});
test('scanner : carte grise et avoir négatif passent toujours', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/scanner.html', { 'cg.pdf': { detect: { type_document: 'certificat_immatriculation' }, certificat_immatriculation: { champs: [{ champ: 'immat', valeur_normalisee: 'ZZ-202-ZZ' }] } }, 'avoir.pdf': lu({ date: '2026-11-03', fournisseur: 'Garage Exemple', montantTTC: '-30.00' }) });
  await page.setInputFiles('#sc-file', f('cg.pdf', PDF)); await page.locator('#sc-save').click(); await expect(page.locator('#sc-result')).toContainText('Enregistré'); expect(await page.evaluate(() => FP_DATA.vehicules.some((v) => v.immat === 'ZZ-202-ZZ'))).toBe(true);
  await page.setInputFiles('#sc-file', f('avoir.pdf', PDF)); await page.locator('#sc-save').click(); await expect(page.locator('#sc-result')).toContainText('Enregistré'); expect((await factures(page)).map((x) => x.ttc)).toEqual([-30]);
});
test('scanner, dépôt groupé : abîmé refusé, incomplet décoché et signalé, complet enregistré', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/scanner.html', { 'ok.pdf': lu({ date: '2026-11-04', fournisseur: 'Garage Exemple', montantTTC: '50.00' }) });
  await page.setInputFiles('#sc-file', [ABIME, BON, f('ok.pdf', PDF)]); await expect(page.locator('#sc-batch-save')).toBeVisible();
  await expect(page.locator('[data-inc="0"]')).toHaveCount(0); await expect(page.locator('[data-inc="1"]')).not.toBeChecked(); await expect(page.locator('[data-inc="2"]')).toBeChecked(); await expect(page.locator('#sc-result')).toContainText('À compléter avant d\'enregistrer : la date, le fournisseur, le montant TTC');
  await page.check('[data-inc="1"]'); await page.locator('#sc-batch-save').click(); expect(await page.evaluate(() => __m.join())).toContain('bon.pdf : la date'); expect(await factures(page)).toEqual([]);
  await page.uncheck('[data-inc="1"]'); await page.locator('#sc-batch-save').click(); await expect(page.locator('#sc-result')).toContainText('1 document(s) enregistré(s)'); expect((await factures(page)).map((x) => x.ttc)).toEqual([50]);
});
test('page Factures, import unitaire : abîmé non joint, non lu à compléter, double envoi = une seule facture', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html'); await page.evaluate(() => { document.getElementById('facture-modal').classList.contains('open') || [...document.querySelectorAll('button')].find((b) => /Importer une facture/.test(b.textContent)).click(); });
  await expect(page.locator('#facture-modal')).toHaveClass(/open/); await page.setInputFiles('#fa-file', ABIME); await expect(page.locator('#fa-status')).toContainText('abîmé');
  await page.setInputFiles('#fa-file', BON); await expect(page.locator('#fa-status')).toContainText('Impossible de lire', { timeout: 30000 }); await expect(page.locator('#fa-date')).toHaveValue('');
  await page.fill('#fa-ttc', '13,76'); const envoyer = () => page.evaluate(() => { const g = document.getElementById('fa-ttc').form; g.requestSubmit(); g.requestSubmit(); });
  await envoyer(); await expect(page.locator('#fa-status')).toContainText('la date et le fournisseur'); expect(await factures(page)).toEqual([]);
  await page.fill('#fa-date', '2026-11-02'); await page.fill('#fa-fournisseur', 'Garage Exemple'); await envoyer(); await expect.poll(async () => (await factures(page)).length).toBe(1); await page.waitForTimeout(500);
  expect(await factures(page)).toEqual([{ date: '2026-11-02', four: 'Garage Exemple', ttc: 13.76, fichier: 'https://exemple.test/bon.pdf' }]); expect(await page.evaluate(() => __ajouts)).toBe(1);
});
test('page Factures, import en lot : seules les factures complètes entrent, les autres sont nommées avec la raison', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html', { 'ok.pdf': { facture: { date: '2026-11-04', fournisseur: 'Garage Exemple', montantTTC: 50 } }, 'partiel.pdf': { facture: { fournisseur: 'Garage Exemple' } } });
  await page.setInputFiles('#fabulk-file, #fa-bulk-file, input[type=file][multiple][accept*="pdf"]:not(#nf-import-file)', [ABIME, VIDE, f('partiel.pdf', PDF), f('ok.pdf', PDF)]);
  await expect(page.locator('#fabulk-refuses')).toContainText('partiel.pdf : il manque la date, le montant TTC', { timeout: 30000 }); await expect(page.locator('#fabulk-refuses')).toContainText('abime.pdf'); await expect(page.locator('#fabulk-refuses')).toContainText('vide.pdf');
  expect((await factures(page)).map((x) => x.ttc)).toEqual([50]);
});
test('Sinistres, « Nouveau sinistre (par sa facture) » : pas de dossier vide', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/sinistres.html', { 'ok.pdf': { facture: { date: '2026-11-04', fournisseur: 'Garage Exemple', montantTTC: 50 } } });
  await page.setInputFiles('#sin-facture-file', [ABIME, BON, f('ok.pdf', PDF)]); await expect(page.locator('#sin-facture-status')).toContainText('1 facture(s) sinistre ajoutée(s)'); await expect(page.locator('#sin-facture-status')).toContainText('bon.pdf : il manque'); expect((await factures(page)).map((x) => x.ttc)).toEqual([50]);
});
