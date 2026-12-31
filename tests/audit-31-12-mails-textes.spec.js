// AUDIT DU 31/12 — A11 (un message n'annonce jamais un avis absent), A17 (conducteur anglophone : tout en anglais) et variables {…} restées écrites telles quelles. Données 100 % inventées.
import { test, expect } from '@playwright/test';
import { installerFausseBase } from './fixtures/fausse-base.js';

const AVIS = 'https://projet.supabase.co/storage/v1/object/public/scans/societes/soc-z/avis-1.jpg';
const amende = (id, prenom, o = {}) => ({ id, societe: 'SOC-Z', prenom, immatriculation: 'ZZ-101-ZZ', motif: 'Excès de vitesse', montant: 35.5, numero_avis: '3001', date: '2026-12-01', statut: 'à payer', ...o });
const tables = (profil = {}) => ({
  app_settings: [{ id: 'SOC-Z', data: { societe: { nom: 'Transports Zed' }, condLangues: { 'zoe-test': 'en' }, profil: { mailExpediteur: 'contact@zed.test', ...profil } } }],
  conducteurs: [{ key: 'zoe-test', name: 'Zoé TEST', prenom: 'Zoé', nom: 'TEST', email: 'zoe@exemple.test', societe: 'SOC-Z' }, { key: 'paul-essai', name: 'Paul ESSAI', prenom: 'Paul', nom: 'ESSAI', email: 'paul@exemple.test', societe: 'SOC-Z' }],
  vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Peugeot', modele: '208', chauffeur: 'Paul ESSAI', statut: 'actif', societe: 'SOC-Z' }],
  amendes: [amende('A1', 'Paul ESSAI'), amende('A2', 'Zoé TEST'), amende('A3', 'Paul ESSAI', { avis_url: AVIS }), amende('A4', 'Zoé TEST', { avis_url: AVIS }), amende('A5', 'Paul ESSAI', { avis_url: AVIS, majoree: true, montant_majore: 75.25 })],
});
async function ouvrir(page, context, { profil, amende: id } = {}) {
  await installerFausseBase(context, { active: 'SOC-Z', tables: tables(profil) });
  await page.goto('/pages/amendes.html' + (id ? '?amende=' + id : '')); await page.waitForFunction(() => window.FP && FP.buildMail && FP._amPayBlock && !window.__fpChargement, null, { timeout: 20000 });
  await page.evaluate(() => { window.PARTIS = []; window.QUESTIONS = []; FP.sendEmail = async (m) => { PARTIS.push(JSON.parse(JSON.stringify(m))); }; FP.confirm = async (t) => { QUESTIONS.push(String(t)); return true; }; FP.notifyError = (t) => { QUESTIONS.push('ERREUR ' + t); }; FP.hostSocieteLogo = async () => ''; });
}
/** Texte lu par le destinataire (sans balises HTML ni styles). */
const lisible = (html) => String(html).replace(/<head[\s\S]*?<\/head>/i, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const INTERNES = ['duplicata', 'relance-expert', 'reclamation-loueur', 'contestation-interne'];   // écrits au garage, à l'expert, au loueur ou à la société : français voulu
const FRANCAIS = /\b(Bonjour|le|la|les|des|du|une|véhicule|ton|ta|votre|vous|merci|contrôle|révision|rendez-vous|amende|contravention|avis|relevé|kilométrique|entretien|Destinataire|Montant|joint|agenda|ouvre|Ajouter|Accéder|Relance)\b/i;

test('tous les messages, FR et EN : aucune variable restée brute, et aucun français dans ceux d\'un conducteur anglophone', async ({ page, context }) => {
  await ouvrir(page, context);
  const tous = await page.evaluate(async () => { const out = []; for (const k of FP.mailKinds) for (const lang of ['fr', 'en']) { const m = await FP.buildMail(k, lang === 'en' ? { lang } : undefined); out.push({ k, lang, objet: m.subject, html: m.html, texte: m.text }); } return out; });
  expect(new Set(tous.map((m) => m.k)).size).toBeGreaterThanOrEqual(26); const defauts = [];
  for (const m of tous) {
    const vu = [m.objet, lisible(m.html), m.texte].join(' | '), brute = vu.match(/\{[A-Za-zÀ-ÿ_]+\}|\[[A-Za-zÀ-ÿ][^\]]*\]|undefined|\bNaN\b|\bnull\b/); if (brute) defauts.push(m.k + ' ' + m.lang + ' : ' + brute[0]);
    if (m.lang === 'en' && !INTERNES.includes(m.k)) { const f = vu.match(FRANCAIS); if (f) defauts.push(m.k + ' EN contient « ' + f[0] + ' »'); if (!/<html lang="en">/.test(m.html)) defauts.push(m.k + ' EN : page annoncée en français'); }
    if (m.lang === 'fr' && !/<html lang="fr">/.test(m.html)) defauts.push(m.k + ' FR : langue de la page');
  }
  expect(defauts).toEqual([]);
  for (const k of ['prev-acces', 'prev-cartegrise', 'prev-edl', 'prev-annonce']) expect(tous.find((m) => m.k === k && m.lang === 'fr').texte).toContain('https://parc-pilot.fr/exemple');
});
test('texte personnalisé par la société : jamais remplacé ; un texte français d\'origine enregistré tel quel ne bloque pas l\'anglais', async ({ page, context }) => {
  await ouvrir(page, context, { profil: { mailModeleRelanceCt: 'Mon texte CT pour {immat}', mailObjetRelanceCt: 'Mon objet CT', mailModeleRelanceKm_en: 'My mileage text {immat}' } });
  const r = await page.evaluate(async () => { const v = async (k, lang) => { const m = await FP.buildMail(k, { lang }); return [m.subject, m.text]; };
    const o = { ct: await v('relance-ct', 'en'), ctFr: await v('relance-ct', 'fr'), km: await v('relance-km', 'en') };
    FP.settings.get().profil.mailModeleRelanceGarage = FP.MAIL_DEFAUT.relanceGarage; o.garage = await v('relance-garage', 'en'); return o; });
  expect(r.ct).toEqual(['Mon objet CT', 'Mon texte CT pour AA-123-AA']); expect(r.ctFr).toEqual(r.ct); expect(r.km[1]).toBe('My mileage text AA-123-AA'); expect(r.garage[1]).toMatch(/^Hello/);
});
test('un e-mail d\'essai n\'annonce que ce qu\'il joint : fichier agenda présent, avis de contravention non promis', async ({ page, context }) => {
  await ouvrir(page, context);
  await page.evaluate(async () => { for (const k of FP.mailKinds) for (const l of ['fr', 'en']) await FP.sendMailTest(k, 'moi@exemple.test', l); });
  const partis = await page.evaluate(() => PARTIS); expect(partis.length).toBeGreaterThanOrEqual(52);
  for (const m of partis) { const t = lisible(m.html); expect(/fichier agenda joint|attached calendar file/.test(t), m.subject).toBe(!!(m.attachments || []).length); expect(t).not.toMatch(/avis original est joint|original notice is attached/); }
});
const cliquer = async (page, id) => { await page.evaluate((i) => document.getElementById(i).click(), id); await expect.poll(() => page.evaluate(() => PARTIS.length + QUESTIONS.filter((q) => /^ERREUR/.test(q)).length)).toBeGreaterThan(0); return page.evaluate(() => ({ m: PARTIS.at(-1), n: PARTIS.length, q: QUESTIONS })); };
for (const [id, a, dest, en, bouton] of [['A1', 'sans avis', 'paul', false, 'mail-paiement'], ['A2', 'sans avis', 'zoe', true, 'mail-paiement'], ['A1', 'sans avis', 'paul', false, 'mail-designation'], ['A2', 'sans avis', 'zoe', true, 'mail-designation'],
  ['A3', 'avec avis', 'paul', false, 'mail-paiement'], ['A4', 'avec avis', 'zoe', true, 'mail-designation']]) test('amende ' + a + ', ' + (en ? 'EN' : 'FR') + ', ' + bouton + ' : le texte dit vrai', async ({ page, context }) => {
  await ouvrir(page, context, { amende: id }); const { m, q } = await cliquer(page, bouton), corps = lisible(m.html), avec = a === 'avec avis';
  expect(m.to).toBe(dest + '@exemple.test'); expect(m.subject).toContain('3001'); expect(corps).toContain('ZZ-101-ZZ');   // le conducteur inscrit sur l'amende, pas celui du véhicule
  if (bouton === 'mail-paiement') { expect(corps).toMatch(/35,50\s?€/); expect(corps).toContain(en ? 'Pay on the official website' : 'Payer sur le site officiel'); expect(m.html).toContain('href="https://www.amendes.gouv.fr/fr/tai"'); }
  else expect(corps).not.toMatch(/35,50/);
  const promesse = /avis joint|avis original est joint|attached notice|original notice is attached/;
  for (const t of [corps, m.text]) avec ? expect(t).toMatch(promesse) : expect(t).not.toMatch(promesse);
  if (avec) { expect(m.attachments).toHaveLength(1); expect(m.attachments[0].filename).toBe('avis-3001.jpg'); } else { expect(m.attachments).toBeUndefined(); expect(q.join()).toContain('SANS pièce jointe'); }
  if (en) expect(corps.replace(/\(numéro de télépaiement\)|\(clé\)/g, '')).not.toMatch(/Bonjour|Contravention|règlement|joint|Payer|télépaiement|conduisais/);
});
test('relance de désignation à un conducteur anglophone : en anglais', async ({ page, context }) => {
  await ouvrir(page, context, { amende: 'A4' }); await page.evaluate(() => { FP.amendeRelanceCible = () => 'designation'; });
  const { m } = await cliquer(page, 'drawer-relance'); expect(m.text).toMatch(/^Hello Zoé/); expect(m.html).toContain('Fine to designate'); expect(m.html).not.toContain('Contravention à désigner');
});
test('amende majorée : l\'e-mail demande la somme réellement due, centimes compris', async ({ page, context }) => {
  await ouvrir(page, context, { amende: 'A5' }); const { m } = await cliquer(page, 'mail-paiement'); expect(lisible(m.html)).toMatch(/Montant 75,25\s?€/);
});
test('avis introuvable au moment de l\'envoi : rien ne part, et on le dit', async ({ page, context }) => {
  await ouvrir(page, context, { amende: 'A3' }); await page.evaluate(() => { const d = FP.supabase.storage.from.bind(FP.supabase.storage); FP.supabase.storage.from = (s) => ({ ...d(s), createSignedUrl: async () => ({ data: null, error: { message: 'Object not found' } }) }); });
  const { n, q } = await cliquer(page, 'mail-paiement'); expect(n).toBe(0); expect(q.join()).toContain('E-mail NON envoyé');
  await expect(page.evaluate((u) => FP.prepareMailAttachments([{ filename: 'a.pdf', path: u }]), AVIS)).rejects.toThrow(/a\.pdf.*introuvable/);
});
test('signature : la société cliente garde son nom, Parc Pilot garde le sien', async ({ page, context }) => {
  await ouvrir(page, context); const r = await page.evaluate(async () => { const o = {}; for (const k of FP.mailKinds) for (const lang of ['fr', 'en']) { const m = await FP.buildMail(k, { lang }); o[k + ' ' + lang] = { from: m.from, html: m.html }; } return o; });
  for (const [k, m] of Object.entries(r)) { if (m.from === 'plateforme') expect(m.html, k).not.toContain('Transports Zed'); else { expect(m.html, k).toContain('Transports Zed'); expect(m.html, k).not.toMatch(/JIS|PXP/); } }
});

