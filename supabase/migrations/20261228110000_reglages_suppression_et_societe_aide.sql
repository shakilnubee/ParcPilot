-- =====================================================================================
-- 1) app_settings : la suppression d'une ligne de réglages est réservée au CEO.
--    Aucun écran ni aucune fonction serveur ne supprime cette ligne ; service_role inchangé.
--    Règle RESTRICTIVE : elle s'ajoute à tenant_app_settings, sans la modifier.
--
-- 2) messages (« Aide & questions ») : la partie appliquée le 28/12 à 10:12 UTC redéfinissait fp_support_demande_before().
--    RETIRÉE de ce fichier : 20261228190000_droits_par_role.sql l'a remplacée le même jour par une version plus stricte.
--    La rejouer ici, après elle, l'affaiblirait.
--
-- Aucune donnée existante n'est modifiée. Idempotent.
--
-- RETOUR ARRIÈRE :
--   drop policy if exists app_settings_suppression_ceo on public.app_settings;
-- =====================================================================================

drop policy if exists app_settings_suppression_ceo on public.app_settings;
create policy app_settings_suppression_ceo on public.app_settings
  as restrictive for delete to authenticated
  using (public.fp_is_ceo());
