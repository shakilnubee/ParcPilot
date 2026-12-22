-- 2026-12-22 — cron_runs : lecture RÉSERVÉE AU CEO (correctif de fuite inter-sociétés — audit V2027 P0).
--
-- Contexte : la table public.cron_runs journalise les exécutions des Edge Functions (km-relance,
-- ulys-daily, task-reminders). ulys-daily écrit dans detail.badgeSnapshot la liste { badge, titulaire }
-- pour détecter un changement de titulaire d'un badge Ulys — donc des NOMS de conducteurs (PXP).
-- La policy de lecture était `using (true)` (cf. 20261104100000_cron_runs_table.sql) → TOUT compte
-- authentifié, de N'IMPORTE QUELLE société, pouvait lire ce journal (la table n'a pas de colonne société :
-- c'est un journal d'exploitation GLOBAL) et donc les noms des titulaires de badges PXP. Fuite inter-sociétés.
--
-- Correctif : réserver la LECTURE au CEO (super-admin), seul concerné par la supervision des crons.
-- Les Edge Functions continuent d'écrire via la clé service_role (bypass RLS) → la détection de
-- changement de titulaire reste intacte. Aucune policy insert/update/delete pour `authenticated`.
--
-- Idempotent (rejouable). Testé sur staging via le workflow migration-staging.
-- RETOUR ARRIÈRE : recréer la policy ouverte —
--   drop policy if exists cron_runs_read on public.cron_runs;
--   create policy cron_runs_read on public.cron_runs for select to authenticated using (true);

drop policy if exists cron_runs_read on public.cron_runs;
create policy cron_runs_read on public.cron_runs
  for select to authenticated
  using (public.fp_is_ceo());
