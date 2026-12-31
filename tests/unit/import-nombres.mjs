// FP.csv.numParse / entierParse : nombres d'un fichier importé. null = vide ou illisible (à signaler), jamais une valeur devinée.
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const a = app.indexOf('  numParse: (v) => {'), b = app.indexOf('\n};', a); if (a < 0 || b < a) throw new Error('FP.csv.numParse introuvable');
const FP = {}; FP.csv = new Function('FP', 'return {' + app.slice(a, b) + '}')(FP);
let ko = 0; const voir = (f, v, attendu) => { const r = FP.csv[f](v), ok = r === attendu; if (!ok) ko++; console.log((ok ? '  ✅ ' : '  ❌ ') + f + ' ' + JSON.stringify(v) + ' → ' + r + (ok ? '' : ' (attendu ' + attendu + ')')); };
[['1 234,56 €', 1234.56], ['1\u202f234,56', 1234.56], ['1.234,56', 1234.56], ['1,234.56', 1234.56], ['1.234.567,89', 1234567.89], ['45.000', 45000], ['28.500,00', 28500], ['1.234.567', 1234567], ['1,234,567', 1234567], ["45'000", 45000],
  ['12,5', 12.5], ['12.5', 12.5], ['10,833', 10.833], ['0.125', 0.125], ['1234.567', 1234.567], ['-12,50', -12.5], ['(12,50)', -12.5], ['0', 0], ['118 g/km', 118], ['7 CV', 7], ['45 000 km', 45000], [45.5, 45.5], ['12,', 12],
  ['', null], [null, null], ['—', null], ['n/c', null], ['12-34', null], ['3 mois', null], ['1.23.4', null], ['1,2,3', null], ['CO2 118', null]].forEach(([v, r]) => voir('numParse', v, r));
[['45.000', 45000], ['45,000', 45000], ['45 000 km', 45000], ['45000,4', 45000], ['12,5', 13], ['120.500', 120500], ['', null], ['?', null], [45000, 45000]].forEach(([v, r]) => voir('entierParse', v, r));
console.log(ko ? ko + ' échec(s)' : '✅ Nombres importés : OK'); process.exit(ko ? 1 : 0);
