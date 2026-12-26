#!/usr/bin/env node
// LA BONNE PERSONNE : écrire un permis, une pièce d'identité ou un e-mail sur une fiche (FP.conducteurs.memePersonne) ne se
// contente pas du prénom. Bug vécu : le permis scanné de « Zoé B » allait sur la fiche de « Zoé A », seule Zoé de la
// liste. Le rapprochement des consommations (FP.conducteurs.find), lui, garde sa tolérance.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bloc = (debut, fin) => { const a = src.indexOf(debut), b = src.indexOf(fin, a); assert.ok(a > 0 && b > a, debut); return src.slice(a, b); };
const FP = {}, fiches = (l) => { globalThis.window = globalThis; globalThis.FP_DATA = { conducteurs: l }; };
new Function('FP', bloc('FP.normPrenom = ', '\n') + '\n' + bloc('FP.normNomComplet = ', '\n') + '\n' + bloc('FP.conducteurs = {', '\n};') + '\n};')(FP);
const cle = (nom) => (FP.conducteurs.memePersonne(nom) || {}).key || null;
let ok = 0; const egal = (a, b, m) => { assert.equal(a, b, m); ok++; };

fiches([{ key: 'zoe', name: 'Zoé', prenom: 'Zoé', nom: 'PREMIERE' }, { key: 'max', name: 'Max' }, { key: 'jean-pierre', name: 'Jean Pierre', prenom: 'Jean Pierre', nom: 'DURAND' }]);
egal(cle('Zoé SECONDE'), null, 'autre nom de famille = autre personne'); egal((FP.conducteurs.find('Zoé SECONDE') || {}).key, 'zoe', 'le rapprochement tolérant ne change pas');
egal(cle('zoe premiere'), 'zoe'); egal(cle('Zoé'), 'zoe', 'prénom seul et unique'); egal(cle('Zoé P'), 'zoe', 'nom abrégé');
egal(cle('Max DUPONT'), 'max', 'fiche sans nom de famille'); egal(cle('Jean Pierre'), 'jean-pierre', 'prénom composé'); egal(cle('Jean Pierre DURAND'), 'jean-pierre'); egal(cle(''), null); egal(cle('Inconnu'), null);
fiches([{ key: 'zoe', name: 'Zoé', prenom: 'Zoé', nom: 'PREMIERE' }, { key: 'zoe-seconde', name: 'Zoé', prenom: 'Zoé', nom: 'SECONDE' }]);
egal(cle('Zoé SECONDE'), 'zoe-seconde'); egal(cle('Zoé'), null, 'deux homonymes : on ne choisit pas au hasard');
for (const [f, n] of [['assets/js/scanner2.js', 1], ['assets/js/app.js', 3]]) egal(fs.readFileSync(f, 'utf8').split('conducteurs.memePersonne(').length - 1, n, f + ' : les écritures passent par memePersonne');
console.log('✅ conducteur-meme-personne : ' + ok + ' vérifications');
