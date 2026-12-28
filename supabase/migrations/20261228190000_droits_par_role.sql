-- 2026-12-28 — DROITS PAR RÔLE : ce que l'écran réserve à l'admin ou au CEO est aussi refusé par la base (avant, un appel direct passait).
--
-- 1) réglages : la garde du gestionnaire couvre toute la configuration, la création de la ligne aussi ; quatre clés ne changent que par le CEO
--    (domaine d'envoi, archivage, anciennes listes de sociétés) ; un lien public ne peut pas reprendre le jeton d'une autre société ;
-- 2) historique des réglages : lecture seule (c'est la copie de secours, remplie par la base elle-même) ;
-- 3) prospects : l'adresse e-mail ne suffit plus, il faut être CEO ;
-- 4) conducteurs : le contrôle de doublon ne répond plus à qui n'a pas accès à la société (il révélait qui y est salarié) ;
-- 5) journal et support : l'auteur et l'heure viennent du compte connecté, pas du navigateur.
--
-- AUCUNE donnée modifiée. Rejouable. Les écritures du serveur (sans utilisateur) passent comme avant.
-- NE PAS ajouter à la garde : prestataires (garages), assureurs, assuranceContrat, groupesHidden, groupeOrder, ventesToken — un gestionnaire les écrit normalement.
-- RETOUR ARRIÈRE : rejouer 20261103140000 (garde), 20261203160000 (conducteurs), 20261201140000 (support), et :
--   drop policy tenant_app_settings_history on public.app_settings_history; create policy tenant_app_settings_history on public.app_settings_history for all to authenticated
--     using (fp_is_ceo() or coalesce(societe,'PXP') = fp_societe()) with check (fp_is_ceo() or coalesce(societe,'PXP') = fp_societe());
--   drop trigger if exists trg_audit_auteur on public.audit_log; et retirer « public.fp_is_ceo() and » des trois règles de prospects.

begin;
set local lock_timeout = '5s';

-- Un rôle vide ou inconnu n'est plus pris pour un admin.
create or replace function public.fp_role() returns text language sql stable security definer set search_path to 'public' as $$
  select case when p.is_admin then 'ceo' when p.role in ('admin', 'gestionnaire') then p.role else 'aucun' end
  from (select 1) x left join public.profiles p on p.id = auth.uid()
$$;

create or replace function public.fp_guard_app_settings_config() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  avant jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else coalesce(old.data, '{}'::jsonb) end;
  apres jsonb := coalesce(new.data, '{}'::jsonb);
  k text;
  config text[] := array['societe', 'groupes', 'notif', 'pleinSeuilAnormal', 'customFields', 'docRequis', 'automations',
    'portail', 'loueurs', 'tfSeuils', 'aen', 'aenBareme', 'aenOfficiel', 'proprietaires', 'iaPlafondMensuel', 'iaPlafond', 'reservationToken', 'reservablesCfg',
    'prestatairesPerso', 'prestatairesNatifs', 'prestatairesAlias', 'prestataireCarte', 'prestataireBadge', 'prestataireSanef'];
