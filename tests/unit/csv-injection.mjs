// Anti-injection de formule CSV — FP.csvGuard (assets/js/app.js), source unique.
//  Règle (audit sécurité 21/12/2026) : une cellule CSV commençant par = + - @ (ou tab/CR) est exécutée
//  comme une FORMULE par Excel/LibreOffice/Sheets. Une donnée scannée/saisie malveillante (fournisseur,
//  description…) pourrait s'exécuter à l'ouverture de l'export. FP.csvGuard la neutralise en la préfixant
//  d'une apostrophe. Ce test extrait FP.csvGuard d'app.js et vérifie les cas dangereux et sûrs.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const b = src.indexOf('FP.csvGuard = ');
const e = src.indexOf('\n', b);   // la définition tient sur UNE ligne
if (b < 0 || e < 0) { console.error('❌ FP.csvGuard introuvable'); process.exit(1); }
const FP = {};
new Function('FP', src.slice(b, e))(FP);

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✓ ' + n); } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('formule = neutralisée (préfixe apostrophe)', () => {
  assert.strictEqual(FP.csvGuard('=HYPERLINK("http://evil","x")'), "'=HYPERLINK(\"http://evil\",\"x\")");
});
test('+ - @ et tab/CR neutralisés', () => {
  assert.strictEqual(FP.csvGuard('+1+1'), "'+1+1");
  assert.strictEqual(FP.csvGuard('-2+3'), "'-2+3");
  assert.strictEqual(FP.csvGuard('@SUM(A1)'), "'@SUM(A1)");
  assert.strictEqual(FP.csvGuard('\t=1'), "'\t=1");
});
test('valeur normale inchangée', () => {
  assert.strictEqual(FP.csvGuard('TotalEnergies'), 'TotalEnergies');
  assert.strictEqual(FP.csvGuard('Facture 2026-01'), 'Facture 2026-01');
  assert.strictEqual(FP.csvGuard('1234,56'), '1234,56');
});
test('null / undefined → chaîne vide', () => {
  assert.strictEqual(FP.csvGuard(null), '');
  assert.strictEqual(FP.csvGuard(undefined), '');
});
test('un simple nombre négatif reste un nombre (avoir de 30 €) ; tout le reste qui commence par « - » est neutralisé', () => {
  assert.strictEqual(FP.csvGuard(-5), '-5');
  assert.strictEqual(FP.csvGuard('-12,50'), '-12,50');
  for (const v of ['-5+1', '-A1', '-1 000', '-', '--5', '-5;=1', '-5\n=1', '-12,50 €']) assert.strictEqual(FP.csvGuard(v), "'" + v);
});

console.log(`\ncsv-injection : ${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
