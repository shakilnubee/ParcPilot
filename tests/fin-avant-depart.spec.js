// DATE DE RESTITUTION AVANT LE DÉPART : refusée partout où elle se saisit, par les vrais gestes. Rien n'est écrit, la fenêtre reste ouverte.
// Tous les cas de la règle : tests/unit/fin-avant-depart.mjs. Noms et plaques inventés, sans réseau.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-P', jour = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), fr = (n) => jour(n).split('-').reverse().join('/'), J = jour(0), M = 'Melchior TEST', I = 'Isabeau ESSAI';
const V = (o) => ({ id: 'V-1', immat: 'ZZ-905-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 500, chauffeur: M, dateMiseEnCirculation: '2020-01-02', groupes: ['non-classe'], societe: S, ...o });
const C = (prenom, nom) => ({ key: (prenom + '-' + nom).toLowerCase(), name: prenom + ' ' + nom, prenom, nom, tel: '', email: prenom.toLowerCase() + '@exemple.test', societe: S });
const A = (o = {}, extra = {}) => ({ id: 1, societe: S, veh_id: 'V-1', ordre: 1, conducteur: M, debut: jour(-10), fin: null, km_debut: 10, debut_manuel: true, extra, deleted_at: null, ...o });
const E = (o) => ({ id: 'E1', societe: S, vehicule: 'ZZ-905-ZZ', emprunteur: M, dateEmprunt: jour(-10), heureEmprunt: '18:00', dateRetour: null, heureRetour: '', renduPar: '', ...o });
const installer = (context, { veh = {}, periodes = [A()], emprunts = [], contratsLLD = [], profil = compte(S, 'gestionnaire') } = {}) => installerFausseBase(context, { profil, active: S, tables: { lease_contracts: contratsLLD, app_settings: [{ id: S, data: { societe: { nom: S } } }], conducteurs: [C('Melchior', 'TEST'), C('Isabeau', 'ESSAI')], vehicules: [V(veh)], vehicle_assignments: periodes, emprunts, reservations: [] } });
const ouvrir = async (page, chemin = '/pages/vehicules.html?veh=V-1') => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement && FP.baseLue(), null, { timeout: 20000 }); await page.waitForTimeout(300); };
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });
const periodes = (base) => base.table('vehicle_assignments').filter((p) => !p.deleted_at).sort((a, b) => a.ordre - b.ordre).map((p) => [p.conducteur, p.debut ?? null, p.fin ?? null]);
const vehicule = (base) => { const v = base.table('vehicules')[0]; return [v.chauffeur || '', v.statut]; };
const clic = (page, sel) => page.locator(sel).first().evaluate((b) => b.click());   // attend que le bouton existe (machine lente)
const DLG = '.fp-dlg-card', ENCOURS = [[M, jour(-10), null]];
// Le message : la date de départ, et comment la corriger. Puis on le ferme.
const refus = async (page, ...textes) => { for (const t of textes) await expect(page.locator(DLG)).toContainText(t); await page.locator(DLG + ' .fp-dlg-ok').click(); await expect(page.locator(DLG)).toHaveCount(0); };
const CORRIGER = 'Corriger les dates / km', intact = async (page, base, attendu = ENCOURS) => { await page.waitForTimeout(400); expect(periodes(base)).toEqual(attendu); expect(vehicule(base)).toEqual([M, 'actif']); };
const suite = (page) => page.click('#fp-cc-ov [data-cc-next]');

