// Règles « ne plus proposer » des mails à vérifier (supabase/functions/_shared/regles-mails.mjs), et copie du site à jour.
import { readFileSync } from 'node:fs'; import assert from 'node:assert';
import { R } from '../../supabase/functions/_shared/regles-mails.mjs';
let n = 0; const t = (nom, f) => { try { f(); n++; } catch (e) { console.error('❌ ' + nom + '\n   ' + e.message); process.exitCode = 1; } };
const PJ = [{ filename: 'facture.pdf', attachmentId: 'x' }], M = (objet, plus = {}) => ({ id: objet, from_email: 'Outil <noreply@outil-exemple.com>', objet, extrait: 'Une demande attend votre validation.', domaine: 'facture', pieces: [], ...plus });
const file = [M('Camille a besoin de votre validation pour une facture émise par LOUEUR UN'), M('Sacha a besoin de votre validation pour une facture émise par GARAGE DEUX'), M('Marie-Lou DUPONT a besoin de votre validation pour une facture émise par LOUEUR UN')];
t('objet type à partir de plusieurs mails', () => assert.equal(R.depuis(file[0], 'similaire', file).objet, '… a besoin de votre validation pour une facture émise par …'));
t('objet type à partir d\'un seul mail', () => assert.equal(R.objetType(file[0].objet, []), '… a besoin de votre validation pour une facture émise par …'));
t('nombres, dates et références sont variables ; le reste non', () => assert.equal(R.objetType('Rappel : réunion du 12/12/2026 à 14h', []), 'Rappel : réunion du … à …'));
for (const [src, liste] of [['appris sur plusieurs', file], ['appris sur un seul', [file[0]]]]) {
  const r = R.depuis(file[0], 'similaire', liste), ec = (m) => R.correspond(r, m);
  t(src + ' : les validations suivantes sont écartées', () => assert.ok(ec(M('Alex a besoin de votre validation pour une facture émise par ASSUREUR TROIS')) && ec(M('Alex a besoin de votre validation pour deux factures émises par X'))));
  t(src + ' : la vraie facture du même expéditeur reste proposée', () => { assert.ok(!ec(M('Alex a besoin de votre validation pour une facture émise par GARAGE', { pieces: PJ }))); assert.ok(!ec(M('Votre facture de décembre', { pieces: PJ, extrait: 'Votre facture.' }))); assert.ok(!ec(M('Votre facture de décembre', { extrait: 'Votre facture.' }))); });
  t(src + ' : un autre expéditeur n\'est pas concerné', () => assert.ok(!ec(M(file[1].objet, { from_email: 'noreply@outil-exemple.fr' }))));
  t(src + ' : une image de signature n\'est pas une pièce jointe', () => assert.ok(ec(M(file[1].objet, { pieces: [{ filename: 'image001.png', attachmentId: 's' }] }))));
  t(src + ' : règle désactivée = sans effet', () => assert.ok(!R.correspond({ ...r, actif: false }, file[1])));
}
const E = R.depuis(M('Nos offres pneus hiver'), 'expediteur');
t('règle d\'expéditeur : tout, sauf ce qui est important', () => { assert.ok(R.correspond(E, M('Autre chose', { pieces: PJ }))); for (const domaine of ['amende', 'sinistre', 'assurance', 'leasing', 'vehdoc', 'conddoc']) assert.ok(!R.correspond(E, M('x', { domaine })), domaine); assert.ok(!R.correspond(E, M('x', { domaine: 'inconnu', dossier_ref: { numeroAvis: '123' } }))); });
t('règle « similaire » née d\'une facture : n\'écarte jamais un sinistre au même objet', () => assert.ok(!R.correspond(R.depuis(file[0], 'similaire', file), M(file[1].objet, { domaine: 'sinistre' }))));
t('objet court ou vide : jamais une règle trop large', () => { const r = R.depuis(M('Facture', { extrait: '' }), 'similaire'); assert.ok(R.correspond(r, M('Facture', { extrait: '' }))); assert.ok(!R.correspond(r, M('Facture de réparation du véhicule de direction', { extrait: '' }))); assert.ok(!R.correspond(R.depuis(M('', { extrait: '' }), 'similaire'), M('n\'importe quoi', { extrait: '' }))); assert.ok(!R.correspond(R.depuis(M('12345', { extrait: '' }), 'similaire'), M('n\'importe quoi', { extrait: '' }))); });
// Relecture du 26/12/2026 (2).
const P = (filename, plus = {}) => [{ filename, attachmentId: 'x', ...plus }], EX = R.depuis(M('Info'), 'expediteur');
t('document officiel reconnu à son nom, même avec des « _ », même mal classé', () => { for (const n of ['constat_amiable_signe.pdf', 'contrat_assurance.pdf', 'attestation_assurance_2027.pdf', 'permis_conduire.pdf', 'avis_paiement_fps_123.pdf', 'carte_grise_ZZ-101-AA.pdf', 'proces-verbal_controle.pdf', 'PV_CT.pdf']) assert.ok(!R.correspond(EX, M('Véhicule ZZ-101-AA', { domaine: 'inconnu', pieces: P(n) })), n); assert.ok(R.correspond(EX, M('Facture', { pieces: P('facture_12.pdf') }))); });
t('« Votre … est … » n\'est jamais une règle', () => {
  const L = ['Votre facture de location est disponible', 'Votre véhicule est immobilisé : freins hors service', 'Votre dossier est incomplet, réponse attendue sous 48 h', 'Votre commande est en route'].map((o) => M(o, { extrait: '' })), r = R.depuis(L[0], 'similaire', L);
  assert.equal(r.objet, 'Votre facture de location est disponible'); L.slice(1).forEach((m) => assert.ok(!R.correspond(r, m), m.objet)); assert.ok(R.correspond(r, L[0]));
  assert.ok(R.pauvre('Votre … est …') && R.pauvre('Votre véhicule …') && R.pauvre('CT') && R.pauvre('…') && R.pauvre('') && !R.pauvre('Newsletter') && !R.pauvre('… a besoin de votre validation pour une facture de …'));
  assert.ok(!R.correspond(R.depuis(M('Votre véhicule ZZ-101-AA', { extrait: '' }), 'similaire'), M('Votre véhicule ZZ-102-AA ne doit plus rouler : freins hors service', { extrait: '' })));
});
t('« … » remplace un nom, pas une phrase', () => { const r = R.depuis(file[0], 'similaire', file); assert.ok(!R.correspond(r, M('Alex a besoin de votre validation pour une facture émise par GARAGE UN mais le véhicule est immobilisé sur la route depuis hier soir avec deux passagers à bord'))); });
t('amende, sinistre, document : jamais de règle « similaires » ; publicité sans pièce d\'un loueur : possible', () => {
  const A = (n) => M('Avis de contravention n° ' + n, { domaine: 'amende', extrait: '', pieces: P('avis.pdf') }), r = R.depuis(A(111), 'similaire'); assert.ok(R.seulement(A(111))); assert.ok(!R.correspond(r, A(222)));
  const L = (o, p) => M(o, { domaine: 'leasing', extrait: '', pieces: p || [] }), l = R.depuis(L('Nos offres de leasing de décembre'), 'similaire'); assert.ok(!R.seulement(L('x'))); assert.ok(R.correspond(l, L('Nos offres de leasing de janvier'))); assert.ok(!R.correspond(l, L('Nos offres de leasing de janvier', P('contrat.pdf'))));
});
t('« Newsletter n°12 » d\'un loueur : la suivante est écartée, pas une facture', () => { const N = (o, plus) => M(o, { domaine: 'leasing', extrait: '', ...plus }), r = R.depuis(N('Newsletter n°12'), 'similaire'); assert.ok(R.correspond(r, N('Newsletter n°13'))); assert.ok(R.correspond(R.depuis(N('Newsletter Décembre 2026'), 'similaire'), N('Newsletter Janvier 2027'))); assert.ok(!R.correspond(r, N('Facture n°13'))); assert.ok(!R.correspond(r, N('Newsletter n°13', { pieces: P('contrat.pdf') }))); });
t('photo lourde collée dans le mail = une pièce ; petit logo = non', () => { assert.ok(R.aPiece(M('x', { pieces: P('image001.jpg', { size: 900000 }) }))); assert.ok(!R.aPiece(M('x', { pieces: P('image001.jpg', { size: 8000 }) }))); });
t('copie du site à jour (sinon : node scripts/build-min.mjs)', () => { const s = readFileSync('supabase/functions/_shared/regles-mails.mjs', 'utf8').replace('export const R = {};', 'const R = {};').trim(); assert.ok(readFileSync('assets/js/regles-mails.js', 'utf8').includes(s)); });
console.log((process.exitCode ? '❌' : '✓') + ' regles-mails : ' + n + ' tests OK');
