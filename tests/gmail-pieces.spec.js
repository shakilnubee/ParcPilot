// « À vérifier (mails) » : traiter chaque pièce jointe pour elle-même. Couvre les cas demandés le 25/12/2026 : mail mal classé puis
// corrigé, plusieurs rubriques, plusieurs véhicules, document étranger, immatriculation inconnue, document déjà enregistré,
// traitement partiel, annulation, actualisation de la page, isolation entre sociétés.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';
import { mail, serveur, lecteurPdf, CONTRAT_DE, FACTURE_DE } from './fixtures/pieces-mail.js';

const S = 'SOC-A', V = (n, plus = {}) => ({ id: 'V-' + n, immat: 'ZZ-90' + n + '-ZZ', marque: 'MG', modele: 'HS', km: 9000, statut: 'actif', groupes: ['non-classe'], societe: S, ...plus });
const IA = (type) => (type === 'detect' ? { type_document: 'document_inconnu', confiance: 'faible' } : { champs: [{ champ: 'assureur', valeur_normalisee: 'Assurance Exemple AG' }, { champ: 'fournisseur', valeur_normalisee: 'Assurance Exemple AG' }] });
async function ouvrir(context, page, mails, fichiers, o = {}) {
  page.on('pageerror', (e) => { throw e; });
  const base = await installerFausseBase(context, { profil: compte(o.soc || S), base: o.base, serveur: serveur(fichiers, o.ia || IA), tables: { vehicules: [V(1), V(2)], conducteurs: [{ key: 'alex-exemple', name: 'Alex EXEMPLE', nom: 'EXEMPLE', prenom: 'Alex', societe: S }], amendes: [], factures: [], interventions: [], documents: [],
    app_settings: [{ id: S, data: { societe: { nom: S }, ...o.reglages } }, { id: 'SOC-B', data: { societe: { nom: 'SOC-B' } } }], gmail_a_verifier: mails, ...o.tables } }); if (!o.sansLecteur) await lecteurPdf(context);
  await page.goto('/pages/notifications.html?tab=averifier&mail=' + mails[0].id); await page.waitForFunction(() => window.FP && FP.baseLue && FP.baseLue(), null, { timeout: 15000 }); await expect(page.locator('.gav-go, .gav-empty').first()).toBeVisible(); return base;
}
const fenetre = async (page) => { const b = page.locator('.gav-correct'); await b.click(); await expect(page.locator('.gpj')).toBeVisible(); await expect(page.locator('.gpj-lit')).toHaveCount(0, { timeout: 10000 }); };
const piece = (page, i) => page.locator('.gpj-piece[data-i="' + i + '"]'), calme = (page) => page.waitForFunction(() => !FP.persist.pendingCount(), null, { timeout: 8000 });
const ligne = (base, id) => base.table('gmail_a_verifier').find((m) => m.id === id), reglages = (base) => { const r = base.reglages(S); base.table('settings_items').filter((l) => l.societe === S).forEach((l) => { r[l.collection] = r[l.collection] && !Array.isArray(r[l.collection]) ? r[l.collection] : {}; r[l.collection][l.cle] = l.valeur; }); return r; };
async function type(page, i, texte) { await piece(page, i).locator('.fp-dtp-trig').click(); const m = page.locator('.fp-dtp-menu:visible'); await m.locator('.fp-dtp-q').fill(texte); await m.locator('.fp-dtp-opt').first().click(); await expect(page.locator('.gpj-lit')).toHaveCount(0); }
async function vehicule(page, i, plaque) { const c = piece(page, i).locator('#gpj-' + i + '-veh ~ input, div:has(> #gpj-' + i + '-veh) input').first(); await c.click(); await c.fill(plaque); await page.locator('.fp-jsmenu:visible .fp-ss-it', { hasText: plaque }).first().click(); }

test('mail allemand classé « Sinistre » : contrat + carte verte et facture d\'assurance, chacun à sa place, comptés une fois', async ({ page, context }) => {
  const M = mail('m1', [{ nom: 'SCAN-000101.pdf' }, { nom: 'SCAN-000102.pdf' }]);
  const base = await ouvrir(context, page, [M], { 'm1-pj0': CONTRAT_DE, 'm1-pj1': FACTURE_DE }); await fenetre(page);
  await expect(piece(page, 0).locator('.gpj-lu')).toHaveText('4 pages en allemand. Lu : contrat d\'assurance (pages 1 à 3) et carte verte (page 4), plaque ZZ-901-ZZ.');
  await expect(piece(page, 1).locator('.gpj-va')).toContainText('Factures, catégorie Assurance, reliée à ZZ-901-ZZ et au contrat. Comptée une seule fois');
  await page.locator('.gpj-tout').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page);
  expect(ligne(base, 'AV-m1')).toMatchObject({ statut: 'applique' });
  const f = base.table('factures'); expect(f).toHaveLength(1); expect(f[0]).toMatchObject({ type: 'assurance', montant_ttc: 1428.00, montant_ht: 1200.00, montant_tva: 228.00, numero_facture: '2026-000777', vehicule_immat: 'ZZ901ZZ', fournisseur: 'Assurance Exemple AG', description: 'Assurance automobile, contrat 777 10 000001', societe: S });
  expect(base.table('documents').map((d) => [d.type, d.vehicule_id, d.societe]).sort()).toEqual([['assurance', 'V-1', S], ['contrat-assurance', 'V-1', S]]);
  const R = await page.evaluate(() => { const v = FP_DATA.vehicules[0], a = FP.assureurOf(v); return { police: a.police, nom: a.nom, ech: FP.assuranceEcheanceOf(v), prime: FP.primeVeh(v), exploitation: FP.coutFactureExploit(FP_DATA.factures[0]), annuelle: FP.assuranceAnnuelle(FP_DATA.vehicules) }; });
  expect(R).toEqual({ police: '777 10 000001', nom: 'Assurance Exemple AG', ech: { debut: '2026-10-12', fin: '2027-12-31', police: '777 10 000001' }, prime: 1428.00, exploitation: false, annuelle: 1428.00 });
});

