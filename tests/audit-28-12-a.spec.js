// Sinistres — remboursement partiel (400 € accordés, 150 € reçus : il reste 250 € partout) et coût estimé ≠ coût facturé.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { inflateSync, inflateRawSync } from 'node:zlib';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = (id, n, o = {}) => ({ id, type: 'sinistre', societe: 'SOC-A', vehiculeImmat: 'ZZ-10' + n + '-ZZ', date: '2026-11-0' + n, description: 'Choc ' + n, montantTTC: 1000, ...o });
const E = (collection, cle, valeur, i) => ({ id: i, societe: 'SOC-A', collection, cle, valeur, ordre: i });
const ELEMENTS = () => [E('sinistreStatut', 's1', 'rembourse', 1), E('sinistreStatut', 's2', 'attente', 2), E('sinistreStatut', 's3', 'rembourse', 3),   // s1 : enregistré « Remboursé » dès le 1er versement
  E('sinistreAssurance', 's1', { decisionStatut: 'accord', pecConfirmee: 400, versements: [{ date: '2026-11-20', montant: 150 }] }, 4),
  E('sinistreAssurance', 's3', { pecConfirmee: 700, versements: [{ date: '2026-11-21', montant: 700 }] }, 5)];
const TABLES = () => ({ vehicules: [1, 2, 3].map((n) => ({ id: 'V' + n, immat: 'ZZ-10' + n + '-ZZ', marque: 'Renault', modele: 'Clio', statut: 'actif', societe: 'SOC-A' })),
  factures: [S('s1', 1), S('s2', 2, { description: 'Devis pare-chocs', montantTTC: 500 }), S('s3', 3)], settings_items: ELEMENTS() });
const prete = async (page) => { await page.waitForFunction(() => window.FP && !window.__fpChargement, null, { timeout: 15000 }); await page.waitForTimeout(500); };
const ouvrir = async (page, url) => { await page.goto(url); await prete(page); };
const txt = async (l) => (await l.innerText()).replace(/\s+/g, ' ');
let erreurs;
test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); });
test.afterEach(() => expect(erreurs).toEqual([]));

for (const [nom, profil] of [['CEO', CEO], ['admin', compte('SOC-A', 'admin')], ['gestionnaire', compte('SOC-A')]]) {
  test('Remboursement partiel, vu par ' + nom + ' : 250 € partout, puis solde, suppression et retour', async ({ page, context }) => {
    const base = await installerFausseBase(context, { profil, active: 'SOC-A', tables: TABLES() });
    await ouvrir(page, '/dashboard.html');
    const tuile = page.locator('#kpi-sin-rembours');
    expect(await tuile.textContent()).toMatch(/^250\s€$/); await expect(page.locator('#kpi-sin-rembours-delta')).toHaveText('1 dossier sans montant accordé');
    const alerte = await page.evaluate(() => JSON.stringify(FP.buildAlertes(FP_DATA).filter((n) => /en attente de remboursement/.test(n.message)))); expect(alerte).toMatch(/2 sinistre.*reste à recevoir 250/);

    await ouvrir(page, '/pages/sinistres.html?remb=attente');
    await expect(page.locator('#sin-n-attente')).toHaveText('2'); await expect(page.locator('#sin-n-regles')).toHaveText('1');
    expect(await txt(page.locator('#fs-arecevoir'))).toMatch(/^250\s€$/);
    const reste = await page.evaluate(() => FP.resteChargeSinistre(FP_DATA.factures)), ligne = page.locator('.sin-mini[data-sel="s1"]');
    await expect(ligne).toContainText('Partiellement remboursé');
    await ligne.click(); await page.locator('#sin-preview [data-sin-open="s1"]').click();
    await expect(page.locator('.sin-hero-chip')).toContainText('Partiellement remboursé'); await expect(page.locator('.sin-kpis')).toContainText(/Reste à recevoir\s*250/i);
    await expect(page.locator('.sin-jstep', { hasText: 'Remboursements' })).toContainText('Partiel');
    // choisir « Remboursé » alors qu'il reste 250 € : l'état réel est affiché, avec l'explication
    await page.locator('.sin-dtab2[data-tab="histo"]').click(); await expect(page.locator('.sin-stat')).toHaveValue('partiel');
    await page.locator('.sin-stat').selectOption('rembourse'); await expect(page.locator('body')).toContainText(/Il reste 250,00\s€ à recevoir/); await expect(page.locator('.sin-stat')).toHaveValue('partiel');
    // solde versé → Remboursé
    await page.evaluate(() => document.querySelector('.sin-rembours-open').click());
    await page.fill('#sin-remb-montant', '250'); await page.click('.sin-remb-save');
    await expect(page.locator('.sin-hero-chip')).toHaveText('✓ Remboursé');
    await page.click('#sin-remb-close'); await page.locator('.sin-detail-back').click(); await expect(page.locator('#sin-n-regles')).toHaveText('2'); await expect(page.locator('#sin-n-attente')).toHaveText('1');
    await page.locator('[data-remb="regles"]').click(); await page.locator('.sin-mini[data-sel="s1"]').click(); await page.locator('#sin-preview [data-sin-open="s1"]').click(); await page.evaluate(() => document.querySelector('.sin-rembours-open').click());
    // versement corrigé à 100 € → de nouveau partiel, reste 150 €
    await page.locator('.sin-remb-edit').nth(1).click(); await page.fill('#sin-remb-montant', '100'); await page.click('.sin-remb-save');
    await expect(page.locator('.sin-hero-chip')).toContainText('Partiellement'); await expect(page.locator('#sin-remb-body')).toContainText('reste à recevoir 150');
    expect(await page.evaluate(() => FP.resteChargeSinistre(FP_DATA.factures))).toBe(reste);
    // tout supprimé → En attente, 400 € à recevoir, y compris au tableau de bord après rechargement
    await page.locator('.sin-remb-del').first().click(); await page.locator('.sin-remb-del').first().click();
    await expect(page.locator('.sin-hero-chip')).toContainText('En attente');
    await expect.poll(() => (base.table('settings_items').find((l) => l.collection === 'sinistreStatut' && l.cle === 's1') || {}).valeur).toBe('attente');
    await ouvrir(page, '/dashboard.html'); expect(await tuile.textContent()).toMatch(/^400\s€$/);
  });
}

