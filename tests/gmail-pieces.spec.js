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
  const M = mail('m1', [{ nom: 'DOC221226-154247.pdf' }, { nom: 'DOC221226-154238.pdf' }]);
  const base = await ouvrir(context, page, [M], { 'm1-pj0': CONTRAT_DE, 'm1-pj1': FACTURE_DE }); await fenetre(page);
  await expect(piece(page, 0).locator('.gpj-lu')).toHaveText('4 pages en allemand. Lu : contrat d\'assurance (pages 1 à 3) et carte verte (page 4), plaque ZZ-901-ZZ.');
  await expect(piece(page, 1).locator('.gpj-ira')).toContainText('Factures, catégorie Assurance, reliée à ZZ-901-ZZ et au contrat. Comptée une seule fois');
  await page.locator('.gpj-tout').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page);
  expect(ligne(base, 'AV-m1')).toMatchObject({ statut: 'applique' });
  const f = base.table('factures'); expect(f).toHaveLength(1); expect(f[0]).toMatchObject({ type: 'assurance', montant_ttc: 1837.76, montant_ht: 1544.34, montant_tva: 293.42, numero_facture: '2026-000777', vehicule_immat: 'ZZ901ZZ', fournisseur: 'Assurance Exemple AG', description: 'Assurance automobile, contrat 406 30 000001', societe: S });
  expect(base.table('documents').map((d) => [d.type, d.vehicule_id, d.societe]).sort()).toEqual([['assurance', 'V-1', S], ['contrat-assurance', 'V-1', S]]);
  const R = await page.evaluate(() => { const v = FP_DATA.vehicules[0], a = FP.assureurOf(v); return { police: a.police, nom: a.nom, ech: FP.assuranceEcheanceOf(v), prime: FP.primeVeh(v), exploitation: FP.coutFactureExploit(FP_DATA.factures[0]), annuelle: FP.assuranceAnnuelle(FP_DATA.vehicules) }; });
  expect(R).toEqual({ police: '406 30 000001', nom: 'Assurance Exemple AG', ech: { debut: '2026-11-02', fin: '2028-01-01', police: '406 30 000001' }, prime: 1837.76, exploitation: false, annuelle: 1837.76 });
});

