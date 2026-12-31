// Du devis au contrat, à l'e-mail et à la facturation : une seule proposition commerciale, mêmes montants, mêmes conditions.
// Et le formulaire public « Être recontacté », envoyé aussi par un visiteur déjà connecté.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installerFausseBase } from './fixtures/fausse-base.js';

test.use({ locale: 'fr-FR' });
// Tarifs INVENTÉS (le dépôt est public) : seule la grille de prix.html est réelle.
const BAREME = { id: 'bareme', data: { refVeh: 65, minMensuel: 590, r1: 65, r2: 60, r3: 54, surDevisMin: 80, mes: 400, tauxHoraire: 40, appMin: 333, appVeh: 14, misePlace: 777, supplements: [
  { key: 'deplacement', label: 'Déplacement', prix: 120, unite: 'intervention' }, { key: 'audit', label: 'Audit de flotte', prix: 700, unite: 'forfait' }, { key: 'reprise', label: 'Reprise de données', prix: 40, unite: 'heure' }] } };
const PROPRIETAIRE = readFileSync('assets/js/app.js', 'utf8').match(/JIS_OWNERS = \['([^']+)'/)[1];
let erreurs, propositions, lectureOk;
test.beforeEach(async ({ page, context }) => {
  erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); propositions = { autre: { mensuel: 100, soc: 'Autre' } }; lectureOk = true;
  await installerFausseBase(context, { active: 'PXP', local: { fp_email: PROPRIETAIRE }, utilisateur: { id: 'uid-test', email: PROPRIETAIRE }, tables: { app_settings: [{ id: 'CLIENT-A', data: {} }, BAREME] } });
  await context.route('**/rest/v1/jis_private_settings*', async (r) => {
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, m = r.request().method();
    if (m === 'OPTIONS') return r.fulfill({ headers: h });
    await new Promise((z) => setTimeout(z, 150));   // un vrai réseau : quitter la page tout de suite interrompait l'enregistrement
    if (m === 'POST') { propositions = r.request().postDataJSON().data; return r.fulfill({ status: 201, headers: h, body: '' }).catch(() => {}); }
    return r.fulfill({ status: lectureOk ? 200 : 500, headers: h, contentType: 'application/json', body: JSON.stringify([{ data: propositions }]) }).catch(() => {});
  });
});
test.afterEach(() => expect(erreurs, 'erreurs JavaScript').toEqual([]));

const net = (s) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const lu = async (page, sel) => net(await page.locator(sel).innerText());
async function devis(page, o = {}) {
  await page.goto('/devis.html'); await page.waitForFunction(() => window.PP_BAREME && PP_BAREME.etat() !== 'chargement');
  if (o.logiciel) await page.click('[data-formule="logiciel"]');
  const champs = { soc: 'CLIENT-A', num: 'D-1', contact: 'Zoé TEST', ...o.champs }; for (const [k, v] of Object.entries(champs)) await page.fill('#f-' + k, String(v));
  if (o.offert) await page.check('#f-mes-offert');
  for (const [k, q] of Object.entries(o.options || {})) { await page.check(`.opt-chk[data-key="${k}"]`); if (q > 1) await page.fill(`.opt-qty[data-key="${k}"]`, String(q)); }
  return lu(page, '#o-ttc');
}
const versContrat = async (page) => { await page.click('#btn-contrat'); await page.waitForURL('**/contrat.html'); return [await lu(page, '#o-prix'), await lu(page, '#o-particulieres'), await lu(page, '#from-devis')]; };
const versMail = async (page) => { await page.click('#btn-mail'); await page.waitForURL('**/onboarding.html*'); await expect(page.locator('#mail-subject')).toHaveValue(/Parc Pilot/); return net(await page.locator('#mail-body').inputValue()); };

