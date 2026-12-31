// RELECTURE FINALE (28/12) — points 17, 18 et 19 : barre de défilement et boutons flottants, Échap sur un message, « Suivi flotte » sans
// les documents. Données 100 % inventées (plaques « Z… »).
import { test, expect, chromium } from '@playwright/test';
import { installerFausseBase, compte, CEO } from './fixtures/fausse-base.js';

const S = 'SOC-A';
const V = (n, o = {}) => ({ id: 'V' + n, immat: 'ZZ-30' + n + '-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', carburant: 'Essence', km: 1000, societe: S, chauffeur: 'Alex FICTIF', ...o });
const prete = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 });
const ouvrir = async (page, context, url, o = {}) => { const base = await installerFausseBase(context, { profil: compte(S, 'admin'), ...o, tables: { vehicules: [V(1), V(2)], factures: [], ...o.tables } }); await page.goto(url); await prete(page); await page.waitForTimeout(400); return base; };
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

// ───────── 17. Vraies barres de défilement (Playwright les cache d'habitude) ─────────
const avecBarres = async ({ baseURL }, info, viewport, suite) => {
  const b = await chromium.launch({ ...info.project.use.launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] });
  try { const c = await b.newContext({ baseURL, serviceWorkers: 'block', viewport }), p = await c.newPage(); p.on('pageerror', (e) => erreurs.push(e.message)); await suite(p, c); } finally { await b.close(); }
};
const FLOTTANTS = [['fp-asst-fab', '#fp-asst-fab'], ['fp-fab', '#fp-fab-btn'], ['fp-totop', '#fp-totop']];
/** Un bouton de la page sous chaque bouton flottant (dans « ou », au-dessus de la fiche) : ils s'écartent. */
const gener = (page, ou) => page.evaluate(([ids, sel]) => { const h = document.querySelector(sel);
  ids.forEach((id) => { const f = document.getElementById(id); if (!f) return; const b = document.createElement('button'); b.textContent = 'x'; b.style.cssText = 'position:fixed;z-index:61;width:' + (f.offsetWidth - 4) + 'px;height:44px;left:' + f.offsetLeft + 'px;top:' + (f.offsetTop + 4) + 'px'; h.appendChild(b); }); window.dispatchEvent(new Event('resize')); }, [FLOTTANTS.map((x) => x[0]), ou]);
