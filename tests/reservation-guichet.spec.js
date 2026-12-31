// DEUX RÉSERVATIONS AU MÊME INSTANT : la base tranche, une seule passe. Vraies pages et vrai code de la fonction publique, fausse base, aucun envoi réel.
process.env.TZ = 'UTC';   // la fonction publique tourne en UTC
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base';
import { demarrerReservation, arreterReservation } from './fixtures/reservation-serveur';

const S = 'SOC-G', LENT = { emprunts: 700, '*': 15 };   // LENT : les deux postes finissent de vérifier avant que l'un d'eux n'enregistre
test.use({ timezoneId: 'Europe/Paris' });
const R = (o) => ({ id: 'R1', vehicule: 'ZZ-901-ZZ', personne: 'Alpha TEST', debut: '2027-03-05', heureDebut: '09:00', fin: '2027-03-05', heureFin: '12:00', note: '', ...o });
const D = (id, o) => ({ id, societe: S, vehicule_id: 'V-1', immat: 'ZZ-901-ZZ', demandeur_nom: 'Delta TEST', demandeur_email: '', demandeur_tel: '0600000000', motif: 'visite', debut: '2027-03-05T09:00:00Z', fin: '2027-03-05T10:00:00Z', statut: 'en_attente', source: 'public', deleted_at: null, ...o });
const installer = (context, { resas = [], lignes = [] } = {}, o = {}) => installerFausseBase(context, { profil: compte(S, 'gestionnaire'), active: S, tables: { app_settings: [{ id: S, data: { societe: { nom: S }, reservations: resas } }], vehicules: [{ id: 'V-1', immat: 'ZZ-901-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', societe: S }], emprunts: [], reservations: lignes }, ...o });
const ouvrir = async (page) => { await page.goto('/pages/emprunts.html'); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); await page.waitForTimeout(300); };
const remplir = async (page, o) => { for (const [k, v] of Object.entries(o)) await page.fill('#r-' + k, v); };
const preparer = async (page, o) => { await page.click('#btn-reserve2'); await remplir(page, { vehicule: 'zz901zz', debut: '2027-03-05', 'heure-debut': '10:00', fin: '2027-03-05', 'heure-fin': '11:00', ...o }); };
const envoyer = (page) => page.click('#form-resa [type="submit"]'), conflit = (page) => page.locator('#resa-conflit'), fenetre = (page) => page.locator('#modal-resa');
const resas = (base) => (base.reglages(S).reservations || []).map((r) => r.personne);
const accepter = async (page, id) => { await page.locator('[data-demande-ok="' + id + '"]').dispatchEvent('click'); await page.locator('.fp-dlg-backdrop').last().getByRole('button', { name: /^(OK|Confirmer|Oui|Valider|Accepter)$/ }).click(); };
// Un autre a enregistré juste APRÈS la vérification de cette page, juste AVANT son enregistrement : le cas que la vérification ne peut pas voir.
const doubler = (base, faire) => { const f = base.fonction.bind(base); base.fonction = (uid, page, nom, a) => { if (nom === 'fp_reserver' && faire) { const x = faire; faire = null; x(); } return f(uid, page, nom, a); }; };

