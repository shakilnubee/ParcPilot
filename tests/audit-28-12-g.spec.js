// AUDIT DU 28/12 (points 15 à 18) : boutons flottants, chiffres du tableau de bord, taxe sans énergie, paramètres du gestionnaire.
// Données : 100 % inventées (plaques « Z… »).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { flotteFictive } from './fixtures/flotte-fictive.js';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

let erreurs;
test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); });
test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });
const prete = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 });
const debordement = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// ───────────── 15. Boutons flottants ─────────────
/** Boutons, liens et champs visibles dont le centre (ou plus de 15 %) est sous un bouton flottant. */
const recouverts = (page) => page.evaluate(() => {
  const F = ['fp-asst-fab', 'fp-fab', 'fp-totop'].map((id) => document.getElementById(id)).filter((f) => f && f.offsetWidth && getComputedStyle(f).opacity !== '0'), R = F.map((f) => f.getBoundingClientRect()), out = [];
  F.forEach((f, i) => F.forEach((g, j) => { const a = R[i], b = R[j]; if (i < j && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0) out.push(f.id + ' × ' + g.id); }));
  document.querySelectorAll('main a[href], main button, main input, main select, main [role="button"], main [data-nav-href]').forEach((el) => {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || r.width * r.height > 40000 || F.some((f) => f.contains(el))) return;
    const x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return;
    // vraiment à l'écran à l'un de ses points (sinon il est rogné par un tableau qui défile, ou derrière une autre surface)
    if (![[x, y], [r.left + 3, y], [r.right - 3, y]].some(([a, b]) => { const e = document.elementFromPoint(a, b); return e && (el.contains(e) || F.some((f) => f.contains(e))); })) return;
    R.forEach((f, i) => { const w = Math.min(r.right, f.right) - Math.max(r.left, f.left), h = Math.min(r.bottom, f.bottom) - Math.max(r.top, f.top);
      if (w > 0 && h > 0 && (w * h > 0.15 * r.width * r.height || (x > f.left && x < f.right && y > f.top && y < f.bottom))) out.push(F[i].id + ' sur « ' + (el.innerText || el.title || el.id || el.type || '').trim().slice(0, 30) + ' »'); });
  });
  return out;
});
const LISTES = ['vehicules', 'factures', 'conducteurs', 'amendes', 'notifications'];
for (const [ecran, viewport, pages] of [['ordinateur', { width: 1366, height: 768 }, LISTES], ['tablette', { width: 900, height: 1100 }, ['vehicules']], ['mobile', { width: 390, height: 844 }, LISTES]]) for (const p of pages) {
  test(`boutons flottants (${ecran}) : ${p} — aucun bouton recouvert, jusqu'à la dernière ligne`, async ({ page, context }) => {
    test.setTimeout(60000); await page.setViewportSize(viewport);
    await installerFausseBase(context, { active: 'PXP', tables: { ...flotteFictive('PXP'), app_settings: [{ id: 'PXP', data: { societe: { nom: 'PXP' } } }] } });
    await page.goto('/pages/' + p + '.html'); await prete(page); await page.waitForTimeout(900);
    const vues = p === 'vehicules' ? ['cards', 'table'] : [null];
    for (const vue of vues) {
      if (p === 'vehicules') { await page.evaluate(() => window.scrollTo(0, 0)); await page.click('#vv-' + vue); await page.waitForTimeout(500); }
      const total = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), pas = Math.max(170, total / 8), haut = [];
      for (let y = 0; y < total + pas; y += pas) {
        await page.evaluate((v) => window.scrollTo(0, v), Math.min(y, total)); await page.waitForTimeout(450);
        let r = await recouverts(page); for (let n = 0; r.length && n < 6; n++) { await page.waitForTimeout(400); r = await recouverts(page); }          // machine lente : on laisse le bouton finir de s'écarter
        haut.push(...r.map((t) => (vue || '') + ' à ' + Math.round(Math.min(y, total)) + ' px : ' + t));
      }
      expect(haut).toEqual([]);
    }
    const large = await debordement(page), sans = await page.evaluate(() => { const F = [...document.querySelectorAll('#fp-asst-fab, #fp-fab, #fp-totop')]; F.forEach((f) => { f.style.setProperty('visibility', 'hidden'); f.classList.remove('fp-ecarte'); }); const n = document.documentElement.scrollWidth - document.documentElement.clientWidth; F.forEach((f) => f.style.removeProperty('visibility')); return n; });
    expect(large, 'un bouton écarté n\'élargit jamais la page').toBeLessThanOrEqual(Math.max(0, sans)); await page.evaluate(() => window.dispatchEvent(new Event('resize'))); await page.waitForTimeout(450);
    await expect(page.locator('#fp-asst-fab')).toBeInViewport();                                   // écarté, jamais perdu
    if (ecran === 'mobile') { const b = await page.locator('#fp-asst-fab').boundingBox(); await page.mouse.click(Math.min(b.x + 6, viewport.width - 3), b.y + b.height / 2); }
    else { await page.locator('#fp-asst-fab').focus(); await page.keyboard.press('Enter'); }
    await expect(page.locator('#fp-asst-panel')).toBeVisible();
  });
}

