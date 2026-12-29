// AUDIT DU 28/12 (relecture 4, points 5, 6 et 12) — Sinistres : même paiement au garage, date propre au sinistre, menus visibles dans
// « Suivi financier » et « Documents ». Données 100 % inventées (plaques « Z… »).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { inflateSync, inflateRawSync } from 'node:zlib';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-A', PROFILS = [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S)]];
const V = (n, o = {}) => ({ id: 'V' + n, immat: 'ZZ-10' + n + '-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', societe: S, ...o });
const SIN = (id, n, o = {}) => ({ id, type: 'sinistre', societe: S, vehiculeImmat: 'ZZ-10' + n + '-ZZ', date: '2026-11-0' + n, description: 'Choc ' + id, montantTTC: 1000, ...o });
const net = (t) => String(t).replace(/[\s\u202f\u00a0]+/g, ' ').trim();
const lignes = (r) => Object.entries(r).flatMap(([collection, m]) => Object.entries(m).map(([cle, valeur]) => ({ collection, cle, valeur }))).map((x, i) => ({ id: i + 1, societe: S, ordre: i, ...x }));
// `sinistreDates` vit dans les réglages de la société (app_settings), le reste en table par élément.
const tables = (factures, { sinistreDates, ...reglages }, t = {}) => ({ vehicules: [1, 2, 3].map((n) => V(n)), factures, settings_items: lignes(reglages), app_settings: [{ id: S, data: { societe: { nom: S }, ...(sinistreDates ? { sinistreDates } : {}) } }], ...t });
const base = (context, factures, reglages, o = {}) => installerFausseBase(context, { profil: compte(S, 'admin'), active: S, ...o, tables: tables(factures, reglages, o.tables) });
const aller = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 }); await page.waitForTimeout(400); };
const onglets = (page, o) => page.locator('.sin-dtab2[data-tab="' + o + '"]').click();
const fiche = async (page, id, onglet) => { await page.locator('.sin-mini[data-sel="' + id + '"]').click(); await page.locator('#sin-preview [data-sin-open="' + id + '"]').click(); if (onglet) await onglets(page, onglet); };
const reglage = (page, c) => page.evaluate((c) => JSON.parse(JSON.stringify(FP.settings.get()[c] || {})), c);
const enBase = (b, c) => Object.fromEntries(b.table('settings_items').filter((l) => l.collection === c && !l.deleted_at).map((l) => [l.cle, l.valeur]));
const datesEnBase = (b) => b.reglages(S).sinistreDates || {};
const total = (page) => page.evaluate(() => FP.sinistresARecevoir(FP_DATA.factures).total), dlg = (page) => page.locator('.fp-dlg-card');
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

// ───── 5. Même paiement au garage ─────
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const ACCORD = (o) => ({ sinistreStatut: { s1: 'attente' }, sinistreAssurance: { s1: { decisionStatut: 'accord', pecConfirmee: 700, ...o } } }), GAR = (montant, date) => ({ montant, destinataire: 'garage', ...(date ? { date } : {}) });
const courrier = async (page, lu) => {
  if (!(await page.locator('.sin-detail').isVisible())) await fiche(page, 's1');
  await page.evaluate((lu) => { FP.uploadScan = async () => 'https://exemple.test/courrier' + Math.random() + '.pdf'; FP.signedScanUrlStrict = null; FP.scanIA = async () => lu; }, lu);
  await page.locator('.sin-courrier-file').first().setInputFiles({ name: 'courrier.png', mimeType: 'image/png', buffer: PNG });
  await page.locator('#sin-valid-ov .sv-cb').last().check(); await page.locator('#sv-save').click();
};
const garage = async (page) => { const s = (await reglage(page, 'sinistreAssurance')).s1; return [(s.versements || []).map((v) => [v.montant, v.date || '']), s.pecGarage || 0]; };