const position = (page, sel) => page.evaluate((s) => (s ? document.querySelector(s) : document.scrollingElement).scrollTop, sel);
/** Tire la barre vers le haut depuis chaque hauteur : elle doit suivre, sans rien ouvrir ni fermer. */
const tirer = async (page, sel, x, hauteurs) => {
  const rates = [];
  for (const y of hauteurs) for (const pause of [0, 350]) {
    await page.mouse.move(300, 100); await page.evaluate((s) => { (s ? document.querySelector(s) : document.scrollingElement).scrollTo({ top: 1e6, behavior: 'instant' }); }, sel); await page.waitForTimeout(650);
    const avant = await position(page, sel);
    await page.mouse.move(x, y); await page.waitForTimeout(pause); await page.mouse.down(); await page.mouse.move(x, y - 150, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(250);
    const etat = await page.evaluate((s) => [(s ? document.querySelector(s) : document.scrollingElement).scrollTop, !s || document.querySelector(s).classList.contains('open'), !!document.querySelector('#fp-asst-panel.open, #fp-fab.open')], sel);
    if (!(etat[0] < avant - 50) || !etat[1] || etat[2]) rates.push('y ' + y + ', ' + pause + ' ms : ' + avant + ' → ' + etat.join(' / '));
    if (!etat[1]) return rates;
  }
  return rates;
};
/** Chaque bouton écarté répond partout où on le voit, jusqu'au bord de la barre (on compte le clic sans le laisser agir). */
const cliquer = async (page, bord) => {
  const rates = [];
  for (const [id, sel] of FLOTTANTS) {
    const f = page.locator('#' + id); if (id === 'fp-totop' && page.viewportSize().width > 640) continue;   // à gauche sur ordinateur : test « tout en bas »
    if (!(await f.isVisible()) || !(await f.evaluate((e) => e.classList.contains('fp-ecarte')))) continue;
    await expect.poll(async () => { const a = await page.locator(sel).boundingBox(); await page.waitForTimeout(250); return a.x === (await page.locator(sel).boundingBox()).x; }, { message: id + ' immobile avant la mesure', timeout: 10000 }).toBe(true);
    const b = await page.locator(sel).boundingBox(), y = Math.round(b.y + b.height / 2); expect(b.x, id + ' : on en voit une partie').toBeLessThan(bord - 8);
    for (const x of [bord - 1, bord - 6, Math.ceil(b.x) + 3]) for (const attente of [0, 350]) {
      await page.mouse.move(300, 200); await page.evaluate((h) => (document.querySelector('#drawer.open') || document.scrollingElement).scrollTo({ top: h, behavior: 'instant' }), 300 + Math.round(attente / 10)); await page.waitForTimeout(550); await page.evaluate((i) => { window.__clic = 0; const e = document.getElementById(i); if (!e.__ecoute) { e.__ecoute = 1; e.addEventListener('click', (ev) => { window.__clic++; ev.stopImmediatePropagation(); }, true); } }, id);
      await page.mouse.move(x, y); await page.waitForTimeout(attente); await page.mouse.down(); await page.waitForTimeout(40); await page.mouse.up(); await page.waitForTimeout(60);
      if ((await page.evaluate(() => window.__clic)) !== 1) rates.push(id + ' à ' + (bord - x) + ' px de la barre, ' + attente + ' ms');
      await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.waitForTimeout(60);
    }
  }
  return rates;
};
for (const [ecran, viewport] of [['ordinateur', { width: 1366, height: 768 }], ['fenêtre étroite', { width: 620, height: 768 }]]) {
  test('fiche plein écran, ' + ecran + ' : la barre de défilement se tire sur toute sa hauteur, les boutons écartés restent cliquables', async ({ baseURL }, info) => {
    test.setTimeout(110000); await avecBarres({ baseURL }, info, viewport, async (page, context) => {
      await page.setViewportSize(viewport); await ouvrir(page, context, '/pages/vehicules.html'); await page.click('.veh-appcard[data-id="V1"]'); await expect(page.locator('#drawer')).toHaveClass(/open/); await page.waitForTimeout(700);
      await gener(page, 'body'); await page.waitForTimeout(700);
      const barre = await page.evaluate(() => { const d = document.getElementById('drawer'); return d.offsetWidth - d.clientWidth; }); expect(barre, 'barre visible').toBeGreaterThan(5);
      if (viewport.width > 640) await expect(page.locator('#fp-asst-fab')).toHaveClass(/fp-ecarte/); else await expect(page.locator('#fp-asst-fab'), 'téléphone : entier (audit du 31/12)').toBeInViewport({ ratio: 1 });
      const W = viewport.width, boites = []; for (const [, sel] of FLOTTANTS) { const l = page.locator(sel); if (await l.isVisible()) { const b = await l.boundingBox(); if (b.x > W / 2) boites.push(b); } }
      expect(await tirer(page, '#drawer', W - Math.ceil(barre / 2), [...boites.map((b) => Math.round(b.y + b.height / 2)), 420])).toEqual([]);
      await page.evaluate(() => document.getElementById('drawer').scrollTo({ top: 300, behavior: 'instant' })); await page.waitForTimeout(700);
      expect(await cliquer(page, W - barre)).toEqual([]); await expect(page.locator('#drawer')).toHaveClass(/open/);
    });
  });
  test('page, ' + ecran + ' : la barre de défilement se tire, les boutons écartés restent cliquables', async ({ baseURL }, info) => {
    test.setTimeout(110000); await avecBarres({ baseURL }, info, viewport, async (page, context) => {
      await ouvrir(page, context, '/pages/vehicules.html'); await page.evaluate(() => { document.querySelector('main').style.minHeight = '3000px'; window.scrollTo(0, 1500); }); await gener(page, 'main'); await page.waitForTimeout(700);
      const [W, C] = await page.evaluate(() => [innerWidth, document.documentElement.clientWidth]); expect(W - C, 'barre visible').toBeGreaterThan(5); if (viewport.width > 640) await expect(page.locator('#fp-asst-fab')).toHaveClass(/fp-ecarte/); else await expect(page.locator('#fp-asst-fab'), 'téléphone : entier (audit du 31/12)').toBeInViewport({ ratio: 1 });
      expect(await cliquer(page, C)).toEqual([]);
      expect(await tirer(page, null, W - Math.ceil((W - C) / 2), [720, 655])).toEqual([]);
    });
  });
}
test('fiche refermée : les boutons reviennent contre le bord de la page', async ({ baseURL }, info) => {
  await avecBarres({ baseURL }, info, { width: 1366, height: 768 }, async (page, context) => {
    await ouvrir(page, context, '/pages/vehicules.html'); await page.click('.veh-appcard[data-id="V1"]'); await gener(page, 'body'); const f = page.locator('#fp-asst-fab'); await expect(f).toHaveClass(/fp-ecarte/); const barre = () => f.evaluate((e) => parseFloat(e.style.getPropertyValue('--fp-barre')) || 0);
    await expect.poll(barre).toBeGreaterThan(5); await page.click('#drawer-close'); await expect(page.locator('#drawer')).not.toHaveClass(/open/); await gener(page, 'main'); await expect.poll(barre).toBe(0);
  });
});

// ───────── 18. Un Échap ne ferme que le message ─────────
const FENETRES = {
  'Nouveau conducteur': ['#fp-newcond-ov', () => { FP.newConducteurModal('Zoe FICTIVE'); }],
  'fiche véhicule': ['#drawer.open', () => { document.querySelector('.veh-appcard[data-id="V1"]').click(); }],
  'entretien': ['#fp-entretien-modal', () => { FP.entretienSeulModal({ prefill: { immat: 'ZZ-301-ZZ' }, autoScan: false }); }],
  'nouveau groupe': ['#fp-newgroupe-modal', () => { FP.newGroupeModal(); }],
  'prestataire': ['#fp-presta-ov', () => { FP.newPrestataireModal(); }],
  'raccourcis clavier': ['#fp-help-overlay', () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true })); }],
  'doublon': ['text=Doublon essai', () => { const o = document.createElement('div'); o.setAttribute('role', 'dialog'); o.style.cssText = 'position:fixed;inset:0;z-index:500;background:#fff'; o.innerHTML = 'Doublon essai <button aria-label="Fermer">x</button>'; o.querySelector('button').onclick = () => o.remove(); document.body.appendChild(o); document.addEventListener('keydown', (e) => { if (e.key === 'Escape') o.remove(); }, true); }],
};
const MESSAGES = { alert: () => FP.alert('Essai'), confirm: () => FP.confirm('Sûr ?'), prompt: () => FP.prompt('Nom ?', 'x'), dialog: () => FP.dialog({ type: 'confirm', message: 'Choix', extraText: 'Autre' }) };
for (const [nom, [sel, ouvre]] of Object.entries(FENETRES)) test('Échap sur un message posé sur « ' + nom + ' » : seul le message se ferme', async ({ page, context }) => {
  test.setTimeout(60000); await ouvrir(page, context, '/pages/vehicules.html', { active: S, profil: CEO }); await page.evaluate(ouvre); const f = page.locator(sel).first(); await expect(f).toBeVisible(); await page.waitForTimeout(500);
  for (const [genre, montre] of Object.entries(MESSAGES)) {
    await page.evaluate((src) => { window.__r = 'attend'; Promise.resolve(eval('(' + src + ')')()).then((r) => { window.__r = r === undefined ? 'fermé' : r; }); }, montre.toString()); await expect(page.locator('.fp-dlg-backdrop')).toHaveCount(1); await page.waitForTimeout(80);
    await page.keyboard.press('Escape'); await expect(page.locator('.fp-dlg-backdrop')).toHaveCount(0); await page.waitForTimeout(200); await expect(f, genre).toBeVisible();
    expect(await page.evaluate(() => window.__r), genre).toBe({ alert: 'fermé', confirm: false, prompt: null, dialog: false }[genre]);
  }
  await page.keyboard.press('Escape'); await expect(f, 'l\'Échap suivant ferme la fenêtre').toBeHidden();
});
test('« Nouveau conducteur » sans nom : Échap ferme le message, la saisie reste', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/vehicules.html'); await page.evaluate(() => { FP.newConducteurModal(''); }); const o = page.locator('#fp-newcond-ov'); await expect(o).toBeVisible();
  const mail = o.locator('input[type="email"]').first(); await mail.fill('essai@exemple.test'); await o.getByRole('button', { name: /créer|enregistrer|ajouter|valider/i }).last().click(); await expect(page.locator('.fp-dlg-backdrop')).toContainText('prénom');
  await page.waitForTimeout(80); await page.keyboard.press('Escape'); await expect(page.locator('.fp-dlg-backdrop')).toHaveCount(0); await page.waitForTimeout(200); await expect(mail).toBeVisible(); await expect(mail).toHaveValue('essai@exemple.test');
});
test('« Nouveau conducteur » : une case déjà choisie garde le curseur, sinon il va sur « Prénom »', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/vehicules.html'); const actif = () => page.evaluate(async (choix) => { FP.newConducteurModal(''); if (choix) document.getElementById(choix).focus(); await new Promise((r) => setTimeout(r, 200)); const id = document.activeElement.id; document.getElementById('fp-nc-cancel').click(); document.activeElement.blur(); return id; }, choix); let choix = 'fp-nc-email';
  expect(await actif()).toBe('fp-nc-email'); choix = ''; expect(await actif()).toBe('fp-nc-prenom');
});
test('deux messages l\'un sur l\'autre : Échap et Entrée n\'agissent que sur celui du dessus', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/vehicules.html'); const D = page.locator('.fp-dlg-backdrop');
  for (const touche of ['Escape', 'Enter']) {
    await page.evaluate(() => { window.__bas = 'attend'; FP.confirm('Supprimer ?').then((r) => { window.__bas = r; }); FP.alert('Au-dessus'); }); await expect(D).toHaveCount(2); await page.waitForTimeout(80);
    await page.keyboard.press(touche); await expect(D).toHaveCount(1); await expect(D).toContainText('Supprimer ?'); expect(await page.evaluate(() => window.__bas)).toBe('attend'); await page.keyboard.press('Escape'); await expect(D).toHaveCount(0); expect(await page.evaluate(() => window.__bas)).toBe(false);
  }
});
test('Échap à l\'instant même où une fenêtre s\'ouvre (encore transparente) : elle se ferme', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/contrats.html', { tables: { vehicules: [V(1, { proprietaire: 'Loueur Exemple' })], app_settings: [{ id: S, data: { societe: { nom: S }, loueurs: [{ nom: 'Loueur Exemple', prop: 'Loueur Exemple' }, { nom: 'Autre Loueur', prop: 'Autre Loueur' }] } }] } });
  for (const images of [0, 1, 2]) expect(await page.evaluate(async (n) => { document.querySelector('[data-chg-loueur]').click(); const la = () => !!document.querySelector('[data-lo-cancel]'), vue = la(); for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await new Promise((k) => setTimeout(k, 300)); return [vue, la()]; }, images), images + ' image(s)').toEqual([true, false]);
});
test('page de connexion : Échap sur un message laisse ouvert le formulaire de contact', async ({ page }) => {
  await page.goto('/login.html'); await page.evaluate(() => { const l = document.getElementById('show-prospect'); l.click(); }); const p = page.locator('#prospect-backdrop'); await expect(p).toHaveClass(/on/);
  await page.evaluate(() => { PPalert('Un'); PPalert('Deux'); }); const D = page.locator('.pp-dlg-bk'); await expect(D).toHaveCount(2); await page.keyboard.press('Escape'); await expect(D).toHaveCount(1); await expect(D).toContainText('Un'); await page.keyboard.press('Escape'); await expect(D).toHaveCount(0); await expect(p).toHaveClass(/on/);
  await page.keyboard.press('Escape'); await expect(p).not.toHaveClass(/on/);
});