test('Tableau : le devis est dans « Coût estimé », jamais dans « Coût facturé » ; exports à l\'identique', async ({ page, context }) => {
  await installerFausseBase(context, { profil: compte('SOC-A'), tables: TABLES() });
  await ouvrir(page, '/pages/sinistres.html'); await page.locator('#sin-viewtoggle [data-lmode="tableau"]').click();
  const tetes = (await page.locator('.sin-tbl th').allInnerTexts()).map((x) => x.trim().toLowerCase()), ie = tetes.indexOf('coût estimé'), ifa = tetes.indexOf('coût facturé'); expect(ie).toBeGreaterThan(0); expect(ifa).toBe(ie + 1);
  const cell = async (im, i) => (await page.locator('.sin-tbl tbody tr', { hasText: im }).locator('td').nth(i).innerText()).replace(/\s/g, ' ');
  expect([await cell('ZZ-102-ZZ', ie), await cell('ZZ-102-ZZ', ifa)]).toEqual(['500,00 €', '—']);
  expect([await cell('ZZ-101-ZZ', ie), await cell('ZZ-101-ZZ', ifa)]).toEqual(['—', '1 000,00 €']);
  await expect(page.locator('#kpi-cout-delta')).toContainText(/dont 500\s€ estimés/);
  await expect(page.locator('.sin-tbl tbody tr', { hasText: 'ZZ-101-ZZ' })).toContainText('Partiellement remboursé');
  // vrais fichiers téléchargés : CSV puis Excel et PDF depuis le centre d'export
  const prendre = async (f) => { await page.waitForTimeout(1300);   /* bouton protégé 1,2 s contre le double clic */
    if (!(await page.locator('#fp-xc-do').isVisible())) await page.locator('#sin-io-mount .fp-export-btn').click(); await page.locator('#fp-xc-all').click(); await page.locator('.fp-xc-card[data-fmt="' + f + '"]').click(); const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#fp-xc-do').click()]); return readFileSync(await d.path()); };
  const csv = (await prendre('csv')).toString('utf8').replace(/[\u00a0\u202f]/g, ' ');
  const L = csv.split(/\r?\n/), iH = L.findIndex((x) => x.includes('Dommages évalués')), H = L[iH].replace(/"/g, '').split(';'), de = (im) => L.find((x) => x.includes(im)).replace(/"/g, '').split(';'), col = (im, c) => de(im)[H.indexOf(c)];
  expect(col('ZZ-102-ZZ', 'Dommages évalués')).toMatch(/500/); expect(col('ZZ-102-ZZ', 'Total facturé')).not.toMatch(/500/);
  expect(col('ZZ-101-ZZ', 'Suivi remb.')).toBe('Partiellement remboursé'); expect(col('ZZ-101-ZZ', 'Reste à recevoir')).toMatch(/250/); expect(col('ZZ-101-ZZ', 'Total facturé')).toMatch(/1 ?000/);
  const lisible = (b) => { let s = b.toString('latin1'); for (let i = 0; (i = b.indexOf('stream', i)) >= 0; i += 6) { const d = b[i + 6] === 13 ? i + 8 : i + 7; try { s += inflateSync(b.subarray(d)).toString('latin1'); } catch (e) { /* pas compressé */ } } return s; };
  const xlsx = await prendre('xlsx'); let feuille = ''; for (let i = 0; (i = xlsx.indexOf('PK\u0003\u0004', i, 'latin1')) >= 0; i += 4) { const n = xlsx.readUInt16LE(i + 26), d = i + 30 + n + xlsx.readUInt16LE(i + 28), c = xlsx.subarray(d, d + xlsx.readUInt32LE(i + 18)); feuille += (xlsx.readUInt16LE(i + 8) ? inflateRawSync(c) : c).toString('utf8'); }
  expect(feuille).toContain('Partiellement remboursé'); expect(feuille).toMatch(/<c [^>]*><v>250<\/v><\/c>/);   // vrai nombre dans Excel, plus un texte « 250,00 € »
  // le PDF s'ouvre en aperçu : on relit le fichier produit
  await page.waitForTimeout(1300);
  await page.evaluate(() => { const o = URL.createObjectURL; URL.createObjectURL = (b) => { if (b && b.type === 'application/pdf') window.__pdf = b; return o.call(URL, b); }; });
  if (!(await page.locator('#fp-xc-do').isVisible())) await page.locator('#sin-io-mount .fp-export-btn').click(); await page.locator('#fp-xc-all').click(); await page.locator('.fp-xc-card[data-fmt="pdf"]').click(); await page.locator('#fp-xc-do').click();
  await page.waitForFunction(() => window.__pdf, null, { timeout: 15000 });
  const pdf = lisible(Buffer.from(await page.evaluate(async () => [...new Uint8Array(await window.__pdf.arrayBuffer())]))); expect(pdf).toMatch(/Partiellement/); expect(pdf).toMatch(/250,00/);
});

test('Société vide : 0 € à récupérer ; téléphone : rien ne déborde', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installerFausseBase(context, { profil: compte('SOC-V', 'admin'), tables: { app_settings: [{ id: 'SOC-V', data: { societe: { nom: 'SOC-V' } } }] } });
  await ouvrir(page, '/dashboard.html'); expect(await page.locator('#kpi-sin-rembours').textContent()).toMatch(/^0\s€$/); await expect(page.locator('#kpi-sin-rembours-delta')).toHaveText("en attente d'assurance");
  await ouvrir(page, '/pages/sinistres.html'); await expect(page.locator('#sin-n-attente')).toHaveText('0');
  await page.evaluate(() => { FP_DATA.factures.push({ id: 's1', type: 'sinistre', vehiculeImmat: 'ZZ-101-ZZ', date: '2026-11-01', montantTTC: 1000 }); const s = FP.settings.get(); s.sinistreStatut = { s1: 'rembourse' }; s.sinistreAssurance = { s1: { pecConfirmee: 400, versements: [{ montant: 150 }] } }; document.dispatchEvent(new Event('fp:data-ready')); });
  await expect(page.locator('.sin-mini[data-sel="s1"]')).toContainText('Partiellement remboursé');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // l'aide des statuts se lit en entier sur un téléphone
  await page.locator('.sin-mini[data-sel="s1"]').click(); await page.locator('[data-sin-open="s1"]').first().click(); await page.locator('.sin-dtab2[data-tab="histo"]').click();
  await page.locator('.fp-hint', { hasText: 'Comprendre les statuts' }).click(); await expect(page.locator('.fp-tip')).toContainText('Partiellement remboursé'); await page.waitForTimeout(300);
  const b = await page.locator('.fp-tip').boundingBox(); expect(b.y).toBeGreaterThanOrEqual(0); expect(b.y + b.height).toBeLessThanOrEqual(844); expect(b.x + b.width).toBeLessThanOrEqual(390);
});