for (const [nom, profil] of PROFILS) test('5. Paiement au garage déjà saisi, puis lu sur le courrier avec une autre date : la question est posée, 300 € comptés une fois (' + nom + ')', async ({ page, context }) => {
  const b = await base(context, [SIN('s1', 1)], ACCORD({ versements: [GAR(300, '2026-11-20')] }), { profil }); await aller(page, '/pages/sinistres.html'); expect(await total(page)).toBe(400);
  await courrier(page, { paiementGarage: 300, datePaiementGarage: '2026-11-22', numeroDossier: 'REF-1' });
  await expect(dlg(page)).toContainText(/Même paiement/); await expect(dlg(page)).toContainText(/300,00\s€ du 20 nov/);
  await page.keyboard.press('Escape'); await expect(dlg(page)).toHaveCount(0); await expect(page.locator('#sin-valid-ov')).toBeVisible(); expect((await reglage(page, 'sinistreAssurance')).s1.numeroDossier, 'abandon : rien n’est écrit').toBe(undefined);
  await page.locator('#sv-save').click(); await dlg(page).getByText('Oui, le même').click(); await expect(page.locator('#sin-valid-ov')).toHaveCount(0);
  expect(await garage(page)).toEqual([[[300, '2026-11-20']], 0]); expect(await total(page)).toBe(400); await expect.poll(() => enBase(b, 'sinistreAssurance').s1.numeroDossier).toBe('REF-1');
});
test('5. Courrier sans date, ou versement enregistré sans date : la question est posée, et la date manquante est complétée', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], ACCORD({ versements: [GAR(300, '2026-11-20')] })); await aller(page, '/pages/sinistres.html');
  await courrier(page, { paiementGarage: 300 }); await expect(dlg(page)).toContainText('sans date'); await dlg(page).getByText('Oui, le même').click(); await expect(dlg(page)).toHaveCount(0); expect(await garage(page)).toEqual([[[300, '2026-11-20']], 0]);
  await page.evaluate(() => { const s = FP.settings.get(); delete s.sinistreAssurance.s1.versements[0].date; FP.settings.save(s); });
  await courrier(page, { paiementGarage: 300, datePaiementGarage: '2026-11-22' }); await dlg(page).getByText('Oui, le même').click(); await expect.poll(() => garage(page)).toEqual([[[300, '2026-11-22']], 0]);
  await courrier(page, { paiementGarage: 200, datePaiementGarage: '2026-11-25' }); await expect(dlg(page)).toContainText(/300,00\s€ du 22 nov.*200,00\s€ du 25 nov/); await dlg(page).getByText('Non, un paiement en plus').click(); await expect.poll(() => garage(page)).toEqual([[[300, '2026-11-22'], [200, '2026-11-25']], 0]); expect(await total(page)).toBe(200);
});
test('5. Champ « PEC payée au garage » d’un autre montant : même question que pour la saisie manuelle', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], ACCORD({ pecGarage: 300 })); await aller(page, '/pages/sinistres.html');
  await courrier(page, { paiementGarage: 350, datePaiementGarage: '2026-11-22' }); await expect(dlg(page)).toContainText(/contient déjà 300,00\s€/); await dlg(page).getByText('Oui, le même').click();
  await expect.poll(() => garage(page)).toEqual([[[350, '2026-11-22']], 0]); expect(await total(page)).toBe(350);
});
test('5. Rien à confondre : aucune question (premier paiement, courrier relu à l’identique, autre montant saisi à la main)', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], ACCORD({})); await aller(page, '/pages/sinistres.html');
  for (let i = 0; i < 2; i++) { await courrier(page, { paiementGarage: 300, datePaiementGarage: '2026-11-22' }); await expect(page.locator('#sin-valid-ov')).toHaveCount(0); await expect(dlg(page)).toHaveCount(0); expect(await garage(page)).toEqual([[[300, '2026-11-22']], 0]); }
  await page.locator('.sin-rembours-open').last().click(); const saisir = async (m, d) => { await page.fill('#sin-remb-montant', m); await page.fill('#sin-remb-date', d); await page.selectOption('#sin-remb-dest', 'garage'); await page.click('.sin-remb-save'); };
  await saisir('100', '2026-11-25'); await expect.poll(async () => (await garage(page))[0].length).toBe(2); await expect(dlg(page)).toHaveCount(0);
  await saisir('300', '2026-11-26'); await dlg(page).getByText('Oui, le même').click(); await expect(dlg(page)).toHaveCount(0); expect((await garage(page))[0].length).toBe(2);   // même montant, autre date : la main pose aussi la question
  await saisir('300', '2026-11-26'); await dlg(page).getByText('Non, un paiement en plus').click(); await expect.poll(() => total(page)).toBe(0);
});

