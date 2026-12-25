#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — Tests des ÉLÉMENTS DE RÉGLAGES en table générique (FP.elementsReglages, assets/js/app.js)
// ============================================================================
//  Les assurances (assureurs, assureur par plaque, échéances, primes, plaques ignorées) vivent dans la table
//  settings_items. Vérifie, pour les 3 formes (map, liste-id, ensemble) : conversion aller-retour fidèle,
//  écritures en file respectées, et surtout ce qui est ENVOYÉ après un enregistrement : seulement les éléments
//  changés, un retrait = un archivage, rien quand rien ne change (même si la base a réordonné les champs).
//  Le bloc testé est extrait tel quel de app.js (entre /*<elements-reglages>*/ et /*</elements-reglages>*/).
//  Zéro dépendance. Usage : node tests/unit/elements-reglages.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<elements-reglages>\*\/([\s\S]*?)\/\*<\/elements-reglages>\*\//);
if (!m) { console.error('❌ Bloc <elements-reglages> introuvable dans app.js'); process.exit(1); }
const FP = { activeSociete: () => 'PXP' };
new Function('FP', src.match(/\/\*<fusion-reglages>\*\/([\s\S]*?)\/\*<\/fusion-reglages>\*\//)[1])(FP);
new Function('FP', m[1])(FP);
const E = FP.elementsReglages;
const relire = (forme, rows) => E.valeur(forme, E.depuisLignes(rows));

let ok = 0, ko = 0;
const test = (nom, fn) => { try { fn(); ok++; console.log('  ✅ ' + nom); } catch (e) { ko++; console.log('  ❌ ' + nom + '\n     ' + (e.message || e)); } };
const copie = (x) => JSON.parse(JSON.stringify(x));
// Simule l'aller-retour par la base : jsonb réordonne les champs.
const viaBase = (forme, val) => {
  const els = E.elements(forme, val); let id = 0;
  const reord = (x) => Array.isArray(x) ? x.map(reord) : (x && typeof x === 'object') ? Object.fromEntries(Object.keys(x).sort().reverse().map(k => [k, reord(x[k])])) : x;
  return Object.keys(els).map(k => ({ id: ++id, cle: k, valeur: reord(els[k].v), ordre: els[k].o }));
};

const PRIMES = { 'ZV-742-QS': { ht: 400, ttc: 480, assureur: 'a1' }, ZX739NR: { ttc: 520 } };
const ASSUREURS = [{ id: 'a1', nom: 'AXA', docs: [{ url: 'u' }] }, { id: 'a2', nom: 'Allianz' }];
const IGNORE = ['ZX217XF', 'ZV158XL'];

console.log('\nAller-retour réglages → table → réglages');
test('map (primes) : clés de plaque gardées telles quelles, valeurs complètes', () => {
  assert.deepEqual(relire('map', viaBase('map', PRIMES)), PRIMES);
});
test('liste-id (assureurs) : ordre et contenu conservés', () => {
  assert.deepEqual(relire('liste-id', viaBase('liste-id', ASSUREURS)), ASSUREURS);
});
test('ensemble (plaques ignorées) : conservé', () => {
  assert.deepEqual(relire('ensemble', viaBase('ensemble', IGNORE)).sort(), IGNORE.slice().sort());
});
test('map : valeur vide (null) ignorée ; liste-id : élément sans identifiant ignoré', () => {
  assert.deepEqual(Object.keys(E.elements('map', { A: null, B: 'x' })), ['B']);
  assert.deepEqual(Object.keys(E.elements('liste-id', [{ nom: 'sans id' }, { id: 'a3' }])), ['a3']);
});

test('collections des tâches déclarées avec la bonne forme', () => {
  assert.equal(E.COLLECTIONS.taches, 'liste-id'); assert.equal(E.COLLECTIONS.rappelsPerso, 'liste-id');
  assert.equal(E.COLLECTIONS.tachesAutoFaites, 'map'); assert.equal(E.COLLECTIONS.rappelsFaits, 'map'); assert.equal(E.COLLECTIONS.automationDone, 'map');
});
test('rappels cochés (valeurs imbriquées) : aller-retour fidèle, cocher un mois n\'envoie que ce rappel', () => {
  const RF = { r1: { '2026-09': '2026-09-30', '2026-10': '2026-10-20' }, r2: { '2026-10': '2026-10-02' } };
  assert.deepEqual(relire('map', viaBase('map', RF)), RF);
  const v = copie(RF); v.r2['2026-11'] = '2026-11-01';
  assert.deepEqual(E.ecarts('map', RF, v).map(x => x.cle), ['r2']);
});
test('tâche terminée (fait: false → true) → seule cette tâche est envoyée', () => {
  const T = [{ id: 1, titre: 'A', fait: false }, { id: 2, titre: 'B', fait: false }];
  const v = copie(T); v[1].fait = true;
  const e = E.ecarts('liste-id', T, v);
  assert.deepEqual(e.map(x => [x.op, x.cle]), [['enregistrer', '2']]);
});

test('ensemble : ordre conservé, doublons ignorés (dossiers de sinistres)', () => {
  const D = ['ZH-844-WL', 'AA-111-AA', 'ZH-844-WL', 'ZZ-999-ZZ'];
  assert.deepEqual(relire('ensemble', viaBase('ensemble', D)), ['ZH-844-WL', 'AA-111-AA', 'ZZ-999-ZZ']);
});
test('collections des sinistres déclarées avec la bonne forme', () => {
  ['sinistreStatut', 'sinistreStage', 'sinistreGroupes', 'sinistreAssurance', 'sinistreSous', 'sinistreDocSub'].forEach(c => assert.equal(E.COLLECTIONS[c], 'map', c));
  assert.equal(E.COLLECTIONS.sinistreDossiers, 'ensemble'); assert.equal(E.COLLECTIONS.sinistreDossiersSupprimes, 'ensemble');
});
test('dossier ajouté en fin de liste → seul ce dossier est envoyé', () => {
  const D = ['A1', 'B2'];
  assert.deepEqual(E.ecarts('ensemble', D, ['A1', 'B2', 'C3']).map(x => [x.op, x.cle, x.ordre]), [['enregistrer', 'C3', 2]]);
});

console.log('\nCe qui est envoyé après un enregistrement');
test('rien de changé → rien envoyé, même si la base a réordonné les champs', () => {
  const ref = relire('map', viaBase('map', PRIMES));
  assert.deepEqual(E.ecarts('map', ref, copie(PRIMES)), []);
  const refA = relire('liste-id', viaBase('liste-id', ASSUREURS));
  assert.deepEqual(E.ecarts('liste-id', refA, copie(ASSUREURS)), []);
});
test('une prime modifiée → seule cette prime est envoyée', () => {
  const ref = PRIMES, v = copie(PRIMES); v.ZX739NR.ttc = 530;
  const e = E.ecarts('map', ref, v);
  assert.equal(e.length, 1); assert.equal(e[0].op, 'enregistrer'); assert.equal(e[0].cle, 'ZX739NR'); assert.equal(e[0].valeur.ttc, 530);
});
test('rattachement déplacé d\'un format de plaque à l\'autre → ancien archivé, nouveau enregistré', () => {
  const ref = { ZV742QS: 'a1' };
  const e = E.ecarts('map', ref, { 'ZV-742-QS': 'a1' });
  assert.deepEqual(e.map(x => [x.op, x.cle]).sort(), [['archiver', 'ZV742QS'], ['enregistrer', 'ZV-742-QS']]);
});
test('un assureur retiré → archivé (jamais effacé)', () => {
  const e = E.ecarts('liste-id', ASSUREURS, copie([ASSUREURS[0]]));
  assert.deepEqual(e.map(x => [x.op, x.cle]), [['archiver', 'a2']]);
});
test('plaques ignorées réinitialisées → toutes archivées', () => {
  const e = E.ecarts('ensemble', IGNORE, []);
  assert.deepEqual(e.map(x => x.op), ['archiver', 'archiver']);
});

test('premier élément retiré → les suivants ne sont PAS renvoyés (un collègue a pu les modifier)', () => {
  const T = [{ id: 1, t: 'A' }, { id: 2, t: 'B' }, { id: 3, t: 'C' }];
  assert.deepEqual(E.ecarts('liste-id', T, T.slice(1)).map(x => [x.op, x.cle]), [['archiver', '1']]);
  // relue après cette suppression (rangs 1 et 2 en base), une tâche ajoutée va bien à la FIN
  assert.deepEqual(E.ecarts('liste-id', T.slice(1), T.slice(1).concat({ id: 4, t: 'D' }), { 2: 1, 3: 2 }).map(x => [x.cle, x.ordre]), [['4', 3]]);
});
test('élément placé en tête, déplacé ou glissé entre deux autres → rang juste, le moins possible renvoyé', () => {
  const T = [{ id: 1 }, { id: 2 }, { id: 3 }], e = (l, r) => E.ecarts('liste-id', T, l, r).map(x => [x.cle, x.ordre]);
  assert.deepEqual(e([{ id: 9 }].concat(T)), [['9', -1]]);
  assert.deepEqual(e([T[1], T[2], T[0]]), [['1', 3]]);
  assert.deepEqual(e([T[0], { id: 9 }, T[1], T[2]], { 1: 10, 2: 20, 3: 30 }), [['9', 11]]);
  assert.deepEqual(e([T[0], { id: 9 }, T[1], T[2]]), [['9', 1], ['2', 2], ['3', 3]]);
});
test('contenu modifié sans changer de place → la base garde son rang', () => {
  assert.deepEqual(E.ecarts('liste-id', [{ id: 1, t: 'A' }], [{ id: 1, t: 'Z' }]).map(x => [x.cle, x.ordre]), [['1', null]]);
});

console.log('\nÉcritures encore en file d\'attente');
const rpcE = (soc, c, k, v, o) => ({ op: 'rpc', fn: E.FN_ENREGISTRER, args: { p_societe: soc, p_collection: c, p_cle: k, p_valeur: v, p_ordre: o || 0 } });
// Lue dans la table, puis saisies pas encore dedans ré-appliquées.
const file = (c, forme, val, q, soc) => E.valeur(forme, E.appliquerFile(c, E.depuisLignes(viaBase(forme, val)), q, soc));
const rpcA = (soc, c, k) => ({ op: 'rpc', fn: E.FN_ARCHIVER, args: { p_societe: soc, p_collection: c, p_cle: k } });
test('prime modifiée pas encore envoyée → visible après rechargement', () => {
  const v = file('assurancePrimes', 'map', PRIMES, [rpcE('PXP', 'assurancePrimes', 'ZX739NR', { ttc: 999 })], 'PXP');
  assert.equal(v.ZX739NR.ttc, 999);
});
test('assureur retiré pas encore envoyé → ne revient pas', () => {
  const v = file('assureurs', 'liste-id', ASSUREURS, [rpcA('PXP', 'assureurs', 'a1')], 'PXP');
  assert.deepEqual(v.map(a => a.id), ['a2']);
});
test('écriture d\'une autre société ou d\'une autre collection ignorée', () => {
  const q = [rpcA('AUTRE', 'assurancePrimes', 'ZX739NR'), rpcA('PXP', 'assureurVeh', 'ZX739NR')];
  assert.equal(Object.keys(file('assurancePrimes', 'map', PRIMES, q, 'PXP')).length, 2);
});

console.log('\nBranchement sur l\'enregistrement des réglages');
const envoyes = [];
FP.persist = { rpc: (fn, args) => envoyes.push([fn, args.p_collection, args.p_cle]) };
test('enregistrement avant la lecture de la table → la version d\'avant sert de référence', () => {
  envoyes.length = 0;
  E.apresSauvegarde({ assurancePrimes: { ...copie(PRIMES), NEW1: { ttc: 1 } } }, { assurancePrimes: copie(PRIMES) });
  assert.deepEqual(envoyes, [[E.FN_ENREGISTRER, 'assurancePrimes', 'NEW1']]);
});
test('collection absente de l\'enregistrement → rien archivé', () => {
  envoyes.length = 0;
  E.apresSauvegarde({ autreReglage: 1 }, null);
  assert.deepEqual(envoyes, []);
});
test('sans l\'état d\'origine, on ne sait pas ce qui a changé → aucune écriture', () => {
  envoyes.length = 0;
  E.apresSauvegarde({ assureurs: [ASSUREURS[0]] }, null);
  assert.deepEqual(envoyes, []);
});
test('élément retiré → lui seul est archivé ; aucune société ouverte → rien ne part', () => {
  envoyes.length = 0;
  E.apresSauvegarde({ assureurs: [ASSUREURS[0]] }, { assureurs: copie(ASSUREURS) });
  assert.deepEqual(envoyes, [[E.FN_ARCHIVER, 'assureurs', 'a2']]);
  const ouverte = FP.activeSociete; envoyes.length = 0; FP.activeSociete = () => '';
  E.apresSauvegarde({ assureurs: [ASSUREURS[0]] }, { assureurs: copie(ASSUREURS) }); FP.activeSociete = ouverte;
  assert.deepEqual(envoyes, []);
});

console.log(`\n${ok} réussi(s), ${ko} échoué(s)`);
if (ko) process.exit(1);
console.log('✅ Éléments de réglages : aller-retour fidèle, seules les vraies modifications sont envoyées.');