// ───────────── 16. Tableau de bord ─────────────
const MOIS = new Date().toISOString().slice(0, 7);
const veh = (soc, i, o = {}) => ({ id: soc + '-V' + i, immat: 'ZZ-' + (100 + i) + '-Z' + soc.slice(-1), marque: 'Renault', modele: 'Clio', statut: 'actif', km: 1000 * i, carburant: 'Essence', valeurAchat: 10000, chauffeur: 'Alpha TEST0' + i, societe: soc, ...o });
const donnees = (soc, n) => ({ vehicules: Array.from({ length: n }, (_, i) => veh(soc, i + 1)), amendes: Array.from({ length: n }, (_, i) => ({ id: soc + '-A' + i, statut: 'à payer', montant: 45, date: MOIS + '-01', prenom: 'Alpha TEST01', immat: 'ZZ-101-Z' + soc.slice(-1), societe: soc })),
  factures: [{ id: soc + '-F', type: 'entretien', montantTTC: 100 * n, date: MOIS + '-01', fournisseur: 'Garage Fictif', numeroFacture: soc + '-1', vehiculeImmat: 'ZZ-101-Z' + soc.slice(-1), societe: soc }], conducteurs: [], interventions: [] });
const TUILES = ['kpi-vehicules', 'kpi-conducteurs', 'kpi-amendes', 'kpi-couts', 'kpi-alertes', 'kpi-suivi', 'kpi-km', 'kpi-valeur', 'kpi-entretien', 'kpi-sin-rembours'];
/** Note, dans chaque page ouverte, toutes les valeurs successives de chaque tuile (gardées dans l'onglet d'une page à l'autre). */
const espionner = (context) => context.addInitScript((ids) => {
  if (!/dashboard\.html$/.test(location.pathname)) return;
  const vu = {}; const lire = () => ids.forEach((id) => { const e = document.getElementById(id); if (!e) return; const t = e.textContent.replace(/\s/g, ' ').trim(); (vu[id] = vu[id] || []); if (vu[id].at(-1) !== t) vu[id].push(t); }); window.__vu = vu;
  new MutationObserver(lire).observe(document, { childList: true, subtree: true, characterData: true });
}, TUILES);
const valeurs = async (page) => { await prete(page); await expect(page.locator('#kpi-alertes')).toHaveText(/^\d+$/, { timeout: 15000 }); await expect(page.locator('#kpi-suivi')).toHaveText(/\d \/ \d/, { timeout: 15000 }); await page.waitForTimeout(1500);
  const vu = await page.evaluate(() => window.__vu); return Object.fromEntries(Object.entries(vu).map(([k, L]) => [k, L.filter((t) => t && !['—', '…'].includes(t))])); };
const uneSeule = (v) => { expect(Object.keys(v).sort()).toEqual([...TUILES].sort()); for (const [k, L] of Object.entries(v)) expect(L, k + ' : une seule valeur affichée, la bonne').toHaveLength(1); };

