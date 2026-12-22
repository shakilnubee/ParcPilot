// Lot 0 Factures/Scan — modèle « types d'intervention » : taxonomie partagée + lecture normalisée.
// Garde-fous : (1) FP.factureInterventions renvoie TOUJOURS un tableau (null/undefined/non-tableau → [])
// pour que les 501 factures existantes (sans la colonne) ne cassent rien ; (2) normalisation stable
// {type,libelle,montantHT,montantTTC} ; (3) libellé lisible avec repli sur la clé (type personnalisé).
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const a = src.indexOf('/*<interventions>*/');
const b = src.indexOf('/*</interventions>*/');
if (a < 0 || b < 0) { console.error('❌ bloc interventions introuvable'); process.exit(1); }
const FP = {};
new Function('FP', src.slice(a, b))(FP);

let ok = 0, ko = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + name + '\n     ' + (e.message || e)); } };

test('taxonomie : 14 types + « autre », clés uniques, label non vide', () => {
  assert.ok(Array.isArray(FP.INTERVENTION_TYPES));
  assert.strictEqual(FP.INTERVENTION_TYPES.length, 15); // 14 types métier + autre
  const keys = FP.INTERVENTION_TYPES.map((t) => t.key);
  assert.strictEqual(new Set(keys).size, keys.length, 'clés dupliquées');
  assert.ok(keys.includes('revision') && keys.includes('pneus') && keys.includes('autre'));
  FP.INTERVENTION_TYPES.forEach((t) => {
    assert.ok(t.key && typeof t.key === 'string');
    assert.ok(t.label && typeof t.label === 'string');
    assert.ok(Array.isArray(t.syn));
  });
});

test('interventionLabel : clé connue → label ; inconnue → la clé ; vide → Autre', () => {
  assert.strictEqual(FP.interventionLabel('revision'), 'Révision / vidange');
  assert.strictEqual(FP.interventionLabel('PNEUS'), 'Pneumatiques'); // insensible à la casse
  assert.strictEqual(FP.interventionLabel('type-societe-xyz'), 'type-societe-xyz'); // repli personnalisé
  assert.strictEqual(FP.interventionLabel(''), 'Autre');
  assert.strictEqual(FP.interventionLabel(null), 'Autre');
});

test('factureInterventions : rétro-compat — jamais autre chose qu\'un tableau', () => {
  assert.deepStrictEqual(FP.factureInterventions(undefined), []);
  assert.deepStrictEqual(FP.factureInterventions(null), []);
  assert.deepStrictEqual(FP.factureInterventions({}), []);                       // facture existante sans colonne
  assert.deepStrictEqual(FP.factureInterventions({ interventions: null }), []);  // colonne NULL en base
  assert.deepStrictEqual(FP.factureInterventions({ interventions: 'x' }), []);   // valeur aberrante → []
  assert.deepStrictEqual(FP.factureInterventions({ interventions: 42 }), []);
});

test('factureInterventions : normalisation {type,libelle,montantHT,montantTTC}', () => {
  const r = FP.factureInterventions({ interventions: [
    { type: 'Revision', libelle: 'Vidange + filtres', montantHT: 120, montantTTC: 144 },
    { type: 'pneus' },                                   // montants absents → null
    'freinage',                                          // simple chaîne
    null,                                                // ignoré
    { label: 'Clim', type: 'climatisation', montantTTC: '90,00' } // montant non numérique → null
  ]});
  assert.strictEqual(r.length, 4); // le null est filtré
  assert.deepStrictEqual(r[0], { type: 'revision', libelle: 'Vidange + filtres', montantHT: 120, montantTTC: 144 });
  assert.deepStrictEqual(r[1], { type: 'pneus', libelle: '', montantHT: null, montantTTC: null });
  assert.deepStrictEqual(r[2], { type: 'freinage', libelle: '', montantHT: null, montantTTC: null });
  assert.strictEqual(r[3].type, 'climatisation');
  assert.strictEqual(r[3].libelle, 'Clim');            // label → libelle
  assert.strictEqual(r[3].montantTTC, null);           // '90,00' n'est pas un nombre JS → null (pas de devinette)
});

test('ventilation (Lot 3) : ok tant qu\'aucun montant ; contrôle somme ≈ TTC sinon', () => {
  // aucun montant saisi → rien à contrôler → ok
  let v = FP.ventilationInterventions({ montantTTC: 600, interventions: [{ type: 'revision' }, { type: 'pneus' }] });
  assert.strictEqual(v.avecMontant, false);
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.somme, 0);
  // somme = TTC (à la tolérance) → ok
  v = FP.ventilationInterventions({ montantTTC: 600, interventions: [{ type: 'revision', montantTTC: 200 }, { type: 'pneus', montantTTC: 400 }] });
  assert.strictEqual(v.avecMontant, true);
  assert.strictEqual(v.somme, 600);
  assert.strictEqual(v.ttc, 600);
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.ecart, 0);
  // somme ≠ TTC → pas ok + écart signé
  v = FP.ventilationInterventions({ montantTTC: 600, interventions: [{ type: 'revision', montantTTC: 200 }] });
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.ecart, -400);   // 400 manquant
  v = FP.ventilationInterventions({ montantTTC: 600, interventions: [{ type: 'revision', montantTTC: 700 }] });
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.ecart, 100);    // 100 de trop
  // avoir (TTC négatif) : comparaison en valeur absolue
  v = FP.ventilationInterventions({ montantTTC: -150, interventions: [{ type: 'carrosserie', montantTTC: 150 }] });
  assert.strictEqual(v.ttc, 150);
  assert.strictEqual(v.ok, true);
});

if (ko) { console.error('\nfacture-interventions: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ facture-interventions : ' + ok + ' assertions OK');
