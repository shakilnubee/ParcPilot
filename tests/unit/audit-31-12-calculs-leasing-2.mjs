#!/usr/bin/env node
/* RELECTURE DU 31/12 — leasing : renouvellement saisi à l'avance, contrats successifs, vieille facture isolée, contrat ajouté
 * fini + forfait en cours, fin saisie. Puis un tirage au hasard : toutes les lectures donnent le même montant.
 * Tout est inventé. Lancer : node tests/unit/audit-31-12-calculs-leasing-2.mjs [graine] */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const bout = (d, f = '\n};') => { const a = app.indexOf('\n' + d) + 1, b = app.indexOf(f, a); assert.ok(a > 0 && b > a, d + ' introuvable'); return app.slice(a, b) + (f === '\n};' ? f : '') + '\n'; };
const ligne = (d) => { const a = app.indexOf('\n' + d) + 1; assert.ok(a > 0, d); return app.slice(a, app.indexOf('\n', a)) + '\n'; };
// Toute l'app dit « aujourd'hui » par new Date() / Date.now() : on le fixe.
const Vraie = Date; let AUJ = '2026-12-31';
globalThis.Date = class extends Vraie { constructor(...a) { if (a.length) super(...a); else { const [y, m, j] = AUJ.split('-').map(Number); super(y, m - 1, j, 10); } } static now() { return +new Date(); } };
let S = {}; const FP = { settings: { get: () => S }, societeProfil: () => ({}), dedupeFactures: (l) => l, coutMois: () => 0 };
globalThis.window = { FP_DATA: { vehicules: [] } };
new Function('FP', 'const FP_DATA = window.FP_DATA;' + ligne('FP.normImmat = ') + ligne('FP.horsFlotte = ') + ligne('FP.ymLocal = ') + bout('FP.coutCompletFlotte = ')
  + app.slice(app.indexOf('\nFP.leasingLocaleaseAnnuel = '), app.indexOf('/*</leasing-flotte>*/')) + '\n' + ligne('FP.getLeasingOverrides = ') + bout('FP._leaseMatchKeys = ') + bout('FP.leasingOverride = ')
  + bout('FP.leasingContrat = ') + bout('FP.estLeasing = ') + bout('FP.leasingEcheance = ') + bout('FP.leasingTermine = ') + ligne('FP.leasingActif = ') + bout('FP.leasingLoyerAt = ')
  + ligne('FP.leasingLoyerCourant = ') + bout('FP.leasingTotalVerse = ') + bout('FP.leasingEngagement = ') + bout('FP.leasingCoutContrat = '))(FP);

const P = 'ZZ-101-ZZ', veh = (o = {}) => ({ id: 'V1', immat: P, statut: 'actif', ...o });
const c = (id, debut, loyerTTC, o = {}) => ({ id, immat: P, debut, loyerTTC, ...o });
const poser = (contrats, forfait, reste = {}) => { S = { localeaseContrats: contrats, leasingContrats: forfait ? { [P]: forfait } : {}, ...reste }; };
const donnees = (factures = [], vehicules = [veh()]) => (window.FP_DATA = { vehicules, factures });
const facture = (date, montantTTC) => ({ id: 'f' + date, type: 'leasing', vehiculeImmat: 'ZZ101ZZ', date, montantTTC });
const mois = (ym, d) => { const r = FP.leasingMois(ym, d); return [r.nb, r.loyer]; };
const budget = (d) => FP.leasingMensuelFlotte(d) + FP.leasingLocaleaseAnnuel(d) / 12;
const ech = () => { const e = FP.leasingEcheance(FP.leasingContratDe(P)); return e ? FP._leasingISO(e) : ''; };
// Ce que fait la page Statistiques pour un véhicule : contrats + factures des mois sans contrat.
const stat = (annee, d) => { const l = FP.leasingCoutPeriode(FP._leasingParVehicule(d).get('ZZ101ZZ'), annee, 0); return Math.round((l.loyers + d.factures.filter((f) => (annee === 'all' || f.date.startsWith(annee)) && !l.couvre(f.date)).reduce((s, f) => s + f.montantTTC, 0)) * 100) / 100; };
let n = 0; const egal = (a, b, m) => { assert.deepEqual(a, b, m + ' (' + process.env.TZ + ')'); n++; };