const QUI = [['CEO', { active: 'SOC-A' }], ['admin', { profil: compte('SOC-A', 'admin') }], ['gestionnaire', { profil: compte('SOC-A') }]];
for (const [nom, o] of QUI) for (const froid of [true, false]) test(`tableau de bord (${nom}, ${froid ? 'premier chargement à froid' : 'copie d’une ancienne visite'}) : chaque tuile n'affiche qu'une valeur, la vraie`, async ({ page, context }) => {
  await espionner(context); const d = donnees('SOC-A', 3);
  const base = await installerFausseBase(context, { ...o, froid, delai: 250, tables: froid ? d : donnees('SOC-A', 1) });
  if (!froid) for (const [t, L] of Object.entries((await installerFausseBase({ addInitScript() {}, route() {} }, { tables: d, active: 'SOC-A' })).tables)) if (t !== 'app_settings') base.tables[t] = L;   // la base a avancé depuis : 3 véhicules, la copie en a 1
  await page.goto('/dashboard.html'); await page.waitForURL(/dashboard\.html$/);
  const v = await valeurs(page); uneSeule(v); expect([v['kpi-vehicules'], v['kpi-amendes'], v['kpi-couts'], v['kpi-km']].map((x) => x[0].replace(/[^\d,]/g, ''))).toEqual(['3', '3', '300', '6000']);
  // Retour sur la page dans la foulée : la copie vient d'être confirmée → les chiffres sont là tout de suite, sans « … ».
  await page.goto('/pages/aide.html'); await prete(page); await page.goto('/dashboard.html', { waitUntil: 'domcontentloaded' }); expect(await page.locator('#kpi-vehicules').textContent()).toBe('3');
});

test('changement de société : jamais les chiffres de l\'autre, ni ceux d\'une ancienne visite', async ({ page, context }) => {
  await espionner(context); const A = donnees('SOC-A', 1), B = donnees('SOC-B', 3), vieux = donnees('SOC-B', 2), tables = Object.fromEntries(Object.keys(A).map((k) => [k, [...A[k], ...B[k]]]));
  await installerFausseBase(context, { active: 'SOC-A', delai: 250, tables: { ...tables, app_settings: ['SOC-A', 'SOC-B'].map((id) => ({ id, rev: 0, data: { societe: { nom: id } } })) },
    local: { 'fp_data_cache_v4_SOC-B': vieux, 'fp_data_cache_v4_SOC-B::ok': 'uid-test', 'auto_flotte_settings_SOC-B': { societe: { nom: 'SOC-B' } }, 'auto_flotte_settings_SOC-B::soc': 'SOC-B', 'auto_flotte_settings_SOC-B::uid': 'uid-test' } });
  await page.goto('/dashboard.html'); uneSeule(await valeurs(page));
  await page.click('#soc-btn'); await page.click('[data-soc="SOC-B"]'); await page.waitForFunction(() => window.__fpSoc === 'SOC-B');
  const v = await valeurs(page); uneSeule(v); expect(v['kpi-vehicules']).toEqual(['3']); expect(v['kpi-km'].map((x) => x.replace(/\D/g, ''))).toEqual(['6000']);
});

test('admin d\'une société vide : des zéros vrais, une seule fois ; base injoignable sans copie : « — », jamais 0', async ({ page, context, browser, baseURL }) => {
  await espionner(context); await installerFausseBase(context, { profil: compte('SOC-V', 'admin'), froid: true, delai: 200 }); await page.goto('/dashboard.html'); await page.waitForURL(/dashboard\.html$/); await prete(page);
  await expect(page.locator('#kpi-vehicules')).toHaveText('0'); await expect(page.locator('#kpi-alertes')).toHaveText('0', { timeout: 10000 }); await page.waitForTimeout(800);
  for (const [k, L] of Object.entries(await page.evaluate(() => window.__vu))) expect(L.filter((t) => !['—', '…'].includes(t)).length, k).toBeLessThanOrEqual(1);
  const c = await browser.newContext({ baseURL, serviceWorkers: 'block' }), p = await c.newPage(); await espionner(c); await installerFausseBase(c, { profil: compte('SOC-A', 'admin'), froid: true, panne: true });
  await p.addInitScript(() => sessionStorage.setItem('fp_sans_cache', 'uid-test|SOC-A')); await p.goto('/dashboard.html'); await expect(p.locator('#fp-sync-badge')).toContainText('Données non chargées');
  for (const id of ['kpi-vehicules', 'kpi-amendes', 'kpi-couts', 'kpi-km']) await expect(p.locator('#' + id)).toHaveText('—'); const vu = await p.evaluate(() => window.__vu); expect(Object.values(vu).flat().filter((t) => /\d/.test(t))).toEqual([]); await c.close();
});

