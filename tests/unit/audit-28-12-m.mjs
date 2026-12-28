#!/usr/bin/env node
/* Relecture du 28/12, point 10 : une note de frais rangée depuis un mail avec la catégorie « autre » mise d'office est relue dans son objet et
 * son enseigne ; une note saisie à la main garde le choix de la personne. Fonctions relues dans assets/js/app.js ; données inventées. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const s = app.indexOf('FP.estUlys = (f) =>'), e = app.indexOf('// ⚠️ HELPER CANONIQUE — parse un montant', s);
const P = [{ id: 'total', nom: 'TotalEnergies', type: 'carburant' }, { id: 'p_x', nom: 'Carte Exemple', type: 'carburant' }, { id: 'p_y', nom: 'Badge Exemple', type: 'peage' }];
const FP = { activeSociete: () => 'SOC-A', prestataireParFournisseur: (f) => P.find((p) => String(f || '').toLowerCase().includes(p.nom.toLowerCase())) || null };
new Function('FP', app.slice(s, e))(FP);
const mail = (fournisseur, description, o) => ({ type: 'note-frais', source: 'note-frais', categorie: 'autre', mailPiece: 'm1:a1', fournisseur, description, ...o });
let ko = 0; const t = (n, f) => { try { f(); console.log('  ✅ ' + n); } catch (x) { ko++; console.log('  ❌ ' + n + '\n     ' + x.message); } };

t('venue d\'un mail, « autre » mis d\'office : relue dans l\'enseigne ou l\'objet', () => assert.deepEqual(
  [['TotalEnergies', ''], ['Total Access Exemple', 'Achat'], ['Carte Exemple', ''], ['Badge Exemple', ''], ['Sanef', ''], ['Station', 'Plein gazole'], ['TotalEnergies', 'Lavage'], ['Resto', 'Déjeuner'], ['Papeterie', 'Classeurs'], [null, null]].map((x) => FP.typeDepense(mail(...x))),
  ['carburant', 'carburant', 'carburant', 'peage', 'peage', 'carburant', 'lavage', 'repas', 'autre', 'autre']));
t('même enseigne, choisie « autre » à la main : reste « autre »', () => { for (const m of [null, '', undefined]) assert.equal(FP.typeDepense(mail('TotalEnergies', 'Plein', { mailPiece: m })), 'autre'); });
t('venue d\'un mail avec une vraie catégorie, ou reclassée ensuite : inchangée', () => { assert.equal(FP.typeDepense(mail('TotalEnergies', '', { categorie: 'repas' })), 'repas'); assert.equal(FP.typeDepense(mail('TotalEnergies', '', { type: 'entretien' })), 'entretien'); });
t('jamais un relevé de carte ou de badge (pas de double compte), et la note n\'est pas modifiée', () => { const f = Object.freeze(mail('TotalEnergies', '')); assert.deepEqual([FP.estCarburantPeage(f), FP.estReleveCarburantPeage(f), FP.estTotalFleet(f), FP.estUlys(f)], [true, false, false, false]); });
if (ko) process.exit(1);
