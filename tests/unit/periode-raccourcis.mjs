// Raccourcis de période (FP.periodeRaccourcis) — source unique réutilisable (Factures, exports, rapports…).
// Garde-fous : (1) 10 raccourcis, clés uniques ; (2) bornes from/to EXACTES et inclusives ;
// (3) AUCUNE année codée en dur → calcul correct pour 2027, 2028, année bissextile.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const a = src.indexOf('/*<periode>*/');
const b = src.indexOf('/*</periode>*/');
if (a < 0 || b < 0) { console.error('❌ bloc periode introuvable'); process.exit(1); }
const FP = {};
new Function('FP', src.slice(a, b))(FP);

let ok = 0, ko = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + name + '\n     ' + (e.message || e)); } };
const by = (list, k) => list.find((r) => r.key === k);

test('10 raccourcis, clés uniques, from<=to', () => {
  const l = FP.periodeRaccourcis(new Date(2026, 6, 15));
  assert.strictEqual(l.length, 10);
  const keys = l.map((r) => r.key);
  assert.strictEqual(new Set(keys).size, keys.length);
  l.forEach((r) => { assert.ok(r.label); assert.ok(r.from <= r.to, r.key + ' from<=to'); });
});

test('bornes exactes (ref = mercredi 15/07/2026)', () => {
  const l = FP.periodeRaccourcis(new Date(2026, 6, 15));
  assert.deepStrictEqual([by(l, 'aujourdhui').from, by(l, 'aujourdhui').to], ['2026-07-15', '2026-07-15']);
  assert.deepStrictEqual([by(l, 'mois').from, by(l, 'mois').to], ['2026-07-01', '2026-07-31']);
  assert.deepStrictEqual([by(l, 'moisDernier').from, by(l, 'moisDernier').to], ['2026-06-01', '2026-06-30']);
  assert.deepStrictEqual([by(l, 'trimestre').from, by(l, 'trimestre').to], ['2026-07-01', '2026-09-30']); // T3
  assert.deepStrictEqual([by(l, 'annee').from, by(l, 'annee').to], ['2026-01-01', '2026-12-31']);
  assert.deepStrictEqual([by(l, 'anneeDerniere').from, by(l, 'anneeDerniere').to], ['2025-01-01', '2025-12-31']);
  assert.strictEqual(by(l, 'j30').to, '2026-07-15');
  assert.strictEqual(by(l, 'j30').from, '2026-06-16'); // 30 jours inclusifs
  assert.strictEqual(by(l, 'j90').from, '2026-04-17'); // 90 jours inclusifs (15/07 − 89 j)
  assert.strictEqual(by(l, 'm12').from, '2025-07-16'); // 12 derniers mois
});

test('semaine = lundi→dimanche, 7 jours', () => {
  const l = FP.periodeRaccourcis(new Date(2026, 6, 15)); // mercredi
  const s = by(l, 'semaine');
  assert.strictEqual(s.from, '2026-07-13'); // lundi
  assert.strictEqual(s.to, '2026-07-19');   // dimanche
});

test('aucune année en dur : 2028 bissextile OK', () => {
  const l = FP.periodeRaccourcis(new Date(2028, 1, 10)); // févr. 2028
  assert.deepStrictEqual([by(l, 'mois').from, by(l, 'mois').to], ['2028-02-01', '2028-02-29']); // 29 = bissextile
  assert.strictEqual(by(l, 'annee').to, '2028-12-31');
});

test('2027 OK (année future, non codée)', () => {
  const l = FP.periodeRaccourcis(new Date(2027, 0, 10));
  assert.deepStrictEqual([by(l, 'annee').from, by(l, 'annee').to], ['2027-01-01', '2027-12-31']);
  assert.strictEqual(by(l, 'trimestre').to, '2027-03-31'); // T1
});

test('FP.periodeRaccourci(key) renvoie le bon ou null', () => {
  assert.ok(FP.periodeRaccourci('mois', new Date(2026, 6, 15)));
  assert.strictEqual(FP.periodeRaccourci('inconnu'), null);
});

console.log((ko ? '❌' : '✅') + ' periode-raccourcis : ' + ok + ' assertions OK' + (ko ? (' · ' + ko + ' KO') : ''));
process.exit(ko ? 1 : 0);
