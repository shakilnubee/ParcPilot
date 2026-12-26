// Barème fiscal TVS PAR ANNÉE (taxe CO2 WLTP + taxe polluants) — bloc /*<tvs>*/ de app.js.
// Garde-fous : (1) le barème 2026 reste IDENTIQUE (recalcul de l'historique inchangé) ; (2) une année
// NON confirmée (2027) ne porte AUCUNE valeur inventée → repli sur le dernier barème confirmé + drapeau
// `aConfirmer` ; (3) l'année de taxe courante est DYNAMIQUE (avance seule au 1er janvier).
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');

const a = src.indexOf('/*<tvs>*/');
const b = src.indexOf('/*</tvs>*/');
if (a < 0 || b < 0) { console.error('❌ bloc TVS introuvable'); process.exit(1); }
const FP = {};
new Function('FP', src.slice(a, b))(FP);
const ANNEE_DU_JOUR = FP.TVS_ANNEE; FP.TVS_ANNEE = 2026;   // montants attendus = barème 2026, quelle que soit la date du jour

let ok = 0, ko = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + name + '\n     ' + (e.message || e)); } };

test('barème CO2 2026 INCHANGÉ (recalcul historique)', () => {
  assert.strictEqual(FP.tvsCo2(100), 213);   // valeur officielle 2026 vérifiée
  assert.strictEqual(FP.tvsCo2(150), 1733);  // valeur officielle 2026 vérifiée
  assert.strictEqual(FP.tvsCo2(100, 2026), 213);
  assert.strictEqual(FP.tvsCo2(0), 0);
  assert.strictEqual(FP.tvsCo2(4), 0);       // tranche 0 € jusqu'à 4 g
});

test('taxe polluants 2026 INCHANGÉE', () => {
  assert.strictEqual(FP.tvsPolluant('électrique', 2020), 0);
  assert.strictEqual(FP.tvsPolluant('hydrogène', 2020), 0);
  assert.strictEqual(FP.tvsPolluant('essence', 2015), 130);   // Euro 5/6
  assert.strictEqual(FP.tvsPolluant('essence', 2009), 650);   // avant 2011
  assert.strictEqual(FP.tvsPolluant('diesel', 2020), 650);    // diesel = catégorie la + chère
  assert.strictEqual(FP.tvsPolluant('essence', null), 130);   // année inconnue → flotte récente
});

test('2026 confirmé ; 2027 : polluants OFFICIELS, barème CO₂ encore estimé (par composante)', () => {
  const b26 = FP.tvsBareme(2026);
  assert.strictEqual(b26.aConfirmer, false);
  assert.strictEqual(b26.annee, 2026);
  // Vue combinée 2027 : « à confirmer » globalement (car CO₂ estimé), mais DÉTAIL par composante.
  const b27 = FP.tvsBareme(2027);
  assert.strictEqual(b27.aConfirmer, true);           // au moins une composante estimée
  assert.strictEqual(b27.co2AConfirmer, true);        // barème CO₂ 2027 non publié → estimation
  assert.strictEqual(b27.co2BaremeAnnee, 2026);       // CO₂ estimé sur 2026
  assert.strictEqual(b27.polluantAConfirmer, false);  // taxe polluants 2027 OFFICIELLE
  // Barème CO₂ 2027 : AUCUNE valeur inventée → null, estimation sur 2026 (jamais 0, jamais inventé).
  assert.strictEqual(FP.TVS_BAREMES[2027].co2, null);
  assert.strictEqual(FP.tvsCo2Bareme(2027).aConfirmer, true);
  assert.strictEqual(FP.tvsCo2(100, 2027), 213);
});

test('taxe polluants 2027 OFFICIELLE (service-public) : 160 € / 800 €', () => {
  assert.strictEqual(FP.TVS_BAREMES[2027].polluantConfirme, true);
  assert.strictEqual(FP.TVS_BAREMES[2027].polluantCat1, 160);
  assert.strictEqual(FP.TVS_BAREMES[2027].polluantMax, 800);
  assert.strictEqual(FP.tvsPolluantBareme(2027).aConfirmer, false); // confirmée, pas une estimation
  assert.strictEqual(FP.tvsPolluant('essence', 2015, 2027), 160);   // Euro 5/6 → cat. 1
  assert.strictEqual(FP.tvsPolluant('essence', 2009, 2027), 800);   // avant 2011 → + chère
  assert.strictEqual(FP.tvsPolluant('diesel', 2020, 2027), 800);    // diesel → + chère
  assert.strictEqual(FP.tvsPolluant('électrique', 2020, 2027), 0);  // élec → 0 €
  // 2028 (non renseigné) estime sur le dernier polluant confirmé = 2027 (160/800), signalé.
  assert.strictEqual(FP.tvsPolluant('essence', 2015, 2028), 160);
  assert.strictEqual(FP.tvsPolluantBareme(2028).aConfirmer, true);
});

test('année de taxe courante DYNAMIQUE (pas figée à 2026)', () => {
  assert.strictEqual(ANNEE_DU_JOUR, new Date().getFullYear());
});

if (ko) { console.error('\ntvs-bareme-annee: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ tvs-bareme-annee : ' + ok + ' assertions OK');
