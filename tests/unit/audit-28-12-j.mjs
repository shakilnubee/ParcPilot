// RELECTURE DE L'AUDIT DU 28/12 — le lien personnel « choisir son mot de passe » (?token_hash=…) n'est jamais rangé dans le cache hors ligne.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ranges = [], ecoute = {}, cache = { put: async (r) => { ranges.push(r.url); }, add: async () => {} };
const self = { location: { origin: 'https://parc-pilot.fr' }, addEventListener: (n, f) => { ecoute[n] = f; }, skipWaiting() {}, clients: {}, registration: {} };
vm.runInNewContext(readFileSync(new URL('../../sw.js', import.meta.url), 'utf8'), { self, URL, Response, setTimeout, clearTimeout, Promise, caches: { open: async () => cache, match: async () => undefined, keys: async () => [] }, fetch: async () => new Response('page', { status: 200 }) });
const visiter = async (url) => { let r; ecoute.fetch({ request: { url, method: 'GET', mode: 'navigate', headers: new Headers({ accept: 'text/html' }) }, respondWith: (p) => { r = p; }, waitUntil() {} }); assert.equal(await (await r).text(), 'page'); await new Promise((f) => setTimeout(f, 20)); };
await visiter('https://parc-pilot.fr/pages/vehicules.html'); assert.deepEqual(ranges, ['https://parc-pilot.fr/pages/vehicules.html'], 'une page ordinaire reste disponible hors ligne');
await visiter('https://parc-pilot.fr/login.html?type=recovery&token_hash=essai'); await visiter('https://parc-pilot.fr/login.html?token_hash=essai&type=invite'); assert.equal(ranges.length, 1, 'le lien personnel n\'est pas gardé');
console.log('✅ sw.js : lien personnel jamais gardé dans le cache');
