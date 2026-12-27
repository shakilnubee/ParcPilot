// Le VRAI code du serveur (supabase/functions/gmail-actions/index.ts), exécuté sans réseau : fausse base, faux Gmail, faux envoi de
// notifications. Playwright sait lire le TypeScript ; seules les deux bibliothèques distantes sont remplacées.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const FAUX = `const cle = (t) => ({ gmail_traites: 'dedup_key', gmail_connexions: 'societe' })[t] || 'id';
export const createClient = () => ({ auth: { getUser: async () => ({ data: { user: null } }) }, rpc: async () => ({ data: null, error: {} }), from(t) {
  const q = { op: 'select', f: [] }, p = {}; for (const op of ['insert', 'update', 'upsert', 'delete']) p[op] = (v) => { q.op = op; q.v = v; return p; };
  Object.assign(p, { select: () => p, eq: (c, v) => { q.f.push((r) => String(r[c]) === String(v)); return p; }, in: (c, v) => { q.f.push((r) => v.includes(r[c])); return p; },
    then: (a, b) => Promise.resolve().then(() => { const DB = globalThis.DB; if (DB[t] === null || (globalThis.REFUS && globalThis.REFUS(t, q))) return { data: null, error: { message: 'refus ' + t } };
      const T = (DB[t] = DB[t] || []), L = T.filter((r) => q.f.every((f) => f(r))); if (q.op === 'select') return { data: structuredClone(L), error: null }; if (q.op === 'update') L.forEach((r) => Object.assign(r, q.v)); if (q.op === 'insert') T.push(q.v); if (q.op === 'delete') DB[t] = T.filter((r) => !L.includes(r));
      if (q.op === 'upsert') { if (T.find((r) => r[cle(t)] === q.v[cle(t)])) return { data: [], error: null }; T.push(structuredClone(q.v)); return { data: [q.v], error: null }; } return { data: null, error: null }; }).then(a, b) });
  for (const m of ['order', 'limit', 'gte', 'lte', 'is', 'not', 'or', 'neq', 'maybeSingle', 'single']) p[m] = p[m] || (() => p); return p; } });