test('« Annuler » remet tout comme avant ; refaire ne crée pas de doublon', async ({ page, context }) => {
  const avant = [['assureurs', 'a1', { id: 'a1', nom: 'Ancien Assureur', police: 'OLD-1' }], ['assureurVeh', 'ZZ-901-ZZ', 'a1'], ['assurancePrimes', 'ZZ-901-ZZ', { ht: null, ttc: 900 }]].map(([collection, cle, valeur]) => ({ societe: S, collection, cle, valeur, ordre: 0 }));
  const M = mail('m1', [{ nom: 'SCAN-000101.pdf' }, { nom: 'autre.pdf' }]);
  const base = await ouvrir(context, page, [M], { 'm1-pj0': CONTRAT_DE, 'm1-pj1': 'texte sans rapport avec la flotte, juste quelques mots pour remplir la page' }, { tables: { settings_items: avant } }); await fenetre(page);
  const lire = () => page.evaluate(() => { const s = FP.settings.get(); return JSON.parse(JSON.stringify({ a: s.assureurs, v: s.assureurVeh, p: s.assurancePrimes, e: s.assuranceEcheance || {} })); }), t0 = await lire();
  await expect(piece(page, 0).getByText(/Remplacera 900/)).toBeVisible();
  for (let n = 0; n < 2; n++) {
    await piece(page, 0).locator('.gpj-ok').click(); await expect(piece(page, 0)).toHaveClass(/fait/); await calme(page);
    expect((await lire()).a.map((x) => x.police).sort()).toEqual(['777 10 000001', 'OLD-1']); expect(base.table('documents')).toHaveLength(2); expect(ligne(base, 'AV-m1').statut).toBe('a_verifier');
    await piece(page, 0).locator('.gpj-annuler').click(); await page.getByRole('button', { name: 'Annuler le rangement' }).click(); await expect(piece(page, 0)).not.toHaveClass(/fait/); await calme(page);
    expect(await lire()).toEqual(t0); expect(base.table('documents')).toHaveLength(0); expect(ligne(base, 'AV-m1').pieces[0].etat).toBeUndefined();
  }
});
test('le choix fait à la main l\'emporte et survit à une actualisation ; une pièce rangée le reste', async ({ page, context }) => {
  const M = mail('m1', [{ nom: 'contrat.pdf' }, { nom: 'facture.pdf' }]);
  const base = await ouvrir(context, page, [M], { 'm1-pj0': CONTRAT_DE, 'm1-pj1': FACTURE_DE }); await fenetre(page);
  await type(page, 0, 'attestation'); await vehicule(page, 0, 'ZZ-902-ZZ'); await piece(page, 0).locator('[data-k="numeroPolice"]').fill('MON-CONTRAT-9'); await expect(piece(page, 0).getByText('Choisi par toi : ne sera plus modifié')).toBeVisible();
  await page.waitForTimeout(700); await calme(page); await page.reload(); await expect(page.locator('.gav-go')).toHaveText('📎 Traiter les 2 pièces jointes'); await fenetre(page);
  await expect(piece(page, 0).locator('.fp-dtp-val')).toHaveText('Attestation d\'assurance (carte verte)'); await expect(piece(page, 0).locator('[data-k="numeroPolice"]')).toHaveValue('MON-CONTRAT-9'); await expect(piece(page, 0).locator('.gpj-va')).toContainText('ZZ-902-ZZ');
  await piece(page, 0).locator('.gpj-ok').click(); await expect(piece(page, 0)).toHaveClass(/fait/); await calme(page); await page.reload(); await expect(page.locator('.gav-go')).toHaveText('📎 Continuer (1 sur 2 traitée)');
  expect(base.table('documents').map((d) => [d.type, d.vehicule_id])).toEqual([['assurance', 'V-2']]); await fenetre(page); await expect(piece(page, 0)).toHaveClass(/fait/); await expect(piece(page, 1)).not.toHaveClass(/fait/);
});
test('plusieurs véhicules et plusieurs rubriques dans un mail ; une pièce ignorée ; le mail n\'est traité qu\'à la fin', async ({ page, context }) => {
  const M = mail('m2', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }, { nom: 'fuehrerschein.pdf' }, { nom: 'image001.png', mime: 'image/png' }], { domaine: 'inconnu', objet: 'Dokumente' });
  const base = await ouvrir(context, page, [M], { 'm2-pj0': 'Garage Exemple\nFACTURE N° F-2026-11\nDate de facture : 03/12/2026\nImmatriculation : ZZ-901-ZZ\nRévision et vidange, main d\'oeuvre\nTotal HT 100,00 €\nTVA 20,00 €\nTotal TTC 120,00 €',
    'm2-pj1': 'Hauptuntersuchung\nPrüfbericht\nAmtliches Kennzeichen: ZZ-902-ZZ\nDatum: 04.12.2026', 'm2-pj2': 'FÜHRERSCHEIN\nBUNDESREPUBLIK DEUTSCHLAND\nExemple Alex\nB 12345678', 'm2-pj3': 'x' }, { ia: (t) => (t === 'detect' ? null : t === 'controle_technique' ? { champs: [{ champ: 'prochainCT', valeur_normalisee: '2028-12-04' }, { champ: 'km', valeur_normalisee: 9100 }] } : { champs: [{ champ: 'fournisseur', valeur_normalisee: 'Garage Exemple' }, { champ: 'nom', valeur_normalisee: 'EXEMPLE' }] }) }); await fenetre(page);
  await expect(page.locator('.gpj-piece')).toHaveCount(3);   // l'image de signature n'est pas une pièce à traiter
  await expect(piece(page, 0).locator('.gpj-va')).toContainText('Factures, reliée à ZZ-901-ZZ'); await expect(piece(page, 1).locator('.gpj-va')).toContainText('fiche ZZ-902-ZZ'); await expect(piece(page, 2).locator('.gpj-va')).toHaveText('Choisis le conducteur.'); await expect(piece(page, 2).locator('.gpj-ok')).toBeDisabled();
  await page.locator('.gpj-tout').click(); await expect(page.locator('.gpj-piece.fait')).toHaveCount(2); await calme(page); expect(ligne(base, 'AV-m2').statut).toBe('a_verifier');
  expect(base.table('vehicules').find((v) => v.id === 'V-2')).toMatchObject({ prochain_ct: '2028-12-04', date_dernier_ct: '2026-12-04', km: 9100 }); expect(base.table('factures')[0]).toMatchObject({ type: 'entretien', montant_ttc: 120, vehicule_immat: 'ZZ901ZZ', fournisseur: 'Garage Exemple' });
  const c = piece(page, 2).locator('[data-c="cond"]'); await c.click(); await page.locator('.fp-jsmenu:visible .fp-cp-it', { hasText: 'Alex' }).click(); await expect(piece(page, 2).locator('.gpj-ok')).toBeEnabled();
  await piece(page, 2).locator('.gpj-ignorer').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page); expect(ligne(base, 'AV-m2')).toMatchObject({ statut: 'applique' }); expect(ligne(base, 'AV-m2').pieces.map((p) => p.etat || null)).toEqual(['fait', 'fait', 'ignore', null]);
  expect(reglages(base).condDocs || {}).toEqual({});
});
test('plaque inconnue de la flotte : signalée, jamais remplacée ; numéro de fichier ou de facture jamais pris pour une plaque', async ({ page, context }) => {
  const M = mail('m3', [{ nom: 'Scan_ZK4021887.pdf' }], { domaine: 'inconnu' });
  const base = await ouvrir(context, page, [M], { 'm3-pj0': 'Assurance Exemple AG\nBeitragsrechnung\nRechnungsnummer: ZK4021887\nRechnungsdatum: 05.11.2026\nKennzeichen: B-AB 1234\nGesamtbetrag 200,00 EUR' }, { tables: { vehicules: [V(1), { ...V(3), immat: 'ZK4021' }] } }); await fenetre(page);
  await expect(piece(page, 0).locator('.gpj-lu')).toContainText('La plaque B-AB 1234 n’est pas dans ta flotte'); await expect(piece(page, 0).locator('[data-c="immat"]')).toHaveValue('');
  await piece(page, 0).locator('.gpj-ok').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page); expect(base.table('factures')[0]).toMatchObject({ vehicule_immat: null, montant_ttc: 200 });
});
test('document déjà enregistré : facture et fichier identiques reconnus, rien n\'est créé', async ({ page, context }) => {
  const M = [mail('m4', [{ nom: 'f.pdf' }]), mail('m5', [{ nom: 'f-renvoyee.pdf' }]), mail('m6', [{ nom: 'cession.pdf' }], { domaine: 'inconnu' }), mail('m7', [{ nom: 'cession-bis.pdf' }], { domaine: 'inconnu' })], C = 'Certificat de cession\nImmatriculation : ZZ-901-ZZ\nAncien propriétaire / nouveau propriétaire';
  const base = await ouvrir(context, page, M, { 'm4-pj0': FACTURE_DE, 'm5-pj0': FACTURE_DE, 'm6-pj0': C, 'm7-pj0': C });
  const aller = async (id) => { await page.goto('/pages/notifications.html?tab=averifier&mail=AV-' + id); await expect(page.locator('.gav-correct')).toBeVisible(); await fenetre(page); };
  for (const [a, b, table, dit] of [['m4', 'm5', 'factures', 'Déjà dans Factures : Assurance Exemple AG, n° 2026-000777'], ['m6', 'm7', 'documents', 'Ce fichier est déjà rangé dans la fiche ZZ-901-ZZ']]) {
    await aller(a); await piece(page, 0).locator('.gpj-ok').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page); await aller(b); await expect(piece(page, 0)).toContainText(dit); await expect(page.locator('.gpj-tout')).toBeHidden();
    await piece(page, 0).locator('.gpj-meme').click(); await calme(page); await expect.poll(() => ligne(base, 'AV-' + b).statut).toBe('applique'); expect(base.table(table)).toHaveLength(1);
  }
});
test('lecture impossible (scan illisible, lecteur de PDF absent) : tout reste faisable à la main', async ({ page, context }) => {
  const M = mail('m8', [{ nom: 'DOC-1.pdf' }]); const base = await ouvrir(context, page, [M], { 'm8-pj0': 'SCAN' }, { ia: () => null, sansLecteur: true }); await fenetre(page);
  await expect(piece(page, 0).locator('.gpj-lu')).toContainText('La lecture automatique n’a pas abouti. À toi de choisir le type.'); await expect(piece(page, 0).locator('.gpj-va')).toHaveText('Choisis le type de document.');
  await piece(page, 0).locator('[data-c="fam"]').selectOption('facture'); await expect(piece(page, 0).locator('.fp-dtp-val')).toHaveText('— type —'); await type(page, 0, 'autre facture'); await piece(page, 0).locator('[data-k="montantTTC"]').fill('1 234,50'); await piece(page, 0).locator('[data-k="date"]').fill('2026-12-01'); await piece(page, 0).locator('[data-k="fournisseur"]').fill('Imprimerie Exemple'); await piece(page, 0).locator('[data-k="fournisseur"]').press('Tab');
  await piece(page, 0).locator('.gpj-ok').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page); expect(base.table('factures')[0]).toMatchObject({ type: 'autre', montant_ttc: 1234.5, date: '2026-12-01', fournisseur: 'Imprimerie Exemple' });
});
test('pièce d\'un sinistre : l\'écran Sinistres s\'ouvre avec CETTE pièce, le bon type et le bon dossier ; le mail attend la suite', async ({ page, context }) => {
  const M = mail('m9', [{ nom: 'gutachten.pdf' }, { nom: 'facture.pdf' }]); const base = await ouvrir(context, page, [M], { 'm9-pj0': 'KFZ-GUTACHTEN\nSchadengutachten\nKennzeichen: ZZ-901-ZZ\nSachverständiger', 'm9-pj1': FACTURE_DE }, { tables: { factures: [{ id: 'F-SIN-1', societe: S, date: '2026-12-02', vehiculeImmat: 'ZZ-901-ZZ', description: 'Choc arrière', type: 'sinistre', montantTTC: null }] } }); await fenetre(page);
  await expect(piece(page, 0).locator('[data-c="dossier"]')).toHaveValue('F-SIN-1'); await page.evaluate(() => { window.__va = null; }); await Promise.all([page.waitForURL(/sinistres\.html/), piece(page, 0).locator('.gpj-ok').click()]);
  await expect.poll(() => (ligne(base, 'AV-m9').pieces[0] || {}).etat, { timeout: 15000 }).toBe('fait'); expect(ligne(base, 'AV-m9').statut).toBe('a_verifier'); await expect.poll(() => Object.values((base.reglages(S).sinistreDocCat || {})['F-SIN-1'] || {})).toEqual(['expertise']);
  await page.getByRole('button', { name: 'La traiter' }).click(); await page.waitForURL(/notifications\.html/); await expect(page.locator('.gpj')).toBeVisible(); await expect(piece(page, 0)).toHaveClass(/fait/); await expect(piece(page, 1)).not.toHaveClass(/fait/);
});
test('chaque société ne voit que ses mails, ses véhicules et ses contrats', async ({ page, context }) => {
  const M = mail('m1', [{ nom: 'DOC.pdf' }]), B = { ...mail('b1', [{ nom: 'DOC.pdf' }]), societe: 'SOC-B' };
  const base = await ouvrir(context, page, [B, M], { 'b1-pj0': CONTRAT_DE, 'm1-pj0': CONTRAT_DE }, { soc: 'SOC-B', tables: { vehicules: [V(1), { ...V(5), societe: 'SOC-B' }] } }); await expect(page.locator('.gav-item')).toHaveCount(1); await fenetre(page);
  await expect(page.locator('.gpj-soc')).toHaveText('Société : SOC-B'); await expect(piece(page, 0).locator('.gpj-lu')).toContainText('La plaque ZZ-901-ZZ n’est pas dans ta flotte'); expect(await piece(page, 0).locator('[data-c="immat"] option').allTextContents()).toEqual(['Aucun véhicule', 'ZZ-905-ZZ, MG HS']);
  await piece(page, 0).locator('.gpj-ok').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page); expect(base.table('documents').every((d) => d.societe === 'SOC-B')).toBe(true); expect(ligne(base, 'AV-m1').statut).toBe('a_verifier'); expect(base.journal().filter((e) => e.op === 'ecriture' && e.cible === S)).toEqual([]);
});
for (const [nom, w, h] of [['PC', 1280, 860], ['téléphone', 390, 844]]) test('fenêtre sur ' + nom + ' : lisible, sans débordement, lecteur PDF par-dessus, Échap ferme couche par couche', async ({ page, context }) => {
  await page.setViewportSize({ width: w, height: h }); await ouvrir(context, page, [mail('m1', [{ nom: 'SCAN-000101.pdf' }, { nom: 'SCAN-000102.pdf' }])], { 'm1-pj0': CONTRAT_DE, 'm1-pj1': FACTURE_DE }); const menus = await page.locator('body > .fp-dtp-menu').count(); await fenetre(page); await expect(piece(page, 0).locator('.gpj-vign')).toHaveAttribute('style', /data:image/);
  await page.screenshot({ path: 'test-results/pieces-' + w + '.png' }); const d = await page.evaluate(() => { const f = document.querySelector('.gpj-fen'), c = document.querySelector('.gpj-corps'); return [document.documentElement.scrollWidth <= innerWidth, f.scrollWidth <= f.clientWidth, c.scrollWidth <= c.clientWidth, getComputedStyle(f).width]; }); expect(d.slice(0, 3)).toEqual([true, true, true]);
  await vehicule(page, 0, 'ZZ-902-ZZ'); await piece(page, 0).locator('.gpj-ouvrir').click(); await expect(page.locator('.fpdr-ov canvas').first()).toBeVisible(); expect(await page.evaluate(() => !!document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('.fpdr-ov'))).toBe(true);
  await page.keyboard.press('Escape'); await expect(page.locator('.fpdr-ov')).toHaveCount(0); await expect(page.locator('.gpj')).toBeVisible(); await expect(piece(page, 0).locator('[data-c="immat"]')).toHaveValue('ZZ-902-ZZ');
  await page.keyboard.press('Escape'); await expect(page.locator('.gpj')).toHaveCount(0); await expect(page.locator('body > .fp-dtp-menu')).toHaveCount(menus);   // la fenêtre ne laisse aucun menu derrière elle
});

