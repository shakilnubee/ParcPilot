#!/usr/bin/env node
/* Restauration d'une version des réglages (FP.restaurerReglages → FP._fusion.gapFill) : la version restaurée
 * COMPLÈTE l'actuelle — ses valeurs reviennent, mais rien de plus récent n'est supprimé (comme l'annonce la
 * confirmation). node tests/unit/restauration-complete.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<fusion-reglages>\*\/([\s\S]*?)\/\*<\/fusion-reglages>\*\//);
assert.ok(m, 'bloc <fusion-reglages> introuvable');
const FP = {}; new Function('FP', m[1])(FP);
assert.ok(/FP\._fusion\.gapFill\(data, avant\)/.test(src.slice(src.indexOf('FP.restaurerReglages = (data)'))), 'restaurerReglages doit compléter via gapFill');
const g = FP._fusion.gapFill;

let ok = 0, ko = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✅ ' + n); } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };
const restauree = { profil: { nom: 'Ancien' }, kmMajDates: { 'AB-123-CD': '2026-01-01' } };
const actuelle  = { profil: { nom: 'Nouveau', tel: '01' }, kmMajDates: { 'AB-123-CD': '2026-06-01', 'EF-456-GH': '2026-06-02' }, vehMasse: { 'V-1': 1200 } };
const r = g(restauree, actuelle);

t('la valeur restaurée revient', () => assert.equal(r.profil.nom, 'Ancien'));
t('un champ ajouté depuis est conservé', () => assert.equal(r.profil.tel, '01'));
t('une entrée ajoutée depuis est conservée', () => assert.equal(r.kmMajDates['EF-456-GH'], '2026-06-02'));
t('une clé entière ajoutée depuis est conservée', () => assert.deepEqual(r.vehMasse, { 'V-1': 1200 }));

console.log(`\n${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
