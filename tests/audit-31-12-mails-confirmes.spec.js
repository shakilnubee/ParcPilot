// AUDIT DU 31/12 — une démarche n'est notée, et un envoi annoncé, que s'il a eu lieu ; envois en lot et messages en anglais. Aucun e-mail envoyé. Données 100 % inventées.
import { test, expect } from '@playwright/test';
import { installerFausseBase } from './fixtures/fausse-base.js';

const S = 'SOC-Z', URL = 'https://projet.supabase.co/storage/v1/object/public/scans/societes/soc-z/', jour = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const A = (id, prenom, o = {}) => ({ id, societe: S, prenom, immatriculation: 'ZZ-101-ZZ', motif: 'Excès de vitesse', montant: 35.5, numero_avis: '30' + id.slice(1), date: jour(-20), statut: 'à payer', avis_url: URL + 'avis-' + id + '.pdf', ...o });
const C = (key, prenom, nom, email) => ({ key, name: prenom + ' ' + nom, prenom, nom, tel: '', email, societe: S });
const V = (id, immat, chauffeur, o = {}) => ({ id, immat, marque: 'Peugeot', modele: '208', chauffeur, statut: 'actif', km: 50000, societe: S, derniere_revision: '2020-01-05', date_mise_en_circulation: '2019-01-02', ...o });
const REGLAGES = { societe: { nom: 'Transports Zed' }, condLangues: { 'zoe-test': 'en' }, profil: { nom: 'Transports Zed', mailExpediteur: 'contact@zed.test' } };
async function ouvrir(page, context, url, { reglages = {}, amendes = [A('A1', 'Paul ESSAI'), A('A2', 'Zoé TEST')], vehicules = [V('V1', 'ZZ-101-ZZ', 'Zoé TEST')] } = {}) {
  const base = await installerFausseBase(context, { active: S, tables: { app_settings: [{ id: S, data: { ...REGLAGES, ...reglages } }], amendes, vehicules, km_requests: [],
    conducteurs: [C('zoe-test', 'Zoé', 'TEST', 'zoe@exemple.test'), C('paul-essai', 'Paul', 'ESSAI', 'paul@exemple.test'), C('luc-sans', 'Luc', 'SANS', '')] } });
  await page.goto(url); await page.waitForFunction(() => window.FP && FP.depart && FP.msg && FP.baseLue() && !window.__fpChargement, null, { timeout: 20000 });
  await page.evaluate(() => { Object.assign(window, { PARTIS: [], DITS: [], ONGLETS: [], REPONSE: true, PANNE: false }); window.open = (u) => { ONGLETS.push(String(u)); return null; };
    FP.sendEmail = async (m) => { if (PANNE) throw new Error('refusé'); PARTIS.push(JSON.parse(JSON.stringify(m))); }; FP.confirm = async (t) => { DITS.push(String(t)); return REPONSE; }; FP.notifyError = (t) => { DITS.push('ERREUR ' + t); }; FP.alert = (t) => { DITS.push('FIN ' + t); }; FP.hostSocieteLogo = async () => ''; });
  return base;
}
const lisible = (html) => String(html).replace(/<head[\s\S]*?<\/head>/i, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const clic = (page, id) => page.evaluate((i) => document.getElementById(i).click(), id);
const etat = (page, id) => page.evaluate((i) => ({ demarche: FP.amendeDemarcheGet(i), partis: PARTIS.length, dits: DITS.join(' | '), onglets: ONGLETS }), id);
const FRANCAIS = /Bonjour|véhicule|amende|e-mail\b.*(À|envoyée)|état des lieux|révision|joint|vérifier|Remise|restitution|entretien/i;

// ───── Démarche notée seulement si l'envoi a eu lieu ─────
for (const bouton of ['mail-paiement', 'mail-designation']) for (const [cas, prep, attendu] of [
  ['envoi confirmé', {}, true], ['envoi en échec puis abandonné', { PANNE: true, REPONSE: false }, false], ['envoi en échec, brouillon Gmail ouvert', { PANNE: true }, true], ['avis introuvable', { avis: false }, false]]) test(bouton + ', ' + cas + ' : démarche ' + (attendu ? '' : 'non ') + 'notée', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/amendes.html?amende=A1'); await page.evaluate((o) => { Object.assign(window, o); if (o.avis === false) FP.signedScanUrlStrict = async () => null; }, prep); await clic(page, bouton);
  if (cas === 'envoi confirmé') await expect.poll(async () => (await etat(page, 'A1')).partis).toBe(1); else await expect.poll(async () => (await etat(page, 'A1')).dits).toMatch(/ÉCHOUÉ|NON envoyé/);
  await page.waitForTimeout(150); const e = await etat(page, 'A1'); expect(e.demarche).toBe(attendu ? (bouton === 'mail-paiement' ? 'paiement' : 'designation') : ''); expect(e.onglets.some((u) => /mail\.google/.test(u))).toBe(cas.includes('Gmail'));
});
test('sans avis à joindre et envoi annulé : rien n\'est noté, et l\'amende n\'apparaît pas dans les relances', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/amendes.html?amende=A1', { amendes: [A('A1', 'Paul ESSAI', { avis_url: null })] }); await page.evaluate(() => { REPONSE = false; }); await clic(page, 'mail-paiement');
  await expect.poll(async () => (await etat(page, 'A1')).dits).toContain('SANS pièce jointe'); await page.waitForTimeout(150); expect((await etat(page, 'A1')).demarche).toBe(''); expect(await page.evaluate(() => FP.relances.amendes().length)).toBe(0);
});
test('relance de paiement annulée : la démarche en cours (désignation) reste celle qui a vraiment été envoyée', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/amendes.html?amende=A1', { reglages: { amendeDemarche: { A1: 'designation' } } }); await page.evaluate(() => { FP.amendeRelanceCible = () => 'paiement'; PANNE = true; REPONSE = false; }); await clic(page, 'drawer-relance');
  await expect.poll(async () => (await etat(page, 'A1')).dits).toContain('ÉCHOUÉ'); await page.waitForTimeout(150); expect((await etat(page, 'A1')).demarche).toBe('designation');
});

