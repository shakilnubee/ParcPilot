#!/usr/bin/env node
/* Garde anti « année partielle » des dates (app.js) : FP.dateIsoValide + FP.prochainAnnuelISO.
 * Reproduit le bug « 12/12/0002 recalcule Prochain anti-pollution » : une année partielle tapée au
 * clavier ne doit JAMAIS être considérée complète ni produire une échéance. Seule une date complète
 * et plausible cale l'échéance +1 an.
 *   node tests/unit/date-echeance-guard.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
function sliceAssign(name) {
  const start = app.indexOf('FP.' + name + ' =');
  assert.ok(start > 0, 'FP.' + name + ' introuvable');
  const end = app.indexOf('\n};', start) + 3;
  return app.slice(start, end);
}
const FP = {};
// eslint-disable-next-line no-new-func
new Function('FP', [sliceAssign('dateIsoValide'), sliceAssign('prochainAnnuelISO')].join('\n'))(FP);

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

// ── Années PARTIELLES (tapées chiffre par chiffre) → invalides, aucune échéance ──
t('année partielle « 0002/0020/0202 » → invalide', () => {
  ['0002-12-12', '0020-12-12', '0202-12-12', '0003-12-12'].forEach(d => assert.equal(FP.dateIsoValide(d), false, d));
});
t('année partielle → prochainAnnuelISO = "" (pas de recalcul d\'échéance)', () => {
  ['0002-12-12', '0202-12-12', '0020-01-01'].forEach(d => assert.equal(FP.prochainAnnuelISO(d), '', d));
});
t('date incomplète / vide / non ISO → invalide et pas d\'échéance', () => {
  ['', '2026-12', '2026', '12/12/2026', 'abcd', null].forEach(d => {
    assert.equal(FP.dateIsoValide(d), false, String(d));
    assert.equal(FP.prochainAnnuelISO(d), '', String(d));
  });
});

// ── Date COMPLÈTE et plausible → valide, échéance +1 an exacte ──
t('date complète plausible → valide', () => {
  ['2026-12-12', '2025-01-01', '1999-06-30'].forEach(d => assert.equal(FP.dateIsoValide(d), true, d));
});
t('prochainAnnuelISO cale +1 an (jour/mois conservés)', () => {
  assert.equal(FP.prochainAnnuelISO('2026-12-12'), '2027-12-12');
  assert.equal(FP.prochainAnnuelISO('2025-03-09'), '2026-03-09');
});
t('bornes min/max respectées (anti-pollution : 2000..annee+1)', () => {
  const opt = { min: 2000, max: new Date().getFullYear() + 1 };
  assert.equal(FP.dateIsoValide('1999-12-12', opt), false);    // avant 2000 → refusé
  assert.equal(FP.dateIsoValide('2001-12-12', opt), true);
  assert.equal(FP.prochainAnnuelISO('1999-12-12', opt), '');   // hors borne → pas d'échéance
});

console.log(`\n${ko ? '❌' : '✅'} date-echeance-guard : ${ok} ok, ${ko} ko\n`);
process.exit(ko ? 1 : 0);
