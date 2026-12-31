// AUDIT DU 28/12 — facture sans PDF ouvrable partout (doublons compris), message « aucun véhicule en leasing » au bon moment,
// jamais « null null », et initiale du nom quand deux conducteurs ont le même prénom. Données inventées.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-A', PROFILS = { CEO, admin: compte(S, 'admin'), gestionnaire: compte(S, 'gestionnaire') };
const V = (n, o = {}) => ({ id: 'V' + n, immat: 'ZZ-20' + n + '-ZZ', marque: 'Alpha', modele: 'Un', statut: 'actif', km: 1000, groupes: ['non-classe'], societe: S, ...o });
const F = (n, o = {}) => ({ id: 'FA-' + n, fournisseur: 'Garage Exemple', numeroFacture: 'EX-0042', date: '2026-11-05', type: 'entretien', montantHT: 100, montantTVA: 20, montantTTC: 120, vehiculeImmat: 'ZZ-201-ZZ', description: 'Ligne ' + n, societe: S, ...o });
const C = (key, prenom, nom) => ({ key, name: prenom, prenom, nom, societe: S });
const ouvrir = async (page, context, url, tables = {}, profil = PROFILS.admin) => {
  // Garde une trace des exports proposés par la page, pour en lire les vraies colonnes et lignes.
  await page.route('**/app.min.js*', async (r) => { const x = await r.fetch(); await r.fulfill({ response: x, body: (await x.text()) + ';(()=>{const f=FP.makeExportMenu;window.__exports=[];FP.makeExportMenu=(o)=>{__exports.push(o);return f(o);};})();' }); });
  const base = await installerFausseBase(context, { profil, active: S, tables: { vehicules: [V(1)], app_settings: [{ id: S, data: { societe: { nom: S } } }], ...tables } });
  await page.goto(url); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); await page.waitForTimeout(400); return base;
};
const csv = async (page, i = 0) => { const [d] = await Promise.all([page.waitForEvent('download'), page.evaluate((n) => { const o = __exports[n], r = o.getRows ? null : o.releve(); FP.exportRows('essai', r ? r.cols.map((c) => ({ label: c.label, value: c.get })) : o.columns, r ? r.rows : o.getRows(), 'csv', {}); }, i)]); return readFileSync(await d.path(), 'utf8'); };
const clicLigne = (page, texte) => page.locator('#factures-tbody tr', { hasText: texte }).locator('td[data-col="fournisseur"]').click();
const sansDebord = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

