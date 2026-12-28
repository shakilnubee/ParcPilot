-- =====================================================================================
-- 1) app_settings : la suppression d'une ligne de réglages est réservée au CEO.
--    Aucun écran ni aucune fonction serveur ne supprime cette ligne ; service_role inchangé.
--    Règle RESTRICTIVE : elle s'ajoute à tenant_app_settings, sans la modifier.
--
-- 2) messages (« Aide & questions ») : la société d'une demande est renseignée par la base
--    selon les rattachements du compte. Une demande n'est jamais refusée ni perdue.
--    CEO et service_role : inchangés.
--
-- Aucune donnée existante n'est modifiée. Idempotent.
--
-- RETOUR ARRIÈRE :
--   drop policy if exists app_settings_suppression_ceo on public.app_settings;
--   puis rejouer fp_support_demande_before() de 20261201140000_support_messages.sql.
-- =====================================================================================

drop policy if exists app_settings_suppression_ceo on public.app_settings;
create policy app_settings_suppression_ceo on public.app_settings
  as restrictive for delete to authenticated
  using (public.fp_is_ceo());

create or replace function public.fp_support_demande_before()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  new.last_msg_at := coalesce(new.last_msg_at, now());
  new.last_msg_role := coalesce(new.last_msg_role, 'client');
  if new.statut is null then new.statut := 'nouveau'; end if;
  if auth.uid() is not null and not public.fp_is_ceo()
     and not coalesce(new.societe = any (public.fp_mes_societes()), false) then
    new.societe := public.fp_societe();
  end if;
  return new;
end
$function$;
