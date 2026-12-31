// AUDIT DU 28/12 (relecture 2) — Sinistres : refus puis accord, « Remboursé » sans versement, association de deux dossiers
// d'assurance, « PEC payée au garage », « Montant réglé » exporté. Données 100 % inventées (plaques « Z… »).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { inflateSync, inflateRawSync } from 'node:zlib';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-A', PROFILS = [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S)]];
const V = (n) => ({ id: 'V' + n, immat: 'ZZ-10' + n + '-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', societe: S });
const SIN = (id, n, o = {}) => ({ id, type: 'sinistre', societe: S, vehiculeImmat: 'ZZ-10' + n + '-ZZ', date: '2026-11-0' + n, description: 'Choc ' + id, montantTTC: 1000, ...o });
const net = (t) => String(t).replace(/[\s\u202f\u00a0]+/g, ' ').trim();
// Réglages { collection: { clé: valeur } } → lignes de la base
const lignes = (r) => Object.entries(r).flatMap(([collection, m]) => Object.entries(m).map(([cle, valeur]) => ({ collection, cle, valeur }))).map((x, i) => ({ id: i + 1, societe: S, ordre: i, ...x }));
const base = (context, factures, reglages, o = {}) => installerFausseBase(context, { profil: compte(S, 'admin'), active: S, ...o, tables: { vehicules: [1, 2, 3, 4].map(V), factures, settings_items: lignes(reglages), ...(o.tables || {}) } });
const aller = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 }); await page.waitForTimeout(400); };
const fiche = async (page, id, onglet) => { await page.locator('.sin-mini[data-sel="' + id + '"]').click(); await page.locator('#sin-preview [data-sin-open="' + id + '"]').click(); if (onglet) await onglets(page, onglet); };
const onglets = (page, o) => page.locator('.sin-dtab2[data-tab="' + o + '"]').click();
const reglage = (page, c) => page.evaluate((c) => JSON.parse(JSON.stringify(FP.settings.get()[c] || {})), c);
const enBase = (b, c) => Object.fromEntries(b.table('settings_items').filter((l) => l.collection === c && !l.deleted_at).map((l) => [l.cle, l.valeur]));
const kpi = async (page, re) => net(await page.locator('.sin-k', { hasText: re }).locator('.v').innerText());
const associer = async (page, id) => { await onglets(page, 'histo'); await page.locator('[data-sin-assoc]').click(); await page.locator('.sin-assoc-pick').selectOption(id); await page.locator('[data-sin-assoc-ok]').click(); };
const total = (page) => page.evaluate(() => FP.sinistresARecevoir(FP_DATA.factures).total);
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

