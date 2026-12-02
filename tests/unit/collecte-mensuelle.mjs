// ============================================================================
//  Parc Pilot — Test de la COLLECTE MENSUELLE (supabase/functions/km-relance)
//
//  Vérifie les fonctions PURES de collecte.mjs — les MÊMES que la fonction serveur
//  (index.ts) utilise pour décider des envois, et miroir de FP.kmCollecte côté site.
//  Zéro dépendance réseau/Supabase. Usage : node tests/unit/collecte-mensuelle.mjs
// ============================================================================
import { jourCollecte, collecteStart, collecteActive, decideCollecteAction } from '../../supabase/functions/km-relance/collecte.mjs';

let ok = 0, ko = 0;
const eq = (label, got, exp) => {
  const g = JSON.stringify(got), e = JSON.stringify(exp);
  if (g === e) { ok++; } else { ko++; console.log(`❌ ${label}\n   attendu ${e}\n   obtenu  ${g}`); }
};
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const DAY = 86400000;
const atUTC = (s) => Date.parse(s);

// ── jourCollecte ──
eq('jourCollecte explicite', jourCollecte({ releveKmJourMois: 15 }), 15);
eq('jourCollecte plafonné à 28', jourCollecte({ releveKmJourMois: 31 }), 28);
eq('jourCollecte plancher 1', jourCollecte({ releveKmJourMois: 0 }), 1);
eq('jourCollecte repli = jour de releveKmDebut', jourCollecte({ releveKmDebut: '2026-09-28' }), 28);
eq('jourCollecte défaut 1', jourCollecte({}), 1);

// ── collecteStart ──
const now = atUTC('2026-12-02T10:00:00Z');
eq('collecteStart : 28 le plus récent ≤ auj.', iso(collecteStart({ releveKmJourMois: 28, releveKmDebut: '2026-09-28' }, now)), '2026-11-28');
eq('collecteStart : jour futur ce mois → mois précédent',
  iso(collecteStart({ releveKmJourMois: 15, releveKmDebut: '2026-01-01' }, atUTC('2026-12-02T10:00:00Z'))), '2026-11-15');
eq('collecteStart : jamais avant la date d\'activation',
  iso(collecteStart({ releveKmJourMois: 28, releveKmDebut: '2026-11-30' }, now)), '2026-11-30');

// ── collecteActive ──
eq('collecteActive avec date', collecteActive({ releveKmDebut: '2026-09-28' }), true);
eq('collecteActive sans date', collecteActive({}), false);
eq('collecteActive date vide', collecteActive({ releveKmDebut: '  ' }), false);

// ── decideCollecteAction ──
const start = atUTC('2026-11-28T00:00:00Z');
const nowMs = atUTC('2026-12-02T10:00:00Z');
const base = { collecteStartMs: start, nowMs, relanceJours: 1 };

// 1) aucune demande ce cycle → 1re demande
eq('decide: aucune demande → demande', decideCollecteAction({ ...base, reqsForVeh: [] }).action, 'demande');

// 2) demande (hors cycle) ancienne seulement → 1re demande ce cycle
eq('decide: demande ancienne (hors cycle) → demande',
  decideCollecteAction({ ...base, reqsForVeh: [{ sent_at: '2026-10-15T09:00:00Z', source: 'auto' }] }).action, 'demande');

// 3) demande envoyée ce cycle, J+1 dépassé, sans réponse → relance
eq('decide: demandé ce cycle, J+1 dépassé → relance',
  decideCollecteAction({ ...base, reqsForVeh: [{ sent_at: '2026-11-29T09:00:00Z', source: 'auto' }] }).action, 'relance');

// 4) demande envoyée aujourd'hui (J+1 pas atteint) → attente
eq('decide: demandé aujourd\'hui → attente (skip)',
  decideCollecteAction({ ...base, reqsForVeh: [{ sent_at: '2026-12-02T08:00:00Z', source: 'auto' }] }),
  { action: 'skip', reason: 'attente', days: 0 });

// 5) déjà 2 envois ce cycle (demande + relance) → ne relance plus
eq('decide: 2 envois ce cycle → relance-deja-envoyee',
  decideCollecteAction({ ...base, reqsForVeh: [
    { sent_at: '2026-11-28T09:00:00Z', source: 'auto' },
    { sent_at: '2026-11-30T09:00:00Z', source: 'relance' },
  ] }).reason, 'relance-deja-envoyee');

// 5b) un envoi AUTO + un envoi MANUEL (source null) ce cycle = 2 envois → plus de relance (anti-doublon toutes sources)
eq('decide: auto + manuel (2 envois) → relance-deja-envoyee',
  decideCollecteAction({ ...base, reqsForVeh: [
    { sent_at: '2026-11-28T09:00:00Z', source: 'auto' },
    { sent_at: '2026-11-30T09:00:00Z', source: null },
  ] }).reason, 'relance-deja-envoyee');

// 6) réponse reçue ce cycle (relevé km) → reçu (skip), même si une demande est partie
eq('decide: réponse reçue ce cycle → recu',
  decideCollecteAction({ ...base, reqsForVeh: [
    { sent_at: '2026-11-28T09:00:00Z', source: 'auto' },
    { used_at: '2026-11-30T12:00:00Z', km_recu: 12345 },
  ] }).reason, 'recu');

// 7) ⚠️ réponse reçue AVANT le cycle → NE satisfait PAS (reste dans la collecte = 1re demande)
eq('decide: relevé AVANT le cycle → pas satisfait (demande)',
  decideCollecteAction({ ...base, reqsForVeh: [
    { used_at: '2026-11-20T12:00:00Z', km_recu: 11111 },
  ] }).action, 'demande');

// 8) ⚠️ une maj facture ne passe PAS par km_requests → ne satisfait pas la collecte.
//    (On simule : AUCUNE ligne km_requests avec used_at ce cycle → demande, même si le km a « bougé » ailleurs.)
eq('decide: facture (hors km_requests) ne satisfait pas → demande',
  decideCollecteAction({ ...base, reqsForVeh: [] }).action, 'demande');

// 9) réponse reçue ce cycle SANS km_recu (null) → ne compte pas
eq('decide: used_at sans km_recu → ne satisfait pas',
  decideCollecteAction({ ...base, reqsForVeh: [{ used_at: '2026-11-30T12:00:00Z', km_recu: null }] }).action, 'demande');

// 10) relanceJours = 7 : demandé il y a 4 j → pas encore relance
eq('decide: relanceJours=7, J+4 → attente',
  decideCollecteAction({ collecteStartMs: start, nowMs, relanceJours: 7, reqsForVeh: [{ sent_at: '2026-11-29T09:00:00Z', source: 'auto' }] }).reason, 'attente');

console.log('\n' + (ko ? '❌' : '✅') + ` collecte-mensuelle : ${ok} ok, ${ko} ko`);
process.exit(ko ? 1 : 0);