test('permis, amende, relevé de km et carte grise d\'un véhicule inconnu : rangés sans quitter la fenêtre, puis annulables', async ({ page, context }) => {
  test.setTimeout(60000);   // quatre pièces rangées puis annulées : le plus long parcours du fichier
  const M = mail('m10', [{ nom: 'permis.pdf' }, { nom: 'avis.pdf' }, { nom: 'compteur.pdf' }, { nom: 'cg.pdf' }, { nom: 'reste.pdf' }], { domaine: 'inconnu' });
  const base = await ouvrir(context, page, [M], { 'm10-pj0': 'PERMIS DE CONDUIRE\nRépublique française\nEXEMPLE Alex\nCatégories B', 'm10-pj1': 'AVIS DE CONTRAVENTION\nAmende forfaitaire\nN° de l\'avis : 1234567890\nVéhicule immatriculé ZZ-901-ZZ', 'm10-pj2': 'SCAN', 'm10-pj3': 'Certificat d\'immatriculation\nCarte grise\nImmatriculation : ZZ-977-ZZ\nDate de première immatriculation', 'm10-pj4': 'SCAN' },
    { ia: (t) => (t === 'detect' ? null : { champs: ({ permis_conduire: [['numeroPermis', '12AB34567'], ['dateExpirationTitre', '2033-01-01']], avis_contravention: [['numeroAvis', '1234567890'], ['montantMinore', 45], ['montantForfaitaire', 68], ['montantMajore', 180], ['dateInfraction', '2026-12-01']], certificat_immatriculation: [['marque', 'Kia'], ['modele', 'Niro'], ['co2', 104]] }[t] || []).map(([champ, v]) => ({ champ, valeur_normalisee: v })) }) });
  await fenetre(page); const ok = async (i) => { await piece(page, i).locator('.gpj-ok').click(); await expect(piece(page, i)).toHaveClass(/fait/); await calme(page); };
  await piece(page, 0).locator('[data-c="cond"]').click(); await page.locator('.fp-jsmenu:visible .fp-cp-it', { hasText: 'Alex' }).click(); await ok(0);
  expect(base.table('conducteurs')[0]).toMatchObject({ permis_numero: '12AB34567', permis_expiration: '2033-01-01' }); expect(base.table('conducteurs')[0].permis_url).toContain('conducteurs/');
  await ok(1); expect(base.table('amendes')[0]).toMatchObject({ numero_avis: '1234567890', montant: 45, statut: 'à payer', societe: S });   // le minoré, jamais le majoré
  await piece(page, 2).locator('[data-c="fam"]').selectOption('vehicule'); await type(page, 2, 'kilom'); await vehicule(page, 2, 'ZZ-902-ZZ'); await piece(page, 2).locator('[data-k="km"]').fill('12 500'); await piece(page, 2).locator('[data-k="km"]').press('Tab'); await ok(2); expect(base.table('vehicules').find((v) => v.id === 'V-2').km).toBe(12500);
  await expect(piece(page, 3).locator('.gpj-va')).toHaveText('Choisis le véhicule.'); const c = piece(page, 3).locator('div:has(> #gpj-3-veh) input').first(); await c.click(); await page.locator('.fp-jsmenu:visible .fp-ss-it', { hasText: 'Créer le véhicule ZZ-977-ZZ' }).click(); await ok(3); expect(base.table('vehicules').find((v) => v.immat === 'ZZ-977-ZZ')).toMatchObject({ marque: 'Kia', modele: 'Niro', co2: 104, societe: S });
  for (const i of [3, 2, 1, 0]) { await piece(page, i).locator('.gpj-annuler').click(); await page.getByRole('button', { name: 'Annuler le rangement' }).click(); await expect(piece(page, i)).not.toHaveClass(/fait/); } await calme(page);
  expect(base.table('conducteurs')[0]).toMatchObject({ permis_numero: null, permis_url: null }); expect(base.table('amendes')).toHaveLength(0); expect(base.table('documents')).toHaveLength(0); expect(base.table('vehicules').map((v) => [v.immat, v.km])).toEqual([['ZZ-901-ZZ', 9000], ['ZZ-902-ZZ', 9000]]);
});
test('contrat de leasing : le formulaire de Contrats s\'ouvre avec cette pièce ; le mail n\'est traité qu\'à l\'enregistrement', async ({ page, context }) => {
  const M = mail('m11', [{ nom: 'leasingvertrag.pdf' }], { domaine: 'inconnu' }); const base = await ouvrir(context, page, [M], { 'm11-pj0': 'Leasingvertrag\nLeasing Exemple GmbH\nKennzeichen: ZZ-902-ZZ\nmonatliche Leasingrate 300,00 EUR' }, { ia: () => null }); await fenetre(page);
  await expect(piece(page, 0).locator('.gpj-ok')).toHaveText('Continuer dans Contrats'); await Promise.all([page.waitForURL(/contrats\.html/), piece(page, 0).locator('.gpj-ok').click()]); await expect(page.locator('#locadd-save')).toBeVisible({ timeout: 15000 }); expect(ligne(base, 'AV-m11').statut).toBe('a_verifier');
  await expect.poll(() => page.locator('#locadd-veh').inputValue()).toBe('ZZ-902-ZZ'); await page.waitForTimeout(500); const l = page.locator('#locadd-loyer'); if (await l.count()) await l.fill('300'); await page.locator('#locadd-save').click(); await expect.poll(() => ligne(base, 'AV-m11').statut, { timeout: 8000 }).toBe('applique'); expect(ligne(base, 'AV-m11').pieces[0].etat).toBe('fait');
});

test('la même facture jointe deux fois au même mail : une seule est créée, l\'autre est signalée', async ({ page, context }) => {
  const base = await ouvrir(context, page, [mail('m12', [{ nom: 'f.pdf' }, { nom: 'f-copie.pdf' }])], { 'm12-pj0': FACTURE_DE, 'm12-pj1': FACTURE_DE }); await fenetre(page);
  await page.locator('.gpj-tout').click(); await expect(piece(page, 0)).toHaveClass(/fait/); await expect(piece(page, 1)).toContainText('Déjà dans Factures'); await calme(page); expect(base.table('factures')).toHaveLength(1); expect(ligne(base, 'AV-m12').statut).toBe('a_verifier');
  await piece(page, 1).locator('.gpj-meme').click(); await expect.poll(() => ligne(base, 'AV-m12').statut).toBe('applique'); expect(base.table('factures')).toHaveLength(1);
});

// ---- Défauts trouvés à la relecture du 26/12/2026 ----
const FAC = (nom, ht, tva, ttc, n = 'F-1') => nom + '\nFACTURE N° ' + n + '\nDate de facture : 03/12/2026\nImmatriculation : ZZ-901-ZZ\nRévision et vidange\nTotal HT ' + ht + '\nTVA ' + tva + '\nTotal TTC ' + ttc;
test('nom de fichier piégé : affiché comme du texte, jamais exécuté', async ({ page, context }) => {
  const M = mail('p1', [{ nom: '<img src=x onerror="window.__xss=1">.pdf' }]); await ouvrir(context, page, [M], { 'p1-pj0': CONTRAT_DE }); await fenetre(page);
  await piece(page, 0).locator('.gpj-ouvrir').click(); await expect(page.locator('.fpdr-t')).toContainText('<img src=x'); await page.waitForTimeout(300); expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});
