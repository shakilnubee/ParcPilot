// Lot 1 Factures/Scan — catégorie unifiée « Entretien et réparation » (bloc /*<facture-categorie>*/).
// Garde-fous : (1) entretien ET réparation (avec/sans accent) → une SEULE catégorie, même label et même clé ;
// (2) les autres types gardent leur libellé ; (3) le `type` stocké n'est PAS modifié par ces helpers.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const a = src.indexOf('/*<facture-categorie>*/');
const b = src.indexOf('/*</facture-categorie>*/');
if (a < 0 || b < 0) { console.error('❌ bloc facture-categorie introuvable'); process.exit(1); }
const FP = {};
new Function('FP', src.slice(a, b))(FP);

let ok = 0, ko = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + name + '\n     ' + (e.message || e)); } };

test('entretien ET réparation → même catégorie « Entretien et réparation »', () => {
  assert.strictEqual(FP.factureCategorieLabel('entretien'), 'Entretien et réparation');
  assert.strictEqual(FP.factureCategorieLabel('réparation'), 'Entretien et réparation'); // accent
  assert.strictEqual(FP.factureCategorieLabel('reparation'), 'Entretien et réparation'); // sans accent
  assert.strictEqual(FP.factureCategorieLabel('ENTRETIEN'), 'Entretien et réparation');  // casse
  assert.strictEqual(FP.factureCategorieKey('entretien'), 'entretien-reparation');
  assert.strictEqual(FP.factureCategorieKey('réparation'), 'entretien-reparation');
  assert.strictEqual(FP.factureCategorieKey('reparation'), 'entretien-reparation');
});

test('autres types : libellé propre, clé propre', () => {
  assert.strictEqual(FP.factureCategorieLabel('carburant'), 'Carburant');
  assert.strictEqual(FP.factureCategorieLabel('peage'), 'Péage');
  assert.strictEqual(FP.factureCategorieLabel('ulys'), 'Péage');      // ulys regroupé en Péage
  assert.strictEqual(FP.factureCategorieLabel('leasing'), 'Leasing');
  assert.strictEqual(FP.factureCategorieLabel('sinistre'), 'Sinistre');
  assert.strictEqual(FP.factureCategorieLabel('achat'), 'Achat');
  assert.strictEqual(FP.factureCategorieKey('leasing'), 'leasing');
  assert.strictEqual(FP.factureCategorieKey('carburant'), 'carburant');
});

test('inconnu/vide : repli sans casse', () => {
  assert.strictEqual(FP.factureCategorieLabel(''), '—');
  assert.strictEqual(FP.factureCategorieLabel(null), '—');
  assert.strictEqual(FP.factureCategorieLabel('xyz'), 'Xyz');   // capitalise le type brut
  assert.strictEqual(FP.factureCategorieKey('xyz'), 'xyz');
});

if (ko) { console.error('\nfacture-categorie: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ facture-categorie : ' + ok + ' assertions OK');
