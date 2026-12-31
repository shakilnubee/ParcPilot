#!/usr/bin/env node
/* Heure de Paris → instant, changements d'heure compris (supabase/functions/_shared/heure-paris.mjs). Lancer : node tests/unit/heure-paris.mjs */
process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
const { instantParis, quandParis } = await import('../../supabase/functions/_shared/heure-paris.mjs');
const z = (...x) => { const t = instantParis(...x); return t == null ? null : new Date(t).toISOString().slice(0, 16); };
for (const [x, attendu] of [[['2026-12-31', '10:00'], '2026-12-31T09:00'], [['2026-07-01', '10:00'], '2026-07-01T08:00'], [['2026-07-01', '9:05'], '2026-07-01T07:05'], [['2026-07-01', ''], '2026-06-30T22:00'], [['2026-07-01', '', true], '2026-07-01T21:59'],
  [['2027-03-28', '01:30'], '2027-03-28T00:30'], [['2027-03-28', '03:00'], '2027-03-28T01:00'], [['2027-03-28', '02:30'], '2027-03-28T01:30'], [['2026-10-25', '02:30'], '2026-10-25T00:30'], [['2026-10-25', '02:30', true], '2026-10-25T01:30'], [['2026-10-25', '03:00'], '2026-10-25T02:00'],
  [['2026-07-01T08:00:00Z', ''], '2026-07-01T08:00'], [['', '10:00'], null], [['n\'importe quoi', ''], null], [[null, null], null]]) assert.equal(z(...x), attendu, JSON.stringify(x));
for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2028, 0, 1); t += 3600000 * 7) { const [d, h] = quandParis(t).split(' '), [j, m, a] = d.split('/'), b = [0, 1].map((f) => instantParis(a + '-' + m + '-' + j, h, !!f)); assert.ok(b.includes(t), 'aller-retour ' + quandParis(t)); }
console.log('✅ heures de Paris : été, hiver, jours de changement d\'heure, aller-retour sur deux ans');
