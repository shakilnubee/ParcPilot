// AUDIT DU 31/12 — relecture : documents (vieux téléphones, horloge fausse, nom du fichier, lien réutilisé, fichier absent), montants lus en texte,
// date d'un constat, relance km sur une grande base. Données, adresses et fichiers 100 % inventés.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const S = 'SOC-A', HOTE = 'https://exemple-invente.supabase.co/storage/v1/object/', PUBLIC = (f) => HOTE + 'public/scans/' + S + '/' + f, jeton = (dans) => 'x.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + dans })).toString('base64') + '.y';
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'), SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9"/></svg>'), PDF = Buffer.from('%PDF-1.4\ninvente');
const TYPES = { gif: ['image/gif', GIF], svg: ['image/svg+xml', SVG], pdf: ['application/pdf', PDF], docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', Buffer.from('PK invente')], xlsx: ['application/octet-stream', Buffer.from('PK invente')] };
async function ouvrir(page, context, chemin, duree = 600) {
  await installerFausseBase(context, { profil: compte(S, 'admin'), active: S, tables: { vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', societe: S }], conducteurs: [], factures: [] } });
  await context.route(HOTE + '**', (r) => {
    const u = new URL(r.request().url()), h = { 'access-control-allow-origin': '*' }, [contentType, body] = TYPES[u.pathname.split('.').pop()] || TYPES.pdf;
    return u.pathname.includes('/object/sign/') ? r.fulfill({ contentType, headers: h, body }) : r.fulfill({ status: 404, contentType: 'application/json', headers: h, body: '{"error":"Bucket not found"}' });
  });
  await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement && FP.supabase, null, { timeout: 20000 });
  await page.evaluate(({ h, j }) => {
    window.__m = []; window.__signes = []; FP.notifyError = (m) => __m.push(m);
    FP.supabase.storage.from = (seau) => ({ createSignedUrl: async (c) => { __signes.push(c); return /absent/.test(c) ? { data: null, error: { message: 'Object not found', statusCode: '404' } } : { data: { signedUrl: h + 'sign/' + seau + '/' + c + '?n=' + __signes.length + '&token=' + j }, error: null }; } });
  }, { h: HOTE, j: jeton(duree) });
}

test('photo saine acceptée sur un vieux téléphone, SVG accepté, fausse photo toujours refusée', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html');
  const lire = () => page.evaluate(async ([gif, svg]) => { const o = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), F = (b, n, type) => FP.fichierIllisible(new File([b], n, { type }));
    return [await F(o(gif), 'a.gif', 'image/gif'), await F(o(svg), 'a.svg', 'image/svg+xml'), await F('pas une image', 'a.jpg', 'image/jpeg')]; }, [GIF.toString('base64'), SVG.toString('base64')]);
  expect(await lire()).toEqual(['', '', expect.stringContaining('abîmé')]);
  await page.evaluate(() => { window.createImageBitmap = undefined; }); expect(await lire(), 'sans createImageBitmap').toEqual(['', '', expect.stringContaining('abîmé')]);
});
test('horloge de l\'appareil en avance : une image privée n\'est signée qu\'une fois', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html', -7200);   // vue de l'appareil, toute adresse obtenue semble déjà expirée
  await page.evaluate((u) => { __signes.length = 0; document.body.insertAdjacentHTML('beforeend', '<img id="im" src="' + u + '">'); }, PUBLIC('a.gif')); await page.waitForTimeout(1200);
  expect(await page.evaluate(() => [__signes.length, document.getElementById('im').naturalWidth])).toEqual([1, 1]);
  await page.evaluate((u) => { document.getElementById('im').src = u; }, PUBLIC('b.gif')); await page.waitForTimeout(600); expect(await page.evaluate(() => __signes)).toEqual([S + '/a.gif', S + '/b.gif']);
});
for (const ext of ['docx', 'xlsx', 'pdf']) test('« Télécharger le document » garde l\'extension : ' + ext, async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html');
  const nom = await page.evaluate(async (u) => { let html = ''; const w = { document: { open() { html = ''; }, write(h) { html += h; }, close() {}, body: {} }, set location(x) {} }; Object.defineProperty(w.document, 'documentElement', { get: () => ({ set innerHTML(h) { html = h; } }) });
    FP._openBlobTab(w, await FP.signedScanUrlStrict(u)); for (let i = 0; i < 40 && !/download=/.test(html); i++) await new Promise((r) => setTimeout(r, 50)); return (/download="([^"]+)"/.exec(html) || [])[1]; }, PUBLIC('x.' + ext));
  expect(nom).toBe('document.' + ext);
});
test('lien vers un fichier absent, réutilisé pour un autre document : c\'est le nouveau qui s\'ouvre', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html');
  await page.evaluate((u) => document.body.insertAdjacentHTML('beforeend', '<a id="l" style="position:fixed;top:0;left:0;z-index:99999" target="_blank" href="' + u + '">Voir</a>'), PUBLIC('absent.pdf'));
  const l = page.locator('#l'); await l.hover(); await expect(l).toHaveAttribute('data-doc-url', /absent/);
  await page.evaluate((u) => { document.getElementById('l').href = u; }, PUBLIC('present.pdf')); await expect(l).not.toHaveAttribute('data-doc-url', /.*/);
  await page.mouse.move(400, 400); await l.hover(); await expect(l).toHaveAttribute('href', /\/object\/sign\/scans\/SOC-A\/present\.pdf/);
});
test('contenu d\'un document : jamais la réponse d\'erreur du stockage', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html');
  expect(await page.evaluate(async ([ok, abs]) => [(await FP.lireDoc(ok)).type, await FP.lireDoc(abs).then(() => 'lu', (e) => e.message)], [PUBLIC('a.pdf'), PUBLIC('absent.pdf')])).toEqual(['application/pdf', expect.stringContaining('introuvable')]);
});
test('pages : plus aucun contenu de document lu sans vérifier la réponse, ni téléchargement par une adresse brute', () => {
  for (const p of ['sinistres', 'vehicules']) { const code = readFileSync('pages/' + p + '.html', 'utf8'); expect(code.match(/await \(await fetch\(|const resp = await fetch\(u\); const blob/g), p).toBeNull(); expect(code, p).not.toMatch(/a\.href = su \|\| u/); }
});

const lectures = (page, o) => page.evaluate((o) => { FP.uploadScan = async (f) => 'https://exemple.test/' + f.name; FP.fichierIllisible = async () => ''; FP.scanIA = async (f, type) => (type === 'facture' ? o[f.name] || null : null); }, o);
const TEXTES = { 'somme.pdf': { date: '2026-11-04', fournisseur: 'Garage Exemple', numeroFacture: 'A1', montantHT: 100, montantTVA: 20 }, 'texte.pdf': { date: '2026-11-05', fournisseur: 'Garage Exemple', numeroFacture: 'A2', montantTTC: '123,45' }, 'rien.pdf': { date: '2026-11-06', fournisseur: 'Garage Exemple' } }, FICHIERS = Object.keys(TEXTES).map((name) => ({ name, mimeType: 'application/pdf', buffer: PDF }));
const ttc = (page) => page.evaluate(() => FP_DATA.factures.map((f) => f.montantTTC).sort());
test('Sinistre par sa facture : HT + TVA sans TTC, et montants écrits en texte, sont acceptés ; sans montant, refusé', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/sinistres.html'); await lectures(page, TEXTES); await page.setInputFiles('#sin-facture-file', FICHIERS);
  await expect(page.locator('#sin-facture-status')).toContainText('2 facture(s) sinistre ajoutée(s)'); await expect(page.locator('#sin-facture-status')).toContainText('rien.pdf : il manque'); expect(await ttc(page)).toEqual([120, 123.45]);
});
test('scanner : même règle pour les montants ; un constat enregistre une date utilisable', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/scanner.html'); await page.waitForFunction(() => window.FP2 && FP2.save);
  const r = await page.evaluate(async () => { const M = (type, o) => ({ type_document: type, champs: Object.entries(o).map(([champ, v]) => ({ champ, valeur_normalisee: v, valeur_brute: v, niveau_confiance: 'eleve' })) }), F = (o) => M('facture_achat', { date: '2026-11-04', fournisseur: 'Garage Exemple', ...o });
    const a = F({ numero: 'S1', montantHT: 100, montantTVA: 20 }), b = F({ numero: 'S2', montantTTC: '123,45' }), c = M('sinistre', { date: '02/11/2026', immat: 'ZZ-101-ZZ', circonstances: 'Choc arrière' }), manque = [a, b, F({})].map((x) => FP2.manque(x, {}));
    for (const x of [a, b, c]) await FP2.save(x, {}, {}); return { manque, ttc: FP_DATA.factures.filter((f) => f.type !== 'sinistre').map((f) => f.montantTTC).sort(), date: FP_DATA.factures.filter((f) => f.type === 'sinistre').map((f) => f.date) }; });
  expect(r).toEqual({ manque: [[], [], ['le montant TTC']], ttc: [120, 123.45], date: ['2026-11-02'] });
});

