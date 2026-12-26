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
t('copie du site à jour (sinon : node scripts/build-min.mjs)', () => { const s = readFileSync('supabase/functions/_shared/regles-mails.mjs', 'utf8').replace('export const R = {};', 'const R = {};').trim(); assert.ok(readFileSync('assets/js/regles-mails.js', 'utf8').includes(s)); });
console.log((process.exitCode ? '❌' : '✓') + ' regles-mails : ' + n + ' tests OK');