export default { setVapidDetails() {}, sendNotification: async (s, b) => { globalThis.PUSH.push(JSON.parse(b).body); } };`;

let appeler, BOITE = {}; const vraiFetch = globalThis.fetch;
const mail = (id, de, objet, texte, pieces = []) => ({ id, threadId: id, internalDate: '1766700000000', snippet: texte, labelIds: ['INBOX', 'L1'], payload: { headers: [{ name: 'From', value: de }, { name: 'Subject', value: objet }],
  parts: [{ mimeType: 'text/plain', body: { data: Buffer.from(texte).toString('base64url') } }, ...pieces.map((f, i) => ({ filename: f, mimeType: /pdf$/.test(f) ? 'application/pdf' : 'application/octet-stream', body: { attachmentId: 'at' + i, size: 90000 } }))] } });
const E = 'Assureur <contact@assureur-exemple.fr>', REGLE = { id: 'RG-1', societe: 'SOC-A', nom: 'Tout contact', type: 'expediteur', expediteur: 'contact@assureur-exemple.fr', objet: '', pieces: 'toutes', notification: '', domaine: 'inconnu', actif: true };
const base = (regles) => { globalThis.PUSH = []; globalThis.REFUS = null; globalThis.DB = { gmail_connexions: ['SOC-A', 'SOC-B'].map((societe) => ({ societe, refresh_token: 'r', created_at: '2025-01-01', watch_label_id: 'L1' })), vehicules: ['SOC-A', 'SOC-B'].map((societe) => ({ societe, immat: 'ZZ-101-AA' })), gmail_regles: regles, push_subscriptions: [], gmail_a_verifier: [], gmail_traites: [] }; };
const lancer = async (corps) => (await (await appeler(new Request('http://x', { method: 'POST', headers: { 'x-cron-secret': 's' }, body: JSON.stringify({ action: 'run', ...corps }) }))).json()).par_societe[0], statuts = () => Object.fromEntries(globalThis.DB.gmail_a_verifier.map((m) => [m.message_id, m.statut]));

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, info) => {
  const env = { SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x', GMAIL_OAUTH_CLIENT_ID: 'a', GMAIL_OAUTH_CLIENT_SECRET: 'b', GMAIL_ACTIONS_ENABLED: '1', GMAIL_ACTIONS_SECRET: 's', VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'q' };
  globalThis.Deno = { env: { get: (k) => env[k] }, serve: (f) => { appeler = f; } };
  globalThis.fetch = async (u) => { const J = (o) => ({ ok: true, status: 200, json: async () => o }); if (/oauth2/.test(u)) return J({ access_token: 't' }); const m = String(u).match(/messages\/([^?]+)\?/); if (m) return J(BOITE[m[1]]); if (/messages\?/.test(u)) return J({ messages: Object.keys(BOITE).map((id) => ({ id })) }); throw new Error('réseau interdit : ' + u); };
  const faux = info.outputPath('faux.mjs'), copie = info.outputPath('gmail-actions.ts'), F = path.resolve('supabase/functions/gmail-actions/index.ts'); writeFileSync(faux, FAUX);
  let s = readFileSync(F, 'utf8'); for (const [a, b] of [['"https://esm.sh/@supabase/supabase-js@2"', faux], ['"npm:web-push@3.6.7"', faux], ['"../_shared/triage.mjs"', path.resolve('supabase/functions/_shared/triage.mjs')], ['"../_shared/regles-mails.mjs"', path.resolve('supabase/functions/_shared/regles-mails.mjs')]]) { expect(s).toContain(a); s = s.replace(a, JSON.stringify(pathToFileURL(b).href)); }
  writeFileSync(info.outputPath('package.json'), '{"type":"module"}'); writeFileSync(copie, s); await import(pathToFileURL(copie).href); expect(typeof appeler).toBe('function');
});
test.afterAll(() => { globalThis.fetch = vraiFetch; delete globalThis.Deno; delete globalThis.DB; delete globalThis.PUSH; delete globalThis.REFUS; });
const boite = () => { BOITE = { k: mail('k', E, 'Véhicule ZZ-101-AA', 'Voir le document.', ['constat_amiable_signe.pdf']), c: mail('c', E, 'Véhicule ZZ-101-AA', 'Voir le document.', ['contrat_assurance.pdf']), s: mail('s', E, 'Sinistre ZZ-101-AA', 'Votre sinistre'), i: mail('i', E, 'Info véhicule ZZ-101-AA', 'Notre lettre du mois.'), a: mail('a', 'x@exemple.fr', 'Bonjour', 'Je vous écris pour déclarer un accident survenu ce matin avec ma voiture.') }; };

test('règle d\'expéditeur : l\'information est écartée avec son motif, le constat, le contrat et le sinistre restent proposés', async () => {
  boite(); base([REGLE]); const r = await lancer({ societe: 'SOC-A' }); expect(statuts()).toEqual({ k: 'a_verifier', c: 'a_verifier', s: 'a_verifier', i: 'ecarte', a: 'a_verifier' }); expect(r).toMatchObject({ proposes: 4, ecartes: 1, erreurs: 0 });
  expect(globalThis.DB.gmail_a_verifier.find((m) => m.message_id === 'i')).toMatchObject({ motif_blocage: 'Règle « Tout contact »', payload: { regleId: 'RG-1', motifAvant: expect.any(String) } });
});
test('un mail retiré ne revient pas, un mail restauré ne repart pas (« Récupérer les mails »)', async () => {
  boite(); base([REGLE]); await lancer({ societe: 'SOC-A' }); const m = (id) => globalThis.DB.gmail_a_verifier.find((x) => x.message_id === id); m('i').statut = 'a_verifier'; m('s').statut = 'retire'; const r = await lancer({ societe: 'SOC-A', backfillDays: 30 });
  expect(statuts()).toMatchObject({ i: 'a_verifier', s: 'retire' }); expect(r).toMatchObject({ proposes: 0, ecartes: 0 });
});
test('la règle d\'une société ne s\'applique pas à une autre ; sans la table des règles, tout est proposé', async () => {
  boite(); base([REGLE]); await lancer({ societe: 'SOC-B' }); expect(statuts().i).toBe('a_verifier'); base(null); const r = await lancer({ societe: 'SOC-A' }); expect(statuts().i).toBe('a_verifier'); expect(r.erreurs).toBe(0);
});
test('écriture refusée : comptée en erreur, et reprise à la synchro suivante', async () => {
  boite(); base([]); globalThis.REFUS = (t, q) => t === 'gmail_a_verifier' && q.op === 'upsert'; expect(await lancer({ societe: 'SOC-A' })).toMatchObject({ proposes: 0, deja: 0, erreurs: 5 }); expect(globalThis.DB.gmail_a_verifier).toHaveLength(0);
  globalThis.REFUS = null; expect(await lancer({ societe: 'SOC-A' })).toMatchObject({ proposes: 5, erreurs: 0 });
});
test('facture électronique (.xml.p7m) : montrée comme une pièce, jamais écartée par une règle « sans pièce jointe »', async () => {
  BOITE = { v: mail('v', 'Officina <fatture@officina-esempio.it>', 'Fattura del mese veicolo ZZ-101-AA', 'Fattura elettronica in allegato.', ['IT_FPA01.xml.p7m']) }; base([{ ...REGLE, type: 'similaire', expediteur: 'fatture@officina-esempio.it', objet: 'Fattura del mese veicolo …', pieces: 'sans', domaine: 'facture' }]);
  await lancer({ societe: 'SOC-A' }); expect(statuts()).toEqual({ v: 'a_verifier' }); expect(globalThis.DB.gmail_a_verifier[0].pieces).toMatchObject([{ filename: 'IT_FPA01.xml.p7m', analysable: false }]);
});
