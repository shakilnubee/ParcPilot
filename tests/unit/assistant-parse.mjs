#!/usr/bin/env node
// ============================================================================
//  Parc Pilot — ASSISTANT IA v2 : planificateur (FP.assistant._plan) + exécution (compute)
// ----------------------------------------------------------------------------
//  Campagne anti-régression : l'assistant doit comprendre les questions en langage
//  naturel (fautes, abréviations, synonymes, familier, périodes, statuts) → un PLAN
//  { op, marque, fournisseur, statut, periode }, puis CALCULER le bon chiffre via les
//  helpers (ici stubbés). Les résultats attendus sont calculés INDÉPENDAMMENT.
//  Bloc moteur extrait tel quel (<assistant-parse>).  Usage : node tests/unit/assistant-parse.mjs
// ============================================================================
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../assets/js/app.js', import.meta.url), 'utf8');
const m = src.match(/\/\*<assistant-parse>\*\/([\s\S]*?)\/\*<\/assistant-parse>\*\//);
if (!m) { console.error('❌ Bloc <assistant-parse> introuvable'); process.exit(1); }

// ---- Jeu de données fictif + helpers stubbés (sémantique = celle de Parc Pilot) ----
const NOW = new Date(2026, 11, 18);            // 18 déc. 2026 (mois 11 = décembre)
const norm = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normImmat = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const VEH = [
  { id: 'b1', immat: 'AA-001-AA', marque: 'BYD', modele: 'Seal', statut: 'actif', chauffeur: 'Charles FAVREAU' },
  { id: 'b2', immat: 'AA-002-AA', marque: 'BYD', modele: 'Atto 3', statut: 'actif', chauffeur: 'Akram BEN' },
  { id: 'b3', immat: 'AA-003-AA', marque: 'BYD', modele: 'Dolphin', statut: 'actif', chauffeur: '' },
  { id: 'b4', immat: 'AA-004-AA', marque: 'BYD', modele: 'Han', statut: 'vendu', chauffeur: '' },
  { id: 't1', immat: 'ZZ-519-GW', marque: 'Tesla', modele: '3', statut: 'actif', chauffeur: 'Mickaël MORVAN' },
  { id: 'r1', immat: 'ZN-242-MK', marque: 'Renault', modele: 'Clio', statut: 'actif', chauffeur: 'Charles FAVREAU', prochainCT: '2026-12-28' },
];
const AM = [
  { id: 'a1', prenom: 'Charles', montant: 45, statut: 'à payer', date: '2026-09-10' },
  { id: 'a2', prenom: 'Charles', montant: 135, statut: 'à payer', date: '2026-11-05' },
  { id: 'a3', prenom: 'Akram', montant: 90, statut: 'à payer', date: '2026-09-22' },
  { id: 'a4', prenom: 'Samira', montant: 68, statut: 'payée', date: '2026-09-02' },
  { id: 'a5', prenom: 'Mickaël', montant: 35, statut: 'payée', date: '2026-10-15' },
];
const FAC = [
  { id: 'f1', date: '2026-12-05', type: 'carburant', montantTTC: 820, fournisseur: 'TotalEnergies', numeroFacture: 'MK026', vehiculeImmat: 'ZN242MK' },
  { id: 'f2', date: '2026-12-12', type: 'carburant', montantTTC: 310, fournisseur: 'DKV' },
  { id: 'f3', date: '2026-11-30', type: 'carburant', montantTTC: 1734.36, fournisseur: 'TotalEnergies', numeroFacture: 'MF028' },
  { id: 'f4', date: '2026-12-09', type: 'entretien', montantTTC: 240, fournisseur: 'EUROMASTER' },
  { id: 'f5', date: '2026-12-01', type: 'sinistre', montantTTC: 500, fournisseur: 'Garage X' },
];
const COND = [{ id: 'c1', key: 'charles' }, { id: 'c2', key: 'akram' }, { id: 'c3', key: 'mickael' }];

globalThis.window = { FP_DATA: { vehicules: VEH, amendes: AM, factures: FAC, conducteurs: COND } };
const FP = {};
FP.esc = s => s;
FP.euro = n => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('fr-FR') + ' €';
FP.date = d => d;
FP.normImmat = normImmat;
FP.estVendu = v => /vendu/i.test(v.statut || '');
FP.horsFlotte = v => FP.estVendu(v);
FP.estAPayer = a => norm(a.statut).trim() === 'a payer';
FP.estPayee = a => { const s = norm(a.statut).trim(); return s === 'payee' || s === 'paye'; };
FP.montantDu = a => Number(a.montant) || 0;
FP.dedupeFactures = l => l;
FP.estCarburantPeage = f => /carburant|peage/i.test(f.type || '');
FP.coutFactureExploit = f => !/achat|cession/i.test(f.type || '');
FP.resteChargeSinistre = l => l.reduce((s, f) => s + (Number(f.montantTTC) || 0), 0);
FP.coutSinistre = f => Number(f.montantTTC) || 0;
FP.assuranceAnnuelle = () => 1200;
FP.conducteursTous = () => COND;
FP.vehByImmat = (p) => VEH.find(v => normImmat(v.immat) === normImmat(p)) || null;
FP.revisionInfo = () => ({ niveau: null });
FP.ctIgnored = () => false;
FP.joursRestants = (d) => Math.ceil((new Date(d) - NOW) / 86400000);
FP.coutExploitAnnee = () => 3200;
new Function('FP', m[1])(FP);
const A = FP.assistant;
const CTX = { marques: ['byd', 'tesla', 'renault'], now: NOW };
const planOf = (q) => A._plan(q, CTX);
const opOf = (q) => { const p = planOf(q); return p ? (p.op || p.intent) : null; };

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.log('  ❌ ' + n + '\n     ' + (e.message || e)); } };
// Vérifie que TOUTES les formulations donnent la même op
const sameOp = (op, variantes) => variantes.forEach(q => test('[' + op + '] « ' + q + ' »', () => assert.equal(opOf(q), op, 'attendu ' + op + ', obtenu ' + opOf(q))));

