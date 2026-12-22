// Isolation multi-sociétés — garde-fou de la cible d'écriture des réglages.
// FP.settings._isoTarget(effectiveId, soc) : la LIGNE app_settings écrite = TOUJOURS la société active.
// Un _effectiveId hérité d'un chargement d'une AUTRE société (bascule sans réinitialisation) est ignoré,
// pour qu'« une sauvegarde commencée dans PXP ne puisse JAMAIS se terminer dans ROASTLAND » (cause racine
// du clone de config PXP → autre société). On extrait le vrai helper de app.js et on teste l'invariant.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

// Extraction du corps de _isoTarget(effectiveId, soc) { … }
const a = src.indexOf('_isoTarget(effectiveId, soc) {');
if (a < 0) { console.error('❌ FP.settings._isoTarget introuvable'); process.exit(1); }
const open = src.indexOf('{', a);
const close = src.indexOf('\n  },', open);
if (open < 0 || close < 0) { console.error('❌ corps de _isoTarget introuvable'); process.exit(1); }
const body = src.slice(open + 1, close);
const isoTarget = new Function('effectiveId', 'soc', body);

let ok = 0, ko = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + name + '\n     ' + (e.message || e)); } };

test('société active sans effectiveId → cible = société active', () => {
  assert.deepStrictEqual(isoTarget(null, 'PXP'), { id: 'PXP', abort: false });
  assert.deepStrictEqual(isoTarget(null, 'ROASTLAND'), { id: 'ROASTLAND', abort: false });
});

test('effectiveId cohérent (= société active) → conservé', () => {
  assert.deepStrictEqual(isoTarget('PXP', 'PXP'), { id: 'PXP', abort: false });
  assert.deepStrictEqual(isoTarget('ROASTLAND', 'ROASTLAND'), { id: 'ROASTLAND', abort: false });
});

test('CLÉ ANTI-CLONE : effectiveId hérité de PXP, société active ROASTLAND → cible = ROASTLAND (jamais PXP)', () => {
  const r = isoTarget('PXP', 'ROASTLAND');
  assert.strictEqual(r.id, 'ROASTLAND');   // on écrit dans la société ACTIVE, pas dans PXP
  assert.strictEqual(r.abort, false);
});

test('CLÉ ANTI-CLONE inverse : effectiveId hérité de ROASTLAND, active PXP → cible = PXP (jamais ROASTLAND)', () => {
  const r = isoTarget('ROASTLAND', 'PXP');
  assert.strictEqual(r.id, 'PXP');         // une sauvegarde de PXP ne finit pas dans ROASTLAND
  assert.strictEqual(r.abort, false);
});

test('société absente → écriture BLOQUÉE (jamais de repli silencieux sur une autre société)', () => {
  const r = isoTarget('PXP', '');
  assert.strictEqual(r.abort, true);
});

test('INVARIANT : quelle que soit la combinaison, la cible est TOUJOURS la société active', () => {
  const socs = ['PXP', 'ROASTLAND', 'ACME', 'Transports Martin'];
  socs.forEach((eff) => socs.forEach((active) => {
    const r = isoTarget(eff, active);
    assert.strictEqual(r.id, active, 'eff=' + eff + ' active=' + active + ' → id=' + r.id);
    assert.strictEqual(r.abort, false, 'eff=' + eff + ' active=' + active + ' abort inattendu');
  }));
});

if (ko) { console.error('\nisolation-societe: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ isolation-societe : ' + ok + ' assertions OK');
