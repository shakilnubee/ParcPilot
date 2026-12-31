// Vrai code de la fonction publique `reservation`, branché sur des listes en mémoire : aucun envoi réel, aucun réseau. Réserver au serveur : fuseau UTC.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { guichet } from './guichet.js';

const FAUX = `export const createClient = () => ({ rpc: (nom, a) => globalThis.RESA.rpc(nom, a), from(t) { let v; const p = {}, L = () => (globalThis.RESA.db[t] = globalThis.RESA.db[t] || []); for (const m of ['select', 'eq', 'in', 'delete']) p[m] = () => p; p.insert = (x) => { v = x; return p; }; p.then = (a, b) => Promise.resolve().then(() => { if (globalThis.RESA.panne === t) return { data: null, error: { message: 'panne' } }; if (v) L().push(v); return { data: structuredClone(L()), error: null }; }).then(a, b); return p; }, storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) } });
export default { setVapidDetails() {}, sendNotification: async (s, b) => { globalThis.RESA.push.push(JSON.parse(b).body); } };`;
const vraiFetch = globalThis.fetch;

/** → { R (listes, e-mails, notifications), libre(debut, fin), demander(debut, fin, o) }. R.sansGuichet : migration pas encore passée ; R.panne = 'nom de table' ou 'fp_reserver'. */
export async function demarrerReservation(info, { societe, reservations = [], lignes = [] }) {
  let f; const R = globalThis.RESA = { mails: [], push: [], db: { push_subscriptions: [{ id: 'p', endpoint: 'e', p256dh: 'k', auth: 'a' }], vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif' }], reservations: lignes,
    app_settings: [{ id: societe, data: { reservationToken: 'jeton', reservablesCfg: { vehicules: ['V1'] }, societe: { nom: societe }, profil: { mailExpediteur: 'gestion@exemple.test' }, reservations } }] },
  rpc: async (nom, a) => (R.sansGuichet ? { data: null, error: { code: 'PGRST202' } } : R.panne === nom ? { data: null, error: { message: 'délai dépassé' } } : { data: guichet(R.db.app_settings.find((l) => l.id === a.p_societe), R.db.reservations, a.p_societe, a.p_type, a.p_resa), error: null }) };
  globalThis.fetch = async (u, o) => { R.mails.push(JSON.parse(o.body)); return new Response('{}'); };
  const faux = info.outputPath('faux.mjs'), copie = info.outputPath('reservation.ts'), D = path.resolve('supabase/functions/reservation'); writeFileSync(faux, FAUX); writeFileSync(info.outputPath('package.json'), '{"type":"module"}');
  writeFileSync(copie, readFileSync(path.join(D, 'index.ts'), 'utf8').replace(/from "([^"]+)"/g, (m, x) => 'from ' + JSON.stringify(pathToFileURL(/^\./.test(x) ? path.resolve(D, x) : faux).href)));
  globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x', VAPID_PUBLIC_KEY: 'x', VAPID_PRIVATE_KEY: 'x', RESEND_API_KEY: 'x' })[k] }, serve: (x) => { f = x; } }; await import(pathToFileURL(copie).href);
  return { R, libre: async (debut, fin) => (await (await f(new Request('https://f.test/?t=jeton&debut=' + debut + '&fin=' + fin))).json()).vehicules.length === 1,
    demander: async (debut, fin, o = {}) => { const r = await f(new Request('https://f.test/', { method: 'POST', body: JSON.stringify({ action: 'submit', t: 'jeton', vehiculeId: 'V1', debut, fin, nom: 'Zoé TEST', email: 'zoe@exemple.test', ...o }) })); return { statut: r.status, ...(await r.json()) }; } };
}
export function arreterReservation() { globalThis.fetch = vraiFetch; delete globalThis.RESA; delete globalThis.Deno; }