// ───────── 8. Factures sans PDF ─────────
for (const [role, profil] of Object.entries(PROFILS)) test('doublon sans PDF : chaque facture s\'ouvre depuis la liste, l\'encadré et le rapprochement (' + role + ')', async ({ page, context }) => {
  const base = await ouvrir(page, context, '/pages/factures.html', { factures: [F(1), F(2), F(3, { numeroFacture: 'EX-0099', description: 'Seule' })] }, profil);
  await page.addStyleTag({ content: '#drawer.drawer{transition:none!important}' });   // sans l'animation (elle a son test plus bas) : sur une machine chargée, un clic partait pendant le glissement
  const fiche = page.locator('#drawer.open'), desc = page.locator('#fa-desc-val'), fermer = async () => { await page.locator('#drawer-close').click(); await expect(fiche).toHaveCount(0); };
  await clicLigne(page, 'Seule'); await expect(fiche).toBeVisible(); await expect(desc).toHaveText('Seule'); await fermer();
  await page.locator('#fa-doublons summary').click(); const lignes = page.locator('#fa-doublons [data-dup-open]'); await expect(lignes).toHaveCount(2);
  for (const n of [1, 2]) { const l = lignes.filter({ hasText: 'Ligne ' + n }); await expect(l).toBeEnabled(); await expect(l).toContainText('sans PDF'); await l.click(); await expect(fiche).toBeVisible(); await expect(desc).toHaveText('Ligne ' + n); await expect(page.locator('#drawer-open-drive')).toBeHidden(); await fermer(); }
  await page.evaluate(() => document.getElementById('tab-btn-rappro').click()); const r = page.locator('#rap-results tr', { hasText: 'Ligne en double' }).locator('[data-rap-fiche]'); await expect(r).toHaveCount(2);
  await r.nth(1).click(); await expect(desc).toHaveText('Ligne 2'); await fermer();
  // Supprimer l'un des deux : l'autre reste, et revient dans la liste.
  await page.evaluate(() => document.getElementById('tab-btn-factures').click()); const visible = await page.locator('#factures-tbody tr', { hasText: 'EX-0042' }).textContent(), garde = visible.includes('Ligne 1') ? 2 : 1;
  await clicLigne(page, 'EX-0042'); await page.click('#drawer-delete'); await page.locator('.fp-dlg-backdrop .fp-dlg-actions .fp-dlg-btn').last().click();
  await expect.poll(() => base.table('factures').map((f) => f.id).sort()).toEqual(['FA-' + garde, 'FA-3'].sort()); await expect(page.locator('#factures-tbody')).toContainText('Ligne ' + garde); await expect(page.locator('#fa-doublons [data-dup-open]')).toHaveCount(0);
});
test('fiche en train de se fermer : ses boutons ne répondent plus (sinon « Supprimer » viserait la facture d\'avant)', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html', { factures: [F(1), F(3, { numeroFacture: 'EX-0099', description: 'Seule' })] }); await clicLigne(page, 'Seule'); await expect(page.locator('#drawer.open')).toBeVisible(); await page.waitForTimeout(600);
  const touche = () => page.evaluate(() => { const r = document.getElementById('drawer-delete').getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(e && e.closest('#drawer')); });
  expect(await touche()).toBe(true);
  expect(await page.evaluate(() => { document.getElementById('drawer-close').click(); const r = document.getElementById('drawer-delete').getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(e && e.closest('#drawer')); })).toBe(false);
});
test('un même PDF pour deux factures : chacune sa fiche ; en cocher une n\'en supprime qu\'une ; ancien lien compris', async ({ page, context }) => {
  const url = 'https://exemple.test/lot.pdf', base = await ouvrir(page, context, '/pages/factures.html?facture=' + encodeURIComponent('drive-ancien'), { factures: [F(1, { fileId: url, numeroFacture: 'EX-1111' }), F(2, { fileId: url, numeroFacture: 'EX-2222' }), F(3, { fileId: 'drive-ancien', numeroFacture: 'EX-3333' })] });
  await expect(page.locator('#drawer.open #drawer-num')).toHaveText('EX-3333'); await page.locator('#drawer-close').click();
  await clicLigne(page, 'EX-2222'); await expect(page.locator('#drawer-num')).toHaveText('EX-2222'); await page.locator('#drawer-close').click();
  await page.locator('#factures-tbody tr', { hasText: 'EX-2222' }).locator('.fp-bulk-cb').check({ force: true }); await expect(page.locator('#fa-bulk-mount')).toContainText('1 facture'); expect(base.table('factures')).toHaveLength(3);
});
test('anomalies, recherche et carnet : le lien d\'une facture sans PDF ouvre bien sa fiche', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/notifications.html?tab=anomalies', { factures: [F(1), F(2), F(3, { numeroFacture: 'EX-0099', montantTTC: 150 })] });
  await page.click('#tab-anomalies'); await expect(page.getByRole('link', { name: 'Voir la facture 1' })).toHaveAttribute('href', 'factures.html?facture=FA-1'); await page.getByRole('link', { name: 'Voir la facture 2' }).click();
  await expect(page.locator('#drawer.open #fa-desc-val')).toHaveText('Ligne 2');
  await page.goto('/pages/notifications.html?tab=complet'); await page.waitForFunction(() => window.FP && !window.__fpChargement); await page.click('#tab-complet'); await expect(page.locator('a', { hasText: 'Vérifier →' }).first()).toHaveAttribute('href', 'factures.html?facture=FA-3');
  expect(await page.evaluate(() => FP.searchAll('EX-0099').map((x) => x.url))).toEqual(['factures.html?facture=FA-3']);
  await page.evaluate(() => FP.carnetEntretienModal(FP_DATA.vehicules[0])); await page.locator('#fp-carnet-ov [data-carnet-fid]', { hasText: 'Ligne 2' }).click(); await expect(page.locator('#drawer.open #fa-desc-val')).toHaveText('Ligne 2');
});
test('téléphone, sombre : l\'encadré des doublons et la fiche tiennent dans l\'écran', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ colorScheme: 'dark' }); await ouvrir(page, context, '/pages/factures.html', { factures: [F(1), F(2)] });
  await page.locator('#fa-doublons summary').click(); expect(await sansDebord(page)).toBeLessThanOrEqual(0); await page.locator('#fa-doublons [data-dup-open]').first().click(); await expect(page.locator('#drawer.open')).toBeVisible(); expect(await sansDebord(page)).toBeLessThanOrEqual(0);
});

