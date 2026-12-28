// AUDIT DU 15/12 — pertes silencieuses : date importée vide, facture jetée comme doublon, PV non rangé annoncé rangé, page d'avis bloquée.
// Deux constats du même audit étaient déjà corrigés autrement (fiche véhicule, restauration des réglages) : les tests le prouvent.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const S = 'SOC-C';
const ouvrir = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); };
const V = (o) => ({ id: 'V-1', immat: 'ZZ-901-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 1000, groupes: ['non-classe'], societe: S, ...o });
const installer = (context, tables = {}, o = {}) => installerFausseBase(context, { profil: compte(S, 'admin'), tables: { app_settings: [{ id: S, data: { societe: { nom: S } } }], ...tables }, ...o });
const importer = async (page, lignes) => {
  await page.locator('button', { hasText: 'Importer (Excel)' }).first().evaluate((b) => b.click());
  await page.fill('#fp-io-text', lignes.map((l) => l.join('\t')).join('\n'));
};
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

test('import de véhicules : dates françaises enregistrées, date illisible annoncée avant et après, le reste de la ligne importé', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V({ prochainCT: '2027-03-05' })] }); await ouvrir(page, '/pages/vehicules.html');
  await importer(page, [['Immatriculation', 'Marque', 'Prochain CT', 'Dernier CT', 'Mise en circulation'], ['ZZ-902-ZZ', 'Alpha', '05/03/2027', '46096', '12/06/98'], ['ZZ-903-ZZ', 'Beta', '31/02/2027', '', '15/03/2020'], ['ZZ-901-ZZ', 'Exemple', '05/03/2027', '06/03/2025', '']]);
  await expect(page.locator('#fp-io-dates')).toContainText('1 date(s) non reconnue(s)'); await expect(page.locator('#fp-io-dates')).toContainText('ligne 3, Prochain CT « 31/02/2027 »');
  await page.click('#fp-io-import'); const bilan = page.locator('[role="dialog"]', { hasText: 'Bilan de reprise' }); await expect(bilan).toContainText('1 date(s) non reconnue(s)'); await expect(bilan).toContainText('31/02/2027');
  const lu = (im) => { const v = base.table('vehicules').find((x) => x.immat === im) || {}; return [v.marque, v.prochain_ct ?? null, v.date_dernier_ct ?? null, v.date_mise_en_circulation ?? null]; };
  await expect.poll(() => lu('ZZ-902-ZZ')).toEqual(['Alpha', '2027-03-05', '2026-03-15', '1998-06-12']);
  await expect.poll(() => lu('ZZ-903-ZZ')).toEqual(['Beta', null, null, '2020-03-15']);
  await expect.poll(() => lu('ZZ-901-ZZ')).toEqual(['Exemple', '2027-03-05', '2025-03-06', null]);   // même date écrite autrement : pas un conflit
});
test('import de conducteurs et d\'emprunts : mêmes règles de date', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page, '/pages/conducteurs.html');
  await importer(page, [['Prénom', 'Nom', 'Date de naissance'], ['Alpha', 'TEST', '04/09/90'], ['Beta', 'TEST', 'inconnue']]); await page.click('#fp-io-import');
  await expect(page.locator('[role="dialog"]', { hasText: 'Bilan de reprise' })).toContainText('inconnue');
  await expect.poll(() => base.table('conducteurs').map((c) => [c.prenom, c.date_naissance ?? null]).sort()).toEqual([['Alpha', '1990-09-04'], ['Beta', null]]);
  await ouvrir(page, '/pages/emprunts.html');
  const T = ['Véhicule (immat)', 'Emprunteur', "Date d'emprunt", 'Date de retour'];
  await importer(page, [T, ['ZZ-901-ZZ', 'Alpha TEST', '05/03/2026', '30/02/2026'], ['ZZ-902-ZZ', 'Beta TEST', '05/03/2026', ''], ['ZZ-903-ZZ', 'Gamma TEST', '31/02/2026', '']]); await page.click('#fp-io-import');
  await expect(page.locator('body')).toContainText('Date de retour : 30/02/2026'); const lus = () => base.table('emprunts').map((e) => [e.emprunteur, e.date_emprunt, e.date_retour ?? null]).sort(); await expect.poll(lus).toEqual([['Alpha TEST', '2026-03-05', null], ['Beta TEST', '2026-03-05', null]]);
  await page.reload(); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement); await expect(page.locator('body')).toContainText('Beta');
  await importer(page, [T, ['zz901zz', 'Alpha TEST', '05/03/2026', '08/03/2026'], ['ZZ-902-ZZ', 'Beta TEST', '05/03/2026', ''], ['ZZ-903-ZZ', 'Gamma TEST', '06/03/2026', '']]); await page.click('#fp-io-import');
  await expect.poll(lus, 'corrigé puis réimporté : complété, jamais en double').toEqual([['Alpha TEST', '2026-03-05', '2026-03-08'], ['Beta TEST', '2026-03-05', null], ['Gamma TEST', '2026-03-06', null]]);
});
test('import des Paramètres : jour et mois jamais inversés, date illisible annoncée, deux numéros = deux factures', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page, '/pages/parametres.html');
  const lancer = (type, texte) => page.evaluate(([t, x]) => { document.getElementById('imp-type').value = t; document.getElementById('imp-text').value = x; document.getElementById('imp-analyze').click(); return document.getElementById('imp-preview').innerText; }, [type, texte]);
  expect(await lancer('factures', 'Date;Fournisseur;Montant TTC;N° facture\n05/03/2026;Péage Exemple;4,60;T0001234\n05/03/2026;Péage Exemple;4,60;T0005678\n05/03/2026;Péage Exemple;4,60;T0005678\n45/03/2026;Garage;10;G1')).toMatch(/3 facture\(s\) à ajouter[\s\S]*1 doublon[\s\S]*1 date\(s\) non reconnue\(s\)[\s\S]*ligne 5 « 45\/03\/2026 »/);
  await page.evaluate(() => document.getElementById('imp-run').click()); await expect.poll(() => base.table('factures').map((f) => (f.numero_facture + ' ' + (f.date || 'vide'))).sort()).toEqual(['G1 vide', 'T0001234 2026-03-05', 'T0005678 2026-03-05']);
  await expect(page.locator('#imp-preview')).toContainText('ajouté(s)');                                  // le 1er import est vraiment fini
  await lancer('vehicules', 'Immatriculation;Mise en circulation\nZZ904ZZ;05/03/2020'); await page.evaluate(() => document.getElementById('imp-run').click());
  await expect.poll(() => (base.table('vehicules')[0] || {}).date_mise_en_circulation).toBe('2020-03-05');
});

