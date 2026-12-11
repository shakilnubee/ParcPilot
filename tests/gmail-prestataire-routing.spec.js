// « Vérifier la facture » (À vérifier) doit router une facture PRESTATAIRE (Ulys/DKV/Total/configuré) vers le
// parcours de rattachement (ouvrir / joindre le PDF à la facture déjà enregistrée), et NON vers le formulaire
// générique. Teste le vrai assets/js/gmail-a-verifier.js.
import { test, expect } from '@playwright/test';
import path from 'path';

async function load(page, factures) {
  await page.setContent('<!doctype html><html><head></head><body><div id="host"></div></body></html>');
  await page.evaluate((facs) => {
    const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const mkThen = (data) => ({ eq: function () { return mkThen(data); }, then: function (cb) { return Promise.resolve(cb({ data: data, error: null })); } });
    window.FP = {
      esc: esc, euro: (x) => (x == null ? '—' : x + ' €'), immatEq: (a, b) => a === b,
      activeSociete: () => 'PXP',
      prestatairesActifs: () => [{ id: 'total', nom: 'TotalEnergies' }, { id: 'ulys', nom: 'Ulys' }, { id: 'p_dkv', nom: 'DKV' }],
      supabase: { from: () => ({ select: () => mkThen(facs) }) }
    };
    window.FP_DATA = { factures: [] };
  }, factures || []);
  await page.addScriptTag({ path: path.resolve('assets/js/gmail-a-verifier.js') });
}

test('prestataireDeFacture reconnaît Ulys (objet « ULYS » + PDF MK…) et ignore un garage', async ({ page }) => {
  await load(page, []);
  const ulys = await page.evaluate(() => window.FP_AVERIFIER.prestataireDeFacture({
    objet: 'ULYS', from_email: 'noreply@ulys.com', dossier_ref: { fournisseur: 'Ulys' },
    pieces: [{ filename: 'MK02654543_633443376.pdf', attachmentId: 'a1' }]
  }));
  expect(ulys && ulys.nom).toBe('Ulys');
  // alias émetteur : un PDF « ASF » (émetteur autoroute) → destination Ulys
  const asf = await page.evaluate(() => window.FP_AVERIFIER.prestataireDeFacture({ objet: 'Facture', pieces: [{ filename: 'facture_ASF_2026.pdf', attachmentId: 'a' }] }));
  expect(asf && asf.nom).toBe('Ulys');
  // garage ordinaire → null (formulaire générique)
  const garage = await page.evaluate(() => window.FP_AVERIFIER.prestataireDeFacture({ objet: 'Facture réparation', from_email: 'contact@garage-martin.fr', pieces: [{ filename: 'F-2026-500.pdf', attachmentId: 'a' }] }));
  expect(garage).toBeNull();
});

test('facturesMatch retrouve la facture Ulys MK02654543 par le n° du nom de fichier (même avec PDF)', async ({ page }) => {
  await load(page, [{ id: 'U1', numero_facture: 'MK02654543', fournisseur: 'Ulys', montant_ttc: 2182, file_id: 'x', file_name: 'autre.pdf', date: '2026-11-30', type: 'ulys' }]);
  const m = await page.evaluate(() => window.FP_AVERIFIER.facturesMatch({
    societe: 'PXP', objet: 'ULYS', from_email: 'noreply@ulys.com', dossier_ref: { fournisseur: 'Ulys' },
    pieces: [{ filename: 'MK02654543_633443376.pdf', attachmentId: 'a1' }]
  }));
  expect(Array.isArray(m)).toBe(true);
  expect(m.length).toBe(1);
  expect(m[0].numero_facture).toBe('MK02654543');
});

test('verbeAction affiche « Vérifier dans Ulys » pour une facture Ulys', async ({ page }) => {
  await load(page, []);
  const lbl = await page.evaluate(() => window.FP_AVERIFIER.actionBtnLabel({ action: 'facture_saisir', objet: 'ULYS', dossier_ref: { fournisseur: 'Ulys' }, pieces: [{ filename: 'MK02654543_633443376.pdf' }] }));
  expect(lbl).toContain('Vérifier dans Ulys');
});

test('verifierFacturePrestataire → handoff Contrôle (sessionStorage fp_gmailpresta + pid)', async ({ page }) => {
  await page.goto('http://127.0.0.1:8899/');   // origine http → sessionStorage autorisé
  await page.evaluate(() => {
    const esc = (x) => String(x == null ? '' : x);
    window.FP = { esc, activeSociete: () => 'PXP', notifyError() {}, toast() {},
      prestatairesActifs: () => [{ id: 'ulys', nom: 'Ulys' }] };
    document.body.innerHTML = '<div id="host"></div>';
  });
  await page.addScriptTag({ path: path.resolve('assets/js/gmail-a-verifier.js') });
  const res = await page.evaluate(() => {
    window.FP_AVERIFIER.societeDe = () => 'PXP';
    try { Object.defineProperty(window.location, 'assign', { configurable: true, value: function () {} }); } catch (e) {}
    const it = { id: 'AV9', message_id: 'm9', societe: 'PXP', pieces: [{ filename: 'MK02654543_633443376.pdf', attachmentId: 'a1' }] };
    window.FP_AVERIFIER.verifierFacturePrestataire(null, it, { id: 'ulys', nom: 'Ulys' });
    return { ss: sessionStorage.getItem('fp_gmailpresta') };
  });
  const p = JSON.parse(res.ss);
  expect(p.pid).toBe('ulys');        // destination = sous-onglet du prestataire dans Contrôle
  expect(p.avId).toBe('AV9');
  expect(p.attachmentId).toBe('a1'); // PDF du mail transmis (pas de re-sélection de fichier)
});
