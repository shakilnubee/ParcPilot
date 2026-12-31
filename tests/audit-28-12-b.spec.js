// AUDIT DU 28/12 (B) — Budget : le message, la tuile, le total et les exports disent le même écart ;
// notes de frais carburant et péage comptées avec le carburant, une seule fois, jamais dans les relevés de carte.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-C', AN = String(new Date().getFullYear()), JOUR = new Date().toLocaleDateString('sv-SE');
const F = (id, montantTTC, o) => ({ id, date: JOUR, vehiculeImmat: 'ZZ901ZZ', montantTTC, societe: S, ...o });
const NOTE = (id, categorie, montantTTC, o) => F(id, montantTTC, { type: 'note-frais', source: 'note-frais', fournisseur: 'Note de frais', categorie, ...o });
const FACTURES = [
  F('F1', 500, { type: 'carburant', source: 'presta-total', fournisseur: 'TotalEnergies', numeroFacture: 'REL-0001' }), F('F2', 3000, { type: 'entretien', fournisseur: 'Garage Exemple', numeroFacture: 'GAR-0001' }),
  NOTE('N1', 'carburant', 120, { fournisseur: 'TotalEnergies' }), NOTE('N2', 'peage', 30), NOTE('N3', 'lavage', 40), NOTE('N4', 'parking', 10), NOTE('N5', 'repas', 20),
];
const ouvrir = async (page, context, chemin, { budget, factures = FACTURES, profil = compte(S, 'admin'), vehicules } = {}) => {
  const base = await installerFausseBase(context, { profil, active: S, tables: { factures, vehicules: vehicules || [{ id: 'V-1', immat: 'ZZ-901-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', carburant: 'Électrique', km: 1000, groupes: ['non-classe'], societe: S }],
    app_settings: [{ id: S, data: { societe: { nom: S }, ...(budget ? { budget: { [AN]: budget } } : {}) } }] } });
  await aller(page, chemin); return base;
};
const aller = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); };
const net = (t) => String(t).replace(/[\s\u202f\u00a0]+/g, ' ').trim();
const lire = async (page, sel) => net(await page.locator(sel).innerText());
const ligne = async (page, cle) => net(await page.locator('#bud-tbody tr', { has: page.locator(`[data-key="${cle}"]`) }).innerText());
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

for (const [nom, profil] of [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S)]]) test('Budget dépassé à cause de postes sans budget : même écart partout (' + nom + ')', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/budget.html', { budget: { carburant: 1000 }, profil });
  await expect(page.locator('#kpi-ecart')).toHaveText(/−2\s720/);
  expect(await lire(page, '#kpi-ecart-sub')).toBe('dépassement · 3 070 € sur des postes sans budget');
  const msg = await lire(page, '#bud-explain'); expect(msg).not.toContain('Sous le budget'); expect(msg).toContain('Dépassement de 2 720 €');
  expect(msg).toContain('3 070 € sur des postes sans budget : Entretien & réparations 3 000 €, Autres frais 70 €'); expect(msg).toContain('Les postes avec budget sont tenus (reste 350 €)');
  expect(await lire(page, '#bud-tfoot')).toContain('−2 720 €');
  expect(await ligne(page, 'carburant')).toContain('650 € +350 € 65%');             // relevé 500 + notes carburant 120 et péage 30
  expect(await ligne(page, 'entretien')).toContain('3 000 € −3 000 € dépensé sans budget');
  expect(await ligne(page, 'autres')).toContain('70 €');                             // lavage, parking, repas
});

test('Budget : tenu, dépassé, sans dépense hors budget, et société vide', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/budget.html', { budget: { carburant: 1000, entretien: 4000 } });
  await expect(page.locator('#bud-explain')).toContainText('Sous le budget'); expect(await lire(page, '#bud-explain')).toContain('Sous le budget de 1 280 €'); expect(await lire(page, '#bud-explain')).toContain('70 € sur des postes sans budget : Autres frais');
  await expect(page.locator('#kpi-ecart')).toHaveText(/\+1\s280/);
  await page.fill('[data-key="autres"]', '100'); await page.locator('[data-key="autres"]').blur(); await expect(page.locator('#bud-sans-budget')).toHaveCount(0); expect(await lire(page, '#kpi-ecart-sub')).toBe('reste disponible');
  await page.fill('[data-key="entretien"]', '2000'); await page.locator('[data-key="entretien"]').blur(); await expect(page.locator('#bud-explain')).toContainText('Dépassement'); expect(await ligne(page, 'entretien')).toContain('−1 000 € 150%');
});
test('Budget d\'une société vide : aucun écart, aucun avertissement', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/budget.html', { factures: [], vehicules: [] });
  await expect(page.locator('#kpi-ecart')).toHaveText('—'); await expect(page.locator('#bud-explain-card')).toBeHidden(); expect(await lire(page, '#kpi-ecart-sub')).toBe('définis un budget'); expect(await ligne(page, 'entretien')).toBe('Entretien & réparations — — pas de budget');
});