// ───────── Fenêtre « prévenir » (SMS, WhatsApp, e-mail) ouverte depuis les pages ─────────
async function pageAvecEnvoi(page, context, url, o = {}) {
  const t = tables(); t.vehicules[0].chauffeur = 'Zoé TEST'; if (o.sansVehicule) t.vehicules[0].chauffeur = ''; await installerFausseBase(context, { active: 'SOC-Z', tables: t });
  await page.goto(url); await page.waitForFunction(() => window.FP && FP.depart && FP.msg && !window.__fpChargement, null, { timeout: 20000 });
  await page.evaluate(() => { window.OUVERT = null; window.PARTIS = []; FP._vraiOpen = FP.msg.open; FP.msg.open = (x) => { window.OUVERT = x; }; });
}
const ouvert = async (page) => { await expect.poll(() => page.evaluate(() => !!window.OUVERT), { timeout: 10000 }).toBe(true); return page.evaluate(() => JSON.parse(JSON.stringify(OUVERT))); };
test('rendez-vous au garage annoncé à une conductrice anglophone : motif, bouton et agenda en anglais', async ({ page, context }) => {
  await pageAvecEnvoi(page, context, '/pages/vehicules.html');
  await page.evaluate(() => { const d = document.createElement('div'); d.setAttribute('data-rdvg', 'V1'); d.innerHTML = '<input id="rdvg-date" value="2027-03-04"><input id="rdvg-motif" value="Vidange"><input id="rdvg-lieu"><button id="rdvg-save">x</button>'; (document.getElementById('drawer') || document.body).appendChild(d); d.querySelector('button').click(); });
  const m = await ouvert(page), ics = Buffer.from(m.emailOpts.attachments[0].content, 'base64').toString();
  expect(m.lang).toBe('en'); expect([m.text, m.emailSubject, lisible(m.emailHtml), ics].join(' ')).not.toMatch(/Vidange|Véhicule|Bonjour|agenda|Rendez-vous/); expect(m.emailHtml).toContain('Add to my calendar'); expect(m.text).toContain('Oil change');
});
for (const [nom, o] of [['avec véhicule', {}], ['sans véhicule', { sansVehicule: true }]]) test('bienvenue à une conductrice anglophone, ' + nom + ' : bouton annoncé seulement s\'il existe', async ({ page, context }) => {
  await pageAvecEnvoi(page, context, '/pages/conducteurs.html?cond=zoe-test', o); await expect(page.locator('.cond-bienvenue').first()).toBeAttached();
  await page.evaluate((sans) => { FP.qr = { ...FP.qr, dataFor: async () => ({ url: sans ? '' : 'https://exemple.test/q' }) }; document.querySelector('.cond-bienvenue').click(); }, !!o.sansVehicule);
  const m = await ouvert(page), avec = !o.sansVehicule; expect(m.text).toMatch(/^Hello Zoé/); expect(m.emailHtml).not.toMatch(/Accéder à mon espace|Destinataire/);
  expect(/Access my space/.test(m.emailHtml)).toBe(avec); expect(/button just below/.test(lisible(m.emailHtml))).toBe(avec);
});
test('pièce introuvable dans la fenêtre d\'envoi : l\'e-mail ne part pas, la raison est dite', async ({ page, context }) => {
  await ouvrir(page, context); await page.evaluate((u) => { FP.signedScanUrlStrict = async () => null; FP.msg.open({ phone: '', email: 'paul@exemple.test', nom: 'Paul', title: 'Essai', text: 'Bonjour', attachments: [{ filename: 'garage.pdf', path: u }] }); }, AVIS);
  await page.click('#fp-msg-email'); await expect.poll(() => page.evaluate(() => QUESTIONS.join())).toContain('garage.pdf'); expect(await page.evaluate(() => PARTIS.length)).toBe(0);
});
test('avis annoncé dans un modèle réécrit par la société : repéré ; un simple rappel de l\'avis ne l\'est pas', async ({ page, context }) => {
  await ouvrir(page, context); const r = await page.evaluate(() => ['Tu trouveras l\'avis ci-joint.', 'L\'avis est en pièce jointe.', 'The notice is attached.', FP.amendeSansAvis(FP.MAIL_DEFAUT.designation), FP.amendeSansAvis(FP.MAIL_DEFAUT.designation_en), FP.MAIL_DEFAUT.paiement].map(FP.amendePrometAvis));
  expect(r).toEqual([true, true, true, false, false, false]);
});
