// Relecture du 31/12 — un conducteur connu par un seul mot, qui a rendu puis repris le véhicule, retrouve ses amendes… sans jamais ouvrir celles
// d'un autre. Noms inventés.
import assert from 'node:assert/strict';
import { affectationEnCours, amendeDouteuse } from '../../supabase/functions/_shared/edl-periode.mjs';
let ok = 0, ko = 0; const test = async (n, f) => { try { await f(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + e.message); } };
const P = (conducteur, debut, fin, cle) => ({ conducteur, debut, fin, extra: cle ? { conducteurKey: cle } : {} }), F = (prenom, nom) => ({ prenom, nom, name: (prenom + ' ' + nom).trim() });
const REPRIS = [P('Melchior', '2026-01-10', '2026-03-01'), P('Melchior', '2026-06-01', null)];
/** Base imitée : conducteurs = null → lecture en panne. */
const base = (conducteurs, chauffeur) => ({ from: (t) => { const r = t === 'conducteurs' ? { data: conducteurs, error: conducteurs ? null : { message: 'panne' } } : { data: { chauffeur }, error: null }, p = { select: () => p, eq: () => p, maybeSingle: () => p, then: (a, b) => Promise.resolve(r).then(a, b) }; return p; } });
const douteux = async (nom, rows, fiches, chauffeur = 'Melchior') => { const { pick, autres, fiches: f } = await affectationEnCours(base(fiches, chauffeur), rows, 'V1', 'SOC-B'); return amendeDouteuse(nom, { ...pick, autres, fiches: f }, rows); };

await test('une seule fiche peut porter ce nom : ses amendes sont montrées', async () => {
  assert.equal(await douteux('Melchior', REPRIS, [F('Melchior', 'TEST'), F('Isabeau', 'ESSAI')]), false);
  assert.equal(await douteux('Melchior', REPRIS, [F('Melchior', '')]), false, 'fiche au prénom seul');
});
for (const [cas, rows, fiches] of [
  ['deux fiches du même prénom', REPRIS, [F('Melchior', 'TEST'), F('Melchior', 'AUTRE')]],
  ['une autre personne porte ce mot comme nom de famille', REPRIS, [F('Melchior', 'TEST'), F('Isabeau', 'Melchior')]],
  ['aucune fiche', REPRIS, [F('Isabeau', 'ESSAI')]],
  ['fiches illisibles (panne)', REPRIS, null],
  ['liste des fiches peut-être coupée', REPRIS, [F('Melchior', 'TEST'), ...Array.from({ length: 999 }, (_, i) => F('Personne' + i, 'X'))]],
  ['clés de fiche différentes : deux personnes', [P('Melchior', '2026-01-10', '2026-03-01', 'k1'), P('Melchior', '2026-06-01', null, 'k2')], [F('Melchior', 'TEST')]],
  ['l\'ancien est inscrit avec son nom complet', [P('Melchior AUTRE', '2026-01-10', '2026-03-01'), P('Melchior', '2026-06-01', null)], [F('Melchior', 'TEST')]],
]) await test('toujours prudent : ' + cas, async () => assert.equal(await douteux('Melchior', rows, fiches), true));
await test('le nouveau conducteur ne voit pas l\'amende de l\'ancien, même s\'ils partagent le prénom', async () => {
  const rows = [P('Melchior AUTRE', '2026-01-10', '2026-03-01'), P('Melchior TEST', '2026-06-01', null)];
  assert.equal(await douteux('Melchior', rows, [F('Melchior', 'TEST')], 'Melchior TEST'), true);
});
console.log(ok + ' ok, ' + ko + ' ko'); process.exit(ko ? 1 : 0);
