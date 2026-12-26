// « Retirer » un mail (demande du 24/12/2026) : ce mail, les mails similaires, ou l'expéditeur. Les règles vivent en base, par société ;
// une vraie facture du même expéditeur arrive toujours ; un mail écarté garde son motif et se restaure ; rien n'est supprimé dans Gmail.
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const S = 'SOC-A', EXP = 'Outil Exemple <notifications@outil-exemple.com>';
const M = (id, objet, plus = {}) => ({ id: 'AV-' + id, message_id: id, societe: S, from_email: EXP, objet, extrait: 'Une facture attend votre validation.', domaine: 'facture', action: 'facture_saisir', dossier_ref: {}, statut: 'a_verifier', cree_le: '2026-12-20T08:00:00.000Z', recu_le: '2026-12-20T08:00:00.000Z', payload: {}, pieces: [], ...plus });
const V1 = M('v1', 'Alex a besoin de votre validation pour une facture de GARAGE UN'), V2 = M('v2', 'Camille a besoin de votre validation pour une facture de LOUEUR DEUX'), V3 = M('v3', 'Alex a besoin de votre validation pour une facture de PNEUS TROIS');
const VRAIE = M('f1', 'Votre facture de décembre', { extrait: 'Ci-joint la facture.', pieces: [{ filename: 'facture.pdf', attachmentId: 'x', kind: 'pdf', analysable: true, mimeType: 'application/pdf' }] });
const AMENDE = M('a1', 'Avis de contravention', { domaine: 'amende', extrait: '' }), AUTRE = M('z1', 'Relevé de mission', { from_email: 'paul@exemple.fr', extrait: '' });
async function ouvrir(context, page, mails, o = {}) {
  page.on('pageerror', (e) => { throw e; });
  const base = o.base || await installerFausseBase(context, { profil: compte(o.soc || S), tables: { vehicules: [], app_settings: [{ id: S, data: { societe: { nom: S } } }, { id: 'SOC-B', data: { societe: { nom: 'SOC-B' } } }], gmail_a_verifier: mails, gmail_regles: [], ...o.tables } });
  await page.goto('/pages/notifications.html?tab=averifier' + (mails[0] ? '&mail=' + mails[0].id : '')); await page.waitForFunction(() => window.FP && FP.baseLue && FP.baseLue(), null, { timeout: 15000 }); await expect(page.locator('#gav-ecartes')).toBeVisible({ timeout: 15000 }); return base;
}
const calme = (page) => page.waitForFunction(() => !FP.persist.pendingCount(), null, { timeout: 8000 }), statuts = (base) => Object.fromEntries(base.table('gmail_a_verifier').map((m) => [m.message_id, m.statut]));
const retirer = async (page) => { await page.locator('.gav-retirer').first().click(); await expect(page.locator('.gec')).toBeVisible(); }, choix = (page, v) => page.locator('.gec [value="' + v + '"]');

