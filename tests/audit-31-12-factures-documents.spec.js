// AUDIT DU 31/12 — A05 : un fichier stocké est PRIVÉ. Toute ouverture (aperçu, clic, molette, clic droit, e-mail) passe par une adresse signée,
// jamais par l'adresse « publique » enregistrée dans la fiche, qui répond toujours 404. Données et adresses 100 % inventées.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const S = 'SOC-A', HOTE = 'https://exemple-invente.supabase.co/storage/v1/object/', PUBLIC = (f) => HOTE + 'public/scans/' + S + '/' + f, jeton = (dans) => 'x.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + dans })).toString('base64') + '.y';
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const pdf = () => { const o = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>']; let t = '%PDF-1.4\n'; const p = o.map((x, i) => { const d = t.length; t += (i + 1) + ' 0 obj' + x + 'endobj\n'; return d; }), x = t.length; return Buffer.from(t + 'xref\n0 4\n0000000000 65535 f \n' + p.map((d) => String(d).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer<</Size 4/Root 1 0 R>>\nstartxref\n' + x + '\n%%EOF'); };
const TABLES = {
  vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', societe: S }],
  conducteurs: [{ key: 'bob', name: 'Bob', prenom: 'Bob', manuel: true, societe: S, permisUrl: PUBLIC('permis.pdf') }],
  factures: [{ id: 'F1', type: 'entretien', date: '2026-11-02', vehiculeImmat: 'ZZ-101-ZZ', fournisseur: 'Garage Exemple', numeroFacture: 'N1', montantTTC: 13.76, fileId: PUBLIC('facture.pdf'), societe: S },
    { id: 'F2', type: 'note-frais', source: 'note-frais', date: '2026-11-03', description: 'Repas', montantTTC: 24.5, fileId: PUBLIC('note.pdf'), societe: S }],
};
let publiques;
/** Stockage imité comme le vrai : l'adresse publique répond 404, l'adresse signée répond le fichier tant qu'elle n'est pas expirée. */
async function ouvrir(page, context, chemin) {
  publiques = []; await installerFausseBase(context, { profil: compte(S, 'admin'), active: S, tables: TABLES });
  await context.route(HOTE + '**', (r) => {
    const u = new URL(r.request().url()), t = u.searchParams.get('token'), ok = u.pathname.includes('/object/sign/') && t && JSON.parse(Buffer.from(t.split('.')[1], 'base64')).exp * 1000 > Date.now();
    if (u.pathname.includes('/object/public/')) publiques.push(u.pathname);
    return ok ? r.fulfill({ contentType: /gif/.test(u.pathname) ? 'image/gif' : 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: /gif/.test(u.pathname) ? GIF : pdf() })
      : r.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"statusCode":"404","error":"Bucket not found","message":"Bucket not found"}' });
  });
  await page.goto(chemin); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement && FP.supabase, null, { timeout: 20000 });
  await page.evaluate(({ h, j }) => {
    window.__etat = 'ok';
    FP.supabase.storage.from = (seau) => ({ createSignedUrl: async (c) => {
      if (window.__etat === 'coupe') throw new TypeError('Failed to fetch');
      return /absent/.test(c) ? { data: null, error: { message: 'Object not found', statusCode: '404' } } : { data: { signedUrl: h + 'sign/' + seau + '/' + c + '?token=' + j }, error: null };
    } });
  }, { h: HOTE, j: jeton(600) });
  await page.waitForTimeout(400);
}
/** Ce que l'onglet ouvert montre : jamais la réponse d'erreur du stockage. */
const nouvelOnglet = async (context, faire) => { const [o] = await Promise.all([context.waitForEvent('page'), faire()]); await o.waitForTimeout(900); return o; };

