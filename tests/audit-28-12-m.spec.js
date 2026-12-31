// RELECTURE DE LA PR (28/12) — points 6, 7, 10, 11, 12 et 15 : Échap et le carnet d'entretien, boutons flottants cliqués au bord de l'écran,
// notes de frais venues d'un mail, lien de mot de passe sans réseau, tuiles du tableau de bord, impression. Données 100 % inventées (plaques « Z… »).
import { test, expect } from '@playwright/test';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-A', JOUR = new Date().toLocaleDateString('sv-SE'), YM = JOUR.slice(0, 7);
const V = (n, o = {}) => ({ id: 'V' + n, immat: 'ZZ-30' + n + '-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', carburant: 'Essence', km: 1000, societe: S, ...o });
const F = (id, o = {}) => ({ id, fournisseur: 'Garage Exemple', numeroFacture: 'N-' + id, date: JOUR, type: 'entretien', description: 'Vidange', montantTTC: 100, vehiculeImmat: 'ZZ-301-ZZ', societe: S, ...o });
const PROFILS = [['CEO', { active: S, profil: CEO }], ['admin', { profil: compte(S, 'admin') }], ['gestionnaire', { profil: compte(S) }]];
const prete = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 });
const ouvrir = async (page, context, url, tables = {}, o = {}) => { const base = await installerFausseBase(context, { profil: compte(S, 'admin'), tables: { vehicules: [V(1), V(2)], factures: [F('F1')], ...tables }, ...o }); await page.goto(url); await prete(page); await page.waitForTimeout(400); return base; };
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

