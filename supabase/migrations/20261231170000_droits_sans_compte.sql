-- Ce qui est joignable SANS COMPTE : le strict nécessaire (demande du 31/12/2026).
-- Aucune donnée modifiée. Rejouable. À appliquer en production seulement avec accord, après la sauvegarde.
--
-- Restent ouverts sans compte, exprès :
--   • vehicule_public_par_plaque(plaque) : la fiche publique du QR (un véhicule à la fois, sans conducteur ni donnée personnelle) ;
--   • l'ajout dans « prospects » : le formulaire de contact du site (protégé par trg_prospects_antispam).
-- Les autres pages publiques (réservation, offre d'achat, signature, espace QR) passent par les fonctions serveur, qui gardent tous leurs droits.

-- 1) Fonctions internes : plus rien d'exécutable sans compte, sauf la fiche publique du QR.
do $m$
declare f record;
begin
  for f in select p.oid::regprocedure::text as sig, p.prorettype = 'trigger'::regtype as declencheur, p.prosecdef as definer
             from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname <> 'vehicule_public_par_plaque'
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')   -- jamais les fonctions d'une extension
              and (p.proname like 'fp\_%' or p.proname in ('app_settings_touch', 'gmail_connexions_touch'))
  loop
    -- Un compte connecté garde EXACTEMENT ce qu'il avait, sauf les déclencheurs : la base les lance elle-même, personne ne les appelle.
    if has_function_privilege('authenticated', f.sig, 'execute') and not f.declencheur then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    if has_function_privilege('service_role', f.sig, 'execute') then execute format('grant execute on function %s to service_role', f.sig); end if;
    execute format('revoke execute on function %s from public, anon', f.sig);
    if f.declencheur then execute format('revoke execute on function %s from authenticated', f.sig); end if;
  end loop;
end $m$;

-- 2) Chemin de recherche fixé (sinon un objet du même nom dans un autre schéma pourrait être pris à la place).
do $m$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('app_settings_touch', 'fp_conducteur_identite', 'fp_element_collection_ok', 'fp_norm_identite', 'gmail_connexions_touch')
  loop execute format('alter function %s set search_path to ''public''', f); end loop;
end $m$;

-- 3) Tables : sans compte, plus aucun droit, sauf envoyer le formulaire de contact. (Les règles par société le bloquaient déjà : c'est une 2e serrure.)
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant insert on public.prospects to anon;
-- Compte connecté : ni vider une table, ni y poser un déclencheur (les règles par société ne s'appliquent pas à « truncate »).
revoke truncate, trigger, references on all tables in schema public from authenticated;

-- 4) Deux anciennes règles visaient « tout le monde » : elles visent les comptes connectés. Le contenu des règles ne change pas.
do $m$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'scans' and policyname = 'tenant_scans') then
    alter policy tenant_scans on public.scans to authenticated; end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'onboarding_events' and policyname = 'tenant_onboarding_events') then
    alter policy tenant_onboarding_events on public.onboarding_events to authenticated; end if;
end $m$;

-- 5) Tables réservées au serveur : le refus est écrit noir sur blanc (avant : aucune règle, donc refus implicite).
do $m$
declare t text;
begin
  foreach t in array array['gmail_connexions', 'gmail_traites', 'push_log'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists serveur_seulement on public.%I', t);
    execute format('create policy serveur_seulement on public.%I for all to anon, authenticated using (false) with check (false)', t);
  end loop;
end $m$;

-- 6) Prochaines tables et fonctions : fermées sans compte dès leur création.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon;
-- (PostgreSQL ouvre toute nouvelle fonction à « public » ; le fermer d'office toucherait aussi les extensions. C'est tests/securite/roles.sql qui refuse une fonction oubliée.)

-- Retour arrière :
-- grant execute on all functions in schema public to anon, authenticated;   -- puis : revoke execute on function public.fp_ia_consommer(text,integer,bigint), public.fp_quota_consommer(text,text,integer,bigint) from anon, authenticated;
-- grant all on all tables in schema public to anon, authenticated; grant all on all sequences in schema public to anon;
-- revoke select on public.vehicules_public from anon;   -- la vue était déjà fermée avant cette migration
-- alter policy tenant_scans on public.scans to public; alter policy tenant_onboarding_events on public.onboarding_events to public;
-- drop policy serveur_seulement on public.gmail_connexions; drop policy serveur_seulement on public.gmail_traites; drop policy serveur_seulement on public.push_log;
-- alter default privileges in schema public grant all on tables to anon; alter default privileges in schema public grant all on sequences to anon;
-- alter default privileges in schema public grant execute on functions to anon;
