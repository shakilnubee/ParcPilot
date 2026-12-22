// FP.dedupeConsoTx — quand un relevé est importé deux fois (ancien id sans litres + nouvel id CTX avec
// litres), le dédoublonnage doit GARDER la ligne AVEC litres (sinon prix/L masqué). Non-régression de
// l'audit V2027 (relevé K6354898 importé 2×). On extrait le vrai FP.dedupeConsoTx d'app.js.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const FP = {};
const a = src.indexOf('FP.dedupeConsoTx = (list) =>');
assert.ok(a >= 0, 'FP.dedupeConsoTx introuvable');
const end = src.indexOf('\n};', a);
assert.ok(end >= 0, 'fin de FP.dedupeConsoTx introuvable');
new Function('FP', src.slice(a, end + 3))(FP);

// Même transaction importée 2× : ancien id (litres null) + CTX (litres 84.38). Ordre : ancien d'abord.
const list = [
  { id: 'K6354898-15', facnum: 'K6354898', carte: '9574', date_tx: '2026-12-12', montant_ttc: 172.98, produit: 'Gazole Excellium', litres: null, conducteur: 'Guangyue' },
  { id: 'CTX-k6354898-1w8u5of', facnum: 'K6354898', carte: '9574', date_tx: '2026-12-12', montant_ttc: 172.98, produit: 'Gazole Excellium', litres: 84.38, conducteur: 'CONU' },
  // une 2e transaction distincte (ne doit pas être fusionnée)
  { id: 'CTX-abc', facnum: 'K6354898', carte: '0030', date_tx: '2026-12-11', montant_ttc: 71.62, produit: 'Super 98 Sans PL', litres: 35.99, conducteur: 'Guerric' },
];

const out = FP.dedupeConsoTx(list);

// Le doublon est fusionné → 2 lignes au total.
assert.strictEqual(out.length, 2, '2 lignes attendues après dédoublonnage (1 doublon fusionné)');

// La ligne 9574 conservée est celle AVEC litres (84.38), pas l'ancienne à null.
const g = out.find(t => t.carte === '9574');
assert.ok(g, 'la transaction 9574 doit rester');
assert.strictEqual(Number(g.litres), 84.38, 'le dédoublonnage doit GARDER la ligne avec litres');
assert.strictEqual(g.id, 'CTX-k6354898-1w8u5of', 'doit garder l\'id déterministe CTX');

// La 2e transaction distincte est préservée.
assert.ok(out.find(t => t.carte === '0030'), 'la transaction 0030 distincte doit rester');

// Idempotence : re-dédoublonner ne change rien.
assert.strictEqual(FP.dedupeConsoTx(out).length, 2, 'dédoublonnage idempotent');

console.log('✓ dedupe-conso-litres : le doublon garde la ligne AVEC litres (id CTX)');