console.log('\n=== 1) COMPRÉHENSION : chaque intention, en français correct / familier / fautes / abréviations ===');

sameOp('vehicules_marque', [
  'Combien de véhicules BYD ai-je ?', 'Cb de BYD dans le parc ?', 'J\'ai combien de byd ?', 'Nombre de byd',
  'Ya cb de byd chez nous ?', 'combien de BYD', 'cb de byd', 'jai cb de byd', 'on a combien de byd',
  'nombre de vehicules byd', 'combien de tesla', 'cb de renault dans la flotte', 'jai combien de tesla',
]);
sameOp('flotte', [
  'combien de véhicules', 'taille de la flotte', 'cb de vehicules', 'nombre de voitures', 'combien de voitures ai-je',
  'ya combien de bagnoles', 'la taille du parc', 'combien de caisses', 'cb de voitures dans le parc',
]);
sameOp('conducteurs_compte', [
  'combien de conducteurs', 'cb de chauffeurs', 'nombre de conducteurs', 'jai combien de chauffeurs',
]);
sameOp('amendes_apayer', [
  'amendes à payer', 'combien d\'amendes à payer', 'cb damende a payer', 'amendes impayées', 'jai combien damende impayee',
  'combien je dois en amendes', 'amendes non payees', 'pv a payer', 'reste combien damende a regler',
]);
sameOp('amendes_periode', [
  'amendes en septembre', 'cb ya til damende sur sepembre', 'amendes de septembre', 'combien damende en septembre',
  'les amendes du mois dernier', 'amendes recues ce mois', 'damende en octobre', 'pv de septembre', 'amendes payees',
]);
sameOp('top_amendes', [
  'qui a le plus d\'amendes', 'qui prend le plus d amendes', 'classement des amendes par conducteur', 'top amendes',
]);
sameOp('carburant', [
  'coût carburant en novembre', 'cout essence ce mois', 'combien de carburant en novembre', 'depense carburant novembre',
  'cout des peages', 'carburant et peages du mois dernier', 'conso carburant en novembre',
]);
sameOp('cout_flotte', [
  'coût de la flotte ce mois', 'depenses totales du mois', 'cout total de la flotte en novembre', 'budget du mois',
  'combien a coute la flotte cette annee', 'cout dexploitation cette annee',
]);
sameOp('ct', ['CT à venir', 'controle technique a venir', 'quels vehicules ont un ct bientot', 'ct', 'prochains controles techniques']);
sameOp('revisions', ['revisions à prévoir', 'entretien a venir', 'revision a faire', 'quelles revisions bientot']);
sameOp('sinistres_cout', ['coût des sinistres cette année', 'cb de sinistres', 'cout sinistres en novembre', 'les sinistres du mois dernier']);
sameOp('assurance_prime', ['prime d\'assurance annuelle', 'combien coute l\'assurance de la flotte', 'cout assurance', 'prime assurance']);
sameOp('derniere_facture', ['dernière facture de Total', 'c quoi le montant de la derniere facture total', 'derniere facture dkv', 'la derniere facture ulys']);
sameOp('depense_fournisseur', ['combien dépensé chez DKV cette année', 'cb depense chez total ce mois', 'montant depense chez ulys']);
sameOp('qui_conduit', ['qui conduit le ZN-242-MK', 'qui conduit la ZN-242-MK ?', 'conducteur du ZN242MK', 'qui a le ZN-242-MK']);
sameOp('cout_vehicule', ['coût du ZN-242-MK', 'combien coute le ZN242MK', 'tco du ZN-242-MK', 'depense du ZN-242-MK']);