// ───────── 19. « Suivi flotte » sans les documents ─────────
const f = 'fait', COMPLET = { vehicules: [V(1)], documents: [{ id: 'D1', vehiculeId: 'V1', type: 'etat-des-lieux', label: 'Entrée', url: 'societes/soc-a/edl.pdf', societe: S }, { id: 'D2', vehiculeId: 'V1', type: 'carte-grise', url: 'societes/soc-a/cg.pdf', societe: S }],
  app_settings: [{ id: S, rev: 0, data: { societe: { nom: S }, suiviFlotte: { V1: { km: f, edlp: f, cle: f, carb: f, badge: f, cond: f, tel: f, email: f, assur: f, leasing: f, edlr: f } } } }] };
const espionner = (page, id) => page.addInitScript((i) => { window.__vu = []; const lire = () => { const e = document.getElementById(i), t = e && e.textContent.trim(); if (t && window.__vu.at(-1) !== t) window.__vu.push(t); }; new MutationObserver(lire).observe(document, { childList: true, subtree: true, characterData: true }); }, id);
for (const horsLigne of [false, true]) test('« Suivi flotte » ' + (horsLigne ? 'hors ligne' : 'base en panne') + ' avec une copie : « — », jamais « 0 / 1 », puis la vraie valeur au retour', async ({ page, context }) => {
  test.setTimeout(90000); await espionner(page, 'kpi-suivi'); if (horsLigne) await page.addInitScript(() => { Object.defineProperty(navigator, 'onLine', { get: () => !sessionStorage.essaiHL }); });
  const base = await ouvrir(page, context, '/dashboard.html', { tables: COMPLET }), k = page.locator('#kpi-suivi'), sous = page.locator('#kpi-suivi-delta'); await expect(k).toHaveText('1 / 1'); await expect(sous).toContainText('à jour');
  base.panne(true); await page.evaluate((h) => { if (h) sessionStorage.essaiHL = '1'; }, horsLigne); await page.reload(); await expect(page.locator('#kpi-vehicules')).toHaveText('1', { timeout: 12000 }); await expect(k).toHaveText('—', { timeout: 12000 }); await expect(sous).toHaveText('non disponible'); await page.waitForTimeout(9000);
  await expect(k).toHaveText('—'); base.panne(false); await page.evaluate(() => { delete sessionStorage.essaiHL; window.dispatchEvent(new Event('online')); }); await expect(k).toHaveText('1 / 1', { timeout: 45000 });
  expect((await page.evaluate(() => window.__vu)).filter((t) => !['…', '—', '1 / 1'].includes(t))).toEqual([]);
});
const caseSuivi = (page, col) => page.locator('.suivi-cell[data-veh="V1"][data-col="' + col + '"]');
test('Alertes → Suivi de la flotte : « … » pendant la lecture des documents, « non disponible » après un échec, cases neutres dans les deux cas', async ({ page, context }) => {
  const ratees = []; page.on('console', (m) => { if (/FP\.db\.select documents/.test(m.text())) ratees.push(m.text().slice(0, 300)); });   // lecture réellement en erreur
  const sansDocs = { ...COMPLET, app_settings: [{ id: S, rev: 0, data: { societe: { nom: S }, suiviFlotte: { V1: { km: f, cle: f, carb: f, badge: f, cond: f, tel: f, email: f, leasing: f } } } }] }, h = page.locator('#suivi-flotte');
  const neutres = async () => { for (const c of ['edlp', 'edls', 'cg', 'assur', 'edlr']) await expect(caseSuivi(page, c), c).toHaveText(/—$/); await expect(caseSuivi(page, 'cle')).toHaveText(/✓$/); await expect(h).not.toContainText(/\d \/ 1|✓ complet|À compléter \(/); };
  await page.addInitScript(() => { window.__vu = []; new MutationObserver(() => { const e = document.getElementById('suivi-flotte'); if (e && /non disponible/.test(e.textContent)) window.__vu.push(1); }).observe(document, { childList: true, subtree: true }); });
  const base = await ouvrir(page, context, '/pages/notifications.html?tab=suivi', { tables: sansDocs, delai: { documents: 2500 } }); await expect(h).toContainText('…'); await neutres();
  await expect(h).toContainText('0 / 1 complets', { timeout: 10000 }); if (!ratees.length) expect(await page.evaluate(() => window.__vu.length), 'jamais « non disponible » si la lecture réussit').toBe(0); else console.warn('lecture des documents en erreur pendant ce test :', ratees[0]);
  await expect(caseSuivi(page, 'edls')).toHaveText(/✓$/); await expect(caseSuivi(page, 'cg')).toHaveText(/✓$/); await expect(caseSuivi(page, 'edlp')).toHaveText(/✗$/);
  base.tables.documents = null; await page.reload(); await expect(h).toContainText('— non disponible', { timeout: 10000 }); await neutres();
  base.tables.documents = COMPLET.documents; base.tables.app_settings = COMPLET.app_settings; await page.reload(); await expect(h).toContainText('1 / 1 complets', { timeout: 15000 }); await expect(h).toContainText('✓ complet');
});
test('fiche plein écran, tout en bas : l\'assistant, « + » et « remonter » ne recouvrent aucun bouton, même sur son bord', async ({ baseURL }, info) => {
  await avecBarres({ baseURL }, info, { width: 1366, height: 768 }, async (page, context) => {
    await ouvrir(page, context, '/pages/vehicules.html'); await page.click('.veh-appcard[data-id="V1"]'); await expect(page.locator('#drawer')).toHaveClass(/open/); await page.waitForTimeout(700); await page.evaluate(() => document.getElementById('drawer').scrollTo({ top: 1e6, behavior: 'instant' }));
    await expect(page.locator('#fp-asst-fab')).toHaveClass(/fp-ecarte/); await page.waitForTimeout(400);
    expect(await page.evaluate(() => [...document.querySelectorAll('#drawer-foot button, #drawer-body button, #drawer-body a[href]')].flatMap((b) => { const r = b.getBoundingClientRect(); if (!r.width || r.top < 0 || r.bottom > innerHeight) return []; return [r.left + 1, r.left + 12, r.right - 2].filter((x) => { const e = document.elementFromPoint(x, r.top + r.height / 2); return e && e.closest('#fp-asst-fab, #fp-fab, #fp-totop'); }).map(() => b.textContent.trim()); }))).toEqual([]);
    // « remonter », écarté à gauche : il répond sur tout ce qu'on en voit, et la fiche reste ouverte.
    const h = page.locator('#fp-totop'), b = await h.boundingBox(); expect(b.x).toBeLessThan(0); expect(b.x + b.width).toBeGreaterThan(15);
    for (const x of [1, 8, Math.floor(b.x + b.width) - 2]) for (const attente of [0, 350]) {
      await page.mouse.move(700, 300); await page.evaluate(() => { document.activeElement.blur(); document.getElementById('drawer').scrollTo({ top: 1e6, behavior: 'instant' }); }); await page.waitForTimeout(500);
      await page.mouse.move(x, b.y + b.height / 2); await page.waitForTimeout(attente); await page.mouse.down(); await page.waitForTimeout(40); await page.mouse.up(); await expect.poll(() => position(page, '#drawer'), { message: x + ' px, ' + attente + ' ms' }).toBe(0);
    }
    await expect(page.locator('#drawer')).toHaveClass(/open/);
  });
});
for (const [ecran, viewport] of [['ordinateur', { width: 1366, height: 768 }], ['téléphone', { width: 390, height: 844 }]]) test('l\'assistant s\'utilise par-dessus une fiche, ' + ecran + ' : elle reste ouverte, Échap ferme l\'assistant puis la fiche', async ({ page, context }) => {
  await page.setViewportSize(viewport); await ouvrir(page, context, '/pages/vehicules.html'); await page.click('.veh-appcard[data-id="V1"]'); const fiche = page.locator('#drawer'), a = page.locator('#fp-asst-panel'); await expect(fiche).toHaveClass(/open/); await page.waitForTimeout(700);
  const cliquerFab = async () => { const b = await page.locator('#fp-asst-fab').boundingBox(); await page.mouse.click(Math.min(b.x + 8, viewport.width - 3), b.y + b.height / 2); };
  await cliquerFab(); await expect(a).toBeVisible(); await expect(fiche).toHaveClass(/open/); await expect(page.locator('#fp-asst-input')).toBeFocused();
  await page.keyboard.type('Combien de véhicules'); await expect(page.locator('#fp-asst-input')).toHaveValue('Combien de véhicules'); await page.keyboard.press('Enter'); await expect(a.locator('.fp-asst-bulle').last()).not.toHaveText('…', { timeout: 15000 });
  await a.locator('.fp-asst-chip').first().click(); await expect(a.locator('.fp-asst-u')).toHaveCount(2); await a.locator('.fp-asst-hd').click({ position: { x: 60, y: 12 } }); await page.click('#fp-asst-exp'); await page.click('#fp-asst-exp'); await expect(fiche).toHaveClass(/open/);
  await page.keyboard.press('Escape'); await expect(a).toBeHidden(); await expect(fiche).toHaveClass(/open/);
  await page.waitForTimeout(300); await cliquerFab(); await expect(a).toBeVisible(); await page.click('#fp-asst-x'); await expect(a).toBeHidden(); await expect(fiche).toHaveClass(/open/); await page.keyboard.press('Escape'); await expect(fiche).not.toHaveClass(/open/);
});
test('« + » par-dessus une fiche : son menu s\'ouvre, la fiche reste', async ({ page, context }) => {
  await page.setViewportSize({ width: 1366, height: 768 }); await ouvrir(page, context, '/pages/vehicules.html'); await page.click('.veh-appcard[data-id="V1"]'); await page.waitForTimeout(700); await page.click('#fp-fab-btn'); await expect(page.locator('#fp-fab')).toHaveClass(/open/); await expect(page.locator('#drawer')).toHaveClass(/open/);
});