test('base injoignable avec une copie : ses chiffres s\'affichent (pas de « … » sans fin)', async ({ page, context }) => {
  await installerFausseBase(context, { active: 'SOC-A', panne: true, tables: donnees('SOC-A', 2) }); await page.goto('/dashboard.html'); await expect(page.locator('#kpi-vehicules')).toHaveText('2', { timeout: 10000 });
  await expect(page.locator('#kpi-alertes')).toHaveText(/^\d+$/, { timeout: 10000 }); await expect(page.locator('#kpi-suivi')).toHaveText('—'); await expect(page.locator('#kpi-suivi-delta')).toHaveText('non disponible');   // documents illisibles : pas de compte sans eux
});

// ───────────── 17. Taxe annuelle sans énergie ─────────────
const MENTION = 'estimé, énergie non renseignée';
const T = [veh('SOC-A', 1, { carburant: '', co2: 120, categorie: 'Berline', dateMiseEnCirculation: '2022-03-01' }), veh('SOC-A', 2, { co2: 120, categorie: 'Berline', dateMiseEnCirculation: '2022-03-01' })];
for (const [nom, o] of QUI.slice(1).concat([['CEO', { active: 'SOC-A' }]])) test(`taxe annuelle (${nom}) : le montant estimé faute d'énergie est signalé, à l'écran et dans les exports`, async ({ page, context }) => {
  test.setTimeout(60000); await installerFausseBase(context, { ...o, tables: { vehicules: T } });
  await page.goto('/pages/fiscalite.html'); await prete(page); await page.waitForTimeout(500);
  const ligne = (n) => page.locator('#fx-dash-tbl tbody tr').filter({ hasText: 'ZZ-10' + n }); await expect(ligne(1)).toContainText(MENTION); await expect(ligne(2)).not.toContainText('estimé, énergie'); await expect(page.locator('#fx-kpis')).toContainText('dont 1 véhicule estimé');
  await page.goto('/pages/statistiques.html'); await prete(page); await expect(page.locator('#kpi-tvs-sub')).toContainText('dont 1 véhicule estimé (énergie non renseignée)');
  await page.goto('/pages/budget.html'); await prete(page); await expect(page.locator('main')).toContainText('dont 1 véhicule estimé (énergie non renseignée)');
  await page.goto('/pages/vehicules.html?veh=SOC-A-V1'); await prete(page); await expect(page.locator('#drawer-readouts')).toContainText(MENTION); await expect(page.locator('#drawer-readouts')).not.toContainText('<span');
  await page.goto('/pages/vehicules.html?veh=SOC-A-V2'); await prete(page); await expect(page.locator('#drawer-readouts')).toContainText('TVS'); await expect(page.locator('#drawer-readouts')).not.toContainText(MENTION);
});

