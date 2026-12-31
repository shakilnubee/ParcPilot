// AUDIT DU 31/12 — A20 (assistant entier et touchable sur téléphone), V07 (rien ne se déplace sous le doigt) et V06 (textes lisibles). Données 100 % inventées (plaques « Z… »).
import { test, expect } from '@playwright/test';
import { flotteFictive } from './fixtures/flotte-fictive.js';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const prete = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 });
const REGLAGES = { app_settings: [{ id: 'PXP', data: { societe: { nom: 'PXP' } } }] };
let erreurs; test.beforeEach(({ page }) => { erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message)); }); test.afterEach(() => { expect(erreurs, 'erreurs JavaScript').toEqual([]); });

/** Ce qui ne va pas avec le bouton de l'assistant à cet instant : hors écran, inaccessible, ou posé sur un bouton de la page. */
const defauts = (page) => page.evaluate(() => {
  const f = document.getElementById('fp-asst-fab'), r = f.getBoundingClientRect(), W = document.documentElement.clientWidth, out = [];
  if (r.left < 0 || r.top < 0 || r.right > W || r.bottom > innerHeight) out.push('hors écran : ' + [r.left, r.top, r.right, r.bottom].map(Math.round) + ' pour ' + W + ' x ' + innerHeight);
  for (const [x, y] of [[.5, .5], [.5, .08], [.5, .92], [.08, .5], [.92, .5]]) { const e = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y); if (!e || !f.contains(e)) out.push('ne répond pas en ' + x + ' ; ' + y); }
  document.querySelectorAll('a[href], button, input, select, textarea, summary, [role="button"], [data-nav-href]').forEach((el) => {
    if (f.contains(el)) return; const b = el.getBoundingClientRect(); if (!b.width || !b.height || b.width * b.height > 40000) return;
    const w = Math.min(b.right, r.right) - Math.max(b.left, r.left), h = Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top); if (w < 6 || h < 6) return;
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2; if (w * h <= .15 * b.width * b.height && !(cx > r.left && cx < r.right && cy > r.top && cy < r.bottom)) return;   // le bout d'une ligne entière
    f.style.visibility = 'hidden'; const dessous = document.elementFromPoint(Math.max(b.left, r.left) + w / 2, Math.max(b.top, r.top) + h / 2); f.style.visibility = '';
    if (dessous && el.contains(dessous)) out.push('posé sur « ' + (el.innerText || el.title || el.id).trim().slice(0, 30) + ' »');
  });
  return out;
});
const ECRANS = [[320, 568], [360, 740], [390, 844], [430, 932], [568, 320], [740, 360], [844, 390], [932, 430]];
for (const p of ['vehicules', 'amendes', 'factures', 'conducteurs', 'notifications', 'entretiens']) test('assistant sur téléphone, ' + p + ' : entier, touchable et sur aucun bouton, debout et couché', async ({ browser, baseURL }) => {
  test.setTimeout(110000);
  const c = await browser.newContext({ baseURL, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), page = await c.newPage(), haut = [];
  await installerFausseBase(c, { active: 'PXP', tables: { ...flotteFictive('PXP'), ...REGLAGES } }); await page.goto('/pages/' + p + '.html'); await prete(page); await page.waitForTimeout(900);
  for (const [width, height] of ECRANS) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(300);
    const total = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    for (const part of [0, .2, .55, .9, 1]) {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), total * part); await page.waitForTimeout(400);
      let r = await defauts(page); for (let n = 0; r.length && n < 4; n++) { await page.waitForTimeout(350); r = await defauts(page); }   // machine lente : on le laisse se poser
      haut.push(...r.map((t) => width + 'x' + height + ' à ' + Math.round(part * 100) + ' % : ' + t));
    }
  }
  expect(haut).toEqual([]);
  const b = await page.locator('#fp-asst-fab').boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await expect(page.locator('#fp-asst-panel')).toBeVisible(); await c.close();
});