// ── Fichiers réellement produits ──
const lisible = (b) => { let s = b.toString('latin1'); for (let i = 0; (i = b.indexOf('stream', i)) >= 0; i += 6) { const d = b[i + 6] === 13 ? i + 8 : i + 7; try { s += inflateSync(b.subarray(d)).toString('latin1'); } catch (e) { /* pas compressé */ } } return s; };
const feuilles = (x) => { let s = ''; for (let i = 0; (i = x.indexOf('PK\u0003\u0004', i, 'latin1')) >= 0; i += 4) { const n = x.readUInt16LE(i + 26), d = i + 30 + n + x.readUInt16LE(i + 28), c = x.subarray(d, d + x.readUInt32LE(i + 18)); s += (x.readUInt16LE(i + 8) ? inflateRawSync(c) : c).toString('utf8'); } return s; };
async function exporter(page, fmt) {
  await page.waitForTimeout(1300);   // bouton protégé 1,2 s contre le double clic
  if (!(await page.locator('#fp-xc-do').isVisible())) await page.locator('#sin-io-mount .fp-export-btn').click();
  await page.locator('#fp-xc-all').click(); await page.locator('.fp-xc-card[data-fmt="' + fmt + '"]').click();
  if (fmt !== 'pdf') { const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#fp-xc-do').click()]); return readFileSync(await d.path()); }
  await page.evaluate(() => { const o = URL.createObjectURL; URL.createObjectURL = (b) => { if (b && b.type === 'application/pdf') window.__pdf = b; return o.call(URL, b); }; });
  await page.locator('#fp-xc-do').click(); await page.waitForFunction(() => window.__pdf, null, { timeout: 15000 });
  return Buffer.from(await page.evaluate(async () => [...new Uint8Array(await window.__pdf.arrayBuffer())]));
}
const lireCsv = (b) => { const L = b.toString('utf8').replace(/"/g, '').split(/\r?\n/), h = L.findIndex((x) => x.includes('Montant réglé')), H = L[h].split(';'); return (im, c) => net(L.find((x) => x.includes(im)).split(';')[H.indexOf(c)]); };

for (const [nom, profil] of PROFILS) test('2. Refusé puis accordé par l’assureur : 400 accordés, 150 reçus, 250 attendus partout (' + nom + ')', async ({ page, context }) => {
  const b = await base(context, [SIN('s1', 1), SIN('s2', 2)], { sinistreStatut: { s1: 'attente', s2: 'refuse' }, sinistreAssurance: { s2: { decisionStatut: 'refus' } } }, { profil });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1');
  const dec = (v) => page.locator('.sin-doss[data-k="decisionStatut"][value="' + v + '"]').click();
  await dec('refus'); await expect(page.locator('.sin-hero-chip')).toContainText('Refusé'); expect(await total(page)).toBe(0);
  await dec('accord'); await expect(page.locator('.sin-hero-chip')).toContainText('En attente');
  await expect.poll(() => enBase(b, 'sinistreStatut').s1).toBe('attente');
  const pec = page.locator('.sin-doss[data-k="pecConfirmee"]'); await pec.fill('400'); await pec.press('Tab'); await expect.poll(() => total(page)).toBe(400);
  await page.locator('.sin-rembours-open').last().click(); await page.fill('#sin-remb-montant', '150'); await page.click('.sin-remb-save'); await page.click('#sin-remb-close');
  await expect(page.locator('.sin-hero-chip')).toContainText('Partiellement remboursé'); expect(await kpi(page, /Reste à recevoir/i)).toBe('250,00 €'); await expect(page.locator('#fs-arecevoir')).toHaveText(/^250\s€$/);
  // refus choisi ensuite dans le menu : c'est la décision la plus récente ; retour à l'accord : 250 € de nouveau
  await onglets(page, 'histo'); await page.locator('.sin-stat').selectOption('refuse'); await expect(page.locator('.sin-hero-chip')).toContainText('Refusé'); expect(await total(page)).toBe(0);
  await onglets(page, 'fin'); await expect(page.locator('.sin-doss[data-k="decisionStatut"][value="refus"]')).toBeChecked(); await dec('accord'); await expect(page.locator('.sin-hero-chip')).toContainText('Partiellement remboursé');
  await page.waitForTimeout(500); await aller(page, '/dashboard.html'); await expect(page.locator('#kpi-sin-rembours')).toHaveText(/^250\s€$/);
});

test('2. Données déjà enregistrées (accord, mais statut resté « refuse ») : 250 € au tableau de bord, aux alertes, dans la liste et l’export ; un vrai refus ne bouge pas', async ({ page, context }) => {
  await base(context, [SIN('s1', 1), SIN('s2', 2)], { sinistreStatut: { s1: 'refuse', s2: 'refuse' }, sinistreAssurance: { s1: { decisionStatut: 'accord', pecConfirmee: 400, versements: [{ date: '2026-11-20', montant: 150 }] }, s2: { decisionStatut: 'refus' } } });
  await aller(page, '/dashboard.html'); await expect(page.locator('#kpi-sin-rembours')).toHaveText(/^250\s€$/);
  expect(net(await page.evaluate(() => JSON.stringify(FP.buildAlertes(FP_DATA).filter((n) => /attente de remboursement/.test(n.message)))))).toMatch(/1 sinistre.*reste à recevoir 250/);
  await aller(page, '/pages/sinistres.html?remb=attente'); await expect(page.locator('#sin-n-attente')).toHaveText('1'); await expect(page.locator('.sin-mini')).toHaveCount(1); await expect(page.locator('.sin-mini')).toContainText('Partiellement');
  await page.locator('[data-remb="all"]').click(); await expect(page.locator('.sin-mini[data-sel="s2"]')).toContainText('Refusé');
  const v = lireCsv(await exporter(page, 'csv')); expect([v('ZZ-101', 'Reste à recevoir'), v('ZZ-101', 'Suivi remb.'), v('ZZ-102', 'Suivi remb.')]).toEqual([expect.stringMatching(/^250/), 'Partiellement remboursé', 'Refusé']);
});

for (const [nom, profil] of PROFILS) test('3. « Remboursé » à la main sans versement, même clôturé : rien d’attendu, « versement non renseigné » (' + nom + ')', async ({ page, context }) => {
  await base(context, [1, 2, 3].map((n) => SIN('s' + n, n)), { sinistreStatut: { s1: 'rembourse', s2: 'rembourse', s3: 'rembourse' }, sinistreAssurance: { s1: { pecConfirmee: 400 }, s2: { pecConfirmee: 700, dateCloture: '2026-11-30' }, s3: { pecConfirmee: 500, versements: [{ date: '2026-11-10', montant: 200 }] } } }, { profil });
  await aller(page, '/dashboard.html'); await expect(page.locator('#kpi-sin-rembours')).toHaveText(/^300\s€$/);
  expect(net(await page.evaluate(() => JSON.stringify(FP.buildAlertes(FP_DATA))))).not.toMatch(/reste à recevoir (400|700)/);
  await aller(page, '/pages/sinistres.html'); await expect(page.locator('#sin-n-attente')).toHaveText('1'); await expect(page.locator('#sin-n-regles')).toHaveText('2'); await expect(page.locator('#fs-arecevoir')).toHaveText(/^300\s€$/); await expect(page.locator('#fs-rcprev')).toHaveText(/^1\s400\s€$/);
  for (const id of ['s1', 's2']) await expect(page.locator('.sin-mini[data-sel="' + id + '"]')).toContainText('versement non renseigné');
  await expect(page.locator('.sin-mini[data-sel="s2"]')).toContainText('Remboursé'); await expect(page.locator('.sin-mini[data-sel="s3"]')).not.toContainText('non renseigné'); await expect(page.locator('.sin-mini[data-sel="s3"]')).toContainText('Partiellement');
  const v = lireCsv(await exporter(page, 'csv')); await page.keyboard.press('Escape');
  expect([v('ZZ-101', 'Suivi remb.'), v('ZZ-101', 'Montant réglé'), v('ZZ-101', 'Reste à recevoir')]).toEqual(['Remboursé (versement non renseigné)', '—', expect.stringMatching(/^0/)]);
  await page.locator('#sin-viewtoggle [data-lmode="tableau"]').click(); await expect(page.locator('.sin-tbl tbody tr', { hasText: 'ZZ-101' })).toContainText('versement non renseigné'); await page.locator('#sin-viewtoggle [data-lmode="apercu"]').click();
  await fiche(page, 's1'); await expect(page.locator('.sin-hero')).toContainText('✓ Remboursé'); await expect(page.locator('.sin-hero')).toContainText('versement non renseigné'); expect([await kpi(page, /^Remboursé/i), await kpi(page, /Reste à recevoir/i), await kpi(page, /Reste à charge/i)]).toEqual(['Non renseigné', '0,00 €', '600,00 €']);
  // un versement partiel saisi → partiel ; le supprimer → En attente, 400 € attendus
  await page.locator('.sin-rembours-open').last().click(); await page.fill('#sin-remb-montant', '150'); await page.click('.sin-remb-save'); await expect(page.locator('.sin-hero-chip')).toContainText('Partiellement'); await expect(page.locator('.sin-hero')).not.toContainText('non renseigné');
  await page.locator('.sin-remb-del').click(); await expect(page.locator('.sin-hero-chip')).toContainText('En attente'); expect(await total(page)).toBe(700);
});

test('3. Dernier versement supprimé quand le statut est rangé sous une facture du dossier : « En attente », pas « Remboursé »', async ({ page, context }) => {
  await base(context, [SIN('s1', 1), SIN('s2', 1)], { sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' }, sinistreStatut: { s2: 'rembourse' }, sinistreAssurance: { grp_1: { pecConfirmee: 400, versements: [{ montant: 150 }] } } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 'grp_1'); await page.locator('.sin-rembours-open').last().click(); await page.locator('.sin-remb-del').click();
  await expect(page.locator('.sin-hero-chip')).toContainText('En attente'); expect(await total(page)).toBe(400);
});

const PHOTO = (id) => ({ id, type: 'sinistre-doc', vehiculeId: 'ZZ-101-ZZ', label: 'Photo', url: 'https://exemple.test/' + id + '.pdf', societe: S });
const DEUX = () => [SIN('s1', 1), SIN('s2', 1, { date: '2026-11-05' })];
const ACCORD = { numeroDossier: 'REF-2', decisionStatut: 'accord', pecConfirmee: 400, versements: [{ date: '2026-11-20', montant: 150 }] };

for (const [nom, profil] of PROFILS) test('5. Associer : seul le second a un dossier, il est gardé avec tout ce qui va avec ; Annuler et Détacher rendent l’état d’avant (' + nom + ')', async ({ page, context }) => {
  const R = { sinistreStatut: { s1: 'attente', s2: 'rembourse' }, sinistreAssurance: { s2: { ...ACCORD, courrierUrl: 'https://exemple.test/c.pdf' } }, sinistreDocSub: { d2: 'sin:s2' } };
  const b = await base(context, DEUX(), R, { profil, tables: { documents: [PHOTO('d2')], app_settings: [{ id: S, data: { societe: { nom: S }, sinistreDocCat: { s2: { 'https://exemple.test/c.pdf': 'expertise' } }, sinistreEtapeIgnore: { s2: { facture: { date: '2026-11-21' } } } } }] } });
  await aller(page, '/pages/sinistres.html'); expect(await total(page)).toBe(250); await fiche(page, 's1'); await associer(page, 's2');
  await expect.poll(async () => Object.keys(await reglage(page, 'sinistreGroupes')).length).toBe(2); expect(await total(page)).toBe(250);
  await expect(page.locator('.sin-detail')).toBeVisible(); await expect(page.locator('.sin-hero-chip')).toContainText('Partiellement'); await expect.poll(() => total(page)).toBe(250);
  await onglets(page, 'fin'); expect(await kpi(page, /Prise en charge/i)).toBe('400,00 €'); await expect(page.locator('.sin-jstep', { hasText: '4 · Facture définitive' })).toContainText('Ignorée'); await expect(page.locator('.sin-acote')).toHaveCount(0);
  await onglets(page, 'docs'); await expect(page.locator('.sin-detail')).toContainText('Autres documents rattachés · 1'); await expect(page.locator('.sin-doc-cat')).toHaveValue('expertise');
  const cle = (await reglage(page, 'sinistreGroupes')).s2; await expect.poll(() => (enBase(b, 'sinistreAssurance')[cle] || {}).pecConfirmee).toBe(400);
  // Annuler
  await page.getByText('↶ Annuler').first().click(); await expect.poll(() => reglage(page, 'sinistreGroupes')).toEqual({});
  expect([await reglage(page, 'sinistreAssurance'), await reglage(page, 'sinistreStatut'), await total(page)]).toEqual([R.sinistreAssurance, R.sinistreStatut, 250]); await expect(page.locator('.sin-detail')).toBeVisible();
  await expect.poll(() => Object.keys(enBase(b, 'sinistreGroupes')).length).toBe(0);
  // de nouveau, puis détacher le second : son dossier repart avec lui
  await associer(page, 's2'); await expect.poll(() => total(page)).toBe(250); await onglets(page, 'histo'); await page.locator('[data-sin-detach="s2"]').click();
  await expect.poll(() => reglage(page, 'sinistreGroupes')).toEqual({}); expect((await reglage(page, 'sinistreAssurance'))).toEqual(R.sinistreAssurance); expect((await reglage(page, 'sinistreStatut'))).toEqual(R.sinistreStatut); expect((await reglage(page, 'sinistreEtapeIgnore')).s2).toBeTruthy(); expect((await reglage(page, 'sinistreDocCat')).s2).toBeTruthy();
  await page.waitForTimeout(600); await aller(page, '/dashboard.html'); await expect(page.locator('#kpi-sin-rembours')).toHaveText(/^250\s€$/);
});

test('5. Associer deux dossiers : la question est posée, rien n’est effacé, l’autre se reprend d’un clic', async ({ page, context }) => {
  const R = { sinistreStatut: { s1: 'attente', s2: 'attente' }, sinistreAssurance: { s1: { numeroDossier: 'REF-1', decisionStatut: 'accord', pecConfirmee: 900, dateCloture: '2026-11-30' }, s2: ACCORD } };
  await base(context, DEUX(), R); await aller(page, '/pages/sinistres.html'); await fiche(page, 's1');
  const dlg = page.locator('.fp-dlg-card');
  await associer(page, 's2'); await expect(dlg).toContainText('REF-1'); await expect(dlg).toContainText(/REF-2.*400,00.*accordés.*150,00.*reçus/); await page.keyboard.press('Escape'); await expect(dlg).toHaveCount(0);
  expect([await reglage(page, 'sinistreGroupes'), await reglage(page, 'sinistreAssurance')]).toEqual([{}, R.sinistreAssurance]);
  await page.locator('[data-sin-assoc-ok]').click(); await dlg.getByText('Garder celui du sinistre rattaché').click(); await expect.poll(() => total(page)).toBe(250);
  await onglets(page, 'fin'); await expect(page.locator('.sin-acote')).toContainText('REF-1'); await expect(page.locator('.sin-acote')).toContainText('900,00');
  expect(net(await page.evaluate(() => JSON.stringify(FP.buildAlertes(FP_DATA).filter((n) => /pas encore soldé/.test(n.message)))))).toBe('[]');   // le dossier clôturé mis de côté n'alerte pas
  await page.locator('.sin-acote-use').click(); await expect.poll(() => total(page)).toBe(900); await expect(page.locator('.sin-acote')).toContainText('REF-2');
  await page.locator('.sin-acote-use').click(); await expect.poll(() => total(page)).toBe(250);
  // détacher le document qui avait le dossier mis de côté : chacun retrouve le sien
  await onglets(page, 'histo'); await page.locator('[data-sin-detach="s1"]').click(); await expect.poll(() => reglage(page, 'sinistreGroupes')).toEqual({});
  expect([await reglage(page, 'sinistreAssurance'), await reglage(page, 'sinistreStatut')]).toEqual([R.sinistreAssurance, R.sinistreStatut]);
  // un autre choix (garder celui de la fiche), puis suppression du second : le premier garde son dossier
  await page.locator('.sin-detail-back').click(); await fiche(page, 's1'); await associer(page, 's2'); await dlg.getByText('Garder celui de cette fiche').click(); await expect.poll(() => total(page)).toBe(900);
  await page.locator('[data-sin-del="s2"]').click(); await dlg.locator('.fp-dlg-ok').click(); await expect.poll(() => reglage(page, 'sinistreGroupes')).toEqual({});
  expect(await reglage(page, 'sinistreAssurance')).toEqual(R.sinistreAssurance); expect(await total(page)).toBe(900);   // celui du second attend sa facture (Corbeille) et ne compte pas
});

test('5. Deux incidents déjà regroupés, chacun avec son dossier : aucun n’est perdu', async ({ page, context }) => {
  await base(context, [...DEUX(), SIN('s3', 1, { date: '2026-11-08' }), SIN('s4', 1, { date: '2026-11-09' })], { sinistreGroupes: { s1: 'grp_1', s2: 'grp_1', s3: 'grp_2', s4: 'grp_2' }, sinistreStatut: { grp_1: 'attente', grp_2: 'refuse' }, sinistreAssurance: { grp_1: ACCORD, grp_2: { decisionStatut: 'refus', numeroDossier: 'REF-9' } }, sinistreDocSub: { d9: 'sin:grp_2' } }, { tables: { documents: [PHOTO('d9')] } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 'grp_1'); await associer(page, 's4'); await page.locator('.fp-dlg-card').getByText('Garder celui de cette fiche').click();
  await expect.poll(() => reglage(page, 'sinistreGroupes')).toEqual({ s1: 'grp_1', s2: 'grp_1', s3: 'grp_1', s4: 'grp_1' }); expect(await total(page)).toBe(250);
  await onglets(page, 'docs'); await expect(page.locator('.sin-detail')).toContainText('Autres documents rattachés · 1'); await onglets(page, 'fin'); await expect(page.locator('.sin-acote')).toContainText('REF-9');
  await page.getByText('↶ Annuler').first().click(); await expect.poll(async () => (await reglage(page, 'sinistreGroupes')).s4).toBe('grp_2'); expect((await reglage(page, 'sinistreAssurance')).grp_2.numeroDossier).toBe('REF-9');
});

test('5. Dossier perdu par un ancien rattachement : visible dans la fiche et repris d’un clic', async ({ page, context }) => {
  await base(context, DEUX(), { sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' }, sinistreStatut: { grp_1: 'attente' }, sinistreAssurance: { s2: ACCORD } });
  await aller(page, '/pages/sinistres.html'); expect(await total(page)).toBe(null); await fiche(page, 'grp_1'); await expect(page.locator('.sin-acote')).toContainText('150,00'); await page.locator('.sin-acote-use').click(); await expect.poll(() => total(page)).toBe(250); await expect(page.locator('.sin-acote')).toHaveCount(0);
});

test('13. « PEC payée au garage » : corriger le montant ne compte pas deux fois le versement déjà saisi', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], { sinistreStatut: { s1: 'attente' }, sinistreAssurance: { s1: { decisionStatut: 'accord', pecConfirmee: 700, versements: [{ date: '2026-11-20', montant: 300, destinataire: 'garage' }] } } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1'); const champ = page.locator('.sin-doss[data-k="pecGarage"]'), etat = async () => [await champ.inputValue(), await total(page), ((await reglage(page, 'sinistreAssurance')).s1 || {}).pecGarage];
  const saisir = async (v) => { await champ.fill(v); await champ.press('Tab'); await page.waitForTimeout(150); };
  expect(await etat()).toEqual(['300', 400, undefined]);
  await saisir('500'); expect(await etat()).toEqual(['500', 200, 200]);
  await saisir('300'); expect(await etat()).toEqual(['300', 400, undefined]);
  await saisir('100'); expect(await etat()).toEqual(['300', 400, undefined]); await expect(page.locator('body')).toContainText('déjà enregistrés comme versement au garage');
  await saisir('500'); await saisir(''); expect(await etat()).toEqual(['300', 400, undefined]); await expect(page.locator('.sin-decblock')).toContainText('dont 300,00 € dans les versements');
});

test('13. Même piège dans l’autre sens : versement au garage ajouté alors que le champ contient déjà ce paiement', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], { sinistreStatut: { s1: 'attente' }, sinistreAssurance: { s1: { decisionStatut: 'accord', pecConfirmee: 700, pecGarage: 300 } } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1'); await page.locator('.sin-rembours-open').last().click();
  const ajouter = async (m) => { await page.fill('#sin-remb-montant', m); await page.fill('#sin-remb-date', '2026-11-2' + m[0]); await page.selectOption('#sin-remb-dest', 'garage'); await page.click('.sin-remb-save'); };
  await ajouter('300'); await page.locator('.fp-dlg-card').getByText('Oui, le même').click(); await expect.poll(async () => (await reglage(page, 'sinistreAssurance')).s1.pecGarage).toBe(undefined); expect(await total(page)).toBe(400);
  await ajouter('100'); await expect.poll(() => total(page)).toBe(300);
});

test('13. Paiement au garage lu sur le courrier, déjà saisi dans le champ : compté une seule fois', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], { sinistreStatut: { s1: 'attente' }, sinistreAssurance: { s1: { decisionStatut: 'accord', pecConfirmee: 700, pecGarage: 300 } } });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1');
  await page.evaluate(() => { FP.uploadScan = async () => 'https://exemple.test/courrier.pdf'; FP.signedScanUrlStrict = null; FP.scanIA = async () => ({ paiementGarage: 300, datePaiementGarage: '2026-11-22' }); });
  await page.locator('.sin-courrier-file').first().setInputFiles({ name: 'courrier.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  const ligne = page.locator('#sin-valid-ov .sv-cb').last(); await ligne.check(); await page.locator('#sv-save').click();
  await expect.poll(async () => ((await reglage(page, 'sinistreAssurance')).s1.versements || []).length).toBe(1); expect((await reglage(page, 'sinistreAssurance')).s1.pecGarage).toBe(undefined); expect(await total(page)).toBe(400);
});

test('14. « Montant réglé » : paiement au garage saisi dans le champ dédié, dans le CSV, l’Excel et le PDF ; total = écran', async ({ page, context }) => {
  await base(context, [1, 2, 3].map((n) => SIN('s' + n, n)), { sinistreStatut: { s1: 'attente', s2: 'attente', s3: 'attente' }, sinistreAssurance: { s1: { decisionStatut: 'accord', pecConfirmee: 400, versements: [{ montant: 150 }] }, s2: { decisionStatut: 'accord', pecConfirmee: 711, pecGarage: 711 }, s3: { decisionStatut: 'accord', pecConfirmee: 600, pecGarage: 100, versements: [{ montant: 50 }, { montant: 200, destinataire: 'garage' }] } } });
  await aller(page, '/pages/sinistres.html');
  const v = lireCsv(await exporter(page, 'csv')), n = (x) => parseFloat(x.replace(/\s/g, '').replace(',', '.'));
  expect([1, 2, 3].map((i) => n(v('ZZ-10' + i, 'Montant réglé')))).toEqual([150, 711, 350]); expect([1, 2, 3].map((i) => v('ZZ-10' + i, 'Destinataire'))).toEqual(['Entreprise', 'Garage', 'Garage + entreprise']); expect([1, 2, 3].map((i) => n(v('ZZ-10' + i, 'Reste à recevoir')))).toEqual([250, 0, 250]);
  await expect(page.locator('#fs-arecevoir')).toHaveText(/^500\s€$/);
  const x = net(feuilles(await exporter(page, 'xlsx'))); expect(x).toMatch(/711[,.<]/); expect(x).toMatch(/350[,.<]/);
  const cellules = [...lisible(await exporter(page, 'pdf')).replace(/[\s\u0080-\u00a0\u202f]/g, '').matchAll(/\(([^()]*)\)Tj/g)].map((m) => m[1]).join('|');
  expect(cellules).toContain('|711,00|Garage|'); expect(cellules).toContain('|350,00|Garage+entreprise|'); expect(cellules).toMatch(/TOTAL\|.*\|1211,00\|.*\|500,00\|/);   // réglé 150 + 711 + 350 ; à recevoir = l'écran
});

test('Société vide (admin) et téléphone : rien ne déborde, la mention reste lisible', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installerFausseBase(context, { profil: compte('SOC-V', 'admin'), tables: { app_settings: [{ id: 'SOC-V', data: { societe: { nom: 'SOC-V' } } }] } });
  await aller(page, '/pages/sinistres.html'); await expect(page.locator('#sin-n-regles')).toHaveText('0');
  await page.evaluate(() => { ['a', 'b'].forEach((k) => FP_DATA.factures.push({ id: k, type: 'sinistre', vehiculeImmat: 'ZZ-101-ZZ', date: '2026-11-01', montantTTC: 1000 })); const s = FP.settings.get(); s.sinistreGroupes = { a: 'grp_1', b: 'grp_1' }; s.sinistreStatut = { grp_1: 'rembourse' }; s.sinistreAssurance = { grp_1: { pecConfirmee: 400, dateCloture: '2026-11-30' }, b: { pecConfirmee: 500, numeroDossier: 'REF-B' } }; document.dispatchEvent(new Event('fp:data-ready')); });
  const large = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await expect(page.locator('.sin-vers-nr').first()).toBeVisible(); expect(await large()).toBeLessThanOrEqual(0);
  await page.locator('.sin-mini').first().click(); await page.locator('[data-sin-open]').first().click(); await expect(page.locator('.sin-hero .sin-vers-nr')).toBeVisible(); await expect(page.locator('.sin-acote')).toBeVisible(); expect(await large()).toBeLessThanOrEqual(0);
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '-mobile.png' });
});