for (const [nom, profil] of [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S, 'gestionnaire')]]) {
  test('deux postes réservent en même temps : un seul passe, l\'autre voit qui et quand (' + nom + ')', async ({ page, context, browser }) => {
    const base = await installer(context, {}, { delai: LENT }), c2 = await browser.newContext({ timezoneId: 'Europe/Paris' }); await installerFausseBase(c2, { base, delai: LENT, utilisateur: { id: 'uid-2', email: 'deux@exemple.test' }, profil, active: S }); const p2 = await c2.newPage();
    await Promise.all([ouvrir(page), ouvrir(p2)]); await preparer(page, { personne: 'Gamma TEST' }); await preparer(p2, { personne: 'Kappa TEST' });
    await Promise.all([envoyer(page), envoyer(p2)]);
    await expect.poll(async () => (await fenetre(page).evaluate((m) => m.classList.contains('open'))) + (await fenetre(p2).evaluate((m) => m.classList.contains('open')))).toBe(1);
    const perdant = (await fenetre(page).evaluate((m) => m.classList.contains('open'))) ? page : p2, gagnant = resas(base); expect(gagnant).toHaveLength(1);
    await expect(conflit(perdant)).toContainText('Réservation non enregistrée'); await expect(conflit(perdant)).toContainText('Réservé par ' + gagnant[0] + ' du 05/03/2027 à 10:00 au 05/03/2027 à 11:00.'); await c2.close();
  });
}
test('réservé par un autre entre la vérification et l\'enregistrement : refusé ; créneau qui suit : accepté', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); doubler(base, () => base.ailleurs(S, (d) => { d.reservations = [R()]; }));
  await preparer(page, { personne: 'Gamma TEST' }); await envoyer(page); await expect(conflit(page)).toContainText('Réservé par Alpha TEST'); expect(resas(base)).toEqual(['Alpha TEST']);
  await remplir(page, { 'heure-debut': '12:00', 'heure-fin': '13:00' }); await envoyer(page); await expect(fenetre(page)).not.toHaveClass(/open/); await expect.poll(() => resas(base)).toEqual(['Alpha TEST', 'Gamma TEST']);
  await expect(page.locator('#tbody-resa')).toContainText('Gamma TEST'); await page.reload(); await expect(page.locator('#tbody-resa')).toContainText('Gamma TEST');
});
test('demande en ligne déjà arrivée : le gestionnaire ne passe pas dessus, et la demande apparaît dans sa liste', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); doubler(base, () => base.tables.reservations.push(D('RES-1')));
  await preparer(page, { personne: 'Gamma TEST' }); await envoyer(page); await expect(conflit(page)).toContainText('Demandé en ligne par Delta TEST du 05/03/2027 à 10:00 au 05/03/2027 à 11:00. Accepte ou refuse d\'abord cette demande.');
  expect(resas(base)).toEqual([]); await expect(page.locator('#tbody-demandes')).toContainText('Delta TEST');
});
test('accepter une demande : revérifiée et confirmée d\'un seul coup ; prise entre-temps : refusée et toujours en attente', async ({ page, context }) => {
  const base = await installer(context, { lignes: [D('RES-1'), D('RES-2', { debut: '2027-03-06T09:00:00Z', fin: '2027-03-06T10:00:00Z' })] }); await ouvrir(page); const statut = (id) => base.table('reservations').find((r) => r.id === id).statut;
  doubler(base, () => base.ailleurs(S, (d) => { d.reservations = [R()]; })); await accepter(page, 'RES-1'); await expect(page.locator('.fp-dlg-backdrop').last()).toContainText('Réservé par Alpha TEST'); await page.locator('.fp-dlg-backdrop').last().getByRole('button').last().click(); expect(statut('RES-1')).toBe('en_attente');
  await accepter(page, 'RES-2'); await expect.poll(() => statut('RES-2')).toBe('confirmee'); expect(base.reglages(S).reservations[1]).toMatchObject({ resaId: 'RES-2', personne: 'Delta TEST', debut: '2027-03-06', heureDebut: '10:00', heureFin: '11:00', note: 'Demande en ligne — visite' });
  await expect(page.locator('#tbody-resa')).toContainText('Delta TEST');
});
test('la même demande acceptée sur deux postes : une seule réservation', async ({ page, context, browser }) => {
  const base = await installer(context, { lignes: [D('RES-1')] }, { delai: LENT }), c2 = await browser.newContext({ timezoneId: 'Europe/Paris' }); await installerFausseBase(c2, { base, delai: LENT, utilisateur: { id: 'uid-2', email: 'deux@exemple.test' }, profil: compte(S, 'admin'), active: S }); const p2 = await c2.newPage();
  await Promise.all([ouvrir(page), ouvrir(p2)]); await Promise.all([accepter(page, 'RES-1'), accepter(p2, 'RES-1')]); await expect.poll(() => resas(base)).toEqual(['Delta TEST']); await page.waitForTimeout(500); expect(resas(base)).toEqual(['Delta TEST']); await c2.close();
});
test('réponse perdue après l\'enregistrement : rien de confirmé à l\'écran, et réessayer ne crée pas de double', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); const f = base.fonction.bind(base); let perdre = true;
  base.fonction = (uid, p, nom, a) => { const r = f(uid, p, nom, a); if (nom === 'fp_reserver' && perdre) { perdre = false; return { data: null, error: { message: 'TypeError: Failed to fetch' } }; } return r; };
  await preparer(page, { personne: 'Gamma TEST' }); await envoyer(page); await expect(page.locator('.fp-notify').last()).toContainText('réservation non confirmée'); await expect(fenetre(page)).toHaveClass(/open/);
  await envoyer(page); await expect(fenetre(page)).not.toHaveClass(/open/); expect(resas(base)).toEqual(['Gamma TEST']);
});
test('acceptation dont la réponse s\'est perdue : réessayer la confirme, avec un seul e-mail au demandeur', async ({ page, context }) => {
  const base = await installer(context, { lignes: [D('RES-1', { demandeur_email: 'delta@exemple.test' })] }); await ouvrir(page); const f = base.fonction.bind(base); let perdre = true;
  base.fonction = (uid, p, nom, a) => { const r = f(uid, p, nom, a); if (nom === 'fp_reserver' && perdre) { perdre = false; return { data: null, error: { message: 'TypeError: Failed to fetch' } }; } return r; };
  await page.evaluate(() => { window.__mails = []; FP.sendEmail = async (m) => { window.__mails.push(m.subject); return { ok: true }; }; });
  await accepter(page, 'RES-1'); await expect(page.locator('.fp-dlg-backdrop').last()).toContainText('acceptation non confirmée'); await page.locator('.fp-dlg-backdrop').last().getByRole('button').last().click(); await expect(page.locator('.fp-dlg-backdrop')).toHaveCount(0); expect(await page.evaluate(() => window.__mails)).toEqual([]);
  await accepter(page, 'RES-1'); await expect(page.locator('#tbody-resa')).toContainText('Delta TEST'); expect(resas(base)).toEqual(['Delta TEST']); expect(await page.evaluate(() => window.__mails)).toHaveLength(1);
});
test('demande déjà acceptée sur un autre poste : la refuser ne change rien, aucun e-mail de refus, et la réservation apparaît', async ({ page, context }) => {
  const base = await installer(context, { lignes: [D('RES-1', { demandeur_email: 'delta@exemple.test' }), D('RES-2', { demandeur_nom: 'Libre TEST', debut: '2027-04-05T09:00:00Z', fin: '2027-04-05T10:00:00Z' })] }); await ouvrir(page); await page.evaluate(() => { window.__mails = []; FP.sendEmail = async (m) => { window.__mails.push(m.subject); return { ok: true }; }; });
  base.fonction('uid-test', 'x', 'fp_reserver', { p_societe: S, p_type: 'accepter', p_resa: { id: 'RA', demande: 'RES-1' } }); expect(resas(base)).toEqual(['Delta TEST']);
  const refuser = async (id) => { await page.locator('[data-demande-no="' + id + '"]').dispatchEvent('click'); await page.locator('.fp-dlg-backdrop').last().getByRole('button').last().click(); };
  await refuser('RES-1'); await expect(page.locator('.fp-dlg-backdrop').last()).toContainText('déjà été traitée'); await page.locator('.fp-dlg-backdrop').last().getByRole('button').last().click();
  expect(base.table('reservations')[0].statut).toBe('confirmee'); expect(await page.evaluate(() => window.__mails)).toEqual([]); await expect(page.locator('#tbody-resa')).toContainText('Delta TEST');
  await refuser('RES-2'); await expect.poll(() => base.table('reservations')[1].statut).toBe('refusee');   // en attente : refusée comme avant
});
test('lecture partie juste avant l\'enregistrement : la nouvelle réservation reste à l\'écran', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page);
  await preparer(page, { personne: 'Gamma TEST' });
  await page.evaluate(() => { const g = FP.reservations._guichet; FP.reservations._guichet = async function (...x) { window.__vieux = Date.now() - 5; await new Promise((r) => setTimeout(r, 20)); return g.apply(this, x); }; });
  await envoyer(page); await expect(fenetre(page)).not.toHaveClass(/open/);
  expect(await page.evaluate(() => FP.persist.aRejouer(window.__vieux).reduce((s, it) => FP._fusion.rejouer(s, it), { reservations: [] }).reservations.map((r) => r.personne))).toEqual(['Gamma TEST']); expect(resas(base)).toEqual(['Gamma TEST']);
});
test('base muette : ni réservation ni acceptation', async ({ page, context }) => {
  const base = await installer(context, { lignes: [D('RES-1')] }); await ouvrir(page); base.panne(true);
  await preparer(page, { personne: 'Gamma TEST', debut: '2027-03-09', fin: '2027-03-09' }); await envoyer(page); await expect(page.locator('.fp-notify').last()).toContainText('Réessaie dans un instant'); await expect(fenetre(page)).toHaveClass(/open/); await page.keyboard.press('Escape');
  await accepter(page, 'RES-1'); await expect(page.locator('.fp-dlg-backdrop').last()).toContainText('La base n\'a pas répondu'); base.panne(false); await page.waitForTimeout(1500); expect(resas(base)).toEqual([]); expect(base.table('reservations')[0].statut).toBe('en_attente');
});
test('migration pas encore passée : réserver, modifier et accepter marchent comme avant', async ({ page, context }) => {
  const base = await installer(context, { lignes: [D('RES-1')] }); base.sansGuichet = true; await ouvrir(page);
  await preparer(page, { personne: 'Gamma TEST', debut: '2027-03-09', fin: '2027-03-09' }); await envoyer(page); await expect.poll(() => resas(base)).toEqual(['Gamma TEST']);
  await page.click('#tbody-resa [data-resa-edit]'); await remplir(page, { personne: 'Gamma-Bis TEST' }); await envoyer(page); await expect.poll(() => resas(base)).toEqual(['Gamma-Bis TEST']);
  await accepter(page, 'RES-1'); await expect.poll(() => resas(base)).toEqual(['Gamma-Bis TEST', 'Delta TEST']);
});
test('réservations qui se chevauchaient déjà : signalées, intactes ; raccourcir oui, allonger non', async ({ page, context }) => {
  const base = await installer(context, { resas: [R(), R({ id: 'R2', personne: 'Beta TEST', heureDebut: '10:00', heureFin: '14:00' }), R({ id: 'R3', personne: 'Seul TEST', debut: '2027-03-20', fin: '2027-03-20' })] }), avant = JSON.stringify(base.reglages(S).reservations); await ouvrir(page);
  await expect(page.locator('[data-chevauche]')).toHaveCount(2); await expect(page.locator('[data-resa-id="R1"] [data-chevauche]')).toHaveText('Chevauche une autre réservation'); expect(JSON.stringify(base.reglages(S).reservations)).toBe(avant);
  await page.click('[data-resa-edit="R2"]'); await remplir(page, { 'heure-debut': '09:30' }); await envoyer(page); await expect(conflit(page)).toContainText('Réservé par Alpha TEST'); expect(JSON.stringify(base.reglages(S).reservations)).toBe(avant);
  await remplir(page, { 'heure-debut': '12:00' }); await envoyer(page); await expect(fenetre(page)).not.toHaveClass(/open/); await expect(page.locator('[data-chevauche]')).toHaveCount(0); expect(base.reglages(S).reservations[1].heureDebut).toBe('12:00');
});

