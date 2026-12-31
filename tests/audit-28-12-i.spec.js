// RELECTURE DE L'AUDIT DU 28/12 (points 6 à 11) — début « à confirmer » jamais pris pour une certitude, km de leasing, réservation déjà
// enregistrée corrigeable, date de remise gardée, relance d'emprunt envoyée à la bonne personne et sans initiale. Données fictives.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const S = 'SOC-I', jour = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const V = (n, o) => ({ id: 'V-' + n, immat: 'ZZ-90' + n + '-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 52000, chauffeur: '', dateMiseEnCirculation: '2020-01-02', groupes: ['non-classe'], societe: S, ...o });
const C = (prenom, nom, tel) => ({ key: (prenom + '-' + nom).toLowerCase(), name: prenom, prenom, nom, tel, email: nom.toLowerCase() + '@exemple.test', societe: S });
const A = (id, veh, conducteur, debut, fin, o = {}, extra = {}) => ({ id, societe: S, veh_id: veh, ordre: id, conducteur, debut, fin, extra, deleted_at: null, ...o });
const CONFIRMER = { debutAConfirmer: true }, LEA = C('Léa', 'TEST', '0600000009');
const installer = (context, tables = {}, reglages = {}) => installerFausseBase(context, { profil: compte(S, 'admin'), tables: { app_settings: [{ id: S, data: { societe: { nom: S }, ...reglages } }], conducteurs: [LEA], ...tables } });
const ouvrir = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement && FP.baseLue(), null, { timeout: 15000 }); await page.waitForTimeout(300); };
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

// Bob a rendu le véhicule il y a 30 jours ; il est libre ; Léa l'a maintenant, sans qu'on sache depuis quand.
const PARC = { vehicules: [V(1, { chauffeur: 'Léa TEST' })], vehicle_assignments: [A(1, 'V-1', 'Bob ESSAI', jour(-90), jour(-30)), A(2, 'V-1', 'Léa TEST', null, null, {}, CONFIRMER)] };
const SEULE = { ...PARC, vehicle_assignments: [PARC.vehicle_assignments[1]] };