console.log('=== 2) EXTRACTION D\'ENTITÉS ===');
test('marque extraite', () => assert.equal(planOf('combien de byd').marque, 'byd'));
test('fournisseur sans « de »', () => assert.equal(planOf('montant de la derniere facture total').fournisseur, 'total'));
test('fournisseur dkv', () => assert.equal(planOf('depense chez dkv cette annee').fournisseur, 'dkv'));
test('plaque extraite (minuscule/collée)', () => assert.equal(planOf('qui conduit zn242mk') && planOf('qui conduit zn242mk').op, 'qui_conduit'));
test('statut à payer', () => assert.equal(planOf('amendes a payer').op, 'amendes_apayer'));
test('statut payée', () => assert.equal(planOf('amendes payees').statut, 'payee'));
test('période septembre', () => assert.equal(planOf('amendes en septembre').periode.label, 'septembre 2026'));

console.log('=== 3) PÉRIODES (intervalles) ===');
const per = (q) => A._periode(A._norm(q), NOW);
test('ce mois', () => { const r = per('ce mois'); assert.equal(r.from, '2026-12-01'); assert.equal(r.to, '2026-12-31'); });
test('mois dernier', () => { const r = per('le mois dernier'); assert.equal(r.from, '2026-11-01'); assert.equal(r.to, '2026-11-30'); });
test('septembre → sept 2026', () => { const r = per('en septembre'); assert.equal(r.from, '2026-09-01'); assert.equal(r.to, '2026-09-30'); });
test('année 2025', () => { const r = per('en 2025'); assert.equal(r.from, '2025-01-01'); assert.equal(r.to, '2025-12-31'); });
test('cette année', () => { const r = per('cette annee'); assert.equal(r.from, '2026-01-01'); });
test('3 derniers mois', () => { const r = per('3 derniers mois'); assert.equal(r.from, '2026-10-01'); assert.equal(r.label, '3 derniers mois'); });
test('depuis janvier', () => { const r = per('depuis janvier'); assert.equal(r.from, '2026-01-01'); });
test('2 derniers mois', () => { const r = per('les 2 derniers mois'); assert.equal(r.from, '2026-11-01'); });
test('aucune période', () => assert.equal(per('coucou'), null));
test('_dansPeriode', () => { const r = per('en septembre'); assert.equal(A._dansPeriode('2026-09-10', r), true); assert.equal(A._dansPeriode('2026-10-01', r), false); });

