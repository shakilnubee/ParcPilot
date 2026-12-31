// RÉSERVATION PUBLIQUE : les heures sont celles de Paris, sur un serveur en UTC. Vrai code de la fonction, fausse base, aucun envoi réel. Données inventées.
process.env.TZ = 'UTC';   // comme le serveur
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { installerFausseBase, compte } from './fixtures/fausse-base';

const S = 'SOC-H', FAUX = `export const createClient = () => ({ from(t) { let v; const p = {}, L = () => (globalThis.RESA.db[t] = globalThis.RESA.db[t] || []); for (const m of ['select', 'eq', 'in', 'delete']) p[m] = () => p; p.insert = (x) => { v = x; return p; }; p.then = (a, b) => Promise.resolve().then(() => { if (v) L().push(v); return { data: structuredClone(L()), error: null }; }).then(a, b); return p; }, storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) } });
export default { setVapidDetails() {}, sendNotification: async (s, b) => { globalThis.RESA.push.push(JSON.parse(b).body); } };`;
let f; const vraiFetch = globalThis.fetch;
test.beforeEach(async ({}, info) => {
  globalThis.RESA = { mails: [], push: [], db: { push_subscriptions: [{ id: 'p', endpoint: 'e', p256dh: 'k', auth: 'a' }], vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif' }],
    app_settings: [{ id: S, data: { reservationToken: 'jeton', reservablesCfg: { vehicules: ['V1'] }, societe: { nom: S }, profil: { mailExpediteur: 'gestion@exemple.test' }, reservations: [{ id: 'R1', vehicule: 'zz101zz', debut: '2027-07-05', heureDebut: '10:00', fin: '2027-07-05', heureFin: '12:00' }, { id: 'R2', vehicule: 'ZZ-101-ZZ', debut: '2027-01-05', heureDebut: '10:00', fin: '2027-01-05', heureFin: '12:00' }] } }] } };
  globalThis.fetch = async (u, o) => { globalThis.RESA.mails.push(JSON.parse(o.body)); return new Response('{}'); };
  const faux = info.outputPath('faux.mjs'), copie = info.outputPath('reservation.ts'), D = path.resolve('supabase/functions/reservation'); writeFileSync(faux, FAUX); writeFileSync(info.outputPath('package.json'), '{"type":"module"}');
  writeFileSync(copie, readFileSync(path.join(D, 'index.ts'), 'utf8').replace(/from "([^"]+)"/g, (m, x) => 'from ' + JSON.stringify(pathToFileURL(/^\./.test(x) ? path.resolve(D, x) : faux).href)));
  globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x', VAPID_PUBLIC_KEY: 'x', VAPID_PRIVATE_KEY: 'x', RESEND_API_KEY: 'x' })[k] }, serve: (x) => { f = x; } }; await import(pathToFileURL(copie).href);
});
test.afterEach(() => { globalThis.fetch = vraiFetch; delete globalThis.RESA; delete globalThis.Deno; });
const libre = async (debut, fin) => (await (await f(new Request('https://f.test/?t=jeton&debut=' + debut + '&fin=' + fin))).json()).vehicules.length === 1;
const demander = async (debut, fin, o = {}) => (await f(new Request('https://f.test/', { method: 'POST', body: JSON.stringify({ action: 'submit', t: 'jeton', vehiculeId: 'V1', debut, fin, nom: 'Zoé TEST', email: 'zoe@exemple.test', ...o }) }))).status;

test('réservation confirmée de 10 h à 12 h : ce créneau est pris, été comme hiver ; juste avant et juste après restent libres', async () => {
  // été : 10 h à Paris = 8 h UTC ; hiver : 9 h UTC
  expect([await libre('2027-07-05T08:00:00Z', '2027-07-05T10:00:00Z'), await libre('2027-07-05T06:00:00Z', '2027-07-05T08:00:00Z'), await libre('2027-07-05T10:00:00Z', '2027-07-05T12:00:00Z')]).toEqual([false, true, true]);
  expect([await libre('2027-01-05T09:00:00Z', '2027-01-05T09:30:00Z'), await libre('2027-01-05T08:00:00Z', '2027-01-05T09:00:00Z'), await libre('2027-01-05T11:00:00Z', '2027-01-05T12:00:00Z')]).toEqual([false, true, true]);
  expect(await demander('2027-07-05T08:30:00Z', '2027-07-05T09:00:00Z')).toBe(409);
});
test('notification et e-mails : l\'heure écrite est celle de Paris, en français comme en anglais', async () => {
  expect(await demander('2027-07-06T08:00:00Z', '2027-07-06T16:30:00Z')).toBe(200); const per = '06/07/2027 10:00 → 06/07/2027 18:30';
  expect(RESA.push[0]).toContain(per); expect(RESA.mails).toHaveLength(2); for (const m of RESA.mails) { expect(m.html).toContain(per); expect(m.text).toContain(per); }
  RESA.mails = []; expect(await demander('2027-01-06T08:00:00Z', '2027-01-06T16:30:00Z', { lang: 'en' })).toBe(200); expect(RESA.mails[1].text).toContain('06/01/2027 09:00 → 06/01/2027 17:30');
});
test.describe('à Paris, juste après minuit', () => {
  test.use({ timezoneId: 'Europe/Paris' });
  test('page publique et « Réserver » : les dates proposées sont aujourd\'hui et demain, pas la veille', async ({ page, context }) => {
    await installerFausseBase(context, { profil: compte(S, 'gestionnaire'), tables: { vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Exemple', modele: 'Un', statut: 'actif', societe: S }] } }); await page.route('**/functions/v1/reservation**', (r) => r.fulfill({ json: { ok: true, societe: S, vehicules: [], total: 0 } }));
    await page.clock.setFixedTime(new Date('2027-07-05T22:30:00Z'));   // 6 juillet, 0 h 30
    await page.goto('/reserver.html?t=jeton'); expect([await page.inputValue('#d-debut'), await page.inputValue('#d-fin')]).toEqual(['2027-07-06', '2027-07-07']);
    await page.goto('/pages/emprunts.html'); await page.waitForFunction(() => window.FP && FP.baseLue && FP.baseLue()); await page.evaluate(() => document.getElementById('btn-reserve').click()); await expect(page.locator('#modal-resa')).toHaveClass(/open/); expect(await page.inputValue('#r-debut')).toMatch(/2027-07-07|07\/07\/2027/);
  });
});
