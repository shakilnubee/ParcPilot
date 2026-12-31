// ISOLATION ENTRE SOCIÉTÉS — le test qui bloque la mise en ligne si une société voit, garde ou reçoit quelque chose d'une autre.
// Deux sociétés dans la même (fausse) base : « PXP », pleine, dont TOUT porte une marque reconnaissable, et SOC-B, petite.
// 1) CHAQUE page de l'application, y compris les futures (liste lue dans le projet), ouverte dans SOC-B sur un navigateur
//    qui contient déjà les données de PXP : par le CEO, puis par un compte client qui prend la suite d'un compte PXP.
// 2) Les situations où une société en contaminait une autre (12/2026) : deux onglets, changement pendant un
//    enregistrement, fichier lent à arriver, base muette, deux appareils, mêmes numéros dans deux sociétés, import en cours.
// Les droits de la VRAIE base sont prouvés à part, sur le staging : tests/securite/isolation-societes.mjs.
import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';
import { flotteFictive } from './fixtures/flotte-fictive.js';

// ---------- jeu d'essai ----------
const PLEINE = 'PXP', B = 'SOC-B', M = 'DE-PXP';
const element = (collection, cle, valeur, i) => ({ id: collection + i, societe: PLEINE, collection, cle, valeur, ordre: i, deleted_at: null });
const REGLAGES = {
  [PLEINE]: { revisionFix1: true, revisionKmRefInit: true, societe: { nom: PLEINE, siret: '111 ' + M }, profil: { mailExpediteur: 'envoi@de-pxp.test', logoUrl: '' }, loueurs: [{ id: 'l1', nom: 'LOUEUR ' + M }, { id: 'l2', nom: 'LOUEUR 2 ' + M }],
    contratsCadre: [{ id: 'c1', nom: 'CADRE ' + M }], archiveDocs: [{ id: 'd1', nom: 'ARCHIVE ' + M }], groupes: { siege: { label: 'SIÈGE ' + M, color: '#112233' } }, prestatairesPerso: [{ id: 'p_x', nom: 'CARTE ' + M, type: 'carburant', statut: 'actif' }],
    prestataireCarte: 'CARTE 1 ' + M, prestataireBadge: 'BADGE ' + M, condCarteTotal: { 'alpha-test01': '9999' + M }, proprietaires: [{ id: 'e1', nom: 'ENTITÉ ' + M }], budget: { 2026: 123456 }, ignores: { x1: 1, x2: 1 } },
  [B]: { societe: { nom: B } },
};
const TABLES = () => {
  const A = flotteFictive(PLEINE), v = (o) => ({ km: 1000, statut: 'actif', groupes: ['non-classe'], societe: B, ...o });
  return {
    vehicules: [...A.vehicules, v({ id: 'VB-1', immat: 'ZZ-901-ZZ', marque: 'Fiat', modele: 'Panda', chauffeur: 'Bob ESSAI' }), v({ id: 'VB-2', immat: 'ZZ-902-ZZ', marque: 'Fiat', modele: 'Tipo' })],
    conducteurs: [...A.conducteurs, { key: 'bob-essai@SOC-B', name: 'Bob', prenom: 'Bob', nom: 'ESSAI', manuel: true, societe: B }],
    amendes: [...A.amendes, { id: 'AB-1', date: '2026-11-02', annee: '2026', prenom: 'Bob', vehiculeImmat: 'ZZ-901-ZZ', numeroAvis: '8000000001', motif: 'Stationnement', montant: 35, statut: 'à payer', societe: B }],
    factures: [...A.factures, { id: 'FB-1@SOC-B', date: '2026-11-03', vehiculeImmat: 'ZZ-901-ZZ', fournisseur: 'Garage de B', numeroFacture: 'B-0001', description: 'Vidange', type: 'entretien', montantHT: 100, montantTVA: 20, montantTTC: 120, societe: B }],
    interventions: [], app_settings: Object.entries(REGLAGES).map(([id, data]) => ({ id, data })),
    settings_items: [element('assureurs', 'a1', { id: 'a1', nom: 'ASSUREUR ' + M }, 0), element('assureurs', 'a2', { id: 'a2', nom: 'ASSUREUR 2 ' + M }, 1), element('taches', 't1', { id: 't1', titre: 'TÂCHE ' + M, statut: 'todo' }, 0), element('taches', 't2', { id: 't2', titre: 'TÂCHE 2 ' + M, statut: 'todo' }, 1),
      element('rappelsPerso', 'r1', { id: 'r1', titre: 'RAPPEL ' + M, freq: 'mensuel', actif: true }, 0), element('assurancePrimes', 'ZA101FA', { ttc: 999, doc: M }, 0), element('sinistreGroupes', 's1', { id: 's1', nom: 'SINISTRE ' + M }, 0)],
    driver_absences: [{ id: 1, societe: PLEINE, cond_key: 'alpha-test01', debut: '2026-12-01', fin: '2027-01-15', note: M, deleted_at: null }],
    vehicle_assignments: [{ id: 1, societe: PLEINE, veh_id: 'V-001', ordre: 0, conducteur: 'CONDUCTEUR ' + M, debut: '2026-01-01', fin: null, extra: {}, deleted_at: null }],
    lease_contracts: [{ id: 1, societe: PLEINE, contrat_id: 'k1', ordre: 0, contrat: { id: 'k1', immat: 'ZA-101-FA', loueur: 'LOUEUR ' + M, loyerTTC: 400 }, deleted_at: null }],
    documents: [{ id: 'doc-1', societe: PLEINE, vehicule_immat: 'ZA-101-FA', type: 'assurance', nom: 'DOCUMENT ' + M, url: 'societes/pxp/x.pdf' }],
    emprunts: [{ id: 'e-1', societe: PLEINE, vehicule_immat: 'ZA-101-FA', emprunteur: 'EMPRUNTEUR ' + M, date_debut: '2026-12-01' }],
    total_conso_tx: [{ id: 'CTX-1', societe: PLEINE, facnum: 'FA-TEST-00003', carte: '9999' + M, conducteur: 'CONDUCTEUR ' + M, date_tx: '2026-11-10', montant_ttc: 50, categorie: 'carburant', produit: 'SP98' }],
    total_conso: [{ id: 'TC-1', societe: PLEINE, conducteur: 'CONDUCTEUR ' + M, mois: '2026-11', montant_ttc: 50 }], ulys_conso: [{ id: 'UC-1', societe: PLEINE, conducteur: 'CONDUCTEUR ' + M, mois: '2026-11', ttc: 20 }],
    declarations_conducteur: [{ id: 'dc-1', societe: PLEINE, type: 'sinistre', plaque: 'ZA101FA', nom: 'DÉCLARANT ' + M, statut: 'nouveau', created_at: '2026-12-20T08:00:00Z', photos: [] }],
    gmail_a_verifier: [{ id: 'av-1', societe: PLEINE, objet: 'MAIL ' + M, statut: 'a_verifier', cree_le: '2026-12-20T08:00:00Z', pieces: [] }], km_requests: [{ id: 'km-1', societe: PLEINE, vehicule_id: 'V-001', immat: 'ZA-101-FA', km_recu: 12, used_at: '2026-12-20T08:00:00Z', created_at: '2026-12-19T08:00:00Z', email: 'x@de-pxp.test' }],
    controle_findings: [{ societe: PLEINE, findings: [{ id: 'f1', titre: 'TROUVAILLE ' + M }], updated_at: '2026-12-20T08:00:00Z' }], edl_signatures: [{ token: 'tk', societe: PLEINE, vehicule_immat: 'ZA-101-FA', conducteur: 'SIGNATAIRE ' + M, statut: 'en_attente', created_at: '2026-12-20T08:00:00Z' }],
  };
};
// Ce que PXP a laissé dans le navigateur : ses copies actuelles, et d'anciennes clés de versions précédentes.
const RESTES = () => {
  const T = TABLES(), listes = Object.fromEntries(['vehicules', 'amendes', 'factures', 'conducteurs', 'interventions'].map((t) => [t, T[t].filter((l) => l.societe === PLEINE)])), regl = { ...REGLAGES[PLEINE], taches: [{ id: 't1', titre: 'TÂCHE ' + M }], assureurs: [{ id: 'a1', nom: 'ASSUREUR ' + M }] };
  return { ['fp_data_cache_v4_' + PLEINE]: listes, ['auto_flotte_settings_' + PLEINE]: regl, auto_flotte_settings: regl, auto_flotte_settings_global: regl, ['fp_docs_cache_v1_' + PLEINE]: [{ nom: 'DOCUMENT ' + M }], ['fp_ctrl_findings_' + PLEINE]: [{ titre: M }], fp_societes_list: [PLEINE], fp_table_vehicules: { note: M }, fp_notes_perso: 'NOTE ' + M };
};
// Marques de PXP : son nom, ses plaques (Z.-000-F., collées ou non), ses conducteurs, ses factures.
const TRACES = /DE-PXP|de-pxp|\bZ[A-Z]-?\d{3}-?F[A-Z]\b|TEST\d\d\b|FA-TEST-\d+/;