test('« uniquement ce mail » : aucune règle, les autres restent', async ({ page, context }) => {
  const base = await ouvrir(context, page, [V1, V2]); await retirer(page); await expect(choix(page, 'seul')).toBeChecked(); await expect(page.locator('.gec-ok')).toHaveText('Retirer');
  await page.locator('.gec-ok').click(); await expect(page.locator('.gec')).toHaveCount(0); await calme(page); expect(statuts(base)).toEqual({ v1: 'retire', v2: 'a_verifier' }); expect(base.table('gmail_regles')).toHaveLength(0);
});
test('« mails similaires » : règle créée, les semblables partent, la vraie facture et l\'amende restent', async ({ page, context }) => {
  const base = await ouvrir(context, page, [V1, V2, V3, VRAIE, AMENDE, AUTRE]); await retirer(page); await choix(page, 'similaire').check();
  await expect(page.locator('.gec-opt.on .gec-regle')).toContainText('dont l’objet ressemble à « … a besoin de votre validation pour une facture de … », sans pièce jointe'); await expect(page.locator('.gec-opt.on .ok')).toContainText('Une vraie facture de cet expéditeur, avec sa pièce jointe, arrivera toujours');
  await page.locator('.gec-opt.on .gec-voir').click(); await expect(page.locator('.gec-opt.on .gec-liste li')).toHaveCount(2); await expect(page.locator('.gec-ok')).toHaveText('Retirer 3 mails');
  await page.locator('.gec-ok').click(); await expect(page.locator('.gec')).toHaveCount(0); await calme(page); expect(statuts(base)).toEqual({ v1: 'retire', v2: 'retire', v3: 'retire', f1: 'a_verifier', a1: 'a_verifier', z1: 'a_verifier' });
  const r = base.table('gmail_regles'); expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ societe: S, type: 'similaire', expediteur: 'notifications@outil-exemple.com', pieces: 'sans', actif: true });
});
test('« cet expéditeur » : tout part sauf l\'amende ; décocher « aussi » ne touche pas aux autres', async ({ page, context }) => {
  const base = await ouvrir(context, page, [V1, VRAIE, AMENDE, AUTRE]); await retirer(page); await choix(page, 'expediteur').check(); await expect(page.locator('.gec-ok')).toHaveText('Retirer 2 mails');
  await page.locator('.gec-opt.on .gec-aussi').uncheck(); await expect(page.locator('.gec-ok')).toHaveText('Retirer'); await page.locator('.gec-ok').click(); await expect(page.locator('.gec')).toHaveCount(0); await calme(page);
  expect(statuts(base)).toEqual({ v1: 'retire', f1: 'a_verifier', a1: 'a_verifier', z1: 'a_verifier' }); expect(base.table('gmail_regles')[0]).toMatchObject({ type: 'expediteur', objet: '' });
});
test('expéditeur dont une facture a déjà été enregistrée : prévenu avant de l\'écarter', async ({ page, context }) => {
  await ouvrir(context, page, [V1, { ...VRAIE, statut: 'applique' }]); await retirer(page); await expect(page.locator('.gec-opt', { has: page.locator('[value="expediteur"]') })).toContainText('Attention : 1 mail de cet expéditeur t’a déjà servi');
});
test('écran « Mails écartés » : pause, modification, suppression, restauration', async ({ page, context }) => {
  const R = { id: 'RG-1', societe: S, nom: 'Demandes de validation', type: 'similaire', expediteur: 'notifications@outil-exemple.com', objet: '… a besoin de votre validation pour une facture de …', pieces: 'sans', notification: 'validation', domaine: 'facture', actif: true, cree_le: '2026-12-24T10:00:00.000Z' };
  const E1 = { ...V2, statut: 'ecarte', motif_blocage: 'Règle « Demandes de validation »', payload: { regleId: 'RG-1' } };
  const base = await ouvrir(context, page, [AUTRE, E1], { tables: { gmail_regles: [R] } }); await expect(page.locator('.gav-row, .gav-item, [data-av]').filter({ hasText: 'LOUEUR DEUX' })).toHaveCount(0);
  await page.locator('#gav-ecartes').click(); await expect(page.locator('.gec-page')).toContainText('Demandes de validation'); await expect(page.locator('.gec-lig.mail')).toContainText('Règle « Demandes de validation »'); await expect(page.locator('.gec-inter')).toContainText('1 mail');
  await page.locator('.gec-inter i').click(); await expect(page.locator('.gec-inter')).toContainText('En pause'); await calme(page); expect(base.table('gmail_regles')[0].actif).toBe(false);
  await page.locator('.gec-modifier').click(); await page.locator('.gec-obj').fill('a'); await expect(page.locator('.gec .gec-ok')).toBeDisabled(); await page.locator('.gec-obj').fill('… a besoin de votre validation …'); await page.locator('.gec-nom').fill('Validations'); await expect(page.locator('.gec-essai')).toContainText('1 mail');
  await page.locator('.gec .gec-ok').click(); await expect(page.locator('.gec-page')).toContainText('Validations'); await calme(page); expect(base.table('gmail_regles')[0]).toMatchObject({ nom: 'Validations', objet: '… a besoin de votre validation …' });
  await page.locator('.gec-restaurer').click(); await expect(page.locator('.gec-lig.mail')).toHaveCount(0); expect(base.table('gmail_a_verifier').find((m) => m.message_id === 'v2')).toMatchObject({ statut: 'a_verifier', payload: { restaure: true } });
  await page.locator('.gec-suppr').click(); await page.getByRole('button', { name: 'Supprimer', exact: true }).last().click(); await expect(page.locator('.gec-page')).toContainText('Aucune règle'); await calme(page); expect(base.table('gmail_regles')).toHaveLength(0);
  await page.locator('.gec-retour').click(); await expect(page.locator('#gav-ecartes')).toBeVisible(); await expect(page.getByText('LOUEUR DEUX').first()).toBeVisible();
});
test('une autre société ne voit ni les règles ni les mails écartés', async ({ page, context }) => {
  await ouvrir(context, page, [{ ...AUTRE, id: 'AV-b', message_id: 'b', societe: 'SOC-B' }, { ...V2, statut: 'ecarte', motif_blocage: 'Règle « X »' }], { soc: 'SOC-B', tables: { gmail_regles: [{ id: 'RG-1', societe: S, nom: 'Règle de A', type: 'expediteur', expediteur: 'notifications@outil-exemple.com', objet: '', pieces: 'toutes', actif: true }] } });
  await page.locator('#gav-ecartes').click(); await expect(page.locator('.gec-page')).toContainText('Aucune règle'); await expect(page.locator('.gec-page')).toContainText('Aucun mail écarté'); await expect(page.locator('.gec-page')).not.toContainText('Règle de A');
});
test('base pas encore mise à jour : « ce mail seulement » fonctionne, les deux autres choix sont expliqués', async ({ page, context }) => {
  const base = await ouvrir(context, page, [V1, V2], { tables: { gmail_regles: null } }); await retirer(page); await expect(choix(page, 'similaire')).toBeDisabled(); await expect(choix(page, 'expediteur')).toBeDisabled(); await expect(page.locator('.gec')).toContainText('Disponible dès que la base de données sera mise à jour');
  await page.locator('.gec-ok').click(); await expect(page.locator('.gec')).toHaveCount(0); expect(statuts(base)).toEqual({ v1: 'retire', v2: 'a_verifier' });
});

