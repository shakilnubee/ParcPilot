// EXPORTS ET SÉPARATION DES SOCIÉTÉS — on lit le CONTENU des fichiers téléchargés (CSV, Excel, PDF, réglages) : tout ce qui est à la société ouverte y est, rien
// de l'autre n'y est. Le navigateur contient déjà les copies de l'autre société, et le CEO a le droit de tout lire : c'est à l'application de ne pas mélanger.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { inflateRawSync, inflateSync } from 'node:zlib';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const A = 'SOC-A', B = 'SOC-B', VIDE = 'SOC-V', MARQUE = { [A]: 'QQAQ', [B]: 'QQBQ' }, PLAQUES = { [A]: 'ZZ-81', [B]: 'ZZ-92' };
/** Mêmes numéros, mêmes noms de famille dans les deux sociétés : seule la marque les distingue. */
const lignes = (s) => { const m = MARQUE[s], p = (i) => PLAQUES[s] + i + '-ZZ', de = (o) => ({ ...o, societe: s });
  return {
    vehicules: [1, 2].map((i) => de({ id: s + '-V' + i, immat: p(i), marque: 'Fiat', modele: m, chauffeur: 'Bob ' + m, km: 1000, statut: i === 2 ? 'à vendre' : 'actif', groupes: i === 2 ? ['a-vendre'] : ['siege'], dateImmat: '2022-01-01', valeurAchat: 20000, carburant: 'Essence' })),
    conducteurs: [de({ key: 'bob-' + s, name: 'Bob ' + m, prenom: 'Bob', nom: m, manuel: true })],
    amendes: [de({ id: s + '-M1', date: '2026-11-02', annee: '2026', prenom: 'Bob', vehiculeImmat: p(1), numeroAvis: '8000000001', motif: 'Motif ' + m, montant: 35, statut: 'à payer' })],
    factures: ['entretien', 'sinistre'].map((type) => de({ id: s + '-F' + type, date: '2026-11-03', vehiculeImmat: p(1), fournisseur: 'Garage ' + m, numeroFacture: '0001', description: 'Pose ' + m, type, montantHT: 100, montantTVA: 20, montantTTC: 120 })),
    emprunts: [de({ id: s + '-E1', vehicule: 'Fiat ' + p(1), emprunteur: 'Bob ' + m, date_emprunt: '2026-12-01' })],
  }; };
const REGLAGES = (s) => ({ societe: { nom: s, siret: '1 ' + (MARQUE[s] || '') }, groupes: { siege: { label: 'Siège ' + (MARQUE[s] || ''), color: '#112233' } }, loueurs: MARQUE[s] ? [{ id: 'l1', nom: 'Loueur ' + MARQUE[s] }] : [], revisionFix1: true, revisionKmRefInit: true });
const tables = () => { const a = lignes(A), b = lignes(B); return { ...Object.fromEntries(Object.keys(a).map((t) => [t, [...a[t], ...b[t]]])), interventions: [], app_settings: [A, B, VIDE].map((id) => ({ id, data: REGLAGES(id) })) }; };
const restes = (client) => { const { emprunts, ...l } = lignes(A); return { ['fp_data_cache_v4_' + A]: { ...l, interventions: [] }, ['auto_flotte_settings_' + A]: REGLAGES(A), ['fp_emprunts_' + A]: emprunts, ...(client ? { fp_cache_uid: 'ancien', fp_last_uid: 'ancien' } : {}) }; };   // client : il prend la suite d'un autre compte

const PROFILS = { 'CEO dans SOC-B': { active: B, soc: B }, 'admin de SOC-B': { profil: compte(B, 'admin'), soc: B }, 'gestionnaire de SOC-B': { profil: compte(B), soc: B }, 'admin d\'une société vide': { profil: compte(VIDE, 'admin'), soc: VIDE } };
const PAGES = { vehicules: '#veh-export-mount', conducteurs: '#cond-io-mount', factures: '#fa-export-mount', amendes: '#am-export-mount', 'a-vendre': '#av-io-mount', entretiens: '#ent-io-mount', sinistres: '#sin-io-mount', statistiques: '#tco-export-mount', emprunts: '#emp-io-mount' };
const PRINCIPALES = ['vehicules', 'conducteurs', 'factures', 'amendes'];   // pour chaque profil ; les autres pages pour le CEO, le seul à qui la base donne tout
const attendre = (page) => page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 15000 });