// ───── « Regarde ta boîte mail » / « envoyée par e-mail » ─────
const messages = async (page, id) => { await page.evaluate(() => { FP.msg.open = (x) => { window.OUVERT = x; }; }); await clic(page, 'drawer-sms'); return page.evaluate(async (i) => { const a = FP_DATA.amendes.find((x) => x.id === i), m = await FP.relances.message({ type: 'amende', amende: a, immat: 'ZZ-101-ZZ', conducteur: a.prenom }); return { sms: OUVERT.text, objet: OUVERT.emailSubject, lang: OUVERT.lang, relance: m.text, mail: m.emailHtml }; }, id); };
for (const [id, langue, promesse] of [['A1', 'fr', /boîte mail|par e-mail/], ['A2', 'en', /your inbox|by email/]]) test('SMS et relance d\'amende (' + langue + ') : l\'e-mail n\'est annoncé qu\'une fois parti à ce conducteur', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/amendes.html?amende=' + id, { reglages: { amendeDemarche: { [id]: 'paiement' } } });
  let m = await messages(page, id); expect(m.lang).toBe(langue); for (const t of [m.sms, m.relance, lisible(m.mail)]) { expect(t).not.toMatch(promesse); expect(t.replace(/‑/g, '-')).toContain('ZZ-101-ZZ'); }
  if (langue === 'en') { expect(m.sms).toMatch(/^Hello Zoé/); for (const t of [m.sms, m.objet, m.relance, lisible(m.mail)]) expect(t).not.toMatch(FRANCAIS); }
  await page.evaluate(() => { PANNE = true; }); await clic(page, 'mail-paiement'); await expect.poll(async () => (await etat(page, id)).onglets.length).toBeGreaterThan(0); m = await messages(page, id); expect(m.sms).not.toMatch(promesse);   // brouillon ouvert : on ne sait pas s'il est parti
  await page.evaluate(() => { PANNE = false; }); await clic(page, 'mail-paiement'); await expect.poll(async () => (await etat(page, id)).partis).toBe(1); await page.waitForTimeout(150); m = await messages(page, id); expect(m.sms).toMatch(promesse); expect(m.relance).toMatch(promesse);
  if (langue === 'en') expect(m.sms).not.toMatch(FRANCAIS);
  await page.evaluate((i) => { FP_DATA.amendes.find((x) => x.id === i).prenom = 'Luc SANS'; }, id); m = await messages(page, id); expect(m.sms).not.toMatch(/par e-mail|by email/);   // amende réattribuée : l'e-mail est parti à quelqu'un d'autre
});

