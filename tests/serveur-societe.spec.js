// Le VRAI code des fonctions serveur publiques, sans réseau : une demande dont on ne connaît pas la société est refusée, jamais donnée à PXP (28/12/2026).
// Fausse base, faux stockage, fausses notifications, aucun e-mail envoyé.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const FAUX = `const S = () => globalThis.SRV;
export const createClient = () => ({ auth: { getUser: async () => ({ data: { user: S().user } }), admin: { createUser: async () => (S().dejaCree ? { data: {}, error: { message: 'deja' } } : { data: { user: { id: 'neuf' } } }), updateUserById: async (i) => { S().comptes.push(i); return {}; }, deleteUser: async (i) => { S().comptes.push(i); return {}; } } }, rpc: async () => ({ data: null, error: {} }),
  storage: { from: () => ({ upload: async (p) => { S().fichiers.push(p); return { error: null }; }, getPublicUrl: (p) => ({ data: { publicUrl: 'https://x.test/' + p } }), createSignedUrls: async (L) => ({ data: L.map((p) => ({ signedUrl: 'https://x.test/s/' + p })) }), createSignedUrl: async (p) => ({ data: { signedUrl: 'https://x.test/s/' + p } }), download: async () => ({ data: null }) }) },
  from(t) { const q = { op: 'select', f: [], un: false }, p = {}; for (const op of ['insert', 'update', 'upsert', 'delete']) p[op] = (v) => { q.op = op; q.v = v; return p; };
    Object.assign(p, { select: () => p, eq: (c, v) => { q.f.push((r) => String(r[c]) === String(v)); return p; }, ilike: (c, v) => { q.f.push((r) => String(r[c] || '').includes(v.replace(/%/g, ''))); return p; }, maybeSingle: () => { q.un = true; return p; },
      then: (a, b) => Promise.resolve().then(() => { const T = (S().db[t] = S().db[t] || []), L = T.filter((r) => q.f.every((f) => f(r))); S().journal.push([q.op, t]);
        if (q.op === 'insert') T.push(...[].concat(structuredClone(q.v))); if (q.op === 'delete') S().db[t] = T.filter((r) => !L.includes(r)); if (q.op === 'update') L.forEach((r) => Object.assign(r, structuredClone(q.v))); return { data: q.un ? structuredClone(L[0]) || null : structuredClone(L), error: null }; }).then(a, b) });
    for (const m of ['order', 'limit', 'gte', 'lte', 'is', 'not', 'or', 'neq', 'in']) p[m] = () => p; return p; } });