test('facture : l\'aperçu de la fiche se charge avec une adresse signée', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html'); await page.evaluate(() => { const h = document.createElement('div'); h.id = 'essai'; h.innerHTML = FP.docReviewHostHTML(FP_DATA.factures.find((f) => f.id === 'F1').fileId, { label: 'Facture' }); document.body.appendChild(h); FP.mountDocReviewHosts(h); });
  await expect(page.locator('#essai canvas, #essai iframe.fpdr-pdf[src^="blob:"]').first()).toBeVisible({ timeout: 15000 });   // iframe = repli prévu quand la bibliothèque PDF (Internet) ne répond pas
  expect(publiques).toEqual([]);
});
for (const [nom, chemin, lien] of [['permis d\'un conducteur', '/pages/conducteurs.html?cond=bob', 'a[href*="permis.pdf"]'], ['justificatif d\'une note de frais', '/pages/factures.html?tab=notesfrais', '#nf-tbody a[href*="note.pdf"]']]) test(nom + ' : clic, Ctrl + clic, molette et clic droit ouvrent le document', async ({ page, context }) => {
  await ouvrir(page, context, chemin); const l = page.locator(lien).first(); await expect(l).toBeVisible();
  for (const o of [{}, { modifiers: ['Control'] }, { button: 'middle' }]) { const t = await nouvelOnglet(context, () => l.click(o)); expect(t.url(), JSON.stringify(o)).not.toContain('/object/public/'); expect(await t.content()).not.toContain('Bucket not found'); await t.close(); }
  // clic droit → « ouvrir dans un nouvel onglet » : le navigateur suit le href du lien au moment du clic
  await page.mouse.move(0, 0); await l.hover(); await expect(l).toHaveAttribute('href', /\/object\/sign\/scans\//); expect(publiques, 'aucun appel à l\'adresse publique').toEqual([]);
});
test('document absent : message clair, onglet refermé ; connexion coupée : on dit de réessayer, pas de supprimer la ligne', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html'); await page.evaluate(() => { window.__m = []; FP.notifyError = (m) => __m.push(m); });
  const u = PUBLIC('absent.pdf'), n = context.pages().length;
  for (const f of ['openScan', 'openPdf']) { await page.evaluate(([f, u]) => FP[f](u), [f, u]); await page.waitForTimeout(500); }
  expect(await page.evaluate(() => __m.length)).toBe(2); expect(await page.evaluate(() => __m.every((m) => /introuvable/.test(m)))).toBe(true); expect(context.pages().length).toBe(n);
  await page.evaluate((u) => { __m.length = 0; window.__etat = 'coupe'; FP.openScan(u); }, PUBLIC('facture.pdf')); await page.waitForTimeout(500);
  const m = await page.evaluate(() => __m.join()); expect(m).toContain('réessaie'); expect(m).not.toMatch(/[Ss]upprime la ligne/);
  // survol d'un lien vers un fichier absent : il n'ouvre plus l'adresse brute, il affiche le message
  await page.evaluate((u) => { window.__etat = 'ok'; __m.length = 0; document.body.insertAdjacentHTML('beforeend', '<a id="abs" style="position:fixed;top:0;left:0;z-index:99999" target="_blank" href="' + u + '">Voir</a>'); }, u);
  await page.locator('#abs').hover(); await expect(page.locator('#abs')).not.toHaveAttribute('href', /.*/); await page.locator('#abs').click(); await page.waitForTimeout(700); expect(await page.evaluate(() => __m.join())).toContain('introuvable'); expect(publiques).toEqual([]);
});
test('image : adresse signée expirée renouvelée, et balise réutilisée pour un autre document', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html');
  await page.evaluate((u) => document.body.insertAdjacentHTML('beforeend', '<img id="im" src="' + u + '">'), HOTE + 'sign/scans/' + S + '/a.gif?token=' + jeton(-60));
  const vue = () => page.waitForFunction(() => { const i = document.getElementById('im'); return i && i.naturalWidth === 1 && /\/sign\//.test(i.src); }, null, { timeout: 5000 });
  await vue(); await page.evaluate((u) => { document.getElementById('im').src = u; }, PUBLIC('b.gif')); await vue(); await expect(page.locator('#im')).toHaveAttribute('src', /sign\/scans\/SOC-A\/b\.gif/);
});
test('e-mail : pièce jointe signée ; pièce absente = erreur claire, rien ne part avec une adresse qui ne s\'ouvre pas', async ({ page, context }) => {
  await ouvrir(page, context, '/pages/factures.html');
  const r = await page.evaluate(async ([ok, abs]) => ({ ok: await FP.prepareMailAttachments([{ filename: 'f.pdf', path: ok }]), ko: await FP.prepareMailAttachments([{ filename: 'g.pdf', path: abs }]).then((x) => JSON.stringify(x), (e) => 'REFUS ' + e.message) }), [PUBLIC('facture.pdf'), PUBLIC('absent.pdf')]);
  expect(r.ok[0].path).toContain('/object/sign/'); expect(r.ko).toMatch(/^REFUS .*g\.pdf.*introuvable/);
});
