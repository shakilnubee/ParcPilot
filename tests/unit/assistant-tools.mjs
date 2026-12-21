// Assistant — outils métier (Tool Use). On vérifie que les FILTRES sont réellement appliqués
// (la cause du bug « amendes de Jimmy » qui rendait le total flotte). Fonctions pures extraites
// d'app.js et évaluées avec des helpers FP.* stubés + un jeu de données fictif.
import fs from 'fs';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const a = src.indexOf('FP.assistant._perTxt = function');
const b = src.indexOf('FP.assistant._system = function');
if (a < 0 || b < 0 || b <= a) { console.error('❌ Bloc outils assistant introuvable'); process.exit(1); }
const block = src.slice(a, b);

// --- Jeu de données fictif + helpers FP.* minimaux (déterministes) ---
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normPrenom = nom => (norm(nom).split(/\s+/)[0] || '');
const AMENDES = [
  { prenom: 'Jimmy', date: '2026-03-01', montant: 45, statut: 'apayer' },
  { prenom: 'Jimmy', date: '2026-07-01', montant: 68, statut: 'payee' },
  { prenom: 'jimmy', date: '2026-09-01', montant: 90, statut: 'apayer' }, // minuscule → doit matcher
  { prenom: 'Sergio', date: '2026-02-01', montant: 30, statut: 'apayer' },
  { prenom: 'Jimmy', date: '2025-05-01', montant: 50, statut: 'apayer' }, // 2025 → exclu par période 2026
];
const VEHICULES = [
  { immat: 'AA-001-AA', marque: 'BYD', modele: 'Seal', carburant: 'Électrique', chauffeur: 'Jimmy Fallon' },
  { immat: 'AA-002-AA', marque: 'Tesla', modele: 'Model 3', carburant: 'Électrique', chauffeur: 'Sergio Leone' },
  { immat: 'AA-003-AA', marque: 'Renault', modele: 'Clio', carburant: 'Essence', chauffeur: 'Jimmy Fallon' },
  { immat: 'AA-004-AA', marque: 'Peugeot', modele: '308', carburant: 'Diesel', chauffeur: 'Paul' },
  { immat: 'AA-005-AA', marque: 'Toyota', modele: 'Yaris', carburant: 'Essence / Hybride', chauffeur: 'Paul' },
];
const FACTURES = [
  { fournisseur: 'Total', date: '2026-04-01', montantTTC: 100 },
  { fournisseur: 'DKV', date: '2026-08-01', montantTTC: 200 },
  { fournisseur: 'Total', date: '2025-04-01', montantTTC: 999 }, // 2025 → exclu
  { type: 'sinistre', date: '2026-03-01', montantTTC: 500, vehiculeImmat: 'AA-001-AA' }, // véhicule de Jimmy
  { type: 'sinistre', date: '2026-06-01', montantTTC: 300, vehiculeImmat: 'AA-003-AA' }, // véhicule de Jimmy
  { type: 'sinistre', date: '2025-01-01', montantTTC: 200, vehiculeImmat: 'AA-001-AA' }, // 2025 → exclu
  { type: 'sinistre', date: '2026-02-01', montantTTC: 100, vehiculeImmat: 'AA-002-AA' }, // Sergio
];
let CONDS = [{ name: 'Jimmy Fallon' }, { name: 'Sergio Leone' }, { name: 'Paul Durand' }];

const FP = {
  normPrenom, montantDu: a => Number(a.montant) || 0,
  estAPayer: a => (a.statut || '') === 'apayer',
  estPayee: a => /pay/.test(a.statut || ''),
  dedupeFactures: l => l,
  coutFactureExploit: f => !['leasing', 'sinistre', 'achat', 'cession'].includes(String((f && f.type) || '').toLowerCase()),
  immatEq: (x, y) => norm(x) === norm(y),
  vehByImmat: imm => VEHICULES.find(v => norm(v.immat) === norm(imm)) || null,
  coutSinistre: f => Number(f.montantTTC) || 0,
  conducteursTous: () => CONDS,
  conducteurs: { displayName: c => c.name || c.nom || '' },
  buildAlertes: () => [],
  assistant: {
    _norm: norm,
    _actifs: () => VEHICULES,
    _data: () => ({ amendes: AMENDES, factures: FACTURES, conducteurs: CONDS, vehicules: VEHICULES }),
    _periode: (n) => (/mois dernier/.test(n) ? { from: new Date(2026, 10, 1), to: new Date(2026, 10, 30, 23, 59), label: 'mois dernier' } : null),
    _dansPeriode: (date, per) => { if (!date || !per) return false; const d = new Date(date); return d >= per.from && d <= per.to; },
  },
};
new Function('FP', block)(FP);
const A = FP.assistant;

