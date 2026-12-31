// AUDIT DU 28/12 (points 5, 6, 7) — version d'un dossier d'achat perdue ; date et km de départ du premier conducteur ; fenêtre ouverte
// derrière une autre, Échap qui ferme la mauvaise. Données fictives.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-C', AUJOURDHUI = new Date().toISOString().slice(0, 10);
const V = (o) => ({ id: 'V-1', immat: 'ZZ-901-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', km: 12000, chauffeur: '', dateMiseEnCirculation: '2020-01-02', groupes: ['non-classe'], societe: S, ...o });
const C = (key, prenom, nom) => ({ key, name: prenom + ' ' + nom, prenom, nom, societe: S });
const PROFILS = { CEO: { profil: CEO, active: S }, admin: { profil: compte(S, 'admin') }, gestionnaire: { profil: compte(S, 'gestionnaire') } };
const installer = (context, tables = {}, o = PROFILS.gestionnaire) => installerFausseBase(context, { ...o, tables: { app_settings: [{ id: S, data: { societe: { nom: S } } }], ...tables } });
const ouvrir = async (page, chemin) => { await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement && FP.baseLue(), null, { timeout: 15000 }); await page.waitForTimeout(300); };
const affiche = (page, id) => page.evaluate((i) => { const e = document.getElementById(i); return !!e && getComputedStyle(e).display !== 'none'; }, id);
const devant = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!e && (e.matches(s) || !!e.closest(s)); }, sel);
const periodes = (base, veh = 'V-1') => base.table('vehicle_assignments').filter((p) => p.veh_id === veh && !p.deleted_at).map((p) => [p.conducteur, p.debut, p.km_debut, p.fin]);
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

// ───── 5. Dossier d'achat ─────
test('dossier d\'achat : le curseur ne quitte pas le champ où l\'on écrit, même sur un poste lent', async ({ page, context }) => {
  await installer(context, {}); await ouvrir(page, '/pages/a-vendre.html?tab=achat');
  const r = await page.evaluate(async () => { document.getElementById('btn-new-achat').click(); const debut = document.activeElement.id; document.getElementById('ach-version').focus(); await new Promise((f) => setTimeout(f, 200)); return [debut, document.activeElement.id]; });
  expect(r).toEqual(['ach-marque', 'ach-version']);
});
for (const [nom, o] of Object.entries(PROFILS)) test('dossier d\'achat : la version est enregistrée, relue, modifiée, puis suit le véhicule (' + nom + ')', async ({ page, context }) => {
  const base = await installer(context, {}, o); await ouvrir(page, '/pages/a-vendre.html?tab=achat');   // société vide
  await page.evaluate(() => document.getElementById('btn-new-achat').click());
  await page.fill('#ach-marque', 'Exemple'); await page.fill('#ach-modele', 'Deux'); await page.fill('#ach-version', 'TCe 90 Test'); await page.fill('#ach-motorisation', 'essence'); await page.fill('#ach-immat', 'ZZ-902-ZZ'); await page.click('#achat-save');
  const d = () => base.table('dossiers_achat')[0] || {};
  await expect.poll(() => d().version).toBe('TCe 90 Test'); expect(d()).not.toHaveProperty('type_pneus'); expect(d().societe).toBe(S);
  await ouvrir(page, '/pages/a-vendre.html?tab=achat'); await expect(page.locator('#achat-pipeline')).toContainText('TCe 90 Test');
  await page.locator('.ach-edit').first().evaluate((b) => b.click()); await expect(page.locator('#ach-version')).toHaveValue('TCe 90 Test');
  await page.fill('#ach-version', 'TCe 110 Test'); await page.click('#achat-save'); await expect.poll(() => d().version).toBe('TCe 110 Test'); await expect(page.locator('#achat-modal')).toBeHidden();   // la liste est redessinée : avant, on viserait l'ancienne ligne
  await page.locator('.ach-statut').first().selectOption('livre'); await expect.poll(() => d().statut).toBe('livre');
  await page.locator('.ach-tofleet').first().evaluate((b) => b.click()); await page.locator('.fp-dlg-backdrop button', { hasText: /confirmer|oui|ok|continuer|créer/i }).last().click();
  await expect.poll(() => (base.table('vehicules')[0] || {}).type_pneus, 'véhicule créé : version dans sa colonne à lui').toBe('TCe 110 Test');
  await ouvrir(page, '/pages/vehicules.html'); expect(await page.evaluate(() => FP_DATA.vehicules[0].version)).toBe('TCe 110 Test');
  expect(base.journal().filter((x) => x.refuse)).toEqual([]);
});
test('correspondance par table : file d\'attente, insertion, « insérer ou compléter », et l\'autonomie du véhicule', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V({ version: 'Finition A', autonomie: '400 km' })] }); await ouvrir(page, '/pages/a-vendre.html');
  expect(await page.evaluate(() => [FP_DATA.vehicules[0].version, FP_DATA.vehicules[0].autonomie])).toEqual(['Finition A', '400 km']);
  base.panne(true); await page.evaluate(() => { FP.persist.insert('dossiers_achat', { id: 'ACH-9', statut: 'projet', marque: 'Exemple', version: 'En file' }); FP.persist.update('vehicules', 'V-1', { version: 'Finition B', autonomie: '500 km' }); }); await page.waitForTimeout(400);
  base.panne(false); await page.evaluate(() => FP.persist.flush());
  await expect.poll(() => (base.table('dossiers_achat')[0] || {}).version).toBe('En file');
  await expect.poll(() => { const v = base.table('vehicules')[0]; return [v.type_pneus, v.note_pneus]; }).toEqual(['Finition B', '500 km']);
  expect(await page.evaluate(async () => { await FP.db.upsert('dossiers_achat', { id: 'ACH-9', version: 'Complété' }); return [(await FP.db.select('dossiers_achat')).data[0].version, (await FP.db.ligne('dossiers_achat', { id: 'ACH-9' })).data.version, (await FP.db.ligne('vehicules', { id: 'V-1' })).data.version]; })).toEqual(['Complété', 'Complété', 'Finition B']);
  expect(base.journal().filter((x) => x.refuse)).toEqual([]);
});