for (const [nom, o, total, attendus, absents] of [
  ['remise 10 % et option', { champs: { remise: 10 }, options: { deplacement: 1 } }, '8 904', ['780 €', '400 €', '120 €', '10 %', '9 760 €', '976 €', '9 360 €'], []],
  ['remise 15 % et option', { champs: { remise: 15 }, options: { audit: 1 } }, '8 996', ['780 €', '400 €', '700 €', '15 %', '1 464 €'], []],
  ['ni remise ni option', {}, '9 760', ['780 €', '400 €'], ['emise', 'onctuelle']],
  ['plusieurs options, sans remise', { options: { deplacement: 3, reprise: 2 } }, '10 200', ['3 × 120 €', '360 €', '2 × 40 €', '80 €'], ['emise']],
  ['mise en service offerte et remise', { champs: { remise: 10 }, offert: true }, '8 424', ['936 €', 'fferte'], ['400 €']],
  ['logiciel seul, montant à centimes', { logiciel: true, champs: { veh: 30, 'mes-montant': 1200.5, remise: 10 } }, '5 616,45', ['420 €', '1 200,50 €', '624,05 €'], []],
]) test('Devis, contrat, e-mail : ' + nom, async ({ page }) => {
  expect(await devis(page, o)).toContain(total + (/,/.test(total) ? ' €' : ',00 €'));
  const [prix, annexe, bandeau] = await versContrat(page);
  for (const texte of [prix, annexe]) expect(texte).toContain(total + ' €');
  expect(bandeau).toContain('Conditions reprises du devis n° D-1'); expect(annexe).toContain('Devis n° D-1'); expect(prix).toMatch(/Ensuite, la redevance/);
  await devis(page, o); const mail = await versMail(page);
  expect(mail).toContain(total + ' €');
  for (const a of attendus) { expect(prix + annexe, 'contrat').toContain(a); expect(mail, 'e-mail').toContain(a); }
  for (const a of absents) { expect(prix, 'contrat').not.toContain(a); expect(mail, 'e-mail').not.toContain(a); }
  await expect(page.locator('#mail-missing')).toContainText('Toutes les variables sont renseignées');
});

