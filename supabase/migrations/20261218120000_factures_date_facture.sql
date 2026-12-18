-- 2026-12-18 — factures.date_facture : VRAIE date d'émission de la facture prestataire (telle que lue
-- sur le PDF), DISTINCTE de `date` qui, pour les relevés mensuels (Ulys, Total, DKV…), sert de date de
-- PÉRIODE (1er du mois de consommation) pour un affichage homogène. But : ne jamais « maquiller » une date
-- réelle pour uniformiser l'affichage — on garde la période dans `date` ET la vraie date ici.
-- Purement ADDITIF (colonne nullable) → aucune perte, aucune réécriture de données existantes.
-- Idempotent (IF NOT EXISTS) → rejouable à chaque mise à jour de PR (staging) sans effet de bord.
-- Mapping client : date_facture ↔ dateFacture (conversion snake→camel générique de FP.db, aucun override).

alter table public.factures add column if not exists date_facture date;

-- Rollback (manuel, si jamais nécessaire) :
--   alter table public.factures drop column if exists date_facture;