// ───── 6. Premier conducteur ─────
const depart = async (page, { km, date }) => {
  const f = page.locator('#fp-depart-modal'); await expect(f).toBeVisible(); await expect(page.locator('#fp-dep-date'), 'date jamais proposée').toHaveValue(''); await expect(page.locator('#fp-dep-km')).toHaveValue(String(km));
  await expect(f).toContainText('dernier km connu'); expect(await devant(page, '#fp-dep-ok')).toBe(true);
  if (date) { await page.evaluate((d) => { document.getElementById('fp-dep-date').value = d; }, date); await page.click('#fp-dep-ok'); } else await page.click('#fp-dep-cancel');
  await expect(f).toHaveCount(0);
};
const fermerMessages = async (page) => { await page.waitForTimeout(350); const b = page.locator('.fp-dlg-backdrop button').first(); if (await b.count()) await b.click(); };

test('fiche véhicule modifiée : premier conducteur → date vide demandée, km connu proposé, enregistrés', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V()], conducteurs: [C('lea-test', 'Léa', 'TEST')] }); await ouvrir(page, '/pages/vehicules.html?veh=V-1');
  await page.evaluate(() => { document.getElementById('drawer-edit').click(); }); await page.fill('#f-chauffeur', 'Léa TEST'); await page.evaluate(() => document.getElementById('modal-title').click());
  await page.evaluate(() => document.getElementById('vehicule-form').requestSubmit());
  await depart(page, { km: 12000, date: '2026-03-04' }); await fermerMessages(page);
  await expect.poll(() => periodes(base)).toEqual([['Léa TEST', '2026-03-04', 12000, null]]); expect(base.table('vehicle_assignments')[0].debut_manuel).toBe(true);
});
test('véhicule ajouté avec un conducteur, « Plus tard » : rien n\'est inventé, même après rechargement ; la fiche invite à renseigner', async ({ page, context }) => {
  const base = await installer(context, { conducteurs: [C('lea-test', 'Léa', 'TEST')] }, PROFILS.admin); await ouvrir(page, '/pages/vehicules.html');
  await page.evaluate(() => document.getElementById('btn-new').click()); await page.fill('#f-immat', 'ZZ-903-ZZ'); await page.fill('#f-marque', 'Exemple'); await page.fill('#f-modele', 'Trois'); await page.fill('#f-km', '500'); await page.evaluate(() => { document.getElementById('f-dmc').value = '2021-05-06'; }); await page.fill('#f-chauffeur', 'Léa TEST');
  await page.evaluate(() => document.getElementById('vehicule-form').requestSubmit());
  await depart(page, { km: 500 }); await fermerMessages(page);
  const id = base.table('vehicules')[0].id, lu = () => periodes(base, id); await expect.poll(lu).toEqual([['Léa TEST', null, null, null]]);
  await ouvrir(page, '/pages/statistiques.html'); await ouvrir(page, '/pages/vehicules.html?veh=' + id); await page.waitForTimeout(800); expect(lu(), 'ni date du jour, ni mise en circulation').toEqual([['Léa TEST', null, null, null]]);
  await expect(page.locator('#veh-affect-body')).toContainText('début à confirmer'); const b = page.locator('[data-affect-edit]', { hasText: 'Renseigner la date et le km de départ' }); await b.evaluate((x) => x.click());
  await expect(page.locator('[data-affect-debut]')).toHaveValue(''); await page.evaluate(() => { document.querySelector('[data-affect-debut]').value = '2026-04-05'; document.querySelector('[data-affect-kmdebut]').value = '510'; document.querySelector('[data-affect-save]').click(); });
  await expect.poll(lu).toEqual([['Léa TEST', '2026-04-05', 510, null]]); await expect.poll(() => base.table('vehicle_assignments')[0].extra).not.toHaveProperty('debutAConfirmer');
});
test('liste des véhicules : conducteur saisi dans la case → même demande, et l\'historique suit', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V()] }); await ouvrir(page, '/pages/vehicules.html');
  await page.evaluate(() => { const td = document.querySelector('#vehicules-tbody tr[data-id="V-1"] td[data-col="chauffeur"]'); td.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); const i = td.querySelector('.cell-edit'); i.value = 'Bob ESSAI'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  await depart(page, { km: 12000, date: '2026-02-03' }); await expect.poll(() => periodes(base)).toEqual([['Bob ESSAI', '2026-02-03', 12000, null]]); await expect.poll(() => base.table('vehicules')[0].chauffeur).toBe('Bob ESSAI');
});
test('arrivée d\'un salarié avec un véhicule : la date est demandée (jamais celle de son arrivée), et reste à confirmer dans sa fiche', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V()] }); await ouvrir(page, '/pages/conducteurs.html');
  await page.evaluate(() => { document.getElementById('btn-new').click(); }); await page.fill('#f-prenom', 'Zoé'); await page.fill('#f-nom', 'TEST'); await page.evaluate(() => { document.getElementById('f-vehicule').value = 'V-1'; document.getElementById('driver-form').requestSubmit(); });
  await depart(page, { km: 12000 }); await expect.poll(() => periodes(base)).toEqual([['Zoé', null, null, null]]);
  await page.evaluate(() => document.getElementById('onboard-ok').click()); const b = page.locator('[data-cond-aff-depart]'); await expect(async () => { await b.evaluate((x) => x.click()); await expect(page.locator('#fp-depart-modal')).toBeVisible({ timeout: 500 }); }).toPass();   // la fiche peut se redessiner entre-temps
  await depart(page, { km: 12000, date: '2026-05-06' }); await expect.poll(() => periodes(base)).toEqual([['Zoé', '2026-05-06', 12000, null]]); await expect(page.locator('[data-cond-aff-depart]')).toHaveCount(0);
});
test('assistant « Changer de conducteur » : date vide pour un véhicule libre, date du jour proposée seulement pour une relève', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V(), V({ id: 'V-2', immat: 'ZZ-904-ZZ', chauffeur: 'Bob ESSAI' })], conducteurs: [C('lea-test', 'Léa', 'TEST')], vehicle_assignments: [{ id: 1, societe: S, veh_id: 'V-2', ordre: 0, conducteur: 'Bob ESSAI', debut: '2026-01-01', fin: null, extra: {} }] });
  await ouvrir(page, '/pages/vehicules.html');
  const aller = async (id) => { await page.evaluate((i) => FP.changeConducteur.open(FP.vehById(i), {}), id); await page.click('[data-cc-next]'); await page.locator('[data-cc-pick]').click(); await page.locator('.fp-cp-it', { hasText: 'Léa' }).last().click(); await page.click('[data-cc-next]'); };
  await aller('V-2'); await expect(page.locator('[data-cc="startDate"]')).toHaveValue(AUJOURDHUI); await page.click('[data-cc-x]');
  await aller('V-1'); await expect(page.locator('[data-cc="startDate"]')).toHaveValue(''); await expect(page.locator('[data-cc-body]')).toContainText('À renseigner'); await expect(page.locator('[data-cc-body]')).toContainText('dernier km connu'); await expect(page.locator('[data-cc="startKm"]')).toHaveValue('12000');
  await page.click('[data-cc-next]'); await page.click('[data-cc-next]'); await expect(page.locator('[data-cc-body]')).toContainText('à confirmer'); await page.click('[data-cc-next]');
  await expect.poll(() => periodes(base)).toEqual([['Léa TEST', null, 12000, null]]); expect((base.reglages(S).inspections || {})['V-1'], 'aucun état des lieux daté du jour').toBeUndefined();
});
test('« Remise — je donne la voiture » : la date n\'est pas préremplie pour un véhicule libre', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V()] }); await ouvrir(page, '/pages/vehicules.html'); await page.evaluate(() => window._openChecklist('prise', FP.vehById('V-1')));
  await expect(page.locator('#proc-date')).toHaveValue(''); await page.fill('#proc-newcond', 'Bob ESSAI'); await page.fill('#proc-km', '12100'); await page.evaluate(() => document.getElementById('proc-ok').click());
  await expect.poll(() => periodes(base)).toEqual([['Bob ESSAI', null, 12100, null]]); expect((base.reglages(S).inspections || {})['V-1']).toBeUndefined();
});