test('E-mail seul : la remise et l\'option y sont', async ({ page }) => {
  await devis(page, { champs: { remise: 10 }, options: { deplacement: 1 } }); expect(await versMail(page)).toContain('8 904 €');
});
test('Contrat : clauses cohérentes, écart avec le devis signalé, actualisation, puis contrat seul sans reste du devis', async ({ page }) => {
  await devis(page, { champs: { remise: 10 }, options: { deplacement: 1 } }); await versContrat(page);
  await expect(page.locator('#doc')).toContainText('non comprise dans le forfait et non listée à l\'Annexe 1');
  await page.reload(); expect(await lu(page, '#o-prix')).toContain('8 904 €');
  await page.fill('#f-remise', '5'); expect(await lu(page, '#from-devis')).toMatch(/ne correspond plus au devis n° D-1.*remise/); expect(await lu(page, '#o-prix')).toContain('9 392 €'); expect(await lu(page, '#o-particulieres')).not.toContain('Devis de référence');
  await page.fill('#f-remise', '10'); await page.fill('#f-soc', 'CLIENT-B'); expect(await lu(page, '#from-devis')).toContain('société');
  await page.emulateMedia({ media: 'print' }); await expect(page.locator('#from-devis')).toBeHidden(); await expect(page.locator('#o-particulieres')).toContainText('Total de la première année'); await page.emulateMedia({ media: 'screen' });
  await page.goto('/contrat.html?neuf'); await expect(page.locator('#from-devis')).toBeHidden();
  const seul = await lu(page, '#o-prix') + await lu(page, '#o-particulieres'); expect(seul).toContain('780 €'); expect(seul).not.toMatch(/emise|première année|D-1|120 €/);
  await page.fill('#f-remise', '10'); expect(await lu(page, '#o-prix')).toContain('8 784 €');
});
test('Contrat : ancien devis sans remise ni prestations → rien n\'est promis', async ({ page }) => {
  await page.goto('/contrat.html'); await page.evaluate(() => sessionStorage.setItem('pp_devis_to_contrat', JSON.stringify({ soc: 'CLIENT-A', veh: '12', mensuel: 780, mes: 400, duree: 12, formule: 'delegue' })));
  await page.goto('/contrat.html?neuf'); expect(await lu(page, '#from-devis')).toContain('vérifie la remise'); expect(await lu(page, '#o-prix')).not.toContain('première année');
});
test('Flotte sur devis : jamais « 0 € / mois »', async ({ page }) => {
  await devis(page, { champs: { veh: 90, remise: 10 } }); const mail = await versMail(page);
  expect(mail).toContain('tarif sur devis'); expect(mail).not.toMatch(/(^|\D)0 € \/ mois/); expect(mail).toContain('− 40 €');
  await devis(page, { champs: { veh: 90, remise: 10 } }); const [prix] = await versContrat(page); expect(prix).toContain('établie après analyse'); expect(prix).toContain('40 €'); expect(prix).not.toContain('total de la');
});
test('E-mail personnalisé qui oublie la remise : signalé', async ({ page }) => {
  await devis(page, { champs: { remise: 10 } }); await versMail(page);
  await page.fill('#mail-body', 'Bonjour, 780 € / mois.'); await expect(page.locator('#mail-missing')).toContainText('ne reprend pas toutes les conditions'); expect(await lu(page, '#mail-missing')).toContain('976 €');
});
test('Devis : saisie impossible signalée, calcul inchangé', async ({ page }) => {
  await devis(page); const box = page.locator('#f-saisie'); await expect(box).toBeHidden();
  await page.fill('#f-veh', '0'); await expect(box).toContainText('Nombre de véhicules'); await page.fill('#f-veh', '12'); await page.fill('#f-remise', '150'); await expect(box).toContainText('100 %'); await page.fill('#f-remise', '0');
  await page.check('.opt-chk[data-key="reprise"]'); await page.fill('.opt-qty[data-key="reprise"]', '-2'); await expect(box).toContainText('Quantité'); expect(await lu(page, '#o-ttc')).toBe('9 800,00 €');
  await page.fill('.opt-qty[data-key="reprise"]', '2'); await expect(box).toBeHidden();
});
test('Facturation : la proposition est enregistrée avant de quitter le devis, les autres sont gardées, lecture ratée = rien d\'écrasé', async ({ page }) => {
  await devis(page, { champs: { remise: 10 }, options: { deplacement: 1 } }); await versContrat(page);
  expect(propositions.autre).toEqual({ mensuel: 100, soc: 'Autre' }); expect(propositions.clienta).toMatchObject({ mensuel: 780, remise: 976, ponctuel: 120, mes: 400, total: 8904 });
  lectureOk = false; const avant = JSON.stringify(propositions); await devis(page, { champs: { soc: 'CLIENT-C' } }); await versContrat(page); expect(JSON.stringify(propositions)).toBe(avant);
});
test('Facturation : rappel de la 1re année à côté du mensuel proposé', async ({ context, page }) => {
  await installerFausseBase(context, { active: 'PXP', local: { fp_email: PROPRIETAIRE }, utilisateur: { id: 'uid-test', email: PROPRIETAIRE },
    tables: { app_settings: ['PXP', 'CLIENT-A', 'CLIENT-D'].map((n) => ({ id: n, data: { societe: { nom: n } } })), jis_private_settings: [{ id: 'devis_amounts', data: { clienta: { mensuel: 780, date: new Date().toISOString().slice(0, 10), mes: 400, ponctuel: 120, remise: 976, total: 8904 }, clientd: { mensuel: 590, date: '2026-01-01' } } }] } });
  await page.goto('/pages/facturation.html'); await expect(page.locator('.fa-devis')).toHaveCount(1); expect(await lu(page, '.fa-devis')).toMatch(/total 1re année 8 904 € = 780 € × 12 .*400 €.*120 €.*976 €/);
  await expect(page.locator('.fa-sugg').first()).toContainText('780');
});