// ───── Révision : « prévenu » seulement si on a prévenu ─────
test('révision : fenêtre refermée ou e-mail en échec, le conducteur reste « à prévenir » ; e-mail parti ou message copié, il est « prévenu »', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/entretiens.html'); const statut = () => page.evaluate(() => FP.revisionStatut(FP.vehById('V1')).statut), demander = async () => { await page.evaluate(() => document.querySelector('[data-rev-prev="V1"]').click()); await expect(page.locator('#fp-msg-ov')).toBeVisible(); };
  await demander(); await page.click('#fp-msg-x'); expect(await statut()).toBe('a_prevenir');
  await page.evaluate(() => { PANNE = true; }); await demander(); await page.click('#fp-msg-email'); await expect.poll(async () => (await etat(page, '')).dits).toContain('non envoyé'); expect(await statut()).toBe('a_prevenir');
  await page.evaluate(() => { PANNE = false; }); await page.click('#fp-msg-email'); await expect.poll(statut).toBe('prevenu'); expect((await page.evaluate(() => PARTIS)).map((m) => m.to)).toEqual(['zoe@exemple.test']); expect(await page.evaluate(() => FP.revSuivi.get(FP.vehById('V1')).histo.map((h) => [h.t, h.canal]))).toEqual([['prevenu', 'email']]);
  await page.evaluate(() => { FP.revSuivi.reset(FP.vehById('V1')); }); expect(await statut()).toBe('a_prevenir'); await page.reload(); await page.waitForFunction(() => window.FP && FP.depart && FP.baseLue() && !window.__fpChargement); await demander(); await page.click('#fp-msg-copy'); await expect.poll(statut).toBe('prevenu');
});
test('demande de relevé km dont l\'e-mail est refusé : pas de date d\'envoi ; e-mail parti : date d\'envoi', async ({ page, context }) => {
  const base = await ouvrir(page, context, '/pages/vehicules.html'); const demander = () => page.evaluate(() => FP.kmCollecte.send(FP.vehById('V1')));
  await page.evaluate(() => { PANNE = true; }); expect((await demander()).ok).toBe(false); expect(base.table('km_requests').map((r) => r.sent_at)).toEqual([null]);
  await page.evaluate(() => { PANNE = false; }); expect((await demander()).ok).toBe(true); expect(base.table('km_requests').map((r) => !!r.sent_at)).toEqual([false, true]);
});