export default { setVapidDetails() {}, sendNotification: async (s, b) => { S().push.push([s.endpoint, JSON.parse(b).title]); } };
export const PDFDocument = {}, StandardFonts = {}, rgb = () => 0;`;
const VUS = {}; const vraiFetch = globalThis.fetch;
async function charger(info, nom) {
  if (VUS[nom]) return VUS[nom]; const faux = info.outputPath('faux.mjs'), copie = info.outputPath(nom + '.ts'); writeFileSync(faux, FAUX); writeFileSync(info.outputPath('package.json'), '{"type":"module"}');
  const D = path.resolve('supabase/functions', nom), s = readFileSync(path.join(D, 'index.ts'), 'utf8').replace(/from "([^"]+)"/g, (m, x) => 'from ' + JSON.stringify(pathToFileURL(/^\./.test(x) ? path.resolve(D, x) : faux).href));
  writeFileSync(copie, s); let f; globalThis.Deno = { env: { get: (k) => ENV[k] }, serve: (x) => { f = x; } }; await import(pathToFileURL(copie).href); return (VUS[nom] = f);
}
const ENV = { SUPABASE_URL: 'https://base.test', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_ANON_KEY: 'x', VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'q', RESEND_API_KEY: 'r', KM_RELANCE_SECRET: 's', ANTHROPIC_API_KEY: 'a', GMAIL_OAUTH_CLIENT_ID: 'i', GMAIL_OAUTH_CLIENT_SECRET: 's', ULYS_BEARER: 'b', ULYS_INITIATOR: 'i' };
const V = (id, societe, o = {}) => ({ id, immat: 'ZZ-10' + id.slice(-1) + '-ZZ', societe, km: 1000, statut: 'actif', chauffeur: '', ...o });
const reglages = (id) => ({ id, data: { societe: { nom: 'Nom ' + id }, profil: { mailExpediteur: 'contact@' + id.toLowerCase() + '.test' } } });
function depart(lignes = {}) {
  globalThis.SRV = { user: null, comptes: [], push: [], fichiers: [], journal: [], mails: [], db: { app_settings: ['PXP', 'SOC-B'].map(reglages), push_subscriptions: ['PXP', 'SOC-B'].map((s) => ({ id: s, societe: s, endpoint: s, p256dh: 'k', auth: 'a' })),
    vehicules: [V('V1', 'PXP'), V('V2', 'SOC-B', { statut: 'à vendre' }), V('V3', null)], ...lignes } };
  globalThis.fetch = async (u, o = {}) => { const m = String(u).match(/\/rest\/v1\/([a-z_]+)/); if (/resend/.test(u)) SRV.mails.push(JSON.parse(o.body)); const J = /auth\/v1\/user/.test(u) ? SRV.user || {} : m && (!o.method || o.method === 'GET') ? (SRV.db[m[1]] || []).filter((l) => { const i = String(u).match(/[?&]id=eq\.([^&]+)/); return !i || String(l.id) === decodeURIComponent(i[1]); }) : []; return { ok: true, status: 200, json: async () => structuredClone(J), text: async () => '' }; };
  return SRV;
}
const lire = async (f, q, h = {}) => { const r = await f(new Request('https://f.test/?' + q, { headers: h })); return { s: r.status, ...(await r.json()) }; };
const envoyer = async (f, corps, h = {}) => { const r = await f(new Request('https://f.test/', { method: 'POST', headers: h, body: JSON.stringify(corps) })); return { s: r.status, ...(await r.json()) }; };
const ecritures = () => SRV.journal.filter(([op]) => op !== 'select');
test.describe.configure({ mode: 'serial' });
test.afterAll(() => { globalThis.fetch = vraiFetch; delete globalThis.Deno; delete globalThis.SRV; });

const QR = [{ token: 'q1', vehicule_id: 'V1', plaque: 'ZZ-101-ZZ', societe: 'PXP' }, { token: 'q2', vehicule_id: 'V2', plaque: 'ZZ-102-ZZ', societe: null }, { token: 'q3', vehicule_id: 'V3', plaque: 'ZZ-103-ZZ', societe: null }, { token: 'q4', vehicule_id: 'V1', plaque: 'ZZ-101-ZZ', societe: 'SOC-B' }];
test('QR : ceux de PXP marchent comme avant ; un QR sans étiquette suit la société de son véhicule', async ({}, info) => {
  const f = await charger(info, 'km-collect'); depart({ km_qr: QR });
  expect(await lire(f, 'q=q1&full=1')).toMatchObject({ s: 200, societe: 'PXP', portail: { societeNom: 'Nom PXP' } }); expect(await envoyer(f, { q: 'q1', km: 1500 })).toMatchObject({ s: 200, ok: true });
  expect(await lire(f, 'q=q2&full=1')).toMatchObject({ s: 200, societe: 'SOC-B', portail: { societeNom: 'Nom SOC-B' } }); expect((await lire(f, 'q=q2&ventes=1')).ventes.map((v) => v.plaque)).toEqual(['ZZ-102-ZZ']); expect((await lire(f, 'q=q1&ventes=1')).ventes).toEqual([]);
  SRV.push = []; expect(await envoyer(f, { action: 'declaration', q: 'q2', description: 'Choc' })).toMatchObject({ ok: true }); expect(SRV.push.map((x) => x[0])).toEqual(['SOC-B']); expect(SRV.db.declarations_conducteur.at(-1).societe).toBe('SOC-B'); expect(SRV.mails.at(-1).to).toEqual(['contact@soc-b.test']);
});
test('QR sans société connue, ou d\'un véhicule passé à une autre société : refusé avec un message, rien d\'enregistré, personne de prévenu', async ({}, info) => {
  const f = await charger(info, 'km-collect'), photo = ['data:image/png;base64,iVBORw0KGgo='];
  for (const q of ['q3', 'q4']) { depart({ km_qr: QR }); for (const r of [await lire(f, 'q=' + q + '&full=1'), await envoyer(f, { q, km: 1500 }), await envoyer(f, { action: 'declaration', q, description: 'x' }), await envoyer(f, { action: 'edl', q, photos: photo }), await envoyer(f, { action: 'question', q, description: 'x' })]) { expect(r.s).toBe(404); expect(r.error).toContain('aucune société'); }
    expect(ecritures()).toEqual([]); expect([SRV.push, SRV.fichiers, SRV.mails]).toEqual([[], [], []]); }
  depart({ km_requests: [{ token: 't', vehicule_id: 'V3', societe: null }] }); expect((await envoyer(f, { t: 't', km: 1500 })).error).toContain('aucune société'); expect(ecritures()).toEqual([]);
});
test('offre d\'achat et signature : même règle', async ({}, info) => {
  const o = await charger(info, 'offre-achat'), L = (token, vehicule_id, societe) => ({ id: token, token, statut: 'lien', vehicule_id, plaque: 'P', societe }), acheteur = { nom: 'Essai' };
  depart({ offres_achat: [L('a', 'V2', null), L('b', 'V3', null)] }); expect(await lire(o, 't=a')).toMatchObject({ s: 200, societe: 'Nom SOC-B' }); expect(await envoyer(o, { action: 'submit', t: 'a', acheteur })).toMatchObject({ ok: true }); expect(SRV.db.offres_achat.at(-1).societe).toBe('SOC-B'); expect(SRV.push.map((x) => x[0])).toEqual(['SOC-B']);
  expect(SRV.mails[0]).toMatchObject({ from: 'Nom SOC-B <envoi@parc-pilot.fr>', reply_to: 'contact@soc-b.test' });
  depart({ offres_achat: [L('b', 'V3', null)] }); expect(await lire(o, 't=b')).toMatchObject({ s: 409, error: expect.stringContaining('nouveau lien au vendeur') }); expect(await envoyer(o, { action: 'submit', t: 'b', acheteur })).toMatchObject({ s: 409, error: expect.stringContaining('nouveau lien au vendeur') }); expect(ecritures()).toEqual([]); expect(SRV.push).toEqual([]);
  const e = await charger(info, 'edl-sign'), D = (token, vehicule_id, societe) => ({ token, vehicule_id, societe, plaque: 'P', pdf_url: '', statut: 'en_attente', signataires: [{ role: 'employe', email: 'e@exemple.test', nom: 'E' }, { role: 'societe', email: 's@exemple.test', nom: 'S' }] }), signature = 'data:image/png;base64,iVBORw0KGgo=';
  depart({ edl_signatures: [D('d1', 'V2', null), D('d2', 'V3', null)] }); expect(await envoyer(e, { action: 'sign', t: 'd1', who: 'employe', signature })).toMatchObject({ ok: true }); expect(SRV.fichiers[0]).toMatch(/^societes\/soc-b\//); expect(SRV.push.map((x) => x[0])).toEqual(['SOC-B']);
  SRV.journal = []; SRV.push = []; for (const r of [await lire(e, 't=d2'), await envoyer(e, { action: 'sign', t: 'd2', signature }), await envoyer(e, { action: 'refuse', t: 'd2', motif: 'non' })]) expect(r.s).toBe(409); expect(ecritures()).toEqual([]); expect(SRV.push).toEqual([]);
});
test('fichiers et déclarations : le portail d\'un véhicule n\'ouvre que ce qui est à sa société', async ({}, info) => {
  const f = await charger(info, 'km-collect'), U = 'https://x.test/storage/v1/object/public/scans/', memo = (id, societe, chemin) => ({ id, vehicule_id: 'V2', societe, type: 'memo', label: id, url: U + chemin });
  depart({ km_qr: QR, vehicules: [V('V2', 'SOC-B', { cg_url: U + 'societes/pxp/secret.pdf', statut: 'à vendre' })], documents: [memo('à moi', 'SOC-B', 'societes/soc-b/m.pdf'), memo('volé', 'SOC-B', 'societes/pxp/m.pdf'), memo('ancienne société', 'PXP', 'societes/pxp/n.pdf'), { ...memo('photo', 'PXP', 'societes/pxp/p.jpg'), type: 'etat-des-lieux' }], declarations_conducteur: [{ id: 'd1', vehicule_id: 'V2', societe: 'PXP', description: 'chez PXP' }, { id: 'd2', vehicule_id: 'V2', societe: 'SOC-B', description: 'chez B' }] });
  expect((await lire(f, 'q=q2&full=1')).docs.map((d) => [d.label, d.url])).toEqual([['à moi', 'https://x.test/s/societes/soc-b/m.pdf']]); expect((await lire(f, 'q=q2&ventes=1')).ventes[0].photos).toEqual([]);
  expect((await envoyer(f, { action: 'myDeclarations', q: 'q2' })).declarations.map((d) => d.description)).toEqual(['chez B']); expect((await envoyer(f, { action: 'editDeclaration', q: 'q2', id: 'd1', description: 'x' })).s).toBe(404);
  const e = await charger(info, 'edl-sign'); depart({ edl_signatures: [{ token: 'd', vehicule_id: 'V2', societe: 'SOC-B', pdf_url: U + 'societes/pxp/secret.pdf', signataires: [{ role: 'employe', email: 'e@exemple.test' }] }] }); expect((await lire(e, 't=d')).pdfUrl).toBe('');
  const r = await charger(info, 'reservation'), edl = (societe, chemin) => ({ vehicule_id: 'V2', societe, type: 'etat-des-lieux', url: U + chemin }), B = reglages('SOC-B'); Object.assign(B.data, { reservationToken: 'r', reservablesCfg: { vehicules: ['V2'] } });
  depart({ app_settings: [B], vehicules: [V('V2', 'SOC-B', { photo_url: U + 'societes/pxp/v.jpg' })], documents: [edl('SOC-B', 'societes/soc-b/e.jpg'), edl('SOC-B', 'societes/pxp/e.jpg'), edl('PXP', 'societes/soc-b/x.jpg')] });
  expect((await lire(r, 't=r')).vehicules.map((v) => v.photos)).toEqual([['https://x.test/s/societes/soc-b/e.jpg']]);
});
test('comptes : un admin ne touche pas à un compte partagé avec une autre société, et ne voit pas son nom', async ({}, info) => {
  const f = await charger(info, 'manage-users'), h = { authorization: 'Bearer j' }, G = [['resetPassword', { password: 'motdepasse' }], ['updateRole', { acces: 'admin' }], ['delete', {}]];
  const installer = (moi, liens) => { depart({ profiles: [{ id: 'moi', role: 'admin', societe: 'SOC-A', is_admin: false, ...moi }, { id: 'g', email: 'g@exemple.test', role: 'gestionnaire', societe: 'SOC-A', is_admin: false }], user_societes: liens }); SRV.user = { id: 'moi' }; };
  const partage = [{ user_id: 'g', societe: 'SOC-A' }, { user_id: 'g', societe: 'SOC-B' }];
  for (const [action, x] of G) { installer({}, partage); expect((await envoyer(f, { action, id: 'g', ...x }, h)).s, action).toBe(403); expect([ecritures(), SRV.comptes]).toEqual([[], []]); installer({}, [partage[0]]); expect((await envoyer(f, { action, id: 'g', ...x }, h)).ok, action).toBe(true); installer({ is_admin: true, societe: null }, partage); expect((await envoyer(f, { action, id: 'g', ...x, ...(x.acces && { acces: 'gestionnaire' }) }, h)).ok, action + ' CEO').toBe(true); }
  installer({}, partage); expect((await envoyer(f, { action: 'list' }, h)).users.find((u) => u.id === 'g').societes).toEqual(['SOC-A']); installer({ is_admin: true, societe: null }, partage); expect((await envoyer(f, { action: 'list' }, h)).users.find((u) => u.id === 'g').societes).toEqual(['SOC-A', 'SOC-B']);
});
test('comptes : changer de société retire l\'ancienne ; on ne perd pas ses propres droits ; un compte sans société ou au rôle inconnu n\'a rien', async ({}, info) => {
  const f = await charger(info, 'manage-users'), h = { authorization: 'Bearer j' }, P = (id, role, societe, is_admin = false) => ({ id, email: id + '@exemple.test', role, societe, is_admin }), profil = (id) => SRV.db.profiles.find((p) => p.id === id);
  const appareil = (s) => ({ id: 'd' + s, user_id: 'g', societe: s }), poser = (moi, liens = [], appareils = []) => { depart({ profiles: [P('ceo', 'admin', null, true), P('a', 'admin', 'SOC-A'), P('g', 'gestionnaire', 'SOC-A'), P('vide', 'admin', null), P('ch', 'chauffeur', 'SOC-A')], user_societes: liens.map((s) => ({ user_id: 'g', societe: s })), push_subscriptions: appareils.map(appareil) }); SRV.user = { id: moi }; };
  const etat = () => [profil('g').role, profil('g').societe, SRV.db.user_societes.map((x) => x.societe), SRV.db.push_subscriptions.map((x) => x.societe)];
  poser('ceo', ['SOC-A', 'SOC-B'], ['SOC-A', 'SOC-B']); expect((await envoyer(f, { action: 'updateRole', id: 'g', acces: 'gestionnaire', societe: 'SOC-C' }, h)).ok).toBe(true); expect(etat()).toEqual(['gestionnaire', 'SOC-C', [], []]);
  poser('ceo', ['SOC-A', 'SOC-B'], ['SOC-A', 'SOC-B']); expect((await envoyer(f, { action: 'updateRole', id: 'g', acces: 'gestionnaire', societe: 'SOC-B' }, h)).ok).toBe(true); expect(etat()).toEqual(['gestionnaire', 'SOC-B', ['SOC-A', 'SOC-B'], ['SOC-A', 'SOC-B']]);   // toujours rattaché aux deux
  poser('ceo', ['SOC-A', 'SOC-B']); expect((await envoyer(f, { action: 'updateRole', id: 'g', acces: 'admin', societe: 'SOC-A' }, h)).s).toBe(400); expect(etat()[0]).toBe('gestionnaire');
  poser('ceo', ['SOC-A', 'SOC-B'], ['SOC-A', 'SOC-B']); expect((await envoyer(f, { action: 'set_societes', id: 'g', societes: ['SOC-B'] }, h)).ok).toBe(true); expect(etat()).toEqual(['gestionnaire', 'SOC-B', ['SOC-B'], ['SOC-B']]);
  poser('ceo', ['SOC-A', 'SOC-B'], ['SOC-A']); SRV.dejaCree = true; const inv = await envoyer(f, { action: 'invite', email: 'g@exemple.test', acces: 'gestionnaire', societe: 'SOC-C' }, h); expect([inv.s, inv.error]).toEqual([400, expect.stringContaining('SOC-A, SOC-B')]); expect(etat()).toEqual(['gestionnaire', 'SOC-A', ['SOC-A', 'SOC-B'], ['SOC-A']]);
  for (const moi of ['ceo', 'a']) { poser(moi); SRV.dejaCree = true; expect((await envoyer(f, { action: 'invite', email: moi + '@exemple.test', acces: 'gestionnaire', societe: 'SOC-A' }, h)).s, moi).toBe(400); expect([profil('ceo').is_admin, profil('a').role]).toEqual([true, 'admin']); }
  for (const moi of ['vide', 'ch']) { poser(moi); for (const action of ['list', 'create', 'resetPassword']) expect((await envoyer(f, { action, id: 'g', email: 'n@exemple.test', password: 'motdepasse', acces: 'gestionnaire' }, h)).s, moi + ' ' + action).toBe(403); expect(ecritures()).toEqual([]); }
});
test('e-mails et IA : un compte sans société n\'obtient rien ; un e-mail préparé pour une autre société n\'est pas envoyé', async ({}, info) => {
  const h = { authorization: 'Bearer j' }, qui = (p) => { depart({ profiles: p ? [{ id: 'moi', ...p }] : [] }); SRV.user = { id: 'moi' }; }, mail = { to: 'x@exemple.test', subject: 's', html: 'h' }, G = { role: 'gestionnaire', societe: 'SOC-B', is_admin: false };
  const m = await charger(info, 'send-email');
  for (const p of [null, { role: 'admin', societe: null, is_admin: false }]) { qui(p); expect((await envoyer(m, mail, h)).s).toBe(403); expect(SRV.mails).toEqual([]); }
  qui(G); expect((await envoyer(m, { ...mail, societe: 'PXP' }, h)).s).toBe(409); expect(SRV.mails).toEqual([]);
  for (const societe of ['SOC-B', undefined]) { qui(G); expect((await envoyer(m, { ...mail, societe }, h)).s).toBe(200); expect(SRV.mails[0].from).toBe('Nom SOC-B <envoi@parc-pilot.fr>'); }
  const ia = [['assistant', { question: 'combien ?', mode: 'x' }], ['rapport-ia', { stats: { a: 1 } }], ['scan-doc', { fileBase64: 'AAAA', mediaType: 'image/png' }]];
  for (const [nom, corps] of ia) { const f = await charger(info, nom); qui({ role: 'admin', societe: null, is_admin: false }); const r = await envoyer(f, corps, h); expect([nom, r.s, /rattaché à aucune société/.test(r.error || '')]).toEqual([nom, 403, true]); }
});
test('scan : compté dans le plafond de SA société, refusé au-delà ; le test « l\'IA répond-elle ? » n\'est pas compté ; aucun document chez OpenAI sans accord', async ({}, info) => {
  const f = await charger(info, 'scan-doc'), h = { authorization: 'Bearer j' }, doc = { fileBase64: 'QUJD', mediaType: 'image/png', docType: 'facture', prompt: 'Lis ce document et rends un JSON strict.', societe: 'PXP' }; let quota, vers;
  const poser = (autorise) => { depart({ profiles: [{ id: 'moi', role: 'gestionnaire', societe: 'SOC-B', is_admin: false }] }); SRV.user = { id: 'moi' }; quota = []; vers = []; const base = globalThis.fetch;
    globalThis.fetch = async (u, o = {}) => { const rep = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
      if (/fp_ia_consommer/.test(u)) { quota.push(JSON.parse(o.body)); return rep([{ autorise, compteur: 1000, plafond: 1000 }]); }
      if (/anthropic|openai/.test(u)) { const b = JSON.parse(o.body); vers.push([new URL(u).host, b.model, JSON.stringify(b).includes('Lis ce document')]); return rep({ content: [{ type: 'text', text: '{"numeroFacture":"F1"}' }] }); }
      return base(u, o); }; };
  ENV.OPENAI_API_KEY = 'o';
  try {
    poser(true); expect(await envoyer(f, doc, h)).toMatchObject({ s: 200, ok: true, fields: { numeroFacture: 'F1' } }); expect(quota.map((q) => q.p_societe), 'la société du compte, pas celle demandée').toEqual(['SOC-B']); expect(vers).toEqual([['api.anthropic.com', 'claude-sonnet-5', true]]);
    poser(false); expect(await envoyer(f, doc, h)).toMatchObject({ s: 429, plafondAtteint: true }); expect(vers).toEqual([]);
    poser(false); expect(await envoyer(f, { ...doc, docType: 'ping' }, h)).toMatchObject({ s: 200, ok: true }); expect(quota).toEqual([]); expect(vers, 'question fixée par le serveur').toEqual([['api.anthropic.com', 'claude-sonnet-5', false]]);
    poser(true); expect((await envoyer(f, { ...doc, docType: 'ping', fileBase64: 'A'.repeat(5000) }, h)).s, 'un vrai document déguisé en test').toBe(400); expect(vers).toEqual([]);
  } finally { delete ENV.OPENAI_API_KEY; }
});
test('boîte Gmail : le gestionnaire n\'ouvre que les pièces des mails proposés dans SA société ; ni la boîte, ni sa configuration', async ({}, info) => {
  const f = await charger(info, 'gmail-read'), h = { authorization: 'Bearer j' }, P = (role) => { depart({ profiles: [{ id: 'moi', role, societe: 'SOC-B', is_admin: false }], gmail_connexions: [{ societe: 'SOC-B', refresh_token: 'r', email: 'b@exemple.test' }], gmail_a_verifier: [{ id: 'x', societe: 'SOC-B', message_id: 'vu' }, { id: 'y', societe: 'PXP', message_id: 'autre' }] }); SRV.user = { id: 'moi' };
    globalThis.fetch = async (u) => ({ ok: true, status: 200, json: async () => (/oauth2/.test(u) ? { access_token: 't' } : { data: 'QUJD' }), text: async () => '' }); }, piece = (m) => ({ action: 'attachment', messageId: m, attachmentId: 'p' });
  P('gestionnaire'); expect((await envoyer(f, piece('vu'), h))).toMatchObject({ s: 200, dataB64: 'QUJD' }); for (const m of ['autre', 'inconnu']) expect((await envoyer(f, piece(m), h)).s, m).toBe(403); expect((await envoyer(f, { action: 'status' }, h)).s).toBe(200);
  for (const action of ['list', 'labels', 'test', undefined]) expect((await envoyer(f, { action }, h)).s, String(action)).toBe(403);
  P('admin'); expect((await envoyer(f, piece('inconnu'), h)).s).toBe(200); P('chauffeur'); expect((await envoyer(f, piece('vu'), h)).s).toBe(403);
});
test('tâches automatiques : un véhicule sans société n\'est relancé pour personne, les anciens réglages gelés ne font plus de rappel', async ({}, info) => {
  const h = { 'x-cron-secret': 's' }, hier = '2026-01-02', T = (id) => ({ id, titre: 'Tâche ' + id, statut: 'todo', echeance: hier }), k = await charger(info, 'km-relance'); depart();
  const r = await envoyer(k, { dryRun: true }, h); expect(r.ok).toBe(true); expect(r.details.find((d) => d.immat === 'ZZ-103-ZZ')).toMatchObject({ societe: '', status: 'sans-societe' }); expect(r.details.filter((d) => d.societe === 'PXP').map((d) => d.immat)).toEqual(['ZZ-101-ZZ']);
  const avant = new Date(Date.now() - 10 * 864e5).toISOString(); depart({ vehicules: [V('V2', 'SOC-B', { chauffeur: 'Nouveau' })], conducteurs: [{ key: 'nouveau', name: 'Nouveau', prenom: 'Nouveau', email: 'nouveau@exemple.test', societe: 'SOC-B' }], km_requests: [{ vehicule_id: 'V2', societe: 'PXP', email: 'ancien@exemple.test', chauffeur: 'Ancien', sent_at: avant, created_at: avant }] });
  SRV.db.app_settings[1].data.notif = { releveKmDebut: avant.slice(0, 10), releveKmRelanceJours: 7 }; const d = (await envoyer(k, { dryRun: true }, h)).details.filter((x) => x.immat === 'ZZ-102-ZZ'); expect(d.map((x) => x.email)).toEqual(['nouveau@exemple.test']);
  const t = await charger(info, 'task-reminders'), S0 = (g, p) => depart({ app_settings: [{ id: 'global', data: { taches: g, notif: { tacheDigestHeure: 0 } } }, { id: 'PXP', data: { taches: p, notif: { tacheDigestHeure: 0 } } }] });
  S0([T('vieille')], []); expect((await envoyer(t, { dryRun: true }, h)).details.filter((d) => d.type === 'digest')).toEqual([]); S0([T('vieille')], [T('vraie')]); expect((await envoyer(t, { dryRun: true }, h)).details.filter((d) => d.type === 'digest')).toMatchObject([{ societe: 'PXP', retard: 1 }]);
});
test('relance des km : une lecture en panne n\'est pas une liste vide, personne n\'est resollicité ; les rappels de la veille partent quand même', async ({}, info) => {
  const h = { 'x-cron-secret': 's' }, k = await charger(info, 'km-relance'), hier = new Date(Date.now() - 864e5).toISOString(), demain = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + 864e5));
  const lancer = async (enPanne, o = {}) => {
    depart({ vehicules: [V('V2', 'SOC-B', { chauffeur: 'Zoé TEST', ...o })], conducteurs: [{ key: 'zoe-test', name: 'Zoé TEST', prenom: 'Zoé', nom: 'TEST', email: 'zoe@exemple.test', societe: 'SOC-B' }], km_requests: [{ vehicule_id: 'V2', societe: 'SOC-B', email: 'zoe@exemple.test', chauffeur: 'Zoé TEST', sent_at: hier, created_at: hier }] });
    SRV.db.app_settings[1].data.notif = { releveKmDebut: hier.slice(0, 10), releveKmJourMois: Math.min(28, +hier.slice(8, 10)), releveKmRelanceJours: 7 }; SRV.suivi = []; const vrai = globalThis.fetch;
    globalThis.fetch = async (u, q = {}) => { if (/cron_runs/.test(u)) SRV.suivi.push(JSON.parse(q.body)); if (/push_log/.test(u) && q.method === 'POST') return { ok: true, status: 201, json: async () => [{}], text: async () => '' }; if (enPanne && new RegExp('/rest/v1/' + enPanne + '\\?').test(u) && (!q.method || q.method === 'GET')) return { ok: false, status: 500, json: async () => ({}), text: async () => 'panne' }; return vrai(u, q); };
    return envoyer(k, {}, h);
  };
  expect(await lancer(null)).toMatchObject({ s: 200, ok: true }); expect(SRV.mails, 'déjà demandé hier').toEqual([]); expect(SRV.suivi.map((x) => x.status)).toEqual(['ok']);
  expect(await lancer('km_requests')).toMatchObject({ s: 200, ok: false, nonLues: ['km_requests'] }); expect(SRV.mails, 'demandes illisibles').toEqual([]); expect(SRV.suivi).toMatchObject([{ status: 'error', detail: { nonLues: ['km_requests'] } }]);
  await lancer('km_requests', { prochain_ct: demain }); expect(SRV.mails).toHaveLength(1); expect(SRV.mails[0].to).toContain('zoe@exemple.test');
  for (const t of ['app_settings', 'vehicules', 'conducteurs']) { expect(await lancer(t, { prochain_ct: demain }), t).toMatchObject({ s: 503, nonLues: [t] }); expect(SRV.mails).toEqual([]); expect(SRV.suivi).toMatchObject([{ status: 'error' }]); }
});
test('badges Ulys : un compte sans société n\'y a pas accès, sauf le CEO', async ({}, info) => {
  const f = await charger(info, 'ulys-sync'), h = { authorization: 'Bearer j' }, essai = async (profil) => { depart({ profiles: [{ id: 'u', role: null, ...profil }] }); SRV.user = { id: 'u' }; return (await envoyer(f, { action: 'ping' }, h)).s; };
  expect(await essai({ societe: null, is_admin: false })).toBe(403); expect(await essai({ societe: 'SOC-B', is_admin: false })).toBe(403); expect(await essai({ societe: 'PXP', is_admin: false })).toBe(200); expect(await essai({ societe: null, is_admin: true })).toBe(200);
});
test('états des lieux : un conducteur « départ à confirmer » ne voit pas ceux des précédents ; il garde les siens une fois la date renseignée', async ({}, info) => {
  const f = await charger(info, 'km-collect'), U = 'https://x.test/storage/v1/object/public/scans/societes/pxp/', edl = (n, label, periode) => ({ id: n, vehicule_id: 'V1', societe: 'PXP', type: 'etat-des-lieux', label, url: U + n + '.jpg', created_at: '2026-12-10T08:00:00Z', meta: periode ? { periode } : {} });
  const docs = [edl('ancien', 'Entrée 2026-03-01'), edl('recent', 'Entrée 2026-12-10'), edl('bob', 'Entrée', { conducteurKey: 'bobessai', debut: '2026-01-01' }), edl('lea', 'Entrée', { conducteurKey: 'leatest', debut: '' })];
  const vus = async (p) => { depart({ km_qr: QR, documents: docs, vehicle_assignments: [{ societe: 'PXP', veh_id: 'V1', ordre: 0, conducteur: 'Bob ESSAI', debut: '2026-01-01', fin: '2026-11-01', extra: {} }, { societe: 'PXP', veh_id: 'V1', ordre: 1, conducteur: 'Léa TEST', fin: null, ...p }] });
    return (await lire(f, 'q=q1&full=1')).edl.map((e) => e.url.match(/(\w+)\.jpg/)[1]); };
  expect(await vus({ debut: null, extra: { debutAConfirmer: true } }), 'date inconnue').toEqual(['lea']);
  expect(await vus({ debut: '2026-12-01', extra: {} }), 'date renseignée').toEqual(['recent', 'lea']);
  expect(await vus({ debut: '2026-12-20', extra: {} }), 'date après le dépôt').toEqual([]);
});
