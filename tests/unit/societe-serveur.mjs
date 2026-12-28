// Fonctions serveur : aucune société de secours, et l'adresse d'envoi n'est jamais celle d'une autre société. Usage : node tests/unit/societe-serveur.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { societeDuLien, expediteurPlateforme, expediteurSociete } from '../../supabase/functions/_shared/societe.mjs';

const db = (v) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => { if (v === 'panne') throw new Error('panne'); return { data: v === undefined ? null : { societe: v } }; } }) }) }) });
const soc = (ligne, v) => societeDuLien(db(v), ligne);
assert.equal(await soc({ societe: 'SOC-A', vehicule_id: 'V' }, 'SOC-A'), 'SOC-A');
assert.equal(await soc({ societe: null, vehicule_id: 'V' }, 'SOC-B'), 'SOC-B', 'ancienne ligne : la société du véhicule');
assert.equal(await soc({ societe: ' ', vehicule_id: 'V' }, null), '', 'inconnue partout : refus');
assert.equal(await soc({ societe: 'SOC-A', vehicule_id: 'V' }, 'SOC-B'), '', 'véhicule passé à une autre société : refus');
assert.equal(await soc({ societe: 'SOC-A', vehicule_id: 'V' }, 'panne'), 'SOC-A', 'base indisponible : l\'étiquette suffit');
assert.equal(await soc({ societe: 'SOC-A' }), 'SOC-A'); assert.equal(await soc({}), ''); assert.equal(await soc(null), '');

const P = expediteurPlateforme('');
assert.equal(P, 'Parc Pilot <envoi@parc-pilot.fr>'); assert.equal(expediteurPlateforme('X <onboarding@resend.dev>'), P); assert.equal(expediteurPlateforme('Z <z@exemple.test>'), 'Z <z@exemple.test>');
assert.deepEqual(expediteurSociete({ mailExpediteur: 'flotte@client.test', mailDomaineEnvoi: '@envoi.client.test' }, 'Client', P), { from: 'Client <flotte@envoi.client.test>', replyTo: 'flotte@client.test' }, 'domaine à elle : inchangé');
assert.deepEqual(expediteurSociete({ mailExpediteur: 'flotte@client.test' }, 'Client', P), { from: 'Client <envoi@parc-pilot.fr>', replyTo: 'flotte@client.test' }, 'sans domaine vérifié : adresse commune, réponses chez elle');
assert.deepEqual(expediteurSociete({}, 'Client <x>', P), { from: 'Client x <envoi@parc-pilot.fr>', replyTo: '' }); assert.deepEqual(expediteurSociete(null, 'Parc Pilot', P), { from: P, replyTo: '' });

// Garde-fou : « PXP » (ou l'ancienne ligne « global ») ne redevient jamais une valeur de repli. Seule exception : ULYS_SOCIETE, propriétaire réel de la clé Ulys.
const D = new URL('../../supabase/functions/', import.meta.url), fautes = [];
for (const f of fs.readdirSync(D, { recursive: true }).filter((x) => /\.(ts|mjs)$/.test(x))) fs.readFileSync(new URL(f, D), 'utf8').split('\n').forEach((l, i) => {
  const code = l.replace(/^\s*\/\/.*|\s\/\/.*$/g, ''); if (/ULYS_SOCIETE/.test(code) || /row\.id === "global"\) continue/.test(code)) return;
  if (/['"](PXP|global)['"]/.test(code) || /@projectxparis\.fr/.test(code)) fautes.push(`${f}:${i + 1} ${code.trim().slice(0, 100)}`); });
assert.deepEqual(fautes, []);
console.log('✅ Serveur : aucune société de secours, expéditeur propre à chaque société.');
