// Moteur « Anomalies » — détecteurs PURS FP.anomalies.* (file unique des écarts détectés).
//  • detecteurFactures          : facture d'entretien très au-dessus de la médiane du MÊME véhicule.
//  • detecteurDoublonsFactures  : même n° + même TTC = doublon.
//  • build                      : agrège + trie (red avant amber, puis montant décroissant).
//  • id                         : clé stable (persistance « écartée »).
// On extrait le vrai FP.factureAnormale (déjà testé à part) + le bloc FP.anomalies, avec stubs des helpers.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const FP = {};
// vrai détecteur numérique
{ const a = src.indexOf('FP.factureAnormale ='); const c = src.indexOf('\n};', a); new Function('FP', src.slice(a, c + 3))(FP); }
// stubs des helpers appelés par le moteur
FP.normImmat = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
FP.estEntretien = (f) => ['entretien', 'reparation'].includes(String((f && f.type) || '').toLowerCase());
FP.coutFactureExploit = (f) => !['leasing', 'sinistre', 'achat', 'cession'].includes(String((f && f.type) || '').toLowerCase());
// bloc FP.anomalies (de l'init jusqu'à la fin de build)
{
  const a = src.indexOf('FP.anomalies = FP.anomalies');
  const bStart = src.indexOf('FP.anomalies.build = function', a);
  const bEnd = src.indexOf('\n};', bStart);
  if (a < 0 || bStart < 0 || bEnd < 0) { console.error('❌ bloc FP.anomalies introuvable'); process.exit(1); }
  new Function('FP', src.slice(a, bEnd + 3))(FP);
}

const fac = (o) => Object.assign({ type: 'entretien' }, o);
let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('detecteurFactures : ne flague QUE la facture très au-dessus de la médiane', () => {
  const fs2 = [
    fac({ id: 'F1', vehiculeImmat: 'GE-529-RT', montantTTC: 400 }),
    fac({ id: 'F2', vehiculeImmat: 'GE529RT', montantTTC: 410 }),
    fac({ id: 'F3', vehiculeImmat: 'GE-529-RT', montantTTC: 420 }),
    fac({ id: 'F4', vehiculeImmat: 'GE-529-RT', montantTTC: 390 }),
    fac({ id: 'F5', vehiculeImmat: 'GE-529-RT', montantTTC: 1700 }),
  ];
  const r = FP.anomalies.detecteurFactures(fs2);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].type, 'facture-anormale');
  assert.strictEqual(r[0].severite, 'red');          // ratio ≈ 4.2 → red
  assert.strictEqual(r[0].detail.factureId, 'F5');
  assert.ok(r[0].id.startsWith('ANO-fa-'));
});

test('detecteurFactures : historique insuffisant (< 3 autres) → aucune anomalie', () => {
  const fs2 = [
    fac({ id: 'A', vehiculeImmat: 'AA-111-BB', montantTTC: 400 }),
    fac({ id: 'B', vehiculeImmat: 'AA-111-BB', montantTTC: 2000 }),
  ];
  assert.strictEqual(FP.anomalies.detecteurFactures(fs2).length, 0);
});

test('detecteurFactures : ignore leasing/sinistre (hors exploit)', () => {
  const fs2 = [
    fac({ id: '1', vehiculeImmat: 'X', montantTTC: 400 }),
    fac({ id: '2', vehiculeImmat: 'X', montantTTC: 410 }),
    fac({ id: '3', vehiculeImmat: 'X', montantTTC: 420 }),
    fac({ id: '4', vehiculeImmat: 'X', montantTTC: 1700, type: 'leasing' }),
  ];
  assert.strictEqual(FP.anomalies.detecteurFactures(fs2).length, 0);
});

test('detecteurDoublonsFactures : même n° + même TTC → 1 anomalie, nb=2', () => {
  const fs2 = [
    fac({ id: 'D1', vehiculeImmat: 'HL-724-CD', montantTTC: 284.5, numeroFacture: 'FA-0461' }),
    fac({ id: 'D2', vehiculeImmat: 'HL-724-CD', montantTTC: 284.5, numeroFacture: 'FA-0461' }),
    fac({ id: 'D3', vehiculeImmat: 'HL-724-CD', montantTTC: 99, numeroFacture: 'FA-9999' }),
  ];
  const r = FP.anomalies.detecteurDoublonsFactures(fs2);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].type, 'doublon-facture');
  assert.strictEqual(r[0].detail.nb, 2);
  assert.strictEqual(r[0].severite, 'red');
});

test('detecteurDoublonsFactures : même n° mais TTC différent → pas doublon', () => {
  const fs2 = [
    fac({ id: '1', montantTTC: 100, numeroFacture: 'N1' }),
    fac({ id: '2', montantTTC: 120, numeroFacture: 'N1' }),
  ];
  assert.strictEqual(FP.anomalies.detecteurDoublonsFactures(fs2).length, 0);
});

test('build : agrège les 2 détecteurs et trie red avant amber', () => {
  const fs2 = [
    // doublon (red)
    fac({ id: 'D1', montantTTC: 50, numeroFacture: 'DUP' }),
    fac({ id: 'D2', montantTTC: 50, numeroFacture: 'DUP' }),
    // facture amber (ratio entre 2.5 et 4)
    fac({ id: 'E1', vehiculeImmat: 'Z', montantTTC: 400 }),
    fac({ id: 'E2', vehiculeImmat: 'Z', montantTTC: 410 }),
    fac({ id: 'E3', vehiculeImmat: 'Z', montantTTC: 420 }),
    fac({ id: 'E4', vehiculeImmat: 'Z', montantTTC: 1200 }), // ratio ≈ 2.9 → amber
  ];
  const r = FP.anomalies.build({ factures: fs2 });
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].severite, 'red');   // doublon en premier
  assert.strictEqual(r[1].severite, 'amber');
});

test('id : stable entre deux calculs pour la même anomalie', () => {
  const fs2 = [
    fac({ id: 'F1', vehiculeImmat: 'G', montantTTC: 400 }),
    fac({ id: 'F2', vehiculeImmat: 'G', montantTTC: 410 }),
    fac({ id: 'F3', vehiculeImmat: 'G', montantTTC: 420 }),
    fac({ id: 'F4', vehiculeImmat: 'G', montantTTC: 1700 }),
  ];
  const a1 = FP.anomalies.detecteurFactures(fs2)[0];
  const a2 = FP.anomalies.detecteurFactures(fs2)[0];
  assert.strictEqual(a1.id, a2.id);
  assert.strictEqual(a1.id, 'ANO-fa-F4');
});

if (ko) { console.error('\nanomalies-moteur: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ anomalies-moteur : ' + ok + ' assertions OK');