for (const [role, profil] of [['CEO', CEO], ['admin', compte(S, 'admin')], ['gestionnaire', compte(S, 'gestionnaire')]]) test('« Clôturer » : refusé avant le départ, accepté le jour même (' + role + ')', async ({ page, context }) => {
  const base = await installer(context, { profil }); await ouvrir(page); await clic(page, '[data-affect-cloturer]'); await page.uncheck('#clot-pdf'); await page.fill('#clot-date', jour(-20)); await page.click('#clot-ok');
  await refus(page, M, fr(-10), CORRIGER); await intact(page, base); await expect(page.locator('#clot-date')).toHaveValue(jour(-20));
  await page.fill('#clot-date', jour(-10)); await page.click('#clot-ok'); await expect.poll(() => periodes(base)).toEqual([[M, jour(-10), jour(-10)]]); await expect.poll(() => vehicule(base)[0]).toBe('');
});
test('« Changer de conducteur » : refusé dès l\'étape Restitution, puis la relève se fait le jour même du départ', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); await clic(page, '[data-cc-btn]'); await page.fill('[data-cc="restDate"]', jour(-20)); await suite(page);
  await refus(page, M, fr(-10), CORRIGER); await expect(page.locator('[data-cc="restDate"]')).toHaveValue(jour(-20)); await intact(page, base);
  await page.fill('[data-cc="restDate"]', jour(-10)); await suite(page); await page.fill('[data-cc-pick]', 'Isabeau'); await page.locator('.fp-cp-it:visible').first().click(); await suite(page); await page.fill('[data-cc="startDate"]', jour(-10));
  for (let i = 0; i < 3; i++) await suite(page); await expect.poll(() => periodes(base)).toEqual([[M, jour(-10), jour(-10)], [I, jour(-10), null]]);
});
test('« Changer de conducteur » : le départ change sur un autre poste pendant la saisie → rien n\'est écrit, retour à l\'étape 1', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); await clic(page, '[data-cc-btn]'); await page.fill('[data-cc="restDate"]', jour(-5)); await suite(page); await page.fill('[data-cc-pick]', 'Isabeau'); await page.locator('.fp-cp-it:visible').first().click(); await suite(page); await suite(page); await suite(page);
  await page.evaluate((d) => { FP.affectations.setEntry('V-1', 0, { debut: d }); }, jour(-2)); await suite(page); await refus(page, fr(-2)); await expect(page.locator('[data-cc="restDate"]')).toHaveValue(jour(-5)); await intact(page, base, [[M, jour(-2), null]]);
});
const ligne = (page, o) => page.evaluate((x) => { if (!document.querySelector('[data-affect-save]')) document.querySelector('[data-affect-edit]').click(); for (const [k, v] of Object.entries(x)) document.querySelector('[data-affect-' + k + ']').value = v; document.querySelector('[data-affect-save]').click(); }, o);
test('« Corriger les dates / km » : fin avant le départ, puis départ après la fin, refusés avec la date ; les deux ensemble, seul le résultat compte', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); await ligne(page, { fin: jour(-20) }); await refus(page, fr(-10), 'Début'); await intact(page, base); await expect(page.locator('[data-affect-fin]')).toHaveValue(jour(-20));
  await ligne(page, { debut: jour(-30) }); await expect.poll(() => periodes(base)).toEqual([[M, jour(-30), jour(-20)]]);
  await ligne(page, { debut: jour(-15) }); await refus(page, fr(-15), 'Début'); expect(periodes(base)).toEqual([[M, jour(-30), jour(-20)]]);
  await ligne(page, { debut: jour(-15), fin: jour(-15) }); await expect.poll(() => periodes(base)).toEqual([[M, jour(-15), jour(-15)]]);
});
test('période déjà à l\'envers en base : jamais modifiée toute seule ; son km se corrige, et chaque date se répare', async ({ page, context }) => {
  const ENVERS = [[M, jour(-10), jour(-20)]], base = await installer(context, { veh: { chauffeur: '' }, periodes: [A({ fin: jour(-20) })] }); await ouvrir(page); await ouvrir(page); expect(periodes(base)).toEqual(ENVERS);
  await ligne(page, { kmfin: '400' }); await expect.poll(() => base.table('vehicle_assignments').find((p) => !p.deleted_at).km_fin).toBe(400); expect(periodes(base)).toEqual(ENVERS);
  await ligne(page, { fin: jour(-19) }); await refus(page, fr(-10)); expect(periodes(base)).toEqual(ENVERS);
  await ligne(page, { fin: jour(-20), debut: jour(-30) }); await expect.poll(() => periodes(base)).toEqual([[M, jour(-30), jour(-20)]]);
});
test('« Ajouter une période » à l\'envers : refusé, la saisie reste', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); await clic(page, '[data-affect-addbtn]'); const P = (n) => '[data-affect-new' + n + ']';
  await page.evaluate(([n, d, f]) => { for (const [k, v] of [['nom', n], ['debut', d], ['fin', f]]) document.querySelector('[data-affect-new' + k + ']').value = v; document.querySelector('[data-affect-addsave]').click(); }, [I, jour(-40), jour(-50)]);
  await refus(page, I, fr(-40), 'Début'); await intact(page, base); await expect(page.locator(P('fin'))).toHaveValue(jour(-50));
  await page.evaluate((f) => { document.querySelector('[data-affect-newfin]').value = f; document.querySelector('[data-affect-addsave]').click(); }, jour(-40)); await expect.poll(() => periodes(base)).toContainEqual([I, jour(-40), jour(-40)]);
});
for (const [cat, nom, nouveau] of [['restitution', 'Reprise', ''], ['restitution', 'Reprise, réaffecté', I], ['prise', 'Remise à un autre conducteur', I], ['sortieFlotte', 'Cession', '']]) test('checklist « ' + nom + ' » : refusé avant le départ', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); await page.evaluate((c) => window._openChecklist(c, FP.vehById('V-1')), cat); if (nouveau) await page.fill('#proc-newcond', nouveau); await page.fill('#proc-date', jour(-20)); await clic(page, '#proc-ok');
  await refus(page, M, fr(-10), CORRIGER); await intact(page, base); await expect(page.locator('#proc-backdrop')).toHaveClass(/open/); await expect(page.locator('#proc-date')).toHaveValue(jour(-20));
  await page.fill('#proc-date', jour(-10)); await clic(page, '#proc-ok'); if (cat === 'sortieFlotte') await page.locator(DLG + ' .fp-dlg-ok').click();
  await expect.poll(() => periodes(base)).toEqual([[M, jour(-10), jour(-10)], ...(nouveau ? [[nouveau, jour(-10), null]] : [])]);
});
for (const [cas, periode] of [['à confirmer', A({ debut: null, debut_manuel: false }, { debutAConfirmer: true })], ['depuis l\'origine', A({ debut: null, debut_manuel: false })]]) test('départ inconnu (' + cas + ') : « Clôturer » ne bloque pas', async ({ page, context }) => {
  const base = await installer(context, { veh: { dateMiseEnCirculation: null }, periodes: [periode] }); await ouvrir(page); await clic(page, '[data-affect-cloturer]'); await page.uncheck('#clot-pdf'); await page.fill('#clot-date', '2021-02-03'); await page.click('#clot-ok');
  await expect.poll(() => periodes(base)).toEqual([[M, null, '2021-02-03']]); await expect(page.locator(DLG)).toHaveCount(0);
});