test('« Annuler » remet tout comme avant ; refaire ne crée pas de doublon', async ({ page, context }) => {
  const avant = [['assureurs', 'a1', { id: 'a1', nom: 'Ancien Assureur', police: 'OLD-1' }], ['assureurVeh', 'ZZ-901-ZZ', 'a1'], ['assurancePrimes', 'ZZ-901-ZZ', { ht: null, ttc: 900 }]].map(([collection, cle, valeur]) => ({ societe: S, collection, cle, valeur, ordre: 0 }));
  const M = mail('m1', [{ nom: 'DOC221226-154247.pdf' }, { nom: 'autre.pdf' }]);
  const base = await ouvrir(context, page, [M], { 'm1-pj0': CONTRAT_DE, 'm1-pj1': 'texte sans rapport avec la flotte, juste quelques mots pour remplir la page' }, { tables: { settings_items: avant } }); await fenetre(page);
  const lire = () => page.evaluate(() => { const s = FP.settings.get(); return JSON.parse(JSON.stringify({ a: s.assureurs, v: s.assureurVeh, p: s.assurancePrimes, e: s.assuranceEcheance || {} })); }), t0 = await lire();
  await expect(piece(page, 0).getByText(/Remplacera 900/)).toBeVisible();
  for (let n = 0; n < 2; n++) {
    await piece(page, 0).locator('.gpj-ok').click(); await expect(piece(page, 0)).toHaveClass(/fait/); await calme(page);
    expect((await lire()).a.map((x) => x.police).sort()).toEqual(['406 30 000001', 'OLD-1']); expect(base.table('documents')).toHaveLength(2); expect(ligne(base, 'AV-m1').statut).toBe('a_verifier');
    await piece(page, 0).locator('.gpj-annuler').click(); await page.getByRole('button', { name: 'Annuler le rangement' }).click(); await expect(piece(page, 0)).not.toHaveClass(/fait/); await calme(page);
    expect(await lire()).toEqual(t0); expect(base.table('documents')).toHaveLength(0); expect(ligne(base, 'AV-m1').pieces[0].etat).toBeUndefined();
  }
});
test('le choix fait à la main l\'emporte et survit à une actualisation ; une pièce rangée le reste', async ({ page, context }) => {
  const M = mail('m1', [{ nom: 'contrat.pdf' }, { nom: 'facture.pdf' }]);
  const base = await ouvrir(context, page, [M], { 'm1-pj0': CONTRAT_DE, 'm1-pj1': FACTURE_DE }); await fenetre(page);
  await type(page, 0, 'attestation'); await vehicule(page, 0, 'ZZ-902-ZZ'); await piece(page, 0).locator('[data-k="numeroPolice"]').fill('MON-CONTRAT-9'); await expect(piece(page, 0).getByText('Choisi par toi : ne sera plus modifié')).toBeVisible();
  await page.waitForTimeout(700); await calme(page); await page.reload(); await expect(page.locator('.gav-go')).toHaveText('📎 Traiter les 2 pièces jointes'); await fenetre(page);
  await expect(piece(page, 0).locator('.fp-dtp-val')).toHaveText('Attestation d\'assurance (carte verte)'); await expect(piece(page, 0).locator('[data-k="numeroPolice"]')).toHaveValue('MON-CONTRAT-9'); await expect(piece(page, 0).locator('.gpj-ira')).toContainText('ZZ-902-ZZ');
  await piece(page, 0).locator('.gpj-ok').click(); await expect(piece(page, 0)).toHaveClass(/fait/); await calme(page); await page.reload(); await expect(page.locator('.gav-go')).toHaveText('📎 Continuer (1 sur 2 traitée)');
  expect(base.table('documents').map((d) => [d.type, d.vehicule_id])).toEqual([['assurance', 'V-2']]); await fenetre(page); await expect(piece(page, 0)).toHaveClass(/fait/); await expect(piece(page, 1)).not.toHaveClass(/fait/);
});
test('plusieurs véhicules et plusieurs rubriques dans un mail ; une pièce ignorée ; le mail n\'est traité qu\'à la fin', async ({ page, context }) => {
  const M = mail('m2', [{ nom: 'a.pdf' }, { nom: 'b.pdf' }, { nom: 'fuehrerschein.pdf' }, { nom: 'image001.png', mime: 'image/png' }], { domaine: 'inconnu', objet: 'Dokumente' });
  const base = await ouvrir(context, page, [M], { 'm2-pj0': 'Garage Exemple\nFACTURE N° F-2026-11\nDate de facture : 03/12/2026\nImmatriculation : ZZ-901-ZZ\nRévision et vidange, main d\'oeuvre\nTotal HT 100,00 €\nTVA 20,00 €\nTotal TTC 120,00 €',
    'm2-pj1': 'Hauptuntersuchung\nPrüfbericht\nAmtliches Kennzeichen: ZZ-902-ZZ\nDatum: 04.12.2026', 'm2-pj2': 'FÜHRERSCHEIN\nBUNDESREPUBLIK DEUTSCHLAND\nExemple Alex\nB 12345678', 'm2-pj3': 'x' }, { ia: (t) => (t === 'detect' ? null : t === 'controle_technique' ? { champs: [{ champ: 'prochainCT', valeur_normalisee: '2028-12-04' }, { champ: 'km', valeur_normalisee: 9100 }] } : { champs: [{ champ: 'fournisseur', valeur_normalisee: 'Garage Exemple' }, { champ: 'nom', valeur_normalisee: 'EXEMPLE' }] }) }); await fenetre(page);
  await expect(page.locator('.gpj-piece')).toHaveCount(3);   // l'image de signature n'est pas une pièce à traiter
  await expect(piece(page, 0).locator('.gpj-ira')).toContainText('Factures, reliée à ZZ-901-ZZ'); await expect(piece(page, 1).locator('.gpj-ira')).toContainText('fiche ZZ-902-ZZ'); await expect(piece(page, 2).locator('.gpj-ira')).toHaveText('Choisis le conducteur.'); await expect(piece(page, 2).locator('.gpj-ok')).toBeDisabled();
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
    await aller(a); await piece(page, 0).locator('.gpj-ok').click(); await expect(page.locator('.gpj')).toHaveCount(0); await calme(page); await aller(b); await expect(piece(page, 0)).toContainText(dit); await expect(page.locator('.gpj-tout')).toHaveCount(0);
    await piece(page, 0).locator('.gpj-meme').click(); await calme(page); await expect.poll(() => ligne(base, 'AV-' + b).statut).toBe('applique'); expect(base.table(table)).toHaveLength(1);
  }
});
test('lecture impossible (scan illisible, lecteur de PDF absent) : tout reste faisable à la main', async ({ page, context }) => {
  const M = mail('m8', [{ nom: 'DOC-1.pdf' }]); const base = await ouvrir(context, page, [M], { 'm8-pj0': 'SCAN' }, { ia: () => null, sansLecteur: true }); await fenetre(page);
  await expect(piece(page, 0).locator('.gpj-lu')).toContainText('Document non reconnu. À toi de choisir le type.'); await expect(piece(page, 0).locator('.gpj-ira')).toHaveText('Choisis le type de document.');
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
  await page.setViewportSize({ width: w, height: h }); await ouvrir(context, page, [mail('m1', [{ nom: 'DOC221226-154247.pdf' }, { nom: 'DOC221226-154238.pdf' }])], { 'm1-pj0': CONTRAT_DE, 'm1-pj1': FACTURE_DE }); const menus = await page.locator('body > .fp-dtp-menu').count(); await fenetre(page); await expect(piece(page, 0).locator('.gpj-vign')).toHaveAttribute('style', /data:image/);
  await page.screenshot({ path: 'test-results/pieces-' + w + '.png' }); const d = await page.evaluate(() => { const f = document.querySelector('.gpj-fen'), c = document.querySelector('.gpj-corps'); return [document.documentElement.scrollWidth <= innerWidth, f.scrollWidth <= f.clientWidth, c.scrollWidth <= c.clientWidth, getComputedStyle(f).width]; }); expect(d.slice(0, 3)).toEqual([true, true, true]);
  await vehicule(page, 0, 'ZZ-902-ZZ'); await piece(page, 0).locator('.gpj-ouvrir').click(); await expect(page.locator('.fpdr-ov canvas').first()).toBeVisible(); expect(await page.evaluate(() => !!document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('.fpdr-ov'))).toBe(true);
  await page.keyboard.press('Escape'); await expect(page.locator('.fpdr-ov')).toHaveCount(0); await expect(page.locator('.gpj')).toBeVisible(); await expect(piece(page, 0).locator('[data-c="immat"]')).toHaveValue('ZZ-902-ZZ');
  await page.keyboard.press('Escape'); await expect(page.locator('.gpj')).toHaveCount(0); await expect(page.locator('body > .fp-dtp-menu')).toHaveCount(menus);   // la fenêtre ne laisse aucun menu derrière elle
});

