// Création de groupe — helper canonique FP.groupes.create (source unique, règle d'or).
//  Vérifie : clé CSS sûre, couleur (palette ou imposée), insertion avant « non-classe », ANTI-DOUBLON
//  par libellé (insensible casse/accents → réutilise l'existant), suffixe de clé en cas de collision.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const a = src.indexOf('FP.groupes = FP.groupes || {};');
const b = src.indexOf('FP.groupes.create = function');
const c = src.indexOf('\n};', b);
if (a < 0 || b < 0 || c < 0) { console.error('❌ FP.groupes.create introuvable'); process.exit(1); }

// Store de réglages en mémoire + stubs minimaux (le helper n'utilise que settings/groupeKeys/history/applyTheme).
function makeFP(initialGroupes, initialOrder) {
  const store = { groupes: Object.assign({}, initialGroupes || {}), groupeOrder: (initialOrder || []).slice() };
  const FP = {
    canManageSociete: () => true, notifyError() {},
    settings: {
      get: () => ({ groupes: Object.assign({}, store.groupes), groupeOrder: store.groupeOrder.slice() }),
      save: (s) => { store.groupes = Object.assign({}, s.groupes); store.groupeOrder = (s.groupeOrder || []).slice(); },
      applyTheme: () => {},
    },
    groupeKeys: () => Object.keys(store.groupes),
    history: { commit: () => {} },
    _store: store,
  };
  new Function('FP', src.slice(a, c + 3))(FP);
  return FP;
}

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('création simple : clé CSS sûre + created + insertion avant non-classe', () => {
  const FP = makeFP({ 'non-classe': { label: 'Non classé' } }, ['non-classe']);
  const r = FP.groupes.create('Direction');
  assert.strictEqual(r.created, true);
  assert.strictEqual(r.key, 'direction');
  assert.ok(/^#[0-9A-Fa-f]{6}$/.test(r.color));
  assert.deepStrictEqual(FP._store.groupeOrder, ['direction', 'non-classe'], 'inséré avant non-classe');
  assert.strictEqual(FP._store.groupes.direction.custom, true);
});

test('anti-doublon par libellé exact → réutilise (created:false)', () => {
  const FP = makeFP({ direction: { label: 'Direction', color: '#EF4444' } }, ['direction']);
  const r = FP.groupes.create('Direction');
  assert.strictEqual(r.created, false);
  assert.strictEqual(r.key, 'direction');
  assert.strictEqual(Object.keys(FP._store.groupes).length, 1, 'aucun doublon créé');
});

test('anti-doublon insensible casse/accents (« Diréction » = « Direction »)', () => {
  const FP = makeFP({ direction: { label: 'Direction' } }, ['direction']);
  const r = FP.groupes.create('  diréction ');
  assert.strictEqual(r.created, false);
  assert.strictEqual(r.key, 'direction');
});

test('libellé vide → null', () => {
  const FP = makeFP({}, []);
  assert.strictEqual(FP.groupes.create('   '), null);
  assert.strictEqual(FP.groupes.create(null), null);
});

test('couleur imposée valide respectée', () => {
  const FP = makeFP({}, []);
  const r = FP.groupes.create('Utilitaires', '#123ABC');
  assert.strictEqual(r.color, '#123ABC');
});

test('couleur invalide → palette (jamais la valeur douteuse)', () => {
  const FP = makeFP({}, []);
  const r = FP.groupes.create('Zone', 'rouge');
  assert.ok(/^#[0-9A-Fa-f]{6}$/.test(r.color) && r.color !== 'rouge');
});

test('collision de clé (libellés différents, même base) → suffixe -2', () => {
  const FP = makeFP({}, []);
  const r1 = FP.groupes.create('Zone A');     // clé « zone-a »
  const r2 = FP.groupes.create('Zone-A');     // libellé différent (norm « zone-a » ≠ « zone a ») → clé « zone-a-2 »
  assert.strictEqual(r1.key, 'zone-a');
  assert.strictEqual(r2.created, true);
  assert.strictEqual(r2.key, 'zone-a-2');
});

if (ko) { console.error('\ngroupes-create: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ groupes-create : ' + ok + ' assertions OK');
