// « Importer un tableau (Excel / CSV) » : la fenêtre s'ouvre et enregistre, sur Factures et Amendes comme sur Véhicules. Données inventées, fausse base.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base';

const S = 'SOC-I', V = { id: 'V-1', immat: 'ZZ-901-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 1000, groupes: ['non-classe'], societe: S };
const F = { id: 'F-1', societe: S, date: '2026-03-01', fournisseur: 'Garage Fictif', numeroFacture: 'GF-1001', type: 'entretien', montantHT: 100, montantTVA: 20, montantTTC: 120, vehiculeImmat: 'ZZ901ZZ' };
const A = { id: 'AM-1', societe: S, date: '2026-02-03', annee: '2026', prenom: 'Zoé TEST', motif: 'Vitesse', montant: 45, points: 1, statut: 'payée', numeroAvis: '1234567890' };
const installer = (context, profil = compte(S, 'gestionnaire')) => installerFausseBase(context, { profil, active: S, tables: { app_settings: [{ id: S, data: { societe: { nom: S } } }], vehicules: [V], factures: [F], amendes: [A], conducteurs: [{ key: 'zoe-test', name: 'Zoé TEST', prenom: 'Zoé', nom: 'TEST', societe: S }] } });
const ouvrir = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement && FP.baseLue(), null, { timeout: 20000 }); await page.waitForTimeout(300); };
// Le vrai geste : menu « Importer / Exporter », puis « Importer un tableau ».
const importer = async (page, lignes) => {
  await page.locator('button:visible', { hasText: /Importer \/ Exporter/ }).first().click(); await page.click('#fp-xc-tab-imp'); await page.locator('#fp-xc-imp-list button', { hasText: 'Importer un tableau' }).click();
  await expect(page.locator('#fp-io-text')).toBeVisible(); await page.fill('#fp-io-text', lignes.map((l) => l.join('\t')).join('\n')); await page.click('#fp-io-import');
};
const bilan = (page) => page.locator('[role="dialog"]', { hasText: 'Bilan de reprise' }), fermer = (page) => page.click('#fp-bi-ok');
const TF = ['Date', 'Véhicule', 'Fournisseur', 'N° facture', 'Type', 'HT (€)', 'TVA (€)', 'TTC (€)', 'Km'], TA = ['Date', 'Conducteur', 'Motif', 'Montant (€)', 'Points retirés', 'N° avis', 'Statut'];
let erreurs; test.beforeEach(({ page }) => { page.setDefaultTimeout(8000); erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs).toEqual([]); });

