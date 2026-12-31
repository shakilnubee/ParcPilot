// RELECTURE DU 31/12 — Leasing dans les vraies pages : fiche véhicule, Contrats, Budget, Statistiques, rapport, assistant et échéances
// donnent le même loyer (renouvellement saisi à l'avance, contrats successifs, ajouté fini + forfait, facture isolée, fin saisie).
// Données 100 % inventées (plaques « Z… »).
import { test, expect } from '@playwright/test';
import { installerFausseBase, compte } from './fixtures/fausse-base.js';

const S = 'SOC-A', P = 'ZZ-101-ZZ';
const contrat = (n, debut, loyerTTC, o) => ({ id: 'l' + n, societe: S, contrat_id: 'k' + n, ordre: n, contrat: { id: 'k' + n, immat: P, debut, loyerTTC, ...o }, deleted_at: null });
const forfait = (o) => ({ id: 1, societe: S, cle: P, forfait: { kmContrat: 60000, dureeMois: 36, ...o }, deleted_at: null });
const facture = (date, montant, plaque = P) => ({ id: 'f' + date, societe: S, type: 'leasing', fournisseur: 'Loueur Exemple', montantTTC: montant, date, vehiculeImmat: plaque, numeroFacture: 'L' + date });
const douze = Array.from({ length: 12 }, (_, i) => facture('2025-' + String(i + 1).padStart(2, '0') + '-05', 300));
const net = (t) => String(t).replace(/[\s\u202f\u00a0]+/g, ' ').trim();

// loyer = en cours aujourd'hui (31/12/2026) ; decembre = rapport du mois ; an25 / tout = « Factures & leasing » du véhicule (Statistiques).
const CAS = {
  'renouvellement saisi à l’avance': { t: { lease_contracts: [contrat(1, '2024-02-01', 300, { dureeMois: 36 }), contrat(2, '2027-02-01', 400, { dureeMois: 36 })] }, loyer: 300, decembre: 300, fin: '2027-02-01', an25: 3600, tout: 10500, alerte: true },
  'contrat renouvelé le 01/02/2026': { t: { lease_contracts: [contrat(1, '2023-02-01', 300, { dureeMois: 36 }), contrat(2, '2026-02-01', 400, { dureeMois: 36 })], factures: douze }, loyer: 400, decembre: 400, fin: '2029-02-01', an25: 3600, tout: 15200 },
  'nouveau contrat seul, anciennes factures': { t: { lease_contracts: [contrat(2, '2026-02-01', 400, { dureeMois: 36 })], factures: douze }, loyer: 400, decembre: 400, fin: '2029-02-01', an25: 3600, tout: 8000 },
  'contrat ajouté terminé, forfait en cours': { t: { lease_contracts: [contrat(1, '2023-01-01', 300, { dureeMois: 36 })], lease_overrides: [forfait({ debut: '2026-01-01', loyer: 500 })] }, loyer: 500, decembre: 500, fin: '2029-01-01', an25: 3600, tout: 16800 },
  'vieille facture isolée': { t: { factures: [facture('2025-03-05', 280)] }, loyer: 0, decembre: 0, fin: '', an25: 280, tout: 280 },
  'fin saisie le 31/12': { t: { lease_contracts: [contrat(1, '2025-06-15', 300, { fin: '2026-12-31' })] }, loyer: 300, decembre: 300, fin: '2026-12-31', an25: 1960, tout: 5560, alerte: true },
};
for (const [nom, k] of Object.entries(CAS)) test('Même loyer partout — ' + nom, async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-12-31T10:00:00Z'));
  await installerFausseBase(context, { profil: compte(S, 'admin'), active: S, tables: { vehicules: [{ id: 'V1', immat: P, marque: 'Test', modele: 'Exemple', statut: 'actif', km: 5000, societe: S, date_mise_en_circulation: '2022-01-01' }, { id: 'V2', immat: 'ZZ-102-ZZ', marque: 'Test', modele: 'Autre', statut: 'actif', km: 5000, societe: S }], ...k.t,
    factures: (k.t.factures || []).concat({ ...facture('2025-06-20', 50, 'ZZ-102-ZZ'), type: 'entretien' }) } });   // une facture 2025 d'un autre véhicule : l'année est proposée dans Statistiques
  const aller = async (u) => { await page.goto(u); await page.waitForFunction(() => window.FP && FP.depart && !window.__fpChargement, null, { timeout: 20000 }); };
  await aller('/pages/contrats.html'); const euro = (n) => page.evaluate((n) => FP.euro(n), n).then(net), e = await euro(k.loyer);
  await expect.poll(async () => net(await page.locator('#kpi-bpce-mens').textContent()), 'Contrats').toBe(e);
  const r = await page.evaluate(async (P) => {
    const cc = FP.leasingCoutContrat(P), f = FP.leasingEcheance(FP.leasingContratDe(P));
    return { fiche: cc ? cc.loyerMois : 0, budget: Math.round(FP.leasingAnnuelFlotte(FP_DATA) / 12), rapport: FP.leasingMois('2026-12', FP_DATA).loyer, ia: (await FP.assistant._execTool('leasing', {})).valeur, fin: f ? new Date(+f + 432e5).toISOString().slice(0, 10) : '', alertes: [FP.echeancesAVenir({ data: FP_DATA, mois: 2 }), FP.buildEcheances(FP_DATA)].map((l) => /leasing/i.test(JSON.stringify(l))) };
  }, P);
  expect({ fiche: r.fiche, budget: r.budget, rapport: r.rapport, fin: r.fin }).toEqual({ fiche: k.loyer, budget: k.loyer, rapport: k.decembre, fin: k.fin });
  if (k.alerte) expect(r.alertes, 'échéances à venir et calendrier').toEqual([true, true]);
  expect(net(r.ia)).toContain(e + ' par mois');
  await aller('/pages/vehicules.html?veh=V1'); if (k.loyer) await expect(page.locator('body')).toContainText(new RegExp(k.loyer + '\\s*€'), { timeout: 10000 });
  await aller('/pages/statistiques.html');
  const ligne = async (an) => { await page.evaluate((an) => { const s = document.getElementById('filter-annee'); s.value = an; s.dispatchEvent(new Event('change', { bubbles: true })); }, an); return net(await page.locator('tr', { hasText: P }).first().textContent()); };
  await expect.poll(() => ligne('2025'), 'statistiques 2025').toContain(await euro(k.an25));
  await expect.poll(() => ligne('all'), 'toutes années').toContain(await euro(k.tout));
});
