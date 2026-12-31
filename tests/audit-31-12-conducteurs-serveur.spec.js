// Audit du 31/12/2026, point A01 : l'espace conducteur (QR du véhicule, et les liens envoyés, qui sont les mêmes) ne montre rien du conducteur précédent, et
// rien ne change pour celui qui est en place. Vrai code du serveur (km-collect, km-relance), fausse base, aucun réseau, aucun e-mail.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const FAUX = `const S = () => globalThis.SRV;
export const createClient = () => ({ rpc: async () => ({ data: null, error: {} }),
  storage: { from: () => ({ upload: async (p) => { S().fichiers.push(p); return { error: null }; }, getPublicUrl: (p) => ({ data: { publicUrl: 'https://x.test/' + p } }), createSignedUrl: async (p) => ({ data: { signedUrl: 'https://x.test/s/' + p } }) }) },
  from(t) { const q = { op: 'select', f: [], un: false }, p = {}; for (const op of ['insert', 'update', 'upsert', 'delete']) p[op] = (v) => { q.op = op; q.v = v; return p; };
    Object.assign(p, { select: () => p, eq: (c, v) => { q.f.push((r) => String(r[c]) === String(v)); return p; }, maybeSingle: () => { q.un = true; return p; },
      then: (a, b) => Promise.resolve().then(() => { if (S().panne === t) return { data: null, error: { message: 'panne' } }; const T = (S().db[t] = S().db[t] || []), L = T.filter((r) => q.f.every((f) => f(r))); if (q.op !== 'select') S().ecrits.push(t);
        if (q.op === 'insert') T.push(...[].concat(structuredClone(q.v)).map((r) => ({ created_at: new Date().toISOString(), ...r }))); if (q.op === 'update') L.forEach((r) => Object.assign(r, structuredClone(q.v))); return { data: q.un ? structuredClone(L[0]) || null : structuredClone(L), error: null }; }).then(a, b) });
    for (const m of ['order', 'limit', 'gte', 'lte', 'is', 'not', 'or', 'neq', 'in', 'ilike']) p[m] = () => p; return p; } });