for (const [role, profil] of [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S, 'gestionnaire')]]) test('factures : ajoutées, sans double ni montant faux (' + role + ')', async ({ page, context }) => {
  const base = await installer(context, profil); await ouvrir(page, '/pages/factures.html');
  const T = [TF, ['15/04/2026', 'zz 901 zz', 'Garage Fictif', 'GF-1002', 'Entretien et réparation', '1.000,00', '200,00', '1.200,00', '45.000'], ['01/03/2026', 'ZZ-901-ZZ', 'Garage Fictif', 'GF-1001', 'Entretien', '100', '20', '120', ''],
    ['16/04/2026', '', 'Autre Fictif', 'AF-1', 'Achat', '100', '20', '150', ''], ['32/04/2026', '', 'Autre Fictif', 'AF-2', 'Autre', '', '', '10', ''], ['17/04/2026', 'ZZ-999-ZZ', 'Autre Fictif', 'AF-3', 'Autre', '', '', '12,50', 'beaucoup'], ['18/04/2026', 'ZZ-998-ZZ', 'Autre Fictif', 'AF-4', 'Autre', '', '', '12,50', '']];
  await importer(page, T); await expect(bilan(page)).toContainText('6 ligne(s) lue(s)'); await expect(bilan(page)).toContainText('HT + TVA ne donne pas le TTC'); await expect(bilan(page)).toContainText('Date non reconnue'); await expect(bilan(page)).toContainText('Nombre non reconnu'); await expect(bilan(page)).toContainText('ZZ-998-ZZ');
  const L = base.table('factures'); expect(L.map((f) => f.numero_facture ?? f.numeroFacture)).toEqual(['GF-1001', 'GF-1002', 'AF-4']); expect(L[1]).toMatchObject({ societe: S, date: '2026-04-15', type: 'entretien', montant_ht: 1000, montant_ttc: 1200, km: 45000 }); expect(L[0]).toMatchObject({ montant_ttc: 120 });
  await expect.poll(() => base.table('vehicules')[0].km_dernier_releve ?? base.table('vehicules')[0].kmDernierReleve).toBe(45000);   // comme un lot de PDF : la fiche suit
  await fermer(page); await importer(page, T); await expect(bilan(page)).toContainText('déjà à jour'); expect(base.table('factures')).toHaveLength(3); await fermer(page); await page.reload(); await expect(page.locator('body')).toContainText('GF-1002');
});
test('amendes : ajoutées, statut jamais deviné, aucun conducteur créé, réimport sans double', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page, '/pages/amendes.html');
  const T = [TA, ['05/04/2026', 'Zoé TEST', 'Stationnement', '35', '0', '', 'A payer'], ['06/04/2026', 'Inconnu ESSAI', 'Vitesse', '68,00 €', '1', '9876543210', 'Désigné'], ['03/02/2026', 'Zoé TEST', 'Vitesse', '45', '1', '1234567890', 'payée'], ['07/04/2026', 'Zoé TEST', 'Vitesse', '45', '1', '5555555555', 'en cours'], ['08/04/2026', '', 'Vitesse', '45', '1', '6666666666', '']];
  await importer(page, T); await expect(bilan(page)).toContainText('Statut non reconnu'); await expect(bilan(page)).toContainText('Conducteur manquant'); await expect(bilan(page)).toContainText('Inconnu ESSAI');
  const L = base.table('amendes'); expect(L.map((a) => [a.prenom, a.montant, a.points, a.statut])).toEqual([['Zoé TEST', 45, 1, 'payée'], ['Zoé TEST', 35, 0, 'à payer'], ['Inconnu ESSAI', 68, 1, 'désignée']]); expect(base.table('conducteurs')).toHaveLength(1);
  await fermer(page); await importer(page, T); await expect(bilan(page)).toBeVisible(); expect(base.table('amendes')).toHaveLength(3);
});
test('ligne refusée par la base : comptée « à corriger », jamais annoncée comme enregistrée', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page, '/pages/amendes.html'); const ex = base.executer.bind(base); base.executer = (uid, p, q) => (q.table === 'amendes' && q.op !== 'select' ? { data: null, error: { code: '42501', message: 'refus' } } : ex(uid, p, q));
  await importer(page, [TA, ['05/04/2026', 'Zoé TEST', 'Stationnement', '35', '0', '', 'à payer']]); await expect(bilan(page)).toContainText('Refusée par la base'); expect(base.table('amendes')).toHaveLength(1);
});
test('véhicules : « 45.000 » km = 45 000, « 28.500,00 » = 28 500 ; un nombre illisible est signalé', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page, '/pages/vehicules.html');
  await importer(page, [['Immatriculation', 'Marque', 'Km', 'Valeur d\'achat'], ['ZZ-902-ZZ', 'Exemple', '45.000', '28.500,00'], ['ZZ-903-ZZ', 'Exemple', '45,000', 'à voir']]); await expect(bilan(page)).toContainText('1 valeur(s) non reconnue(s)');
  await expect.poll(() => base.table('vehicules').slice(1).map((v) => [v.immat, v.km, v.valeur_achat ?? v.valeurAchat ?? null])).toEqual([['ZZ-902-ZZ', 45000, 28500], ['ZZ-903-ZZ', 45000, null]]);
});
