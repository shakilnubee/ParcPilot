-- 2026-12-22 — FACTURES : types d'intervention multiples par facture (Lot 0 du chantier Factures/Scan).
-- ============================================================================================
-- Ajoute une colonne jsonb `interventions` sur `factures` : liste des interventions détaillées
-- d'une facture d'entretien/réparation, chaque élément de la forme
--   { "type": "revision", "libelle": "Vidange + filtres", "montantHT": 120.0, "montantTTC": 144.0 }
-- Le `type` principal de la facture (entretien/réparation/carburant/...) reste INCHANGÉ dans la
-- colonne `type` : `interventions` ne fait que DÉTAILLER une facture d'entretien/réparation.
--
-- Purement ADDITIF, nullable, SANS valeur par défaut (aucune réécriture des 501 lignes existantes).
-- Rétro-compatible : une facture sans détail garde `interventions = NULL`, lu comme [] côté client
-- (helper FP.factureInterventions). Idempotent (rejouable à chaque mise à jour de PR sur staging).
--
-- Rollback :
--   alter table public.factures drop column if exists interventions;
-- ============================================================================================

alter table public.factures
  add column if not exists interventions jsonb;

comment on column public.factures.interventions is
  'Lot 0 Factures/Scan — liste jsonb des interventions détaillées [{type,libelle?,montantHT?,montantTTC?}]. NULL/[] = aucun détail. Le type principal reste dans factures.type.';
