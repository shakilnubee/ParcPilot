// AUDIT DU 28/12 (relecture) — Budget : ligne TVS ; sinistres : « Partiellement remboursé » sans montant accordé, argent
// attendu identique partout, statut effacé ; carburant : enseignes sans prestataire. Données 100 % inventées (plaques « Z… »).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-A', JOUR = new Date().toLocaleDateString('sv-SE'), YM = JOUR.slice(0, 7);
const V = (n, o = {}) => ({ id: 'V' + n, immat: 'ZZ-10' + n + '-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', carburant: 'Essence', km: 1000, societe: S, ...o });
const SIN = (id, n, o = {}) => ({ id, type: 'sinistre', societe: S, vehiculeImmat: 'ZZ-10' + n + '-ZZ', date: JOUR, description: 'Choc ' + n, montantTTC: 1000, ...o });
const E = (collection, cle, valeur, i) => ({ id: i, societe: S, collection, cle, valeur, ordre: i });
const net = (t) => String(t).replace(/[\s\u202f\u00a0]+/g, ' ').trim();
const lire = async (l) => net(await l.innerText());
const aller = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 }); await page.waitForTimeout(400); };
const base = (context, tables, o = {}) => installerFausseBase(context, { profil: compte(S, 'admin'), active: S, tables: { vehicules: [1, 2, 3, 4].map((n) => V(n)), ...tables }, ...o });
const poste = (page, cle) => page.locator('#bud-tbody tr', { has: page.locator(`[data-key="${cle}"]`) });
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

for (const [nom, energie] of [['une énergie manquante', ''], ['toutes les énergies connues', 'Essence']]) test('Budget : la ligne TVS dit combien de véhicules sont estimés, jamais de code (' + nom + ')', async ({ page, context }) => {
  const T = (n, o) => V(n, { co2: 120, categorie: 'Berline', dateMiseEnCirculation: '2022-03-01', ...o });
  await base(context, { vehicules: [T(1, { carburant: energie }), T(2)] });
  await aller(page, '/pages/budget.html'); await expect(poste(page, 'tvs')).toContainText('€');
  if (energie) await expect(poste(page, 'tvs')).not.toContainText('dont'); else await expect(poste(page, 'tvs')).toContainText('dont 1 véhicule estimé (énergie non renseignée)');
  expect(await lire(page.locator('#bud-tbody'))).not.toMatch(/=>|function|FP\./);
});

const fiche = async (page, id, onglet) => { await page.locator('.sin-mini[data-sel="' + id + '"]').click(); await page.locator('#sin-preview [data-sin-open="' + id + '"]').click(); if (onglet) await page.locator('.sin-dtab2[data-tab="' + onglet + '"]').click(); };
for (const [nom, profil] of [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S)]]) test('« Partiellement remboursé » choisi à la main sans montant accordé : le reste à charge ne disparaît pas (' + nom + ')', async ({ page, context }) => {
  await base(context, { factures: [SIN('s1', 1)], settings_items: [E('sinistreStatut', 's1', 'attente', 1), E('sinistreAssurance', 's1', { versements: [{ date: JOUR, montant: 150 }] }, 2)] }, { profil });
  await aller(page, '/pages/sinistres.html'); await expect(page.locator('#fs-rcprev')).toHaveText(/^850\s€$/);
  await fiche(page, 's1', 'histo'); await page.locator('.sin-stat').selectOption('partiel');
  await expect(page.locator('.sin-hero-chip')).toContainText('Partiellement remboursé'); await expect(page.locator('#fs-rcprev')).toHaveText(/^850\s€$/);
  await aller(page, '/pages/budget.html'); await expect(poste(page, 'sinistres')).toContainText(/850\s€/);
});

