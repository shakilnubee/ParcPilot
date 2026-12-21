// Scan IA — date de référence dynamique (anti faux « date postérieure à la date actuelle »).
//  Cause du bug : l'IA inventait une anomalie date_incoherente en comparant à SA notion (périmée) du
//  présent. Correctif : buildExtractPrompt (assets/js/scanner2.js) injecte la vraie date du jour LOCALE
//  et interdit à l'IA de fonder une anomalie de date sur sa propre horloge.
//  Ce test vérifie : (1) la date du jour dynamique est présente, (2) la consigne anti-faux-positif y est,
//  (3) la date n'est PAS codée en dur (elle suit new Date()), (4) comportement inchangé sur type inconnu.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'scanner2.js'), 'utf8');

// scanner2.js est une IIFE qui pose window.FP2. Au CHARGEMENT elle ne touche que `window`
// (guardé par typeof) → on l'exécute avec un window stub, sans DOM ni FP.
const win = {};
new Function('window', src)(win);
const FP2 = win.FP2;

function todayLocalISO(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('FP2._buildExtractPrompt exposé', () => {
  assert.strictEqual(typeof FP2._buildExtractPrompt, 'function', 'FP2._buildExtractPrompt doit être exposé');
});

test('le prompt contient la date du jour LOCALE (dynamique)', () => {
  const today = todayLocalISO(new Date());
  const p = FP2._buildExtractPrompt('facture_achat');
  assert.ok(p && p.includes("DATE DU JOUR"), 'bloc « DATE DU JOUR » attendu');
  assert.ok(p.includes(today), 'la vraie date du jour locale (' + today + ') doit figurer dans le prompt');
});

test('consigne anti faux-positif présente (ne pas se fier à sa propre horloge)', () => {
  const p = FP2._buildExtractPrompt('certificat_immatriculation');
  assert.ok(/Ne te fie JAMAIS a ta propre notion/i.test(p), 'interdiction de se fier à l\'horloge interne attendue');
  assert.ok(/N'ajoute JAMAIS d'anomalie 'date_incoherente'/i.test(p), 'interdiction de créer date_incoherente par comparaison à aujourd\'hui attendue');
  assert.ok(/POSTERIEURE a aujourd'hui n'est PAS une anomalie/i.test(p), 'une date future ne doit pas être une anomalie en soi');
});

test('la date n\'est PAS codée en dur (suit new Date())', () => {
  const p = FP2._buildExtractPrompt('facture_achat');
  // Aucune date « gelée » d'une autre année ne doit apparaître à la place de la date du jour.
  const today = todayLocalISO(new Date());
  const dates = (p.match(/\b20\d{2}-\d{2}-\d{2}\b/g) || []);
  // La seule date AAAA-MM-JJ du prompt (hors exemples de libellés) doit être celle du jour.
  assert.ok(dates.length >= 1, 'au moins une date ISO attendue (celle du jour)');
  assert.ok(dates.every(d => d === today), 'toute date ISO du prompt doit être la date du jour (' + today + '), trouvé: ' + dates.join(', '));
});

test('cohérence : tous les schémas datés portent la consigne', () => {
  // facture_entretien (daté), attestation_assurance (échéance future), avis_contravention (dates limites futures)
  ['facture_entretien', 'attestation_assurance', 'avis_contravention', 'contrat_location'].forEach(t => {
    const p = FP2._buildExtractPrompt(t);
    assert.ok(p && p.includes("DATE DU JOUR"), 'bloc date attendu pour le type ' + t);
  });
});

test('type inconnu → null (comportement inchangé)', () => {
  assert.strictEqual(FP2._buildExtractPrompt('type_qui_nexiste_pas'), null);
});

if (ko) { console.error('\nscan-date-reference: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ scan-date-reference : ' + ok + ' assertions OK');
