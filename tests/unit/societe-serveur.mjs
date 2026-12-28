// Fonctions serveur : aucune société de secours, et l'adresse d'envoi n'est jamais celle d'une autre société. Usage : node tests/unit/societe-serveur.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { dossierSociete, fichierDeLaSociete, societeDuLien, expediteurPlateforme, expediteurSociete } from '../../supabase/functions/_shared/societe.mjs';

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

const F = (chemin, soc, espace = 'scans') => fichierDeLaSociete('https://x.test/storage/v1/object/public/' + espace + '/' + chemin + '?v=1', soc);
assert.deepEqual(F('societes/soc-b/a%20b.pdf', 'SOC-B'), { bucket: 'scans', path: 'societes/soc-b/a b.pdf' }); assert.equal(F('societes/pxp/a.pdf', 'SOC-B'), null, 'dossier d\'une autre'); assert.equal(F('societes/soc-b2/a.pdf', 'SOC-B'), null, 'nom qui commence pareil');
assert.equal(F('ancien/a.pdf', 'SOC-B'), null); assert.deepEqual(F('ancien/a.pdf', 'PXP').path, 'ancien/a.pdf'); assert.equal(F('societes/soc-b/../pxp/a.pdf', 'SOC-B'), null); assert.equal(F('societes/soc-b/%2E%2E/pxp/a.pdf', 'SOC-B'), null); assert.equal(F('societes/soc-b/a.pdf', 'SOC-B', 'autre'), null); assert.equal(F('societes/soc-b/a.pdf', ''), null);
assert.equal(fichierDeLaSociete('https://drive.google.com/file/d/x', 'SOC-B'), undefined); assert.equal(dossierSociete('Été & Cie'), 'societes/t-cie'); assert.throws(() => dossierSociete(''));

// Mail envoyé depuis le site par le CEO : sans domaine vérifié, adresse commune au nom de la société (son adresse à elle serait refusée).
{ const src = fs.readFileSync('assets/js/supabase-client.js', 'utf8'), i = src.indexOf('const _parseEmails ='), code = src.slice(i, src.indexOf('// ===== Authentification', i));
  const envoi = async (profil) => { let recu; const FP = { societeProfil: () => profil, settings: { get: () => ({ societe: { nom: 'Soc B' } }) } }; new Function('FP', 'client', code)(FP, { functions: { invoke: async (n, o) => { recu = o.body; return { data: { ok: true } }; } } }); await FP.sendEmail({ to: 'a@exemple.test' }); return [recu.from, recu.replyTo]; };
  assert.deepEqual(await envoi({ mailExpediteur: 'contact@soc-b.test' }), ['Soc B <envoi@parc-pilot.fr>', 'contact@soc-b.test']); assert.deepEqual(await envoi({ mailExpediteur: 'contact@soc-b.test', mailDomaineEnvoi: 'envoi.soc-b.test' }), ['Soc B <contact@envoi.soc-b.test>', 'contact@soc-b.test']); }

// Garde-fou : « PXP » (ou l'ancienne ligne « global ») ne redevient jamais une valeur de repli. Seule exception : ULYS_SOCIETE, propriétaire réel de la clé Ulys.
const D = new URL('../../supabase/functions/', import.meta.url), fautes = [];
for (const f of fs.readdirSync(D, { recursive: true }).filter((x) => /\.(ts|mjs)$/.test(x))) fs.readFileSync(new URL(f, D), 'utf8').split('\n').forEach((l, i) => {
  const code = l.replace(/^\s*\/\/.*|\s\/\/.*$/g, ''); if (/ULYS_SOCIETE|PROPRIETAIRE_ANCIENS_FICHIERS =/.test(code) || /row\.id === "global"\) continue/.test(code)) return;
  if (/['"](PXP|global)['"]/.test(code) || /@projectxparis\.fr/.test(code)) fautes.push(`${f}:${i + 1} ${code.trim().slice(0, 100)}`); });
assert.deepEqual(fautes, []);
console.log('✅ Serveur : aucune société de secours, expéditeur propre à chaque société.');