// Un PV de contrôle technique reçu par mail. `casse` : ce qui échoue (envoi du fichier, ou refus de la base).
const pv = async (page, context, casse, param = 'gmailct', extra = {}) => {
  const base = await installer(context, { vehicules: [V()], documents: [{ id: 'D-ancien', vehicule_id: 'V-1', type: 'controle-technique', label: 'Ancien PV', url: 'https://exemple.test/a.pdf', societe: S }],
    gmail_a_verifier: [{ id: 'av1', societe: S, statut: 'a_verifier', payload: {}, pieces: [{ attachmentId: 'p1', filename: 'pv.pdf' }], message_id: 'm1' }] }, { serveur: (nom) => (nom === 'gmail-read' ? { data: { ok: true, dataB64: 'JVBERi0=', mimeType: 'application/pdf' }, error: null } : null) });
  await page.addInitScript(([c, cle, x]) => {
    sessionStorage.setItem('fp_' + cle, JSON.stringify({ avId: 'av1', messageId: 'm1', attachmentId: 'p1', plaque: 'ZZ901ZZ', filename: 'pv.pdf', societe: 'SOC-C', ...x }));
    document.addEventListener('DOMContentLoaded', () => { if (!window.FP) return; window.__marques = 0; FP.mailPieces.marquer = async () => { __marques++; }; FP.scanIA = async () => ({ controleTechniqueProchain: '2028-01-10' }); FP.ocr.fileToText = async () => '';
      if (c === 'envoi') FP.uploadScan = async () => { throw new Error('réseau'); }; else FP.uploadScan = async () => 'https://exemple.test/nouveau.pdf';
      if (c === 'base') { const f = FP.db.insert; FP.db.insert = async function (t, ...a) { return t === 'documents' ? { data: null, error: { code: '42501', message: 'row-level security policy' } } : f.call(this, t, ...a); }; } });
  }, [casse, param, extra]);
  await ouvrir(page, '/pages/vehicules.html?' + param + '=av1'); return base;
};
for (const casse of ['envoi', 'base']) for (const [param, extra] of [['gmailct', {}], ['gmailassur', {}], ['gmailvehdoc', { docType: 'carte-grise' }]]) test('document reçu par mail non rangé (' + casse + ', ' + param + ') : c\'est dit, le mail reste à vérifier, rien n\'est perdu', async ({ page, context }) => {
  const base = await pv(page, context, casse, param, extra);
  await expect(page.locator('body')).toContainText('n’a pas pu être rangé dans la fiche'); await page.waitForTimeout(300);
  expect(await page.evaluate(() => __marques)).toBe(0); expect(base.table('documents').map((d) => d.id)).toEqual(['D-ancien']); expect(base.table('vehicules')[0].prochain_ct ?? null).toBeNull();
  expect(await page.evaluate(() => FP.persist._loadQ().filter((x) => x.table === 'documents' || x.failed)), 'le document refusé ne repartira pas dans son dos').toEqual([]);
});
test('PV rangé : date enregistrée, ancien PV remplacé, mail traité', async ({ page, context }) => {
  const base = await pv(page, context, ''); await expect.poll(() => page.evaluate(() => __marques)).toBe(1);
  await expect.poll(() => base.table('documents').map((d) => d.url)).toEqual(['https://exemple.test/nouveau.pdf']); await expect.poll(() => base.table('vehicules')[0].prochain_ct).toBe('2028-01-10');
});