test('5. Plusieurs paiements du même montant : la question les montre tous, le plus proche d’abord ; « en plus » ajoute vraiment', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], ACCORD({ pecConfirmee: 2000, versements: [GAR(300, '2026-11-10'), GAR(300, '2026-11-20')] })); await aller(page, '/pages/sinistres.html');
  await courrier(page, { paiementGarage: 300, datePaiementGarage: '2026-11-22' }); await expect(dlg(page)).toContainText(/300,00\s€ du 20 nov[^•]*• 300,00\s€ du 10 nov[^•]*300,00\s€ du 22 nov[^•]*l’un d’eux/); await dlg(page).getByText('Oui, le même').click(); await expect(page.locator('#sin-valid-ov')).toHaveCount(0); expect((await garage(page))[0].length).toBe(2);
  await courrier(page, { paiementGarage: 300, datePaiementGarage: '2026-11-22' }); await dlg(page).getByText('Non, un paiement en plus').click(); await expect.poll(async () => (await garage(page))[0].length).toBe(3); await expect(dlg(page)).toHaveCount(0); expect(await total(page)).toBe(1100);
});
test('5. Versement et champ « PEC payée au garage » du même montant : une seule question, « en plus » ajoute vraiment', async ({ page, context }) => {
  await base(context, [SIN('s1', 1)], ACCORD({ pecConfirmee: 2000, pecGarage: 300, versements: [GAR(300, '2026-11-10')] })); await aller(page, '/pages/sinistres.html'); expect(await total(page)).toBe(1400);
  await courrier(page, { paiementGarage: 300, datePaiementGarage: '2026-11-22' }); await expect(dlg(page)).toContainText('dans « PEC payée au garage »'); await dlg(page).getByText('Non, un paiement en plus').click(); await expect.poll(() => garage(page)).toEqual([[[300, '2026-11-10'], [300, '2026-11-22']], 300]); await expect(dlg(page)).toHaveCount(0); expect(await total(page)).toBe(1100);
});

