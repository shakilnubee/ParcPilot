// Audit du 28/12, points 13 et 14 : jamais « null null » pour un véhicule sans marque ni modèle ; deux conducteurs au même
// prénom reçoivent l'initiale du nom, et seulement eux. Les fonctions sont lues dans le vrai app.js. Noms et plaques inventés.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const ligne = (nom) => { const a = src.indexOf('\n' + nom + ' = '); assert(a >= 0, nom + ' introuvable'); return src.slice(a, src.indexOf('\n', a + 1)); };
const bloc = (nom) => { const a = src.indexOf('\n' + nom + ' = '), b = src.indexOf('\n};', a); assert(a >= 0 && b > a, nom + ' introuvable'); return src.slice(a, b + 3); };
let ok = 0, ko = 0;
const test = (n, f) => { try { f(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + e.message); } };

// ───────── Point 13 ─────────
const F = {}; new Function('FP', ligne('FP.vehNom') + ligne('FP.vehTitre'))(F);
test('nom du véhicule : ce qui manque n\'est jamais écrit', () => {
  assert.deepStrictEqual([{ marque: 'Alpha', modele: 'Un' }, { marque: 'Alpha', modele: null }, { modele: 'Un' }, { marque: null, modele: null }, { marque: 'null', modele: 'undefined' }, null].map(F.vehNom), ['Alpha Un', 'Alpha', 'Un', '', '', '']);
  assert.deepStrictEqual([{ immat: 'ZZ-001-ZZ', marque: 'Alpha', modele: 'Un' }, { immat: 'ZZ-001-ZZ', marque: null, modele: null }, {}].map(F.vehTitre), ['ZZ-001-ZZ · Alpha Un', 'ZZ-001-ZZ', '?']);
});
test('aucun écran n\'assemble marque et modèle sans protection', () => {
  const fichiers = ['.', 'pages', 'assets/js'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => /\.(html|js)$/.test(f) && !/\.min\.js$/.test(f)).map((f) => path.join(d, f)));
  assert(fichiers.length > 30);
  const fautes = [];
  for (const f of fichiers) fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((l, i) => {
    for (const m of l.matchAll(/\$\{\s*([\w.]+)\.(?:marque|modele)\s*\}|(?<![\w.])([\w.]+)\.marque\s*\+\s*' '/g)) {
      const o = m[1] || m[2]; if (!l.includes(o + '.marque ? ')) fautes.push(f + ':' + (i + 1) + '  ' + m[0]);      // « v.marque ? … » est protégé
    }
  });
  assert.deepStrictEqual(fautes, [], 'utiliser FP.vehNom / FP.vehTitre');
});

// ───────── Point 14 ─────────
const avec = (fiches, courant) => {
  const FP = { NON_CHAUFFEURS: ['Siège', 'Navette'], condFicheDeVehicule: () => courant || null, conducteursTous: () => fiches };
  new Function('FP', 'FP_DATA', 'window', ligne('FP.normPrenom') + ligne('FP.normNomComplet') + bloc('FP.conducteurs') + bloc('FP.prenomAffiche') + bloc('FP._prenomSansNom') + bloc('FP._initialeHomonyme') + ligne('FP.chauffeurTexte'))(FP, { conducteurs: fiches }, { FP_DATA: { conducteurs: fiches } });
  return FP;
};
const c = (key, prenom, nom, o = {}) => ({ key, prenom, name: prenom, nom, ...o });
const D = c('alex-exemplaire', 'Alex', 'DEMONSTRATION'), M = c('alex', 'Alex', 'MODELE'), S = c('sam', 'Sam', 'FICTIF');
test('homonymes : initiale ; prénom unique : prénom seul', () => {
  const FP = avec([D, M, S]);
  assert.deepStrictEqual(['Alex DEMONSTRATION', 'alex modele', 'Sam FICTIF', 'Sam', 'Siège', '—', ''].map((x) => FP.prenomAffiche(x)), ['Alex D.', 'Alex M.', 'Sam', 'Sam', 'Siège', '—', '']);
});
test('prénom seul et homonymes : on ne devine pas ; la clé ou le véhicule dit qui c\'est', () => {
  const FP = avec([D, M, S], M);
  assert.strictEqual(FP.prenomAffiche('Alex'), 'Alex'); assert.strictEqual(FP.prenomAffiche('Alex', 'alex-exemplaire'), 'Alex D.'); assert.strictEqual(FP.prenomAffiche('Alex', { id: 'V1' }), 'Alex M.');
  assert.strictEqual(FP.prenomAffiche('Alex', 'sam'), 'Alex', 'clé d\'une autre personne : ignorée');
});
test('pas d\'ambiguïté : une seule fiche, fiche en double de la même personne, prénoms composés différents, fiche sans nom', () => {
  assert.strictEqual(avec([D]).prenomAffiche('Alex DEMONSTRATION'), 'Alex'); assert.strictEqual(avec([D, { ...D, key: 'x' }]).prenomAffiche('Alex DEMONSTRATION'), 'Alex');
  assert.strictEqual(avec([c('a', 'Lou Anne', 'UN'), c('b', 'Lou Marie', 'DEUX')]).prenomAffiche('Lou Anne UN'), 'Lou Anne'); assert.strictEqual(avec([c('a', 'Alex', '')]).prenomAffiche('Alex DEMONSTRATION'), 'Alex');
});
test('homonyme archivé : l\'actif garde son prénom, l\'archivé reçoit l\'initiale', () => {
  const FP = avec([D, { ...M, masque: true }]); assert.strictEqual(FP.prenomAffiche('Alex DEMONSTRATION'), 'Alex'); assert.strictEqual(FP.prenomAffiche('Alex MODELE'), 'Alex M.');
});
test('même initiale : assez de lettres pour les distinguer ; nom saisi dans le prénom ; déjà abrégé : inchangé', () => {
  const FP = avec([c('a', 'Alex', 'FICTAN'), c('b', 'Alex', 'FICTOR')]); assert.strictEqual(FP.prenomAffiche('Alex FICTAN'), 'Alex Ficta.'); assert.strictEqual(FP.prenomAffiche('Alex FICTOR'), 'Alex Ficto.');
  const G = avec([c('a', 'Alex DEMONSTRATION', ''), M]); assert.strictEqual(G.prenomAffiche('Alex DEMONSTRATION'), 'Alex D.'); assert.strictEqual(G.prenomAffiche('Alex D.'), 'Alex D.');
});
test('texte d\'une alerte : inchangé sans homonyme, complété quand il ne porte qu\'un prénom ambigu', () => {
  const FP = avec([D, M, S], D); assert.deepStrictEqual([{ chauffeur: 'Sam FICTIF' }, { chauffeur: 'sam' }, { chauffeur: 'Alex MODELE' }, { chauffeur: 'Alex' }, { chauffeur: '—' }, {}].map(FP.chauffeurTexte), ['Sam FICTIF', 'sam', 'Alex MODELE', 'Alex D.', '—', '']);
});

console.log(`audit-28-12-d : ${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
