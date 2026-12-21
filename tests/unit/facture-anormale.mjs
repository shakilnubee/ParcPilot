// Détecteur PUR « facture anormale » — FP.factureAnormale (brique de la Boîte Anomalies).
//  Règle : un montant est « anormal » s'il est ≥ seuil × la MÉDIANE des montants comparables ET que l'écart
//  absolu dépasse un minimum (évite le bruit sur petits montants). Base médiane = robuste à un extrême.
//  Jamais d'anomalie sans historique suffisant (< minRefs) ni sur un montant non chiffré → null. On n'invente rien.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const a = src.indexOf('FP.factureAnormale =');
const c = src.indexOf('\n};', a);
if (a < 0 || c < 0) { console.error('❌ FP.factureAnormale introuvable'); process.exit(1); }
const FP = {};
new Function('FP', src.slice(a, c + 3))(FP);
const det = FP.factureAnormale;

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('Montant 3× la médiane + gros écart → anormale', () => {
  // historique médiane = 400 ; 1240 → ratio 3.1, écart 840 → anormale
  const r = det(1240, [380, 400, 420, 410, 390]);
  assert.strictEqual(r.anormale, true);
  assert.strictEqual(r.mediane, 400);
  assert.strictEqual(r.ratio, 3.1);
  assert.strictEqual(r.nbRef, 5);
});

test('Montant proche de la médiane → PAS anormale (mais objet renvoyé)', () => {
  const r = det(450, [380, 400, 420, 410, 390]);
  assert.strictEqual(r.anormale, false);
  assert.ok(r.ratio < 2.5);
});

test('Médiane robuste : un extrême dans l\'historique ne fausse pas', () => {
  // moyenne gonflée par 5000, mais médiane = 400 → 1300 reste anormal
  const r = det(1300, [390, 400, 410, 5000, 395]);
  assert.strictEqual(r.mediane, 400);
  assert.strictEqual(r.anormale, true);
});

test('Historique insuffisant (< 3 références) → null (pas d\'anomalie)', () => {
  assert.strictEqual(det(2000, [400]), null);
  assert.strictEqual(det(2000, [400, 420]), null);
  assert.strictEqual(det(2000, []), null);
});

test('Petit montant : ratio élevé mais écart < 150 € → PAS anormale (anti-bruit)', () => {
  // médiane 30, montant 120 → ratio 4 mais écart 90 < 150 → non anormale
  const r = det(120, [28, 30, 32, 31]);
  assert.strictEqual(r.anormale, false);
});

test('Montant non chiffré / négatif → null', () => {
  assert.strictEqual(det(null, [400, 410, 420]), null);
  assert.strictEqual(det('abc', [400, 410, 420]), null);
  assert.strictEqual(det(-50, [400, 410, 420]), null);
});

test('Médiane paire (moyenne des 2 centraux) + seuil/minRefs réglables', () => {
  // refs triées [100,200,300,400] → médiane (200+300)/2 = 250
  const r = det(600, [400, 100, 300, 200]);
  assert.strictEqual(r.mediane, 250);
  // seuil custom 2 → 600/250 = 2.4 ≥ 2, écart 350 ≥ 150 → anormale
  assert.strictEqual(det(600, [400, 100, 300, 200], { seuil: 2 }).anormale, true);
});

test('Références nulles/0 ignorées dans le comptage', () => {
  // [0, null, 400] → une seule ref valide → insuffisant → null
  assert.strictEqual(det(2000, [0, null, 400]), null);
});

if (ko) { console.error('\nfacture-anormale: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ facture-anormale : ' + ok + ' assertions OK');
