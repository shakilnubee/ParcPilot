#!/usr/bin/env node
/* vehicules.html : l'enregistrement d'un véhicule existant n'envoie QUE les champs modifiés depuis
 * l'ouverture du formulaire (base) — une fiche restée ouverte n'écrase plus le km / le conducteur
 * modifiés entre-temps ailleurs. node tests/unit/vehicule-champs-modifies.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../../pages/vehicules.html', import.meta.url), 'utf8');
function fnSource(name) {
  const i = html.indexOf('function ' + name + '(');
  assert.ok(i > 0, name + ' introuvable');
  let j = html.indexOf('{', i), depth = 0;
  for (; j < html.length; j++) { if (html[j] === '{') depth++; else if (html[j] === '}') { depth--; if (!depth) break; } }
  return html.slice(i, j + 1);
}
const FP = { vehGroupes: (v) => v.groupes || [] };
const mod = new Function('FP', fnSource('vehToDb') + '\n' + fnSource('_vehChangedFields') + '\nreturn { vehToDb, _vehChangedFields };')(FP);

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };
const v0 = { id: 'V-1', immat: 'AB-123-CD', marque: 'Renault', modele: 'Clio', km: 1000, chauffeur: 'c1', statut: 'actif', prochainCT: '2027-01-01', groupes: ['g1'] };
const base = (() => { const { id, ...b } = mod.vehToDb(v0); return b; })();

t('seul le champ modifié part', () => {
  const v = { ...v0, modele: 'Clio V' };
  assert.deepEqual(Object.keys(mod._vehChangedFields(v, base)), ['modele']);
});
t('km et conducteur non touchés → absents du patch', () => {
  const f = mod._vehChangedFields({ ...v0, statut: 'entretien' }, base);
  assert.ok(!('km' in f) && !('chauffeur' in f));
});
t('aucune modification → patch vide', () => assert.deepEqual(mod._vehChangedFields({ ...v0 }, base), {}));
t('sans base → ligne complète (comportement historique)', () => {
  const f = mod._vehChangedFields({ ...v0 }, null);
  assert.ok('km' in f && 'chauffeur' in f && !('id' in f));
});

console.log(`\n${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
