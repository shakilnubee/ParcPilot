-- ============================================================================
--  IA — Plafond de consommation des scans par société (garde-fou de coût)
-- ============================================================================
--  But : empêcher une facture Claude/OpenAI qui « s'emballe » (boucle, abus,
--  import massif inattendu). On compte, par SOCIÉTÉ et par MOIS, chaque lecture
--  IA d'un document (scan explicite OU extraction de plaque dans un mail), et on
--  COUPE net quand le plafond mensuel de la société est atteint (100 %). Alerte
--  d'affichage à 80 % (côté client). Le plafond par défaut (1000) est appliqué
--  par l'Edge Function ; une société peut le relever (réglage CEO, app_settings).
--
--  Ce fichier crée (calqué EXACTEMENT sur google_api_usage / fp_quota_consommer,
--  source unique de la plomberie de comptage — même structure, même isolation) :
--    • la table ia_usage : 1 ligne = (société, mois AAAA-MM) → compteur de scans IA
--      consommés, isolée par société (RLS identique aux autres tables), LECTURE
--      SEULE côté client (affichage conso) ;
--    • la fonction fp_ia_consommer(société, unités, plafond) : en UNE transaction
--      (verrou par société+mois), vérifie le plafond AVANT de compter, incrémente
--      seulement si autorisé, et renvoie l'état (compteur, plafond, %, autorisé,
--      suspendu). SECURITY DEFINER, réservée au service_role (appelée uniquement
--      par les Edge Functions scan-doc / gmail-actions, jamais par le client).
--
--  ⚠️ DIFFÉRENCE avec le quota Google : ici la coupure est à 100 % du plafond (le
--  plafond EST le budget voulu), et si aucun plafond n'est connu (null/0) on
--  AUTORISE (fail-OPEN) — un garde-fou de coût ne doit JAMAIS casser le scan si la
--  configuration est absente. (Google, lui, coupe à 90 % et fail-CLOSED pour ne
--  jamais payer sans l'avoir décidé.)
--
--  ⚠️ Écriture SEULEMENT via la fonction (service_role). Le client LIT la table
--  (RLS par société) pour afficher la conso ; il ne peut pas la modifier.
--  Aucune donnée existante touchée. Idempotent. À TESTER d'abord sur le staging
--  (appliqué automatiquement par la CI sur toute PR), appliqué en PRODUCTION
--  seulement avec accord explicite, après sauvegarde vérifiée (cf. JOURNAL.md).
-- ============================================================================

begin;

create table if not exists public.ia_usage (
  id              bigint generated always as identity primary key,
  societe         text not null,            -- = app_settings.id (la société)
  periode         text not null,            -- mois UTC au format 'AAAA-MM'
  compteur        bigint not null default 0,-- scans IA consommés ce mois
  plafond         bigint,                   -- plafond mensuel appliqué au dernier comptage (info d'affichage)
  suspendu        boolean not null default false,  -- true dès que la coupure 100 % est atteinte
  suspendu_raison text,
  updated_at      timestamptz not null default now(),
  unique (societe, periode)
);
create index if not exists ia_usage_soc_periode_idx on public.ia_usage (societe, periode);

grant select on public.ia_usage to authenticated;   -- LECTURE SEULE (affichage conso)
revoke insert, update, delete on public.ia_usage from authenticated;
revoke all on public.ia_usage from anon;
alter table public.ia_usage enable row level security;

drop policy if exists tenant_ia_usage on public.ia_usage;
create policy tenant_ia_usage on public.ia_usage
  for select to authenticated
  using (fp_is_admin() or coalesce(societe, 'PXP') = fp_societe());

-- Consomme des unités de quota IA de façon atomique et renvoie la décision.
--  • p_unites  = nombre de scans de CET appel (en général 1).
--  • p_plafond = plafond mensuel de la société (fourni par l'Edge Function depuis
--    app_settings, JAMAIS par le navigateur → un client ne peut pas relever son
--    propre plafond via l'API).
--  COUPURE = 100 % du plafond : si (compteur + unités) le dépasse, on n'incrémente
--  PAS et on renvoie autorise = false (le scan n'aura pas lieu). Le verrou
--  consultatif par (société, mois) sérialise les appels simultanés → pas de
--  dépassement par course entre deux scans en parallèle.
--  FAIL-OPEN : plafond null/0 (non configuré) → on AUTORISE et on compte quand même
--  (traçabilité), sans jamais bloquer.
create or replace function public.fp_ia_consommer(
    p_societe text, p_unites integer, p_plafond bigint)
  returns table (compteur bigint, plafond bigint, pct numeric, autorise boolean, suspendu boolean)
  language plpgsql
  security definer
  set search_path = public
as $$
declare
  v_periode  text := to_char((now() at time zone 'utc'), 'YYYY-MM');
  v_unites   integer := greatest(coalesce(p_unites, 1), 1);
  v_plafond  bigint := nullif(p_plafond, 0);
  v_actuel   bigint := 0;
  v_ok       boolean;
  v_susp     boolean;
begin
  if coalesce(p_societe, '') = '' then
    -- Pas de société identifiée : fail-OPEN (on ne bloque pas un scan faute de contexte), sans compter.
    return query select 0::bigint, v_plafond, null::numeric, true, false;
    return;
  end if;

  perform pg_advisory_xact_lock(hashtext('fp_ia:' || p_societe || ':' || v_periode));

  select u.compteur into v_actuel
    from public.ia_usage u
   where u.societe = p_societe and u.periode = v_periode;
  v_actuel := coalesce(v_actuel, 0);

  -- Décision : plafond inconnu → autorisé (fail-open). Sinon coupure à 100 %.
  if v_plafond is null then
    v_ok := true;
  else
    v_ok := (v_actuel + v_unites) <= v_plafond;
  end if;
  v_susp := (v_plafond is not null) and ((v_actuel + v_unites) > v_plafond);

  if v_ok then
    insert into public.ia_usage as u (societe, periode, compteur, plafond, suspendu, suspendu_raison, updated_at)
    values (p_societe, v_periode, v_unites, v_plafond, false, null, now())
    on conflict (societe, periode) do update
      set compteur = u.compteur + v_unites,
          plafond  = coalesce(v_plafond, u.plafond),
          suspendu = false,
          suspendu_raison = null,
          updated_at = now()
    returning u.compteur into v_actuel;
  else
    -- Coupure : on marque suspendu (sans incrémenter) pour l'afficher dans Parc Pilot.
    insert into public.ia_usage as u (societe, periode, compteur, plafond, suspendu, suspendu_raison, updated_at)
    values (p_societe, v_periode, v_actuel, v_plafond, true, 'Plafond mensuel de scans IA atteint', now())
    on conflict (societe, periode) do update
      set plafond = coalesce(v_plafond, u.plafond),
          suspendu = true,
          suspendu_raison = 'Plafond mensuel de scans IA atteint',
          updated_at = now()
    returning u.compteur into v_actuel;
  end if;

  return query select
    v_actuel,
    v_plafond,
    case when v_plafond is null or v_plafond = 0 then null else round((v_actuel::numeric / v_plafond) * 100, 1) end,
    v_ok,
    v_susp;
end $$;

revoke all on function public.fp_ia_consommer(text, integer, bigint) from public, anon, authenticated;
grant execute on function public.fp_ia_consommer(text, integer, bigint) to service_role;

commit;

-- Vérification
select 'table : RLS active' as quoi, relrowsecurity::text as valeur from pg_class where oid = 'public.ia_usage'::regclass
union all
select 'table : anon peut lire', has_table_privilege('anon', 'public.ia_usage', 'select')::text
union all
select 'table : connecté peut lire / écrire',
       has_table_privilege('authenticated', 'public.ia_usage', 'select')::text || ' / ' ||
       has_table_privilege('authenticated', 'public.ia_usage', 'insert')::text
union all
select 'fonction : anon / connecté / service_role',
       has_function_privilege('anon', 'public.fp_ia_consommer(text, integer, bigint)', 'execute')::text || ' / ' ||
       has_function_privilege('authenticated', 'public.fp_ia_consommer(text, integer, bigint)', 'execute')::text || ' / ' ||
       has_function_privilege('service_role', 'public.fp_ia_consommer(text, integer, bigint)', 'execute')::text;

-- ============================================================================
--  RETOUR ARRIÈRE (les Edge Functions scan-doc / gmail-actions sont fail-open : si
--  la fonction/table disparaît, le scan continue sans plafond — rien ne casse) :
--    drop function if exists public.fp_ia_consommer(text, integer, bigint);
--    drop table if exists public.ia_usage;   -- ⚠️ seulement si le suivi n'est plus voulu
-- ============================================================================
