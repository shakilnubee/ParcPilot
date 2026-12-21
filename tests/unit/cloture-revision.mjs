// Clôture automatique d'une révision à partir d'une facture — prédicat PUR FP.rdvRevisionCloturable.
//  Règles (synchro inter-modules) : on ferme un RDV garage SEULEMENT si c'est certain :
//   • RDV présent et NON fait ;  • motif NON contrôle technique (une facture de révision ≠ preuve de CT) ;
//   • la facture n'est pas trop en avance sur le RDV (révision faite autour/après la date prévue, 30 j de marge).
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const a = src.indexOf('FP.rdvRevisionCloturable =');
const c = src.indexOf('\n};', a);
if (a < 0 || c < 0) { console.error('❌ FP.rdvRevisionCloturable introuvable'); process.exit(1); }
const FP = {};
new Function('FP', src.slice(a, c + 3))(FP);
const cl = FP.rdvRevisionCloturable;

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('RDV révision non fait, facture le jour même → clôturable', () => {
  assert.strictEqual(cl({ date: '2026-12-10', motif: 'Révision', fait: false }, '2026-12-10'), true);
});
test('RDV révision, facture 20 j APRÈS → clôturable (révision faite après)', () => {
  assert.strictEqual(cl({ date: '2026-12-10', motif: 'Révision' }, '2026-12-30'), true);
});
test('RDV révision, facture 20 j AVANT (dans la marge 30 j) → clôturable', () => {
  assert.strictEqual(cl({ date: '2026-12-10', motif: 'Révision' }, '2026-11-20'), true);
});
test('RDV révision, facture 60 j AVANT (hors marge) → NON clôturable (cycle futur)', () => {
  assert.strictEqual(cl({ date: '2026-12-10', motif: 'Révision' }, '2026-10-10'), false);
});
test('RDV = Contrôle technique → JAMAIS clôturé par une facture de révision', () => {
  assert.strictEqual(cl({ date: '2026-12-10', motif: 'Contrôle technique' }, '2026-12-10'), false);
  assert.strictEqual(cl({ date: '2026-12-10', motif: 'CT annuel' }, '2026-12-10'), false);
});
test('RDV déjà fait → non clôturable', () => {
  assert.strictEqual(cl({ date: '2026-12-10', motif: 'Révision', fait: true }, '2026-12-10'), false);
});
test('RDV absent / sans date → non clôturable', () => {
  assert.strictEqual(cl(null, '2026-12-10'), false);
  assert.strictEqual(cl({ motif: 'Révision' }, '2026-12-10'), false);
  assert.strictEqual(cl({ date: '', motif: 'Révision' }, '2026-12-10'), false);
});
test('motif vide (RDV générique non-CT) + date proche → clôturable', () => {
  assert.strictEqual(cl({ date: '2026-12-10', motif: '' }, '2026-12-12'), true);
});

if (ko) { console.error('\ncloture-revision: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ cloture-revision : ' + ok + ' assertions OK');