// ───── 6 ─────
const lireAvis = async (page, date) => {
  await page.route(/tesseract/i, (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.evaluate((d) => { window.Tesseract = { createWorker: async () => ({ recognize: async () => ({ data: { text: '' } }), terminate: async () => {} }) }; FP.scanIA = async (f, t) => t === 'amende' ? { date: d, vehiculeImmat: 'ZZ901ZZ', motif: 'Stationnement', montantMinore: 35, montantTTC: 35, points: 0 } : null;
    document.getElementById('btn-new').click(); const i = document.getElementById('am-avis-file') || [...document.querySelectorAll('input[type=file]')].find((x) => x.closest('#am-drop, #avis-drop, form')), t = new DataTransfer(); t.items.add(new File([new Uint8Array(20)], 'avis.png', { type: 'image/png' })); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); }, date);
  await expect(page.locator('#am-date')).toHaveValue(date, { timeout: 10000 });
};
test('avis de contravention : jamais prérempli avec le conducteur « à confirmer », Bob reste certain pendant sa période', async ({ page, context }) => {
  await installer(context, PARC); await ouvrir(page, '/pages/amendes.html');
  await lireAvis(page, jour(-10)); await expect(page.locator('#am-prenom')).toHaveValue(''); await expect(page.locator('#am-cond-hint')).toContainText('Date de départ du conducteur à confirmer');
  await ouvrir(page, '/pages/amendes.html'); await lireAvis(page, jour(-60)); await expect(page.locator('#am-prenom')).toHaveValue('Bob ESSAI'); await expect(page.locator('#am-cond-hint')).toContainText('✓ Conducteur affecté');
});
test('sinistre, statistiques, assistant : un accident de 2021 n\'est pas mis sur le premier conducteur ; une fois la date connue, tout suit', async ({ page, context }) => {
  const sin = (id, date) => ({ id, type: 'sinistre', date, vehiculeImmat: 'ZZ-901-ZZ', fournisseur: 'Garage Test', description: 'Choc', montantTTC: 100, montantHT: 80, numeroFacture: id, societe: S });
  const base = await installer(context, { ...SEULE, factures: [sin('F1', '2021-03-04'), sin('F2', jour(-5))] }); await ouvrir(page, '/pages/statistiques.html');
  const lu = () => page.evaluate(() => [FP_DATA.factures.map((f) => FP.sinistreConducteur(f).statut), FP.assistant._toolSinistres({ conducteur: 'Léa' }).count]);
  await page.evaluate(() => { const a = document.getElementById('f-annee'); if (a) { a.value = 'all'; a.dispatchEvent(new Event('change')); } });
  expect(await lu()).toEqual([['a-verifier', 'a-verifier'], 0]); await expect(page.locator('#sin-detail')).toContainText('(non attribué)'); await expect(page.locator('#sin-detail')).not.toContainText('Léa');
  await page.evaluate((d) => FP.affectations.setEntry('V-1', 0, { debut: d }), jour(-20)); await expect.poll(() => base.table('vehicle_assignments')[0].debut).toBe(jour(-20));
  await ouvrir(page, '/pages/statistiques.html'); expect((await lu())[0].sort()).toEqual(['a-verifier', 'date']);
});
test('ancienne période sans début et sans marqueur : toujours « depuis l\'origine »', async ({ page, context }) => {
  await installer(context, { ...SEULE, vehicle_assignments: [A(1, 'V-1', 'Léa TEST', null, null)] }); await ouvrir(page, '/pages/sinistres.html');
  expect(await page.evaluate(() => FP.conducteurHistoriqueVeh('ZZ-901-ZZ', '2021-03-04').nom)).toBe('Léa TEST');
});
test('fiche du véhicule : l\'état des lieux d\'avant n\'est pas rangé sous Léa ; période terminée sans début affichée « à confirmer »', async ({ page, context }) => {
  const doc = (id, d) => ({ id, societe: S, vehicule_id: 'V-1', type: 'etat-des-lieux', label: 'État des lieux — remise — ' + d, url: 'https://exemple.test/' + id + '.pdf', created_at: d + 'T10:00:00Z' });
  await installer(context, { vehicules: [V(1)], vehicle_assignments: [{ ...PARC.vehicle_assignments[1], fin: jour(-2) }], documents: [doc('D1', '2021-01-01')] }); await ouvrir(page, '/pages/vehicules.html?veh=V-1');
  await expect(page.locator('#drawer')).toContainText('États des lieux non rattachés à une période'); await expect(page.locator('#veh-affect-body')).toContainText('début à confirmer →'); await expect(page.locator('#veh-affect-body')).not.toContainText('origine');
});

// ───── 7 ─────
test('leasing : les km de Bob ne sont pas recomptés pour Léa', async ({ page, context }) => {
  await installer(context, { ...PARC, vehicle_assignments: [{ ...PARC.vehicle_assignments[0], km_debut: 10, km_fin: 50000 }, PARC.vehicle_assignments[1]] }); await ouvrir(page, '/pages/statistiques.html');
  await page.evaluate(() => { FP.saveLeasingOverride('ZZ-901-ZZ', { debut: '2024-01-01', dureeMois: 36, loyer: 300, kmContrat: 90000 }); }); await ouvrir(page, '/pages/statistiques.html');
  expect(await page.evaluate(() => [FP.estLeasing(FP_DATA.vehicules[0]), FP.kmParConducteur(FP_DATA).map((r) => [r.nom, r.km])])).toEqual([true, [['Bob ESSAI', 49990]]]); await expect(page.locator('#km-cond-list')).not.toContainText('Léa');
});

// ───── 8 ─────
test('réservation déjà enregistrée sur un véhicule pas encore rendu : note, nom et raccourci acceptés ; allonger ou changer de véhicule, refusé', async ({ page, context }) => {
  const E = (id, vehicule) => ({ id, vehicule, emprunteur: 'Bob ESSAI', dateEmprunt: jour(-1), dateRetour: null, societe: S });
  const base = await installer(context, { vehicules: [V(1), V(2)], emprunts: [E('E1', 'ZZ-901-ZZ'), E('E2', 'ZZ-902-ZZ')] }, { reservations: [{ id: 'R1', vehicule: 'ZZ-901-ZZ', personne: 'Léa TEST', debut: jour(20), heureDebut: '', fin: jour(22), heureFin: '', note: 'avant' }] });
  await ouvrir(page, '/pages/emprunts.html'); const r = () => { const x = base.reglages(S).reservations[0]; return [x.personne, x.note, x.fin]; }, f = page.locator('#resa-conflit'), modale = page.locator('#modal-resa');
  const modifier = async (o) => { await page.click('[data-resa-edit="R1"]'); for (const [k, v] of Object.entries(o)) await page.fill('#r-' + k, v); }, envoyer = () => page.click('#form-resa [type="submit"]');
  await modifier({ note: 'après', personne: 'Zoé TEST' }); await expect(f).toContainText('Attention'); await expect(f).toContainText('Bob ESSAI'); await expect(f).not.toContainText('impossible'); await envoyer();
  await expect(modale).not.toHaveClass(/open/); await expect(page.locator('#fp-toast')).toContainText('déjà pris'); await expect.poll(r).toEqual(['Zoé TEST', 'après', jour(22)]);
  await modifier({ fin: jour(21) }); await envoyer(); await expect.poll(r).toEqual(['Zoé TEST', 'après', jour(21)]);
  await modifier({ fin: jour(22) }); await envoyer(); await expect(f).toContainText('Réservation non enregistrée'); await expect(modale).toHaveClass(/open/);
  await page.fill('#r-fin', jour(21)); await page.fill('#r-vehicule', 'ZZ-902-ZZ'); await envoyer(); await expect(f).toContainText('Réservation non enregistrée'); await page.waitForTimeout(300); expect(r()).toEqual(['Zoé TEST', 'après', jour(21)]); expect(base.reglages(S).reservations[0].vehicule).toBe('ZZ-901-ZZ');
});

// ───── 9 ─────
const remise = async (page, o) => { await ouvrir(page, '/pages/vehicules.html'); await page.evaluate(() => window._openChecklist('prise', FP.vehById('V-1'))); await expect(page.locator('#proc-date')).toHaveValue(''); for (const [k, v] of Object.entries(o)) await page.fill('#proc-' + k, v); await page.evaluate(() => document.getElementById('proc-ok').click()); };
const depart = (base) => { const p = base.table('vehicle_assignments').find((x) => x.conducteur === 'Léa TEST'); return [p.debut, p.km_debut, (p.extra || {}).debutAConfirmer]; };
test('remise : la date saisie pour un conducteur déjà en place est enregistrée, avec ou sans km', async ({ page, context }) => {
  const base = await installer(context, SEULE); await remise(page, { date: '2026-02-03', km: '' });
  await expect.poll(() => depart(base)).toEqual(['2026-02-03', null, undefined]); expect(base.table('vehicle_assignments')).toHaveLength(1); await ouvrir(page, '/pages/vehicules.html?veh=V-1'); await expect(page.locator('#veh-affect-body')).not.toContainText('à confirmer');
});
test('remise : km repris avec la date ; km de départ déjà connu gardé ; date avant la fin du conducteur précédent refusée', async ({ page, context }) => {
  const base = await installer(context, PARC); await remise(page, { date: jour(-40), km: '51000' });
  await expect(page.locator('body')).toContainText('Le conducteur précédent a rendu le véhicule'); expect(depart(base)[0]).toBeNull(); await expect(page.locator('#proc-backdrop')).toHaveClass(/open/);
  await remise(page, { date: jour(-20), km: '51000' }); await expect.poll(() => depart(base)).toEqual([jour(-20), 51000, undefined]);
});
test('remise : un km de départ déjà enregistré n\'est pas remplacé', async ({ page, context }) => {
  const base = await installer(context, { ...SEULE, vehicle_assignments: [{ ...SEULE.vehicle_assignments[0], km_debut: 49000 }] }); await remise(page, { date: jour(-20) }); await expect.poll(() => depart(base)).toEqual([jour(-20), 49000, undefined]);
});

// ───── 10 et 11 ─────
const TROIS = [C('Alex', 'DURAND', '0600000001'), C('Alex', 'DUPONT', '0600000002'), C('Alex', 'MARTIN', '0600000003'), LEA];
test('« Relancer » un emprunt : la bonne personne, « Bonjour Alex, » ; prénom seul ou inconnu → aucune adresse proposée', async ({ page, context }) => {
  const E = (n, emprunteur) => ({ id: 'E' + n, vehicule: 'ZZ-90' + n + '-ZZ', emprunteur, dateEmprunt: jour(-20), dateRetour: null, societe: S });
  await installer(context, { conducteurs: TROIS, vehicules: [1, 2, 3, 4, 5].map((n) => V(n)), emprunts: [E(1, 'Alex MARTIN'), E(2, 'Alex DURAND'), E(3, 'Alex'), E(4, 'Alex LEROY'), E(5, 'Léa TEST')] }); await ouvrir(page, '/pages/emprunts.html');
  const L = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('tr[data-id] [data-msg-open]')].map((b) => [b.closest('tr').dataset.id, [b.dataset.msgPhone, b.dataset.msgEmail, b.dataset.msgText.split(',')[0]]])));
  expect(L).toEqual({ E1: ['0600000003', 'martin@exemple.test', 'Bonjour Alex'], E2: ['0600000001', 'durand@exemple.test', 'Bonjour Alex'], E3: ['', '', 'Bonjour Alex'], E4: ['', '', 'Bonjour Alex'], E5: ['0600000009', 'test@exemple.test', 'Bonjour Léa'] });
  await expect(page.locator('tr[data-id="E1"]')).toContainText('Alex M.');   // l'écran garde l'initiale
});
test('messages depuis un véhicule : « Alex » seul → le conducteur de l\'affectation, jamais la première fiche', async ({ page, context }) => {
  await installer(context, { conducteurs: TROIS, vehicules: [V(1, { chauffeur: 'Alex' }), V(2, { chauffeur: 'Alex' }), V(3, { chauffeur: 'Alex DUPONT' })], vehicle_assignments: [A(1, 'V-1', 'Alex', '2026-01-01', null, {}, { conducteurKey: 'alex-martin' })] }); await ouvrir(page, '/pages/vehicules.html');
  expect(await page.evaluate(() => FP_DATA.vehicules.map((v) => FP.automations._emailVeh(v)))).toEqual(['martin@exemple.test', '', 'dupont@exemple.test']);
});
