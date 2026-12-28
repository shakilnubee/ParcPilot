// MOTEUR DE DONNÉES — ce qu'on saisit n'est jamais perdu, défait ni doublé : lecture lente, deux appareils, deux onglets, « Annuler », base en panne.
// Chaque test reproduit un défaut réel (relecture du 25/12/2026). Fausse base, sociétés et plaques inventées.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const V = (id, soc, o = {}) => ({ id, immat: 'ZZ-90' + id.slice(-1) + '-ZZ', marque: 'Fiat', modele: 'Panda', km: 1000, statut: 'actif', groupes: ['non-classe'], societe: soc, ...o });
const BOB = (soc) => ({ key: 'bob-essai', name: 'Bob ESSAI', prenom: 'Bob', nom: 'ESSAI', manuel: true, societe: soc });
const periode = (id, ordre, conducteur, debut, fin) => ({ id, societe: 'SOC-A', veh_id: 'V-1', ordre, conducteur, debut, fin, km_debut: null, km_fin: null, extra: {}, deleted_at: null });
const prete = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 });
const ouvrir = async (page, adresse) => { await page.goto(adresse); await prete(page); };
const attendu = (lire, valeur) => expect.poll(lire).toEqual(valeur);
// Deux appareils (navigateurs séparés) de la même société, sur la même base.
async function deuxAppareils(browser, baseURL, adresse, tables) {
  const o = { baseURL, serviceWorkers: 'block' }, ici = await browser.newContext(o), la = await browser.newContext(o);
  const base = await installerFausseBase(ici, { profil: compte('SOC-A', 'admin'), tables });
  await installerFausseBase(la, { base, profil: compte('SOC-A', 'admin'), utilisateur: { id: 'uid-2', email: 'b2@exemple.test' } });
  const a = await ici.newPage(), b = await la.newPage();
  await Promise.all([ouvrir(a, adresse), ouvrir(b, adresse)]);
  return { base, a, b };
}

test.describe('Lecture de la base plus lente que la saisie', () => {
  const delai = { '*': 15, factures: 2000 };
  test('un congé saisi avant la fin de la lecture reste, et le suivant ne l\'efface pas', async ({ page, context }) => {
    const base = await installerFausseBase(context, { profil: compte('SOC-A'), delai, tables: { vehicules: [V('V-1', 'SOC-A')], conducteurs: [BOB('SOC-A')] } });
    const jours = () => base.table('driver_absences').map((l) => l.debut).sort();
    await page.goto('/pages/conducteurs.html'); await page.waitForFunction(() => window.FP && FP.addConge && document.readyState === 'complete');
    await page.evaluate(() => FP.addConge('bob-essai', { debut: '2027-01-01', fin: '2027-01-05' })); await attendu(jours, ['2027-01-01']);
    expect(await page.evaluate(() => !!FP.depart)).toBe(false);                                    // la lecture n'était pas finie : le test vaut quelque chose
    await prete(page); expect(await page.evaluate(() => FP.getConges('bob-essai').length)).toBe(1);
    await page.evaluate(() => FP.addConge('bob-essai', { debut: '2027-02-01', fin: '2027-02-05' })); await attendu(jours, ['2027-01-01', '2027-02-01']);
  });
  test('même chose entre deux onglets : la lecture lente de l\'un ne défait pas la saisie de l\'autre', async ({ context }) => {
    const base = await installerFausseBase(context, { profil: compte('SOC-A'), delai, tables: { conducteurs: [BOB('SOC-A')] } });
    const deux = await context.newPage(); await ouvrir(deux, '/pages/aide.html');
    const un = await context.newPage(); await un.goto('/pages/aide.html'); await un.waitForFunction(() => window.FP && FP.addConge); await un.waitForTimeout(400);
    await deux.evaluate(() => FP.addConge('bob-essai', { debut: '2027-01-01', fin: '2027-01-05' })); await attendu(() => base.table('driver_absences').length, 1);
    await prete(un);
    await deux.evaluate(() => FP.addConge('bob-essai', { debut: '2027-02-01', fin: '2027-02-05' })); await attendu(() => base.table('driver_absences').map((l) => l.debut).sort(), ['2027-01-01', '2027-02-01']);
  });
});