test.describe('lien public', () => {
  test.afterEach(arreterReservation); const J = ['2027-07-05T08:00:00Z', '2027-07-05T10:00:00Z'];
  test('deux demandes au même instant : une seule enregistrée, l\'autre voit « vient d\'être pris », sans aucun nom', async ({}, info) => {
    const { R: X, demander } = await demarrerReservation(info, { societe: S }), L = await Promise.all([demander(...J, { nom: 'Un TEST' }), demander(...J, { nom: 'Deux TEST' })]);
    expect(L.map((r) => r.statut).sort()).toEqual([200, 409]); expect(X.db.reservations).toHaveLength(1); const non = L.find((r) => r.statut === 409); expect(non.error).toContain('vient d\'être pris'); expect(JSON.stringify(non)).not.toContain('TEST');
    expect(X.push).toHaveLength(1); expect((await demander('2027-07-05T10:00:00Z', '2027-07-05T11:00:00Z')).statut).toBe(200);   // le créneau qui suit
  });
  test('gestionnaire passé entre la vérification et l\'enregistrement : demande refusée', async ({}, info) => {
    const { R: X, demander } = await demarrerReservation(info, { societe: S }), vrai = X.rpc; X.rpc = (n, a) => { X.db.app_settings[0].data.reservations = [{ id: 'R1', vehicule: 'zz101zz', personne: 'Alpha TEST', debut: '2027-07-05', heureDebut: '11:00', fin: '2027-07-05', heureFin: '15:00' }]; return vrai(n, a); };
    expect((await demander(...J)).statut).toBe(409); expect(X.db.reservations).toHaveLength(0); expect(X.mails).toHaveLength(0);
  });
  test('base muette : rien d\'enregistré, message clair ; migration pas encore passée : comme avant', async ({}, info) => {
    const { R: X, demander } = await demarrerReservation(info, { societe: S });
    for (const panne of ['fp_reserver', 'reservations', 'emprunts', 'vehicules']) { X.panne = panne; const r = await demander(...J); expect([panne, r.statut, r.error]).toEqual([panne, 503, 'Échec de l\'enregistrement. Réessayez.']); }
    expect(X.db.reservations).toHaveLength(0); expect(X.mails).toHaveLength(0); X.panne = null; X.sansGuichet = true; expect([(await demander(...J)).statut, (await demander(...J)).statut, X.db.reservations.length]).toEqual([200, 409, 1]);
  });
});