// ───────── 6. Échap ─────────
const ficheEtCarnet = async (page) => { await page.click('.veh-appcard[data-id="V1"]'); await expect(page.locator('#drawer')).toHaveClass(/open/); await page.waitForTimeout(400); await page.evaluate(() => FP.carnetEntretienModal(FP_DATA.vehicules.find((v) => v.id === 'V1'))); await expect(page.locator('#fp-carnet-ov')).toBeVisible(); };
for (const [nom, o] of PROFILS) test('carnet d\'entretien (' + nom + ') : Échap le ferme, puis la fiche ; la croix répond à la souris et au clavier', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/vehicules.html', {}, o); const carnet = page.locator('#fp-carnet-ov'), fiche = page.locator('#drawer');
  await ficheEtCarnet(page); await page.keyboard.press('Escape'); await expect(carnet).toBeHidden(); await expect(fiche, 'une étape à la fois').toHaveClass(/open/);
  await page.keyboard.press('Escape'); await expect(fiche).not.toHaveClass(/open/);
  await ficheEtCarnet(page); await page.locator('#fp-carnet-x').focus(); await page.keyboard.press('Enter'); await expect(carnet).toBeHidden(); await expect(fiche).toHaveClass(/open/);
  await page.evaluate(() => FP.carnetEntretienModal(FP_DATA.vehicules[0])); await page.click('#fp-carnet-x'); await expect(carnet).toBeHidden(); await expect(fiche).toHaveClass(/open/);
  await page.evaluate(() => FP.carnetEntretienModal(FP_DATA.vehicules[0])); await page.click('[data-carnet-fid="F1"]'); await page.waitForURL(/factures\.html/);
});
test('Échap ferme aussi les fenêtres dont le bouton « Annuler » n\'a pas de nom reconnu : la fiche derrière reste', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/vehicules.html'); await page.click('.veh-appcard[data-id="V1"]'); await expect(page.locator('#drawer')).toHaveClass(/open/); await page.waitForTimeout(400);
  await page.evaluate(() => { window.__signe = 'en cours'; FP.edl._collectSurplace({ employe: 'Alex FICTIF' }).then((r) => { window.__signe = r; }); }); await expect(page.locator('[data-sp-cancel]')).toBeVisible();
  await page.mouse.click(8, 400); await expect(page.locator('[data-sp-cancel]'), 'un clic sur le fond ne perd pas les signatures').toBeVisible(); await expect(page.locator('#drawer')).toHaveClass(/open/);
  await page.keyboard.press('Escape'); await expect(page.locator('[data-sp-cancel]')).toHaveCount(0); expect(await page.evaluate(() => window.__signe), 'comme un clic sur Annuler').toBeNull(); await expect(page.locator('#drawer')).toHaveClass(/open/);
});
test('Échap : une croix qui n\'écoute que l\'appui, ou un champ actif dans la fenêtre, ne le bloquent plus ; une opération en cours n\'est pas interrompue', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/vehicules.html');
  const poser = (attribut, ecoute, champ) => page.evaluate(([a, ev, c]) => { const o = document.createElement('div'); o.id = 'essai-ov'; o.style.cssText = 'position:fixed;inset:0;z-index:9000;background:#0008'; o.innerHTML = '<div>' + (c ? '<input id="essai-champ">' : '') + '<button ' + a + '>x</button></div>'; o.querySelector('button').addEventListener(ev, () => o.remove()); document.body.appendChild(o); if (c) o.querySelector('input').focus(); }, [attribut, ecoute, champ]);
  const ov = page.locator('#essai-ov');
  for (const [a, ev, c] of [['id="essai-x"', 'pointerdown'], ['id="essai-x"', 'mousedown'], ['id="essai-x"', 'click', true], ['data-close', 'click']]) for (const fiche of [false, true]) {
    if (fiche) { await page.click('.veh-appcard[data-id="V1"]'); await expect(page.locator('#drawer')).toHaveClass(/open/); await page.waitForTimeout(350); }
    await poser(a, ev, c); await page.keyboard.press('Escape'); await expect(ov, a + ' ' + ev + (fiche ? ' sur une fiche' : '')).toHaveCount(0);
    if (fiche) { await expect(page.locator('#drawer')).toHaveClass(/open/); await page.keyboard.press('Escape'); await expect(page.locator('#drawer')).not.toHaveClass(/open/); }
  }
  await page.evaluate(() => FP.busy('Enregistrement en cours…')); await page.keyboard.press('Escape'); await page.waitForTimeout(200); await expect(page.locator('#fp-busy')).toBeVisible();
});
test('Contrats : la liste « Loueur de… » se ferme avec Échap', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/contrats.html', { vehicules: [V(1, { proprietaire: 'Loueur Exemple' })], app_settings: [{ id: S, data: { societe: { nom: S }, loueurs: [{ nom: 'Loueur Exemple', prop: 'Loueur Exemple' }, { nom: 'Autre Loueur', prop: 'Autre Loueur' }] } }] });
  await page.evaluate(() => document.querySelector('[data-chg-loueur]').click()); await expect(page.locator('[data-lo-cancel]')).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.locator('[data-lo-cancel]')).toHaveCount(0);
});

// ───────── 7. Boutons flottants : vrai clic de souris, au bord de l'écran ─────────
const FLOTTANTS = [['fp-asst-fab', '#fp-asst-fab'], ['fp-fab', '#fp-fab-btn'], ['fp-totop', '#fp-totop']];
/** Pose un bouton de la page sous chaque bouton flottant : ils s'écartent. */
const gener = (page) => page.evaluate((ids) => { document.querySelector('main').style.minHeight = '4000px'; window.scrollTo(0, 1500);
  ids.forEach((id) => { const f = document.getElementById(id), b = document.createElement('button'); b.className = 'essai-gene'; b.textContent = 'x'; b.style.cssText = 'position:fixed;z-index:5;width:60px;height:44px;left:' + f.offsetLeft + 'px;top:' + (f.offsetTop + 4) + 'px'; b.onclick = () => { window.__acote = (window.__acote || 0) + 1; }; document.querySelector('main').appendChild(b); }); window.dispatchEvent(new Event('resize')); }, FLOTTANTS.map((x) => x[0]));