let ok = 0, ko = 0;
const test = (n, fn) => { try { fn(); ok++; } catch (e) { ko++; console.error('  ❌ ' + n + '\n     ' + (e.message || e)); } };

test('amendes de Jimmy en 2026 → 3 amendes (PAS le total flotte), filtre appliqué', () => {
  const r = A._toolAmendes({ conducteur: 'Jimmy', periode: '2026' });
  assert.strictEqual(r.count, 3);                 // les 3 Jimmy de 2026 (pas 4, pas 5, pas la flotte)
  assert.strictEqual(r.montant_du_eur, 203);      // 45+68+90
  assert.strictEqual(r.filtres.conducteur, 'Jimmy Fallon');
  assert.strictEqual(r.filtres.periode, '2026');
});

test('amendes de Jimmy À PAYER en 2026 → 2 (statut appliqué en plus du conducteur)', () => {
  const r = A._toolAmendes({ conducteur: 'Jimmy', statut: 'apayer', periode: '2026' });
  assert.strictEqual(r.count, 2);                 // 45 + 90
  assert.strictEqual(r.montant_du_eur, 135);
});

test('amendes SANS conducteur → toute la flotte (5)', () => {
  const r = A._toolAmendes({});
  assert.strictEqual(r.count, 5);
});

test('conducteur inconnu → 0 amende (filtre non supprimé silencieusement)', () => {
  const r = A._toolAmendes({ conducteur: 'Zorro' });
  assert.strictEqual(r.count, 0);
});

test('conducteur AMBIGU (deux « Jimmy ») → demande une précision, pas de résultat', () => {
  CONDS = [{ name: 'Jimmy Fallon' }, { name: 'Jimmy Neutron' }, { name: 'Sergio Leone' }];
  const r = A._toolAmendes({ conducteur: 'Jimmy', periode: '2026' });
  assert.strictEqual(r.ambigu, true);
  assert.ok(Array.isArray(r.candidats) && r.candidats.length === 2);
  CONDS = [{ name: 'Jimmy Fallon' }, { name: 'Sergio Leone' }]; // restore
});

test('montant des FACTURES en 2026 → total TTC des 2 factures 2026 (exclut 2025)', () => {
  const r = A._toolFactures({ periode: '2026' });
  assert.strictEqual(r.count, 2);
  assert.strictEqual(r.total_ttc_eur, 300);       // 100 + 200 (pas 999)
});

test('factures d’un fournisseur (Total) en 2026 → 1 facture, 100 €', () => {
  const r = A._toolFactures({ fournisseur: 'Total', periode: '2026' });
  assert.strictEqual(r.count, 1);
  assert.strictEqual(r.total_ttc_eur, 100);
});

// --- Nouveaux outils (couverture élargie) ---
test('véhicules ÉLECTRIQUES → 2 (motorisation ≠ marque)', () => {
  const r = A._toolVehicules({ energie: 'electrique' });
  assert.strictEqual(r.count, 2);
  assert.strictEqual(r.filtres.motorisation, 'electrique');
});

test('véhicules DIESEL → 1', () => {
  assert.strictEqual(A._toolVehicules({ energie: 'diesel' }).count, 1);
});

test('motorisations DISTINCTES → 4 (électrique, essence, diesel, hybride)', () => {
  const r = A._toolDistinct({ champ: 'motorisation' });
  assert.strictEqual(r.nb_distinct, 4);
});

test('marques DISTINCTES → 5', () => {
  assert.strictEqual(A._toolDistinct({ champ: 'marque' }).nb_distinct, 5);
});

test('sinistres de Jimmy en 2026 → 2 (ses véhicules), reste 800 € (pas la flotte)', () => {
  const r = A._toolSinistres({ conducteur: 'Jimmy', periode: '2026' });
  assert.strictEqual(r.count, 2);                 // AA-001 + AA-003 en 2026
  assert.strictEqual(r.reste_a_charge_eur, 800);  // 500 + 300
});

test('sinistres 2026 toute la flotte → 3 (exclut 2025)', () => {
  assert.strictEqual(A._toolSinistres({ periode: '2026' }).count, 3); // 500+300+100
});

test('dépenses par fournisseur en 2026 → DKV 200 puis Total 100 (sinistres sans fournisseur exclus)', () => {
  const r = A._toolDepenses({ par: 'fournisseur', periode: '2026' });
  assert.strictEqual(r.par, 'fournisseur');
  assert.deepStrictEqual(r.classement, [{ cle: 'DKV', total_eur: 200 }, { cle: 'Total', total_eur: 100 }]);
});

if (ko) { console.error('\nassistant-tools: ' + ok + ' OK, ' + ko + ' KO'); process.exit(1); }
console.log('✅ assistant-tools : ' + ok + ' assertions OK');