// ───── Envois en lot ─────
const lot = async (page, ids, bouton) => { await page.evaluate((l) => l.forEach((i) => { const c = document.querySelector('#amendes-tbody [data-id="' + i + '"] input[type=checkbox], #amendes-tbody input[type=checkbox][data-id="' + i + '"]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }), ids); await clic(page, bouton); };
const LOT = [A('A1', 'Paul ESSAI'), A('A2', 'Zoé TEST', { montant: 75.25 }), A('A3', 'Paul ESSAI', { avis_url: null }), A('A4', 'Luc SANS'), A('A5', 'Zoé TEST')];
for (const [nom, bouton, demarche, titres] of [['demandes de paiement', 'am-bulk-envoi', { A1: 'paiement', A2: 'paiement', A3: 'paiement', A4: 'paiement', A5: 'designation' }, ['Contravention à régler', 'Fine to pay']],
  ['relances', 'am-bulk-relance', { A1: 'paiement', A2: 'paiement', A3: 'paiement', A4: 'paiement', A5: 'designation' }, ['Rappel de contravention', 'Fine reminder']]]) test('lot d\'amendes, ' + nom + ' : à chacun son avis, son montant et sa langue', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/amendes.html', { amendes: LOT, reglages: { amendeDemarche: demarche } }); await lot(page, ['A1', 'A2', 'A3', 'A4', 'A5'], bouton); await page.locator('.rr-go').click(); await expect.poll(async () => (await etat(page, 'A1')).dits).toContain('FIN');
  const m = await page.evaluate(() => PARTIS), relance = bouton === 'am-bulk-relance'; expect(m.map((x) => x.to)).toEqual(['paul@exemple.test', 'zoe@exemple.test'].concat(relance ? ['zoe@exemple.test'] : []));
  expect(m.map((x) => x.attachments.map((p) => p.filename).join())).toEqual(['avis-301.pdf', 'avis-302.pdf'].concat(relance ? ['avis-305.pdf'] : []));
  expect(lisible(m[0].html)).toMatch(/35,50\s?€/); expect(lisible(m[0].html)).toContain(titres[0]); expect(m[0].text).toMatch(/^Bonjour Paul/); expect(m[0].html).toContain('<html lang="fr">');
  expect(lisible(m[1].html)).toMatch(/75,25\s?€/); expect(lisible(m[1].html)).toContain(titres[1]); expect(m[1].text).toMatch(/^Hello Zoé/); expect(m[1].html).toContain('<html lang="en">'); expect(lisible(m[1].html)).toContain('Pay on the official website');
  if (relance) { expect(lisible(m[2].html)).toContain('Fine to designate'); expect(lisible(m[2].html)).not.toMatch(/35,50|Pay on the official/); }
  for (const x of m) { expect(lisible(x.html)).toContain('ZZ-101-ZZ'); expect(lisible(x.html)).toContain('Transports Zed'); }
  const { dits } = await etat(page, 'A1'); expect(dits).toContain('✓ ' + m.length + ' e-mail(s)'); expect(dits).toContain('1 sans e-mail conducteur'); expect(dits).toContain('1 sans avis PDF');
  expect(await page.evaluate(() => FP_DATA.amendes.map((a) => [a.id, FP.amendeMailEnvoye(a)]).sort())).toEqual([['A1', true], ['A2', true], ['A3', false], ['A4', false], ['A5', relance]]);
});
test('lot de révisions : chacun son véhicule et sa langue, fiche du garage par un lien signé, sans adresse ignoré', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/entretiens.html', { vehicules: [V('V1', 'ZZ-101-ZZ', 'Zoé TEST'), V('V2', 'ZZ-202-ZZ', 'Paul ESSAI'), V('V3', 'ZZ-303-ZZ', 'Luc SANS'), V('V4', 'ZZ-404-ZZ', 'Paul ESSAI', { statut: 'vendu' })], reglages: { prestataires: [{ id: 'g', nom: 'Garage Z', pdfUrl: URL + 'garage.pdf' }], vehGarage: { V1: 'g' } } });
  await page.evaluate(() => { const b = FP.busy; FP.busy = (t) => { const x = b(t); return { ...x, done: (r) => { DITS.push('FIN ' + r); x.done(r); } }; }; }); await clic(page, 'rev-prevenir-all'); await expect.poll(async () => (await etat(page, '')).dits).toContain('FIN');
  const m = (await page.evaluate(() => PARTIS)).sort((a, b) => a.to < b.to ? 1 : -1); expect(m.map((x) => x.to)).toEqual(['zoe@exemple.test', 'paul@exemple.test']); const [z, p] = m;
  expect(z.subject + z.text).toContain('ZZ-101-ZZ'); expect(z.text).toMatch(/^Hello Zoé/); expect(z.html).toContain('<html lang="en">'); expect([z.subject, z.text, lisible(z.html)].join(' ')).not.toMatch(FRANCAIS); expect(z.attachments).toHaveLength(1); expect(z.attachments[0].path).toBe('/__fichier?societes/soc-z/garage.pdf');
  expect(p.subject + p.text).toContain('ZZ-202-ZZ'); expect(p.text).toMatch(/^Bonjour Paul/); expect(p.html).toContain('<html lang="fr">'); expect(p.attachments).toBeUndefined();
  for (const x of m) expect(lisible(x.html) + x.text).not.toMatch(/\{[a-z]+\}|\d €/i); expect((await etat(page, '')).dits).toContain('✓ 2 envoyé(s) · 1 sans e-mail');
});

// ───── État des lieux envoyé à une conductrice anglophone ─────
for (const [sens, mots] of [['remise', /condition report for vehicle ZZ-101-ZZ .*handed over to you/], ['restitution', /return condition report for vehicle ZZ-101-ZZ .*returned on/]]) test('état des lieux (' + sens + ') en anglais : objet, texte et PDF joint', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/vehicules.html'); await page.evaluate((s) => { FP.uploadScan = async () => 'https://exemple.test/edl.pdf'; FP.edl.open(FP.vehById('V1'), { sens: s, conducteur: 'Zoé TEST' }); }, sens);
  await page.selectOption('[data-edl-signmode]', { index: await page.evaluate(() => [...document.querySelector('[data-edl-signmode]').options].findIndex((o) => !/integree|yousign|surplace/.test(o.value))) }); await page.locator('[data-edl-send]').click();
  await expect.poll(async () => (await etat(page, '')).partis, { timeout: 20000 }).toBe(1); const [m] = await page.evaluate(() => PARTIS);
  expect(m.to).toBe('zoe@exemple.test'); expect(m.subject).toBe('Condition report (' + (sens === 'remise' ? 'handover' : 'return') + ') · ZZ-101-ZZ'); expect(lisible(m.html).replace(/ +/g, ' ')).toMatch(mots); expect(m.html).toContain('<html lang="en">'); expect([m.subject, m.text, lisible(m.html)].join(' ')).not.toMatch(FRANCAIS);
  expect(m.attachments).toHaveLength(1); expect(m.attachments[0].filename).toMatch(/\.pdf$/); expect(Buffer.from(m.attachments[0].content, 'base64').subarray(0, 4).toString()).toBe('%PDF');
});
