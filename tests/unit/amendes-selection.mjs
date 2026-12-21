// Totaux du bandeau Amendes SELON LA SÉLECTION — helper pur amBaseSelection (pages/amendes.html).
//  Règle (21/12/2026) : cocher des amendes doit recalculer le bandeau (nb, total, à payer, points) sur
//  la SÉLECTION ; aucune case cochée → on reprend les lignes filtrées. Ce test extrait amBaseSelection
//  d'amendes.html et vérifie le choix de l'ensemble à totaliser + l'arithmétique du total sur cet ensemble.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'pages', 'amendes.html'), 'utf8');
const b = html.indexOf('function amBaseSelection(');
const end = html.indexOf('\n  }', b);
if (b < 0 || end < 0) { console.error('❌ amBaseSelection introuvable'); process.exit(1); }
const fnSrc = html.slice(b, end + 4);
const amBaseSelection = new Function(fnSrc + '\nreturn amBaseSelection;')();

// Jeu filtré : 5 amendes affichées.
const rows = [
  { id: 'a1', montant: 45 }, { id: 'a2', montant: 45 }, { id: 'a3', montant: 45 },
  { id: 'a4', montant: 40 }, { id: 'a5', montant: 30 },
];
const montantDu = (a) => Number(a.montant) || 0;
const total = (list) => list.reduce((s, a) => s + montantDu(a), 0);

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✓ ' + n); } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('aucune case cochée → toutes les lignes filtrées (total = 205 €)', () => {
  const base = amBaseSelection(rows, new Set());
  assert.strictEqual(base.length, 5);
  assert.strictEqual(total(base), 205);
});

test('une seule amende de 45 € cochée → total = 45 € (pas le cumul des 5)', () => {
  const base = amBaseSelection(rows, new Set(['a1']));
  assert.strictEqual(base.length, 1);
  assert.strictEqual(total(base), 45);
});

test('trois amendes cochées → total = leur somme uniquement', () => {
  const base = amBaseSelection(rows, new Set(['a1', 'a4', 'a5']));
  assert.strictEqual(base.length, 3);
  assert.strictEqual(total(base), 45 + 40 + 30);
});

test('désélection complète (set vide) → reprend les lignes filtrées', () => {
  const base = amBaseSelection(rows, new Set());
  assert.strictEqual(total(base), 205);
});

test('sélection hors du filtre courant (ids absents) → reprend les lignes filtrées', () => {
  const base = amBaseSelection(rows, new Set(['zz', 'yy']));
  assert.strictEqual(base.length, 5);
  assert.strictEqual(total(base), 205);
});

console.log(`\namendes-selection : ${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