test.describe('Deux appareils sur le même élément : rien ne s\'efface', () => {
  test('congés, périodes de conducteur, groupes', async ({ browser, baseURL }) => {
    const { base, a, b } = await deuxAppareils(browser, baseURL, '/pages/aide.html', { vehicules: [V('V-1', 'SOC-A')], conducteurs: [BOB('SOC-A')], vehicle_assignments: [periode(1, 0, 'Bob', '2026-01-01', '2026-02-01')] });
    const faire = (p, jour, nom) => p.evaluate(([j, n]) => { FP.addConge('bob-essai', { debut: j, fin: j }); FP.affectations.addEntry('V-1', n, j, j, null, null, { debutManuel: true }); FP.groupes.create('Groupe ' + n); }, [jour, nom]);
    await faire(a, '2027-01-01', 'Alice'); await attendu(() => base.table('vehicle_assignments').length, 2); await attendu(() => Object.keys(base.reglages('SOC-A').groupes || {}).includes('groupe-alice'), true);
    await faire(b, '2027-02-01', 'Carl');
    await attendu(() => base.table('driver_absences').map((l) => l.debut).sort(), ['2027-01-01', '2027-02-01']);
    await attendu(() => base.table('vehicle_assignments').map((l) => l.conducteur).sort(), ['Alice', 'Bob', 'Carl']);
    await attendu(() => Object.keys(base.reglages('SOC-A').groupes).filter((k) => /alice|carl/.test(k)).length, 2);
  });
  test('supprimer la 1re tâche ne renvoie pas les suivantes avec leur ancien contenu', async ({ browser, baseURL }) => {
    const el = (i) => ({ id: i, societe: 'SOC-A', collection: 'taches', cle: 't' + i, valeur: { id: 't' + i, titre: 'Tâche ' + i, statut: 'todo' }, ordre: i, deleted_at: null });
    const { base, a, b } = await deuxAppareils(browser, baseURL, '/pages/aide.html', { settings_items: [el(0), el(1), el(2)] });
    const etat = () => base.table('settings_items').filter((l) => l.collection === 'taches').map((l) => l.cle + ' ' + l.valeur.statut).sort();
    await b.evaluate(() => { const s = FP.settings.get(); s.taches = s.taches.map((t) => (t.id === 't2' ? { ...t, statut: 'fait' } : t)); FP.settings.save(s); }); await attendu(etat, ['t0 todo', 't1 todo', 't2 fait']);
    await a.evaluate(() => { const s = FP.settings.get(); s.taches = s.taches.filter((t) => t.id !== 't0'); FP.settings.save(s); }); await attendu(etat, ['t1 todo', 't2 fait']);
  });
  test('un document joint par chacun à la même amende : les deux restent', async ({ browser, baseURL }) => {
    const { base, a, b } = await deuxAppareils(browser, baseURL, '/pages/amendes.html?amende=A-1', { amendes: [{ id: 'A-1', societe: 'SOC-A', prenom: 'Bob', date: '2026-12-01', montant: 45, statut: 'à payer', numeroAvis: '0000000001', motif: 'Stationnement', pieces: [] }] });
    const joindre = async (p, nom) => {
      await p.locator('#drawer.open').waitFor();
      await p.setInputFiles('#piece-file', { name: nom + '.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 ' + nom) });
      const champ = p.locator('.fp-dlg-backdrop input').last(); await champ.waitFor(); await champ.fill(nom); await champ.press('Enter');
    };
    const noms = () => (base.table('amendes')[0].pieces || []).map((x) => x.label);
    await joindre(a, 'courrier'); await attendu(noms, ['courrier']);
    await joindre(b, 'recepisse'); await attendu(noms, ['courrier', 'recepisse']);
  });
  test('fiche affichée puis liste changée ailleurs : c\'est bien la ligne cliquée qui part', async ({ page, context }) => {
    const cg = (id, d) => ({ id, societe: 'SOC-A', cond_key: 'bob-essai', debut: d, fin: d, motif: '', deleted_at: null });
    const base = await installerFausseBase(context, { profil: compte('SOC-A'), tables: { conducteurs: [BOB('SOC-A')], driver_absences: [cg(1, '2027-02-10'), cg(2, '2027-03-10')] } });
    await ouvrir(page, '/pages/conducteurs.html'); await page.getByText('Bob').first().click(); await expect(page.locator('#drawer-body [data-conge-del]')).toHaveCount(2);
    const autre = await context.newPage(); await ouvrir(autre, '/pages/aide.html');                 // autre onglet : la copie locale est commune
    await autre.evaluate(() => FP.addConge('bob-essai', { debut: '2027-01-05', fin: '2027-01-05' })); await attendu(() => base.table('driver_absences').length, 3);
    await page.bringToFront(); await page.locator('#drawer-body [data-conge-del]').nth(1).click();   // 2e ligne affichée = 10 mars
    await attendu(() => base.table('driver_absences').map((l) => l.debut).sort(), ['2027-01-05', '2027-02-10']);
  });
});

