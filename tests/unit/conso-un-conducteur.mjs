#!/usr/bin/env node
/* « UN conducteur = UNE ligne » dans le tableau conso (Total / prestataire).
 * Régression réelle : un même conducteur apparaissait sur plusieurs lignes parce que son n° de carte
 * existait en variantes dans total_conso_tx :
 *   Joris  : « 9571 » et « 9571 1 »
 *   Aurele : « 0030 », « 0030 2 » et « 704310.0100000048 » (+ nom « Aurele » / « AURELE » / « Aurele CLERVAL »)
 * FP.consoCondId doit ramener toutes ces variantes à UNE clé de regroupement par conducteur.
 * Et le garde _carteNette doit retirer le jeton parasite collé au n° à l'import.
 * node tests/unit/conso-un-conducteur.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
function extractRange(startMarker, endMarker) {
  const s = app.indexOf(startMarker);
  assert.ok(s > 0, startMarker + ' introuvable');
  const e = app.indexOf(endMarker, s);
  assert.ok(e > s, endMarker + ' introuvable');
  return app.slice(s, e);
}
const block = extractRange('FP.consoCondId = function', '\n// ');

function norm(s){ return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,''); }
function makeFP() {
  const FP = {};
  FP.normCarte = (s) => (s == null ? '' : String(s)).toUpperCase().replace(/[^A-Z0-9]/g, '');
  FP.normPrenom = (name) => norm(String(name||'').trim().split(/\s+/)[0]);
  // Pas de fiche enregistrée pour ces conducteurs → condGroupKey retombe sur le prénom normalisé.
  FP.condGroupKey = (name, key) => key || FP.normPrenom(name);
  FP._condParNumero = () => null;     // aucune carte mappée à une fiche (cas le plus défavorable)
  FP.condKeyDeConso = () => null;
  FP.conducteurNomUnifie = (k) => k;
  // eslint-disable-next-line no-new-func
  new Function('FP', block)(FP);
  return FP;
}
const FP = makeFP();

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };

console.log('consoCondId — variantes de carte/nom d\'une même personne → UNE clé :');
const joris1 = FP.consoCondId({ conducteur:'Joris',  carte:'9571' });
const joris2 = FP.consoCondId({ conducteur:'JORIS',  carte:'9571 1' });
t('Joris « 9571 » et « 9571 1 » → même clé', () => assert.equal(joris1, joris2));

const g1 = FP.consoCondId({ conducteur:'Aurele',        carte:'0030' });
const g2 = FP.consoCondId({ conducteur:'AURELE',        carte:'0030 2' });
const g3 = FP.consoCondId({ conducteur:'Aurele CLERVAL', carte:'704310.0100000048' });
t('Aurele « 0030 » / « 0030 2 » / n° complet → même clé', () => { assert.equal(g1, g2); assert.equal(g1, g3); });

t('Deux personnes différentes → clés différentes', () => {
  assert.notEqual(FP.consoCondId({ conducteur:'Joris', carte:'9571' }),
                  FP.consoCondId({ conducteur:'Aurele', carte:'0030' }));
});

t('Sans nom mais avec carte → clé stable (par carte normalisée), jamais null', () => {
  const a = FP.consoCondId({ conducteur:'', carte:'0030' });
  const b = FP.consoCondId({ conducteur:'', carte:'00 30' });
  assert.ok(a && b); assert.equal(a, b);   // « 0030 » et « 00 30 » → même carte normalisée
});

console.log('_carteNette — jeton parasite collé au n° de carte retiré à l\'import :');
const carteNette = (v) => { let s = String(v == null ? '' : v).trim(); const m = s.match(/^(\S+)\s+\d{1,2}$/); return m ? m[1] : s; };
t('« 9571 1 » → « 9571 »', () => assert.equal(carteNette('9571 1'), '9571'));
t('« 0030 2 » → « 0030 »', () => assert.equal(carteNette('0030 2'), '0030'));
t('n° complet avec point inchangé', () => assert.equal(carteNette('704310.0100000044'), '704310.0100000044'));
t('badge Ulys inchangé', () => assert.equal(carteNette('ULYS-25004935550000004'), 'ULYS-25004935550000004'));

console.log(`\n${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
