// Isolation multi-sociétés — FP.addSociete crée une ligne app_settings NEUTRE.
//  Règle (bug ROASTLAND, 21/12/2026) : une société nouvellement créée ne doit JAMAIS hériter de la
//  config ni des données de travail de la société active (loueurs, assureurs, groupes, tâches, alertes
//  masquées, prestataires…). addSociete écrit, sur la ligne app_settings id=<société>, UNIQUEMENT
//  l'identité + le registre des sociétés : { societe:{nom}, societes:[…], societesDeleted:[…] }.
//  Ce test extrait FP.addSociete d'app.js et prouve que l'écriture ciblée ne contient aucune donnée
//  de la société active, et qu'elle vise bien la ligne de la NOUVELLE société (jamais la ligne active).
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const b = src.indexOf('FP.addSociete = (name) =>');
const anchor = src.indexOf('onboardingLog(name, ', b);
const c = src.indexOf('};', anchor);
if (b < 0 || anchor < 0 || c < 0) { console.error('❌ FP.addSociete introuvable'); process.exit(1); }
const addSrc = src.slice(b, c + 2);

// localStorage minimal en mémoire.
function makeLS() {
  const m = {};
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, _m: m };
}

// Construit un FP avec une société ACTIVE « PXP » truffée de données de travail (ce qui NE doit PAS fuir).
function makeFP() {
  const PXP = {
    societe: { nom: 'PXP', siret: '79316033400033', adresse: '1 rue X' },
    societes: ['PXP'],
    societesDeleted: [],
    // ↓ données de travail / config propres à PXP — ne doivent jamais atterrir sur la nouvelle société
    loueurs: { a: 'Arval' }, assureurs: { x: 'SwissLife' }, groupes: { siege: { label: 'Siège' } },
    taches: [{ id: 't1' }], alertesMasquees: ['al1'], prestataires: { p_dkv: {} },
    contratsCadre: [{ id: 'cc1' }], vehRdvGarage: { 'V-1': { fait: true } },
  };
  const upserts = [];
  const FP = {
    SOCIETES_KEY: 'fp_societes_list',
    SOCIETES_DEL_KEY: 'fp_societes_deleted',
    settings: { get: () => JSON.parse(JSON.stringify(PXP)), save: () => {} },
    getSocietes: () => {
      try { return JSON.parse(globalThis.localStorage.getItem('fp_societes_list') || '["PXP"]'); }
      catch (e) { return ['PXP']; }
    },
    db: { upsert: (table, row) => { upserts.push({ table, row }); return Promise.resolve(); } },
    onboardingLog: () => {},
    _upserts: upserts,
  };
  globalThis.localStorage = makeLS();
  globalThis.localStorage.setItem('fp_societes_list', JSON.stringify(['PXP']));
  new Function('FP', 'localStorage', addSrc + '\nreturn FP;')(FP, globalThis.localStorage);
  return FP;
}

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✓ ' + n); } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

const DATA_KEYS = ['loueurs', 'assureurs', 'groupes', 'taches', 'alertesMasquees', 'prestataires', 'contratsCadre', 'vehRdvGarage'];

test('addSociete écrit une ligne app_settings pour la NOUVELLE société', () => {
  const FP = makeFP();
  assert.strictEqual(FP.addSociete('ROASTLAND'), true);
  const u = FP._upserts.find(x => x.table === 'app_settings');
  assert.ok(u, 'un upsert app_settings doit partir');
  assert.strictEqual(u.row.id, 'ROASTLAND', 'ligne ciblée = la nouvelle société, jamais la société active');
});

test('la ligne neuve NE contient AUCUNE donnée de travail de la société active (PXP)', () => {
  const FP = makeFP();
  FP.addSociete('ROASTLAND');
  const u = FP._upserts.find(x => x.table === 'app_settings' && x.row.id === 'ROASTLAND');
  const d = u.row.data;
  for (const k of DATA_KEYS) assert.ok(!(k in d), 'clé héritée interdite : ' + k);
});

test('la ligne neuve ne contient QUE identité + registre (societe/societes/societesDeleted)', () => {
  const FP = makeFP();
  FP.addSociete('ROASTLAND');
  const d = FP._upserts.find(x => x.table === 'app_settings' && x.row.id === 'ROASTLAND').row.data;
  assert.deepStrictEqual(Object.keys(d).sort(), ['societe', 'societes', 'societesDeleted']);
  assert.strictEqual(d.societe.nom, 'ROASTLAND', 'identité = la nouvelle société');
  assert.ok(!d.societe.siret, 'pas de SIRET hérité de PXP');
});

test('refuse une société déjà existante (aucun upsert pour un doublon)', () => {
  const FP = makeFP();
  assert.strictEqual(FP.addSociete('PXP'), false);
  assert.strictEqual(FP._upserts.length, 0, 'aucune écriture pour un doublon');
});

console.log(`\nsociete-isolation : ${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