test('page Contrats : conducteur donné sur la ligne d\'un véhicule, ou lu sur un contrat qui crée le véhicule → même demande', async ({ page, context }) => {
  const base = await installer(context, { vehicules: [V()] }); await ouvrir(page, '/pages/contrats.html');
  await page.evaluate(() => { setVehChauffeur('ZZ-901-ZZ', 'Léa TEST'); }); await depart(page, { km: 12000, date: '2026-01-15' }); await expect.poll(() => periodes(base)).toEqual([['Léa TEST', '2026-01-15', 12000, null]]);
  await page.evaluate(() => { autoCreateVehFromContrat({ immat: 'ZZ-905-ZZ', marque: 'Exemple', modele: 'Cinq', kmActuel: 30, conducteur: 'Bob ESSAI' }); }); await depart(page, { km: 30 });
  await expect.poll(() => periodes(base, (base.table('vehicules').find((v) => v.immat === 'ZZ-905-ZZ') || {}).id)).toEqual([['Bob ESSAI', null, null, null]]);
});
test('relève (un conducteur remplace un autre) : pas de question, le jour du changement ferme l\'un et ouvre l\'autre', async ({ page, context }) => {
  await installer(context, { vehicules: [V({ chauffeur: 'Bob ESSAI' })] }); await ouvrir(page, '/pages/contrats.html');
  const r = await page.evaluate(() => { FP.affectations.addEntry('V-1', 'Bob ESSAI', '2026-01-01', null, 100, null, { debutManuel: true }); setVehChauffeur('ZZ-901-ZZ', 'Léa TEST'); return FP.affectations.forVeh('V-1').map((p) => [p.conducteur, p.debut, p.kmDebut, p.fin]); });
  expect(r).toEqual([['Bob ESSAI', '2026-01-01', 100, AUJOURDHUI], ['Léa TEST', AUJOURDHUI, 12000, null]]); await expect(page.locator('#fp-depart-modal')).toHaveCount(0);
});