test('permis, amende, relevé de km et carte grise d\'un véhicule inconnu : rangés sans quitter la fenêtre, puis annulables', async ({ page, context }) => {
  const M = mail('m10', [{ nom: 'permis.pdf' }, { nom: 'avis.pdf' }, { nom: 'compteur.pdf' }, { nom: 'cg.pdf' }, { nom: 'reste.pdf' }], { domaine: 'inconnu' });
  const base = await ouvrir(context, page, [M], { 'm10-pj0': 'PERMIS DE CONDUIRE\nRépublique française\nEXEMPLE Alex\nCatégories B', 'm10-pj1': 'AVIS DE CONTRAVENTION\nAmende forfaitaire\nN° de l\'avis : 1234567890\nVéhicule immatriculé ZZ-901-ZZ', 'm10-pj2': 'SCAN', 'm10-pj3': 'Certificat d\'immatriculation\nCarte grise\nImmatriculation : ZZ-977-ZZ\nDate de première immatriculation', 'm10-pj4': 'SCAN' },
    { ia: (t) => (t === 'detect' ? null : { champs: ({ permis_conduire: [['numeroPermis', '12AB34567'], ['dateExpirationTitre', '2033-01-01']], avis_contravention: [['numeroAvis', '1234567890'], ['montantMinore', 45], ['montantForfaitaire', 68], ['montantMajore', 180], ['dateInfraction', '2026-12-01']], certificat_immatriculation: [['marque', 'Kia'], ['modele', 'Niro'], ['co2', 104]] }[t] || []).map(([champ, v]) => ({ champ, valeur_normalisee: v })) }) });
  await fenetre(page); const ok = async (i) => { await piece(page, i).locator('.gpj-ok').click(); await expect(piece(page, i)).toHaveClass(/fait/); await calme(page); };
  await piece(page, 0).locator('[data-c="cond"]').click(); await page.locator('.fp-jsmenu:visible .fp-cp-it', { hasText: 'Alex' }).click(); await ok(0);
  expect(base.table('conducteurs')[0]).toMatchObject({ permis_numero: '12AB34567', permis_expiration: '2033-01-01' }); expect(base.table('conducteurs')[0].permis_url).toContain('conducteurs/');
  await ok(1); expect(base.table('amendes')[0]).toMatchObject({ numero_avis: '1234567890', montant: 45, statut: 'à payer', societe: S });   // le minoré, jamais le majoré
  await piece(page, 2).locator('[data-c="fam"]').selectOption('vehicule'); await type(page, 2, 'kilom'); await vehicule(page, 2, 'ZZ-902-ZZ'); await piece(page, 2).locator('[data-k="km"]').fill('12 500'); await piece(page, 2).locator('[data-k="km"]').press('Tab'); await ok(2); expect(base.table('vehicules').find((v) => v.id === 'V-2').km).toBe(12500);
  await expect(piece(page, 3).locator('.gpj-ira')).toHaveText('Choisis le véhicule.'); const c = piece(page, 3).locator('div:has(> #gpj-3-veh) input').first(); await c.click(); await page.locator('.fp-jsmenu:visible .fp-ss-it', { hasText: 'Créer le véhicule ZZ-977-ZZ' }).click(); await ok(3); expect(base.table('vehicules').find((v) => v.immat === 'ZZ-977-ZZ')).toMatchObject({ marque: 'Kia', modele: 'Niro', co2: 104, societe: S });
  for (const i of [3, 2, 1, 0]) { await piece(page, i).locator('.gpj-annuler').click(); await page.getByRole('button', { name: 'Annuler le rangement' }).click(); await expect(piece(page, i)).not.toHaveClass(/fait/); } await calme(page);
  expect(base.table('conducteurs')[0]).toMatchObject({ permis_numero: null, permis_url: null }); expect(base.table('amendes')).toHaveLength(0); expect(base.table('documents')).toHaveLength(0); expect(base.table('vehicules').map((v) => [v.immat, v.km])).toEqual([['ZZ-901-ZZ', 9000], ['ZZ-902-ZZ', 9000]]);
});
test('contrat de leasing : le formulaire de Contrats s\'ouvre avec cette pièce ; le mail n\'est traité qu\'à l\'enregistrement', async ({ page, context }) => {
  const M = mail('m11', [{ nom: 'leasingvertrag.pdf' }], { domaine: 'inconnu' }); const base = await ouvrir(context, page, [M], { 'm11-pj0': 'Leasingvertrag\nLeasing Exemple GmbH\nKennzeichen: ZZ-902-ZZ\nmonatliche Leasingrate 300,00 EUR' }, { ia: () => null }); await fenetre(page);
  await expect(piece(page, 0).locator('.gpj-ok')).toHaveText('Continuer dans Contrats'); await Promise.all([page.waitForURL(/contrats\.html/), piece(page, 0).locator('.gpj-ok').click()]); await expect(page.locator('#locadd-save')).toBeVisible({ timeout: 15000 }); expect(ligne(base, 'AV-m11').statut).toBe('a_verifier');
  await expect.poll(() => page.locator('#locadd-veh').inputValue()).toBe('ZZ-902-ZZ'); await page.waitForTimeout(500); const l = page.locator('#locadd-loyer'); if (await l.count()) await l.fill('300'); await page.locator('#locadd-save').click(); await expect.poll(() => ligne(base, 'AV-m11').statut, { timeout: 8000 }).toBe('applique'); expect(ligne(base, 'AV-m11').pieces[0].etat).toBe('fait');
});
