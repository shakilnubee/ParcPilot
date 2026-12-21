// Tests de NON-RÉGRESSION des helpers de calcul CANONIQUES (source unique) — zone des bugs récurrents :
//   • FP.estVendu       : statut « vendu » tolérant casse/accents/« vendue » (bug vécu : un écran testait
//                         statut !== 'vendu' au lieu du helper → un véhicule « Vendue » comptait encore).
//   • FP.kmActuel       : km réel = max(km, kmDernierReleve) (bug vécu : un relevé récent écrasé par v.km brut).
//   • FP.revisionIntervalle : intervalle de révision global + SURCHARGE par véhicule (km/mois) — base des
//                         échéances de révision (zone V-049 / clôture révision).
// Chaque helper est extrait du vrai app.js (jamais recopié) et exécuté avec des dépendances stubées.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

// Extrait un helper « une ligne » (de « FP.x = » jusqu'à la fin de la ligne).
function extraitLigne(nom) {
  const a = src.indexOf(nom + ' =');
  if (a < 0) throw new Error(nom + ' introuvable');
  const b = src.indexOf('\n', a);
  return src.slice(a, b);
}
// Extrait un helper « bloc » (de « FP.x = » jusqu'au premier « \n}; »).
function extraitBloc(nom) {
  const a = src.indexOf(nom + ' =');
  const c = src.indexOf('\n};', a);
  if (a < 0 || c < 0) throw new Error(nom + ' introuvable');
  return src.slice(a, c + 3);
}

const FP = {};
new Function('FP', extraitLigne('FP.estVendu'))(FP);
new Function('FP', extraitLigne('FP.kmActuel'))(FP);
new Function('FP', extraitBloc('FP.revisionIntervalle'))(FP);

// Stubs pour revisionIntervalle (dépend de FP.notifCfg + FP.settings).
FP.notifCfg = () => ({ revKm: 15000, revMois: 12 });
FP.settings = { get: () => ({ revisionIntervalleVeh: { V2: { km: 20000, mois: 24 }, V3: { km: 25000 } } }) };

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

// ───────── FP.estVendu ─────────
test('estVendu : "vendu" / "Vendu" / "VENDU" → true', () => {
  assert.strictEqual(FP.estVendu({ statut: 'vendu' }), true);
  assert.strictEqual(FP.estVendu({ statut: 'Vendu' }), true);
  assert.strictEqual(FP.estVendu({ statut: 'VENDU' }), true);
});
test('estVendu : "vendue" (féminin) + espaces → true', () => {
  assert.strictEqual(FP.estVendu({ statut: 'vendue' }), true);
  assert.strictEqual(FP.estVendu({ statut: '  Vendue  ' }), true);
});
test('estVendu : autre statut / vide / null → false', () => {
  assert.strictEqual(FP.estVendu({ statut: 'en service' }), false);
  assert.strictEqual(FP.estVendu({ statut: '' }), false);
  assert.strictEqual(FP.estVendu({}), false);
  assert.strictEqual(FP.estVendu(null), false);
  assert.strictEqual(FP.estVendu({ statut: 'à vendre' }), false); // « à vendre » ≠ vendu
});

// ───────── FP.kmActuel ─────────
test('kmActuel : prend le MAX entre km et kmDernierReleve', () => {
  assert.strictEqual(FP.kmActuel({ km: 30000, kmDernierReleve: 32000 }), 32000);
  assert.strictEqual(FP.kmActuel({ km: 40000, kmDernierReleve: 38000 }), 40000);
});
test('kmActuel : valeurs manquantes / nulles → 0 ou l\'autre champ', () => {
  assert.strictEqual(FP.kmActuel({ km: 25000 }), 25000);
  assert.strictEqual(FP.kmActuel({ kmDernierReleve: 12000 }), 12000);
  assert.strictEqual(FP.kmActuel({}), 0);
  assert.strictEqual(FP.kmActuel(null), 0);
  assert.strictEqual(FP.kmActuel({ km: null, kmDernierReleve: undefined }), 0);
});

// ───────── FP.revisionIntervalle ─────────
test('revisionIntervalle : défaut global quand pas de surcharge', () => {
  assert.deepStrictEqual(FP.revisionIntervalle({ id: 'V1' }), { km: 15000, mois: 12 });
  assert.deepStrictEqual(FP.revisionIntervalle(null), { km: 15000, mois: 12 });
});
test('revisionIntervalle : surcharge PAR VÉHICULE (km + mois)', () => {
  assert.deepStrictEqual(FP.revisionIntervalle({ id: 'V2' }), { km: 20000, mois: 24 });
});
test('revisionIntervalle : surcharge partielle (km seul) → mois reste global', () => {
  assert.deepStrictEqual(FP.revisionIntervalle({ id: 'V3' }), { km: 25000, mois: 12 });
});

if (ko) { console.error('\ncalculs-canoniques: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ calculs-canoniques : ' + ok + ' assertions OK');
