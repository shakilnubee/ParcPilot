-- 2026-12-21 — MULTI-SOCIÉTÉS : un compte (gestionnaire) peut gérer PLUSIEURS sociétés.
-- ============================================================================================
-- Principe de sécurité : on NE touche AUCUNE policy RLS existante des tables de données.
-- Chaque session voit TOUJOURS une seule société (profiles.societe = société ACTIVE), via les
-- policies déjà en place (fp_societe()). L'ensemble des sociétés AUTORISÉES pour un compte vit
-- dans la table user_societes, écrite UNIQUEMENT par manage-users (service_role). L'utilisateur
-- bascule sa société active avec fp_set_active_societe(), bornée à son ensemble autorisé →
-- aucune escalade possible, l'isolation inter-sociétés déjà durcie reste strictement inchangée.
--
-- Idempotent (rejouable à chaque mise à jour de PR sur le staging).
-- Rollback :
--   drop function if exists public.fp_set_active_societe(text);
--   drop function if exists public.fp_mes_societes();
--   drop table if exists public.user_societes;
-- ============================================================================================

-- 1) Table des rattachements compte ↔ sociétés autorisées (en plus de la société active du profil).
create table if not exists public.user_societes (
  user_id    uuid not null references auth.users(id) on delete cascade,
  societe    text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, societe)
);

alter table public.user_societes enable row level security;

-- Lecture : chacun voit SES propres rattachements. Écriture : AUCUNE policy pour 'authenticated'
-- → seul le service_role (manage-users) peut insérer/supprimer, comme pour profiles (anti-escalade :
-- un utilisateur ne peut pas s'ajouter une société lui-même).
drop policy if exists user_societes_self_read on public.user_societes;
create policy user_societes_self_read on public.user_societes
  for select to authenticated using (user_id = auth.uid());

-- 2) Ensemble des sociétés autorisées pour le compte connecté (société active du profil + rattachements).
--    CEO (is_admin) : renvoie un tableau VIDE — il voit déjà TOUTES les sociétés via le chemin CEO
--    existant, il n'est pas concerné par ce mécanisme.
create or replace function public.fp_mes_societes() returns text[]
  language sql security definer stable set search_path = public as
$$
  select case
    when coalesce((select is_admin from public.profiles where id = auth.uid()), false)
      then array[]::text[]
    else (
      select coalesce(array_agg(distinct s), array[]::text[]) from (
        select societe as s from public.profiles      where id = auth.uid()      and societe is not null
        union
        select societe as s from public.user_societes where user_id = auth.uid()
      ) q
    )
  end
$$;

-- 3) Bascule la société ACTIVE (profiles.societe) vers l'une des sociétés autorisées. C'est le SEUL
--    moyen pour un non-CEO de changer sa société active, et c'est borné à fp_mes_societes() → impossible
--    de pointer une société non autorisée. SECURITY DEFINER : contourne la RLS en écriture de profiles
--    (qui n'a volontairement aucune policy d'écriture), mais n'écrit QUE la colonne societe, validée.
create or replace function public.fp_set_active_societe(p_soc text) returns text
  language plpgsql security definer set search_path = public as
$$
declare v_allowed text[];
begin
  if p_soc is null or length(trim(p_soc)) = 0 then
    raise exception 'Société vide';
  end if;
  -- CEO : gère déjà toutes les sociétés via le sélecteur CEO (filtrage client) ; on ne touche pas son profil.
  if coalesce((select is_admin from public.profiles where id = auth.uid()), false) then
    return p_soc;
  end if;
  v_allowed := public.fp_mes_societes();
  if not (p_soc = any(v_allowed)) then
    raise exception 'Société non autorisée pour ce compte';
  end if;
  update public.profiles set societe = p_soc where id = auth.uid();
  return p_soc;
end
$$;

-- 4) Droits d'exécution : comptes connectés uniquement (jamais anon/public).
revoke all on function public.fp_mes_societes()            from public, anon;
revoke all on function public.fp_set_active_societe(text)  from public, anon;
grant execute on function public.fp_mes_societes()           to authenticated;
grant execute on function public.fp_set_active_societe(text) to authenticated;