/** Contenu d'un fichier Excel (zip) : le texte de toutes ses feuilles. */
const texteXlsx = (b) => { let t = ''; for (let i = 0; (i = b.indexOf('PK\x03\x04', i, 'latin1')) >= 0;) { const m = b.readUInt16LE(i + 8), n = b.readUInt32LE(i + 18), d = i + 30 + b.readUInt16LE(i + 26) + b.readUInt16LE(i + 28), z = b.subarray(d, d + n); t += (m ? inflateRawSync(z) : z).toString('utf8') + '\n'; i = d + n; } return t; };
test('taxe annuelle : la précision est dans les fichiers téléchargés (CSV, Excel, PDF)', async ({ page, context }) => {
  test.setTimeout(90000); await installerFausseBase(context, { active: 'SOC-A', tables: { vehicules: T } });
  const recu = async (faire) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), faire()]); return readFileSync(await d.path()); };
  const centre = async (url, bouton, format) => { await page.goto('/pages/' + url + '.html'); await prete(page); await page.waitForTimeout(500); await page.locator(bouton).click(); await page.locator('.fp-xc-card[data-fmt="' + format + '"]').click(); await page.waitForTimeout(400); const b = await recu(() => page.click('#fp-xc-do')); return format === 'xlsx' ? texteXlsx(b) : b.toString(format === 'pdf' ? 'latin1' : 'utf8'); };
  for (const [url, bouton, dit] of [['fiscalite', '#fx-dash-export', 'non renseignée (taxe estimée)'], ['statistiques', '#tco-export-mount button', MENTION], ['budget', '#bud-io-mount button', 'dont 1 véhicule estimé']]) {
    const csv = await centre(url, bouton, 'csv'); expect(csv, url + ' CSV').toContain(dit); if (url !== 'budget') expect(['ZZ-101', 'ZZ-102'].map((p) => csv.split('\n').find((l) => l.includes(p)).includes(dit))).toEqual([true, false]);
    expect(await centre(url, bouton, 'xlsx'), url + ' Excel').toContain(dit); expect(await centre(url, bouton, 'pdf'), url + ' PDF').toMatch(/estim\xe9/);
  }
  await page.goto('/pages/fiscalite.html'); await prete(page); await page.waitForTimeout(600); const complet = texteXlsx(await recu(() => page.click('#fx-dash-full'))); expect(complet).toContain('Énergie non renseignée'); expect(complet).toContain('non renseignée (taxe estimée)');
  await page.goto('/pages/vehicules.html?veh=SOC-A-V1'); await prete(page); await page.waitForTimeout(800); await page.click('#drawer-pdf'); await page.locator('#fp-pdfprev-dl').waitFor({ timeout: 20000 }); expect((await recu(() => page.click('#fp-pdfprev-dl'))).toString('latin1')).toMatch(/estim\xe9, \xe9nergie/);
  await page.goto('/pages/rapport.html'); await prete(page); await expect(page.locator('main')).toContainText('1 véhicule estimé (énergie non renseignée)'); await page.waitForTimeout(500);
  expect((await recu(() => page.locator('#rap-pdf').first().click())).toString('latin1')).toMatch(/v\xe9hicule estim\xe9 \(|v\xe9hicule estim\xe9 \\\(/);
  // Rapport mensuel : même note dans le calcul.
  expect(await page.evaluate(() => FP.coutCompletFlotte('2026-12').postes.find((p) => p.key === 'tvs').note)).toContain('1 véhicule estimé (énergie non renseignée)');
});