console.log('=== 4) EXÉCUTION : plan → CHIFFRE EXACT (résultats calculés indépendamment) ===');
const run = (q) => A.compute(planOf(q));
test('BYD en service = 3 (1 vendu exclu)', () => { const a = run('combien de byd'); assert.ok(/\b3\b/.test(a.v), 'v=' + a.v); });
test('flotte = 5 en service (1 BYD vendu exclu)', () => { const a = run('combien de vehicules'); assert.ok(/\b5\b/.test(a.v), 'v=' + a.v); });
test('conducteurs = 3', () => { const a = run('combien de conducteurs'); assert.ok(/\b3\b/.test(a.v)); });
test('amendes à payer = 3 · 270 €', () => { const a = run('amendes a payer'); assert.ok(/\b3\b/.test(a.v) && /270/.test(a.v), 'v=' + a.v); });
test('amendes reçues septembre = 3 (a1,a3,a4)', () => { const a = run('amendes en septembre'); assert.ok(/\b3\b/.test(a.v), 'v=' + a.v); });
test('carburant décembre = 1130 € (820+310)', () => { const a = run('cout carburant ce mois'); assert.ok(/1\s?130/.test(a.v.replace(/\u202f|\u00a0/g, ' ')), 'v=' + a.v); });
test('dépense Total cette année = 2554,36 (820+1734,36)', () => { const a = run('combien depense chez total cette annee'); assert.ok(/2\s?554/.test(a.v.replace(/\u202f|\u00a0/g, ' ')), 'v=' + a.v); });
test('dernière facture Total = 820 € (05 déc, la + récente)', () => { const a = run('derniere facture de total'); assert.ok(/820/.test(a.v), 'v=' + a.v); });
test('sinistres = 1 · 500 €', () => { const a = run('cout des sinistres cette annee'); assert.ok(/\b1\b/.test(a.v) && /500/.test(a.v), 'v=' + a.v); });
test('assurance = 1200 €', () => { const a = run('prime assurance'); assert.ok(/1\s?200/.test(a.v.replace(/\u202f|\u00a0/g, ' ')), 'v=' + a.v); });
test('coût véhicule ZN-242-MK = 3200 €', () => { const a = run('cout du ZN-242-MK'); assert.ok(/3\s?200/.test(a.v.replace(/\u202f|\u00a0/g, ' ')), 'v=' + a.v); });
test('qui conduit ZN-242-MK = Charles', () => { const a = run('qui conduit le ZN-242-MK'); assert.ok(/Charles/.test(a.v), 'v=' + a.v); });
test('véhicule introuvable → message clair', () => { const a = run('cout du ZZ-999-ZZ'); assert.ok(/introuvable|aucun/i.test(a.v), 'v=' + a.v); });