// ---------- outils ----------
const PAGES = ['', 'pages/'].flatMap((d) => readdirSync('./' + d).filter((f) => f.endsWith('.html')).map((f) => d + f)).filter((f) => f !== 'chargement.html' && readFileSync(f, 'utf8').includes('/* pp-depart '));
const prete = async (page) => { await page.waitForFunction(() => window.FP && FP.depart, null, { timeout: 15000 }); };
/** Tout ce que la page montre ou contient : texte, champs, infobulles — sans le code des scripts.
 *  [data-pxp] = lignes du guide propres à PXP, invisibles ailleurs (vérifié ici) ; elles restent à sortir du code public. */
const contenu = (page) => page.evaluate(() => {
  if ([...document.querySelectorAll('[data-pxp]')].some((e) => e.getClientRects().length)) return 'DE-PXP : un passage réservé à PXP est visible';
  const sans = document.body.cloneNode(true); sans.querySelectorAll('script, style, noscript, [data-pxp]').forEach((e) => e.remove());
  return document.title + ' ' + sans.innerHTML + ' ' + [...document.querySelectorAll('input, textarea, select')].map((e) => e.value).join(' ');
});
const memoire = (page) => page.evaluate(() => ({ donnees: JSON.stringify(FP_DATA), reglages: JSON.stringify(FP.settings.get()), navigateur: JSON.stringify({ ...localStorage, ...sessionStorage }) }));
const trace = (texte) => { const m = texte.match(TRACES); return m ? '…' + texte.slice(Math.max(0, m.index - 60), m.index + 40) + '…' : ''; };
/** Rien n'a été écrit chez PXP, rien n'a été refusé par la base, et les lectures d'une page de SOC-B nomment SOC-B. */
function verifierBase(base, avant, { lectures = true } = {}) {
  expect(base.table('app_settings').filter((l) => l.id !== B), 'réglages des autres sociétés inchangés').toEqual(avant.filter((l) => l.id !== B));
  const J = base.journal();
  expect(J.filter((e) => e.refuse), 'écriture refusée par la base').toEqual([]);
  expect(J.filter((e) => /ecriture|suppression|fonction/.test(e.op) && e.cible && e.cible !== B).map((e) => e.op + ' ' + (e.table || e.nom) + ' → ' + e.cible), 'écriture chez une autre société').toEqual([]);
  expect(J.flatMap((e) => (e.op === 'fichier' && e.chemins) || []).filter((c) => !c.startsWith('societes/' + B.toLowerCase() + '/')), 'fichier déposé hors du dossier de la société').toEqual([]);
  expect(J.filter((e) => e.op === 'serveur' && (e.corps || {}).societe && e.corps.societe !== B).map((e) => e.nom + ' → ' + e.corps.societe), 'fonction du serveur appelée pour une autre société').toEqual([]);
  if (!lectures) return;
  // Seule lecture sans société permise : la liste des sociétés du CEO (leurs noms, jamais leurs réglages).
  const permise = (e) => /^(profiles|cron_runs|support_messages|support_tickets|prospects|jis_\w+|messages)$/.test(e.table) || (e.table === 'app_settings' && /^id,identite:data->societe,archivee:data->archivee,supprimees:data->societesDeleted$/.test(e.colonnes || ''));
  expect([...new Set(J.filter((e) => e.op === 'lecture' && e.cible !== B && !permise(e)).map((e) => e.table + ' → ' + e.cible))], 'lecture sans société, ou d\'une autre').toEqual([]);
}

