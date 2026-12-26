#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — RATTACHEMENT UNIVERSEL conso → conducteur (FP.consoResolve, app.js)
// ----------------------------------------------------------------------------
//  La CARTE/le BADGE fait foi (« Cartes & badges ») : le tableau affiche le NOM DE LA FICHE PP,
//  le nom du relevé (« DEPOT ») n'est gardé qu'en info. Universel : Total, DKV, Ulys, Sanef…
//  Bloc extrait tel quel (<consoresolve>).  Usage : node tests/unit/conso-resolve.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<consoresolve>\*\/([\s\S]*?)\/\*<\/consoresolve>\*\//);
if (!m) { console.error('❌ Bloc <consoresolve> introuvable dans app.js'); process.exit(1); }

// Fiches connues (clé → nom officiel) et registre « Cartes & badges » (map prestataire → {cléFiche: n° carte}).
const FICHES = { nolwenn: 'Nolwenn CHEN', joris: 'Joris CLERVAL' };
const REGISTRE = {
  condCarteTotal: { nolwenn: '9574', joris: '9571' },
  condNum_p_dkv: { nolwenn: '704310.0100000043' },
};
function makeFP() {
  const FP = {};
  FP.normCarte = (s) => (s == null ? '' : String(s)).toUpperCase().replace(/[^A-Z0-9]/g, '');
  // _condParNumero(numKey, carte) : cherche la carte dans la map du prestataire → {key} de la fiche.
  FP._condParNumero = (numKey, lu) => {
    const nc = FP.normCarte(lu); if (!nc) return null;
    const map = REGISTRE[numKey] || {};
    for (const k in map) if (FP.normCarte(map[k]) === nc) return { key: k };
    return null;
  };
  // condKeyDeConso : résolution UNIVERSELLE par carte (tous registres) → clé de fiche, sinon nom normalisé.
  FP.condKeyDeConso = (t) => {
    const carte = t && (t.carte || t.badge);
    if (carte) { for (const nk in REGISTRE) { const c = FP._condParNumero(nk, carte); if (c) return c.key; } }
    const nm = String((t && t.conducteur) || '').trim();
    return nm ? nm.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/)[0] : null;
  };
  FP.conducteurNomUnifie = (raw, key) => FICHES[key] || raw || key || '';
  FP.condGroupKey = (nom, key) => key ? ('g:' + key) : ('n:' + String(nom || '').toLowerCase().replace(/[^a-z0-9]/g, ''));
  FP.consoCondId = (t, numKey) => {
    const c = t && (t.carte || t.badge); if (c && FP.normCarte(c)) return 'c:' + FP.normCarte(c);
    const nm = String((t && t.conducteur) || '').trim(); return nm ? ('lbl:' + nm.toLowerCase().replace(/[^a-z0-9]/g, '')) : null;
  };
  new Function('FP', m[1])(FP);
  return FP;
}

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };
console.log('\nRattachement universel conso (carte = source de vérité)');

test('DKV : carte enregistrée + relevé « DEPOT » → affiche « Nolwenn CHEN »', () => {
  const FP = makeFP();
  const r = FP.consoResolve({ carte: '704310.0100000043', conducteur: 'DEPOT' }, 'condNum_p_dkv');
  assert.equal(r.fiche, true);
  assert.equal(r.nom, 'Nolwenn CHEN');      // nom de la FICHE, pas « DEPOT »
  assert.equal(r.nomReleve, 'DEPOT');         // nom du relevé conservé en info
  assert.equal(r.key, 'g:nolwenn');
});

test('Total : carte 9574 + « DEPOT » → « Nolwenn CHEN » (même fiche, autre prestataire)', () => {
  const FP = makeFP();
  const r = FP.consoResolve({ carte: '9574', conducteur: 'DEPOT' }, 'condCarteTotal');
  assert.equal(r.nom, 'Nolwenn CHEN'); assert.equal(r.key, 'g:nolwenn');
});

test('universel : carte DKV lue dans le panneau Total (cross) → résolue via tous les registres', () => {
  const FP = makeFP();
  // numKey = Total, mais la carte est la carte DKV de Nolwenn → condKeyDeConso la retrouve.
  const r = FP.consoResolve({ carte: '704310.0100000043', conducteur: 'DEPOT' }, 'condCarteTotal');
  assert.equal(r.fiche, true); assert.equal(r.nom, 'Nolwenn CHEN');
});

test('carte NON enregistrée + nom inconnu → pas de fiche, nom du relevé gardé, regroupé par carte', () => {
  const FP = makeFP();
  const r = FP.consoResolve({ carte: '0000', conducteur: 'INCONNU' }, 'condNum_p_dkv');
  assert.equal(r.fiche, false); assert.equal(r.nom, 'INCONNU'); assert.equal(r.key, 'c:0000');
});

test('deux cartes différentes d\'une même fiche → MÊME clé (une personne = une ligne)', () => {
  const FP = makeFP();
  const a = FP.consoResolve({ carte: '9574', conducteur: 'DEPOT' }, 'condCarteTotal');       // Total
  const b = FP.consoResolve({ carte: '704310.0100000043', conducteur: 'Nolwenn' }, 'condNum_p_dkv'); // DKV
  assert.equal(a.key, b.key);                // les deux → g:nolwenn
});

test('fiche distincte (Joris) non mélangée avec Nolwenn', () => {
  const FP = makeFP();
  const a = FP.consoResolve({ carte: '9574', conducteur: 'x' }, 'condCarteTotal');
  const b = FP.consoResolve({ carte: '9571', conducteur: 'y' }, 'condCarteTotal');
  assert.notEqual(a.key, b.key); assert.equal(b.nom, 'Joris CLERVAL');
});

test('entrées vides → pas de crash', () => {
  const FP = makeFP();
  const r = FP.consoResolve(null, 'condNum_p_dkv');
  assert.equal(r.fiche, false);
});

console.log('\n' + (ko === 0 ? '✅ TOUS LES TESTS PASSENT (' + ok + ')' : '❌ ' + ko + ' échec(s) sur ' + (ok + ko)));
process.exit(ko === 0 ? 0 : 1);