console.log('=== 1bis) COMPRÉHENSION ÉTENDUE : fautes, abréviations, familier, synonymes (tous modules) ===');
sameOp('vehicules_marque', [
  'byd', 'les byd', 'des byd', 'nos byd', 'parc byd', 'flotte byd', 'combien byd', 'cb byd',
  'combien de BYD en service', 'jai combien de byd en tout', 'ya combien de byd', 'il y a combien de byd',
  'nombre de vehicules byd', 'cb de vehicule byd', 'combien de voiture byd', 'on possede combien de byd',
  'combien de tesla', 'cb de tesla', 'nos tesla', 'les tesla', 'combien de renault', 'cb renault', 'nos renault',
]);
sameOp('flotte', [
  'combien de vehicules en tout', 'cb de vehicule', 'nombre total de vehicules', 'taille du parc',
  'combien de voiture', 'cb de voiture', 'ya combien de voiture', 'il y a combien de vehicules',
  'combien de vehicules au total', 'la flotte', 'taille de la flotte', 'combien de caisse', 'cb de bagnole',
  'on a combien de vehicules', 'jai combien de voiture', 'nombre de vehicules',
]);
sameOp('conducteurs_compte', [
  'nombre de chauffeurs', 'cb de conducteur', 'combien de conducteur', 'ya combien de chauffeurs',
  'il y a combien de conducteurs', 'on a combien de chauffeurs', 'cb de chauffeur en tout',
]);
sameOp('amendes_apayer', [
  'combien damende a payer', 'amende a payer', 'amendes a regler', 'cb damende impayee', 'amendes impayees',
  'combien je dois damende', 'amendes a acquitter', 'pv impaye', 'pv a regler', 'contravention a payer',
  'cb de contravention a payer', 'amendes pas payees', 'amendes pas encore payees', 'reste a payer en amende',
]);
sameOp('amendes_periode', [
  'amendes doctobre', 'amendes de novembre', 'amendes en aout', 'cb damende en octobre', 'damende en novembre',
  'amendes recues en septembre', 'amendes du mois dernier', 'pv en octobre', 'amendes ce mois ci',
  'combien damende recu ce mois', 'amendes prises en septembre', 'amendes de cette annee', 'amendes 2025',
  'amendes payees', 'amendes reglees', 'amendes soldees',
]);
sameOp('top_amendes', [
  'classement amendes', 'palmares des amendes', 'podium des amendes', 'qui a le plus damendes',
  'top des amendes', 'quel conducteur a le plus damendes', 'amendes par conducteur',
]);
sameOp('carburant', [
  'carburant ce mois', 'cout du carburant', 'depense carburant', 'combien de carbu ce mois', 'cout essence',
  'peages du mois', 'cout des peages ce mois', 'conso ce mois', 'carburant en octobre', 'cout gasoil',
  'depense essence novembre', 'carburant et peage cette annee',
]);
sameOp('cout_flotte', [
  'cout de la flotte', 'depenses de la flotte', 'budget flotte', 'cout total flotte', 'cout global',
  'depense totale cette annee', 'cout dexploitation', 'combien coute la flotte', 'cout flotte ce mois',
]);
sameOp('ct', [
  'controle technique', 'controles techniques', 'prochain controle technique', 'quels ct bientot',
  'ct a prevoir', 'controle technique a prevoir', 'controles techniques a venir',
]);
sameOp('revisions', ['revision', 'revisions', 'entretiens a faire', 'revision a prevoir', 'prochaine revision', 'vidange a faire']);
sameOp('sinistres_cout', ['sinistres', 'cout sinistre', 'cb de sinistre', 'cout des sinistres', 'sinistres cette annee', 'sinistres en octobre']);
sameOp('assurance_prime', ['assurance', 'prime assurance', 'cout de lassurance', 'combien coute lassurance', 'prime annuelle dassurance']);
sameOp('derniere_facture', ['derniere facture total', 'derniere facture de dkv', 'facture la plus recente de total', 'derniere facture ulys', 'recente facture total']);
sameOp('depense_fournisseur', ['depense chez total', 'cb depense chez dkv', 'combien chez ulys cette annee', 'montant facture chez total', 'depenses chez dkv ce mois']);
sameOp('qui_conduit', ['qui conduit le ZN-242-MK', 'qui a le ZN242MK', 'conducteur du ZN-242-MK', 'qui roule avec le ZN-242-MK', 'a qui est affecte le ZN242MK']);
sameOp('cout_vehicule', ['cout du ZN-242-MK', 'tco ZN242MK', 'combien coute le ZN-242-MK', 'budget du ZN242MK', 'cout du zn-242-mk']);

console.log('=== 2bis) EXTRACTION D\'ENTITÉS (étendue) ===');
test('marque tesla', () => assert.equal(planOf('cb de tesla').marque, 'tesla'));
test('marque renault', () => assert.equal(planOf('nos renault').marque, 'renault'));
test('fournisseur total (facture)', () => assert.equal(planOf('derniere facture total').fournisseur, 'total'));
test('fournisseur ulys', () => assert.equal(planOf('depense chez ulys cette annee').fournisseur, 'ulys'));
test('« total » adverbe ≠ fournisseur', () => assert.ok(!planOf('cout total de la flotte').fournisseur));
test('plaque collée minuscule', () => assert.equal(planOf('qui conduit zn242mk').plaque, 'ZN242MK'));
test('plaque avec tirets', () => assert.equal(normImmat(planOf('qui conduit le ZN-242-MK').plaque), 'ZN242MK'));
test('statut apayer explicite', () => assert.equal(A._statutAmende(A._norm('amendes a payer')), 'apayer'));
test('statut payee', () => assert.equal(A._statutAmende(A._norm('amendes payees')), 'payee'));
test('statut recues', () => assert.equal(A._statutAmende(A._norm('amendes recues')), 'recues'));
test('« non payees » = apayer (négation)', () => assert.equal(A._statutAmende(A._norm('amendes non payees')), 'apayer'));
test('période octobre extraite', () => assert.equal(planOf('amendes en octobre').periode.label, 'octobre 2026'));
test('abréviation cb→combien', () => assert.equal(opOf('cb de byd'), 'vehicules_marque'));
test('faute sepembre→septembre', () => assert.equal(planOf('amendes sepembre').periode.label, 'septembre 2026'));
test('abréviation pv→amende', () => assert.equal(opOf('pv a payer'), 'amendes_apayer'));