// ---------- 1) toutes les pages ----------
test('la liste des pages est complète', () => { expect(PAGES.length).toBeGreaterThan(24); expect(PAGES).toContain('dashboard.html'); });
const RESERVEES_CEO = ['mes-societes.html', 'pages/facturation.html'];   // elles nomment toutes les sociétés : c'est leur rôle

for (const url of PAGES) {
  if (url !== 'mes-societes.html') test(`CEO dans SOC-B, après avoir travaillé dans PXP : ${url}`, async ({ page, context }) => {
    const base = await installerFausseBase(context, { active: B, tables: TABLES(), local: RESTES() }), avant = base.table('app_settings'), erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await page.goto('/' + url); await prete(page); await page.waitForTimeout(700);
    if (!RESERVEES_CEO.includes(url)) {
      expect(await page.evaluate(() => window.__fpSoc)).toBe(B);
      expect(trace(await contenu(page)), 'affiché').toBe('');
      const m = await memoire(page); expect(trace(m.donnees), 'en mémoire').toBe(''); expect(trace(m.reglages), 'dans les réglages').toBe('');
    }
    expect(erreurs).toEqual([]);
    verifierBase(base, avant, { lectures: !RESERVEES_CEO.includes(url) });
  });

  test(`compte client de SOC-B, sur le navigateur d'un ancien compte PXP : ${url}`, async ({ page, context }) => {
    const base = await installerFausseBase(context, { profil: compte(B, 'admin'), tables: TABLES(), local: { ...RESTES(), fp_cache_uid: 'ancien-compte', fp_last_uid: 'ancien-compte', fp_societe: PLEINE } }), avant = base.table('app_settings'), erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await page.goto('/' + url); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); await page.waitForTimeout(700);
    expect(await page.evaluate(() => window.__fpSoc)).toBe(B);
    expect(trace(await contenu(page)), 'affiché').toBe('');
    expect((await contenu(page)).match(/.{0,50}\bPXP\b.{0,30}/) || '', 'le nom d\'une autre société').toBe('');
    const m = await memoire(page); expect(trace(m.donnees), 'en mémoire').toBe(''); expect(trace(m.reglages), 'dans les réglages').toBe(''); expect(trace(m.navigateur), 'gardé par le navigateur').toBe('');
    expect(erreurs).toEqual([]);
    verifierBase(base, avant);
  });
}

