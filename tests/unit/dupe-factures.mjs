#!/usr/bin/env node
/* FP.dupe.find('factures') (app.js) : deux factures du même fournisseur, même jour, même TTC mais avec des
 * n° DIFFÉRENTS (ou des plaques différentes) ne sont PAS des doublons (ex. 2 péages Sanef, loyers LLD).
 * Le repli fournisseur+TTC+date ne joue que si un n° manque. node tests/unit/dupe-factures.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const start = app.indexOf('FP.dupe = {');
const end = app.indexOf("case 'amendes':", start);
assert.ok(start > 0 && end > start, 'bloc FP.dupe introuvable');
// On ferme le switch/objet juste après le cas factures.
const block = app.slice(start, end) + "default: return null; } } };";
const FP = {}; new Function('FP', block)(FP);

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };
const base = { fournisseur: 'SANEF', date: '2026-11-03', montantTTC: 4.6, vehiculeImmat: 'AB-123-CD' };

t('n° différents, même fournisseur/date/TTC → PAS doublon', () => {
  assert.equal(FP.dupe.find('factures', { ...base, numeroFacture: 'T0001234' }, [{ id: 1, ...base, numeroFacture: 'T0005678' }]), null);
});
t('même n° et même TTC → doublon', () => {
  assert.ok(FP.dupe.find('factures', { ...base, numeroFacture: 'T0001234' }, [{ id: 1, ...base, numeroFacture: 'T0001234' }]));
});
t('même n° mais TTC différent → PAS doublon', () => {
  assert.equal(FP.dupe.find('factures', { ...base, numeroFacture: 'T0001234' }, [{ id: 1, ...base, montantTTC: 9.2, numeroFacture: 'T0001234' }]), null);
});
t('sans n° : fournisseur + date + TTC identiques → doublon (repli conservé)', () => {
  assert.ok(FP.dupe.find('factures', { ...base }, [{ id: 1, ...base }]));
});
t('un seul des deux a un n° → repli fournisseur + date + TTC', () => {
  assert.ok(FP.dupe.find('factures', { ...base, numeroFacture: 'T0001234' }, [{ id: 1, ...base }]));
});
t('sans n° mais plaques différentes → PAS doublon', () => {
  assert.equal(FP.dupe.find('factures', { ...base }, [{ id: 1, ...base, vehiculeImmat: 'EF-456-GH' }]), null);
});
t('ne se compare pas à soi-même', () => {
  const r = { id: 7, ...base }; assert.equal(FP.dupe.find('factures', r, [r]), null);
});

console.log(`\n${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