test('taxe annuelle : signalée aussi dans Contrats (leasing) et dans le comparateur', async ({ page, context }) => {
  const contrat = (n) => ({ societe: 'SOC-A', contrat_id: 'c' + n, ordre: n, contrat: { id: 'c' + n, immat: 'ZZ-10' + n + '-ZA', modele: 'Clio', conducteur: 'Alpha TEST0' + n, loyer: 300, km: 60000, duree: 36, dateDebut: '2026-01-01' } });
  await installerFausseBase(context, { active: 'SOC-A', tables: { vehicules: T, lease_contracts: [contrat(1), contrat(2)] } });
  await page.goto('/pages/contrats.html'); await prete(page); await page.waitForTimeout(900);
  const lignes = await page.evaluate(() => [...document.querySelectorAll('tbody tr')].filter((l) => /ZZ-10[12]/.test(l.textContent) && /€/.test(l.textContent)).map((l) => [l.textContent.match(/ZZ-10\d/)[0], !!l.querySelector('.fp-tvs-estime')]));
  expect([...new Set(lignes.map(String))].sort()).toEqual(['ZZ-101,true', 'ZZ-102,false']);
  await page.goto('/pages/vehicules.html'); await prete(page); await page.waitForTimeout(500); await page.click('#btn-compare');
  for (const [s, v] of [['#cmp-a', 'SOC-A-V1'], ['#cmp-b', 'SOC-A-V2']]) await page.locator(s).evaluate((e, x) => { e.value = x; e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  const l = page.locator('tr').filter({ hasText: 'TVS annuelle' }); await expect(l.locator('td').nth(1)).toContainText(MENTION); await expect(l.locator('td').nth(2)).not.toContainText(MENTION);
});

// ───────────── 18. Paramètres du gestionnaire ─────────────
const REGLAGES = { societe: { nom: 'SOC-A' }, notif: { ctJours: 45 }, groupes: { direction: { label: 'Direction', color: '#123456', custom: true } } };
const onglet = (page, s) => page.click('#settings-tabs .set-tab[data-sec="' + s + '"]');
for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) test(`paramètres (${viewport.width} px) : le gestionnaire ne peut rien modifier en lecture seule, le reste oui ; l'admin peut tout`, async ({ page, context, browser, baseURL }) => {
  await page.setViewportSize(viewport); const base = await installerFausseBase(context, { profil: compte('SOC-A'), tables: { vehicules: [veh('SOC-A', 1)], app_settings: [{ id: 'SOC-A', data: REGLAGES }] } });
  await page.goto('/pages/parametres.html'); await prete(page); await page.waitForTimeout(500);
  const fige = async (sel) => { const L = page.locator(sel); expect(await L.count()).toBeGreaterThan(0); expect(await L.evaluateAll((E) => E.filter((e) => !e.disabled).map((e) => e.id || e.outerHTML.slice(0, 90)))).toEqual([]); };
  await onglet(page, 'groupes'); await fige('#groupes-form input'); expect(await page.locator('#groupes-form [draggable="true"]').count()).toBe(0); expect(await page.locator('#groupes-form input[data-grp-label]').evaluateAll((L) => L.map((i) => i.value))).toContain('Direction');
  const nomme = page.locator('#groupes-form input[data-grp-label="direction"]'); expect(await nomme.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgb(255, 255, 255)');
  await nomme.click({ force: true }); await page.keyboard.type('X'); await expect(nomme).toHaveValue('Direction');
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('fp:data-ready', { bubbles: true }))); await fige('#groupes-form input');        // redessiné après une lecture
  await onglet(page, 'notifications'); await fige('.settings-section[data-sec="notifications"] input[id^="notif-"]'); await expect(page.locator('#notif-ctjours')).toHaveValue('45'); await expect(page.locator('#btn-notif-recap')).toBeEnabled();
  await page.locator('#notif-relevekm-debut').click({ force: true }); await expect(page.locator('.fp-dp:visible')).toHaveCount(0);
  expect(await debordement(page)).toBeLessThanOrEqual(0);
  await onglet(page, 'affichage'); for (const s of ['#f-platform-color', '#btn-density-toggle', '#btn-reset-color']) await expect(page.locator(s)).toBeEnabled();
  await page.locator('#f-platform-color').evaluate((e) => { e.value = '#224466'; e.dispatchEvent(new Event('change', { bubbles: true })); }); await expect.poll(() => base.reglages('SOC-A').platformColor).toBe('#224466');
  await onglet(page, 'compte'); for (const s of ['#acct-pw1', '#acct-pw2', '#btn-acct-pw', '#btn-avatar-pick', '#btn-acct-logout']) await expect(page.locator(s)).toBeEnabled();
  expect(base.reglages('SOC-A').groupes).toEqual(REGLAGES.groupes); expect(base.reglages('SOC-A').notif).toEqual(REGLAGES.notif); expect(base.journal().filter((x) => x.refuse)).toEqual([]);
  for (const o of [{ profil: compte('SOC-A', 'admin') }, { active: 'SOC-A' }, { profil: compte('SOC-V', 'admin') }]) {
    const c = await browser.newContext({ baseURL, viewport, serviceWorkers: 'block' }), p = await c.newPage(); const b = await installerFausseBase(c, { ...o, tables: { app_settings: [{ id: 'SOC-A', data: REGLAGES }] } }); await p.goto('/pages/parametres.html'); await prete(p); await p.waitForTimeout(400);
    await onglet(p, 'notifications'); await expect(p.locator('#notif-ctjours')).toBeEnabled(); await p.fill('#notif-ctjours', '60'); await p.click('#btn-save-notif'); await expect.poll(() => (b.reglages((o.profil || {}).societe || 'SOC-A').notif || {}).ctJours).toBe(60);
    await onglet(p, 'groupes'); expect(await p.locator('#groupes-form input:disabled').count()).toBe(0); await c.close();
  }
});