// ---------- 2) les situations qui contaminaient ----------
const deuxSocietes = (o = {}) => ({ tables: TABLES(), ...o });
const reglerCouleur = (page, c) => page.evaluate((coul) => { const s = FP.settings.get(); s.platformColor = coul; return FP.settings.save(s); }, c);   // un réglage anodin
/** SOC-B n'a rien reçu de PXP : ni réglage, ni élément. (Ses pages rangent d'elles-mêmes SES données : rappels de départ, affectations…) */
const rienChezB = (base) => { expect(base.reglages(B).societe).toEqual({ nom: B }); expect(trace(JSON.stringify([base.reglages(B), ...['settings_items', 'driver_absences', 'vehicle_assignments', 'lease_contracts', 'lease_overrides', 'conducteurs', 'vehicules'].map((t) => base.table(t).filter((l) => l.societe === B))]))).toBe(''); };
// Reprises « une seule fois » que la page fait sur SES données 1 à 2 s après l'ouverture : elles laissent ces marques.
const REPRISES = ['revisionFix1', 'revisionKmRefInit', 'revisionKmRef'];
const chezB = (base, sauf = {}) => { const d = { ...base.reglages(B) }; REPRISES.forEach((k) => { delete d[k]; }); Object.keys(sauf).forEach((k) => { expect(d[k]).toEqual(sauf[k]); delete d[k]; }); expect(d, 'SOC-B ne contient que ses propres réglages').toEqual(REGLAGES[B]); };
const intacte = (base, avant) => ['vehicules', 'conducteurs', 'amendes', 'factures', 'settings_items', 'driver_absences', 'vehicle_assignments', 'lease_contracts'].forEach((t) => expect(base.table(t).filter((l) => l.societe === PLEINE), t + ' de PXP inchangés').toEqual(avant[t]));
const photo = (base) => Object.fromEntries(['vehicules', 'conducteurs', 'amendes', 'factures', 'settings_items', 'driver_absences', 'vehicle_assignments', 'lease_contracts'].map((t) => [t, base.table(t).filter((l) => l.societe === PLEINE)]));