// ---------- lecture des fichiers ----------
const excel = (b) => { let t = ''; for (let i = 0; i + 30 < b.length && b.readUInt32LE(i) === 0x04034b50;) { const n = b.readUInt32LE(i + 18), d = i + 30 + b.readUInt16LE(i + 26) + b.readUInt16LE(i + 28), c = b.subarray(d, d + n); t += b.readUInt16LE(i + 8) ? inflateRawSync(c) : c; i = d + n; } return t; };
const pdf = (b) => { let t = '', i = 0; const s = b.toString('latin1'); while ((i = s.indexOf('stream\n', i)) >= 0) { if (s.slice(i - 3, i) === 'end') { i += 7; continue; } const f = s.indexOf('endstream', i); let c = b.subarray(i + 7, f); try { c = inflateSync(c); } catch (e) { /* non compressé */ } t += [...c.toString('latin1').matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((m) => m[1]).join('\n') + '\n'; i = f + 9; } return t; };
const LIRE = { csv: (b) => b.toString('utf8'), xlsx: excel, pdf };
const etranger = (t) => (t.match(/.{0,40}(QQAQ|ZZ-?81\d-?ZZ|SOC-A).{0,20}/) || [''])[0];

async function exporter(page, mount, format) {
  await page.evaluate((m) => document.querySelector(m + ' .fp-export-btn').click(), mount); await page.waitForSelector('#fp-xc-ov .fp-xc-card'); await page.click('.fp-xc-card[data-fmt="' + format + '"]'); await page.evaluate(() => document.getElementById('fp-xc-all').click()); await page.waitForTimeout(250);
  const apercu = await page.locator('#fp-xc-ov').innerText(), bouton = page.locator('#fp-xc-do'), filtres = await page.evaluate(() => document.getElementById('fp-xc-ov').innerHTML);
  if (await bouton.isDisabled()) { await page.click('#fp-xc-close'); return { apercu: apercu + filtres, contenu: null }; }
  const attente = page.waitForEvent('download', { timeout: 15000 }); await bouton.click(); if (format === 'pdf') { await page.waitForSelector('#fp-prev-dl', { state: 'visible', timeout: 15000 }); await page.click('#fp-prev-dl'); }
  const d = await attente, contenu = LIRE[format](readFileSync(await d.path())); if (format === 'pdf') await page.click('#fp-prev-x'); await page.evaluate(() => { const o = document.getElementById('fp-xc-ov'); if (o && getComputedStyle(o).display !== 'none') document.getElementById('fp-xc-close').click(); }); await page.waitForTimeout(1250);   // anti double-clic du bouton Exporter
  return { apercu: apercu + filtres, contenu, nom: d.suggestedFilename() };
}

for (const [qui, { soc, ...o }] of Object.entries(PROFILS)) for (const [nom, mount] of Object.entries(PAGES)) if (PRINCIPALES.includes(nom) || o.active) test(`${nom} — ${qui} : CSV, Excel et PDF ne contiennent que sa société`, async ({ page, context }) => {
  test.setTimeout(60000); const base = await installerFausseBase(context, { ...o, tables: tables(), local: restes(!!o.profil) }), erreurs = []; page.on('pageerror', (e) => erreurs.push(e.message));
  await page.goto('/pages/' + nom + '.html'); await attendre(page); await page.waitForTimeout(500);
  for (const format of ['csv', 'xlsx', 'pdf']) {
    const r = await exporter(page, mount, format); expect(etranger(r.apercu), format + ' : fenêtre d\'export').toBe('');
    if (soc === VIDE) { expect((r.contenu || '').match(/QQ[AB]Q|ZZ-?\d{3}-?ZZ/), format + ' d\'une société vide').toBeNull(); continue; }
    expect(r.contenu, format + ' : un fichier est produit').toBeTruthy(); expect(etranger(r.nom + '\n' + r.contenu), format + ' : contenu du fichier').toBe(''); expect(r.contenu, format + ' : ses propres données y sont').toMatch(/QQBQ|ZZ-?92\d-?ZZ/);
  }
  expect(erreurs).toEqual([]); expect(base.journal().filter((e) => /ecriture|suppression/.test(e.op) && e.cible && e.cible !== soc)).toEqual([]);
});

for (const soc of [B, VIDE]) test(`réglages exportés par le CEO dans ${soc} : ceux de cette société seulement`, async ({ page, context }) => {
  await installerFausseBase(context, { active: soc, tables: tables(), local: restes() }); await page.goto('/pages/parametres.html'); await attendre(page); await page.click('#settings-tabs .set-tab[data-sec="donnees"]');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-all')]), t = readFileSync(await d.path(), 'utf8'); expect(etranger(d.suggestedFilename() + t)).toBe(''); expect(JSON.parse(t)._parcPilot.societe).toBe(soc); if (soc === B) expect(t).toContain('QQBQ'); else expect(t).not.toMatch(/QQ[AB]Q/);
});
for (const role of ['admin', 'gestionnaire']) test(`l'export des réglages et la sauvegarde ne sont pas proposés à un compte client (${role})`, async ({ page, context }) => {
  await installerFausseBase(context, { profil: compte(B, role), tables: tables(), local: restes(true) }); await page.goto('/pages/parametres.html'); await attendre(page); await page.waitForTimeout(400);
  await expect(page.locator('#settings-tabs .set-tab[data-sec="donnees"]')).toBeHidden(); await expect(page.locator('#btn-export-all')).toBeHidden(); await expect(page.locator('#btn-backup:visible')).toHaveCount(0);
});