test.describe('« Annuler » ne défait que l\'action voulue', () => {
  const reglages = [{ id: 'SOC-A', data: { societe: { nom: 'SOC-A' }, loueurs: [{ id: 'l1', nom: 'Loueur 1' }] } }];
  test('une note et une période ajoutées après restent ; « Rétablir » remet l\'action', async ({ page, context }) => {
    const base = await installerFausseBase(context, { profil: compte('SOC-A'), tables: { vehicules: [V('V-1', 'SOC-A')], app_settings: reglages } });
    await ouvrir(page, '/pages/vehicules.html?veh=V-1'); await page.locator('.drawer.open').waitFor();
    const km = () => base.table('vehicules')[0].km;
    await page.evaluate(() => { FP.history.commit(); const v = FP_DATA.vehicules[0]; v.km = 2000; FP.persist.update('vehicules', 'V-1', { km: 2000 }); }); await attendu(km, 2000);
    await page.locator('#veh-note-input').fill('pare-brise à changer'); await page.locator('#veh-note-add').click();
    await page.evaluate(() => FP.affectations.addEntry('V-1', 'Alice', '2026-03-01', '2026-04-01', null, null, { debutManuel: true }));
    const saisies = () => [base.table('vehicle_assignments').length, ((base.reglages('SOC-A').vehNotes || {})['V-1'] || []).length]; await attendu(saisies, [1, 1]);
    await page.evaluate(() => FP.history.undo()); await attendu(km, 1000); expect(saisies()).toEqual([1, 1]);
    await page.evaluate(() => FP.history.redo()); await attendu(km, 2000); expect(saisies()).toEqual([1, 1]);
  });
  test('deux onglets : ce qui a été saisi dans l\'autre reste', async ({ context }) => {
    const base = await installerFausseBase(context, { profil: compte('SOC-A', 'admin'), tables: { conducteurs: [BOB('SOC-A')], app_settings: reglages } });
    const un = await context.newPage(), deux = await context.newPage(); await Promise.all([ouvrir(un, '/pages/aide.html'), ouvrir(deux, '/pages/aide.html')]);
    const etat = () => [base.reglages('SOC-A').platformColor || '', base.reglages('SOC-A').loueurs.length, base.table('driver_absences').length, base.table('lease_contracts').length];
    await un.evaluate(() => { FP.history.commit(); FP.settings.save({ platformColor: '#123456' }); }); await attendu(() => etat()[0], '#123456');
    await deux.evaluate(() => { const s = FP.settings.get(); s.loueurs = s.loueurs.concat({ id: 'l2', nom: 'Loueur 2' }); FP.settings.save(s); FP.addConge('bob-essai', { debut: '2027-01-01', fin: '2027-01-05' }); const t = FP.settings.get(); t.localeaseContrats = [{ id: 'k1', immat: 'ZZ-901-ZZ' }]; FP.contratsLLD.sauver(t); });
    await attendu(etat, ['#123456', 2, 1, 1]);
    await un.evaluate(() => FP.history.undo()); await attendu(etat, ['', 2, 1, 1]);
  });
  test('valeur modifiée depuis par un autre écran : gardée, et c\'est dit', async ({ page, context }) => {
    const base = await installerFausseBase(context, { profil: compte('SOC-A'), tables: { vehicules: [V('V-1', 'SOC-A')] } });
    await ouvrir(page, '/pages/aide.html');
    const poser = (km, photo) => page.evaluate(([k, p]) => { if (p) FP.history.commit(); FP_DATA.vehicules[0].km = k; return FP.persist.update('vehicules', 'V-1', { km: k }); }, [km, photo]);
    await poser(2000, true); await page.keyboard.press('Shift'); await poser(3000, false);
    await page.evaluate(() => FP.history.undo()); await expect(page.getByText('modifiée depuis')).toBeVisible(); expect(base.table('vehicules')[0].km).toBe(3000);
  });
  test('congés et périodes changés par l\'action : remis aussi dans leurs tables', async ({ page, context }) => {
    const base = await installerFausseBase(context, { profil: compte('SOC-A'), tables: { conducteurs: [BOB('SOC-A')], vehicules: [V('V-1', 'SOC-A')] } });
    await ouvrir(page, '/pages/aide.html');
    const n = () => [base.table('driver_absences').length, base.table('vehicle_assignments').length];
    await page.evaluate(() => { FP.history.commit(); FP.addConge('bob-essai', { debut: '2027-01-01', fin: '2027-01-05' }); FP.affectations.addEntry('V-1', 'Bob', '2026-01-01', null, null, null, {}); }); await attendu(n, [1, 1]);
    await page.evaluate(() => FP.history.undo()); await attendu(n, [0, 0]);
    await page.evaluate(() => FP.history.redo()); await attendu(n, [1, 1]);
  });
});

