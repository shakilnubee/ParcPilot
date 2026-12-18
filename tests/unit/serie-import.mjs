/* ============================================================================
 *  Parc Pilot — FP.serieImport : traitement EN SÉRIE d'une file (avance déterministe)
 * ----------------------------------------------------------------------------
 *  Garde anti-régression du bug « multi-facture » : quand on traite plusieurs factures
 *  d'un même mail « à la suite », la pièce suivante doit s'ouvrir sur un appel EXPLICITE
 *  (done/skip/retry), jamais sur un signal supprimable → fini l'arrêt après la 1re.
 *  On importe le VRAI helper extrait de assets/js/app.js. node tests/unit/serie-import.mjs
 * ========================================================================== */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<serie-import>\*\/([\s\S]*?)\/\*<\/serie-import>\*\//);
if (!m) { console.error('❌ Bloc <serie-import> introuvable'); process.exit(1); }
const FP = {};
new Function('FP', m[1])(FP);

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };
const items = (ids) => ids.map(id => ({ id, attachmentId: 'ATT-' + id }));

// 1) 3 pièces, toutes validées → process appelé 3× dans l'ordre, onFinish saved=3, 0 passée.
test('3 pièces → toutes traitées à la suite', () => {
  const log = [], fin = [];
  FP.serieImport(items(['a', 'b', 'c']), {
    process: (it, ctrl) => { log.push(it.id); ctrl.done(); },
    onFinish: (st) => fin.push(st)
  });
  assert.deepEqual(log, ['a', 'b', 'c'], 'ordre=' + log.join(','));
  assert.equal(fin.length, 1);
  assert.equal(fin[0].saved, 3); assert.equal(fin[0].skipped, 0);
});

// 2) Reproduction du bug : AVANT, l'avance dépendait d'un événement supprimé si l'enregistrement
//    « hoquetait ». Ici, même si le parcours ne signale RIEN de spécial (juste done), tout s'enchaîne.
test('avance déterministe : chaque done ouvre exactement la suivante', () => {
  const opened = [];
  let ctrlRef = null, cur = null;
  const c = FP.serieImport(items(['x', 'y', 'z']), {
    process: (it, ctrl) => { opened.push(it.id); ctrlRef = ctrl; cur = it.id; } // n'avance PAS tout seul
  });
  assert.deepEqual(opened, ['x']);          // 1re ouverte, en attente d'une issue explicite
  ctrlRef.done();                            // validation → ouvre la 2e
  assert.deepEqual(opened, ['x', 'y']);
  ctrlRef.done();                            // → ouvre la 3e
  assert.deepEqual(opened, ['x', 'y', 'z']);
  ctrlRef.done();                            // → terminé
  assert.equal(c.finished, true);
});

// 3) Passer une pièce → comptée en « passée », les autres continuent.
test('passer une pièce (skip)', () => {
  const log = [], fin = [];
  const plan = { a: 'done', b: 'skip', c: 'done' };
  FP.serieImport(items(['a', 'b', 'c']), {
    process: (it, ctrl) => { log.push(it.id); ctrl[plan[it.id]](); },
    onFinish: (st) => fin.push(st)
  });
  assert.deepEqual(log, ['a', 'b', 'c']);
  assert.equal(fin[0].saved, 2); assert.equal(fin[0].skipped, 1);
});

// 4) Réessayer : une lecture échoue une fois puis réussit (retry rejoue la MÊME pièce).
test('réessayer (retry) rejoue la même pièce', () => {
  const log = [], attempts = {};
  FP.serieImport(items(['a', 'b']), {
    process: (it, ctrl) => {
      log.push(it.id);
      attempts[it.id] = (attempts[it.id] || 0) + 1;
      if (it.id === 'a' && attempts.a === 1) { ctrl.error('scan ko'); return; }
      ctrl.done();
    },
    onError: (msg, ctrl) => { ctrl.retry(); }   // on réessaie automatiquement
  });
  assert.deepEqual(log, ['a', 'a', 'b'], 'log=' + log.join(','));   // a rejouée puis b
  assert.equal(attempts.a, 2);
});

// 5) Erreur SANS onError → la file s'arrête proprement (onStop), pas d'arrêt muet incontrôlé.
test('erreur sans gestionnaire → stop', () => {
  const stops = [];
  const c = FP.serieImport(items(['a', 'b']), {
    process: (it, ctrl) => { ctrl.error('ko'); },
    onStop: (st) => stops.push(st)
  });
  assert.equal(c.finished, true);
  assert.equal(stops.length, 1);
});

// 6) Interrompre au milieu → aucune pièce suivante ouverte après le stop.
test('interrompre (stop) n’ouvre plus rien', () => {
  const opened = [];
  let ctrlRef = null;
  const c = FP.serieImport(items(['a', 'b', 'c']), {
    process: (it, ctrl) => { opened.push(it.id); ctrlRef = ctrl; }
  });
  ctrlRef.done();                 // a → ouvre b
  ctrlRef.stop();                 // interrompre
  ctrlRef.done();                 // ne doit RIEN faire
  assert.deepEqual(opened, ['a', 'b']);
  assert.equal(c.finished, true);
});

// 7) File vide → onEmpty, rien à traiter.
test('file vide → onEmpty', () => {
  let empty = 0, proc = 0;
  FP.serieImport([], { process: () => { proc++; }, onEmpty: () => { empty++; } });
  assert.equal(empty, 1); assert.equal(proc, 0);
});

// 8) onProgress donne la position « X / N » à chaque pièce.
test('onProgress : position X / N', () => {
  const pos = [];
  FP.serieImport(items(['a', 'b', 'c']), {
    process: (it, ctrl) => ctrl.done(),
    onProgress: (st) => pos.push(st.position + '/' + st.total)
  });
  assert.deepEqual(pos, ['1/3', '2/3', '3/3']);
});

console.log(ko === 0 ? `\n✅ TOUS LES TESTS PASSENT (${ok} assertions)` : `\n❌ ${ko} échec(s) sur ${ok + ko}`);
process.exit(ko === 0 ? 0 : 1);
