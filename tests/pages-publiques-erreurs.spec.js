// PAGES OUVERTES AUX VISITEURS (signature, offre d'achat, réservation) : quand quelque chose manque ou échoue, le visiteur le VOIT. Téléphone 390 px, réponses simulées.
import { test, expect } from '@playwright/test';

test.use({ locale: 'fr-FR', viewport: { width: 390, height: 844 } });
let reponse, envois;
test.beforeEach(async ({ page }) => {
  envois = []; reponse = () => ({ error: 'Lien expiré, demandez-en un nouveau.' });
  await page.route((u) => !/^(127\.0\.0\.1|localhost)$/.test(u.hostname), (r) => {
    const q = r.request(), u = q.url(); if (!/functions\/v1\//.test(u)) return r.abort();
    const json = (o) => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(o) });
    if (q.method() === 'OPTIONS') return json({});
    if (q.method() === 'POST') { envois.push(q.postDataJSON()); const x = reponse(); return x === null ? r.abort() : json(x); }
    return json(/edl-sign/.test(u) ? { sens: 'remise', modele: 'Exemple Un', plaque: 'ZZ-101-ZZ', employe: 'Zoé TEST', nom: 'Zoé TEST', date: '01/01/2027', statut: 'en_attente' }
      : /offre-achat/.test(u) ? { societe: 'Société test', modele: 'Exemple Un', plaque: 'ZZ-101-ZZ', prix: 1000 } : { ok: true, societe: 'Société test', total: 1, vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Exemple', modele: 'Un', photos: [] }] });
  });
});
const visible = async (page, texte, sel = '#err') => { await expect(page.locator(sel)).toBeVisible(); await expect(page.locator(sel)).toContainText(texte); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); };

test('signature : oubliée, refusée par le serveur, coupure réseau', async ({ page }) => {
  await page.goto('/signer.html?t=jeton'); await expect(page.locator('#main')).toBeVisible(); await expect(page.locator('#err')).toBeHidden();
  await page.click('#send'); await visible(page, /sign/i); expect(envois).toHaveLength(0);
  const b = await page.locator('#pad').boundingBox(); await page.mouse.move(b.x + 40, b.y + 60); await page.mouse.down(); await page.mouse.move(b.x + 160, b.y + 120, { steps: 6 }); await page.mouse.up();
  await page.click('#send'); await visible(page, 'Lien expiré'); expect(envois[0]).toMatchObject({ action: 'sign', t: 'jeton', nom: 'Zoé TEST' });
  reponse = () => null; await page.click('#send'); await visible(page, /./); reponse = () => ({ ok: true }); await page.click('#send'); await expect(page.locator('#done')).toBeVisible();
});
test('offre d\'achat : champ oublié, refus du serveur', async ({ page }) => {
  await page.goto('/offre-achat.html?t=jeton'); await expect(page.locator('#main')).toBeVisible(); await page.click('#send'); await visible(page, 'Indiquez'); expect(envois).toHaveLength(0);
  await page.evaluate(() => document.querySelectorAll('#main input, #main select').forEach((e) => { e.value = e.type === 'date' ? '1990-01-02' : e.tagName === 'SELECT' ? e.options[e.options.length - 1].value : /email/i.test(e.id) ? 'zoe@exemple.test' : '12'; }));
  await page.click('#send'); await visible(page, 'Lien expiré'); expect(envois).toHaveLength(1); reponse = () => ({ ok: true }); await page.click('#send'); await expect(page.locator('#done')).toBeVisible();
});
test('réservation : dates à l\'envers, véhicule déjà pris', async ({ page }) => {
  await page.goto('/reserver.html?t=jeton'); await page.fill('#d-debut', '2027-05-10'); await page.fill('#d-fin', '2027-05-09'); await page.locator('#step-dates .btn').click(); await visible(page, 'après le départ');
  await page.fill('#d-fin', '2027-05-11'); await page.locator('#step-dates .btn').click(); await expect(page.locator('#err')).toBeHidden(); await page.locator('.veh').click(); await page.click('#btn-send'); await visible(page, 'prénom');
  reponse = () => ({ error: 'Désolé, ce véhicule vient d\'être pris sur ce créneau.' }); await page.fill('#f-prenom', 'Zoé'); await page.fill('#f-nom', 'TEST'); await page.fill('#f-tel', '0600000000'); await page.click('#btn-send'); await visible(page, 'vient d\'être pris');
  reponse = () => ({ ok: true }); await page.click('#btn-send'); await expect(page.locator('#step-done')).toBeVisible();
});