// ───── Relance km (vrai code du serveur, sans réseau, envois simulés) ─────
async function relance(info) {
  const copie = info.outputPath('km-relance.ts'), D = path.resolve('supabase/functions/km-relance'); writeFileSync(info.outputPath('package.json'), '{"type":"module"}');
  writeFileSync(copie, readFileSync(path.join(D, 'index.ts'), 'utf8').replace(/from "([^"]+)"/g, (m, x) => (/^\./.test(x) ? 'from ' + JSON.stringify(pathToFileURL(path.resolve(D, x)).href) : m)));
  let f; globalThis.Deno = { env: { get: (k) => (/URL/.test(k) ? 'https://base.test' : 'x') }, serve: (x) => { f = x; } }; await import(pathToFileURL(copie).href); return f;
}
test('relance km : base qui coupe à 1 000 lignes, tout est lu ; une page manquante = historique illisible', async ({}, info) => {
  const f = await relance(info), vraiFetch = globalThis.fetch, J = (n) => new Date(Date.now() - n * 864e5).toISOString(), P = (id, veh_id, debut) => ({ id, societe: 'SOC-B', veh_id, debut });
  const base = { app_settings: [{ id: 'SOC-B', data: { notif: { releveKmDebut: J(30).slice(0, 10), releveKmRelanceJours: 7 } } }], vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', societe: 'SOC-B', km: 1000, statut: 'actif', chauffeur: 'Alba Un' }],
    conducteurs: [{ key: 'alba-un', prenom: 'Alba', nom: 'Un', name: 'Alba Un', email: 'fiche@exemple.test', societe: 'SOC-B' }], km_requests: [{ id: 'r', vehicule_id: 'V1', plaque: 'ZZ-101-ZZ', societe: 'SOC-B', chauffeur: 'Alba Un', email: 'ancien@exemple.test', created_at: J(15), sent_at: J(15), expires_at: J(-6) }],
    // le véhicule a été redonné (à un homonyme) depuis la demande : cette ligne arrive après la millième
    vehicle_assignments: [...Array.from({ length: 1200 }, (_, i) => P(i + 1, 'autre' + i, '2025-01-01')), P(1201, 'V1', J(5).slice(0, 10))] };
  const lancer = async (panne) => {
    globalThis.fetch = async (u, o = {}) => {
      const url = new URL(String(u)), t = (/\/rest\/v1\/([a-z_]+)/.exec(url.pathname) || [])[1], L = (t && (!o.method || o.method === 'GET') && base[t]) || [], de = Number(url.searchParams.get('offset') || 0), n = Math.min(1000, Number(url.searchParams.get('limit') || 1000));
      if (panne && t === 'vehicle_assignments' && de > 0) return { ok: false, status: 500, headers: new Headers(), json: async () => ({}), text: async () => '' };
      return { ok: true, status: 200, headers: new Headers({ 'content-range': '0-0/' + L.length }), json: async () => L.slice(de, de + n), text: async () => '' };
    };
    try { const r = await f(new Request('https://f.test/', { method: 'POST', headers: { 'x-cron-secret': 'x' }, body: JSON.stringify({ dryRun: true }) })); const j = await r.json(); if (!j.details) throw new Error(r.status + ' ' + JSON.stringify(j)); return j.details.map((d) => [d.email, d.status]); } finally { globalThis.fetch = vraiFetch; }
  };
  try {
    expect(await lancer(false)).toEqual([['fiche@exemple.test', 'dry-run-relance']]);
    base.vehicle_assignments.pop(); expect(await lancer(false), 'pas redonné : même destinataire').toEqual([['ancien@exemple.test', 'dry-run-relance']]);
    expect(await lancer(true), 'deuxième page en panne').toEqual([['fiche@exemple.test', 'dry-run-relance']]);
  } finally { delete globalThis.Deno; }
});