test('deux onglets : chacun enregistre dans SA société', async ({ context }) => {
  const base = await installerFausseBase(context, deuxSocietes({ active: PLEINE })), avant = photo(base);
  const un = await context.newPage(); await un.goto('/pages/aide.html'); await prete(un);
  const deux = await context.newPage(); await deux.goto('/pages/aide.html'); await prete(deux);
  await deux.evaluate((b) => { FP.setActiveSociete(b); location.reload(); }, B); await deux.waitForFunction((b) => window.__fpSoc === b && window.FP && FP.depart && !window.__fpChargement, B);
  expect(await un.evaluate(() => [window.__fpSoc, FP.activeSociete()]), 'le 1er onglet garde sa société').toEqual([PLEINE, PLEINE]);
  await reglerCouleur(un, '#111111'); await reglerCouleur(deux, '#222222');
  await expect.poll(() => (base.reglages(B) || {}).platformColor).toBe('#222222');
  await expect.poll(() => base.reglages(PLEINE).platformColor).toBe('#111111');
  chezB(base, { platformColor: '#222222' }); intacte(base, avant);
});

test('changer de société entre la lecture des réglages et l\'enregistrement : rien ne passe chez l\'autre', async ({ page, context }) => {
  const base = await installerFausseBase(context, deuxSocietes({ active: PLEINE })), avant = photo(base);
  await page.goto('/pages/parametres.html'); await prete(page);
  await page.evaluate((b) => { const s = FP.settings.get(), copie = JSON.parse(JSON.stringify(s)); FP.setActiveSociete(b); s.platformColor = '#333333'; FP.settings.save(s); copie.platformColor = '#333333'; copie.essai = 1; FP.settings.save(copie); location.href = 'aide.html'; }, B);
  await page.waitForFunction((b) => window.__fpSoc === b && window.FP && FP.depart && !window.__fpChargement, B); await page.waitForTimeout(900);
  await reglerCouleur(page, '#444444');
  await expect.poll(() => base.reglages(B).platformColor).toBe('#444444');
  chezB(base, { platformColor: '#444444' }); intacte(base, avant);
  // l'envoi a pu être coupé par le changement de page : il attend dans la file de PXP et part à sa réouverture
  await page.evaluate((a) => { FP.setActiveSociete(a); location.reload(); }, PLEINE); await expect.poll(() => base.reglages(PLEINE).platformColor).toBe('#333333');
});