// ───── Écritures automatiques : date du jour mise par le site, départ enregistré dans le futur ─────
test('« Modifier » le véhicule, départ du conducteur en place dans le futur : le changement se fait, la période se ferme à son départ, et on le dit', async ({ page, context }) => {
  const base = await installer(context, { periodes: [A({ debut: jour(10) })] }); await ouvrir(page); await clic(page, '#drawer-edit'); await page.fill('#f-chauffeur', I); await page.keyboard.press('Escape'); await page.evaluate(() => document.getElementById('vehicule-form').requestSubmit());
  await expect(page.locator('.fp-notify')).toContainText(fr(10)); await expect(page.locator('.fp-notify')).toContainText(CORRIGER); await expect.poll(() => periodes(base)).toEqual([[M, jour(10), jour(10)], [I, J, null]]);
});
test('départ d\'un salarié : véhicule libéré, période jamais à l\'envers', async ({ page, context }) => {
  const base = await installer(context, { periodes: [A({ debut: jour(10) })] }); await ouvrir(page); await ouvrir(page, '/pages/conducteurs.html?cond=melchior-test'); await clic(page, '#drawer-sortie'); await page.locator('#sortie-confirm').click();
  await expect.poll(() => vehicule(base)[0]).toBe(''); await expect.poll(() => periodes(base)).toEqual([[M, jour(10), jour(10)]]);
});
test('départ d\'un salarié à une date saisie : sa période s\'arrête ce jour-là ; avant la remise du véhicule, refusé et rien n\'est effacé', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); await ouvrir(page, '/pages/conducteurs.html?cond=melchior-test'); await clic(page, '#drawer-sortie'); const mail = () => base.table('conducteurs').find((c) => c.key === 'melchior-test').email;
  await page.fill('#sortie-date', jour(-20)); await page.locator('#sortie-confirm').click(); await refus(page, 'ZZ-905-ZZ', M, fr(-10)); await intact(page, base); expect(mail()).toBe('melchior@exemple.test');
  await page.fill('#sortie-date', jour(-3)); await page.locator('#sortie-confirm').click(); await expect.poll(() => periodes(base)).toEqual([[M, jour(-10), jour(-3)]]); await expect.poll(() => vehicule(base)[0]).toBe('');
});
test('état des lieux de restitution daté avant le départ : prévenu avant de le faire ; « Corriger la date » garde la saisie, « Continuer » ne touche à aucune date', async ({ page, context }) => {
  const base = await installer(context); await ouvrir(page); await page.evaluate((x) => FP.edl.open(FP.vehById('V-1'), x), { sens: 'restitution', conducteur: M, date: jour(-20) }); await page.fill('#edl-com-ext', 'Rayure à gauche');
  await page.locator('[data-edl-dl]').click(); await expect(page.locator(DLG)).toContainText(fr(-10)); await expect(page.locator(DLG)).toContainText(CORRIGER); await page.locator(DLG).getByRole('button', { name: 'Corriger la date' }).click();
  await expect(page.locator('#edl-com-ext')).toHaveValue('Rayure à gauche'); await intact(page, base); expect(base.reglages(S).inspections || {}).toEqual({});
  await page.locator('[data-edl-dl]').click(); const t = page.waitForEvent('download'); await page.locator(DLG).getByRole('button', { name: 'Continuer quand même' }).click(); await t; await intact(page, base);
});
test('état des lieux de restitution du jour, ou d\'un conducteur qui a déjà eu le véhicule avant : aucune question', async ({ page, context }) => {
  await installer(context, { periodes: [A({ debut: jour(-90), fin: jour(-60) }), A({ id: 2, ordre: 2 })] }); await ouvrir(page);
  for (const date of [jour(-60), J]) { await page.evaluate((x) => FP.edl.open(FP.vehById('V-1'), x), { sens: 'restitution', conducteur: M, date }); const t = page.waitForEvent('download'); await page.locator('[data-edl-dl]').last().click(); await t; await expect(page.locator(DLG)).toHaveCount(0); await page.locator('[data-edl-x]').last().click(); }
});

