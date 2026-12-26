// Assistant copilote — Phase 2 : AIDE FONCTIONNELLE (« comment faire X », « où trouver Y »).
//  Vérifie : (1) le planificateur route les vraies questions d'aide vers op='aide' ; (2) les questions de
//  DONNÉES ne sont PAS routées vers 'aide' ; (3) la recherche dans la base de connaissances (dérivée du
//  manuel) trouve un sujet pertinent avec un lien vers une VRAIE page. Jamais d'invention : tout vient du manuel.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const m = src.match(/\/\*<assistant-parse>\*\/([\s\S]*?)\/\*<\/assistant-parse>\*\//);
if (!m) { console.error('❌ Bloc <assistant-parse> introuvable'); process.exit(1); }

globalThis.window = { FP_DATA: { vehicules: [], amendes: [], factures: [], conducteurs: [] } };
const FP = { esc: s => s, euro: n => n + ' €' };
new Function('FP', m[1])(FP);
const A = FP.assistant;
const CTX = { marques: ['byd', 'tesla', 'renault'], now: new Date(2026, 11, 18) };
const opOf = q => { const p = A._plan(q, CTX); return p ? (p.op || p.intent) : null; };

const kb = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'js', 'assistant-kb.json'), 'utf8'));
const routeExiste = {};
const fileFor = r => { const f = String(r || '').split('#')[0]; if (routeExiste[f] === undefined) routeExiste[f] = f && fs.existsSync(path.join(ROOT, f)); return routeExiste[f]; };

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

// 1) Questions d'AIDE (cahier des charges) → op='aide'.
const AIDE = [
  'Comment ajouter un véhicule ?',
  'Comment attribuer une carte DKV ?',
  'Où modifier le plafond des dépenses alimentaires ?',
  'Comment exporter les amendes de plusieurs conducteurs ?',
  'Comment déclarer un sinistre ?',
  'Comment ajouter un conducteur ?',
  'Comment connecter ma boîte Gmail ?',
  'Pourquoi cette facture apparaît dans À vérifier ?',
  'Comment modifier l’immatriculation d’un véhicule ?',
  'Où retrouver les anciens états des lieux ?',
  'Comment est calculé le TCO ?',
  'Comment fonctionne la détection des anomalies de carburant ?',
  'Pourquoi mon KPI ne correspond pas au tableau des dépenses ?',
  'Comment savoir si toutes mes factures sont correctement importées ?',
  'à quoi sert le QR code ?',
  'comment configurer une automatisation ?',
];
console.log('=== 1) Questions d\'aide → op=aide ===');
AIDE.forEach(q => test('[aide] « ' + q + ' »', () => assert.equal(opOf(q), 'aide', 'obtenu ' + opOf(q))));

// 2) Questions de DONNÉES → surtout PAS 'aide' (elles gardent leur op chiffré).
const DATA = [
  'combien de BYD', 'cb de byd', 'amendes de septembre', 'coût carburant en novembre',
  'dernière facture de Total', 'coût des sinistres cette année', 'qui conduit ZN-242-MK',
  'taille de la flotte', 'amendes à payer',
];
console.log('=== 2) Questions de données → pas aide ===');
DATA.forEach(q => test('[data≠aide] « ' + q + ' »', () => assert.notEqual(opOf(q), 'aide', 'routé par erreur vers aide')));

// 3) Recherche KB : chaque question d'aide trouve un sujet pertinent (score ≥ 2) + lien vers une VRAIE page.
console.log('=== 3) Recherche KB pertinente + lien réel ===');
AIDE.forEach(q => test('[kb] « ' + q + ' » → sujet + route réelle', () => {
  const hits = A._kbSearch(kb, q);
  assert.ok(hits.length >= 1, 'aucun résultat');
  assert.ok(hits[0].s >= 2, 'score trop faible (' + hits[0].s + ')');
  assert.ok(fileFor(hits[0].e.route), 'route inexistante : ' + hits[0].e.route);
}));

// 4) Pertinence ciblée : quelques sujets doivent tomber sur la bonne section/page.
console.log('=== 4) Pertinence ciblée (bonne page) ===');
const cible = [
  ['Comment ajouter un véhicule ?', 'pages/vehicules.html'],
  ['Comment déclarer un sinistre ?', 'pages/sinistres.html'],
  ['Comment est calculé le TCO ?', 'pages/manuel.html#s-calculs'],
];
cible.forEach(([q, route]) => test('[cible] « ' + q +' » → ' + route, () => {
  const hits = A._kbSearch(kb, q).slice(0, 5);
  assert.ok(hits.some(h => (h.e.route || '') === route), 'attendu ' + route + ', top: ' + hits.slice(0, 3).map(h => h.e.route).join(', '));
}));

// 5) Robustesse : une recherche par mots-clés de contenu (sans « comment ») trouve quand même le sujet.
console.log('=== 5) Robustesse recherche contenu ===');
[['ajouter vehicule', 'pages/vehicules.html'], ['carte dkv conducteur', null], ['exporter amendes', null]].forEach(([q, route]) =>
  test('[contenu] « ' + q + ' »', () => {
    const hits = A._kbSearch(kb, q);
    assert.ok(hits.length && hits[0].s >= 2, 'pas de hit confiant');
    if (route) assert.ok(hits.slice(0, 6).some(h => (h.e.route || '') === route), 'page attendue absente du top');
  }));

console.log('\n' + (ko ? ('❌ ' + ko + ' échec(s), ' + ok + ' OK') : ('✅ TOUS LES TESTS PASSENT (' + ok + ' assertions)')));
process.exit(ko ? 1 : 0);
