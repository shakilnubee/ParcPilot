// AUDIT DU 31/12 — Exports au centime (A08), ligne de totaux du CSV et d'Excel (A18), notes de frais au centime (A13).
// On lit le CONTENU des fichiers téléchargés. Données 100 % inventées (plaques « ZZ »).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const S = 'SOC-A', de = (o) => ({ societe: S, ...o });
const FAC = (id, ttc, o = {}) => de({ id, type: 'entretien', date: '2026-11-0' + id.slice(1), vehiculeImmat: 'ZZ-101-ZZ', fournisseur: 'Garage Exemple', numeroFacture: 'N' + id, description: 'Pièce ' + id, montantHT: Math.round(ttc / 1.2 * 100) / 100, montantTVA: Math.round((ttc - ttc / 1.2) * 100) / 100, montantTTC: ttc, km: 61200, ...o });
const TABLES = {
  vehicules: [de({ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 61200, valeurAchat: 20000.5 })],
  factures: [FAC('F1', 13.76), FAC('F2', 1234.5), FAC('F3', -30, { description: '=1+1' }), FAC('F4', 24.5, { type: 'note-frais', source: 'note-frais', description: 'Repas' })],
  amendes: [de({ id: 'M1', date: '2026-11-02', annee: '2026', prenom: 'Bob', vehiculeImmat: 'ZZ-101-ZZ', numeroAvis: '8000000001', motif: 'Vitesse', montant: 45.75, points: 1, statut: 'à payer' })],
};
const base = (context) => installerFausseBase(context, { profil: compte(S, 'admin'), active: S, tables: TABLES });
const aller = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 }); await page.waitForTimeout(400); };
const zip = (x) => { let s = ''; for (let i = 0; (i = x.indexOf('PK\u0003\u0004', i, 'latin1')) >= 0; i += 4) { const n = x.readUInt16LE(i + 26), d = i + 30 + n + x.readUInt16LE(i + 28), c = x.subarray(d, d + x.readUInt32LE(i + 18)); s += (x.readUInt16LE(i + 8) ? inflateRawSync(c) : c).toString('utf8'); } return s; };
async function exporter(page, mount, format, { totaux = true } = {}) {
  await page.waitForTimeout(1300);   // bouton protégé 1,2 s contre le double clic
  if (!(await page.locator('#fp-xc-do').isVisible())) await page.locator(mount + ' .fp-export-btn').click();
  await page.locator('#fp-xc-all').click(); await page.locator('.fp-xc-card[data-fmt="' + format + '"]').click(); await page.locator('#fp-xc-opt-totaux').setChecked(totaux, { force: true });
  const apercu = await page.locator('#fp-xc-preview').innerText();
  const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#fp-xc-do').click()]), b = readFileSync(await d.path());
  return { apercu, texte: format === 'xlsx' ? zip(b) : b.toString('utf8') };
}
/** Lignes du CSV sous la ligne d'en-têtes, en objets { en-tête: valeur }. */
const lire = (t, repere) => { const L = t.split(/\r?\n/).filter(Boolean).map((l) => l.split(';')), h = L.findIndex((c) => c.includes(repere)); expect(h, 'colonne « ' + repere + ' » présente').toBeGreaterThanOrEqual(0); return L.slice(h + 1).map((c) => Object.fromEntries(L[h].map((n, i) => [n, c[i]]))); };

test('A08 · factures en CSV : centimes gardés, avoir négatif numérique, km numérique, formule toujours neutralisée', async ({ page, context }) => {
  await base(context); await aller(page, '/pages/factures.html');
  const { texte, apercu } = await exporter(page, '#fa-export-mount', 'csv'), L = lire(texte, 'TTC'), par = (n) => L.find((l) => l['N° facture'] === n);
  expect(par('NF1')['TTC']).toBe('13,76'); expect(par('NF1')['HT']).toBe('11,47'); expect(par('NF2')['TTC']).toBe('1234,5');
  expect(par('NF3')['TTC']).toBe('-30'); expect(par('NF3').Km).toBe('61200'); expect(par('NF3').Description).toBe("'=1+1");
  expect(apercu, 'l\'aperçu montre ce qui sort').toContain('13,76'); expect(apercu).not.toContain('14 €');
});
test('A08 · factures en Excel : vrais nombres au centime', async ({ page, context }) => {
  await base(context); await aller(page, '/pages/factures.html');
  const { texte } = await exporter(page, '#fa-export-mount', 'xlsx');
  for (const v of ['13.76', '1234.5', '-30', '61200']) expect(texte, v).toContain('<v>' + v + '</v>'); expect(texte).not.toContain('14 €');
});
test('A08 · véhicules et amendes : kilométrage, valeur d\'achat et montant dû en nombres', async ({ page, context }) => {
  await base(context); await aller(page, '/pages/vehicules.html');
  const v = lire((await exporter(page, '#veh-export-mount', 'csv')).texte, 'Kilométrage')[0]; expect(v['Kilométrage']).toBe('61200'); expect(v['Valeur d\'achat']).toBe('20000,5');
  expect((await exporter(page, '#veh-export-mount', 'xlsx')).texte).toContain('<v>61200</v>');
  await aller(page, '/pages/amendes.html'); expect(lire((await exporter(page, '#am-export-mount', 'csv')).texte, 'Montant')[0]['Montant']).toBe('45,75');
});
test('A18 · « Ligne de totaux » : présente dans le CSV et l\'Excel si cochée, absente sinon', async ({ page, context }) => {
  await base(context); await aller(page, '/pages/factures.html');
  const total = Math.round((13.76 + 1234.5 - 30) * 100) / 100, fr = String(total).replace('.', ',');
  for (const format of ['csv', 'xlsx']) {
    const avec = await exporter(page, '#fa-export-mount', format), sans = await exporter(page, '#fa-export-mount', format, { totaux: false });
    expect(avec.texte, format).toContain('TOTAL'); expect(avec.apercu, format + ' : aperçu').toContain('TOTAL'); expect(sans.texte, format + ' décoché').not.toContain('TOTAL'); expect(sans.apercu).not.toContain('TOTAL');
    if (format === 'xlsx') { expect(avec.texte).toContain('<v>' + total + '</v>'); continue; }
    const l = lire(avec.texte, 'TTC').pop(); expect(l['TTC']).toBe(fr); expect(l.Km, 'on n\'additionne pas des kilométrages').toBe(''); expect(avec.apercu).toContain(fr);
  }
});
test('A13 · notes de frais : le montant de chaque note et le total sont au centime', async ({ page, context }) => {
  await base(context); await aller(page, '/pages/factures.html?tab=notesfrais');
  await expect(page.locator('#nf-tbody tr').first()).toContainText('24,50'); await expect(page.locator('#nf-total')).toContainText('24,50');
});