// ───── Emprunts ─────
const emprunt = (base, id = 'E1') => { const e = base.table('emprunts').find((x) => x.id === id); return e && [e.dateEmprunt ?? e.date_emprunt, (e.dateRetour ?? e.date_retour) || null]; };
test('emprunt : retour avant le départ refusé, le jour même permis (même plus tôt dans la journée), date inconnue permise', async ({ page, context }) => {
  const base = await installer(context, { emprunts: [E(), E({ id: 'E2', vehicule: 'ZZ-906-ZZ' })] }); await ouvrir(page, '/pages/emprunts.html'); await page.locator('[data-ret="E1"]').click(); await page.fill('#ret-date', jour(-20)); await page.click('#form-ret [type="submit"]');
  await refus(page, M, fr(-10), 'Modifier'); await page.waitForTimeout(300); expect(emprunt(base)).toEqual([jour(-10), null]); await expect(page.locator('#modal-ret')).toHaveClass(/open/); await expect(page.locator('tr', { has: page.locator('[data-ret="E1"]') })).toContainText(/En cours|Retard/);
  await page.fill('#ret-date', jour(-10)); await page.fill('#ret-heure', '09:00'); await page.click('#form-ret [type="submit"]'); await expect.poll(() => emprunt(base)).toEqual([jour(-10), jour(-10)]);
  await page.locator('[data-ret="E2"]').click(); await page.check('#ret-inconnu'); await page.click('#form-ret [type="submit"]'); await expect.poll(() => emprunt(base, 'E2')).toEqual([jour(-10), '1900-01-01']);
});
test('emprunt : date de départ corrigée après le retour refusée ; retour inconnu : libre', async ({ page, context }) => {
  const base = await installer(context, { emprunts: [E({ dateRetour: jour(-8) }), E({ id: 'E2', vehicule: 'ZZ-906-ZZ', dateRetour: '1900-01-01' })] }); await ouvrir(page, '/pages/emprunts.html'); await page.locator('[data-edit="E1"]').click(); await page.fill('#f-date', jour(-2)); await page.click('#form-new [type="submit"]');
  await refus(page, fr(-2), fr(-8), 'Retour'); await page.waitForTimeout(300); expect(emprunt(base)).toEqual([jour(-10), jour(-8)]); await expect(page.locator('#modal-new')).toHaveClass(/open/);
  await page.fill('#f-date', jour(-8)); await page.click('#form-new [type="submit"]'); await expect.poll(() => emprunt(base)).toEqual([jour(-8), jour(-8)]);
  await page.locator('[data-edit="E2"]').click(); await page.fill('#f-date', jour(-2)); await page.click('#form-new [type="submit"]'); await expect.poll(() => emprunt(base, 'E2')).toEqual([jour(-2), '1900-01-01']);
});
test('emprunt déjà à l\'envers en base : le nom et l\'heure se corrigent sans être bloqués', async ({ page, context }) => {
  const base = await installer(context, { emprunts: [E({ dateRetour: jour(-20) })] }); await ouvrir(page, '/pages/emprunts.html'); await page.locator('[data-edit="E1"]').click(); await page.fill('#f-heure', '11:00'); await page.click('#form-new [type="submit"]');
  await expect(page.locator('#modal-new')).not.toHaveClass(/open/); expect(emprunt(base)).toEqual([jour(-10), jour(-20)]);
});
test('import d\'emprunts : la ligne à l\'envers est laissée de côté et signalée, les autres entrent', async ({ page, context }) => {
  const base = await installer(context, { emprunts: [E()] }); await ouvrir(page, '/pages/emprunts.html');
  const csv = ['ID;Véhicule (immat);Emprunteur;Date d\'emprunt;Date de retour', ';ZZ-907-ZZ;' + I + ';' + fr(-5) + ';' + fr(-6), ';ZZ-908-ZZ;' + I + ';' + fr(-5) + ';' + fr(-5), 'E1;ZZ-905-ZZ;' + M + ';;' + fr(-20)].join('\n');
  await page.evaluate(() => [...document.querySelectorAll('[data-data-io] button')].find((b) => /import/i.test(b.textContent)).click()); await page.fill('#fp-io-text', csv); await page.click('#fp-io-import');
  await expect(page.locator('.fp-notify')).toContainText('ligne 2'); await expect(page.locator('.fp-notify')).toContainText('ligne 4'); await expect.poll(() => base.table('emprunts').map((e) => e.vehicule).sort()).toEqual(['ZZ-905-ZZ', 'ZZ-908-ZZ']); expect(emprunt(base)).toEqual([jour(-10), null]);
});
test.describe('à Paris, juste après minuit', () => {
  test.use({ timezoneId: 'Europe/Paris' });
  test('« Clôturer » et « Changer de conducteur » proposent la date du jour, pas la veille', async ({ page, context }) => {
    await installer(context, { periodes: [A({ debut: '2027-07-06' })] }); await page.clock.setFixedTime(new Date('2027-07-05T22:30:00Z')); await ouvrir(page);   // 6 juillet, 0 h 30
    await clic(page, '[data-affect-cloturer]'); await expect(page.locator('#clot-date')).toHaveValue('2027-07-06'); await page.keyboard.press('Escape');
    await page.evaluate(() => FP.changeConducteur.open(FP_DATA.vehicules[0], {})); await expect(page.locator('#fp-cc-ov input[type="date"]').first()).toHaveValue('2027-07-06');
  });
});