// ----- Formulaire public : vraie bibliothèque, réponses de la base imitées (dépôt réservé aux visiteurs) -----
for (const [pagePublique, p, ouvrir] of [['/index.html', 'pp', '.js-prospect[data-sujet="Contact"]:visible'], ['/login.html', 'p', '#show-prospect']]) {
  // (login.html renvoie au tableau de bord un navigateur déjà connecté : le cas n'y existe pas)
  for (const cas of p === 'pp' ? ['visiteur', 'déjà connecté'] : ['visiteur']) test(`Être recontacté, ${pagePublique}, ${cas}`, async ({ browser, baseURL }) => {
    const connecte = cas !== 'visiteur', ctx = await browser.newContext({ baseURL, serviceWorkers: 'block', viewport: { width: 1280, height: 600 } }), page = await ctx.newPage(), recus = []; let forcer = null;
    if (connecte) await ctx.addInitScript(() => localStorage.setItem('sb-tzjuptlzoywjeigmyfuj-auth-token', JSON.stringify({ access_token: 'jeton-du-compte', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1', email: 'essai@exemple.test' } })));
    await ctx.route((u) => !/^127\.0\.0\.1$/.test(u.hostname), async (r) => {
      const q = r.request(), h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }; if (!/rest\/v1\/prospects/.test(q.url())) return r.abort();
      if (q.method() === 'OPTIONS') return r.fulfill({ headers: h });
      const refus = forcer || (/jeton-du-compte/.test(q.headers().authorization || '') ? { code: '42501', message: 'new row violates row-level security policy for table "prospects"' } : null);
      if (refus) return r.fulfill({ status: 403, headers: h, contentType: 'application/json', body: JSON.stringify(refus) });
      recus.push(q.postDataJSON()); return r.fulfill({ status: 201, headers: h, body: '' });
    });
    const ok = page.locator(p === 'pp' ? '#pp-ok' : '#prospect-ok'), err = page.locator(p === 'pp' ? '#pp-err' : '#prospect-err'), envoyer = page.locator(`#${p}-send`);
    const remplir = async () => { for (const [k, v] of Object.entries({ prenom: 'Zoé', nom: 'TEST', email: 'zoe@exemple.test', message: 'Essai' })) await page.fill(`#${p}-${k}`, v); };
    await page.goto(pagePublique); await page.locator(ouvrir).first().click(); await expect(page.locator(p === 'pp' ? '#pp-nom' : '#p-prenom')).toBeFocused(); await remplir();
    await envoyer.click(); await expect(ok).toBeInViewport(); expect(recus).toHaveLength(1); expect(recus[0]).toMatchObject({ nom: 'Zoé TEST', email: 'zoe@exemple.test' });
    await remplir(); await page.evaluate((id) => { document.getElementById(id).value = 'rempli tout seul'; }, p + '-hp');       // remplissage automatique du navigateur
    await envoyer.click(); await expect(err).toContainText('pas encore partie'); await expect(err).toBeInViewport(); await expect(ok).toBeHidden(); expect(recus).toHaveLength(1);
    await envoyer.click(); await expect(ok).toBeInViewport(); expect(recus).toHaveLength(2);
    await remplir(); forcer = { code: '42501', message: 'new row violates row-level security policy for table "prospects"' };
    await envoyer.click(); await expect(err).toContainText('n\'est pas partie'); await expect(err).not.toContainText(/row|policy|table/); await expect(page.locator(`#${p}-nom`)).toHaveValue('TEST');   // la saisie reste
    forcer = { code: '23514', message: 'Trop de demandes récentes depuis cette adresse, merci de réessayer un peu plus tard.' }; await envoyer.click(); await expect(err).toContainText('Trop de demandes');
    if (connecte) expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sb-tzjuptlzoywjeigmyfuj-auth-token')).access_token)).toBe('jeton-du-compte');   // toujours connecté
    await ctx.close();
  });
}
