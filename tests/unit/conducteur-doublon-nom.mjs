#!/usr/bin/env node
/* Anti-fusion de conducteurs au renommage (app.js) : FP.normNomAffiche + FP.nomConducteurEnDoublon.
 * Reproduit le bug « deux Daniel » : renommer en « Daniel » alors qu'un autre conducteur s'appelle déjà
 * « Daniel » doit être DÉTECTÉ (insensible accents/casse/espaces), pour bloquer avant la fusion.
 *   node tests/unit/conducteur-doublon-nom.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
function sliceFn(name) {
  const start = app.indexOf('FP.' + name + ' = function');
  assert.ok(start > 0, 'FP.' + name + ' introuvable');
  const end = app.indexOf('\n};', start) + 3;
  return app.slice(start, end);
}
const FP = { norm: (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') };
// eslint-disable-next-line no-new-func
new Function('FP', [sliceFn('normNomAffiche'), sliceFn('nomConducteurEnDoublon')].join('\n'))(FP);

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

const list = [
  { key: 'daniel', name: 'Daniel BERNIER' },
  { key: 'daniel-touraine', name: 'Daniel TOURAINE' },
  { key: 'charles', name: 'Charles FAVREAU' },
];

t('renommer « Daniel TOURAINE » en « Daniel » → DOUBLON avec... personne (aucun « Daniel » seul encore)', () => {
  assert.equal(FP.nomConducteurEnDoublon('Daniel', 'daniel-touraine', list), null);
});
t('mais renommer « Daniel BERNIER » en « Daniel TOURAINE » → DOUBLON détecté', () => {
  const d = FP.nomConducteurEnDoublon('Daniel TOURAINE', 'daniel', list);
  assert.ok(d && d.key === 'daniel-touraine');
});
t('deux fois le MÊME nom affiché exact → doublon', () => {
  const l2 = [{ key: 'a', name: 'Daniel' }, { key: 'b', name: 'Daniel' }];
  assert.ok(FP.nomConducteurEnDoublon('Daniel', 'a', l2));           // b porte déjà « Daniel »
  assert.equal(FP.nomConducteurEnDoublon('Daniel', 'a', [{ key: 'a', name: 'Daniel' }]), null); // seul lui-même
});
t('insensible aux accents / casse / espaces', () => {
  const l = [{ key: 'x', name: 'Eugénie' }];
  assert.ok(FP.nomConducteurEnDoublon('  EUGENIE ', 'y', l));        // « EUGENIE » == « Eugénie »
  assert.ok(FP.nomConducteurEnDoublon('eugénie', 'y', l));
});
t('s’exclut lui-même (même key) → pas un doublon', () => {
  assert.equal(FP.nomConducteurEnDoublon('Daniel BERNIER', 'daniel', list), null);
});
t('nom distinct → autorisé (pas de doublon)', () => {
  assert.equal(FP.nomConducteurEnDoublon('Daniel C', 'daniel-touraine', list), null);
  assert.equal(FP.nomConducteurEnDoublon('Daniel D', 'daniel', list), null);
});
t('nom vide → jamais un doublon', () => {
  assert.equal(FP.nomConducteurEnDoublon('', 'z', list), null);
  assert.equal(FP.nomConducteurEnDoublon('   ', 'z', list), null);
});

console.log(`\n${ko ? '❌' : '✅'} conducteur-doublon-nom : ${ok} ok, ${ko} ko\n`);
process.exit(ko ? 1 : 0);