for (const tz of ['Europe/Paris', 'UTC', 'America/Martinique', 'Indian/Reunion']) {
  process.env.TZ = tz; new Vraie().getTimezoneOffset(); AUJ = '2026-12-31'; let d = donnees();

  // 1. Renouvellement saisi à l'avance : le contrat en cours reste la référence ; puis le prochain à venir ; puis le dernier terminé.
  const renouv = [c('a', '2024-02-01', 300, { dureeMois: 36 }), c('b', '2027-02-01', 400, { dureeMois: 36 })];
  for (const l of [renouv, renouv.slice().reverse()]) {
    poser(l); AUJ = '2026-12-31'; egal([FP.leasingCoutContrat(P).loyerMois, ech(), FP.leasingLLDde(P).id, budget(d), FP.leasingEnCours(d).loyer], [300, '2027-02-01', 'a', 300, 300], 'contrat en cours');
    egal([stat('2024', d), stat('2025', d), stat('2026', d), stat('2027', d), stat('all', d)], [3300, 3600, 3600, 300 + 11 * 400, 10500], 'statistiques, renouvellement à venir');
    AUJ = '2027-02-01'; egal([FP.leasingCoutContrat(P).loyerMois, ech(), budget(d)], [400, '2030-02-01', 400], 'le jour du renouvellement');
    AUJ = '2023-06-01'; egal([FP.leasingCoutContrat(P).loyerMois, ech(), budget(d), FP.leasingEnCours(d).aVenir], [300, '2027-02-01', 300, 1], 'prochain à venir');
    AUJ = '2031-01-01'; egal([FP.leasingCoutContrat(P), ech(), budget(d), FP.leasingLLDde(P).id], [null, '2030-02-01', 0, 'b'], 'dernier terminé');
  }
  AUJ = '2026-12-31';

  // 2. Contrat renouvelé : l'année passée garde son loyer, les factures d'un mois couvert ne s'ajoutent pas, celles d'avant si.
  poser([c('a', '2023-02-01', 300, { dureeMois: 36 }), c('b', '2026-02-01', 400, { dureeMois: 36 })]);
  d = donnees(Array.from({ length: 12 }, (_, i) => facture('2025-' + String(i + 1).padStart(2, '0') + '-05', 300)));
  egal([stat('2025', d), stat('2026', d), stat('all', d)], [3600, 300 + 11 * 400, 11 * 300 + 2 * 3600 + 300 + 4400], 'renouvelé');
  poser([c('b', '2026-02-01', 400, { dureeMois: 36 })]); egal([stat('2025', d), stat('all', d), mois('2025-06', d), mois('2026-02', d)], [3600, 3600 + 4400, [1, 300], [1, 400]], 'ancien contrat non saisi : ses factures comptent');
  poser([]); egal([stat('2025', d), stat('2026', d)], [3600, 0], 'factures seules');
  poser([c('a', '2023-02-01', 300, { dureeMois: 36, malus: 900 }), c('b', '2026-02-01', 400, { dureeMois: 36, malus: 500 })]);
  egal(['2023', '2025', '2026', 'all'].map((a) => FP.leasingCoutPeriode(FP._leasingParVehicule(d).get('ZZ101ZZ'), a, 900).malus), [900, 0, 500, 1400], 'malus de chaque contrat, l\'année de son départ');

  // 3. Vieille facture isolée : comptée son mois, jamais sans fin. Plaque absente du parc, ou véhicule racheté (sans loueur).
  for (const v of [[], [veh({ proprietaire: 'Société Test' })]]) {
    poser([]); d = donnees([facture('2024-03-05', 280)], v);
    egal([mois('2024-02', d), mois('2024-03', d), mois('2024-04', d), mois('2026-12', d), budget(d), FP.leasingEnCours(d).nb, stat('all', d)], [[0, 0], [1, 280], [0, 0], [0, 0], 0, 0, 280], 'facture isolée');
  }

  // 4. Contrat ajouté terminé + forfait en cours : le forfait compte dès que le contrat ajouté s'arrête, pas avant.
  d = donnees(); poser([c('a', '2023-01-01', 300, { dureeMois: 36 })], { debut: '2026-01-01', loyer: 500, dureeMois: 36, kmContrat: 60000 });
  egal([mois('2025-12', d), mois('2026-01', d), budget(d), FP.leasingEnCours(d).loyer, FP.leasingCoutContrat(P).loyerMois, ech(), stat('2026', d), stat('2025', d)], [[1, 300], [1, 500], 500, 500, 500, '2029-01-01', 6000, 3600], 'ajouté fini, forfait en cours');
  // … et l'inverse : le vieux forfait fini ne change pas le loyer du contrat ajouté qui l'a remplacé.
  poser([c('b', '2026-01-01', 400, { dureeMois: 36 })], { debut: '2023-01-01', loyer: 500, dureeMois: 36, kmContrat: 60000 });
  egal([mois('2025-12', d), mois('2026-01', d), budget(d), FP.leasingCoutContrat(P).loyerMois, ech()], [[1, 500], [1, 400], 400, 400, '2029-01-01'], 'forfait fini, ajouté en cours');

  // 5. Fin saisie = jour dû ; fin calculée ou saisie à l'anniversaire = jour non dû ; renouvellement le lendemain ou le jour même.
  poser([c('a', '2025-06-15', 300, { fin: '2026-12-31' })]); egal([mois('2026-12', d), mois('2027-01', d), budget(d), stat('2026', d)], [[1, 300], [0, 0], 300, 3600], 'fin saisie le 31/12');
  AUJ = '2027-01-01'; egal([budget(d), FP.leasingCoutContrat(P)], [0, null], 'le lendemain'); AUJ = '2026-12-31';
  poser([c('a', '2025-12-11', 310, { dureeMois: 12 })]); egal(mois('2026-12', d), [1, 100], 'fin calculée');
  poser([c('a', '2025-12-11', 310, { fin: '2026-12-11' })]); egal(mois('2026-12', d), [1, 100], 'fin saisie à l\'anniversaire');
  for (const debut of ['2026-12-12', '2026-12-11']) { poser([c('a', '2025-01-01', 310, { fin: '2026-12-11' }), c('b', debut, 310, { dureeMois: 12 })]); egal(mois('2026-12', d), [1, 310], 'pas de jour compté deux fois, suite le ' + debut); }
  poser([c('a', '2025-06-15', 300, { avenants: [{ date: '2026-01-01', fin: '2026-12-31' }] })]); egal(mois('2026-12', d), [1, 300], 'fin d\'avenant saisie');
  poser([c('a', '2026-01-01', 300, { fin: '2026-12-31' })]); egal(FP.leasingEngagement(FP.leasingContratAjoute(S.localeaseContrats[0], [])), 3600, 'engagement : 12 mois pleins');
}

