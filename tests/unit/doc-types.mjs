// Référentiel documentaire UNIFIÉ — bloc /*<doctypes>*/ de app.js (FP.DOC_TYPES + FP.docTypes).
// Garde-fous : (1) les clés canoniques réutilisent celles déjà en base (table `documents`) ; (2) les
// anciennes clés (A.PIECE_TYPES underscore + triage serveur) se RÉSOLVENT vers le bon type canonique
// (migration sans perte d'affichage) ; (3) optionsHtml produit des <optgroup> groupés par famille et
// coche la clé (canonisée) ; (4) une clé inconnue → null (jamais d'invention).
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const a = src.indexOf('/*<doctypes>*/');
const b = src.indexOf('/*</doctypes>*/');
if (a < 0 || b < 0) { console.error('❌ bloc doctypes introuvable'); process.exit(1); }
const FP = {};
new Function('FP', 'window', src.slice(a, b))(FP, { FP });

let ok = 0, ko = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + name + '\n     ' + (e.message || e)); } };

test('12 familles présentes, dans l\'ordre attendu', () => {
  const fams = FP.DOC_TYPES.map((f) => f.f);
  assert.deepStrictEqual(fams, ['assurance', 'leasing', 'vehicule', 'entretien', 'carburant', 'facture', 'amende', 'sinistre', 'achat', 'conducteur', 'fiscalite', 'autre']);
});

test('43 types au total, clés uniques', () => {
  const keys = FP.docTypes.all().map((t) => t.k);
  assert.strictEqual(keys.length, 43, 'nb de types = ' + keys.length);
  assert.strictEqual(new Set(keys).size, keys.length, 'clés en double');
});

test('clés canoniques = celles déjà en base (table documents) — rien cassé', () => {
  ['carte-grise', 'controle-technique', 'code-cession', 'etat-des-lieux', 'permis', 'carte-identite', 'titre-sejour', 'facture-achat'].forEach((k) => {
    assert.ok(FP.docTypes.get(k), 'clé base absente : ' + k);
    assert.strictEqual(FP.docTypes.get(k).k, k);
  });
});

test('résolution des clés HÉRITÉES (A.PIECE_TYPES + triage serveur) → canonique', () => {
  assert.strictEqual(FP.docTypes.get('carte_grise').k, 'carte-grise');
  assert.strictEqual(FP.docTypes.get('prise_en_charge').k, 'prise-en-charge');
  assert.strictEqual(FP.docTypes.get('avis_amende').k, 'avis-amende');
  assert.strictEqual(FP.docTypes.get('expertise').k, 'rapport-expertise');
  assert.strictEqual(FP.docTypes.get('assurance').k, 'attestation-assurance');
  assert.strictEqual(FP.docTypes.get('facture').k, 'facture-entretien');
  assert.strictEqual(FP.docTypes.get('devis').k, 'devis-entretien');
  assert.strictEqual(FP.docTypes.get('contrat').k, 'contrat-leasing');
  assert.strictEqual(FP.docTypes.get('edl').k, 'etat-des-lieux');
});

test('famille + libellé + icône exposés', () => {
  const r = FP.docTypes.get('contrat-assurance');
  assert.strictEqual(r.family, 'assurance');
  assert.strictEqual(r.familyLabel, 'Assurance');
  assert.ok(r.label && /contrat/i.test(r.label));
  assert.ok(r.ic && r.familyIc);
  assert.strictEqual(FP.docTypes.label('carte_grise'), 'Carte grise');   // via héritée
});

test('clé inconnue → null (jamais d\'invention)', () => {
  assert.strictEqual(FP.docTypes.get('n-importe-quoi'), null);
  assert.strictEqual(FP.docTypes.get(''), null);
  assert.strictEqual(FP.docTypes.get(null), null);
  assert.strictEqual(FP.docTypes.canon('inconnu'), '');
});

test('optionsHtml : <optgroup> groupés, data-ic, et la clé (même héritée) est cochée', () => {
  const html = FP.docTypes.optionsHtml('prise_en_charge');   // clé héritée
  assert.ok(/<optgroup label="Sinistres"/.test(html), 'famille Sinistres absente');
  assert.ok(/value="prise-en-charge"[^>]*selected/.test(html), 'canonique non cochée');
  assert.ok(/data-ic=/.test(html), 'data-ic absent');
  assert.ok(/value="attestation-assurance"/.test(html), 'type assurance absent');
  // vide → aucune sélection (— type — reste sélectionné)
  assert.ok(/<option value=""[^>]*selected>/.test(FP.docTypes.optionsHtml('')), 'option vide non cochée quand rien');
});

test('optionsHtml : filtre par sous-ensemble de familles (ex. fiche véhicule)', () => {
  const html = FP.docTypes.optionsHtml('carte-grise', ['vehicule', 'assurance']);
  assert.ok(/<optgroup label="Véhicule/.test(html));
  assert.ok(!/<optgroup label="Sinistres"/.test(html), 'famille hors filtre présente');
});

test('dest() : destination par type (socle routage Phase 3), tolérant aux clés héritées', () => {
  // Assurance : contrat → module assurance ; attestation → archivée en doc véhicule
  assert.deepStrictEqual(FP.docTypes.dest('contrat-assurance'), { module: 'assurance', form: 'contrat' });
  assert.deepStrictEqual(FP.docTypes.dest('avis-echeance-prime'), { module: 'assurance', form: 'prime' });
  assert.strictEqual(FP.docTypes.dest('attestation-assurance').module, 'vehicule-doc');
  // clés HÉRITÉES résolues avant le mapping
  assert.strictEqual(FP.docTypes.dest('assurance').module, 'vehicule-doc');      // legacy → attestation
  assert.deepStrictEqual(FP.docTypes.dest('carte_grise'), { module: 'vehicule-doc', form: 'document' });
  assert.deepStrictEqual(FP.docTypes.dest('prise_en_charge'), { module: 'sinistre', form: 'piece' });
  assert.deepStrictEqual(FP.docTypes.dest('avis_amende'), { module: 'amende', form: 'scan' });
  // CT → parcours maintenance dédié
  assert.strictEqual(FP.docTypes.dest('controle-technique').module, 'maintenance');
  // sans parcours dédié / inconnu → null
  assert.deepStrictEqual(FP.docTypes.all().filter((t) => !FP.docTypes.dest(t.k)).map((t) => t.k), [], 'chaque type a une destination');
  assert.strictEqual(FP.docTypes.dest('n-existe-pas'), null);
  // chaque type canonique (hors « autre ») a une destination
  FP.docTypes.all().filter((t) => t.k !== 'autre').forEach((t) => {
    assert.ok(FP.docTypes.dest(t.k), 'dest manquante pour ' + t.k);
  });
});

console.log(`\n${ok}/${ok + ko} OK — référentiel documentaire`);
process.exit(ko ? 1 : 0);
