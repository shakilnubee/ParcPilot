// Socle KB de l'assistant copilote (Phase 1). Garantit la FIABILITÉ exigée :
//  - la base de connaissances est générée depuis le manuel (source unique) et commitée à jour ;
//  - CHAQUE entrée porte une route vers un VRAI fichier de page (aucun lien inventé) ;
//  - toutes les sections du manuel sont couvertes et ont des mots-clés exploitables.
import fs from 'fs';
import path from 'path';
import assert from 'assert';
import { fileURLToPath } from 'url';
import { buildKb, serialize } from '../../scripts/build-assistant-kb.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const KB_PATH = path.join(ROOT, 'assets', 'js', 'assistant-kb.json');

let pass = 0, fail = 0;
function check(name, cond) { if (cond) pass++; else { fail++; console.error('✗ ' + name); } }

// 1) Le fichier commité existe et est synchronisé avec le manuel (sinon : relancer le générateur).
check('assistant-kb.json présent', fs.existsSync(KB_PATH));
const committed = fs.existsSync(KB_PATH) ? fs.readFileSync(KB_PATH, 'utf8').trim() : '';
const { kb, warnings } = buildKb();
check('KB commitée synchronisée avec le manuel (sinon: node scripts/build-assistant-kb.mjs)',
  serialize(JSON.parse(committed || '{}')) === serialize(kb));

// 2) Contenu plausible.
check('≥ 500 entrées de connaissance', kb.entries.length >= 500);
check('14 sections du manuel couvertes', kb.sections.length === 14);
check('aucun avertissement de route inexistante', !warnings.some(w => /Route inexistante/.test(w)));

// 3) FIABILITÉ : chaque route = un vrai fichier de page (pas de lien inventé).
const routeExiste = {};
function fileFor(route) {
  const f = String(route || '').split('#')[0];
  if (routeExiste[f] === undefined) routeExiste[f] = f && fs.existsSync(path.join(ROOT, f));
  return routeExiste[f];
}
let routesOk = 0, routesKo = 0;
for (const s of kb.sections) { if (fileFor(s.route)) routesOk++; else { routesKo++; console.error('  route section KO: ' + s.id + ' → ' + s.route); } }
check('toutes les routes de section pointent vers un fichier existant', routesKo === 0 && routesOk === kb.sections.length);

let entryRouteKo = 0, motsVides = 0, texteVide = 0;
for (const e of kb.entries) {
  if (!fileFor(e.route)) entryRouteKo++;
  if (!e.motsCles || e.motsCles.length < 2) motsVides++;
  if (!e.texte || e.texte.length < 12) texteVide++;
}
check('chaque entrée a une route vers un vrai fichier', entryRouteKo === 0);
check('chaque entrée a des mots-clés exploitables', motsVides === 0);
check('chaque entrée a un texte non vide', texteVide === 0);

// 4) Les questions-exemples du cahier des charges trouvent au moins un sujet pertinent (recherche mots-clés).
//    (Vérifie que le manuel COUVRE réellement ces sujets — socle de la Phase 2.)
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function trouve(motsAttendus) {
  return kb.entries.some(e => {
    const hay = new Set(e.motsCles);
    return motsAttendus.every(m => [...hay].some(k => k.includes(m) || m.includes(k)));
  });
}
const SUJETS = [
  ['ajouter', 'vehicule'],
  ['carte', 'dkv'],
  ['declarer', 'sinistre'],
  ['ajouter', 'conducteur'],
  ['gmail'],
  ['tco'],
  ['export'],
];
let sujetsKo = 0;
for (const s of SUJETS) { if (!trouve(s)) { sujetsKo++; console.error('  sujet non couvert par le manuel: ' + s.join('+')); } }
check('les sujets d\'aide clés sont couverts par le manuel', sujetsKo === 0);

if (fail) { console.error(`\nassistant-kb : ${fail} échec(s), ${pass} OK`); process.exit(1); }
console.log(`assistant-kb : ${pass} assertions OK (${kb.entries.length} entrées, ${kb.sections.length} sections, routes réelles)`);