export default { setVapidDetails() {}, sendNotification: async () => {} };`;
const VUS = {}, vraiFetch = globalThis.fetch, VraieDate = globalThis.Date;
async function charger(info, nom) {
  if (VUS[nom]) return VUS[nom]; const faux = info.outputPath('faux.mjs'), copie = info.outputPath(nom + '.ts'); writeFileSync(faux, FAUX); writeFileSync(info.outputPath('package.json'), '{"type":"module"}');
  const D = path.resolve('supabase/functions', nom), s = readFileSync(path.join(D, 'index.ts'), 'utf8').replace(/from "([^"]+)"/g, (m, x) => 'from ' + JSON.stringify(pathToFileURL(/^\./.test(x) ? path.resolve(D, x) : faux).href));
  writeFileSync(copie, s); let f; globalThis.Deno = { env: { get: () => 'x' }, serve: (x) => { f = x; } }; await import(pathToFileURL(copie).href); return (VUS[nom] = f);
}
const jour = (j) => { const T = VraieDate.parse(j + 'T10:00:00Z'); globalThis.Date = class extends VraieDate { constructor(...a) { super(...(a.length ? a : [T])); } static now() { return T; } }; };
const lire = async (f, q) => { const r = await f(new Request('https://f.test/?' + q)); return { s: r.status, ...(await r.json()) }; };
const envoyer = async (f, corps, h = {}) => { const r = await f(new Request('https://f.test/', { method: 'POST', headers: h, body: JSON.stringify(corps) })); return { s: r.status, ...(await r.json()) }; };
test.describe.configure({ mode: 'serial' });
test.afterEach(() => { globalThis.Date = VraieDate; });
test.afterAll(() => { globalThis.fetch = vraiFetch; delete globalThis.Deno; delete globalThis.SRV; });

const COND = [['alba-un', 'Alba', 'Un'], ['bruno-deux', 'Bruno', 'Deux']].map(([key, prenom, nom]) => ({ key, prenom, nom, name: prenom + ' ' + nom, email: key + '@exemple.test', tel: 'TEL ' + key, societe: 'SOC-B' }));
const periode = (conducteur, debut, fin) => ({ societe: 'SOC-B', veh_id: 'V1', conducteur, debut, fin, extra: {} });
const L = (token, chauffeur, le, o = {}) => ({ token, vehicule_id: 'V1', plaque: 'ZZ-101-ZZ', societe: 'SOC-B', chauffeur, email: chauffeur.toLowerCase().replace(' ', '-') + '@exemple.test', created_at: le + 'T09:00:00Z', ...o });
const decl = (id, description, le) => ({ id, vehicule_id: 'V1', societe: 'SOC-B', type: 'sinistre', description, statut: 'nouveau', created_at: le + 'T09:00:00Z' });
const amende = (chauffeur) => ({ id: chauffeur, societe: 'SOC-B', prenom: chauffeur, montant: 45, numero_avis: 'AVIS ' + chauffeur });
function depart(chauffeur, o = {}) {
  globalThis.SRV = { ecrits: [], fichiers: [], mails: [], db: { app_settings: [{ id: 'SOC-B', data: {} }], conducteurs: COND, amendes: [amende('Alba Un'), amende('Bruno Deux')], vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', societe: 'SOC-B', km: 1000, statut: 'actif', chauffeur }],
    vehicle_assignments: [periode('Alba Un', '2026-01-10', '2026-12-12'), periode('Bruno Deux', '2027-01-01', null)], km_qr: [{ token: 'collé', vehicule_id: 'V1', plaque: 'ZZ-101-ZZ', societe: 'SOC-B' }],
    km_requests: [L('mA', 'Alba Un', '2026-12-10', { expires_at: '2027-12-31T00:00:00Z' }), L('mB', 'Bruno Deux', '2027-01-02', { expires_at: '2027-12-31T00:00:00Z' })],
    declarations_conducteur: [decl('dA', 'choc de Alba', '2026-03-01'), decl('dB', 'choc de Bruno', '2027-01-05')], ...o } };
}
const photos = ['data:image/png;base64,iVBORw0KGgo='];
test('relance automatique des km : jamais à l\'ancien conducteur', async ({}, info) => {
  const k = await charger(info, 'km-relance'), relancer = async (chauffeur, periodes, email = 'alba-un@exemple.test') => {
    jour('2026-12-20'); depart(chauffeur, { vehicle_assignments: periodes, km_requests: [L('mA', 'Alba Un', '2026-12-05', { email, sent_at: '2026-12-05T09:00:00Z' })], app_settings: [{ id: 'SOC-B', data: { notif: { releveKmDebut: '2026-12-01', releveKmRelanceJours: 7 } } }] });
    globalThis.fetch = async (u, o = {}) => { const m = String(u).match(/\/rest\/v1\/([a-z_]+)/); return { ok: true, status: 200, json: async () => (m && (!o.method || o.method === 'GET') ? SRV.db[m[1]] || [] : []), text: async () => '' }; };
    return (await envoyer(k, { dryRun: true }, { 'x-cron-secret': 'x' })).details.map((d) => [d.email, d.status]);
  };
  expect(await relancer('Alba Un', [periode('Alba Un', '2026-01-10', null)])).toEqual([['alba-un@exemple.test', 'dry-run-relance']]);
  expect(await relancer('Bruno Deux', [periode('Alba Un', '2026-01-10', '2026-12-12'), periode('Bruno Deux', '2026-12-12', null)])).toEqual([['bruno-deux@exemple.test', 'dry-run-relance']]);
  expect(await relancer('Alba Un', [{ ...periode('Alba Un', '2026-01-10', '2026-12-12'), extra: { conducteurKey: 'k1' } }, { ...periode('Alba Un', '2026-12-12', null), extra: { conducteurKey: 'k2' } }], 'autre@exemple.test'), 'même nom, autre personne : l\'e-mail de sa fiche').toEqual([['alba-un@exemple.test', 'dry-run-relance']]);
  expect(await relancer('', [periode('Alba Un', '2026-01-10', '2026-12-12')])).toEqual([['', 'sans-email-relance']]);
});
const Q = 'collé', mes = async (f) => (await envoyer(f, { action: 'myDeclarations', q: Q })).declarations.map((d) => d.id), QR = 'q=' + encodeURIComponent(Q) + '&full=1';
test('QR collé, signalements : lecture et modification limitées à la période en cours ; le gestionnaire garde tout', async ({}, info) => {
  const f = await charger(info, 'km-collect'), suite = (fin, debut, extra = {}) => [periode('Alba Un', '2026-01-10', fin), { ...periode('Bruno Deux', debut, null), extra }];
  const D = [decl('question', 'question de Alba', '2026-05-01'), decl('passage', 'le jour du passage', '2026-12-12'), decl('apres', 'à Bruno', '2026-12-20'), { ...decl('retard', 'accident de Alba envoyé en retard', '2026-12-21'), date_incident: '01/12/2026 à 10:00' }, { ...decl('retard2', 'idem', '2026-12-21'), date_incident: '2026-12-01' }]; D[0].type = 'question'; D[0].reponse = 'réponse à Alba';
  jour('2027-02-01'); depart('Bruno Deux', { vehicle_assignments: suite('2026-12-12', '2026-12-12'), declarations_conducteur: structuredClone(D) }); expect(await mes(f)).toEqual(['apres']);
  for (const id of ['question', 'passage', 'retard', 'retard2']) expect((await envoyer(f, { action: 'editDeclaration', q: Q, id, description: 'pirate' })).s, id).toBe(404); expect((await envoyer(f, { action: 'editDeclaration', q: Q, id: 'apres', description: 'corrigé' })).ok).toBe(true); expect(SRV.db.declarations_conducteur.map((d) => d.description)).toEqual([...D.slice(0, 2).map((d) => d.description), 'corrigé', ...D.slice(3).map((d) => d.description)]);
  depart('Bruno Deux', { vehicle_assignments: suite('2026-12-12', '', { debutAConfirmer: true }), declarations_conducteur: structuredClone([decl('avant', 'encore plus ancien', '2025-06-01'), ...D]) }); expect(await mes(f), 'départ à confirmer : après le retour du précédent').toEqual(['apres']);
  depart('Alba Un', { vehicle_assignments: suite('2026-12-12', '2026-12-12'), declarations_conducteur: structuredClone(D) }); expect(await mes(f), 'véhicule au nom d\'un autre : doute').toEqual([]);
  depart('', { vehicle_assignments: [periode('Alba Un', '2026-01-10', '2026-12-12')], declarations_conducteur: structuredClone(D) }); expect(await mes(f), 'véhicule libre').toEqual([]);
  for (const v of [[], [periode('Alba Un', '2026-01-10', null)]]) { depart('Alba Un', { vehicle_assignments: v, declarations_conducteur: structuredClone(D) }); expect(await mes(f), 'aucun autre conducteur connu : comme avant').toHaveLength(5); }
  depart('Bruno Deux'); SRV.panne = 'vehicle_assignments'; expect((await envoyer(f, { action: 'myDeclarations', q: Q })).s, 'panne : rien').toBe(500);
});
const edl = (id, date, nom) => ({ id, vehicule_id: 'V1', societe: 'SOC-B', type: 'etat-des-lieux', label: 'État des lieux remise — ' + date, url: 'https://x.test/' + id + '.pdf', created_at: date + 'T09:00:00Z', meta: nom ? { nom } : {} });
const docs = () => [edl('edlA', '2026-01-10', 'Alba Un'), edl('edlB', '2027-01-01', 'Bruno Deux'), ...['permis', 'contrat', 'pv', 'facture', 'autre', 'carte-identite'].map((type) => ({ id: type, vehicule_id: 'V1', societe: 'SOC-B', type, label: type + ' Alba Un', url: 'https://x.test/' + type + '.pdf', meta: {} })), { id: 'memo', vehicule_id: 'V1', societe: 'SOC-B', type: 'memo', label: 'Carte mémo', url: 'https://x.test/memo.pdf', meta: {} }];
const A1 = { ...amende('Alba Un'), date: '2026-06-01', vehicule_immat: 'ZZ-101-ZZ', created_at: '2027-01-20T09:00:00Z' };
test('QR collé, tout l\'espace : aucune donnée du conducteur précédent (fiche, téléphone, amendes saisies après coup, états des lieux, documents, relevés)', async ({}, info) => {
  const f = await charger(info, 'km-collect'), releve = { token: 'r', vehicule_id: 'V1', societe: 'SOC-B', chauffeur: 'Alba Un', email: 'alba-un@exemple.test', km_recu: 900, used_at: '2026-06-01T09:00:00Z' }; jour('2027-02-01');
  depart('Bruno Deux', { documents: docs(), amendes: [A1, { ...A1, id: 'sansNom', prenom: '', numero_avis: 'AVIS sans nom' }, amende('Bruno Deux')], km_requests: [releve] }); const r = await lire(f, QR);
  expect(r).toMatchObject({ s: 200, chauffeur: '', kmDate: '2026-06-01', conducteur: { prenom: 'Bruno', tel: 'TEL bruno-deux' } }); expect(r.amendes.map((a) => a.numeroAvis)).toEqual(['AVIS Bruno Deux']); expect(r.edl.map((e) => e.url)).toEqual([expect.stringContaining('edlB')]); expect(r.docs.map((d) => d.label)).toEqual(['Carte mémo']);
  expect(r.podium.map((p) => p.prenom), 'classement : décision du propriétaire').toContain('Alba'); expect(JSON.stringify({ ...r, podium: 0 })).not.toMatch(/alba|sans nom/i); expect(JSON.stringify(await lire(f, 'q=' + encodeURIComponent(Q)))).not.toMatch(/alba|bruno/i);
});
test('QR collé : conducteur parti (véhicule libre, ou son nom resté sur le véhicule après la relève) → plus rien à son nom ; en place → comme avant', async ({}, info) => {
  const f = await charger(info, 'km-collect'), voir = async (chauffeur, P, j = '2027-02-01') => { jour(j); depart(chauffeur, { vehicle_assignments: P, documents: docs(), amendes: [A1] }); const r = await lire(f, QR); expect(r.s).toBe(200); return r; }, rien = (r, m) => { expect(JSON.stringify({ ...r, podium: 0 }), m).not.toMatch(/alba/i); expect([r.amendes, r.edl], m).toEqual([[], []]); };
  const a = periode('Alba Un', '2026-01-10', '2026-12-12'), b = periode('Bruno Deux', '2027-01-01', null); rien(await voir('', [a]), 'libre'); rien(await voir('—', [a]), 'libre'); rien(await voir('Alba Un', [a, b]), 'nom resté');
  for (const [c, P, j, m] of [['Alba Un', [a, b], '2026-12-20', 'suivant pas encore arrivé'], ['Alba Un', [a], '2027-02-01', 'personne depuis'], ['Alba Un', [], '2027-02-01', 'sans période'], ['Alba Un', [periode('Alba Un', '2026-01-10', null)], '2027-02-01', 'en place']]) { const r = await voir(c, P, j); expect(r.conducteur, m).toMatchObject({ prenom: 'Alba', tel: 'TEL alba-un' }); expect(r.amendes, m).toHaveLength(1); }
  jour('2027-02-01'); depart('Bruno Deux'); SRV.panne = 'vehicle_assignments'; const p = await lire(f, QR); expect([p.s, p.conducteur.tel, p.amendes, p.edl]).toEqual([200, undefined, [], []]);
});
test('QR collé, homonymes : ni la fiche, ni le téléphone, ni les amendes de l\'autre personne du même prénom', async ({}, info) => {
  const f = await charger(info, 'km-collect'), C = (key, prenom, nom) => ({ key, prenom, nom, name: prenom + ' ' + nom, tel: 'TEL ' + key, societe: 'SOC-B' }), P = (n, d, x, k) => ({ ...periode(n, d, x), extra: k ? { conducteurKey: k } : {} }); jour('2027-02-01');
  const voir = async (chauffeur, conducteurs, P2, amendes = [amende('Alba'), amende('Alba Un')]) => { depart(chauffeur, { conducteurs, vehicle_assignments: P2, amendes }); return lire(f, QR); }, un = C('k1', 'Alba', 'Un'), deux = C('k2', 'Alba', 'Deux');
  let r = await voir('Alba Deux', [un], [P('Alba Un', '2026-01-10', '2026-12-12'), P('Alba Deux', '2027-01-01', null)]); expect(r.conducteur.tel, 'sans fiche : pas celle de l\'autre').toBeUndefined(); expect(r.amendes).toEqual([]);
  r = await voir('Alba', [un, deux], [P('Alba Un', '2026-01-10', '2026-12-12', 'k1'), P('Alba', '2027-01-01', null, 'k2')]); expect([r.conducteur.tel, r.amendes]).toEqual(['TEL k2', []]);
  r = await voir('Alba', [un, deux], []); expect(r.conducteur.tel, 'deux fiches possibles').toBeUndefined(); r = await voir('Alba', [un], [P('Alba', '2027-01-01', null)]); expect([r.conducteur.tel, r.amendes.length], 'prénom seul, sans homonyme : comme avant').toEqual(['TEL k1', 2]);
});
// Ces attentes sont celles de la version d'avant l'audit : ce test y réussit aussi.
test('conducteur en place : tout ce que le QR et les liens montrent et permettent est inchangé', async ({}, info) => {
  const f = await charger(info, 'km-collect'), seul = [periode('Bruno Deux', '2026-01-10', null)], q = 'q=' + encodeURIComponent(Q); jour('2027-02-01');
  for (const [m, P, chauffeur] of [['après un autre', undefined, 'Bruno Deux'], ['seul conducteur', seul, 'Bruno Deux'], ['prénom seul sur le véhicule', [periode('Bruno', '2026-01-10', null)], 'Bruno'], ['nom écrit autrement que sur sa fiche', [periode('Bruno Deuxx', '2026-01-10', null)], 'Bruno Deuxx'], ['nom seulement dans l\'historique', seul, ''], ['sans période', [], 'Bruno Deux']]) {
    depart(chauffeur, { ...(P ? { vehicle_assignments: P } : {}), documents: docs().slice(1), declarations_conducteur: [decl('dB', 'choc de Bruno', '2027-01-05')] }); const r = await lire(f, QR);
    expect(r, m).toMatchObject({ s: 200, ok: true, plaque: 'ZZ-101-ZZ', chauffeur: '', kmConnu: 1000, conducteur: { prenom: 'Bruno', nom: 'Deux', name: 'Bruno Deux', key: 'bruno-deux', tel: 'TEL bruno-deux' } }); expect(r.amendes.map((a) => a.numeroAvis), m).toEqual(['AVIS Bruno Deux']); expect(r.docs.map((d) => d.label), m).toEqual(['Carte mémo']); if (P === undefined) expect(r.edl).toHaveLength(1);
    expect(await lire(f, q), m).toMatchObject({ s: 200, plaque: 'ZZ-101-ZZ', kmConnu: 1000 }); expect(await mes(f), m).toEqual(['dB']); expect(await envoyer(f, { action: 'editDeclaration', q: Q, id: 'dB', description: 'précisé' }), m).toMatchObject({ s: 200, ok: true });
    for (const o of [{ km: 1500 }, { action: 'declaration', description: 'nouveau choc' }, { action: 'question', description: 'une question' }, { action: 'edl', sens: 'restitution', photos }]) expect(await envoyer(f, { q: Q, ...o }), m + ' ' + o.action).toMatchObject({ s: 200, ok: true });
    expect(SRV.db.vehicules[0].km, m).toBe(1500); expect(SRV.db.km_requests.at(-1), m).toMatchObject({ source: 'qr', km_recu: 1500 }); expect(await mes(f), m + ' : ce qu\'il vient d\'envoyer, relevé et état des lieux compris').toHaveLength(5);
  }
});
test('demande de relevé reçue par e-mail : même fonctionnement qu\'avant, avant comme après le changement de conducteur', async ({}, info) => {
  const f = await charger(info, 'km-collect'); jour('2027-02-01'); for (const [t, nom] of [['mA', 'Alba Un'], ['mB', 'Bruno Deux']]) { depart('Bruno Deux'); const g = await lire(f, 't=' + t); expect(g).toMatchObject({ s: 200, chauffeur: nom, kmConnu: 1000 }); expect(JSON.stringify(g)).not.toContain('TEL'); expect(await envoyer(f, { t, km: 1500 })).toMatchObject({ ok: true }); expect(SRV.db.vehicules[0].km).toBe(1500); }
  expect((await lire(f, 'q=mB&full=1')).s, 'une demande de relevé n\'ouvre pas l\'espace').toBe(404);
});