// Contrat de location : la fin ne peut pas être avant le début (ajout et modification).
const K = (o) => ({ id: 1, societe: S, contrat_id: 'k1', ordre: 0, deleted_at: null, contrat: { id: 'k1', immat: 'ZZ-905-ZZ', marque: 'Exemple', modele: 'Un', loueur: 'Loueur Exemple', loyerTTC: 400, dureeMois: 36, debut: '2026-01-01', ...o } });
const contrats = (base) => base.table('lease_contracts').filter((l) => !l.deleted_at).map((l) => [l.contrat.loyerTTC, l.contrat.debut ?? null, l.contrat.fin ?? null]);
const avecContrat = async (page, context, o) => { const base = await installer(context, { profil: compte(S, 'admin'), contratsLLD: [K(o)] }); await ouvrir(page, '/pages/contrats.html?tab=leasing'); await page.waitForFunction(() => (FP.settings.get().localeaseContrats || []).length); await page.evaluate(() => document.querySelector('[data-loc-edit]').click()); await expect(page.locator('#locadd-loyer')).toHaveValue(/400/); return base; };
test('contrat de location : fin avant le début refusée, rien n\'est enregistré, puis la bonne date passe', async ({ page, context }) => {
  const base = await avecContrat(page, context, {}); await page.fill('#locadd-loyer', '410'); await page.fill('#locadd-fin', '2025-06-01'); await clic(page, '#locadd-save'); await page.waitForTimeout(500); expect(contrats(base)).toEqual([[400, '2026-01-01', null]]); await expect(page.locator('#locadd-save')).toBeVisible();
  await page.fill('#locadd-fin', '2028-06-01'); await clic(page, '#locadd-save'); await expect.poll(() => contrats(base)).toEqual([[410, '2026-01-01', '2028-06-01']]);
});
test('contrat de location déjà à l\'envers : le loyer se corrige sans toucher aux dates', async ({ page, context }) => {
  const base = await avecContrat(page, context, { fin: '2025-06-01' }); await page.fill('#locadd-loyer', '410'); await clic(page, '#locadd-save'); await expect.poll(() => contrats(base)).toEqual([[410, '2026-01-01', '2025-06-01']]);
});