test('HT + TVA qui ne font pas le TTC : dit à l\'écran, jamais dans l\'enregistrement groupé', async ({ page, context }) => {
  const M = mail('p2', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }, { nom: 'c.pdf' }], { domaine: 'facture' });
  const base = await ouvrir(context, page, [M], { 'p2-pj0': FAC('GARAGE EXEMPLE', '500,00', '90,00', '600,00'), 'p2-pj1': FAC('GARAGE EXEMPLE', '100,00', '20,00', '120,00', 'F-2'), 'p2-pj2': FAC('GARAGE EXEMPLE', '200,00', '40,00', '240,00', 'F-3') }, { tables: { factures: [{ id: 'X1', fournisseur: 'GARAGE EXEMPLE', date: '2025-01-01', montant_ttc: 1, societe: S }] } }); await fenetre(page);
  await expect(piece(page, 0).locator('.gpj-faux')).toContainText('HT + TVA ne font pas le TTC'); await expect(piece(page, 1).locator('.gpj-faux')).toBeHidden(); await expect(page.locator('.gpj-tout')).toHaveText('Enregistrer les 2 pièces');
  await page.locator('.gpj-tout').click(); await expect(page.locator('.gpj-piece.fait')).toHaveCount(2); await calme(page); expect(base.table('factures').map((f) => f.montant_ttc).sort((a, b) => a - b)).toEqual([1, 120, 240]);
  const tva = piece(page, 0).locator('[data-k="montantTVA"]'); await tva.fill('100'); await tva.blur(); await expect(piece(page, 0).locator('.gpj-faux')).toBeHidden();
});
test('« Total TTC » n\'est jamais le fournisseur « Total »', async ({ page, context }) => {
  const M = mail('p3', [{ nom: 'a.pdf' }], { domaine: 'facture' });
  await ouvrir(context, page, [M], { 'p3-pj0': FAC('GARAGE NEUF SARL', '500,00', '100,00', '600,00') }, { ia: (t) => (t === 'detect' ? null : { champs: [{ champ: 'fournisseur', valeur_normalisee: 'GARAGE NEUF SARL' }] }), tables: { factures: [{ id: 'X1', fournisseur: 'Total', date: '2025-01-01', montant_ttc: 1, societe: S }] } });
  await fenetre(page); await expect(piece(page, 0).locator('[data-k="fournisseur"]')).toHaveValue('GARAGE NEUF SARL'); await expect(piece(page, 0).locator('[data-k="montantTTC"]')).toHaveValue('600,00');
});
test('pièce d\'identité : seul ce que la fenêtre montre est gardé, et plus rien une fois la pièce ignorée', async ({ page, context }) => {
  const M = mail('p4', [{ nom: 'piece.pdf' }, { nom: 'autre.pdf' }], { domaine: 'conddoc' });
  const ia = (t) => (t === 'detect' ? { type_document: 'carte_identite', confiance: 'eleve' } : { champs: [['nom', 'EXEMPLE'], ['prenom', 'Alex'], ['dateNaissance', '1980-02-03'], ['adresse', '1 rue Inventée'], ['numeroPiece', 'ZZ0000001'], ['dateExpirationTitre', '2030-01-01']].map(([champ, valeur_normalisee]) => ({ champ, valeur_normalisee })) });
  const base = await ouvrir(context, page, [M], { 'p4-pj0': 'SCAN', 'p4-pj1': CONTRAT_DE }, { ia }); await fenetre(page); await calme(page);
  await expect.poll(() => (ligne(base, 'AV-p4').pieces[0].lecture || {}).champs).toEqual({ numeroPiece: 'ZZ0000001', dateExpirationTitre: '2030-01-01' });
  await piece(page, 0).locator('.gpj-ignorer').click(); await expect(piece(page, 0)).toHaveClass(/fait/); await calme(page); const p = ligne(base, 'AV-p4').pieces[0]; expect([p.etat, p.lecture, p.choix]).toEqual(['ignore', undefined, undefined]);
  await page.reload(); await fenetre(page); await piece(page, 0).locator('.gpj-annuler').click(); await expect(piece(page, 0).locator('[data-k="numeroPiece"]')).toHaveValue('ZZ0000001');   // « Reprendre » relit
});
test('IA en panne : la lecture ratée n\'est pas gardée ; « Relire » puis la prochaine ouverture réessaient', async ({ page, context }) => {
  let panne = true; const ia = (t) => (panne ? null : t === 'detect' ? { type_document: 'carte_identite', confiance: 'eleve' } : { champs: [{ champ: 'numeroPiece', valeur_normalisee: 'ZZ0000001' }] });
  const M = mail('p5', [{ nom: 'photo.pdf' }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'p5-pj0': 'SCAN' }, { ia }); await fenetre(page); await calme(page);
  await expect(piece(page, 0).locator('.gpj-lu')).toContainText('La lecture automatique n’a pas abouti'); expect(ligne(base, 'AV-p5').pieces[0].lecture).toBeUndefined();
  panne = false; await piece(page, 0).locator('.gpj-relire').click(); await expect(piece(page, 0).locator('[data-k="numeroPiece"]')).toHaveValue('ZZ0000001'); await expect.poll(() => (ligne(base, 'AV-p5').pieces[0].lecture || {}).type).toBe('carte-identite');
});

