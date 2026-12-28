// FP.dupe.find('factures') : deux numéros différents = deux factures, même si fournisseur, date et montant sont identiques.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const a = app.indexOf('FP.dupe = {'), b = app.indexOf("case 'amendes':", a); assert.ok(a > 0 && b > a, 'bloc FP.dupe introuvable');
const FP = {}; new Function('FP', app.slice(a, b) + 'default: return null; } } };')(FP);
const base = { fournisseur: 'Péage Exemple', date: '2026-11-03', montantTTC: 4.6 }, deja = (x) => [{ id: 1, ...base, ...x }], doublon = (x, y) => !!FP.dupe.find('factures', { ...base, ...x }, deja(y));
const cas = [
  ['numéros différents', { numeroFacture: 'T0001234' }, { numeroFacture: 'T0005678' }, false],
  ['numéros courts différents', { numeroFacture: '12' }, { numeroFacture: '13' }, false],
  ['même numéro, écrit autrement', { numeroFacture: 'FA-2026/01' }, { numeroFacture: 'fa 2026 01' }, true],
  ['même numéro, montant différent', { numeroFacture: 'T0001234' }, { numeroFacture: 'T0001234', montantTTC: 9.2 }, false],
  ['même numéro sans son préfixe', { numeroFacture: '2026001' }, { numeroFacture: 'FA2026001' }, true],
  ['préfixe court', { numeroFacture: '1234' }, { numeroFacture: 'FA-1234' }, true],
  ['zéros du début', { numeroFacture: '123' }, { numeroFacture: '0123' }, true],
  ['préfixe et zéros', { numeroFacture: '42' }, { numeroFacture: 'FA0042' }, true],
  ['fin identique, début différent', { numeroFacture: '1-202611' }, { numeroFacture: '11-202611' }, false],
  ['aucun numéro', {}, {}, true],
  ['un seul numéro lu', { numeroFacture: 'T0001234' }, {}, true],
  ['« sans numéro » écrit en toutes lettres', { numeroFacture: 'N/A' }, { numeroFacture: 'T0001234' }, true],
  ['sans numéro, plaques différentes', { vehiculeImmat: 'ZZ-901-ZZ' }, { vehiculeImmat: 'ZZ-902-ZZ' }, false],
  ['sans numéro, même plaque écrite autrement', { vehiculeImmat: 'ZZ-901-ZZ' }, { vehiculeImmat: 'zz901zz' }, true],
];
let ko = 0; for (const [nom, x, y, attendu] of cas) { const ok = doublon(x, y) === attendu; if (!ok) ko++; console.log((ok ? '  ✅ ' : '  ❌ ') + nom); }
const moi = { id: 7, ...base }; if (FP.dupe.find('factures', moi, [moi])) { ko++; console.log('  ❌ comparée à elle-même'); }
console.log(ko ? ko + ' échec(s)' : '✅ Doublons de factures : OK'); process.exit(ko ? 1 : 0);
