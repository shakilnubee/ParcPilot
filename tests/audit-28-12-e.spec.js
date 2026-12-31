// AUDIT DU 28/12, point 9 — un véhicule déjà réservé ou emprunté sur la période ne peut plus être réservé (création, modification, demande en ligne).
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-C'; test.use({ timezoneId: 'Europe/Paris' });   // les gestionnaires sont à Paris
const paris = (j, h) => new Date('2027-03-0' + j + 'T' + String(h).padStart(2, '0') + ':00:00+01:00').toISOString();
const V = (n, o) => ({ id: 'V-' + n, immat: 'ZZ-90' + n + '-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 1000, groupes: ['non-classe'], societe: S, ...o });
const R = (o) => ({ id: 'R1', vehicule: 'ZZ-901-ZZ', personne: 'Alpha TEST', debut: '2027-03-05', heureDebut: '09:00', fin: '2027-03-07', heureFin: '12:00', note: '', ...o });
const D = (id, o) => ({ id, societe: S, vehiculeId: 'V-1', immat: 'ZZ-901-ZZ', demandeurNom: 'Delta TEST', demandeurEmail: '', demandeurTel: '0600000000', motif: '', debut: paris(6, 9), fin: paris(6, 18), statut: 'en_attente', source: 'public', ...o });
const installer = (context, { resas = [], ...tables } = {}, o = {}) => installerFausseBase(context, { profil: compte(S, 'admin'), tables: { app_settings: [{ id: S, data: { societe: { nom: S }, reservations: resas } }], vehicules: [V(1), V(2)], emprunts: [], reservations: [], ...tables }, ...o });
const ouvrir = async (page) => { await page.goto('/pages/emprunts.html'); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); await page.waitForTimeout(300); };
const remplir = async (page, o) => { for (const [k, v] of Object.entries(o)) await page.fill('#r-' + k, v); };
const reserver = async (page, o) => { await page.click('#btn-reserve2'); await remplir(page, { personne: 'Gamma TEST', vehicule: 'zz901zz', ...o }); await page.click('#form-resa [type="submit"]'); };
const resas = (base, s = S) => (base.reglages(s).reservations || []).map((r) => [r.personne, r.vehicule, r.debut, r.fin]);
const bloque = async (page, texte) => { await expect(page.locator('#resa-conflit')).toContainText('Réservation non enregistrée'); await expect(page.locator('#resa-conflit')).toContainText(texte); await expect(page.locator('#modal-resa')).toHaveClass(/open/); };
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

for (const [nom, profil] of [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S)]]) {
  test('réserver un véhicule déjà réservé : refusé, avec le nom et les dates ; créneau libre accepté (' + nom + ')', async ({ page, context }) => {
    const base = await installer(context, { resas: [R()] }, { profil, active: S }); await ouvrir(page);
    await reserver(page, { debut: '2027-03-07', fin: '2027-03-08' });
    await bloque(page, 'Réservé par Alpha TEST du 05/03/2027 à 09:00 au 07/03/2027 à 12:00.'); expect(resas(base)).toHaveLength(1);
    await remplir(page, { 'heure-debut': '12:00' }); await expect(page.locator('#resa-conflit')).toBeHidden();   // rendu à midi, repris à midi
    await page.click('#form-resa [type="submit"]'); await expect(page.locator('#modal-resa')).not.toHaveClass(/open/);
    await expect.poll(() => resas(base)).toEqual([['Alpha TEST', 'ZZ-901-ZZ', '2027-03-05', '2027-03-07'], ['Gamma TEST', 'ZZ-901-ZZ', '2027-03-07', '2027-03-08']]);
  });
}
test('admin d\'une société vide : première réservation enregistrée, la seconde sur le même créneau refusée', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [], app_settings: [{ id: S, data: { societe: { nom: S } } }] }); await ouvrir(page);
  await reserver(page, { vehicule: 'ZZ-909-ZZ', debut: '2027-03-05', fin: '2027-03-05' }); await expect.poll(() => resas(base)).toHaveLength(1);
  await reserver(page, { vehicule: 'zz 909 zz', personne: 'Alpha TEST', debut: '2027-03-05', fin: '2027-03-06' }); await bloque(page, 'Réservé par Gamma TEST le 05/03/2027 (journée entière).'); expect(resas(base)).toHaveLength(1);
});
test('emprunt en cours : bloque et le dit ; rendu : ne bloque plus après son retour', async ({ page, context }) => {
  const E = (o) => ({ id: 'E1', societe: S, vehicule: 'ZZ-901-ZZ', emprunteur: 'Beta TEST', dateEmprunt: '2026-12-20', heureEmprunt: '10:00', dateRetour: null, heureRetour: '', renduPar: '', ...o });
  const base = await installer(context, { emprunts: [E(), E({ id: 'E2', vehicule: 'ZZ-902-ZZ', dateRetour: '2027-03-05', heureRetour: '12:00' })] }); await ouvrir(page);
  await reserver(page, { debut: '2027-03-05', fin: '2027-03-05' }); await bloque(page, 'Emprunté par Beta TEST depuis le 20/12/2026 à 10:00, pas encore rendu : date de retour inconnue.');
  await remplir(page, { vehicule: 'ZZ-902-ZZ', 'heure-debut': '11:00', 'heure-fin': '18:00' }); await page.click('#form-resa [type="submit"]'); await bloque(page, 'du 20/12/2026 à 10:00 au 05/03/2027 à 12:00');
  await remplir(page, { 'heure-debut': '14:00' }); await page.click('#form-resa [type="submit"]'); await expect.poll(() => resas(base)).toEqual([['Gamma TEST', 'ZZ-902-ZZ', '2027-03-05', '2027-03-05']]);
});
test('modifier une réservation : jamais en conflit avec elle-même, refusée si elle déborde sur une autre', async ({ page, context }) => {
  const base = await installer(context, { resas: [R(), R({ id: 'R2', personne: 'Gamma TEST', debut: '2027-03-10', fin: '2027-03-11' })] }); await ouvrir(page);
  await page.click('[data-resa-edit="R2"]'); await expect(page.locator('#resa-conflit')).toBeHidden();
  await remplir(page, { debut: '2027-03-06' }); await page.click('#form-resa [type="submit"]'); await bloque(page, 'Réservé par Alpha TEST'); expect(resas(base)[1][2]).toBe('2027-03-10');
  await remplir(page, { debut: '2027-03-09' }); await page.click('#form-resa [type="submit"]'); await expect.poll(() => resas(base).map((r) => r[2])).toEqual(['2027-03-05', '2027-03-09']);
});
test('réservation faite entre-temps sur un autre poste : vue au moment d\'enregistrer', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); await page.click('#btn-reserve2');
  base.ailleurs(S, (d) => { d.reservations = [R({ personne: 'Epsilon TEST' })]; });
  await remplir(page, { vehicule: 'ZZ-901-ZZ', personne: 'Gamma TEST', debut: '2027-03-06', fin: '2027-03-06' }); await expect(page.locator('#resa-conflit')).toBeHidden();
  await page.click('#form-resa [type="submit"]'); await bloque(page, 'Réservé par Epsilon TEST'); expect(resas(base)).toHaveLength(1);
});
test('base injoignable : réservation refusée, la saisie reste à l\'écran', async ({ page, context }) => {
  const base = await installer(context, { resas: [R()] }); await ouvrir(page); base.panne(true);
  await reserver(page, { debut: '2027-03-06', fin: '2027-03-06' }); await expect(page.locator('#resa-conflit')).toContainText('Réservé par Alpha TEST');
  await remplir(page, { debut: '2027-04-06', fin: '2027-04-06' }); await page.click('#form-resa [type="submit"]'); await expect(page.locator('.fp-notify').last()).toContainText('réservation non confirmée'); await expect(page.locator('#modal-resa')).toHaveClass(/open/); expect(resas(base)).toHaveLength(1);
});
test('demande en ligne : refusée si le véhicule est pris, acceptée sinon ; refusée ou annulée ne bloque pas', async ({ page, context }) => {
  const base = await installer(context, { resas: [R({ fin: '2027-03-06' })], reservations: [D('RES-1', { immat: '' }), D('RES-2', { debut: paris(6, 12) }), D('RES-3', { debut: paris(6, 17), fin: paris(6, 19) }), D('RES-4', { statut: 'refusee' }), D('RES-5', { statut: 'annulee' })] });
  await ouvrir(page); const statut = (id) => base.table('reservations').find((r) => r.id === id).statut;
  const accepter = async (id) => { await page.click('[data-demande-ok="' + id + '"]'); await page.locator('.fp-dlg-backdrop').last().getByRole('button', { name: /^(OK|Confirmer|Oui|Valider|Accepter)$/ }).click(); };
  const refus = async (id, texte) => { await accepter(id); const b = page.locator('.fp-dlg-backdrop').last(); await expect(b).toContainText(texte); await b.getByRole('button').last().click(); await expect(page.locator('.fp-dlg-backdrop')).toHaveCount(0); expect(statut(id)).toBe('en_attente'); };
  await refus('RES-1', 'Réservé par Alpha TEST du 05/03/2027 à 09:00 au 06/03/2027 à 12:00.');
  await accepter('RES-2'); await expect.poll(() => statut('RES-2')).toBe('confirmee'); await expect.poll(() => resas(base)).toHaveLength(2);
  await refus('RES-3', 'Réservé par Delta TEST du 06/03/2027 à 12:00 au 06/03/2027 à 18:00.');
});
test('démarrer une réservation alors que le véhicule est encore dehors : confirmation demandée', async ({ page, context }) => {
  const base = await installer(context, { resas: [R()], emprunts: [{ id: 'E1', societe: S, vehicule: 'ZZ901ZZ', emprunteur: 'Beta TEST', dateEmprunt: '2026-12-20', dateRetour: null }] }); await ouvrir(page);
  await page.click('[data-start="R1"]'); const b = page.locator('.fp-dlg-backdrop').last(); await expect(b).toContainText('Emprunté par Beta TEST depuis le 20/12/2026'); await b.getByRole('button', { name: /Annuler/ }).click();
  await page.waitForTimeout(300); expect(base.table('emprunts')).toHaveLength(1); expect(resas(base)).toHaveLength(1);
});
test('téléphone 390 px : le message tient dans la fenêtre, le nom est échappé', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installer(context, { resas: [R({ personne: 'Alpha-Maximilien DE LA TESTERIE-LONGUEVILLE <b>x</b>' })] }); await ouvrir(page);
  await reserver(page, { debut: '2027-03-06', fin: '2027-03-06' }); await bloque(page, '<b>x</b>');
  expect(await page.evaluate(() => { const m = document.querySelector('#modal-resa .modal'); return document.documentElement.scrollWidth <= innerWidth && m.scrollWidth <= m.clientWidth; })).toBe(true);
});