// TIRAGE AU HASARD : 1 véhicule, 0 à 4 contrats (successifs, qui se chevauchent, futurs, sans date) + forfait ou non. Un calcul naïf, jour
// par jour, sert de témoin ; puis toutes les lectures doivent s'accorder.
process.env.TZ = 'Europe/Paris'; new Vraie().getTimezoneOffset();
let g = Number(process.argv[2]) || 20261231; const h = (k) => { g = (g * 1103515245 + 12345) % 2147483648; return Math.floor(g / 65536) % k; };
const iso = (y, m, j) => new Vraie(Vraie.UTC(y, m, j)).toISOString().slice(0, 10), plus = (d, m) => { const x = new Vraie(d + 'T12:00:00Z'); return iso(x.getUTCFullYear(), x.getUTCMonth() + m, x.getUTCDate()); };
const lendemain = (d) => new Vraie(+new Vraie(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
const date = () => iso(2023 + h(5), h(12), h(3) ? 1 : 1 + h(28));
for (let t = 0; t < 1500; t++) {
  AUJ = ['2026-12-31', '2026-07-01', '2025-02-15', '2027-02-01'][h(4)];
  const temoins = [], contrats = []; let suite = date();
  for (let i = h(5); i > 0; i--) {
    const sansDate = !h(12), debut = sansDate ? '' : h(3) ? suite : date(), dureeMois = [6, 12, 24, 36][h(4)], loyer = 100 + 10 * h(60), saisie = !sansDate && !h(3), o = saisie ? { fin: plus(debut, dureeMois - 1) } : { dureeMois };
    if (saisie) { const x = new Vraie(o.fin + 'T12:00:00Z'); o.fin = iso(x.getUTCFullYear(), x.getUTCMonth() + 1, 0); }   // dernier jour du mois
    contrats.push(c('c' + i, debut || null, loyer, o)); const au = saisie ? lendemain(o.fin) : sansDate ? '' : plus(debut, dureeMois);
    temoins.push({ rang: 1, du: debut, au, loyer, fin: saisie ? o.fin : au }); if (au) suite = h(4) ? au : plus(au, h(5) - 2);
  }
  let forfait = null; if (h(2)) { const debut = date(), dureeMois = [12, 24, 36][h(3)]; forfait = { debut, dureeMois, loyer: 1000 + 10 * h(60), kmContrat: 30000 }; }
  // Le forfait saisi corrige aussi le loyer du contrat ajouté tant qu'il court (règle d'origine de Contrats) ; seul, il compte pour lui-même.
  const F = forfait && { rang: 0, du: forfait.debut, au: plus(forfait.debut, forfait.dureeMois), loyer: forfait.loyer, fin: plus(forfait.debut, forfait.dureeMois) };
  const tous = F ? temoins.concat(F) : temoins, actif = (u, j) => (!u.du || u.du <= j) && (!u.au || j < u.au);
  const le = (j) => tous.filter((u) => actif(u, j)).reduce((a, u) => (!a || u.rang > a.rang || (u.rang === a.rang && u.du >= a.du) ? u : a), null);
  const loyerLe = (j) => { const u = le(j); return !u ? 0 : F && actif(F, j) ? F.loyer : u.loyer; };
  poser(contrats, forfait); const d = donnees(), ou = 'tirage ' + t + ' le ' + AUJ + ' ' + JSON.stringify(S);
  const naif = (ym) => { const nj = new Vraie(Vraie.UTC(+ym.slice(0, 4), +ym.slice(5), 0)).getUTCDate(); let s = 0; for (let j = 1; j <= nj; j++) s += loyerLe(ym + '-' + String(j).padStart(2, '0')); return s / nj; };
  const pres = (a, b, m) => { assert.ok(Math.abs(a - b) < 0.02, m + ' : ' + a + ' au lieu de ' + b + ' — ' + ou); n++; };
  const u = le(AUJ), futurs = tous.filter((x) => x.du > AUJ).map((x) => x.du).sort(), ref = u || (futurs.length ? le(futurs[0]) : null), attendu = u ? loyerLe(AUJ) : futurs.length ? loyerLe(futurs[0]) : 0;
  const cc = FP.leasingCoutContrat(P); pres(cc ? cc.loyerMois : 0, attendu, 'fiche'); pres(budget(d), attendu, 'Contrats et Budget');
  const e = FP.leasingEnCours(d); pres(e.loyer, u ? attendu : 0, 'assistant'); pres(e.nb + e.aVenir, ref ? 1 : 0, 'nombre');
  if (ref) assert.equal(ech(), ref.fin, 'échéance — ' + ou);
  for (const an of ['2024', '2025', '2026']) {
    let rapport = 0, temoin = 0; for (let m = 1; m <= 12; m++) { const ym = an + '-' + String(m).padStart(2, '0'); const r = FP.leasingMois(ym, d).loyer, x = naif(ym); pres(r, x, 'rapport ' + ym); rapport += r; temoin += x; }
    assert.ok(Math.abs(stat(an, d) - temoin) < 0.02 && Math.abs(rapport - temoin) < 0.1, 'statistiques ' + an + ' : ' + stat(an, d) + ' au lieu de ' + temoin + ' — ' + ou); n++;
  }
}
console.log('✅ audit-31-12-calculs-leasing-2 : ' + n + ' vérifications OK');
