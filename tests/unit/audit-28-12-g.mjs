#!/usr/bin/env node
// Audit du 28/12, point 17 — taxe annuelle d'un véhicule SANS énergie : le montant est calculé, et TOUJOURS signalé comme estimé.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bloc = (n) => src.match(new RegExp('/\\*<' + n + '>\\*/([\\s\\S]*?)/\\*</' + n + '>\\*/'))[1];
const FP = { settings: { get: () => ({}) }, normImmat: (x) => String(x || ''), horsFlotte: (v) => v.statut === 'vendu' };
['tvs', 'aenperimetre', 'fiscalite'].forEach((n) => new Function('FP', bloc(n))(FP));

const V = (carburant, o = {}) => ({ categorie: 'Berline', co2: 120, carburant, dateMiseEnCirculation: '2022-03-01', ...o });
for (const c of ['', '  ', '—', '-', '?', null, undefined, 'Inconnu', 'inconnue', 'Non renseigné', 'non renseignée', 'À compléter', 'N/A']) assert.equal(FP.tvsMentionTexte(FP.tvsDetail(V(c))), 'estimé, énergie non renseignée', 'énergie « ' + c + ' »');
for (const c of ['Essence', 'Diesel', 'Électrique', 'Essence / Hybride', 'GPL', 'Hydrogène']) { const d = FP.tvsDetail(V(c)); assert.equal(FP.tvsMentionTexte(d), '', c); assert.equal(FP.tvsMention(d), '', c); }
// Le montant ne change pas : seule la mention s'ajoute.
assert.equal(FP.tvsDetail(V('')).totalAnnee, FP.tvsDetail(V('Essence')).totalAnnee);
// Pas de taxe due (moto, utilitaire) → rien à signaler.
assert.equal(FP.tvsMentionTexte(FP.tvsDetail(V('', { categorie: 'Moto' }))), ''); assert.equal(FP.tvsMentionTexte(FP.tvsDetail(V('', { categorie: 'Utilitaire' }))), '');
// Totaux : véhicules sortis de la flotte non comptés.
assert.equal(FP.tvsNoteFlotte([V(''), V('Essence'), V('', { statut: 'vendu' })]), '1 véhicule estimé (énergie non renseignée)');
assert.equal(FP.tvsNoteFlotte([V(''), V('—')]), '2 véhicules estimés (énergie non renseignée)'); assert.equal(FP.tvsNoteFlotte([V('Diesel')]), ''); assert.equal(FP.tvsNoteFlotte(null), '');
// Coût complet d'un véhicule : la précision suit.
assert.equal(FP.tco(V(''), { factures: [] }).taxesMention, 'estimé, énergie non renseignée'); assert.ok(FP.tco(V(''), { factures: [] }).manques.includes('énergie')); assert.equal(FP.tco(V('Essence'), { factures: [] }).taxesMention, '');
console.log('✅ taxe annuelle sans énergie : signalée partout');
