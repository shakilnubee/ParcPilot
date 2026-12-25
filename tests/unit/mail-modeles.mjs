// Modèles de courriers & e-mails métier — garde-fous :
// (1) FP.lettreContestation branche sur FP.estFps → BON canal officiel (FPS = RAPO/stationnement.gouv.fr/1 mois ;
//     contravention = OMP/amendes.gouv.fr/45 jours) — régression vécue : « contestation par e-mail » alors que le
//     canal officiel n'est pas un e-mail ;
// (2) la lettre s'ancre sur les données réelles (réf. avis, plaque) et n'invente rien (pas de undefined/NaN) ;
// (3) motif « vendu » → argumentaire cédé ; motif « autre » → texte libre repris tel quel.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const start = src.indexOf('(function registerCourriers()');
if (start < 0) { console.error('❌ IIFE registerCourriers introuvable'); process.exit(1); }
const closeIdx = src.indexOf('\n})();', start);
if (closeIdx < 0) { console.error('❌ fin de l\'IIFE registerCourriers introuvable'); process.exit(1); }
const slice = src.slice(start, closeIdx + '\n})();'.length);

const FP = {
  registerMail() {},                                   // no-op : on ne teste que la logique pure
  estFps: (a) => !!(a && a._fps),
  settings: { get: () => ({ societe: { nom: 'ACME SARL' } }) },
  societeProfil: () => ({ mailExpediteur: 'contact@acme.fr' }),
  nomSociete: () => 'ACME SARL',
  esc: (x) => String(x == null ? '' : x),
  euro: (v) => (Math.round((Number(v) || 0) * 100) / 100) + ' €',
  date: (x) => String(x == null ? '' : x),
  mailBrand: () => ''
};
new Function('FP', slice)(FP);

let ok = 0, ko = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + name + '\n     ' + (e.message || e)); } };

const AVIS = { numeroAvis: '2026ABCD1234567', numeroTelepaiement: '333000111222', date: '2026-07-01', montant: 90, immatriculation: 'HB-733-DE' };
const FPS = Object.assign({}, AVIS, { _fps: true, numeroTelepaiement: '' });

test('MOTIFS_CONTESTATION : liste non vide, clés uniques, « vendu » et « autre » présents', () => {
  assert.ok(Array.isArray(FP.MOTIFS_CONTESTATION) && FP.MOTIFS_CONTESTATION.length >= 5);
  const keys = FP.MOTIFS_CONTESTATION.map((m) => m.key);
  assert.strictEqual(new Set(keys).size, keys.length, 'clés dupliquées');
  assert.ok(keys.includes('vendu') && keys.includes('autre'));
  // « conducteur non identifié » NE doit PAS être proposé (personne morale → désignation obligatoire)
  assert.ok(!keys.some((k) => /conducteur/.test(k)));
});

test('contravention → OMP / amendes.gouv.fr / 45 jours', () => {
  const r = FP.lettreContestation(AVIS, 'vendu');
  assert.strictEqual(r.canal.type, 'contravention');
  assert.match(r.canal.url, /amendes\.gouv\.fr/);
  assert.match(r.canal.delai, /45\s*jours/);
  assert.ok(r.objet.startsWith('Contestation'), 'objet contravention');
  assert.strictEqual(r.ref, AVIS.numeroAvis);
});

test('FPS → RAPO / stationnement.gouv.fr / 1 mois + mention CCSP', () => {
  const r = FP.lettreContestation(FPS, 'justificatif');
  assert.strictEqual(r.canal.type, 'FPS');
  assert.match(r.canal.url, /stationnement\.gouv\.fr/);
  assert.match(r.canal.delai, /1\s*mois/);
  assert.match(r.canal.suite, /CCSP/);
  assert.ok(r.objet.startsWith('Recours (RAPO)'), 'objet FPS');
});

test('lettre ancrée sur les données réelles (plaque + réf) — rien d\'inventé', () => {
  const r = FP.lettreContestation(AVIS, 'vendu');
  assert.ok(r.texte.includes('HB-733-DE'), 'plaque dans la lettre');
  assert.ok(r.texte.includes(AVIS.numeroAvis), 'référence dans l\'objet/lettre');
  assert.ok(/cédé/.test(r.texte), 'argumentaire « vendu »');
  assert.ok(!/undefined|NaN|\[object Object\]/.test(r.texte), 'aucune valeur parasite');
});

test('motif « autre » → le texte libre est repris tel quel', () => {
  const r = FP.lettreContestation(AVIS, 'autre', { motifLibre: 'Le panneau était masqué par un camion.' });
  assert.ok(r.texte.includes('Le panneau était masqué par un camion.'));
});

test('données minimales (avis vide) → placeholders, pas de crash ni de valeur inventée', () => {
  const r = FP.lettreContestation({}, 'vendu');
  assert.ok(r && r.texte && r.objet);
  assert.ok(!/undefined|NaN/.test(r.texte));
  assert.ok(r.texte.includes('[plaque]') || r.texte.includes('[date]') || r.texte.includes('[référence'));
});

console.log((ko ? '❌' : '✅') + ' mail-modeles : ' + ok + ' assertions OK' + (ko ? (' · ' + ko + ' KO') : ''));
process.exit(ko ? 1 : 0);
