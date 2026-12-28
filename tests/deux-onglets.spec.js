// DEUX ONGLETS de la même société, vrai navigateur : ce qui attend d'être enregistré dans l'un n'efface pas ce qui attend dans l'autre (12/2026).
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const V = (id, n) => ({ id, immat: 'ZZ-' + n + '-ZZ', marque: 'Fiat', modele: 'Panda', km: 1000, statut: 'actif', groupes: ['non-classe'], societe: 'SOC-A' });
const ouvrir = async (page) => { await page.goto('/pages/aide.html'); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); };

const enAttente = (page) => page.evaluate(() => FP.persist._loadQ().filter((x) => x.table === 'vehicules').length);   // la page enregistre aussi des réglages d'elle-même au démarrage

test('réseau coupé, 40 saisies croisées dans deux onglets : aucune ne se perd, tout part au retour du réseau', async ({ context }) => {
  const base = await installerFausseBase(context, { profil: compte('SOC-A'), tables: { vehicules: [V('V-0', 100)] } });
  const un = await context.newPage(), deux = await context.newPage(); await Promise.all([ouvrir(un), ouvrir(deux)]); base.panne(true);
  const saisir = (page, qui) => page.evaluate(async (q) => { const l = []; for (let i = 0; i < 20; i++) { l.push(FP.persist.insert('vehicules', { id: 'V-' + q + i, immat: 'ZZ-' + (q === 'A' ? 200 : 300) + i + '-ZZ', marque: 'Fiat' })); await new Promise((r) => setTimeout(r, 4)); } await Promise.all(l); }, qui);
  await Promise.all([saisir(un, 'A'), saisir(deux, 'B')]);
  await expect.poll(() => enAttente(un)).toBe(40); await expect.poll(() => enAttente(deux)).toBe(40);
  await deux.close(); base.panne(false); await un.reload(); await ouvrir(un); await un.evaluate(() => FP.persist.flush());
  await expect.poll(() => base.table('vehicules').length, { timeout: 15000 }).toBe(41); await expect.poll(() => un.evaluate(() => FP.persist.pendingCount())).toBe(0);
});

test('un réglage et une fiche enregistrés au même moment dans deux onglets : les deux arrivent en base', async ({ context }) => {
  const base = await installerFausseBase(context, { profil: compte('SOC-A'), tables: { vehicules: [V('V-0', 100)], app_settings: [{ id: 'SOC-A', data: { societe: { nom: 'SOC-A' } } }] } });
  const un = await context.newPage(), deux = await context.newPage(); await Promise.all([ouvrir(un), ouvrir(deux)]);
  for (let i = 1; i <= 8; i++) await Promise.all([un.evaluate((n) => { FP.settings.save({ ['essai' + n]: n }); }, i), deux.evaluate((n) => FP.persist.update('vehicules', 'V-0', { km: 1000 + n }), i)]);
  await expect.poll(() => { const r = base.reglages('SOC-A'); return [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => r['essai' + n] === n).length; }).toBe(8);
  expect(base.table('vehicules')[0].km).toBe(1008); await expect.poll(() => un.evaluate(() => FP.persist.pendingCount())).toBe(0);
});