// ───── 7. Fenêtres empilées ─────
for (const mode of ['bureau', 'mobile']) test('« Nouveau conducteur » s\'ouvre devant l\'assistant ; Échap ferme celle du dessus, une par une (' + mode + ')', async ({ page, context }) => {
  if (mode === 'mobile') await page.setViewportSize({ width: 390, height: 800 });
  const base = await installer(context, { vehicules: [V()] }); await ouvrir(page, '/pages/vehicules.html'); await page.evaluate(() => document.querySelector('#vehicules-tbody tr[data-id="V-1"]').click()); await expect(page.locator('#drawer')).toHaveClass(/open/);
  const essai = async () => { await page.locator('[data-cc-pick]').click(); await page.locator('[data-cc-pick]').fill('Zoé TEST'); await page.locator('.fp-cp-new:visible').click(); await expect.poll(() => affiche(page, 'fp-newcond-ov')).toBe(true); };
  await page.locator('[data-cc-btn]').evaluate((b) => b.click()); await page.click('[data-cc-next]'); await essai();
  await expect.poll(() => devant(page, '#fp-nc-save')).toBe(true); expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.locator('#fp-nc-tel').click(); await page.keyboard.press('Escape'); expect([await affiche(page, 'fp-newcond-ov'), await affiche(page, 'fp-cc-ov')]).toEqual([false, true]);
  await page.locator('[data-cc-pick]').click(); await expect(page.locator('.fp-jsmenu:visible')).toHaveCount(1); await page.keyboard.press('Escape'); await expect(page.locator('.fp-jsmenu:visible')).toHaveCount(0); expect(await affiche(page, 'fp-cc-ov'), 'la liste d\'abord').toBe(true);
  await page.keyboard.press('Escape'); expect(await affiche(page, 'fp-cc-ov')).toBe(false); await expect(page.locator('#drawer'), 'la fiche reste ouverte').toHaveClass(/open/);
  await page.keyboard.press('Escape'); await expect(page.locator('#drawer')).not.toHaveClass(/open/);
  await page.evaluate(() => FP.changeConducteur.open(FP.vehById('V-1'), {})); await page.click('[data-cc-next]'); await essai(); await page.click('#fp-nc-save');            // on peut vraiment créer
  await expect.poll(() => base.table('conducteurs').map((c) => c.prenom + ' ' + c.nom)).toEqual(['Zoé TEST']); await expect(page.locator('[data-cc-body]')).toContainText('Zoé TEST');
});
test('toute fenêtre ouverte en dernier passe devant, même avec un numéro plus bas, et Échap les ferme dans l\'ordre', async ({ page, context }) => {
  await installer(context, { vehicules: [V()] }, PROFILS.admin); await ouvrir(page, '/pages/vehicules.html');
  const ordre = await page.evaluate(async () => {
    const pause = () => new Promise((r) => setTimeout(r, 60)), haut = () => { const l = []; for (let e = document.elementFromPoint(innerWidth / 2, 3); e && e !== document.body; e = e.parentElement) l.push(e.id); return l.filter(Boolean).pop(); };
    const poser = (id, z) => { const o = document.createElement('div'); o.id = id; o.setAttribute('role', 'dialog'); o.style.cssText = 'position:fixed;inset:0;background:#0003;z-index:' + z; o.innerHTML = '<button aria-label="Fermer">x</button>'; o.firstChild.onclick = () => o.remove(); document.body.appendChild(o); };
    const vus = []; poser('essai-haute', 2147483100); await pause(); vus.push(haut());
    FP.newConducteurModal('Un Essai'); await pause(); vus.push(haut()); FP.newGroupeModal(); await pause(); vus.push(haut());
    FP.dupe._choiceModal({ title: 'Doublon', html: '', buttons: [{ label: 'Annuler', value: 'cancel' }] }).then((r) => vus.push('choix:' + r)); await pause();
    for (let i = 0; i < 4; i++) { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await pause(); vus.push(haut() || 'page'); }
    return vus;
  });
  expect(ordre.slice(0, 3)).toEqual(['essai-haute', 'fp-newcond-ov', 'fp-newgroupe-modal']); expect(ordre.slice(3, 7)).toEqual(['choix:cancel', 'fp-newgroupe-modal', 'fp-newcond-ov', 'essai-haute']); expect(ordre[7]).not.toBe('essai-haute');
});
test('formulaire véhicule : le calendrier puis « Nouveau conducteur » se ferment avant le formulaire', async ({ page, context }) => {
  await installer(context, { vehicules: [V()] }); await ouvrir(page, '/pages/vehicules.html'); await page.evaluate(() => document.getElementById('btn-new').click()); const form = page.locator('#modal-backdrop');
  await page.locator('#f-ct').click(); await expect(page.locator('.fp-dp')).toHaveCount(1); await page.keyboard.press('Escape'); await expect(page.locator('.fp-dp')).toHaveCount(0); await expect(form).toBeVisible();
  await page.locator('#f-chauffeur').click(); await page.locator('#f-chauffeur').fill('Zoé TEST'); await page.locator('.fp-cp-new:visible').click(); await expect.poll(() => affiche(page, 'fp-newcond-ov')).toBe(true);
  await page.keyboard.press('Escape'); expect(await affiche(page, 'fp-newcond-ov')).toBe(false); await expect(form).toBeVisible(); await page.keyboard.press('Escape'); await expect(form).toBeHidden();
});