// ───────── 12. Leasing ─────────
const LLD = { lease_contracts: [{ id: 1, societe: S, contrat_id: 'k1', ordre: 0, contrat: { id: 'k1', immat: 'ZZ-201-ZZ', marque: 'Alpha', modele: 'Un', loueur: 'Loueur Exemple', loyerTTC: 400, dureeMois: 36, debut: '2026-01-01' }, deleted_at: null }] };
for (const [role, profil] of Object.entries(PROFILS)) test('leasing : pas de « aucun véhicule » au-dessus d\'un contrat LLD (' + role + ')', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/contrats.html?tab=leasing', LLD, profil); const t = page.locator('#tbody-leasing');
  await expect(t).toContainText('ZZ-201-ZZ'); await expect(t).not.toContainText('Aucun véhicule'); await expect(t.locator('tr')).toHaveCount(1); await expect(page.locator('#leasing-count')).toContainText('1 véhicule en leasing');
  await page.evaluate(() => { const i = document.getElementById('search-leasing'); i.value = 'introuvable'; i.dispatchEvent(new Event('input')); }); await expect(t).toContainText('ne correspond à la recherche'); await expect(page.locator('#ls-cards')).toContainText('ne correspond à la recherche');
});
test('leasing : une société vide garde le message d\'accueil', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/contrats.html?tab=leasing', { vehicules: [] }); await expect(page.locator('#tbody-leasing')).toContainText('Aucun véhicule en leasing pour le moment');
});

// ───────── 13. « null null » ─────────
const NUS = { vehicules: [V(1, { marque: null, modele: null, prochainCT: '2026-01-10', chauffeur: null }), V(2, { modele: null, prochainCT: '2026-01-11' })], factures: [F(1, { type: 'réparation' })],
  emprunts: [{ id: 'E1', vehicule: 'ZZ-201-ZZ', emprunteur: 'Alex TEST', dateEmprunt: '2026-12-01', societe: S }], taches: [] };
for (const p of ['/dashboard.html', '/pages/vehicules.html', '/pages/notifications.html', '/pages/notifications.html?tab=complet', '/pages/entretiens.html', '/pages/emprunts.html', '/pages/taches.html', '/pages/statistiques.html', '/pages/sinistres.html', '/pages/contrats.html', '/pages/fiscalite.html', '/pages/factures.html?tab=documents', '/pages/rapport.html'])
  test('véhicule sans marque ni modèle : « null » n\'est écrit nulle part — ' + p, async ({ page, context }) => {
    await ouvrir(page, context, p, NUS);
    const lu = () => page.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), L = []; while (w.nextNode()) { const n = w.currentNode; if (!/^(SCRIPT|STYLE)$/.test(n.parentElement.tagName) && /\b(null|undefined)\b/.test(n.data)) L.push(n.data.trim().slice(0, 80)); } document.querySelectorAll('input, option').forEach((i) => { if (/\b(null|undefined)\b/.test(i.value + ' ' + i.textContent)) L.push('champ : ' + i.value); }); return L; });
    expect(await lu()).toEqual([]);
    expect(await page.evaluate(() => JSON.stringify([FP.buildAlertes(FP_DATA), FP.searchAll('zz201zz')]))).not.toMatch(/null null|· null|null \(/);
  });
test('véhicule sans marque ni modèle : les exports ne disent pas « null »', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/statistiques.html', NUS); await page.evaluate(() => { const a = document.getElementById('f-annee') || document.querySelector('select'); if (a && [...a.options].some((o) => o.value === 'all')) { a.value = 'all'; a.dispatchEvent(new Event('change')); } });
  const t = await csv(page); expect(t).toContain('ZZ-201-ZZ'); expect(t).not.toMatch(/null|undefined/); expect(t).toMatch(/ZZ-202-ZZ"?;"?Alpha/);
});