for (const url of ['/dashboard.html', '/pages/notifications.html', '/pages/taches.html', '/pages/vehicules.html', '/pages/conducteurs.html', '/pages/parametres.html', '/pages/contrats.html', '/pages/controle.html']) {
  test(`premier passage dans SOC-B avec un fichier commun lent à arriver (juste après une mise en ligne) : ${url}`, async ({ page, context }) => {
    const base = await installerFausseBase(context, deuxSocietes({ active: B, froid: true, local: RESTES(), retards: { 'app.min.js': 1200 } })), avant = photo(base);
    await page.goto(url); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 }); await page.waitForTimeout(500);
    await reglerCouleur(page, '#555555'); await expect.poll(() => base.reglages(B).platformColor).toBe('#555555');
    rienChezB(base); intacte(base, avant);
  });
}

test('mémoire de SOC-B déjà contaminée par une ancienne version : elle est remplacée, et rien ne repart vers la base', async ({ page, context }) => {
  const sale = { ...REGLAGES[PLEINE], societe: { nom: B }, taches: [{ id: 't1', titre: 'TÂCHE ' + M }] };
  const base = await installerFausseBase(context, deuxSocietes({ active: B, local: { ['auto_flotte_settings_' + B]: sale } })), avant = photo(base);
  await page.goto('/pages/parametres.html'); await prete(page);
  await expect.poll(async () => trace((await memoire(page)).reglages)).toBe('');
  await reglerCouleur(page, '#666666'); await expect.poll(() => base.reglages(B).platformColor).toBe('#666666');
  rienChezB(base); intacte(base, avant); expect(base.table('settings_items').filter((l) => l.societe === B)).toEqual([]);
});

test('listes de SOC-B déjà mélangées par une ancienne version, base muette : les lignes de PXP ne s\'affichent pas', async ({ page, context }) => {
  const T = TABLES(), listes = Object.fromEntries(['vehicules', 'amendes', 'factures', 'conducteurs', 'interventions'].map((t) => [t, T[t]]));   // les deux sociétés ensemble
  await installerFausseBase(context, deuxSocietes({ active: B, panne: true, local: { ['fp_data_cache_v4_' + B]: listes } }));
  await page.goto('/pages/vehicules.html'); await page.waitForFunction(() => window.FP && window.FP_DATA && document.readyState === 'complete'); await page.waitForTimeout(700);
  expect(await page.evaluate(() => FP_DATA.vehicules.map((v) => v.immat).sort())).toEqual(['ZZ-901-ZZ', 'ZZ-902-ZZ']); expect(trace(await contenu(page))).toBe('');
});

test('un autre compte se connecte dans un autre onglet : la page ouverte n\'enregistre plus et le dit', async ({ context }) => {
  const base = await installerFausseBase(context, deuxSocietes({ profil: compte(PLEINE), utilisateur: { id: 'uid-a', email: 'a@exemple.test' } }));
  base.comptes['uid-b'] = { email: 'b@exemple.test', ...compte(B) };
  const un = await context.newPage(); await un.goto('/pages/vehicules.html'); await prete(un); await un.waitForTimeout(2500); expect(trace(await contenu(un))).not.toBe('');
  const avant = photo(base), reglagesAvant = base.reglages(PLEINE);                       // (la page de PXP a fini ses propres rangements)
  const deux = await context.newPage(); await deux.goto('/pages/aide.html'); await prete(deux);
  await deux.evaluate(async () => { await FP.supabase.auth.signInWithPassword({ email: 'b@exemple.test', password: 'x' }); location.href = '../dashboard.html'; });
  await deux.waitForFunction((b) => window.__fpSoc === b && window.FP && FP.depart && !window.__fpChargement, B); await deux.waitForTimeout(500);
  expect(trace(await contenu(deux)), 'B ne voit rien de PXP').toBe(''); expect(trace((await memoire(deux)).navigateur), 'le navigateur ne garde rien de PXP').toBe('');
  await expect(un.getByText('Un autre compte s\'est connecté dans un autre onglet.')).toBeVisible();
  await reglerCouleur(un, '#777777').catch(() => {}); await un.waitForTimeout(600);
  expect(base.reglages(PLEINE)).toEqual(reglagesAvant); chezB(base); intacte(base, avant);
  expect(base.journal().filter((e) => e.refuse)).toEqual([]);
});

