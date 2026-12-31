// AUDIT DU 31/12 — envois automatiques (vrai code de km-relance, sans réseau) : bon conducteur, langue, pièce jointe téléchargeable. Aucun e-mail envoyé. Données 100 % inventées.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const ENV = { SUPABASE_URL: 'https://base.test', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_ANON_KEY: 'x', RESEND_API_KEY: 'r', KM_RELANCE_SECRET: 's' }, vraiFetch = globalThis.fetch;
let f; test.describe.configure({ mode: 'serial' });
test.afterAll(() => { globalThis.fetch = vraiFetch; delete globalThis.Deno; });
async function charger(info) {
  if (f) return f; const D = path.resolve('supabase/functions/km-relance'), copie = info.outputPath('km-relance.ts'); writeFileSync(info.outputPath('package.json'), '{"type":"module"}');
  writeFileSync(copie, readFileSync(path.join(D, 'index.ts'), 'utf8').replace(/from "(\.[^"]+)"/g, (m, x) => 'from ' + JSON.stringify(pathToFileURL(path.resolve(D, x)).href)));
  globalThis.Deno = { env: { get: (k) => ENV[k] }, serve: (x) => { f = x; } }; await import(pathToFileURL(copie).href); return f;
}
const jour = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + n * 864e5));
const COND = ['Zoé TEST', 'Paul ESSAI'].map((name) => ({ key: name.toLowerCase().replace('é', 'e').replace(' ', '-'), name, prenom: name.split(' ')[0], nom: name.split(' ')[1], email: name.split(' ')[0].toLowerCase().replace('é', 'e') + '@exemple.test', societe: 'SOC-Z' }));
async function lancer(info, { veh = {}, data = {}, demandes = [], signature = true, refus = false, ecrits = [] }) {
  const mails = [], k = await charger(info), T = { app_settings: [{ id: 'SOC-Z', data: { societe: { nom: 'Transports Zed' }, profil: { mailExpediteur: 'contact@zed.test' }, condLangues: { 'zoe-test': 'en' }, ...data } }], conducteurs: COND, km_requests: demandes,
    vehicules: [{ id: 'V1', immat: 'ZZ-101-ZZ', marque: 'Peugeot', modele: '208', societe: 'SOC-Z', km: 1000, statut: 'actif', chauffeur: 'Zoé TEST', ...veh }] };
  globalThis.fetch = async (u, o = {}) => {
    const rep = (d, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => d, text: async () => '' }), url = String(u);
    if (/km_requests/.test(url) && o.method && o.method !== 'GET') ecrits.push([o.method, url.split('?')[1] || '', JSON.parse(o.body)]);
    if (/resend/.test(url)) { mails.push(JSON.parse(o.body)); return rep({}, !refus); } if (/storage\/v1\/object\/sign/.test(url)) return signature ? rep({ signedURL: '/object/sign/scans/x?token=t' }) : rep({}, false);
    if (/push_log/.test(url)) return rep([{}]); const m = url.match(/rest\/v1\/([a-z_]+)/); return rep((!o.method || o.method === 'GET') && m ? T[m[1]] || [] : []);
  };
  const r = await k(new Request('https://f.test/', { method: 'POST', headers: { 'x-cron-secret': 's' }, body: '{}' })); expect(r.status).toBe(200); return mails;
}
const URL_PDF = 'https://base.test/storage/v1/object/public/scans/societes/', garage = (dossier) => ({ prestataires: [{ id: 'g', nom: 'Garage Z', pdfUrl: URL_PDF + dossier + '/garage.pdf' }], vehGarage: { V1: 'g' } });

test('rappel de la veille à une conductrice anglophone : tout en anglais, agenda compris ; fiche du garage jointe par un lien signé', async ({}, info) => {
  const [m] = await lancer(info, { veh: { prochain_ct: jour(1) }, data: garage('soc-z') }), ics = Buffer.from(m.attachments[0].content, 'base64').toString();
  expect(m.to).toContain('zoe@exemple.test'); expect(m.html).toContain('<html lang="en">'); expect([m.subject, m.html, m.text, ics].join(' ')).not.toMatch(/Bonjour|Véhicule|Contrôle|demain|\{[a-z]+\}/); expect(m.html).toContain('Transports Zed');
  expect(m.attachments.map((a) => a.path)).toEqual([undefined, 'https://base.test/storage/v1/object/sign/scans/x?token=t']);
});
test('fiche du garage introuvable, ou rangée chez une autre société : le rappel part, sans elle', async ({}, info) => {
  for (const o of [{ data: garage('soc-z'), signature: false }, { data: garage('autre') }]) { const [m] = await lancer(info, { veh: { prochain_ct: jour(1) }, ...o }); expect(m.attachments.map((a) => a.filename)).toEqual(['rendez-vous.ics']); }
});
test('relance du kilométrage : le conducteur a changé depuis la demande, c\'est le nouveau qui la reçoit ; sinon la même personne', async ({}, info) => {
  const notif = { releveKmDebut: jour(-10), releveKmJourMois: Math.min(28, +jour(-10).slice(8)), releveKmRelanceJours: 7 }, demandes = [{ vehicule_id: 'V1', societe: 'SOC-Z', chauffeur: 'Zoé TEST', email: 'zoe.perso@exemple.test', sent_at: new Date(Date.now() - 9 * 864e5).toISOString() }];
  const [a] = await lancer(info, { data: { notif }, demandes }); expect(a.to).toEqual(['zoe.perso@exemple.test']); expect(a.text).toMatch(/^Hello Zoé/);
  const [b] = await lancer(info, { veh: { chauffeur: 'Paul ESSAI' }, data: { notif }, demandes }); expect(b.to).toEqual(['paul@exemple.test']); expect(b.text).toMatch(/^Bonjour Paul/);
  expect(await lancer(info, { veh: { chauffeur: '—' }, data: { notif }, demandes })).toEqual([]);
});
test('demande de kilométrage refusée par le service d\'envoi : elle ne compte pas comme envoyée ; acceptée : elle compte', async ({}, info) => {
  const notif = { releveKmDebut: jour(-2), releveKmJourMois: Math.min(28, +jour(-2).slice(8)), releveKmRelanceJours: 7 };
  for (const refus of [true, false]) { const ecrits = [], m = await lancer(info, { data: { notif }, refus, ecrits }); expect(m).toHaveLength(1); expect(ecrits[0][0]).toBe('POST'); expect(ecrits[0][2].sent_at).toBeTruthy();
    expect(ecrits.slice(1)).toEqual(refus ? [['PATCH', 'token=eq.' + ecrits[0][2].token, { sent_at: null }]] : []); }
});
