// FP.persist — isolation inter-sociétés de la file hors-ligne (audit V2027, P0-4).
// Une écriture ENFILÉE dans la société B puis REJOUÉE après bascule sur A doit rester rattachée à B
// (société décidée à l'enfilement, pas au flush). On extrait le vrai bloc FP.persist d'app.js et on
// stubbe ses dépendances (file en mémoire, FP.db.upsert = enregistreur, société active pilotable).
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

// Société active pilotable + enregistreur des appels FP.db.upsert.
let ACTIVE = 'B';
const calls = [];
const FP = {
  activeSociete: () => ACTIVE,
  importScope: { current: () => null },
  refreshDataCache: () => {},
  _syncDataCacheSoon: () => {},
  _syncBadge: () => {},
  notifyError: () => {},
  db: {
    insert: (table, row, pin) => { calls.push({ op: 'insert', table, row, pin }); return Promise.resolve({ error: null }); },
    upsert: (table, row, pin) => { calls.push({ op: 'upsert', table, row, pin }); return Promise.resolve({ error: null }); },
    update: () => Promise.resolve({ error: null }),
    delete: () => Promise.resolve({ error: null }),
  },
};

// Extraction du vrai bloc FP.persist = { ... };
const a = src.indexOf('FP.persist = {');
assert.ok(a >= 0, 'FP.persist introuvable');
const end = src.indexOf('\n};', a);
assert.ok(end >= 0, 'fin de FP.persist introuvable');
new Function('FP', 'window', src.slice(a, end + 3))(FP, { addEventListener: () => {} });

// File en mémoire + online pilotable (on remplace les primitives localStorage/réseau).
let QUEUE = [];
let ONLINE = false;
let uidN = 0;
FP.persist._loadQ = () => QUEUE.map(x => ({ ...x }));
FP.persist._saveQ = (q) => { QUEUE = q.map(x => ({ ...x })); };
FP.persist.available = () => ONLINE;
FP.persist._uid = () => 'u' + (++uidN);

(async () => {
  // 1) HORS-LIGNE, société active = B : on enfile un upsert véhicule.
  ONLINE = false; ACTIVE = 'B';
  await FP.persist.upsert('vehicules', { id: 'v1', immat: 'AA-111-BB' });
  assert.strictEqual(QUEUE.length, 1, 'écriture mise en file hors-ligne');
  assert.strictEqual(QUEUE[0]._soc, 'B', 'la société B est capturée À L\'ENFILEMENT');
  assert.strictEqual(calls.length, 0, 'rien n\'est envoyé tant qu\'on est hors-ligne');

  // 2) On BASCULE sur la société A, puis on repasse EN LIGNE et on flush.
  ACTIVE = 'A'; ONLINE = true;
  await FP.persist.flush({ force: true });

  // 3) L'écriture rejouée doit cibler la société B (celle de la saisie), PAS A (société courante).
  const up = calls.find(c => c.table === 'vehicules');
  assert.ok(up, 'l\'upsert véhicule a bien été rejoué');
  assert.strictEqual(up.pin, 'B', 'société de l\'écriture = B (enfilement), jamais A (bascule) — sinon fuite inter-sociétés');

  // 4) Cas PXP : une écriture enfilée sur PXP (null) ne doit PAS être ré-étiquetée à A au flush.
  QUEUE = []; calls.length = 0; uidN = 0;
  ONLINE = false; ACTIVE = 'PXP';
  await FP.persist.upsert('vehicules', { id: 'v2', immat: 'CC-222-DD' });
  assert.strictEqual(QUEUE[0]._soc, null, 'PXP → _soc null (aucune étiquette)');
  ACTIVE = 'A'; ONLINE = true;
  await FP.persist.flush({ force: true });
  const up2 = calls.find(c => c.table === 'vehicules');
  assert.strictEqual(up2.pin, null, 'PXP reste PXP (pin null) même après bascule sur A');

  console.log('✓ persist-societe : la file hors-ligne garde la société de l\'enfilement (B reste B, PXP reste PXP)');
})().catch(e => { console.error('✗ persist-societe :', e.message); process.exit(1); });
