// CONTRE-AUDIT DU 29/12 — import de justificatifs sans catégorie lue ; ancien lien « mot de passe oublié » jamais gardé hors ligne. Données 100 % inventées.
const { test, expect } = require('@playwright/test');
const http = require('http'), path = require('path'), { readFile } = require('fs/promises');
const { installerFausseBase, compte } = require('./fixtures/fausse-base');
const S = 'ESSAI-A';
const PDF = (() => { const o = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>']; let t = '%PDF-1.4\n'; const p = o.map((x, i) => { const d = t.length; t += (i + 1) + ' 0 obj' + x + 'endobj\n'; return d; }), x = t.length; return Buffer.from(t + 'xref\n0 4\n0000000000 65535 f \n' + p.map((d) => String(d).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer<</Size 4/Root 1 0 R>>\nstartxref\n' + x + '\n%%EOF'); })();

test('import en lot : sans catégorie lue, une note TotalEnergies va en « Carburant » ; une catégorie lue ou écrite est respectée', async ({ page, context }) => {
  const base = await installerFausseBase(context, { profil: compte(S, 'gestionnaire'), tables: { factures: [] } });
  await page.goto('/pages/factures.html?tab=notesfrais'); await page.waitForFunction(() => window.FP && FP.baseLue && FP.baseLue());
  await page.evaluate(() => {
    const lu = { a: { fournisseur: 'TotalEnergies A6', categorie: null }, b: { fournisseur: 'TotalEnergies A6', categorie: 'lavage' }, c: { fournisseur: 'Total Relais', categorie: '' }, d: { fournisseur: 'Sanef' }, e: { fournisseur: 'Papeterie Exemple', categorie: null }, f: { fournisseur: 'TotalEnergies A6', categorie: 'autre' }, g: { fournisseur: 'TotalEnergies A6', categorie: 'null' } };
    FP.scanIA = async (f) => ({ date: '2026-12-0' + (f.name.charCodeAt(0) - 96), montantTTC: 10 + f.name.charCodeAt(0), ...lu[f.name[0]] }); FP.uploadScan = async () => 'https://exemple.test/x';
    window.XLSX = { read: (b) => ({ SheetNames: ['a'], Sheets: { a: new TextDecoder().decode(b) } }), utils: { sheet_to_json: (t) => t.trim().split('\n').map((l) => l.split(';')) } };   // la vraie bibliothèque vient d'Internet : lecteur minimal
  });
  const pdf = (n) => ({ name: n + '.pdf', mimeType: 'application/pdf', buffer: Buffer.from(PDF) });
  const csv = { name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('date;montant ttc;categorie;libelle\n10/12/2026;31;;Plein TotalEnergies\n11/12/2026;32;Divers;TotalEnergies\n12/12/2026;33;Parking;TotalEnergies\n') };
  await page.setInputFiles('#nf-import-file', [...'abcdefg'].map(pdf).concat(csv, { name: 'zz-abime.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })); await expect(page.locator('#nf-import-status')).toContainText('Import terminé : 10 note', { timeout: 20000 }); await expect(page.locator('#nf-import-refuses li')).toHaveText([/^zz-abime\.pdf : .*abîmé/]);
  await expect.poll(() => base.table('factures').length).toBe(10);
  const cat = Object.fromEntries(base.table('factures').map((f) => [Number(f.montant_ttc), f.categorie]));
  expect(cat).toEqual({ 107: 'carburant', 108: 'lavage', 109: 'carburant', 110: 'peage', 111: 'autre', 112: 'autre', 113: 'carburant', 31: 'carburant', 32: 'autre', 33: 'parking' });
});

test('ancien lien « mot de passe oublié » (#access_token) : jamais gardé dans le cache, et la page s\'ouvre encore sans réseau', async ({ browser }) => {
  const T = { html: 'text/html', js: 'application/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json', png: 'image/png' }; let coupe = false;
  const s = http.createServer(async (q, r) => { if (coupe) return q.socket.destroy(); try { const n = new URL(q.url, 'http://x').pathname, b = await readFile(path.join(process.cwd(), path.normalize(n))); r.writeHead(200, { 'content-type': (T[path.extname(n).slice(1)] || 'application/octet-stream') + '; charset=utf-8' }); r.end(b); } catch (e) { r.writeHead(404); r.end(); } });
  await new Promise((f) => s.listen(0, '127.0.0.1', f));
  const c = await browser.newContext({ baseURL: 'http://127.0.0.1:' + s.address().port, serviceWorkers: 'allow' }); await installerFausseBase(c, { profil: compte(S, 'admin'), tables: {} }); const p = await c.newPage();
  const cles = () => p.evaluate(async () => { const r = []; for (const k of await caches.keys()) for (const q of await (await caches.open(k)).keys()) r.push(q.url); return r; });
  await p.goto('/index.html'); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForFunction(() => !!navigator.serviceWorker.controller); await expect.poll(async () => (await cles()).some((u) => /login\.html$/.test(u))).toBe(true);
  const lien = '/login.html#access_token=jeton-secret-1&refresh_token=jeton-secret-2&type=recovery'; await p.goto(lien); await expect(p).toHaveTitle(/^Connexion/); await p.waitForTimeout(800);
  expect((await cles()).filter((u) => /jeton-secret|access_token|refresh_token/.test(u))).toEqual([]);
  await p.goto('/pages/manuel.html#s-params'); await expect.poll(async () => (await cles()).filter((u) => /manuel\.html/.test(u))).toEqual([expect.stringMatching(/manuel\.html$/)]);   // une ancre ne crée pas une 2e copie
  coupe = true; s.closeAllConnections(); await p.goto('about:blank'); await p.goto(lien); await expect(p).toHaveTitle(/^Connexion/);
  await c.close(); s.close();
});

test('sinistre facturé en décembre puis en janvier : le reste à charge est compté une fois (rapport, budget, statistiques, assistant)', async ({ page, context }) => {
  const F = (id, date, montant_ttc) => ({ id, societe: S, type: 'sinistre', date, montant_ttc, vehicule_immat: 'ZZ-101-ZZ', fournisseur: 'Garage Test', description: 'Réparation' });
  await installerFausseBase(context, { profil: compte(S, 'admin'), tables: { vehicules: [{ id: 'V1', societe: S, immatriculation: 'ZZ-101-ZZ', marque: 'Test', modele: 'Un' }], factures: [F('s1', '2025-12-10', 600), F('s2', '2026-01-15', 400)], settings_items: Object.entries({ sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' }, sinistreStatut: { grp_1: 'attente' }, sinistreAssurance: { grp_1: { versements: [{ date: '2026-02-01', montant: 300 }] } } }).flatMap(([collection, m]) => Object.entries(m).map(([cle, valeur]) => ({ societe: S, collection, cle, valeur }))) } });
  const pret = () => page.waitForFunction(() => window.FP && FP.baseLue && FP.baseLue() && FP_DATA.factures.length === 2);
  await page.goto('/pages/rapport.html'); await pret();
  expect(await page.evaluate(() => ['2025-12', '2026-01', '2026-02'].map((m) => FP.rapportMensuel(m).coutComplet.postes.find((p) => p.key === 'sinistres').montant))).toEqual([420, 280, 0]);
  expect(await page.evaluate(() => ['2025', '2026'].map((a) => FP.assistant._toolSinistres({ periode: a }).reste_a_charge_eur))).toEqual([420, 280]);
  await page.goto('/pages/budget.html'); await pret(); await expect(page.locator('#bud-tbody tr', { has: page.locator('[data-key="sinistres"]') })).toContainText(/280\s€/);
  await page.goto('/pages/statistiques.html'); await pret(); const c = page.locator('#kpi-sin-cout'); await page.selectOption('#filter-annee', '2025'); await expect(c).toHaveText(/^420\s€/); await page.selectOption('#filter-annee', '2026'); await expect(c).toHaveText(/^280\s€/); await page.selectOption('#filter-annee', 'all'); await expect(c).toHaveText(/^700\s€/);
});

const reglages = (r) => Object.entries(r).flatMap(([collection, m]) => Object.entries(m).map(([cle, valeur]) => ({ societe: S, collection, cle, valeur })));
const LUE = (page, n) => page.waitForFunction((k) => window.FP && FP.baseLue && FP.baseLue() && FP_DATA.factures.length === k, n);
test('sinistre remboursé en partie, facturé sur deux ans : la fiche véhicule, le conducteur, les Statistiques et l\'alerte de budget disent le même montant', async ({ page, context }) => {
  const an = String(new Date().getFullYear()), av = String(an - 1), SIN = (id, date) => ({ id, societe: S, type: 'sinistre', date, montantTTC: 1000, vehiculeImmat: 'ZZ-101-ZZ', fournisseur: 'Garage Test', description: 'Choc' });
  await installerFausseBase(context, { profil: compte(S, 'admin'), tables: { vehicules: [{ id: 'V1', societe: S, immat: 'ZZ-101-ZZ', marque: 'Test', modele: 'Un', statut: 'actif' }], factures: [SIN('s1', av + '-11-10'), SIN('s2', an + '-01-05')], app_settings: [{ id: S, data: { societe: { nom: S }, budgets: { V1: 800 } } }],
    settings_items: reglages({ sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' }, sinistreStatut: { grp_1: 'partiel' }, sinistreAssurance: { grp_1: { conducteur: 'Ana TEST', versements: [{ date: an + '-01-06', montant: 600 }] } } }) } });
  await page.goto('/pages/vehicules.html?veh=V1'); await LUE(page, 2);
  const r = await page.evaluate(([a, b]) => ({ ans: [a, b].map((y) => FP.coutExploitAnnee(FP_DATA.vehicules[0], y)), chrono: FP.timelineConducteur({ key: FP.condGroupKey('Ana TEST'), name: 'Ana TEST', amendes: [] }, FP_DATA).filter((e) => e.cat === 'sinistre').map((e) => e.montant), budget: FP.buildAlertes(FP_DATA).filter((x) => x.categorie === 'Budget').length }), [av, an]);
  expect(r).toEqual({ ans: [700, 700], chrono: [1400], budget: 0 }); await expect(page.locator('#drawer')).toContainText(new RegExp(an + '\\s*700\\s€')); await expect(page.locator('#drawer')).toContainText(/1[\s\u202f]?400\s€/);
  await page.goto('/pages/statistiques.html'); await LUE(page, 2); await expect.poll(() => page.evaluate(() => { const c = window.Chart && Chart.getChart('typeChart'); return c ? c.data.datasets[0].data.reduce((x, y) => x + y, 0) : null; })).toBe(1400);
});
test('sinistre : une date saisie pendant qu\'un autre poste associe le dossier reste visible ; une déclaration sans rien d\'autre ne crée pas de dossier vide', async ({ page, context }) => {
  const SIN = (id, date) => ({ id, societe: S, type: 'sinistre', date, montantTTC: 1000, vehiculeImmat: 'ZZ-101-ZZ', fournisseur: 'Garage Test', description: 'Choc ' + id });
  const b = await installerFausseBase(context, { profil: compte(S, 'admin'), tables: { vehicules: [{ id: 'V1', societe: S, immat: 'ZZ-101-ZZ', marque: 'Test', modele: 'Un', statut: 'actif', chauffeur: 'Ana TEST' }], factures: [SIN('s1', '2026-11-01'), SIN('s2', '2026-11-05')], vehicle_assignments: [{ id: 1, societe: S, veh_id: 'V1', conducteur: 'Ana TEST', debut: '2026-01-01', fin: null, ordre: 0, extra: {} }],
    app_settings: [{ id: S, data: { societe: { nom: S }, sinistreDates: { s1: '2026-10-10' } } }], settings_items: reglages({ sinistreGroupes: { s1: 'grp_1', s2: 'grp_1' } }) } });
  await page.goto('/pages/sinistres.html'); await LUE(page, 2); expect(await page.evaluate(() => FP.sinistreDate('grp_1'))).toEqual({ date: '2026-10-10', aConfirmer: true }); await expect(page.locator('.sin-mini').first()).toContainText('10 oct');
  await page.evaluate(() => FP_openSinDeclare({ immat: 'ZZ-101-ZZ', desc: 'Essai' })); await page.locator('#sin-declare-ok').click(); await expect.poll(() => b.table('factures').length).toBe(3); await page.waitForTimeout(500);
  const id = b.table('factures').find((f) => f.description.includes('Essai')).id; expect(b.table('settings_items').filter((x) => x.collection === 'sinistreAssurance' && x.cle === id && !x.deleted_at)).toEqual([]);
});
test('fiche conducteur, « Modifier » : le curseur ne quitte pas le champ où l\'on tape déjà', async ({ page, context }) => {
  await installerFausseBase(context, { profil: compte(S, 'admin'), tables: { conducteurs: [{ key: 'ana-test', name: 'Ana TEST', prenom: 'Ana', nom: 'TEST', societe: S }], vehicules: [{ id: 'V1', societe: S, immat: 'ZZ-101-ZZ', marque: 'Test', modele: 'Un', statut: 'actif', chauffeur: 'Ana TEST' }] } });
  await page.goto('/pages/conducteurs.html?cond=ana-test'); await page.waitForFunction(() => window.FP && FP.baseLue && FP.baseLue() && !!document.querySelector('#drawer #drawer-edit, #drawer-edit'), null, { timeout: 15000 }); await page.waitForTimeout(300);
  await page.evaluate(() => { document.getElementById('drawer-edit').click(); document.getElementById('e-nom').focus(); }); await page.waitForTimeout(250); expect(await page.evaluate(() => document.activeElement.id)).toBe('e-nom');
  await page.evaluate(() => { document.getElementById('edit-close').click(); document.activeElement.blur(); document.getElementById('drawer-edit').click(); }); await expect.poll(() => page.evaluate(() => document.activeElement.id)).toBe('e-prenom');
});
