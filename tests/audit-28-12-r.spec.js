// AUDIT DU 28/12, point 16 — créer un emprunt ou démarrer une réservation AVERTIT si le véhicule est réservé ou emprunté par quelqu'un d'autre (jamais bloquant).
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-R', deux = (n) => String(n).padStart(2, '0');
const jour = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + deux(d.getMonth() + 1) + '-' + deux(d.getDate()); };
const fr = (n) => jour(n).split('-').reverse().join('/');
const V = (n) => ({ id: 'V-' + n, immat: 'ZZ-80' + n + '-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 1000, groupes: ['non-classe'], societe: S });
const R = (o) => ({ id: 'R1', vehicule: 'ZZ-801-ZZ', personne: 'Alpha TEST', debut: jour(-1), heureDebut: '09:00', fin: jour(2), heureFin: '12:00', note: '', ...o });
const E = (o) => ({ id: 'E1', societe: S, vehicule: 'ZZ801ZZ', emprunteur: 'Beta TEST', dateEmprunt: jour(-3), heureEmprunt: '10:00', dateRetour: null, heureRetour: '', renduPar: '', ...o });
const installer = (context, { resas = [], ...tables } = {}, o = {}) => installerFausseBase(context, { profil: compte(S, 'admin'), tables: { app_settings: [{ id: S, data: { societe: { nom: S }, reservations: resas } }], vehicules: [V(1), V(2)], emprunts: [], reservations: [], ...tables }, ...o });
const ouvrir = async (page) => { await page.goto('/pages/emprunts.html'); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); await page.waitForTimeout(300); };
const saisir = async (page, o = {}) => { await page.click('#btn-new'); for (const [k, v] of Object.entries({ vehicule: 'zz801zz', emprunteur: 'Gamma TEST', ...o })) await page.fill('#f-' + k, v); };
const envoyer = (page) => page.click('#form-new [type="submit"]');
const question = (page) => page.locator('.fp-dlg-backdrop'), bouton = (page, name) => question(page).getByRole('button', { name, exact: true }).click();
const emprunts = (base) => base.table('emprunts').map((e) => e.emprunteur);
const resas = (base) => (base.reglages(S).reservations || []).map((r) => r.id);
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

for (const [nom, profil] of [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S)]]) {
  test('nouvel emprunt d\'un véhicule réservé : averti (qui, quand), Annuler ne crée rien, « Créer quand même » crée (' + nom + ')', async ({ page, context }) => {
    const base = await installer(context, { resas: [R()] }, { profil, active: S }); await ouvrir(page); await saisir(page); await envoyer(page);
    await expect(question(page)).toContainText('Réservé par Alpha TEST du ' + fr(-1) + ' à 09:00 au ' + fr(2) + ' à 12:00.');
    await bouton(page, 'Annuler'); await expect(question(page)).toHaveCount(0); await expect(page.locator('#modal-new')).toHaveClass(/open/); expect(emprunts(base)).toEqual([]);
    await envoyer(page); await bouton(page, 'Créer quand même'); await expect.poll(() => emprunts(base)).toEqual(['Gamma TEST']); expect(resas(base)).toEqual(['R1']);
  });
}
test('admin d\'une société vide : aucun avertissement, l\'emprunt est créé', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [], app_settings: [{ id: S, data: { societe: { nom: S } } }] }); await ouvrir(page);
  await saisir(page, { vehicule: 'ZZ-809-ZZ' }); await envoyer(page); await expect.poll(() => emprunts(base)).toEqual(['Gamma TEST']); await expect(question(page)).toHaveCount(0);
});
test('réservation faite entre-temps sur un autre poste : vue au moment de créer', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); await saisir(page); base.ailleurs(S, (d) => { d.reservations = [R({ personne: 'Epsilon TEST' })]; });
  await envoyer(page); await expect(question(page)).toContainText('Réservé par Epsilon TEST'); await bouton(page, 'Annuler'); expect(emprunts(base)).toEqual([]);
});
test('plusieurs conflits : une seule question ; la prochaine réservation seulement si elle commence dans les 7 jours', async ({ page, context }) => {
  const a = (id, personne, n, o) => R({ id, personne, debut: jour(n), fin: jour(n), ...o });
  const base = await installer(context, { emprunts: [E()], resas: [a('R3', 'Zeta TEST', 6), a('R2', 'Delta TEST', 4), a('R4', 'Loin TEST', 8, { vehicule: 'ZZ-802-ZZ' })] }); await ouvrir(page);
  await saisir(page); await envoyer(page); const q = question(page); await expect(q).toHaveCount(1);
  await expect(q).toContainText('Emprunté par Beta TEST depuis le ' + fr(-3)); await expect(q).toContainText('Réservé par Delta TEST'); await expect(q).not.toContainText('Zeta');
  await bouton(page, 'Créer quand même'); await expect.poll(() => emprunts(base)).toHaveLength(2); await expect(q).toHaveCount(0);
  await saisir(page, { vehicule: 'ZZ-802-ZZ' }); await envoyer(page); await expect.poll(() => emprunts(base)).toHaveLength(3); await expect(q).toHaveCount(0);   // réservé dans 8 jours : rien à dire
});
test('même personne, même jour, pas encore rendu : une seule question, pas une seconde pour le doublon', async ({ page, context }) => {
  const base = await installer(context, { emprunts: [E({ emprunteur: 'Gamma TEST', dateEmprunt: jour(0), heureEmprunt: '00:00' })] }); await ouvrir(page);
  await saisir(page); await envoyer(page); await bouton(page, 'Créer quand même'); await expect.poll(() => emprunts(base)).toHaveLength(2); await expect(question(page)).toHaveCount(0);
});
test('réservé par l\'emprunteur lui-même (accents et majuscules différents) : aucun avertissement', async ({ page, context }) => {
  const base = await installer(context, { resas: [R({ personne: 'GÀMMA  test' })] }); await ouvrir(page);
  await saisir(page); await envoyer(page); await expect.poll(() => emprunts(base)).toEqual(['Gamma TEST']); await expect(question(page)).toHaveCount(0);
});
test('emprunt saisi après coup : seul compte qui avait le véhicule ce jour-là, pas ce qui s\'est terminé depuis', async ({ page, context }) => {
  const rendu = (id, n, m, emprunteur) => E({ id, emprunteur, dateEmprunt: jour(n), dateRetour: jour(m), heureRetour: '18:00' });
  const base = await installer(context, { emprunts: [rendu('E1', -30, -28, 'Beta TEST'), rendu('E2', -10, -8, 'Delta TEST')] }); await ouvrir(page);
  await saisir(page, { date: jour(-20), heure: '09:00' }); await envoyer(page); await expect.poll(() => emprunts(base)).toHaveLength(3); await expect(question(page)).toHaveCount(0);
  await saisir(page, { vehicule: 'ZZ-801-ZZ', emprunteur: 'Eta TEST', date: jour(-29), heure: '09:00' }); await envoyer(page);
  await expect(question(page)).toContainText('Emprunté par Beta TEST du ' + fr(-30)); await expect(question(page)).not.toContainText('Delta'); await expect(question(page)).toContainText('enregistre son retour'); await bouton(page, 'Annuler');
});
test('base injoignable : on peut continuer, en sachant que rien n\'a été vérifié', async ({ page, context }) => {
  const base = await installer(context, { resas: [R({ vehicule: 'ZZ-802-ZZ' })] }); await ouvrir(page); base.panne(true);
  await saisir(page); await envoyer(page); await expect(question(page)).toContainText('n\'a pas répondu', { timeout: 15000 }); await bouton(page, 'Créer quand même'); await expect(page.locator('#modal-new')).not.toHaveClass(/open/);
  await page.click('[data-start="R1"]'); await expect(question(page)).toContainText('n\'a pas répondu', { timeout: 15000 }); await bouton(page, 'Démarrer quand même');
  base.panne(false); await page.evaluate(() => FP.persist.flush()); await expect.poll(() => emprunts(base).sort(), { timeout: 15000 }).toEqual(['Alpha TEST', 'Gamma TEST']);
});
test('double clic : un seul emprunt', async ({ page, context }) => {
  const base = await installer(context, { resas: [R({ vehicule: 'ZZ-802-ZZ' })] }); await ouvrir(page); await saisir(page);
  await page.evaluate(() => { const b = document.querySelector('#form-new [type="submit"]'); b.click(); b.click(); }); await expect.poll(() => emprunts(base)).toEqual(['Gamma TEST']); await expect(page.locator('#modal-new')).not.toHaveClass(/open/);
  await page.evaluate(() => { const b = document.querySelector('[data-start="R1"]'); b.click(); b.click(); }); await expect.poll(() => resas(base)).toEqual([]);
  await page.waitForTimeout(400); expect(emprunts(base).sort()).toEqual(['Alpha TEST', 'Gamma TEST']); await expect(question(page)).toHaveCount(0);
});
test('démarrer : averti pour les autres jusqu\'à la fin prévue, jamais pour sa propre réservation', async ({ page, context }) => {
  const base = await installer(context, { resas: [R(), R({ id: 'R2', personne: 'Delta TEST', debut: jour(2), fin: jour(4), heureDebut: '08:00' }), R({ id: 'R3', personne: 'Zeta TEST', debut: jour(3), fin: jour(3) }), R({ id: 'R4', vehicule: 'ZZ-802-ZZ' })] }); await ouvrir(page);
  await page.click('[data-start="R1"]'); const q = question(page); await expect(q).toContainText('Réservé par Delta TEST'); await expect(q).not.toContainText('Alpha'); await expect(q).not.toContainText('Zeta');
  await bouton(page, 'Annuler'); await expect(q).toHaveCount(0); expect(emprunts(base)).toEqual([]); expect(resas(base)).toHaveLength(4);
  await page.click('[data-start="R1"]'); await bouton(page, 'Démarrer quand même'); await expect.poll(() => resas(base)).toEqual(['R2', 'R3', 'R4']);
  await page.click('[data-start="R4"]'); await expect.poll(() => resas(base)).toEqual(['R2', 'R3']); await expect(q).toHaveCount(0); expect(base.table('emprunts').map((e) => [e.emprunteur, e.dateEmprunt || e.date_emprunt])).toEqual([['Alpha TEST', jour(0)], ['Alpha TEST', jour(0)]]);
});
test('démarrer une réservation déjà démarrée sur un autre poste : dit, et aucun second emprunt', async ({ page, context }) => {
  const base = await installer(context, { resas: [R()] }); await ouvrir(page); base.ailleurs(S, (d) => { d.reservations = []; });
  await page.click('[data-start="R1"]'); await expect(page.getByText(/déjà été démarrée ou supprimée/).first()).toBeVisible(); await page.waitForTimeout(300); expect(emprunts(base)).toEqual([]);
  await expect(page.locator('[data-start="R1"]')).toHaveCount(0);
});
test('démarrer : la réservation est démarrée ailleurs pendant que la question est ouverte : aucun second emprunt', async ({ page, context }) => {
  const base = await installer(context, { emprunts: [E()], resas: [R()] }); await ouvrir(page); await page.click('[data-start="R1"]'); await expect(question(page)).toBeVisible();
  base.ailleurs(S, (d) => { d.reservations = []; }); await bouton(page, 'Démarrer quand même');
  await expect(page.getByText(/déjà été démarrée ou supprimée/).first()).toBeVisible(); await page.waitForTimeout(300); expect(emprunts(base)).toEqual(['Beta TEST']);
});
test('téléphone 390 px : la question tient à l\'écran, le nom est échappé', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await installer(context, { emprunts: [E()], resas: [R({ personne: 'Alpha-Maximilien DE LA TESTERIE-LONGUEVILLE <b>x</b>' })] }); await ouvrir(page);
  await saisir(page); await envoyer(page); await expect(question(page)).toContainText('<b>x</b>'); if (process.env.CAPTURE) { await page.waitForTimeout(300); await page.screenshot({ path: process.env.CAPTURE }); }
  expect(await page.evaluate(() => { const c = document.querySelector('.fp-dlg-card'), r = c.getBoundingClientRect(); return document.documentElement.scrollWidth <= innerWidth && c.scrollWidth <= c.clientWidth && r.bottom <= innerHeight; })).toBe(true);
});