begin
  if auth.uid() is null or public.fp_is_ceo() then return new; end if;   -- serveur, ou CEO

  foreach k in array array['archivee', 'societes', 'societesDeleted'] loop
    if (avant -> k) is distinct from (apres -> k) then raise exception 'Réglage (%) réservé à Parc Pilot.', k using errcode = '42501'; end if;
  end loop;
  if coalesce(btrim(avant #>> '{profil,mailDomaineEnvoi}'), '') is distinct from coalesce(btrim(apres #>> '{profil,mailDomaineEnvoi}'), '') then
    raise exception 'Le domaine d''envoi des e-mails est réservé à Parc Pilot.' using errcode = '42501';
  end if;
  foreach k in array array['reservationToken', 'ventesToken'] loop
    if coalesce(apres ->> k, '') <> '' and (avant ->> k) is distinct from (apres ->> k)
       and exists (select 1 from public.app_settings a where a.id <> new.id and a.data ->> k = apres ->> k) then
      raise exception 'Ce lien public existe déjà.' using errcode = '42501';
    end if;
  end loop;

  if public.fp_role() in ('admin', 'ceo') then return new; end if;

  foreach k in array config loop
    -- À la création de la ligne, le nom seul de la société est accepté.
    if tg_op = 'INSERT' and k = 'societe' and coalesce(apres -> k, '{}'::jsonb) - 'nom' = '{}'::jsonb then continue; end if;
    if (avant -> k) is distinct from (apres -> k) then
      raise exception 'Configuration societe (%) reservee a l''administrateur.', k using errcode = '42501';
    end if;
  end loop;
  -- logoUrl = adresse de la copie du logo, refaite à l'envoi d'un e-mail (geste permis au gestionnaire).
  if (coalesce(avant -> 'profil', '{}'::jsonb) - 'logoUrl') is distinct from (coalesce(apres -> 'profil', '{}'::jsonb) - 'logoUrl') then
    raise exception 'Configuration societe (profil) reservee a l''administrateur.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_app_settings_config on public.app_settings;
create trigger trg_guard_app_settings_config before insert or update on public.app_settings for each row execute function public.fp_guard_app_settings_config();

drop policy if exists tenant_app_settings_history on public.app_settings_history;
create policy tenant_app_settings_history on public.app_settings_history for select to authenticated using (fp_is_ceo() or coalesce(societe, 'PXP') = fp_societe());

do $mig$ begin
  if to_regclass('public.prospects') is not null then
    drop policy if exists prospects_select_owner on public.prospects;
    drop policy if exists prospects_update_owner on public.prospects;
    drop policy if exists prospects_delete_owner on public.prospects;
    create policy prospects_select_owner on public.prospects for select to authenticated using (public.fp_is_ceo() and lower(auth.jwt() ->> 'email') = any (array['shakil.nubee@projectxparis.fr', 'jis.nubee@gmail.com']));
    create policy prospects_update_owner on public.prospects for update to authenticated using (public.fp_is_ceo() and lower(auth.jwt() ->> 'email') = any (array['shakil.nubee@projectxparis.fr', 'jis.nubee@gmail.com']));
    create policy prospects_delete_owner on public.prospects for delete to authenticated using (public.fp_is_ceo() and lower(auth.jwt() ->> 'email') = any (array['shakil.nubee@projectxparis.fr', 'jis.nubee@gmail.com']));
  end if;
end $mig$;

create or replace function public.fp_conducteur_nom_unique() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare new_ident text; old_ident text; clash record;
begin
  -- Pas d'accès à cette société : aucun indice, la règle d'accès refusera l'écriture juste après.
  if auth.role() = 'anon' or (auth.uid() is not null and not public.fp_is_ceo() and new.societe is distinct from public.fp_societe()) then return new; end if;
  new_ident := public.fp_conducteur_identite(new.prenom, new.name, new.nom);
  if new_ident is null or new_ident = '' then return new; end if;
  if tg_op = 'UPDATE' then
    old_ident := public.fp_conducteur_identite(old.prenom, old.name, old.nom);
    if new_ident = old_ident and new.societe is not distinct from old.societe then return new; end if;
  end if;
  select c.key, c.name, c.nom into clash from public.conducteurs c
    where c.id <> new.id and c.societe is not distinct from new.societe
      and public.fp_conducteur_identite(c.prenom, c.name, c.nom) = new_ident limit 1;
  if found then
    raise exception 'PP_CONDUCTEUR_DOUBLON: un autre conducteur de cette société porte déjà le nom « % ». Ajoutez le nom de famille ou une initiale pour distinguer les deux profils.',
      coalesce(nullif(btrim(clash.name), ''), clash.key) using errcode = 'unique_violation';
  end if;
  return new;
end $$;

create or replace function public.fp_audit_auteur() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if auth.uid() is not null then new.ts := now(); new.user_email := coalesce(nullif(auth.jwt() ->> 'email', ''), new.user_email); end if;
  return new;
end $$;
do $mig$ begin
  if to_regclass('public.audit_log') is not null then
    drop trigger if exists trg_audit_auteur on public.audit_log;
    create trigger trg_audit_auteur before insert on public.audit_log for each row execute function public.fp_audit_auteur();
  end if;
end $mig$;

create or replace function public.fp_support_demande_before() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is not null and not public.fp_is_ceo() then
    if not coalesce(new.societe = any (public.fp_mes_societes()), false) then new.societe := public.fp_societe(); end if;
    new.email := coalesce(nullif(auth.jwt() ->> 'email', ''), (select email from public.profiles where id = auth.uid()));
    new.reponse := null; new.statut := 'nouveau'; new.last_msg_role := 'client'; new.last_msg_at := now(); new.created_at := now(); new.vu_support_at := null;
  end if;
  new.last_msg_at := coalesce(new.last_msg_at, now());
  new.last_msg_role := coalesce(new.last_msg_role, 'client');
  if new.statut is null then new.statut := 'nouveau'; end if;
  return new;
end $$;
commit;