// ───── 6. Date du sinistre ─────
// Ana a rendu le véhicule 1 le 10/11 ; Bob l'a depuis. Accident du 05/11 (déclaration sans montant), facture du 10/12.
const AFF = (id, veh, conducteur, debut, fin) => ({ id, societe: S, veh_id: veh, ordre: id, conducteur, debut, fin, extra: {}, deleted_at: null });
const COND = ['Ana', 'Bob'].map((p) => ({ key: p.toLowerCase() + '-test', name: p, prenom: p, nom: 'TEST', manuel: true, societe: S }));
const MONDE = { vehicules: [V(1, { chauffeur: 'Bob TEST' }), V(2)], conducteurs: COND, vehicle_assignments: [AFF(1, 'V1', 'Ana TEST', '2026-01-01', '2026-11-10'), AFF(2, 'V1', 'Bob TEST', '2026-11-11', null)] };
const ACCIDENT = () => [SIN('s1', 1, { date: '2026-11-05', montantTTC: null }), SIN('s2', 1, { date: '2026-12-10', fournisseur: 'Garage Test' })], GROUPE = (o = {}) => ({ sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' }, sinistreStatut: { grp_1: 'attente' }, ...o });
const lisible = (b) => { let s = b.toString('latin1'); for (let i = 0; (i = b.indexOf('stream', i)) >= 0; i += 6) { const d = b[i + 6] === 13 ? i + 8 : i + 7; try { s += inflateSync(b.subarray(d)).toString('latin1'); } catch (e) { /* pas compressé */ } } return s; };
const feuilles = (x) => { let s = ''; for (let i = 0; (i = x.indexOf('PK\u0003\u0004', i, 'latin1')) >= 0; i += 4) { const n = x.readUInt16LE(i + 26), d = i + 30 + n + x.readUInt16LE(i + 28), c = x.subarray(d, d + x.readUInt32LE(i + 18)); s += (x.readUInt16LE(i + 8) ? inflateRawSync(c) : c).toString('utf8'); } return s; };
const textes = (b) => [...lisible(b).matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)].map((m) => m[1].replace(/\\/g, '')).join(' ');
async function exporter(page, fmt) {
  await page.waitForTimeout(1300);   // bouton protégé 1,2 s contre le double clic
  if (!(await page.locator('#fp-xc-do').isVisible())) await page.locator('#sin-io-mount .fp-export-btn').click();
  await page.locator('.fp-xc-card[data-fmt="' + fmt + '"]').click();
  if (fmt !== 'pdf') { const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#fp-xc-do').click()]); const x = readFileSync(await d.path()); return net(fmt === 'csv' ? x.toString('utf8') : feuilles(x)); }
  await page.evaluate(() => { window.__pdf = null; const o = URL.createObjectURL; URL.createObjectURL = (b) => { if (b && b.type === 'application/pdf') window.__pdf = b; return o.call(URL, b); }; });
  await page.locator('#fp-xc-do').click(); await page.waitForFunction(() => window.__pdf, null, { timeout: 15000 });
  return textes(Buffer.from(await page.evaluate(async () => [...new Uint8Array(await window.__pdf.arrayBuffer())])));
}
const dater = async (page, d) => { await page.locator('[data-sin-date]').click(); await page.locator('[data-sin-date] input').fill(d); if (!d) await page.locator('[data-sin-date] input').press('Enter'); };   // une date complète s'enregistre toute seule
const dates = (page) => page.evaluate(() => FP_DATA.factures.map((f) => f.date).sort());

for (const [nom, profil] of PROFILS) test('6. Date du sinistre : même date et même conducteur partout, sans toucher la facture (' + nom + ')', async ({ page, context }) => {
  const b = await base(context, ACCIDENT(), GROUPE(), { profil, tables: MONDE }); await aller(page, '/pages/sinistres.html');
  await expect(page.locator('.sin-mini')).toContainText(/0?5 nov.*à confirmer · Ana/); await fiche(page, 'grp_1', 'histo'); const tete = page.locator('.sin-hero-meta');
  await expect(tete).toContainText(/0?5 nov.*à confirmer/); await expect(tete).toContainText('Ana'); await expect(tete).toContainText('SIN-ZZ101ZZ-261105');
  await dater(page, '2026-11-20'); await expect(tete).toContainText('20 nov'); await expect(tete).not.toContainText('à confirmer'); await expect(tete).toContainText('Bob'); expect(await dates(page)).toEqual(['2026-11-05', '2026-12-10']);
  await expect.poll(() => datesEnBase(b)).toEqual({ grp_1: '2026-11-20' }); expect(b.table('factures').map((f) => f.date).sort(), 'factures en base').toEqual(['2026-11-05', '2026-12-10']);
  await aller(page, '/pages/sinistres.html'); await expect(page.locator('.sin-mini')).toContainText(/20 nov.* · Bob/);
  expect(await page.evaluate(() => [FP.assistant._toolSinistres({ conducteur: 'Bob', periode: 'novembre 2026' }).count, FP.assistant._toolSinistres({ conducteur: 'Ana' }).count, FP.sinistresDeConducteur('bob-test', FP_DATA.factures).map((x) => x.date)])).toEqual([1, 0, ['2026-11-20']]);
  await aller(page, '/pages/statistiques.html'); await expect(page.locator('#sin-detail')).toHaveText(/Bob TEST · 1 accident/);
});

test('6. Exports CSV, Excel et PDF : la date de la fiche, « à confirmer » tant qu’elle n’est pas saisie', async ({ page, context }) => {
  await base(context, ACCIDENT(), GROUPE(), { tables: MONDE }); await aller(page, '/pages/sinistres.html');
  for (const f of ['csv', 'xlsx', 'pdf']) { const x = await exporter(page, f); expect(x, f).toContain('05/11/2026 (à confirmer)'); expect(x, f).toContain('Ana'); expect(x, f).not.toContain('10/12/2026'); }
  await aller(page, '/pages/sinistres.html'); await fiche(page, 'grp_1', 'histo'); await dater(page, '2026-11-20'); await expect(page.locator('.sin-hero-meta')).toContainText('20 nov'); await page.locator('.sin-detail-back').first().click();
  for (const f of ['csv', 'xlsx', 'pdf']) { const x = await exporter(page, f); expect(x, f).toContain('20/11/2026'); expect(x, f).not.toContain('à confirmer'); expect(x, f).toContain('Bob'); expect(x, f).not.toContain('05/11/2026'); }
});

test('6. Rapport PDF et filtre par période : date du sinistre, jamais celle de la facture', async ({ page, context }) => {
  await base(context, ACCIDENT(), GROUPE({ sinistreDates: { grp_1: '2026-11-20' } }), { tables: MONDE });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 'grp_1', 'histo'); const [d] = await Promise.all([page.waitForEvent('download'), page.locator('[data-sin-pdf]').click()]), x = textes(readFileSync(await d.path())); expect(d.suggestedFilename()).toContain('2026-11-20'); expect(x).toContain('SIN-ZZ101ZZ-20261120'); expect(x).toContain('Bob TEST'); expect(x).toMatch(/20 nov/);
  // période : l'accident est en novembre, la facture de décembre n'y change rien
  await aller(page, '/pages/sinistres.html'); await page.fill('#filter-from', '2026-12-01'); await page.locator('#filter-from').dispatchEvent('change'); await expect(page.locator('.sin-mini')).toHaveCount(0);
  await page.fill('#filter-from', '2026-11-20'); await page.locator('#filter-from').dispatchEvent('change'); await page.fill('#filter-to', '2026-11-20'); await page.locator('#filter-to').dispatchEvent('change'); await expect(page.locator('.sin-mini')).toHaveCount(1);
});

test('6. Confirmer d’un clic, effacer, corriger le document à part ; conducteur confirmé prioritaire ; date future refusée', async ({ page, context }) => {
  await base(context, [SIN('s1', 1, { date: '2026-11-05' })], { sinistreStatut: { s1: 'attente' } }, { tables: MONDE }); await aller(page, '/pages/sinistres.html'); await fiche(page, 's1', 'histo'); const date = page.locator('[data-sin-date]'), ass = async () => (await reglage(page, 'sinistreAssurance')).s1 || {}, jour = async () => (await reglage(page, 'sinistreDates')).s1;
  await page.locator('.sin-date-ok').click(); await expect(date).toHaveText(/^0?5 nov/); await expect(date).not.toContainText('confirmer'); expect(await jour()).toBe('2026-11-05'); expect(await ass()).toEqual({});
  const doc = page.locator('[data-sin-edit="s1"][data-fld="date"]'); await doc.click(); await doc.locator('input').fill('2026-12-10'); await expect.poll(() => dates(page)).toEqual(['2026-12-10']); await expect(date).toHaveText(/^0?5 nov/);
  await onglets(page, 'assurance'); await page.locator('.sin-cond-confirm').click(); await expect.poll(async () => (await ass()).conducteur).toContain('Ana'); await onglets(page, 'histo');
  await dater(page, '2026-11-20'); await expect(page.locator('.sin-hero-meta')).toContainText('Ana'); await expect(page.locator('body')).toContainText('Conducteur confirmé gardé');
  await dater(page, '2099-01-01'); await expect(page.locator('body')).toContainText('ne peut pas être dans le futur'); await expect(date).toContainText('20 nov');
  await dater(page, ''); await expect(date).toContainText(/10 déc.*à confirmer/); expect(await jour()).toBe(undefined);
});

test('6. La date suit l’incident : associer, choisir entre deux dates, Annuler, détacher, supprimer puis restaurer', async ({ page, context }) => {
  const R = { sinistreDates: { s1: '2026-10-01', s2: '2026-10-09' } }, b = await base(context, [SIN('s1', 1), SIN('s2', 1, { date: '2026-11-05' })], R, { tables: MONDE });
  await aller(page, '/pages/sinistres.html'); await fiche(page, 's1', 'histo'); const tete = page.locator('.sin-hero-meta'), associer = async () => { if (!(await page.locator('.sin-assoc-pick').isVisible())) await page.locator('[data-sin-assoc]').click(); await page.locator('.sin-assoc-pick').selectOption('s2'); await page.locator('[data-sin-assoc-ok]').click(); };
  await associer(); await expect(dlg(page)).toContainText('Quelle date du sinistre'); await page.keyboard.press('Escape'); await expect(dlg(page)).toHaveCount(0); expect(await reglage(page, 'sinistreGroupes')).toEqual({});
  await associer(); await dlg(page).getByText('9 oct').last().click(); await expect(tete).toContainText('9 oct'); await page.getByText('↶ Annuler').first().click(); await expect.poll(() => reglage(page, 'sinistreDates')).toEqual(R.sinistreDates); await expect(tete).toContainText(/0?1 oct/);
  await associer(); await dlg(page).getByText('9 oct').last().click(); await expect(tete).toContainText('9 oct'); await page.locator('[data-sin-detach="s2"]').click(); await expect(tete).toContainText(/0?1 oct/); expect(await reglage(page, 'sinistreDates')).toEqual(R.sinistreDates);
  await page.locator('[data-sin-del="s1"]').click(); await dlg(page).locator('.fp-dlg-ok').click(); await expect.poll(() => b.table('factures').length).toBe(1); await page.waitForTimeout(400); expect(await page.evaluate(() => FP.trash.restore(FP.trash.list()[0].id))).toBe(true); await page.waitForTimeout(400);
  await aller(page, '/pages/sinistres.html'); await expect(page.locator('.sin-mini[data-sel="s1"]')).toContainText(/0?1 oct/);
});

for (const [cas, prefill, geste, dates] of [['saisie', {}, async (p) => p.locator('#sd-date').fill('2026-11-05'), '2026-11-05'], ['lue dans la déclaration du conducteur', { date: '2026-11-05', dateSure: true }, null, '2026-11-05'], ['du jour, jamais touchée', {}, null, undefined]])
  test('6. Nouveau sinistre déclaré, date ' + cas + (dates ? ' : confirmée, conducteur de ce jour-là' : ' : « à confirmer », aucun conducteur figé'), async ({ page, context }) => {
    const b = await base(context, [], {}, { tables: MONDE }); await aller(page, '/pages/sinistres.html'); await page.evaluate((o) => FP_openSinDeclare({ immat: 'ZZ-101-ZZ', desc: 'Choc', ...o }), prefill); if (geste) await geste(page);
    await expect(page.locator('#sd-date-note'))[dates ? 'toBeHidden' : 'toBeVisible'](); await page.locator('#sin-declare-ok').click(); await expect.poll(() => b.table('factures').length).toBe(1); const id = b.table('factures')[0].id.split('@')[0];
    await expect.poll(() => enBase(b, 'sinistreStatut')[id]).toBe('attente'); await page.waitForTimeout(500); expect(datesEnBase(b)[id]).toBe(dates); expect((enBase(b, 'sinistreAssurance')[id] || {}).conducteur).toBe(dates ? 'Ana TEST' : undefined);
    await expect(page.locator('.sin-mini')).toContainText(dates ? 'Ana' : /à confirmer · Bob/);
  });

// Deux postes affichés, chacun enregistre le sien : rien ne disparaît.
async function deuxPostes(browser, baseURL, profil, factures) {
  const o = { baseURL, serviceWorkers: 'block' }, ici = await browser.newContext(o), la = await browser.newContext(o), b = await base(ici, factures, { sinistreStatut: { s1: 'attente', s2: 'attente' }, sinistreAssurance: { s1: { numeroDossier: 'REF' } } }, { profil });
  await installerFausseBase(la, { base: b, profil, utilisateur: { id: 'uid-2', email: 'b2@exemple.test' }, active: S }); const p = await ici.newPage(), q = await la.newPage(); for (const x of [p, q]) await aller(x, '/pages/sinistres.html'); return { b, p, q };
}
const verser = async (page, m) => { await onglets(page, 'fin'); await page.locator('.sin-rembours-open').last().click(); await page.fill('#sin-remb-montant', m); await page.click('.sin-remb-save'); };
for (const [nom, profil] of PROFILS) test('6. Deux postes : une date et un versement sur le même sinistre, dans les deux sens ; deux dates sur deux sinistres (' + nom + ')', async ({ browser, baseURL }) => {
  const { b, p, q } = await deuxPostes(browser, baseURL, profil, [SIN('s1', 1), SIN('s2', 2)]); await fiche(p, 's1', 'histo'); await fiche(q, 's1', 'histo');
  const verses = () => (enBase(b, 'sinistreAssurance').s1.versements || []).map((v) => v.montant), jours = () => datesEnBase(b);
  await dater(p, '2026-10-01'); await expect.poll(() => jours().s1).toBe('2026-10-01'); await verser(q, '150'); await expect.poll(verses).toEqual([150]); expect(jours()).toEqual({ s1: '2026-10-01' });   // date, puis versement
  await q.click('#sin-remb-close'); await verser(q, '50'); await expect.poll(verses).toEqual([150, 50]); await dater(p, '2026-10-02'); await expect.poll(() => jours().s1).toBe('2026-10-02'); expect(verses()).toEqual([150, 50]);   // versement, puis date
  await q.click('#sin-remb-close'); await q.locator('.sin-detail-back').first().click(); await fiche(q, 's2', 'histo'); await dater(q, '2026-10-05'); await expect.poll(jours).toEqual({ s1: '2026-10-02', s2: '2026-10-05' });
  await aller(q, '/pages/sinistres.html'); await expect(q.locator('.sin-mini[data-sel="s1"]')).toContainText(/0?2 oct/); await expect(q.locator('.sin-mini[data-sel="s2"]')).toContainText(/0?5 oct/); expect((await reglage(q, 'sinistreAssurance')).s1.numeroDossier).toBe('REF');
  await q.context().close(); await p.context().close();
});
test('6. Sauvegarde puis restauration des réglages : les dates effacées depuis reviennent ; la dernière date peut être effacée', async ({ page, context }) => {
  const b = await base(context, [SIN('s1', 1), SIN('s2', 2)], { sinistreDates: { s1: '2026-10-01', s2: '2026-10-05' } }); await aller(page, '/pages/sinistres.html'); const copie = await page.evaluate(() => JSON.stringify(FP.settings.get()));
  for (const id of ['s1', 's2']) { await fiche(page, id, 'histo'); await dater(page, ''); await expect(page.locator('[data-sin-date]')).toContainText('à confirmer'); await page.locator('.sin-detail-back').first().click(); } await expect.poll(() => datesEnBase(b)).toEqual({});
  await page.evaluate((c) => { FP.restaurerReglages(JSON.parse(c)); }, copie); await expect.poll(() => datesEnBase(b)).toEqual({ s1: '2026-10-01', s2: '2026-10-05' });
});

test('6. Accidents : même nombre dans les Statistiques, le score et la fiche du conducteur ; un score par conducteur ne recalcule pas tous les dossiers', async ({ page, context }) => {
  const F = [SIN('s1', 1, { date: '2026-10-01' }), SIN('s2', 1, { date: '2026-10-04' }), ...Array.from({ length: 60 }, (_, i) => SIN('x' + i, 2))]; await base(context, F, {}, { tables: MONDE });
  await aller(page, '/pages/statistiques.html'); await expect(page.locator('#sin-detail')).toContainText('Ana TEST · 1 accident'); await page.selectOption('#filter-annee', '2026'); await expect(page.locator('#sin-regle')).toHaveText('Accidents : survenus en 2026 (date du sinistre). Coût : factures de 2026.');
  const r = await page.evaluate(() => { const vrai = FP.sinistreFin; let n = 0; FP.sinistreFin = function () { n++; return vrai.apply(this, arguments); }; const raisons = FP.santeConducteur({ key: 'ana-test', amendes: [] }, FP_DATA).raisons; for (let i = 0; i < 80; i++) FP.santeConducteur({ key: 'c' + i, amendes: [] }, FP_DATA); FP.sinistreFin = vrai; return { raisons, n }; });
  expect(r.raisons).toEqual(['1 sinistre']); expect(r.n, 'dossiers calculés').toBeLessThan(200);
  const fiche1 = async () => { await aller(page, '/pages/conducteurs.html?cond=ana-test'); return page.locator('.fiche-stat', { hasText: 'Accidents' }); }; await expect((await fiche1()).locator('.kpi-value')).toHaveText('1'); await expect(page.locator('.fiche-stat', { hasText: 'Accidents' })).toContainText('2 dossiers');
  // la mémoire n'est jamais périmée, même dans le même traitement
  expect(await page.evaluate(() => { const n = () => FP.accidentsSinistres(FP.sinistresDeConducteur('ana-test', FP_DATA.factures)).length, s = FP.settings.get(), r = [n()]; s.sinistreDates = { s1: '2026-10-01', s2: '2026-10-04' }; FP.settings.save(s); r.push(n()); FP_DATA.factures.splice(FP_DATA.factures.findIndex((f) => f.id === 's2'), 1); r.push(n()); return r; })).toEqual([1, 2, 1]);
  await page.waitForTimeout(500); await aller(page, '/pages/conducteurs.html?cond=ana-test'); await expect(page.locator('.fiche-stat', { hasText: 'Accidents' }).locator('.kpi-value')).toHaveText('2');
});

test('6. Coûts par mois et par année : la date du sinistre n’en change aucun', async ({ page, context }) => {
  const F = [...ACCIDENT(), SIN('s3', 2, { date: '2026-01-15', montantTTC: 500 }), SIN('s4', 2, { date: '2025-12-20', montantTTC: 200 })]; await base(context, F, GROUPE({ sinistreGroupes: { s1: 'grp_1', s2: 'grp_1', s3: 'grp_2', s4: 'grp_2' } }), { tables: MONDE });
  const lire = async () => {
    const r = {}; await aller(page, '/pages/sinistres.html'); r.parAn = net(await page.locator('#cp-years').innerText()); r.reste = net(await page.locator('#kpi-reste').innerText()); r.cout = net(await page.locator('#kpi-cout').innerText()); r.eco = net(await page.locator('#fs-eco').innerText());
    r.calculs = await page.evaluate(() => ({ mois: ['2025-12', '2026-01', '2026-10', '2026-11', '2026-12'].map((m) => FP.coutCompletFlotte(m).postes.find((p) => p.key === 'sinistres').montant), annee: FP_DATA.vehicules.map((v) => ['2025', '2026'].map((a) => FP.coutExploitAnnee(v, a))), assistant: ['2025', '2026'].map((a) => FP.assistant._toolSinistres({ periode: a }).reste_a_charge_eur), factures: FP_DATA.factures.map((f) => f.id + f.date).sort() }));
    await aller(page, '/pages/statistiques.html'); r.stats = [net(await page.locator('#kpi-sin-cout').innerText())]; for (const a of ['2025', '2026']) { await page.selectOption('#filter-annee', a); r.stats.push(net(await page.locator('#kpi-sin-cout').innerText())); }
    await aller(page, '/pages/budget.html'); r.budget = (net(await page.locator('main').innerText()).match(/Sinistres \(reste à charge\).{0,60}/) || [''])[0]; return r;
  };
  const avant = await lire(); expect(avant.calculs.mois).toEqual([200, 500, 0, 0, 1000]); expect(avant.calculs.annee).toEqual([[0, 1000], [200, 500]]); expect(avant.stats).toEqual(['1 700 €', '200 €', '1 500 €']); expect(avant.calculs.assistant).toEqual([200, 1500]); expect(avant.parAn).toMatch(/2025.*0 €|2026/);
  await page.evaluate(() => { const s = FP.settings.get(); s.sinistreDates = { grp_1: '2025-10-03', grp_2: '2024-05-05' }; FP.settings.save(s); }); await page.waitForTimeout(600);
  expect(await lire()).toEqual(avant);
  // Page Sinistres filtrée : la période est celle du SINISTRE (règle du propriétaire), et l'écran le dit.
  await aller(page, '/pages/sinistres.html'); await expect(page.locator('#per-regle')).toBeHidden(); const an = async (a) => { await page.selectOption('#filter-annee', a); return [net(await page.locator('#kpi-total').innerText()), net(await page.locator('#kpi-cout').innerText()), net(await page.locator('#fs-facture').innerText())]; };
  expect(await page.locator('#filter-annee option').allInnerTexts()).toEqual(['Toutes années', '2025', '2024']); expect(await an('2025')).toEqual(['1', '1 000 €', '1 000 €']); expect(await an('2024')).toEqual(['1', '700 €', '700 €']);
  await expect(page.locator('#per-regle')).toContainText('survenus pendant la période. Les coûts par mois et par année suivent la date des factures.'); await expect(page.locator('#fs-scope')).toHaveText('sinistres survenus sur la période'); expect(net(await page.locator('#cp-years').innerText())).toBe(avant.parAn);
});

// ───── 12. Menus visibles ─────
for (const [nom, profil] of PROFILS) test('12. « Suivi remboursement » dans « Suivi financier » et « Associer » dans « Documents » : les mêmes que dans « Historique » (' + nom + ')', async ({ page, context }) => {
  await base(context, [SIN('s1', 1), SIN('s2', 1, { date: '2026-11-05' })], { sinistreStatut: { s1: 'attente', s2: 'attente' } }, { profil }); await aller(page, '/pages/sinistres.html'); await fiche(page, 's1'); const menu = page.locator('.sin-stat');
  await expect(menu).toBeVisible(); await expect(menu).toHaveValue('attente'); await menu.selectOption('refuse'); await expect(page.locator('.sin-hero-chip')).toContainText('Refusé'); await onglets(page, 'histo'); await expect(menu).toHaveCount(1); await expect(menu).toHaveValue('refuse');
  await menu.selectOption('attente'); await onglets(page, 'fin'); await expect(menu).toHaveValue('attente');
  await onglets(page, 'docs'); await page.getByRole('button', { name: 'Associer un autre sinistre' }).click(); await page.locator('.sin-assoc-pick').selectOption('s2'); await page.locator('[data-sin-assoc-ok]').click(); await expect.poll(async () => Object.keys(await reglage(page, 'sinistreGroupes')).sort()).toEqual(['s1', 's2']); await expect(page.locator('.sin-detail')).toBeVisible();
});

test('12. Téléphone, clair et sombre : rien ne déborde, avec une longue description', async ({ page, context }, info) => {
  await page.setViewportSize({ width: 390, height: 844 }); await base(context, [...ACCIDENT(), SIN('s3', 1, { description: 'Choc arrière sur le parking du supermarché avec une très longue description' })], GROUPE(), { tables: MONDE });
  await aller(page, '/pages/sinistres.html'); const large = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); expect(await large()).toBeLessThanOrEqual(0); await page.evaluate(() => document.querySelector('[data-sel="grp_1"]').click()); await page.locator('[data-sin-open="grp_1"]').first().click();
  for (const theme of ['clair', 'sombre']) { await page.evaluate((s) => [document.documentElement, document.body].forEach((e) => e.classList.toggle('fp-dark', s)), theme === 'sombre');
    for (const o of ['fin', 'docs', 'histo']) { await onglets(page, o); if (o === 'docs') await page.locator('[data-sin-assoc]').click(); await page.locator('.sin-dtabs').scrollIntoViewIfNeeded(); expect(await large(), theme + ' ' + o).toBeLessThanOrEqual(0); await page.locator('.sin-det-card').last().screenshot({ path: info.outputPath(theme + '-' + o + '.png') }); }
    await page.locator('.sin-hero').screenshot({ path: info.outputPath(theme + '-tete.png') }); }
});

test('Société vide (admin) : aucune erreur, tout à zéro', async ({ page, context }) => {
  await installerFausseBase(context, { profil: compte('SOC-V', 'admin'), tables: { app_settings: [{ id: 'SOC-V', data: { societe: { nom: 'SOC-V' } } }] } });
  await aller(page, '/pages/sinistres.html'); await expect(page.locator('#kpi-total')).toHaveText('0'); expect(await page.evaluate(() => [FP.sinistresDossiers(FP_DATA.factures), FP.sinistreDate('x')])).toEqual([[], { date: '', aConfirmer: true }]);
  await aller(page, '/pages/statistiques.html'); await expect(page.locator('#kpi-sin-nb')).toHaveText('0');
});