const ouvert = (page, id) => page.evaluate((i) => (i === 'fp-asst-fab' ? document.getElementById('fp-asst-panel').classList.contains('open') : i === 'fp-fab' ? document.getElementById(i).classList.contains('open') : window.scrollY < 1400), id);
const refermer = (page, id) => page.evaluate((i) => { if (i === 'fp-asst-fab') document.getElementById('fp-asst-x').click(); else if (i === 'fp-fab') document.getElementById(i).classList.remove('open'); else window.scrollTo({ top: 1500, behavior: 'instant' }); }, id);
for (const [ecran, viewport] of [['ordinateur', { width: 1366, height: 768 }], ['fenêtre étroite', { width: 600, height: 800 }]]) for (const [id, sel] of FLOTTANTS) {
  if (id === 'fp-asst-fab' && ecran !== 'ordinateur') continue;   // sur téléphone il reste entier (audit-31-12-mails-interface)
  if (id === 'fp-totop' && ecran === 'ordinateur') continue;   // à gauche sur ordinateur : test suivant, et audit-28-12-p quand il est écarté
  test(`souris, ${ecran} : ${id} écarté répond partout où il dépasse, jusqu'au dernier pixel`, async ({ page, context }) => {
    test.setTimeout(90000); await page.setViewportSize(viewport); await ouvrir(page, context, '/pages/vehicules.html'); await gener(page); const f = page.locator('#' + id); if (id === 'fp-fab' && !(await f.isVisible())) return;
    await expect(f).toHaveClass(/fp-ecarte/); await page.waitForTimeout(300); const b = await page.locator(sel).boundingBox(), W = await page.evaluate(() => document.documentElement.clientWidth), rates = []; expect(b.x + b.width, 'il dépasse de l\'écran').toBeGreaterThan(W);
    for (const x of [W - 1, W - 5, W - 12, W - 18, Math.ceil(b.x) + 3]) for (const y of [b.y + 6, b.y + b.height / 2, b.y + b.height - 6].map(Math.round)) for (const attente of [0, 350]) {
      await page.mouse.move(W / 2, 200); await page.waitForTimeout(260); if (id === 'fp-totop') { await page.evaluate(() => window.scrollTo({ top: 1500, behavior: 'instant' })); await page.waitForTimeout(260); }
      if (!(await page.evaluate(([a, c, i]) => { const e = document.elementFromPoint(a, c); return !!e && document.getElementById(i).contains(e); }, [x, y, id]))) continue;   // coin arrondi : ce point n'est pas sur le bouton
      await page.mouse.move(x, y); await page.waitForTimeout(attente); await page.mouse.down(); await page.waitForTimeout(40); await page.mouse.up(); await page.waitForTimeout(id === 'fp-totop' ? 500 : 60);
      if (!(await ouvert(page, id))) rates.push((W - x) + ' px du bord, y ' + (y - Math.round(b.y)) + ', ' + attente + ' ms'); await refermer(page, id); await page.waitForTimeout(30);
    }
    expect(rates).toEqual([]); expect(await page.evaluate(() => window.__acote || 0), 'rien cliqué derrière').toBe(0);
  });
}
test('la gêne disparaît pendant que la souris est sur le bouton : il ne se dérobe pas, puis reprend sa place', async ({ page, context }) => {
  await page.setViewportSize({ width: 1366, height: 768 }); await ouvrir(page, context, '/pages/vehicules.html'); await gener(page); const f = page.locator('#fp-asst-fab'); await expect(f).toHaveClass(/fp-ecarte/); await page.waitForTimeout(300);
  const W = await page.evaluate(() => document.documentElement.clientWidth), b = await f.boundingBox(); await page.mouse.move(W - 3, b.y + 27); await page.waitForTimeout(250);
  await page.evaluate(() => document.querySelectorAll('.essai-gene').forEach((e) => e.remove())); await page.waitForTimeout(500); await page.mouse.down(); await page.mouse.up(); await expect(page.locator('#fp-asst-panel')).toBeVisible();
  await page.click('#fp-asst-x'); await page.mouse.move(300, 300); await expect(f).not.toHaveClass(/fp-ecarte/); await page.waitForTimeout(250); expect((await f.boundingBox()).x + 54).toBeLessThan(W);
});
test('ordinateur, « remonter » (à gauche) : vrai clic sur ses quatre bords ; « + » : son menu reste entier et cliquable', async ({ page, context }) => {
  await page.setViewportSize({ width: 1366, height: 768 }); await ouvrir(page, context, '/pages/vehicules.html'); await gener(page); const t = page.locator('#fp-totop'); await expect(t).toHaveClass(/on/);
  await page.evaluate(() => { [...document.querySelectorAll('.essai-gene')].filter((e) => e.offsetLeft < innerWidth / 2).forEach((e) => e.remove()); }); await expect(t).not.toHaveClass(/fp-ecarte/); await page.waitForTimeout(350);   // sans rien dessous : à sa place (écarté : audit-28-12-p)
  const b = await t.boundingBox();
  for (const [x, y] of [[b.x + 1, b.y + 22], [b.x + 43, b.y + 22], [b.x + 22, b.y + 1], [b.x + 22, b.y + 43]]) { await page.evaluate(() => window.scrollTo({ top: 1500, behavior: 'instant' })); await page.mouse.move(600, 300); await page.waitForTimeout(400); await page.mouse.move(x, y); await page.waitForTimeout(350); await page.mouse.down(); await page.mouse.up(); await expect.poll(() => page.evaluate(() => scrollY), { message: 'bord ' + [x - b.x, y - b.y] }).toBeLessThan(1400); await page.waitForTimeout(700); }
  const p = await page.locator('#fp-fab-btn').boundingBox(); await page.mouse.move(1364, p.y + 27); await page.waitForTimeout(250); await page.mouse.down(); await page.mouse.up(); const menu = page.locator('.fp-fab-item').last(); await expect(menu).toBeVisible();
  await page.evaluate(() => document.activeElement.blur()); await page.mouse.move(700, 300); await page.waitForTimeout(300); for (const i of await page.locator('.fp-fab-item').all()) await expect(i).toBeInViewport({ ratio: 1 });
});
test('téléphone (tactile) : la partie qui dépasse répond au doigt ; l\'assistant, lui, reste entier', async ({ browser, baseURL }) => {
  const c = await browser.newContext({ baseURL, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), p = await c.newPage(); await ouvrir(p, c, '/pages/vehicules.html'); await gener(p);
  for (const [id, sel] of FLOTTANTS) { const f = p.locator('#' + id); if (!(await f.isVisible())) continue; const entier = id === 'fp-asst-fab'; await (entier ? expect(f).toHaveAttribute('style', /translate/) : expect(f).toHaveClass(/fp-ecarte/)); await p.waitForTimeout(350); const b = await p.locator(sel).boundingBox(); if (entier) expect([b.x >= 0, b.x + b.width <= 390], 'entier').toEqual([true, true]);
    for (const x of [entier ? Math.floor(b.x + b.width) - 4 : 389, Math.ceil(b.x) + 4]) { await p.touchscreen.tap(x, b.y + b.height / 2); await expect.poll(() => ouvert(p, id), { message: id + ' à ' + x }).toBe(true); await refermer(p, id); await p.waitForTimeout(700); if (!entier) await expect(f, 'il s\'écarte encore après').toHaveClass(/fp-ecarte/); } }
  await c.close();
});

// ───────── 10. Notes de frais venues d'un mail ─────────
test('anciennes notes venues d\'un mail en « autre » : bon poste au budget, au rapport, à l\'assistant et aux statistiques ; rien n\'est réécrit', async ({ page, context }) => {
  const N = (id, fournisseur, description, montantTTC, o = {}) => F(id, { type: 'note-frais', source: 'note-frais', categorie: 'autre', fournisseur, description, montantTTC, mailPiece: 'm1:' + id, ...o });
  const factures = [N('N1', 'TotalEnergies', 'Achat', 50), N('N2', 'Station Exemple', 'Plein de gazole', 30), N('N3', 'Sanef', 'Trajet', 20), N('N4', 'TotalEnergies', 'Lavage complet', 7), N('N5', 'Papeterie Exemple', 'Fournitures', 9), N('N6', 'TotalEnergies', 'Choisi à la main', 11, { mailPiece: null }), F('F1', { type: 'carburant', fournisseur: 'TotalEnergies', montantTTC: 200 })];
  const base = await ouvrir(page, context, '/pages/rapport.html', { factures }), avant = JSON.stringify(base.table('factures'));
  const r = await page.evaluate((ym) => ({ carb: FP.rapportMensuel(ym).kpis.carburant.val, tot: FP.rapportMensuel(ym).kpis.coutTotal.val, assistant: FP.assistant.compute({ op: 'carburant', periode: null }).v, releves: FP_DATA.factures.filter(FP.estReleveCarburantPeage).map((x) => x.id) }), YM);
  expect(r).toMatchObject({ carb: 300, tot: 327, releves: ['F1'] }); expect(r.assistant.replace(/\s/g, ' ')).toMatch(/^300/);
  await page.goto('/pages/budget.html'); await prete(page); const poste = (k) => page.locator('#bud-tbody tr', { has: page.locator(`[data-key="${k}"]`) }); await expect(poste('carburant')).toContainText(/300\s€/); await expect(poste('autres')).toContainText(/27\s€/);
  await page.goto('/pages/statistiques.html'); await prete(page);
  await expect.poll(() => page.evaluate(() => { const c = window.Chart && Chart.getChart('typeChart'); return c ? Object.fromEntries(c.data.labels.map((l, i) => [l, c.data.datasets[0].data[i]])) : null; })).toEqual({ Carburant: 280, 'Péage': 20, Lavage: 7, Autre: 20 });
  await page.goto('/pages/factures.html?tab=notesfrais'); await prete(page); const l = (t) => page.locator('#nf-tbody tr', { hasText: t }).locator('td').nth(1); await expect(l('Achat')).toContainText('Carburant'); await expect(l('Trajet')).toContainText('Péage'); await expect(l('Choisi à la main')).toContainText('Autre'); await expect(l('Fournitures')).toContainText('Autre');
  expect(JSON.stringify(base.table('factures')), 'aucune donnée modifiée').toBe(avant);
});

// ───────── 11. Lien de mot de passe sans réseau (vrai service worker) ─────────
/** Le site, sur un serveur qu'on peut VRAIMENT couper : la coupure simulée du navigateur ne s'applique pas au service worker. */
const serveur = async () => {
  const T = { html: 'text/html', js: 'application/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json', png: 'image/png' }; let ouvert = true;
  const s = http.createServer(async (q, r) => { if (!ouvert) return q.socket.destroy(); const f = path.join(process.cwd(), path.normalize(new URL(q.url, 'http://x').pathname)); try { const b = await readFile(f); r.writeHead(200, { 'content-type': (T[path.extname(f).slice(1)] || 'application/octet-stream') + '; charset=utf-8' }); r.end(b); } catch (e) { r.writeHead(404); r.end(); } });
  await new Promise((f) => s.listen(0, '127.0.0.1', f)); return { adresse: 'http://127.0.0.1:' + s.address().port, couper: (oui) => { ouvert = !oui; if (oui) s.closeAllConnections(); }, fermer: () => { s.closeAllConnections(); s.close(); } };
};
test('lien de mot de passe ouvert sans réseau : la page du mot de passe, jamais le tableau de bord ; le jeton n\'est gardé nulle part', async ({ browser }) => {
  const site = await serveur(), c = await browser.newContext({ baseURL: site.adresse, serviceWorkers: 'allow' }); await installerFausseBase(c, { profil: compte(S, 'admin'), tables: { vehicules: [V(1)] } });   // un autre compte est ouvert sur l'appareil
  const p = await c.newPage(), cles = () => p.evaluate(async () => { const r = []; for (const k of await caches.keys()) for (const q of await (await caches.open(k)).keys()) r.push(q.url); return r; });
  await p.goto('/index.html'); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForFunction(() => !!navigator.serviceWorker.controller); await expect.poll(async () => (await cles()).filter((u) => /dashboard\.html|manuel\.html/.test(u)).length).toBe(2);
  await p.goto('/index.html'); expect((await cles()).some((u) => /login\.html\?/.test(u))).toBe(false);
  site.couper(true); await p.goto('/login.html?type=recovery&token_hash=jeton-secret-1'); await expect(p).toHaveTitle(/^Connexion/); await expect(p.locator('#pwd-form')).toBeVisible(); expect(p.url()).toContain('token_hash=jeton-secret-1');
  await p.goto('/login.html?motdepasse=uid-inconnu'); await expect(p).toHaveTitle(/^Connexion/);
  await p.goto('/pages/manuel.html?q=essai'); await expect(p).toHaveTitle(/Mode d'emploi|Manuel/i);                  // même défaut pour toute page ouverte avec un paramètre
  await p.goto('/page-jamais-vue.html'); await expect(p).not.toHaveTitle(/^Connexion/);                              // repli inchangé pour le reste
  site.couper(false); await p.goto('/login.html?type=recovery&token_hash=jeton-secret-2'); await expect(p.locator('#pwd-form')).toBeVisible(); await p.waitForTimeout(500); expect((await cles()).filter((u) => /jeton-secret|motdepasse=/.test(u))).toEqual([]);
  await c.close(); site.fermer();
});

// ───────── 12. Tableau de bord ─────────
const tuile = (page, id) => page.locator('#kpi-' + id);
for (const [nom, o] of PROFILS) test('« Suivi flotte » (' + nom + ') : la base ne répond pas → « — » au bout de 8 s, puis la vraie valeur dès qu\'elle répond', async ({ page, context }) => {
  test.setTimeout(60000); const delai = { documents: 14000, '*': 15 }; await installerFausseBase(context, { ...o, delai, tables: { vehicules: [V(1), V(2)], factures: [F('F1')] } }); await page.goto('/dashboard.html'); await prete(page);
  await expect(tuile(page, 'vehicules')).toHaveText('2'); await expect(tuile(page, 'suivi')).toHaveText('…'); await expect(tuile(page, 'suivi')).toHaveText('—', { timeout: 10500 }); await expect(page.locator('#kpi-suivi-delta')).toHaveText('non disponible'); await expect(tuile(page, 'suivi')).toHaveText('0 / 2', { timeout: 12000 }); await expect(page.locator('#kpi-suivi-delta')).toContainText('2 à compléter');
});
test('« Suivi flotte » : documents illisibles alors que le reste est lu → « — », jamais un faux « 0 / 2 », puis la vraie valeur', async ({ page, context }) => {
  test.setTimeout(60000); const base = await installerFausseBase(context, { profil: compte(S, 'admin'), tables: { vehicules: [V(1), V(2)], factures: [F('F1')], documents: null } }); await page.goto('/dashboard.html'); await prete(page);
  await expect(page.locator('#kpi-suivi-delta')).toHaveText('non disponible'); await expect(tuile(page, 'suivi')).toHaveText('—'); base.tables.documents = []; await expect(tuile(page, 'suivi')).toHaveText('0 / 2', { timeout: 20000 });
});
test('base muette (aucune réponse) avec une copie : plus aucun « … » après 8 s', async ({ page, context }) => {
  test.setTimeout(60000); await installerFausseBase(context, { profil: compte(S, 'admin'), delai: 600000, tables: { vehicules: [V(1), V(2)], factures: [F('F1')] } }); await page.goto('/dashboard.html'); await expect(tuile(page, 'vehicules')).toHaveText('2', { timeout: 11000 });
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.kpi-value')].filter((e) => e.textContent.trim() === '…').map((e) => e.id)), { timeout: 5000 }).toEqual([]); await expect(tuile(page, 'suivi')).toHaveText('—');
});
const SANS_COPIE = (page) => page.addInitScript((s) => sessionStorage.setItem('fp_sans_cache', 'uid-test|' + s), S);
for (const [nom, vehicules, conducteurs, alertes] of [['société sans conducteur', [V(1)], '0', /^\d+$/], ['société vide', [], '0', /^0$/]]) test('conducteurs illisibles puis lus (' + nom + ') : « — », puis le vrai nombre', async ({ page, context }) => {
  test.setTimeout(60000); await SANS_COPIE(page); const base = await installerFausseBase(context, { profil: compte(S, 'admin'), froid: true, tables: { vehicules, factures: [], conducteurs: null } }); await page.goto('/dashboard.html'); await prete(page);
  await expect(tuile(page, 'vehicules')).toHaveText(String(vehicules.length)); await expect(tuile(page, 'conducteurs')).toHaveText('—'); await expect(tuile(page, 'alertes')).toHaveText('—', { timeout: 10000 }); await expect(page.locator('#alertes-list')).not.toContainText('Aucune alerte');
  base.tables.conducteurs = []; await expect(tuile(page, 'conducteurs')).toHaveText(conducteurs, { timeout: 25000 }); await expect(tuile(page, 'alertes')).toHaveText(alertes);
});
test('société vide, première lecture ratée puis réussie, ou plus lente que 8 s : de vrais zéros à la fin, jamais avant', async ({ page, context, browser, baseURL }) => {
  test.setTimeout(80000); await SANS_COPIE(page); const base = await installerFausseBase(context, { profil: compte(S, 'admin'), froid: true, panne: true }); await page.goto('/dashboard.html'); await expect(tuile(page, 'vehicules')).toHaveText('—', { timeout: 10000 });
  base.panne(false); for (const id of ['vehicules', 'conducteurs', 'alertes', 'amendes']) await expect(tuile(page, id)).toHaveText('0', { timeout: 25000 });
  const c = await browser.newContext({ baseURL, serviceWorkers: 'block' }), p = await c.newPage(); await SANS_COPIE(p); await installerFausseBase(c, { profil: compte(S, 'admin'), froid: true, delai: { vehicules: 11000, '*': 15 } }); await p.goto('/dashboard.html');
  await expect(tuile(p, 'vehicules')).toHaveText('—', { timeout: 11000 }); for (const id of ['vehicules', 'conducteurs', 'alertes']) await expect(tuile(p, id)).toHaveText('0', { timeout: 15000 }); await c.close();
});

// ───────── 15. Impression ─────────
for (const [ecran, viewport] of [['ordinateur', { width: 1366, height: 768 }], ['téléphone', { width: 390, height: 844 }]]) for (const chemin of ['/dashboard.html', '/pages/vehicules.html']) test(`impression (${ecran}, ${chemin}) : aucun bouton ni message flottant sur la feuille, ils reviennent à l'écran`, async ({ page, context }, info) => {
  await page.setViewportSize(viewport); await ouvrir(page, context, chemin); await page.evaluate(() => { document.querySelector('main').style.minHeight = '4000px'; window.scrollTo(0, 1500); FP.toast('Message', { duration: 60000 }); FP.notifyError('Essai'); FP._syncBadge(); document.getElementById('fp-asst-panel').classList.add('open'); }); await expect(page.locator('#fp-totop')).toHaveClass(/on/); await page.waitForTimeout(400);
  const flottants = () => page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const s = getComputedStyle(e); return s.position === 'fixed' && s.display !== 'none' && e.getClientRects().length && s.opacity !== '0' && s.visibility !== 'hidden' && !e.closest('.fp-sidebar, aside'); }).map((e) => e.id || e.className || e.textContent.slice(0, 20)));
  const aEcran = await flottants(); expect(aEcran).toEqual(expect.arrayContaining(['fp-asst-fab', 'fp-totop'])); await page.emulateMedia({ media: 'print' }); expect(await flottants()).toEqual([]); if (process.env.CAPTURES) await page.screenshot({ path: info.outputPath('impression.png') });
  await page.emulateMedia({ media: 'screen' }); await expect(page.locator('#fp-asst-fab')).toBeVisible(); await expect(page.locator('#fp-totop')).toBeVisible();
});