test('base coupée : le véhicule saisi reste visible à la page suivante, puis part dans SA société — même si on a changé entre-temps', async ({ page, context }) => {
  const base = await installerFausseBase(context, deuxSocietes({ active: B })), avant = photo(base);
  await page.goto('/pages/vehicules.html'); await prete(page); base.panne(true);
  await page.evaluate(() => { const v = { id: 'VB-3', immat: 'ZZ-903-ZZ', marque: 'Fiat', modele: '500', groupes: ['non-classe'] }; FP_DATA.vehicules.push(v); FP.refreshDataCache(); FP.persist.insert('vehicules', v); });
  await page.waitForTimeout(400); await page.goto('/pages/vehicules.html'); await page.waitForFunction(() => window.FP && window.FP_DATA && FP_DATA.vehicules.length > 0);
  expect(await page.evaluate(() => FP_DATA.vehicules.map((v) => v.immat).sort())).toEqual(['ZZ-901-ZZ', 'ZZ-902-ZZ', 'ZZ-903-ZZ']);
  // Le CEO passe dans PXP, la base revient : la saisie de SOC-B attend, PXP ne la reçoit pas.
  await page.evaluate((a) => FP.setActiveSociete(a), PLEINE); base.panne(false); await page.goto('/pages/aide.html'); await page.waitForFunction((a) => window.__fpSoc === a && window.FP && FP.depart && !window.__fpChargement, PLEINE); await page.waitForTimeout(900);
  expect(await page.evaluate(() => FP_DATA.vehicules.some((v) => v.immat === 'ZZ-903-ZZ'))).toBe(false); expect(base.table('vehicules').some((v) => v.immat === 'ZZ-903-ZZ')).toBe(false); intacte(base, avant);
  await page.evaluate((b) => FP.setActiveSociete(b), B); await page.goto('/pages/vehicules.html');
  await expect.poll(() => (base.table('vehicules').find((v) => v.immat === 'ZZ-903-ZZ') || {}).societe, { timeout: 15000 }).toBe(B); intacte(base, avant);
});

test('deux appareils : ce que l\'un ajoute n\'efface pas ce que l\'autre a ajouté', async ({ browser, baseURL }) => {
  const o = { baseURL, serviceWorkers: 'block' }, ici = await browser.newContext(o), la = await browser.newContext(o);
  const base = await installerFausseBase(ici, deuxSocietes({ profil: compte(B, 'admin') })), avant = photo(base); await installerFausseBase(la, { base, profil: compte(B, 'admin'), utilisateur: { id: 'uid-2', email: 'b2@exemple.test' } });
  const p1 = await ici.newPage(), p2 = await la.newPage(); await p1.goto('/pages/taches.html'); await prete(p1); await p2.goto('/pages/taches.html'); await p2.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 });
  const ajouter = (p, id) => p.evaluate((i) => { const s = FP.settings.get(); s.taches = (s.taches || []).concat({ id: i, titre: 'Tâche ' + i, statut: 'todo' }); s.loueurs = (s.loueurs || []).concat({ id: i, nom: 'Loueur ' + i }); return FP.settings.save(s); }, id);
  await ajouter(p1, 'un'); await p1.waitForTimeout(400); await ajouter(p2, 'deux');
  await expect.poll(() => base.table('settings_items').filter((l) => l.societe === B && l.collection === 'taches' && !/^arev-/.test(l.cle)).map((l) => l.cle).sort().join()).toBe('deux,un');
  await expect.poll(() => (base.reglages(B).loueurs || []).map((l) => l.id).sort().join()).toBe('deux,un');
  intacte(base, avant); await ici.close(); await la.close();
});

