// Proposition commerciale : un seul calcul (assets/js/bareme.js) pour le devis, le contrat, l'e-mail et la facturation.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Montants inventés (le dépôt est public). Sans page ni base : le fichier se charge et calcule.
const window = { dispatchEvent() {} }; vm.runInNewContext(readFileSync('assets/js/bareme.js', 'utf8'), { window, Event: class {}, document: { getElementById: () => null, querySelector: () => null, createElement: () => ({ style: {}, setAttribute() {} }), head: { appendChild() {} }, body: { insertBefore() {} } }, localStorage: { getItem: () => null, setItem() {} }, console });
const calc = (o) => window.PP_BAREME.proposition({ mensuel: 780, mes: 400, ...o }), opt = (qte, prix) => ({ label: 'X', qte, prix, total: qte * prix });
const cas = [
  [{}, 9760, 0, 9760], [{ remisePct: 10, options: [opt(1, 120)] }, 9760, 976, 8904], [{ remisePct: 15, options: [opt(1, 700)] }, 9760, 1464, 8996],
  [{ options: [opt(3, 120), opt(2, 40)] }, 9760, 0, 10200], [{ remisePct: 10, mes: 0 }, 9360, 936, 8424],
  [{ remisePct: 250 }, 9760, 9760, 0], [{ remisePct: -5 }, 9760, 0, 9760], [{ remisePct: 'abc' }, 9760, 0, 9760],
  [{ mensuel: 649.95, mes: 0, remisePct: 12.5 }, 7799.4, 974.93, 6824.47], [{ mensuel: null, remisePct: 10, options: [opt(1, 120)] }, 400, 40, 480],
  [{ mois: 6, remisePct: 10 }, 5080, 508, 4572],
];
for (const [o, assiette, remise, total] of cas) { const p = calc(o); assert.deepEqual([p.assiette, p.remise, p.total], [assiette, remise, total], JSON.stringify(o)); }
assert.equal(calc({}).annuel, 9360); assert.equal(calc({ mensuel: null }).mensuel, null);
// Barèmes inchangés (aucune modification sans décision du propriétaire).
assert.deepEqual([9, 10, 24, 25, 49, 50, 79, 80].map((n) => window.PP_BAREME.tarifMensuel(n)), [590, 650, 1560, 1500, 2940, 2700, 4266, null]);
console.log('OK proposition commerciale : ' + cas.length + ' cas');