// ---- Enregistrement : fenêtre fermée, clics rapprochés, deux écrans, refus de la base (relecture du 26/12/2026) ----
const lent = (page, ms = 900) => page.evaluate((d) => { const f = FP.uploadScan; FP.uploadScan = async (...a) => { await new Promise((r) => setTimeout(r, d)); return f(...a); }; }, ms);
test('fenêtre fermée pendant l\'enregistrement, autre mail ouvert : chaque mail garde SES pièces', async ({ page, context }) => {
  const M1 = mail('q1', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }], { domaine: 'inconnu' }), M2 = mail('q2', [{ nom: 'c.pdf' }, { nom: 'd.pdf' }], { domaine: 'inconnu' });
  const base = await ouvrir(context, page, [M1, M2], { 'q1-pj0': FAC('GARAGE EXEMPLE', '100,00', '20,00', '120,00', 'F-2026-1'), 'q1-pj1': FAC('GARAGE EXEMPLE', '200,00', '40,00', '240,00', 'F-2026-2'), 'q2-pj0': FAC('GARAGE EXEMPLE', '300,00', '60,00', '360,00', 'F-2026-3'), 'q2-pj1': FAC('GARAGE EXEMPLE', '400,00', '80,00', '480,00', 'F-2026-4') }, { tables: { factures: [{ id: 'X1', fournisseur: 'GARAGE EXEMPLE', date: '2025-01-01', montant_ttc: 1, societe: S }] } });
  await fenetre(page); await lent(page); await page.locator('.gpj-tout').click(); await page.locator('.gpj-x').click(); await page.evaluate(() => FP.traiterPieces.ouvrir(document.querySelector('.gav-go').closest('[id]'), FP_AVERIFIER._items.find((m) => m.id === 'AV-q2')));
  await expect.poll(() => base.table('factures').length, { timeout: 8000 }).toBe(3); await calme(page); await page.waitForTimeout(400);
  expect(base.table('factures').map((f) => f.numero_facture).filter(Boolean).sort()).toEqual(['F-2026-1', 'F-2026-2']); expect(ligne(base, 'AV-q1')).toMatchObject({ statut: 'applique' }); expect(ligne(base, 'AV-q1').pieces.every((p) => p.etat === 'fait' && p.resultat.traces.length)).toBe(true);
  expect(ligne(base, 'AV-q2').statut).toBe('a_verifier'); expect(ligne(base, 'AV-q2').pieces.some((p) => p.etat)).toBe(false);
});
test('deux contrats enregistrés coup sur coup : annuler l\'un ne touche pas à l\'autre', async ({ page, context }) => {
  const C2 = CONTRAT_DE.replaceAll('ZZ-901-ZZ', 'ZZ-902-ZZ').replaceAll('777 10 000001', '777 10 000002'), M = mail('q3', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }, { nom: 'c.pdf' }]);
  const base = await ouvrir(context, page, [M], { 'q3-pj0': CONTRAT_DE, 'q3-pj1': C2, 'q3-pj2': 'texte sans rapport avec la flotte, juste quelques mots pour remplir la page' }); await fenetre(page); await lent(page, 400);
  await piece(page, 0).locator('.gpj-ok').click(); await piece(page, 1).locator('.gpj-ok').click(); await expect(page.locator('.gpj-piece.fait')).toHaveCount(2, { timeout: 8000 }); await calme(page);
  await piece(page, 0).locator('.gpj-annuler').click(); await page.getByRole('button', { name: 'Annuler le rangement' }).click(); await expect(piece(page, 0)).not.toHaveClass(/fait/); await calme(page);
  expect(await page.evaluate(() => { const s = FP.settings.get(); return [s.assureurs.map((a) => a.police), Object.keys(s.assureurVeh), Object.keys(s.assurancePrimes)]; })).toEqual([['777 10 000002'], ['ZZ-902-ZZ'], ['ZZ-902-ZZ']]); expect(base.table('documents').every((d) => d.vehicule_id === 'V-2')).toBe(true);
});
test('deux écrans sur le même mail : la pièce déjà rangée n\'est ni refaite, ni ignorée', async ({ page, context }) => {
  const M = mail('q4', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }], { domaine: 'inconnu' }), F = { 'q4-pj0': FAC('GARAGE EXEMPLE', '100,00', '20,00', '120,00'), 'q4-pj1': CONTRAT_DE };
  const base = await ouvrir(context, page, [M], F); await fenetre(page); const L = base.tables.gmail_a_verifier[0]; L.pieces = L.pieces.map((p, i) => (i ? p : { ...p, v: (p.v || 0) + 1, etat: 'fait', resultat: { texte: 'Factures', traces: [{ t: 'ligne', table: 'factures', id: 'ZZ' }] } }));
  await piece(page, 0).locator('.gpj-ignorer').click(); await expect(piece(page, 0)).toHaveClass(/fait/); await expect(piece(page, 0)).toContainText('Rangée : Factures'); await calme(page); expect(base.table('factures')).toHaveLength(0); expect(ligne(base, 'AV-q4').pieces[0]).toMatchObject({ etat: 'fait', resultat: { texte: 'Factures' } });
});
test('refus de la base : rien n\'est dit « rangé », et le nouvel essai enregistre vraiment', async ({ page, context }) => {
  const M = mail('q5', [{ nom: 'a.pdf' }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'q5-pj0': FAC('GARAGE EXEMPLE', '100,00', '20,00', '120,00') }, { ia: () => ({ champs: [{ champ: 'fournisseur', valeur_normalisee: 'GARAGE EXEMPLE' }] }) });
  await page.evaluate(() => { const f = FP.db.update; FP.db.update = async (...x) => { await new Promise((r) => setTimeout(r, 1200)); return f.apply(FP.db, x); }; });   // la note de lecture du mail est encore en route : ce n'est pas la facture
  await fenetre(page); await page.evaluate(() => { const f = FP.db.insert; let n = 0; FP.db.insert = async (t, ...a) => (t === 'factures' && !n++ ? { error: { code: '22007', message: 'invalid input syntax for type date' } } : f.call(FP.db, t, ...a)); });
  await piece(page, 0).locator('.gpj-ok').click(); await expect(piece(page, 0).locator('.gpj-ok')).toBeEnabled({ timeout: 8000 }); await expect(piece(page, 0)).not.toHaveClass(/fait/); expect(base.table('factures')).toHaveLength(0); expect(await page.evaluate(() => [FP_DATA.factures.length, FP.persist._loadQ().filter((x) => x.table === 'factures' || x.failed).length])).toEqual([0, 0]);
  await piece(page, 0).locator('.gpj-ok').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page); expect(base.table('factures')).toHaveLength(1); expect(ligne(base, 'AV-q5').statut).toBe('applique');
});
test('date illisible (« 12/2026 ») : la case est vide et demandée, jamais envoyée telle quelle', async ({ page, context }) => {
  const M = mail('q6', [{ nom: 'a.pdf' }], { domaine: 'inconnu' }); await ouvrir(context, page, [M], { 'q6-pj0': 'SCAN' }, { ia: (t) => (t === 'detect' ? { type_document: 'facture_entretien', confiance: 'eleve' } : { champs: [['fournisseur', 'GARAGE EXEMPLE'], ['date', '12/2026'], ['montantTTC', '120']].map(([champ, valeur_normalisee]) => ({ champ, valeur_normalisee })) }) });
  await fenetre(page); await expect(piece(page, 0).locator('.gpj-va')).toHaveText('Indique la date de la facture.'); await expect(piece(page, 0).locator('.gpj-ok')).toBeDisabled(); await piece(page, 0).locator('[data-k="date"]').fill('2026-12-03'); await expect(piece(page, 0).locator('.gpj-ok')).toBeEnabled();
});
test('saisie normale : le curseur va où l\'on clique, la date tapée au clavier est la bonne, un seul clic suffit pour enregistrer', async ({ page, context }) => {
  const M = mail('q7', [{ nom: 'a.pdf' }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'q7-pj0': 'SCAN' }, { ia: () => null }); await fenetre(page); await type(page, 0, 'autre facture'); await expect(page.locator('.gpj-lit')).toHaveCount(0);
  const c = (k) => piece(page, 0).locator('[data-k="' + k + '"]'), clic = async (l) => { await l.scrollIntoViewIfNeeded(); let b, av; do { av = b; await page.waitForTimeout(60); b = await l.boundingBox(); } while (!av || av.y !== b.y);   /* défilement fini : on clique où la case est vraiment */ await page.mouse.move(b.x + 12, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); };
  for (const [k, v] of [['fournisseur', 'Garage'], ['numero', 'AB12'], ['montantHT', '100'], ['montantTVA', '20'], ['montantTTC', '120']]) { await clic(c(k)); await page.keyboard.type(v, { delay: 15 }); }
  await c('date').focus(); await page.keyboard.type(await page.evaluate(() => new Intl.DateTimeFormat(navigator.language).formatToParts(new Date(2026, 10, 5)).filter((p) => p.type !== 'literal').map((p) => p.value.padStart(2, '0')).join('')), { delay: 25 });
  await expect(c('date')).toHaveValue('2026-11-05'); for (const [k, v] of [['fournisseur', 'Garage'], ['numero', 'AB12'], ['montantHT', '100'], ['montantTVA', '20']]) await expect(c(k)).toHaveValue(v);
  await clic(piece(page, 0).locator('.gpj-ok')); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page); expect(base.table('factures')[0]).toMatchObject({ fournisseur: 'Garage', numero_facture: 'AB12', date: '2026-11-05', montant_ttc: 120 });
});
test('contrat : « Aucun contrat » respecté ; carte verte sans numéro reliée au contrat existant, jamais un doublon', async ({ page, context }) => {
  const tables = { settings_items: [['assureurs', 'a1', { id: 'a1', nom: 'Assurance Exemple AG', police: 'POL-1', assistance: '0102030405' }], ['assureurVeh', 'ZZ-902-ZZ', 'a1']].map(([collection, cle, valeur]) => ({ societe: S, collection, cle, valeur })) };
  const M = mail('q8', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }]), base = await ouvrir(context, page, [M], { 'q8-pj0': CONTRAT_DE, 'q8-pj1': 'Assurance Exemple AG\nInternationale Versicherungskarte\nGrüne Karte\nAmtliches Kennzeichen: ZZ-902-ZZ\nGültig vom 12.10.2026 bis 31.12.2027' }, { tables }); await fenetre(page);
  await expect(piece(page, 1).locator('[data-c="contrat"]')).toHaveValue('a1'); await piece(page, 0).locator('[data-c="contrat"]').selectOption(''); await expect(piece(page, 0).locator('.gpj-va')).toContainText('sans toucher aux contrats');
  await piece(page, 0).locator('.gpj-ok').click(); await expect(piece(page, 0)).toHaveClass(/fait/); await piece(page, 1).locator('.gpj-ok').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page);
  expect(await page.evaluate(() => { const s = FP.settings.get(); return [s.assureurs.map((a) => [a.id, a.police, a.assistance]), s.assureurVeh]; })).toEqual([[['a1', 'POL-1', '0102030405']], { 'ZZ-902-ZZ': 'a1' }]); expect(base.table('documents')).toHaveLength(3);
});
test('annuler la création d\'un véhicule complété depuis : refusé, rien n\'est perdu', async ({ page, context }) => {
  const M = mail('q9', [{ nom: 'cg.pdf' }, { nom: 'b.pdf' }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'q9-pj0': 'Certificat d\'immatriculation\nCarte grise\nImmatriculation : ZZ-977-ZZ\nDate de première immatriculation 01/02/2024', 'q9-pj1': CONTRAT_DE }, { ia: () => ({ champs: [{ champ: 'marque', valeur_normalisee: 'MG' }] }) }); await fenetre(page);
  await page.evaluate(() => { const s = document.querySelector('[data-i="0"] select[data-c="immat"]'); s.value = 'creer'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await expect(piece(page, 0).locator('.gpj-ok')).toBeEnabled(); await piece(page, 0).locator('.gpj-ok').click(); await expect(piece(page, 0)).toHaveClass(/fait/); await calme(page);
  await page.evaluate(() => { const v = FP.vehByImmat('ZZ-977-ZZ'); v.km = 5000; return FP.persist.update('vehicules', v.id, { km: 5000 }); }); await piece(page, 0).locator('.gpj-annuler').click(); await expect(page.getByText(/Le véhicule ZZ-977-ZZ a été modifié depuis/)).toBeVisible(); await calme(page); expect(base.table('vehicules').some((v) => v.immat === 'ZZ-977-ZZ' && v.km === 5000)).toBe(true);
});
test('sinistre : changer de véhicule ne garde jamais le dossier de l\'ancien ; « à choisir » est respecté', async ({ page, context }) => {
  const F = [{ id: 'F-SIN-1', type: 'sinistre', date: '2026-12-01', vehicule_immat: 'ZZ901ZZ', description: 'Choc avant', societe: S }], M = mail('q10', [{ nom: 'expertise.pdf' }], { domaine: 'inconnu', dossier_ref: { sinistreKey: 'F-SIN-1', plaque: 'ZZ-901-ZZ' } });
  await ouvrir(context, page, [M], { 'q10-pj0': 'Rapport d\'expertise automobile\nImmatriculation : ZZ-901-ZZ\nExpert : Cabinet Exemple' }, { tables: { factures: F } }); await fenetre(page); const d = piece(page, 0).locator('[data-c="dossier"]');
  await expect(d).toHaveValue('F-SIN-1'); await d.selectOption(''); await page.waitForTimeout(200); await expect(d).toHaveValue(''); await d.selectOption('F-SIN-1'); await vehicule(page, 0, 'ZZ-902-ZZ'); await expect(d).toHaveValue(''); await expect(d.locator('option')).toHaveCount(1);
});
test('deux choix de type rapprochés : le dernier gagne, la carte ne reste pas bloquée en lecture', async ({ page, context }) => {
  const M = mail('q11', [{ nom: 'a.pdf' }], { domaine: 'inconnu' }); await ouvrir(context, page, [M], { 'q11-pj0': 'SCAN' }, { ia: () => null }); await fenetre(page); await page.evaluate(() => { const f = FP2.lire; FP2.lire = async (...a) => { await new Promise((r) => setTimeout(r, 700)); return f(...a); }; });
  await type(page, 0, 'autre facture'); await type(page, 0, 'cession'); await vehicule(page, 0, 'ZZ-901-ZZ'); await expect(page.locator('.gpj-lit')).toHaveCount(0, { timeout: 4000 }); await expect(piece(page, 0).locator('.gpj-ok')).toBeEnabled();
});
test('pièce enregistrée depuis un autre écran puis mail remis à vérifier : elle peut être reprise', async ({ page, context }) => {
  const M = mail('q12', [{ nom: 'a.pdf' }], { domaine: 'facture' }); M.pieces[0].etat = 'fait'; M.pieces[0].resultat = { le: '2026-12-20' }; await ouvrir(context, page, [M], { 'q12-pj0': FACTURE_DE }); await page.locator('.gav-go').click(); await piece(page, 0).getByRole('button', { name: 'Reprendre' }).click(); await page.getByRole('button', { name: 'Reprendre', exact: true }).last().click();
  await expect(piece(page, 0).locator('[data-k="montantTTC"]')).toHaveValue('1428,00');
});
test('format qui ne s\'ouvre pas dans l\'écran choisi : dit clairement, le mail reste à vérifier', async ({ page, context }) => {
  const M = mail('q13', [{ nom: 'contrat.docx', plus: { analysable: false, kind: 'office' } }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'q13-pj0': 'x' }); await fenetre(page); await type(page, 0, 'contrat de leasing'); await vehicule(page, 0, 'ZZ-901-ZZ');
  await expect(piece(page, 0).locator('.gpj-va')).toContainText('Ce format ne s’ouvre pas dans Contrats'); await expect(piece(page, 0).locator('.gpj-ok')).toBeDisabled(); expect(ligne(base, 'AV-q13').statut).toBe('a_verifier');
});
test('« marquer » : un rendez-vous sans pièce clôt le mail ; le relevé écarté n\'est plus attendu', async ({ page, context }) => {
  const R = { ...mail('q14', [], { domaine: 'maintenance' }) }, D = mail('q15', [{ nom: 'x_E-SUMMARY.pdf' }, { nom: 'x_E-INVOICE.pdf' }], { domaine: 'facture' }), base = await ouvrir(context, page, [D, R], {});
  await page.evaluate(async () => { await FP.mailPieces.marquer('AV-q14', undefined, null, { clore: true }); await FP.mailPieces.marquer('AV-q15', 'q15-pj1', null, { ecarter: ['q15-pj0'] }); }); await calme(page);
  expect(ligne(base, 'AV-q14').statut).toBe('applique'); expect(ligne(base, 'AV-q15')).toMatchObject({ statut: 'applique' }); expect(ligne(base, 'AV-q15').pieces.map((p) => p.etat)).toEqual(['ignore', 'fait']);
});
test('coupure passagère du réseau pendant la lecture : réessayée toute seule', async ({ page, context }) => {
  const M = mail('q16', [{ nom: 'photo.pdf' }], { domaine: 'inconnu' }); await ouvrir(context, page, [M], { 'q16-pj0': 'SCAN' }, { ia: (t) => (t === 'detect' ? { type_document: 'carte_identite', confiance: 'eleve' } : { champs: [{ champ: 'numeroPiece', valeur_normalisee: 'ZZ0000001' }] }) });
  await page.evaluate(() => { const f = FP.scanIA; let n = 0; FP.scanIA = async (...a) => { if (!n++) { FP._scanLastErr = 'TypeError: Failed to fetch'; return null; } return f(...a); }; }); await fenetre(page);
  await expect(piece(page, 0).locator('[data-k="numeroPiece"]')).toHaveValue('ZZ0000001'); await expect(piece(page, 0).locator('.gpj-relire')).toHaveCount(0);
});
test('un collègue termine une pièce pile entre la lecture et l\'écriture du mail : son travail n\'est pas effacé', async ({ page, context }) => {
  const M = mail('q17', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'q17-pj0': 'SCAN', 'q17-pj1': 'SCAN' }, { ia: () => null });
  await page.exposeFunction('collegue', () => { const L = base.tables.gmail_a_verifier[0]; L.pieces = L.pieces.map((p, i) => (i ? p : { ...p, v: (p.v || 0) + 1, etat: 'fait', resultat: { texte: 'Factures' } })); });
  await page.evaluate(() => { const f = FP.mailPieces.lire; let n = 0; FP.mailPieces.lire = async function (...a) { const r = await f.apply(this, a); if (!n++) await window.collegue(); return r; }; });
  const r = await page.evaluate(() => FP.mailPieces.modifier('AV-q17', (L) => L.map((x) => (x.attachmentId === 'q17-pj1' ? { ...x, etat: 'fait', resultat: { texte: 'Contrats' } } : x)), true)); await calme(page);
  expect(ligne(base, 'AV-q17').pieces.map((p) => [p.etat, p.resultat.texte])).toEqual([['fait', 'Factures'], ['fait', 'Contrats']]); expect([r.statut, ligne(base, 'AV-q17').statut]).toEqual(['applique', 'applique']);
});

// ---- Deuxième relecture du 26/12/2026 ----
test('pendant l\'enregistrement, la carte est figée : ni « Ignorer », ni changement de champ', async ({ page, context }) => {
  const M = mail('r1', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'r1-pj0': FAC('GARAGE EXEMPLE', '100,00', '20,00', '120,00', 'F-2026-1'), 'r1-pj1': FAC('GARAGE EXEMPLE', '200,00', '40,00', '240,00', 'F-2026-2') }, { tables: { factures: [{ id: 'X1', fournisseur: 'GARAGE EXEMPLE', date: '2025-01-01', montant_ttc: 1, societe: S }] } }); await fenetre(page); await lent(page, 1200);
  await page.locator('.gpj-tout').click(); expect(await piece(page, 0).locator('.gpj-ignorer').evaluate((x) => [x.inert, x.closest('section').querySelector('.gpj-gr').inert])).toEqual([true, true]);
  await piece(page, 1).locator('[data-k="montantTTC"]').fill(''); await expect.poll(() => ligne(base, 'AV-r1').pieces[0].etat, { timeout: 8000 }).toBe('fait'); await page.waitForTimeout(1500); await calme(page);
  expect(base.table('factures').map((f) => f.montant_ttc).sort((a, b) => a - b)).toEqual([1, 120]); expect(ligne(base, 'AV-r1').pieces[1].etat).toBeUndefined(); await expect(piece(page, 1).locator('.gpj-va')).toHaveText('Indique le montant TTC.');
});
test('« à voir » n\'est pas un montant ; un clic juste après une saisie compte', async ({ page, context }) => {
  const M = mail('r2', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'r2-pj0': FAC('GARAGE EXEMPLE', '100,00', '20,00', '120,00', 'F-2026-1'), 'r2-pj1': FAC('GARAGE EXEMPLE', '200,00', '40,00', '240,00', 'F-2026-2') }, { tables: { factures: [{ id: 'X1', fournisseur: 'GARAGE EXEMPLE', date: '2025-01-01', montant_ttc: 1, societe: S }] } }); await fenetre(page);
  const t = piece(page, 0).locator('[data-k="montantTTC"]'); await t.fill('à voir'); await expect(piece(page, 0).locator('.gpj-ok')).toBeDisabled(); await t.fill('120'); await piece(page, 0).locator('[data-k="description"]').fill('Révision');
  const b = await page.locator('.gpj-tout').boundingBox(); await page.mouse.move(b.x + 20, b.y + 15); await page.mouse.down(); await page.waitForTimeout(70); await page.mouse.up(); await expect.poll(() => base.table('factures').length, { timeout: 8000 }).toBe(3);
});
test('conducteur retapé : l\'ancien choix ne vaut plus, le permis va à la bonne personne', async ({ page, context }) => {
  const cond = (key, prenom, nom) => ({ key, name: prenom + ' ' + nom, prenom, nom, societe: S }), M = mail('r3', [{ nom: 'permis.pdf' }], { domaine: 'conddoc' });
  const base = await ouvrir(context, page, [M], { 'r3-pj0': 'SCAN' }, { ia: (t) => (t === 'detect' ? { type_document: 'permis_conduire', confiance: 'eleve' } : { champs: [{ champ: 'numeroPermis', valeur_normalisee: '12AB34567' }] }), tables: { conducteurs: [cond('alex-exemple', 'Alex', 'EXEMPLE'), cond('zoe-modele', 'Zoé', 'MODELE')] } }); await fenetre(page);
  const c = piece(page, 0).locator('[data-c="cond"]'); await c.click(); await page.locator('.fp-jsmenu:visible .fp-cp-it', { hasText: 'Alex' }).click(); await expect(piece(page, 0).locator('.gpj-va')).toContainText('la fiche de Alex EXEMPLE');
  await c.fill('Zoé MODEL'); await expect(piece(page, 0).locator('.gpj-ok')).toBeDisabled(); await c.fill('Zoé MODELE'); await piece(page, 0).locator('[data-k="numeroPermis"]').click(); await expect(piece(page, 0).locator('.gpj-va')).toContainText('la fiche de Zoé MODELE');
  await piece(page, 0).locator('.gpj-ok').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page); const P = Object.fromEntries(base.table('conducteurs').map((x) => [x.key, !!x.permis_url])); expect(P).toEqual({ 'alex-exemple': false, 'zoe-modele': true });
});
test('après avoir rechargé la page, « Annuler » remet vraiment tout (contrat, échéance, pièce d\'identité, amende)', async ({ page, context }) => {
  const M = mail('r4', [{ nom: 'contrat.pdf' }, { nom: 'cni.pdf' }, { nom: 'avis.pdf' }, { nom: 'reste.pdf' }], { domaine: 'inconnu' });
  const ia = (t, x) => (t === 'detect' ? (/CNI/.test(x) ? { type_document: 'carte_identite', confiance: 'eleve' } : null) : t === 'carte_identite' ? { champs: [{ champ: 'numeroPiece', valeur_normalisee: 'ZZ0000001' }] } : t === 'avis_contravention' ? { champs: [['numeroAvis', '1234567890'], ['montantMinore', '45'], ['montantForfaitaire', '68'], ['dateInfraction', '2026-12-01']].map(([champ, valeur_normalisee]) => ({ champ, valeur_normalisee })) } : { champs: [] });
  const base = await ouvrir(context, page, [M], { 'r4-pj0': CONTRAT_DE, 'r4-pj1': 'SCAN CNI', 'r4-pj2': 'AVIS DE CONTRAVENTION\nAmende forfaitaire\nN° de l\'avis : 1234567890\nMontant minoré 45,00', 'r4-pj3': 'SCAN' }, { ia }); await fenetre(page);
  const c = piece(page, 1).locator('[data-c="cond"]'); await c.click(); await page.locator('.fp-jsmenu:visible .fp-cp-it', { hasText: 'Alex' }).click();
  for (const i of [0, 1, 2]) { await piece(page, i).locator('.gpj-ok').click(); await expect(piece(page, i)).toHaveClass(/fait/, { timeout: 8000 }); } await calme(page); await page.waitForTimeout(400); await calme(page); await page.reload(); await page.locator('.gav-go').click();
  for (const i of [0, 1, 2]) { await piece(page, i).locator('.gpj-annuler').click(); await page.getByRole('button', { name: 'Annuler le rangement' }).click(); await expect(piece(page, i)).not.toHaveClass(/fait/, { timeout: 8000 }); } await calme(page);
  expect(await page.evaluate(() => { const s = FP.settings.get(), v = (x) => Object.values(x || {}).flat().length; return [v(s.assureurs), v(s.assureurVeh), v(s.assuranceEcheance), v(s.assurancePrimes), v(s.condDocs)]; })).toEqual([0, 0, 0, 0, 0]); expect(base.table('amendes')).toHaveLength(0); expect(base.table('documents')).toHaveLength(0);
});
test('véhicule sans assureur rattaché : le premier assureur de la liste n\'est jamais proposé d\'office', async ({ page, context }) => {
  const tables = { settings_items: [['assureurs', 'a1', { id: 'a1', nom: 'Premier Assureur', police: 'POL-1' }], ['assureurs', 'a2', { id: 'a2', nom: 'Second Assureur', police: 'POL-2' }], ['assureurVeh', 'ZZ-901-ZZ', 'a2']].map(([collection, cle, valeur]) => ({ societe: S, collection, cle, valeur })) };
  const M = mail('r5', [{ nom: 'a.pdf' }], { domaine: 'inconnu' }); await ouvrir(context, page, [M], { 'r5-pj0': 'SCAN' }, { ia: () => null, tables }); await fenetre(page); await type(page, 0, 'attestation'); await vehicule(page, 0, 'ZZ-902-ZZ'); await expect(piece(page, 0).locator('[data-c="contrat"]')).toHaveValue('');
  await vehicule(page, 0, 'ZZ-901-ZZ'); await expect(piece(page, 0).locator('[data-c="contrat"]')).toHaveValue('a2'); await expect(piece(page, 0)).toContainText('Contrat actuel du véhicule');
});
test('avoir : compté en moins, avec son numéro ; acompte sans HT ni TVA : signalé, jamais en groupe', async ({ page, context }) => {
  const AV = 'GARAGE EXEMPLE\nAVOIR N° AV-2026-02\nSur facture n° F-2026-05\nDate : 10/12/2026\nImmatriculation : ZZ-901-ZZ\nRévision\nTotal HT 100,00\nTVA 20,00\nTotal TTC 120,00', AC = 'GARAGE EXEMPLE\nFACTURE N° F-2026-77\nDate : 10/12/2026\nRévision\nTotal 1 200,00\nAcompte versé 400,00\nNet à payer 800,00';
  const M = mail('r6', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'r6-pj0': AV, 'r6-pj1': AC }, { ia: () => null, tables: { factures: [{ id: 'X1', fournisseur: 'GARAGE EXEMPLE', numero_facture: 'F-2026-05', date: '2026-12-01', montant_ttc: 120, societe: S }] } }); await fenetre(page);
  await expect(piece(page, 0).locator('.gpj-lu')).toContainText('Avoir (argent rendu, compté en moins)'); await expect(piece(page, 0).locator('.gpj-deja')).toBeHidden(); await expect(piece(page, 1).locator('.gpj-faux')).toContainText('Montants à vérifier'); await expect(page.locator('.gpj-tout')).toBeHidden();
  await piece(page, 0).locator('.gpj-ok').click(); await expect(piece(page, 0)).toHaveClass(/fait/); await calme(page); expect(base.table('factures').find((f) => f.id !== 'X1')).toMatchObject({ numero_facture: 'AV-2026-02', montant_ttc: -120, montant_ht: -100, montant_tva: -20 });
});
test('« Renault Clio » n\'est pas le fournisseur ; date loin de celle du mail : signalée', async ({ page, context }) => {
  const M = mail('r7', [{ nom: 'a.pdf' }], { domaine: 'inconnu' }); await ouvrir(context, page, [M], { 'r7-pj0': 'CARROSSERIE INVENTEE\nVéhicule : Renault Clio\nFACTURE N° F-2026-11\nDate de facture : 03/12/2021\nRévision\nTotal HT 100,00\nTVA 20,00\nTotal TTC 120,00' }, { ia: () => ({ champs: [{ champ: 'fournisseur', valeur_normalisee: 'Carrosserie Inventee' }] }), tables: { factures: [{ id: 'X1', fournisseur: 'Renault', date: '2025-01-01', montant_ttc: 1, societe: S }] } });
  await fenetre(page); await expect(piece(page, 0).locator('[data-k="fournisseur"]')).toHaveValue('Carrosserie Inventee'); await expect(piece(page, 0).locator('.gpj-faux')).toContainText('est loin de celle du mail'); await piece(page, 0).locator('[data-k="date"]').fill('2026-12-03'); await expect(piece(page, 0).locator('.gpj-faux')).toBeHidden();
});
test('contrat rangé en « Aucun contrat » : sa facture n\'est pas bloquée ; mail non noté : le nouvel essai garde de quoi annuler', async ({ page, context }) => {
  const M = mail('r8', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }]), base = await ouvrir(context, page, [M], { 'r8-pj0': CONTRAT_DE, 'r8-pj1': FACTURE_DE }); await fenetre(page); await piece(page, 0).locator('[data-c="contrat"]').selectOption(''); await expect(piece(page, 1).locator('[data-c="contrat"]')).toHaveValue('');
  await page.evaluate(() => { const f = FP.mailPieces.modifier; let n = 0; FP.mailPieces.modifier = async function (id, fn, st) { if (st && !n++) throw new Error('coupure'); return f.call(this, id, fn, st); }; });
  await piece(page, 1).locator('.gpj-ok').click(); await expect(piece(page, 1).locator('.gpj-ok')).toBeEnabled({ timeout: 8000 }); await expect(piece(page, 1)).not.toHaveClass(/fait/); expect(base.table('factures')).toHaveLength(1);
  await piece(page, 1).locator('.gpj-ok').click(); await expect(piece(page, 1)).toHaveClass(/fait/); await calme(page); expect(base.table('factures')).toHaveLength(1); expect(ligne(base, 'AV-r8').pieces[1].resultat.traces.some((t) => t.id === 'FA-r8-1')).toBe(true);
});
test('fiche refusée par la base : l\'écran revient en arrière, le nouvel essai enregistre vraiment', async ({ page, context }) => {
  const M = mail('r9', [{ nom: 'ct.pdf' }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'r9-pj0': 'Hauptuntersuchung\nPrüfbericht\nAmtliches Kennzeichen: ZZ-902-ZZ\nDatum: 04.12.2026' }, { ia: () => ({ champs: [{ champ: 'prochainCT', valeur_normalisee: '2028-12-04' }] }) }); await fenetre(page);
  await page.evaluate(() => { const f = FP.db.update; let n = 0; FP.db.update = async (t, ...a) => (t === 'vehicules' && !n++ ? { error: { code: '42501', message: 'row-level security' } } : f.call(FP.db, t, ...a)); });
  await piece(page, 0).locator('.gpj-ok').click(); await expect(piece(page, 0).locator('.gpj-ok')).toBeEnabled({ timeout: 8000 }); expect(await page.evaluate(() => FP.vehByImmat('ZZ-902-ZZ').prochainCT || null)).toBeNull();
  await piece(page, 0).locator('.gpj-ok').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page); expect(base.table('vehicules').find((v) => v.id === 'V-2').prochain_ct).toBe('2028-12-04');
});
test('ignorée par erreur puis reprise : la saisie est de nouveau gardée avec le mail', async ({ page, context }) => {
  const M = mail('r10', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'r10-pj0': 'SCAN', 'r10-pj1': 'SCAN' }, { ia: () => null }); await fenetre(page); await type(page, 0, 'autre facture'); await piece(page, 0).locator('[data-k="montantTTC"]').fill('55'); await page.waitForTimeout(700);
  await piece(page, 0).locator('.gpj-ignorer').click(); await expect(piece(page, 0)).toHaveClass(/fait/); await piece(page, 0).locator('.gpj-annuler').click(); await expect(piece(page, 0)).not.toHaveClass(/fait/); await calme(page); expect(ligne(base, 'AV-r10').pieces[0].choix).toMatchObject({ type: 'facture-autre', champs: { montantTTC: '55' } });
});
test('vérification de doublon lente : la carte ne se dit prête qu\'une fois finie, un choix n\'est jamais effacé par un redessin', async ({ page, context }) => {
  const M = mail('r11', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }]); await ouvrir(context, page, [M], { 'r11-pj0': CONTRAT_DE, 'r11-pj1': FACTURE_DE });
  await page.evaluate(() => { const d = FP.traiterPieces.doublon; window.__tot = []; FP.traiterPieces.doublon = async (r, ...a) => { if (r.type === 'contrat-assurance') { await new Promise((k) => setTimeout(k, 1200)); if (!document.querySelector('[data-i="0"] .gpj-lit')) window.__tot.push('prête trop tôt'); } return d(r, ...a); }; const l = FP.traiterPieces.lire; FP.traiterPieces.lire = async (f, ...a) => { const x = await l(f, ...a); if (f.name === 'b.pdf') await new Promise((k) => setTimeout(k, 600)); return x; }; });
  await fenetre(page); await page.waitForTimeout(1300); expect(await page.evaluate(() => window.__tot)).toEqual([]); await piece(page, 0).locator('[data-c="contrat"]').selectOption(''); await expect(piece(page, 1).locator('[data-c="contrat"]')).toHaveValue('');
});
const AVIS = 'AVIS DE CONTRAVENTION\nNuméro de l\'avis : 1234567890\nImmatriculation : ZZ-901-ZZ\nAmende forfaitaire minorée : 90,00 €\nAmende forfaitaire : 135,00 €';
const IA_AVIS = (t) => (t === 'detect' ? { type_document: 'avis_contravention', confiance: 'eleve' } : { champs: [['numeroAvis', '1234567890'], ['montantMinore', '90.00'], ['montantForfaitaire', '135.00'], ['dateInfraction', '2026-12-01']].map(([champ, valeur_normalisee]) => ({ champ, valeur_normalisee })) });
test('conducteur tapé puis « Enregistrer » aussitôt : c\'est ce nom-là, jamais celui du véhicule ; nom inconnu : on demande', async ({ page, context }) => {
  const M = mail('r12', [{ nom: 'avis.pdf' }], { domaine: 'inconnu' }), base = await ouvrir(context, page, [M], { 'r12-pj0': AVIS }, { ia: IA_AVIS, tables: { vehicules: [V(1, { chauffeur: 'Sam' }), V(2)] } }); await fenetre(page); await type(page, 0, 'avis de contravention'); await vehicule(page, 0, 'ZZ-901-ZZ');
  const c = piece(page, 0).locator('[data-c="cond"]'), ok = piece(page, 0).locator('.gpj-ok'); await expect(piece(page, 0)).toContainText('Laissé vide : Sam');
  if (!await piece(page, 0).locator('[data-k="montantMinore"]').inputValue()) await piece(page, 0).locator('[data-k="montantMinore"]').fill('90');
  await c.fill('Lou NOUVEAU'); await expect(piece(page, 0).locator('.gpj-va')).toContainText('« Lou NOUVEAU » : choisis-le dans la liste, ou crée-le.'); await expect(ok).toBeDisabled();
  await c.fill('Alex EXEMPLE'); await ok.click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page); expect(base.table('amendes')).toHaveLength(1); expect(base.table('amendes')[0].prenom).toMatch(/^Alex/);
});
test('contrat du même assureur mais d\'un autre véhicule : proposé, jamais enregistré en groupe sans ton accord', async ({ page, context }) => {
  const tables = { settings_items: [['assureurs', 'a1', { id: 'a1', nom: 'Assurance Exemple AG', police: '' }], ['assureurVeh', 'ZZ-902-ZZ', 'a1']].map(([collection, cle, valeur]) => ({ societe: S, collection, cle, valeur })) };
  const C = 'Assurance Exemple AG\nCONDITIONS PARTICULIÈRES\nContrat d\'assurance automobile\nRéférence client 998877\nVéhicule ZZ-901-ZZ\nPrime annuelle TTC 900,00 €', M = mail('r13', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }]); await ouvrir(context, page, [M], { 'r13-pj0': C, 'r13-pj1': FACTURE_DE }, { tables }); await fenetre(page);
  await expect(piece(page, 0).locator('[data-c="contrat"]')).toHaveValue('a1'); await expect(piece(page, 0)).toContainText('Même assureur, à vérifier'); await expect(page.locator('.gpj-tout')).not.toContainText('2');
  await piece(page, 0).locator('[data-c="contrat"]').selectOption('nouveau'); await expect(piece(page, 0).locator('.gpj-va')).toContainText('Contrats'); await expect(piece(page, 0)).not.toContainText('Même assureur, à vérifier');
});
test('fournisseur connu : seulement s\'il se nomme en tête, jamais un partenaire, une rue ou un ancien contrat', async ({ page, context }) => {
  const M = mail('r14', [{ nom: 'a.pdf' }], { domaine: 'inconnu' }); await ouvrir(context, page, [M], { 'r14-pj0': 'SCAN' }, { ia: () => null, tables: { factures: ['Norauto', 'Leroy', 'Europcar', 'Garage du Pont'].map((fournisseur, i) => ({ id: 'F' + i, fournisseur, date: '2026-01-01', montant_ttc: 1, societe: S })) } });
  expect(await page.evaluate(() => ['Pneus du Coin\nAgréé Norauto\nFACTURE', 'Pneus du Coin\n12 rue Leroy\nFACTURE', 'Garage Z\nRéf. dossier Europcar\nFACTURE', 'Pneus du Coin et Norauto\nFACTURE', 'SARL Norauto Lyon\nFACTURE', 'GARAGE DU PONT\nFACTURE', 'Ets Leroy\nFACTURE'].map((t) => FP.traiterPieces.nomConnu(t, 'facture-entretien')))).toEqual(['', '', '', '', 'Norauto', 'Garage du Pont', 'Leroy']);
});
test('le texte et l\'IA ne lisent pas le même total : dit avant d\'enregistrer', async ({ page, context }) => {
  const M = mail('r15', [{ nom: 'a.pdf' }], { domaine: 'inconnu' }); await ouvrir(context, page, [M], { 'r15-pj0': 'PETIT ATELIER\nFACTURE N° PA-12\nRévision du véhicule ZZ-901-ZZ\nDate : 03/12/2026\nTotal TTC 100,00' }, { ia: (t) => (t === 'detect' ? { type_document: 'facture_entretien', confiance: 'eleve' } : { champs: [['fournisseur', 'Petit Atelier'], ['montantHT', '180.00'], ['montantTVA', '36.00'], ['montantTTC', '216.00']].map(([champ, valeur_normalisee]) => ({ champ, valeur_normalisee })) }) });
  await fenetre(page); await expect(piece(page, 0).locator('.gpj-faux')).toBeVisible(); await expect(piece(page, 0).locator('.gpj-ok')).toHaveText('Enregistrer quand même');
});
test('facture sans mot d\'entretien (dépannage) : fournisseur trouvé ; sans fournisseur, jamais enregistrée en groupe', async ({ page, context }) => {
  const F = (tete) => tete + '\nFACTURE N° D-12\nVéhicule ZZ-901-ZZ\nDate : 03/12/2026\nDépannage remorquage 100,00\nTotal HT 100,00\nTVA 20,00\nTotal TTC 120,00', M = mail('r16', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }], { domaine: 'inconnu' });
  await ouvrir(context, page, [M], { 'r16-pj0': F('Garage du Coin'), 'r16-pj1': F('') }, { ia: () => null, tables: { factures: [{ id: 'F1', fournisseur: 'Garage du Coin', date: '2026-01-01', montant_ttc: 1, societe: S }] } }); await fenetre(page);
  await expect(piece(page, 0).locator('[data-k="fournisseur"]')).toHaveValue('Garage du Coin'); await expect(piece(page, 1).locator('[data-k="fournisseur"]')).toHaveValue(''); await expect(page.locator('.gpj-tout')).not.toContainText('2');
});
test('attestation d\'assurance de la nouvelle année : la fin est lue, jamais un début après la fin gardée', async ({ page, context }) => {
  const tables = { settings_items: [['assuranceEcheance', 'ZZ-901-ZZ', { debut: '2025-01-01', fin: '2025-12-31', police: 'P1' }]].map(([collection, cle, valeur]) => ({ societe: S, collection, cle, valeur })) }, M = mail('r17', [{ nom: 'a.pdf' }]);
  await ouvrir(context, page, [M], { 'r17-pj0': 'Assurance Exemple AG\nATTESTATION D\'ASSURANCE\nCarte verte\nN° de contrat : 12345678\nVéhicule ZZ-901-ZZ\nValable du 01/01/2026 au 31/12/2026' }, { tables }); await fenetre(page); await expect(piece(page, 0).locator('[data-k="dateFin"]')).toHaveValue('2026-12-31');
  expect(await page.evaluate(() => { FP.assuranceApplyScan({ assureur: 'Assurance Exemple AG', dateDebut: '2026-01-01' }, FP.vehByImmat('ZZ-901-ZZ')); return FP.settings.get().assuranceEcheance['ZZ-901-ZZ']; })).toMatchObject({ debut: '2026-01-01', fin: '' });
});
test('total non prouvé : l\'IA tranche seulement avec un total écrit dans le document', async ({ page, context }) => {
  const T = 'PETIT ATELIER\nFACTURE N° PA-13\nRévision du véhicule ZZ-901-ZZ\nDate : 03/12/2026\nMontant total 216,00\nPart assurance 116,00\nNet à payer 100,00', M = mail('r18', [{ nom: 'a.pdf' }], { domaine: 'inconnu' }); await ouvrir(context, page, [M], { 'r18-pj0': T }, { ia: () => ({ champs: [['fournisseur', 'Petit Atelier'], ['montantHT', '180.00'], ['montantTVA', '36.00'], ['montantTTC', '216.00']].map(([champ, valeur_normalisee]) => ({ champ, valeur_normalisee })) }) });
  await fenetre(page); await expect(piece(page, 0).locator('[data-k="montantTTC"]')).toHaveValue(/^216/); await expect(piece(page, 0).locator('.gpj-faux')).toBeHidden(); await expect(piece(page, 0).locator('.gpj-ok')).toHaveText('Enregistrer cette pièce');
});
test('total avancé par l\'IA mais écrit nulle part, ou plus petit qu\'un autre total : jamais donné pour sûr', async ({ page, context }) => {
  const C = (v) => ({ champs: Object.entries(v).map(([champ, valeur_normalisee]) => ({ champ, valeur_normalisee })) }), T = 'PETIT ATELIER\nFACTURE N° PA-14\nVéhicule ZZ-901-ZZ\nDate : 03/12/2026\n'; let n = 0;
  const M = mail('r19', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }], { domaine: 'inconnu' }); await ouvrir(context, page, [M], { 'r19-pj0': T + 'Lavage complet\nTTC : 60,00 €', 'r19-pj1': T.replace('14', '15') + 'Total HT 200,00\nTVA 40,00\nTotal TTC 240,00\nTotal HT 300,00\nTVA 60,00\nTotal TTC 360,00\nFrais 12,00\nTotal du relevé 612,00' }, { ia: () => C(n++ ? { fournisseur: 'Petit Atelier', montantHT: '200.00', montantTVA: '40.00', montantTTC: '240.00' } : { fournisseur: 'Petit Atelier', montantTTC: '600.00' }) });
  await fenetre(page); for (const i of [0, 1]) await expect(piece(page, i).locator('.gpj-faux')).toContainText('Montants à vérifier'); await expect(page.locator('.gpj-tout')).toBeHidden();
});