console.log('=== 3bis) PÉRIODES (étendues) ===');
test('novembre → nov 2026', () => { const r = per('en novembre'); assert.equal(r.from, '2026-11-01'); assert.equal(r.to, '2026-11-30'); });
test('janvier → jan 2026', () => { const r = per('en janvier'); assert.equal(r.from, '2026-01-01'); assert.equal(r.to, '2026-01-31'); });
test('octobre → oct 2026', () => { const r = per('en octobre'); assert.equal(r.from, '2026-10-01'); });
test('en 2024', () => { const r = per('en 2024'); assert.equal(r.from, '2024-01-01'); assert.equal(r.to, '2024-12-31'); });
test('l an dernier = 2025', () => { const r = per('l an dernier'); assert.equal(r.from, '2025-01-01'); assert.equal(r.to, '2025-12-31'); });
test('6 derniers mois', () => { const r = per('6 derniers mois'); assert.equal(r.from, '2026-07-01'); });
test('30 derniers jours', () => { const r = per('30 derniers jours'); assert.equal(r.to, '2026-12-18'); });
test('dernier trimestre', () => { const r = per('dernier trimestre'); assert.equal(r.from, '2026-10-01'); });
test('mois passe = nov', () => { const r = per('le mois passe'); assert.equal(r.from, '2026-11-01'); });
test('_dansPeriode année', () => { const r = per('cette annee'); assert.equal(A._dansPeriode('2026-03-01', r), true); assert.equal(A._dansPeriode('2025-12-31', r), false); });
test('_dansPeriode borne haute incluse', () => { const r = per('en septembre'); assert.equal(A._dansPeriode('2026-09-30', r), true); });
test('semaine (non null)', () => assert.ok(per('cette semaine')));

console.log('=== 4bis) EXÉCUTION ÉTENDUE : chiffres exacts (calculés indépendamment) ===');
test('Tesla en service = 1', () => { const a = run('combien de tesla'); assert.ok(/\b1\b/.test(a.v), 'v=' + a.v); });
test('Renault en service = 1', () => { const a = run('nos renault'); assert.ok(/\b1\b/.test(a.v), 'v=' + a.v); });
test('amendes reçues octobre = 1 (a5)', () => { const a = run('amendes en octobre'); assert.ok(/\b1\b/.test(a.v), 'v=' + a.v); });
test('amendes payées = 2 (a4,a5)', () => { const a = run('amendes payees'); assert.ok(/\b2\b/.test(a.v), 'v=' + a.v); });
test('dépense DKV cette année = 310 €', () => { const a = run('combien depense chez dkv cette annee'); assert.ok(/310/.test(a.v), 'v=' + a.v); });
test('dernière facture DKV = 310 €', () => { const a = run('derniere facture dkv'); assert.ok(/310/.test(a.v), 'v=' + a.v); });
test('carburant année = somme carburant', () => { const a = run('cout carburant cette annee'); assert.ok(/864/.test(a.v.replace(/\u202f|\u00a0/g, ' ')) || /2\s?864/.test(a.v.replace(/\u202f|\u00a0/g, ' ')), 'v=' + a.v); });
test('top amendes → mentionne un prénom', () => { const a = run('classement des amendes par conducteur'); assert.ok(/Charles|Akram|Samira|Micka/i.test(a.v), 'v=' + a.v); });
test('plan porte op (ask interne cohérent)', () => { const p = planOf('cb de byd'); assert.ok(p && p.op); });
test('compute renvoie toujours .v', () => { const a = run('amendes a payer'); assert.equal(typeof a.v, 'string'); });

console.log('=== 5) HORS PÉRIMÈTRE → null (laisse la main au repli IA) ===');
['raconte une blague', 'quelle météo demain', 'bonjour', ''].forEach(q =>
  test('null « ' + q + ' »', () => assert.equal(planOf(q), null)));

console.log('\n' + (ko === 0 ? '✅ TOUS LES TESTS PASSENT (' + ok + ' assertions)' : '❌ ' + ko + ' échec(s) sur ' + (ok + ko)));
process.exit(ko === 0 ? 0 : 1);
