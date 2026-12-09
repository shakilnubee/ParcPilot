// E-mails d'amende (consigne 09/12/2026) — teste le VRAI app.min.js servi :
//  (1) objets SÉPARÉS par type (paiement / désignation « ne pas payer » / relance de paiement / relance de désignation) ;
//  (2) message de désignation : « ne pas payer » en haut, question oui/non, {avis}+{plaque}+date visibles,
//      MONTANT retiré de la carte (pas d'incitation à payer) ; paiement/relance gardent le montant.
// AUCUNE donnée de prod : client Supabase stubbé.
const { test, expect } = require('@playwright/test');

function initStub() {
  window.supabase = { createClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null }), order: () => Promise.resolve({ data: [] }) }), order: () => Promise.resolve({ data: [] }), maybeSingle: () => Promise.resolve({ data: null }) }), insert: () => Promise.resolve({ data: [] }), upsert: () => Promise.resolve({ data: [] }), update: () => ({ eq: () => Promise.resolve({ data: [] }) }), delete: () => ({ eq: () => Promise.resolve({ data: [] }) }) }),
    auth: { getUser: () => Promise.resolve({ data: { user: null } }), getSession: () => Promise.resolve({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    functions: { invoke: () => Promise.resolve({ data: null }) },
    storage: { from: () => ({ createSignedUrl: () => Promise.resolve({ data: null }) }) },
    channel: () => ({ on: () => ({ subscribe() {} }) }),
  }) };
  try { localStorage.setItem('fp_societe', 'PXP'); } catch (e) {}
}

const SAMPLE = { prenom: 'Akram Bourhila', immatriculation: 'FT-338-AJ', montant: 45, numeroAvis: '3872946360', date: '2026-07-01', heure: '09h30' };

test.beforeEach(async ({ page }) => {
  await page.route('**/login.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><title>am</title><body>' }));
  await page.addInitScript(initStub);
  await page.goto('/login.html', { waitUntil: 'load' });
  await page.addScriptTag({ url: '/assets/js/supabase-client.js' });
  await page.addScriptTag({ url: '/assets/js/app.min.js' });
  await page.waitForFunction(() => window.FP && FP.renderMailAmende && FP.amendeMailObjet && FP.MAIL_DEFAUT);
});

test('objets séparés par type (défauts)', async ({ page }) => {
  const r = await page.evaluate((a) => ({
    paiement: FP.renderMailAmende('paiement', a, {}).subject,
    designation: FP.renderMailAmende('designation', a, {}).subject,
    relance: FP.renderMailAmende('relance', a, {}).subject,
    relanceDesignation: FP.renderMailAmende('relanceDesignation', a, {}).subject,
  }), SAMPLE);
  expect(r.paiement).toBe('CONTRAVENTION 3872946360');
  expect(r.designation).toBe('ATTENTION — NE PAS PAYER | Contravention n° 3872946360 — Confirmation du conducteur');
  expect(r.relance).toBe('Re: CONTRAVENTION 3872946360');              // relance de paiement
  expect(r.relanceDesignation).toBe('Re: ATTENTION — NE PAS PAYER | Contravention n° 3872946360 — Confirmation du conducteur');
});

test('désignation : « ne pas payer » + question oui/non + avis/plaque/date, SANS montant', async ({ page }) => {
  const r = await page.evaluate((a) => { const m = FP.renderMailAmende('designation', a, {}); return { html: m.html, text: m.text }; }, SAMPLE);
  // Contenu : avertissement en haut, question précise, deux réponses, permis, gestionnaire, avis joint pour info.
  expect(r.text).toContain('Ne paie pas cet avis');
  expect(r.text).toContain("conduisais le véhicule FT-338-AJ au moment de l'infraction");
  expect(r.text).toContain('Oui, je conduisais');
  expect(r.text).toContain('Non, je ne conduisais pas');
  expect(r.text).toContain('permis');
  expect(r.text).toContain("gestionnaire s'occupe de la désignation");
  expect(r.text).toContain('joint à ce mail pour information');
  // Avis + plaque + date de l'infraction visibles.
  expect(r.text).toContain('3872946360');
  expect(r.text).toContain('FT-338-AJ');
  expect(r.text).toContain('Infraction le');
  // CARTE : pas de montant mis en avant (le libellé « Montant » n'apparaît que si un montant est passé).
  expect(r.html).not.toContain('Montant');
  // Le n° d'avis reste visible dans la carte.
  expect(r.html).toContain('3872946360');
});

test('paiement garde le montant ; relance de paiement aussi', async ({ page }) => {
  const r = await page.evaluate((a) => ({
    paiement: FP.renderMailAmende('paiement', a, {}).html,
    relance: FP.renderMailAmende('relance', a, {}).html,
    relanceDesignation: FP.renderMailAmende('relanceDesignation', a, {}).html,
  }), SAMPLE);
  expect(r.paiement).toContain('Montant');         // paiement = montant mis en avant
  expect(r.relance).toContain('Montant');          // relance de paiement = montant
  expect(r.relanceDesignation).not.toContain('Montant');  // relance de désignation = pas de montant
});

test('relance de désignation : avertit « ne pas payer », redemande la réponse, pas d’invitation à payer', async ({ page }) => {
  const txt = await page.evaluate((a) => FP.renderMailAmende('relanceDesignation', a, {}).text, SAMPLE);
  expect(txt).toContain('ne paie pas cet avis');
  expect(txt.toLowerCase()).toContain('conduisais');
  expect(txt).not.toMatch(/règle|règlement|paie(r|z) la contravention|effectuer le règlement/i);  // jamais d'incitation à payer
});

test('objets de PAIEMENT et de RELANCE de paiement préservent une perso existante (mailObjetAmende)', async ({ page }) => {
  const r = await page.evaluate((a) => {
    const prev = FP.societeProfil;
    FP.societeProfil = () => ({ mailObjetAmende: 'PV {avis} — {plaque}' });   // perso existante (objet unique d'avant)
    const out = {
      paiement: FP.amendeMailObjet('paiement', { avis: a.numeroAvis, plaque: a.immatriculation }, 'fr', false),
      relance: FP.amendeMailObjet('relance', { avis: a.numeroAvis, plaque: a.immatriculation }, 'fr', true),
      designation: FP.amendeMailObjet('designation', { avis: a.numeroAvis, plaque: a.immatriculation }, 'fr', false),
    };
    FP.societeProfil = prev;
    return out;
  }, SAMPLE);
  expect(r.paiement).toBe('PV 3872946360 — FT-338-AJ');          // perso reprise pour le paiement
  expect(r.relance).toBe('Re: PV 3872946360 — FT-338-AJ');       // ET pour la relance de paiement (repli)
  expect(r.designation).toContain('NE PAS PAYER');               // la désignation garde son objet d'avertissement
});

test('{infraction} propre quand la date est inconnue (pas de balise littérale)', async ({ page }) => {
  const txt = await page.evaluate(() => FP.renderMailAmende('designation', { prenom: 'Zoe', immatriculation: 'AA-111-AA', numeroAvis: '12345' }, {}).text);
  expect(txt).not.toContain('{infraction}');
  expect(txt).not.toContain('Infraction le');   // pas de date inventée
});