test('Argent attendu des assureurs : même total à l’écran, au tableau de bord et dans l’export, dossiers soldés et payés au garage compris', async ({ page, context }) => {
  const D = (o) => ({ pecConfirmee: 400, ...o }), recu = { versements: [{ date: JOUR, montant: 150 }] };
  await base(context, { factures: [1, 2, 3, 4].map((n) => SIN('s' + n, n)), settings_items: [['s1', 'attente', D(recu)], ['s2', 'rembourse', D({ ...recu, solde: true })], ['s3', 'paye-garage', D()], ['s4', 'attente', D()]].flatMap(([k, st, d], i) => [E('sinistreStatut', k, st, 2 * i + 1), E('sinistreAssurance', k, d, 2 * i + 2)]) });
  await aller(page, '/dashboard.html'); await expect(page.locator('#kpi-sin-rembours')).toHaveText(/^650\s€$/);
  await aller(page, '/pages/sinistres.html'); await expect(page.locator('#fs-arecevoir')).toHaveText(/^650\s€$/);
  await page.locator('#sin-io-mount .fp-export-btn').click(); await page.locator('#fp-xc-all').click(); await page.locator('.fp-xc-card[data-fmt="csv"]').click();
  const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#fp-xc-do').click()]);
  const L = readFileSync(await d.path()).toString('utf8').replace(/"/g, '').split(/\r?\n/), iH = L.findIndex((x) => x.includes('Reste à recevoir')), c = L[iH].split(';').indexOf('Reste à recevoir');
  const val = (n) => parseFloat(L.find((x) => x.includes('ZZ-10' + n + '-ZZ')).split(';')[c].replace(/\s/g, '').replace(',', '.'));
  expect([1, 2, 3, 4].map(val)).toEqual([250, 0, 0, 400]);
  await page.keyboard.press('Escape'); await expect(page.locator('#fp-xc-ov')).toBeHidden();
  for (const [id, attendu] of [['s2', '0,00 €'], ['s3', '0,00 €'], ['s1', '250,00 €']]) {
    await fiche(page, id); expect(await lire(page.locator('.sin-k', { hasText: /Reste à recevoir/i }).locator('.v')), id).toBe(attendu);
    if (id !== 's1') await expect(page.locator('.sin-detail')).not.toContainText(/reste à recevoir\s*:?\s*(250|400)/i);
    await page.locator('.sin-detail-back').click();
  }
});

for (const [nom, plus] of [['une facture a le sien', []], ['le dossier et ses deux factures ont le leur', [E('sinistreStatut', 'grp_1', 'attente', 4), E('sinistreStatut', 's1', 'pec', 5)]]]) test('Statut effacé sur un dossier regroupé : il est vraiment effacé, sans message faux (' + nom + ')', async ({ page, context }) => {
  const b = await base(context, { factures: [SIN('s1', 1), SIN('s2', 1, { description: 'Facture garage', montantTTC: 200 })], settings_items: [E('sinistreGroupes', 's1', 'grp_1', 1), E('sinistreGroupes', 's2', 'grp_1', 2), E('sinistreStatut', 's2', 'attente', 3), ...plus] });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 'grp_1', 'histo'); await expect(page.locator('.sin-stat')).toHaveValue('attente');
  await page.locator('.sin-stat').selectOption(''); await expect(page.locator('body')).toContainText('Statut enregistré'); await expect(page.locator('body')).not.toContainText('il ne reste rien à recevoir'); await expect(page.locator('.sin-stat')).toHaveValue('');
  await expect.poll(() => b.table('settings_items').filter((l) => l.collection === 'sinistreStatut' && !l.archive_le && !l.archived_at && !l.archive).length).toBe(0);
  await aller(page, '/pages/sinistres.html'); await fiche(page, 'grp_1', 'histo'); await expect(page.locator('.sin-stat')).toHaveValue('');
});

test('Shell et Total Access de type « autre » : carburant au budget, au rapport et à l’assistant, sans activer de prestataire', async ({ page, context }) => {
  const f = (id, fournisseur, montantTTC, type = 'autre') => ({ id, fournisseur, montantTTC, type, date: JOUR, vehiculeImmat: 'ZZ-101-ZZ', numeroFacture: 'N-' + id, societe: S });
  await base(context, { factures: [f('F1', 'Shell France', 100), f('F2', 'Total Access Lyon', 50), f('F3', 'Esso', 7, 'carburant'), f('F4', 'Garage Ulysse', 40), f('F5', 'Shell France', 60, 'entretien')] });
  await aller(page, '/pages/rapport.html');
  const r = await page.evaluate((ym) => ({ carb: FP.rapportMensuel(ym).kpis.carburant.val, tot: FP.rapportMensuel(ym).kpis.coutTotal.val, assistant: FP.assistant.compute({ op: 'carburant', periode: null }).v, actifs: FP.prestatairesTous().filter((p) => p.statut === 'actif').map((p) => p.id), releves: FP_DATA.factures.filter(FP.estReleveCarburantPeage).map((x) => x.id) }), YM);
  expect(r).toMatchObject({ carb: 157, tot: 257, actifs: [], releves: ['F3'] }); expect(net(r.assistant)).toMatch(/^157/);
  await aller(page, '/pages/budget.html'); await expect(poste(page, 'carburant')).toContainText(/157\s€/); await expect(poste(page, 'autres')).toContainText(/40\s€/); await expect(poste(page, 'entretien')).toContainText(/60\s€/);
});