test('Budget : CSV, Excel et PDF donnent l\'écart de l\'écran', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/budget.html', { budget: { carburant: 1000 } });
  await page.locator('#bud-io-mount button').first().click(); await expect(page.locator('#fp-xc-ov')).toBeVisible();
  const fichier = async (f) => { await page.locator(`.fp-xc-card[data-fmt="${f}"]`).click(); const [d] = await Promise.all([page.waitForEvent('download'), page.click('#fp-xc-do')]); await page.waitForTimeout(1300); /* anti double-clic du bouton */ return readFileSync(await d.path()); };
  const csv = net((await fichier('csv')).toString('utf8').replace(/"/g, '')); expect(csv).toContain('Carburant & péages;1000;650;350'); expect(csv).toMatch(/Entretien & réparations;0;3000;'?-3000/); expect(csv).toMatch(/Autres frais;0;70;'?-70/);
  const xlsx = (await fichier('xlsx')).toString('utf8'); expect(xlsx.startsWith('PK')).toBe(true); expect(xlsx).toContain('<v>-3000</v>');
  // PDF : on lit le document que l'aperçu affiche (le même que celui du bouton « Télécharger »).
  await page.evaluate(() => { const f = URL.createObjectURL; URL.createObjectURL = (b) => { if (b.type === 'application/pdf') window.__pdf = b; return f.call(URL, b); }; });
  await page.locator('.fp-xc-card[data-fmt="pdf"]').click(); await page.click('#fp-xc-do'); await page.waitForFunction(() => window.__pdf);
  const pdf = await page.evaluate(async () => Array.from(new Uint8Array(await __pdf.arrayBuffer()), (c) => String.fromCharCode(c)).join('')); expect(pdf).toMatch(/\(-3.?000 .{0,4}\) Tj/); expect(pdf).toMatch(/\(-2.?720 .{0,4}\) Tj/);
});

test('Budget au téléphone, clair et sombre : rien ne déborde', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await ouvrir(page, context, '/pages/budget.html', { budget: { carburant: 1000 } }); await expect(page.locator('#bud-sans-budget')).toBeVisible();
  for (const sombre of [false, true]) {
    await page.evaluate((s) => document.documentElement.classList.toggle('fp-dark', s), sombre); expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env.CAPTURES) await page.screenshot({ path: process.env.CAPTURES + '/budget-' + (sombre ? 'sombre' : 'clair') + '.png', fullPage: true });
  }
});

test('Notes de frais : même carburant au rapport et à l\'assistant, hors des relevés de carte, coût total inchangé', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/rapport.html');
  const r = await page.evaluate((ym) => { const R = FP.rapportMensuel(ym), A = FP.assistant.compute({ op: 'carburant', periode: null }); return { carb: R.kpis.carburant.val, tot: R.kpis.coutTotal.val, exploit: R.coutComplet.postes[0].montant, assistant: A.v, sub: A.sub,
    total: FP_DATA.factures.filter((f) => FP.factureDuPresta(FP.prestataireById('total'), f)).map((f) => f.id), veh: FP.coutExploitAnnee(FP_DATA.vehicules[0], ym.slice(0, 4)) }; }, JOUR.slice(0, 7));
  expect(r.carb).toBe(650); expect(r.tot).toBe(3720); expect(r.exploit).toBe(3720); expect(r.veh).toBe(3720); expect(net(r.assistant)).toMatch(/^650/); expect(r.sub).toContain('3 facture'); expect(r.total).toEqual(['F1']);
  await aller(page, '/pages/statistiques.html'); await expect.poll(() => lire(page, '#kpi-usage')).toMatch(/^3 720/);
  await expect.poll(() => page.evaluate(() => { const c = window.Chart && Chart.getChart('typeChart'); return c ? Object.fromEntries(c.data.labels.map((l, i) => [l, c.data.datasets[0].data[i]])) : null; })).toEqual({ Carburant: 620, Entretien: 3000, 'Péage': 30, Lavage: 40, Parking: 10, Repas: 20 });
});

test('Saisie d\'une note carburant : rangée dans « Carburant & péages » du budget après rechargement', async ({ page, context }) => {
  const base = await ouvrir(page, context, '/pages/factures.html?tab=notesfrais', { factures: [], profil: compte(S) });
  await page.selectOption('#nf-cat', 'carburant'); await page.fill('#nf-ttc', '80'); await page.click('#nf-save'); await expect.poll(() => base.table('factures').map((f) => [f.type, f.categorie])).toEqual([['note-frais', 'carburant']]);
  await aller(page, '/pages/budget.html'); await expect.poll(() => ligne(page, 'carburant')).toContain('80 €'); expect(await ligne(page, 'autres')).not.toContain('80');
});