test('page d\'avis : un lien invalide ou inconnu affiche un message clair, jamais « Ouverture… » pour toujours', async ({ page }) => {
  await page.route('**/vendor/supabase.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.supabase={createClient:()=>({storage:{from:()=>({createSignedUrl:async()=>({data:null,error:{message:"Object not found",status:400}})})}})};' }));
  for (const fin of ['', '?', '?f=../secret.pdf', '?f=avis-1.pdf&d=factures', '?%', '?123456789']) {
    await page.goto('/avis.html' + fin); await expect(page.locator('body'), fin).toContainText('Impossible d\'ouvrir l\'avis'); await expect(page.locator('body')).toContainText('Lien invalide ou expiré'); await expect(page.locator('body')).not.toContainText('Object not found');
  }
});

test('déjà corrigé : une fiche véhicule restée ouverte n\'écrase pas ce qu\'un autre poste a changé', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V({ chauffeur: 'Alpha TEST' })] }); await ouvrir(page, '/pages/vehicules.html');
  await page.evaluate(() => openModal(FP_DATA.vehicules[0])); await page.waitForTimeout(200);
  Object.assign(base.tables.vehicules[0], { km: 5000, chauffeur: 'Beta TEST' });
  await page.fill('#f-marque', 'Changée'); await page.evaluate(() => document.getElementById('f-marque').form.requestSubmit());
  await expect.poll(() => base.table('vehicules')[0].marque).toBe('Changée'); expect([base.table('vehicules')[0].km, base.table('vehicules')[0].chauffeur]).toEqual([5000, 'Beta TEST']);
});
test('déjà corrigé : restaurer une ancienne version des réglages ne supprime rien de plus récent', async ({ page, context }) => {
  const recent = { societe: { nom: S }, kmMajDates: { 'ZZ-901-ZZ': '2026-12-20' }, condCarteTotal: { alpha: '1' }, platformColor: '#123456', loueurs: [{ id: 'l1', nom: 'Loueur 1' }, { id: 'l2', nom: 'Loueur 2' }] };
  const base = await installer(context, { app_settings: [{ id: S, data: recent }] }); await ouvrir(page, '/pages/parametres.html');
  await page.evaluate(() => FP.restaurerReglages({ societe: { nom: 'SOC-C' }, loueurs: [{ id: 'l1', nom: 'Loueur 1' }], vehNotes: { 'V-1': ['ancienne note'] } }));
  await expect.poll(() => (base.reglages(S).vehNotes || {})['V-1']).toEqual(['ancienne note']); const r = base.reglages(S);
  expect([r.kmMajDates, r.condCarteTotal, r.platformColor, r.loueurs.map((l) => l.id).sort()]).toEqual([{ 'ZZ-901-ZZ': '2026-12-20' }, { alpha: '1' }, '#123456', ['l1', 'l2']]);
});
test('page d\'avis : une panne de réseau n\'accuse pas le lien', async ({ page }) => {
  await page.route('**/vendor/supabase.js*', (r) => r.abort()); await page.goto('/avis.html?123456789'); await expect(page.locator('body')).toContainText('Connexion impossible');
  await page.unroute('**/vendor/supabase.js*'); await page.route('**/vendor/supabase.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.supabase={createClient:()=>({storage:{from:()=>({createSignedUrl:async()=>({data:null,error:{name:"StorageUnknownError",message:"Failed to fetch"}})})}})};' }));
  await page.goto('/avis.html?123456789'); await expect(page.locator('body')).toContainText('Connexion impossible');
});
test('page Factures : deux numéros différents ne sont plus annoncés comme un doublon ; un vrai doublon, si', async ({ page, context }) => {
  const F = (id, n) => ({ id, fournisseur: 'Garage Exemple', date: '2026-11-03', montantHT: 100, montantTVA: 20, montantTTC: 120, vehiculeImmat: 'ZZ901ZZ', numeroFacture: n, type: 'entretien', societe: S });
  await installer(context, { factures: [F('F1', 'T0001234'), F('F2', 'T0005678')] }); await ouvrir(page, '/pages/factures.html'); await expect(page.locator('#factures-tbody')).toContainText('Garage Exemple'); await expect(page.locator('#fa-doublons')).toBeEmpty();
  await page.evaluate(() => { FP_DATA.factures.push({ ...FP_DATA.factures[0], id: 'F3', numeroFacture: '1234' }); renderTable(); }); await expect(page.locator('#fa-doublons')).toContainText('1 doublon(s) potentiel(s)'); await expect(page.locator('#fa-doublons')).not.toContainText('T0005678');
});
