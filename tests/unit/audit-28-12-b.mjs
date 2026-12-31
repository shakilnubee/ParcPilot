#!/usr/bin/env node
/* Notes de frais : rangées d'après leur catégorie (carburant et péage avec le carburant, le reste en autres frais),
 * et jamais confondues avec un relevé de carte. Fonctions relues dans assets/js/app.js. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const s = app.indexOf('FP.estUlys = (f) =>'), e = app.indexOf('// ⚠️ HELPER CANONIQUE — parse un montant', s);
const P = [{ id: 'total', nom: 'TotalEnergies' }, { id: 'ulys', nom: 'Ulys' }, { id: 'p_dkv', nom: 'DKV' }];
const FP = { activeSociete: () => 'PXP', prestataireParFournisseur: (f) => P.find((p) => String(f || '').toLowerCase().includes(p.nom.toLowerCase())) || null };
new Function('FP', app.slice(s, e))(FP);
const note = (categorie, o) => ({ type: 'note-frais', source: 'note-frais', fournisseur: 'Note de frais', categorie, ...o });
let ko = 0; const t = (n, f) => { try { f(); console.log('  ✅ ' + n); } catch (x) { ko++; console.log('  ❌ ' + n + '\n     ' + x.message); } };

t('les 6 catégories du formulaire : carburant et péage seulement', () => assert.deepEqual(['carburant', 'peage', 'lavage', 'parking', 'repas', 'autre'].filter((c) => FP.estCarburantPeage(note(c))), ['carburant', 'peage']));
t('la catégorie prime sur l\'enseigne', () => { assert.equal(FP.estCarburantPeage(note('repas', { fournisseur: 'TotalEnergies' })), false); assert.equal(FP.estCarburantPeage(note('parking', { fournisseur: 'Ulys' })), false); });
t('une note n\'est jamais un relevé de carte ou de badge', () => { for (const f of [note('carburant', { fournisseur: 'TotalEnergies' }), note('peage', { fournisseur: 'Ulys' })]) assert.deepEqual([FP.estTotalFleet(f), FP.estUlys(f), FP.estCarburantPeage(f)], [false, false, true]); });
t('un vrai relevé garde son classement', () => { assert.equal(FP.estTotalFleet({ type: 'carburant', fournisseur: 'TotalEnergies' }), true); assert.equal(FP.estUlys({ type: 'peage', fournisseur: 'Ulys' }), true); assert.equal(FP.typeDepense({ type: 'Entretien' }), 'entretien'); });
t('note sans catégorie : lue dans l\'objet, sinon autre', () => { assert.equal(FP.typeDepense(note(null, { description: 'Plein essence' })), 'carburant'); assert.equal(FP.typeDepense(note(null, { fournisseur: 'TotalEnergies' })), 'carburant'); assert.equal(FP.typeDepense(note(null)), 'autre'); });
t('ancienne note (seule la source le dit) ; note reclassée en entretien', () => { assert.equal(FP.estCarburantPeage({ type: 'autre', source: 'note-frais', categorie: 'carburant' }), true); assert.equal(FP.typeDepense({ type: 'entretien', source: 'note-frais', categorie: 'autre' }), 'entretien'); });
t('texte : la dépense prime sur l\'enseigne', () => assert.deepEqual(['Gazole', 'Péage', 'TotalEnergies, lavage', 'Parking VINCI', 'Restaurant', 'TotalEnergies A6', 'Fournitures', ''].map(FP.categorieNoteFrais), ['carburant', 'peage', 'lavage', 'parking', 'repas', 'carburant', 'autre', '']));
if (ko) process.exit(1);