for (const [qui, o] of [['compte client', { profil: compte(B) }], ['CEO', { active: B }]]) test(`mêmes noms et mêmes numéros dans les deux sociétés : chacun reste chez soi (${qui})`, async ({ page, context }) => {
  const base = await installerFausseBase(context, deuxSocietes(o)), avant = photo(base);
  await page.goto('/pages/conducteurs.html'); await prete(page);
  const cree = await page.evaluate(async () => {
    const c = await FP.conducteurs.create({ prenom: 'Alpha', nom: 'TEST01', email: 'alpha@soc-b.test' });                       // homonyme exact d'un conducteur de PXP
    const f = { id: 'F-00001', numeroFacture: 'FA-TEST-00001', fournisseur: 'Garage Fictif', montantTTC: 12, date: '2026-12-01', type: 'entretien' };   // même identifiant qu'une facture de PXP
    const ok = await FP.persist.upsert('factures', f);
    return { cle: c && c.key, ok };
  });
  expect(cree.ok).toBe(true); expect(cree.cle).toBeTruthy(); await page.waitForTimeout(300); intacte(base, avant);
  expect(base.table('conducteurs').filter((c) => c.societe === B && c.nom === 'TEST01')).toHaveLength(1);
  expect(base.table('factures').filter((f) => f.societe === B && f.numero_facture === 'FA-TEST-00001')).toHaveLength(1);
  // relue par la page suivante, puis corrigée : c'est bien la ligne de SOC-B qui change
  await page.reload(); await prete(page); expect(await page.evaluate(() => FP_DATA.factures.filter((f) => f.numeroFacture === 'FA-TEST-00001').length)).toBe(1);
  await page.evaluate(() => { const f = FP_DATA.factures.find((x) => x.numeroFacture === 'FA-TEST-00001'); return FP.persist.update('factures', f.id, { montantTTC: 99 }); });
  await expect.poll(() => base.table('factures').find((f) => f.societe === B && f.numero_facture === 'FA-TEST-00001').montant_ttc).toBe(99); intacte(base, avant);
});

test('import lancé dans PXP, l\'autre onglet passe à SOC-B avant la fin : tout arrive dans PXP', async ({ context }) => {
  const base = await installerFausseBase(context, deuxSocietes({ active: PLEINE, delai: { vehicules: 350, '*': 15 } })), n = base.table('vehicules').length;
  const un = await context.newPage(); await un.goto('/pages/parametres.html'); await prete(un);
  await un.click('#settings-tabs .set-tab[data-sec="donnees"]'); await expect(un.locator('#imp-run-nom')).toHaveText('Importer dans ' + PLEINE);
  await un.fill('#imp-text', 'Immatriculation;Marque\nZZ-911-ZZ;Essai\nZZ-912-ZZ;Essai\nZZ-913-ZZ;Essai'); await un.click('#imp-analyze'); await un.click('#imp-run');
  const deux = await context.newPage(); await deux.goto('/pages/aide.html'); await deux.evaluate((b) => { FP.setActiveSociete(b); location.reload(); }, B);
  await expect.poll(() => base.table('vehicules').length, { timeout: 15000 }).toBe(n + 3);
  expect(base.table('vehicules').filter((v) => /^ZZ\W?91/.test(v.immat)).map((v) => v.societe)).toEqual([PLEINE, PLEINE, PLEINE]); chezB(base);
});

for (const [url, message] of [['/pages/vehicules.html?veh=V-001', 'Véhicule introuvable'], ['/pages/amendes.html?amende=A-0001', 'Amende introuvable'], ['/pages/factures.html?facture=F-00001', 'facture est introuvable']]) {
  test(`l'adresse d'un élément de PXP, ouverte par un compte de SOC-B, ne montre rien : ${url}`, async ({ page, context }) => {
    const base = await installerFausseBase(context, deuxSocietes({ profil: compte(B) })), avant = photo(base);
    await page.goto(url); await prete(page); await expect(page.getByText(message).first()).toBeVisible({ timeout: 10000 });
    expect(trace(await contenu(page))).toBe(''); intacte(base, avant);
  });
}