// ---- Deuxième relecture du 26/12/2026 ----
test('double-clic : une seule fenêtre ; un mail retiré se restaure toujours, et ne repart pas avec les similaires', async ({ page, context }) => {
  const base = await ouvrir(context, page, [V1, V2]); await page.locator('.gav-retirer').first().dblclick(); await expect(page.locator('.gec')).toHaveCount(1); await page.locator('.gec-ok').click(); await expect(page.locator('.gec')).toHaveCount(0); expect(base.table('gmail_a_verifier').find((m) => m.message_id === 'v1').payload.statutAvant).toBe('a_verifier');
  await page.evaluate(async () => { const it = FP_AVERIFIER._items.find((m) => m.message_id === 'v1'); it.payload.statutAvant = 'retire'; await FP_AVERIFIER.restaurer(document.querySelector('#gav-ecartes').closest('[id]:not(#gav-ecartes)'), it); });
  await expect.poll(() => { const m = base.table('gmail_a_verifier').find((x) => x.message_id === 'v1'); return [m.statut, m.payload.restaure]; }).toEqual(['a_verifier', true]);
});
test('règle refusée par la base : aucun mail retiré, et le nouvel essai ne ment pas', async ({ page, context }) => {
  const base = await ouvrir(context, page, [V1, V2]); await page.evaluate(() => { const f = FP.db.insert; FP.db.insert = async (t, ...a) => (t === 'gmail_regles' ? { error: { code: '42501', message: 'row-level security' } } : f.call(FP.db, t, ...a)); });
  for (let n = 0; n < 2; n++) { await page.locator('.gav-retirer').first().click(); await choix(page, 'similaire').check(); await page.locator('.gec-ok').click(); await expect(page.locator('.gec')).toHaveCount(0); }
  expect(statuts(base)).toEqual({ v1: 'a_verifier', v2: 'a_verifier' }); expect(base.table('gmail_regles')).toHaveLength(0); await page.locator('#gav-ecartes').click(); await expect(page.locator('.gec-page')).toContainText('Aucune règle');
});
test('amende : ne se retire qu\'à l\'unité', async ({ page, context }) => {
  await ouvrir(context, page, [AMENDE, V1]); await retirer(page); await expect(choix(page, 'similaire')).toBeDisabled(); await expect(page.locator('.gec')).toContainText('se retirent un par un');
});
test('mail restauré : son vrai motif revient', async ({ page, context }) => {
  const base = await ouvrir(context, page, [AUTRE, { ...V2, statut: 'ecarte', motif_blocage: 'Règle « X »', payload: { regleId: 'RG-1', motifAvant: 'Facture reçue, véhicule à préciser' } }]); await page.locator('#gav-ecartes').click(); await page.locator('.gec-restaurer').click(); await expect(page.locator('.gec-lig.mail')).toHaveCount(0);
  expect(base.table('gmail_a_verifier').find((m) => m.message_id === 'v2')).toMatchObject({ statut: 'a_verifier', motif_blocage: 'Facture reçue, véhicule à préciser' });
});
