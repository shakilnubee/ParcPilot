-- 2026-12-22 — DURCISSEMENT RLS : la branche « voir toutes les sociétés » = CEO UNIQUEMENT.
-- ============================================================================================
-- CONTEXTE (incident chez une société cliente) : toutes les policies tenant_* ouvrent les données inter-sociétés
-- via `fp_is_admin()`, qui renvoie `profiles.is_admin`. Or `is_admin=true` doit désigner le SEUL
-- CEO (super-admin, societe IS NULL), pas un admin CLIENT. Si un admin client était mis par erreur
-- à `is_admin=true`, il lirait TOUTES les sociétés. Aujourd'hui aucun compte n'est dans ce cas
-- (seul le CEO a is_admin=true + societe=null), donc ce durcissement ne CHANGE RIEN au comportement
-- actuel — il FERME le risque latent.
--
-- CORRECTIF : nouvelle fonction `fp_is_ceo()` = (is_admin ET societe IS NULL), et remplacement de
-- `fp_is_admin()` par `fp_is_ceo()` dans la branche « voir tout » de TOUTES les policies d'isolation
-- par société. `fp_is_admin()` est CONSERVÉ tel quel là où il désigne un privilège d'administration
-- légitime non lié à l'isolation des données client (table messages / support_messages).
--
-- Idempotent (rejouable à chaque mise à jour de PR sur le staging) : chaque policy est recréée à
-- l'identique de sa forme actuelle (mêmes colonnes/rôles/commandes), seul `fp_is_admin()` → `fp_is_ceo()`.
-- Chaque recréation est gardée par to_regclass (ne casse pas si une table manque sur un environnement).
--
-- ROLLBACK : rejouer cette migration en remplaçant `fp_is_ceo()` par `fp_is_admin()` dans les policies
--            (les définitions ci-dessous), puis `drop function if exists public.fp_is_ceo();`.
-- ============================================================================================

-- 1) Garde CEO : vrai super-admin = is_admin ET aucune société (societe IS NULL).
create or replace function public.fp_is_ceo()
  returns boolean
  language sql
  stable
  security definer
  set search_path to 'public'
as $function$
  select coalesce((select is_admin and societe is null from public.profiles where id = auth.uid()), false)
$function$;

grant execute on function public.fp_is_ceo() to authenticated;

-- 2) Recréation des policies tenant_* : `fp_is_admin()` → `fp_is_ceo()` dans la branche « voir tout ».
do $mig$
declare
  t text;
  -- forme UNIFORME : FOR ALL, TO authenticated, USING = WITH CHECK = (CEO OR société du profil).
  q constant text := 'fp_is_ceo() OR (COALESCE(societe, ''PXP''::text) = fp_societe())';
begin
  -- 2a) 26 tables à forme uniforme (FOR ALL / authenticated / COALESCE(societe,'PXP') = fp_societe()).
  foreach t in array array[
    'amendes','app_settings_history','conducteurs','controle_findings','declarations_conducteur',
    'documents','dossiers_achat','driver_absences','edl_signatures','emprunts','factures','interventions',
    'km_qr','km_requests','lease_contracts','lease_overrides','offres_achat','push_subscriptions',
    'qr_scans','reservations','settings_items','total_conso','total_conso_tx','ulys_conso',
    'vehicle_assignments','vehicules'
  ] loop
    if to_regclass('public.' || quote_ident(t)) is not null then
      execute format('drop policy if exists tenant_%1$s on public.%1$I', t);
      execute format('create policy tenant_%1$s on public.%1$I for all to authenticated using (%2$s) with check (%2$s)', t, q);
    end if;
  end loop;

  -- 2b) app_settings : clé par `id` (= la société), pas par colonne `societe`.
  if to_regclass('public.app_settings') is not null then
    drop policy if exists tenant_app_settings on public.app_settings;
    create policy tenant_app_settings on public.app_settings for all to authenticated
      using (fp_is_ceo() OR (id = fp_societe())) with check (fp_is_ceo() OR (id = fp_societe()));
  end if;

  -- 2c) onboarding_events : même forme COALESCE mais rôle PUBLIC (pas de TO authenticated).
  if to_regclass('public.onboarding_events') is not null then
    drop policy if exists tenant_onboarding_events on public.onboarding_events;
    execute 'create policy tenant_onboarding_events on public.onboarding_events for all using (' || q || ') with check (' || q || ')';
  end if;

  -- 2d) scans : rôle PUBLIC, égalité stricte (pas de COALESCE).
  if to_regclass('public.scans') is not null then
    drop policy if exists tenant_scans on public.scans;
    create policy tenant_scans on public.scans for all
      using (fp_is_ceo() OR (societe = fp_societe())) with check (fp_is_ceo() OR (societe = fp_societe()));
  end if;

  -- 2e) gmail_a_verifier : 2 policies séparées (lecture + mise à jour).
  if to_regclass('public.gmail_a_verifier') is not null then
    drop policy if exists tenant_gmail_a_verifier_read on public.gmail_a_verifier;
    execute 'create policy tenant_gmail_a_verifier_read on public.gmail_a_verifier for select to authenticated using (' || q || ')';
    drop policy if exists tenant_gmail_a_verifier_update on public.gmail_a_verifier;
    execute 'create policy tenant_gmail_a_verifier_update on public.gmail_a_verifier for update to authenticated using (' || q || ') with check (' || q || ')';
  end if;

  -- 2f) compteurs de quota : lecture seule.
  if to_regclass('public.google_api_usage') is not null then
    drop policy if exists tenant_google_api_usage on public.google_api_usage;
    execute 'create policy tenant_google_api_usage on public.google_api_usage for select to authenticated using (' || q || ')';
  end if;
  if to_regclass('public.ia_usage') is not null then
    drop policy if exists tenant_ia_usage on public.ia_usage;
    execute 'create policy tenant_ia_usage on public.ia_usage for select to authenticated using (' || q || ')';
  end if;

  -- 2g) audit_log : lecture + insertion par société ; suppression réservée au CEO.
  if to_regclass('public.audit_log') is not null then
    drop policy if exists audit_read on public.audit_log;
    execute 'create policy audit_read on public.audit_log for select to authenticated using (' || q || ')';
    drop policy if exists audit_insert on public.audit_log;
    execute 'create policy audit_insert on public.audit_log for insert to authenticated with check (' || q || ')';
    drop policy if exists audit_delete on public.audit_log;
    create policy audit_delete on public.audit_log for delete to authenticated using (fp_is_ceo());
  end if;
end $mig$;

-- NOTE : messages / support_messages conservent VOLONTAIREMENT `fp_is_admin()` (privilège
-- d'administration du canal de support, pas une isolation de données client par société).