test.describe('Base capricieuse', () => {
  test('ligne enregistrée avant les identifiants par société : mise à jour, jamais doublée', async ({ page, context }) => {
    const base = await installerFausseBase(context, { profil: compte('SOC-A'), tables: { factures: [{ id: 'TF-F1', numeroFacture: 'F1', type: 'carburant', montant_ttc: 50, date: '2026-12-01', societe: 'SOC-A' }] } });
    await ouvrir(page, '/pages/aide.html');
    await page.evaluate(() => FP.persist.upsert('factures', { id: 'TF-F1', numeroFacture: 'F1', type: 'carburant', montantTTC: 60, date: '2026-12-01' }));
    expect(base.table('factures').map((l) => [l.id, l.montant_ttc])).toEqual([['TF-F1', 60]]);
    await page.evaluate(() => FP.persist.upsert('factures', { id: 'TF-F2', numeroFacture: 'F2', type: 'carburant', montantTTC: 10, date: '2026-12-02' }));
    expect(base.table('factures').map((l) => l.id)).toEqual(['TF-F1', 'TF-F2@SOC-A']);
  });
  test('modification refusée puis corrigée : l\'ancienne valeur ne revient jamais', async ({ page, context }) => {
    const base = await installerFausseBase(context, { profil: compte('SOC-A'), tables: { vehicules: [V('V-1', 'SOC-A')] } });
    await ouvrir(page, '/pages/aide.html');
    const poser = (km) => page.evaluate((k) => FP.persist.update('vehicules', 'V-1', { km: k }), km), p = base.comptes['uid-test'];
    base.comptes['uid-test'] = { ...p, societe: 'AUTRE' }; expect(await poser(1111)).toBe(false);
    base.comptes['uid-test'] = p; expect(await poser(2222)).toBe(true);
    await page.reload(); await prete(page); expect(await page.evaluate(() => [FP_DATA.vehicules[0].km, FP.persist.pendingCount()])).toEqual([2222, 0]);
    await page.evaluate(() => FP.persist.flush({ force: true })); expect(base.table('vehicules')[0].km).toBe(2222);
  });
  for (const t of ['conducteurs', 'interventions']) test('navigateur neuf, liste « ' + t + ' » illisible : la page s\'ouvre, sans tourner en rond', async ({ page, context }) => {
    await installerFausseBase(context, { profil: compte('SOC-A'), froid: true, tables: { vehicules: [V('V-1', 'SOC-A')], [t]: null } });
    const vues = []; page.on('framenavigated', (f) => vues.push(new URL(f.url()).pathname));
    await page.goto('/pages/vehicules.html'); await page.waitForTimeout(3000);
    expect(vues.length).toBeLessThan(5); expect(new URL(page.url()).pathname).toBe('/pages/vehicules.html');
  });
  test('une liste échoue une fois à l\'ouverture : relue toute seule', async ({ page, context }) => {
    await installerFausseBase(context, { profil: compte('SOC-A'), tables: { vehicules: [V('V-1', 'SOC-A')] } });
    let ratees = 0; await context.route('**/__fausse-base', async (r) => { const d = r.request().postDataJSON(); if (d.q && d.q.table === 'factures' && !ratees++) return r.abort(); return r.fallback(); });
    await page.goto('/pages/aide.html'); await prete(page); expect(await page.evaluate(() => FP.baseLue())).toBe(false);
    await expect.poll(() => page.evaluate(() => FP.baseLue()), { timeout: 12000 }).toBe(true);
  });
  test('restaurer une ancienne version garde ce qui a été ajouté depuis', async ({ page, context }) => {
    const base = await installerFausseBase(context, { profil: compte('SOC-A', 'admin'), tables: { conducteurs: [BOB('SOC-A')], app_settings: [{ id: 'SOC-A', data: { societe: { nom: 'SOC-A' }, loueurs: [{ id: 'l1', nom: 'Loueur 1' }], vehNotes: { 'V-1': [{ ts: '1', text: 'note 1' }] }, amendeMontantPaye: { 'A-1': 45 } } }] } });
    await ouvrir(page, '/pages/aide.html'); const version = JSON.parse(JSON.stringify(base.reglages('SOC-A')));
    await page.evaluate(() => { const s = FP.settings.get(); s.loueurs = s.loueurs.concat({ id: 'l2', nom: 'Loueur 2' }); s.vehNotes['V-1'] = s.vehNotes['V-1'].concat({ ts: '2', text: 'note 2' }); s.amendeMontantPaye = { ...s.amendeMontantPaye, 'A-1': 99, 'A-2': 90 }; FP.settings.save(s); });
    await attendu(() => base.reglages('SOC-A').loueurs.length, 2);
    await page.evaluate((v) => { FP.restaurerReglages(v); }, version); await attendu(() => base.reglages('SOC-A').amendeMontantPaye['A-1'], 45);
    const r = base.reglages('SOC-A'); expect([r.loueurs.length, r.vehNotes['V-1'].length, r.amendeMontantPaye['A-2']]).toEqual([2, 2, 90]);
  });
});