// ───────── V07 : la fiche ouverte est celle qu'on vise ─────────
for (const [p, sel] of [['vehicules', '#veh-cartes .cc-rail'], ['conducteurs', '#drivers-grid .cc-rail']]) test('cartes ' + p + ' : la liste redessinée en arrière-plan garde la même carte sous le doigt', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installerFausseBase(context, { active: 'PXP', tables: { ...flotteFictive('PXP'), app_settings: [{ id: 'PXP', data: { societe: { nom: 'PXP' } } }] } });
  await page.goto('/pages/' + p + '.html'); await prete(page); await page.waitForTimeout(1200); if (p === 'vehicules') await page.click('#vv-cards'); await expect(page.locator(sel).first()).toBeVisible();
  const sous = () => page.evaluate((q) => { const r = [...document.querySelectorAll(q)].find((x) => x.scrollWidth > x.clientWidth + 300), b = r.getBoundingClientRect(), c = document.elementFromPoint(150, Math.min(b.top + b.height / 2, innerHeight - 200)).closest('.veh-appcard, .cc-card'); return c && c.textContent.replace(/\s+/g, ' ').trim(); }, sel);
  const premiere = await sous();
  await page.evaluate((q) => { const r = [...document.querySelectorAll(q)].find((x) => x.scrollWidth > x.clientWidth + 300); r.scrollIntoView({ block: 'center', behavior: 'instant' }); r.scrollTo({ left: 520, behavior: 'instant' }); }, sel); await page.waitForTimeout(500);
  const visee = await sous(); expect(visee).toBeTruthy(); expect(visee).not.toBe(premiere);
  await page.evaluate((q) => { document.querySelector(q).__ancienne = 1; document.dispatchEvent(new CustomEvent('fp:data-ready')); }, sel); await page.waitForTimeout(700);
  expect(await page.evaluate((q) => !document.querySelector(q).__ancienne, sel), 'la liste a bien été redessinée').toBe(true); expect(await sous(), 'même carte après le nouveau dessin').toBe(visee);
});

// ───────── V06 : textes lisibles (rapport de contraste d'au moins 4,5:1) ─────────
/** Le plus faible rapport de contraste entre le texte et son fond réel (transparences et dégradés compris), pour chaque élément visible. */
const contrastes = (page, sels) => page.evaluate((liste) => {
  const cx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; }, sur = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3]));
  const lum = (c) => { const [r, v, b] = c.map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * v + .0722 * b; }, rapport = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  return Object.fromEntries(liste.map((q) => { const E = [...document.querySelectorAll(q)].filter((e) => e.offsetWidth && e.textContent.trim()); if (!E.length) return [q, 'absent'];
    return [q, Math.min(...E.map((e) => { const pile = [];
      for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x), g = s.backgroundImage.includes('gradient') && s.backgroundImage.match(/(rgba?|color)\([^)]*\)/g); if (g) { pile.push(g.map(rgba)); if (g.every((c) => rgba(c)[3] === 1)) break; } const b = rgba(s.backgroundColor); pile.push([b]); if (b[3] === 1) break; }
      return Math.min(...[0, 99].map((i) => { const f = pile.reduceRight((acc, l) => sur(l[Math.min(i, l.length - 1)], acc), [255, 255, 255]); return rapport(sur(rgba(getComputedStyle(e).color), f), f); })); }))]; }));
}, sels);
for (const [ecran, viewport] of [['téléphone', { width: 390, height: 844 }], ['ordinateur', { width: 1366, height: 768 }]]) test('contraste, ' + ecran + ' : bandeau, nom de la société, chiffres, badges et gris restent lisibles', async ({ page, context }) => {
  test.setTimeout(60000); await page.setViewportSize(viewport); await installerFausseBase(context, { profil: compte('PXP', 'admin'), tables: { ...flotteFictive('PXP'), ...REGLAGES } });
  for (const [url, sels] of [['/dashboard.html', ['#fp-upsell div > div', '#fp-upsell b', '#soc-name-badge', '.kpi-value', '.kpi-delta', '.badge-ok', '.badge-warn', '.text-slate-500']], ['/pages/vehicules.html', ['.veh-st .badge', '.kpi-value']], ['/pages/amendes.html', ['.kpi-value', '.badge-ok', '.text-slate-400']], ['/pages/conducteurs.html', ['.cc-amende', '.text-slate-400']]]) {
    await page.goto(url); await prete(page); await page.waitForTimeout(1500); if (url.includes('vehicules')) await page.click('#vv-cards'); const r = await contrastes(page, sels);
    if (process.env.CAPTURES) await page.screenshot({ path: process.env.CAPTURES + '/' + ecran + url.replace(/\W/g, '_') + '.png' });
    expect(Object.entries(r).filter(([, v]) => !(v >= 4.5)).map(([k, v]) => url + ' ' + k + ' : ' + v)).toEqual([]);
  }
});