// ───────── 14. Homonymes ─────────
const DEUX = { conducteurs: [C('alex-demonstration', 'Alex', 'DEMONSTRATION'), C('alex-modele', 'Alex', 'MODELE'), C('sam', 'Sam', 'FICTIF')],
  vehicules: [V(1, { chauffeur: 'Alex DEMONSTRATION' }), V(2, { chauffeur: 'Alex' }), V(3, { chauffeur: 'Sam FICTIF' })],
  vehicle_assignments: [{ id: 'a2', societe: S, veh_id: 'V2', ordre: 0, conducteur: 'Alex', debut: '2026-01-01', fin: null, extra: { conducteurKey: 'alex-modele' }, deleted_at: null }],
  amendes: [['1', 'Alex DEMONSTRATION'], ['2', 'Alex MODELE'], ['3', 'Sam FICTIF']].map(([n, prenom]) => ({ id: 'A' + n, prenom, date: '2026-12-0' + n, motif: 'Excès', montant: 45, points: 1, numeroAvis: 'EX' + n, statut: 'à payer', societe: S })) };
test('homonymes : initiale sur les véhicules, y compris quand la fiche ne porte que « Alex » ; prénom seul pour les autres', async ({ page, context }) => {
  const base = await ouvrir(page, context, '/pages/vehicules.html', DEUX);
  expect(await page.evaluate(() => FP_DATA.vehicules.map((v) => FP.prenomAffiche(v.chauffeur, v)))).toEqual(['Alex D.', 'Alex M.', 'Sam']);
  expect(await page.evaluate(() => FP_DATA.vehicules.map((v) => { const d = document.createElement('div'); d.innerHTML = FP.lienChauffeurVeh(v); return [d.textContent, new URL(d.querySelector('a').href).searchParams.get('cond')]; }))).toEqual([['Alex D.', 'alex-demonstration'], ['Alex M.', 'alex-modele'], ['Sam', 'sam']]);
  const corps = page.locator('main, body').first(); await expect(corps).toContainText('Alex D.'); await expect(corps).toContainText('Alex M.');
  expect(await page.evaluate(() => [FP.normPrenom('Alex DEMONSTRATION'), FP.prenomDeCle('alex-modele')])).toEqual(['alex', 'alex']);
  expect(base.table('vehicules').map((v) => v.chauffeur)).toEqual(['Alex DEMONSTRATION', 'Alex', 'Sam FICTIF']);   // la donnée ne change pas
});
test('homonymes : podium du tableau de bord et relevé des amendes', async ({ page, context }) => {
  await ouvrir(page, context, '/dashboard.html', DEUX); const b = page.locator('body'); await expect(b).toContainText('Alex D.'); await expect(b).toContainText('Alex M.'); await expect(b).not.toContainText('Sam F.');
  await page.goto('/pages/amendes.html'); await page.waitForFunction(() => window.FP && !window.__fpChargement); await expect(b).toContainText('Alex DEMONSTRATION');   // le tableau montre le nom complet, comme avant
});
test('homonymes : l\'export des contrats de leasing dit lequel conduit', async ({ page, context }) => {
  const k = LLD.lease_contracts[0]; await ouvrir(page, context, '/pages/contrats.html?tab=leasing', { ...DEUX, lease_contracts: [{ ...k, contrat: { ...k.contrat, immat: 'ZZ-202-ZZ' } }] });
  await expect(page.locator('#tbody-leasing')).toContainText('Alex M.'); expect(await csv(page)).toMatch(/ZZ-202-ZZ[^\n]*Alex M\./);
});
test('un seul « Alex » : aucune initiale', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/vehicules.html', { ...DEUX, conducteurs: DEUX.conducteurs.slice(1), vehicules: [V(1, { chauffeur: 'Alex MODELE' })], vehicle_assignments: [] });
  expect(await page.evaluate(() => FP.prenomAffiche(FP_DATA.vehicules[0].chauffeur, FP_DATA.vehicules[0]))).toBe('Alex'); await expect(page.locator('body')).not.toContainText('Alex M.');
});
