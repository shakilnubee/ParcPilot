-- DROITS PAR RÔLE, essayés dans la base elle-même (staging uniquement, voir migration-staging.yml). Tout est annulé à la fin : rien n'est gardé.
-- Comptes et sociétés inventés. Une erreur « ECHEC » = un rôle peut plus, ou moins, que prévu.
\set ON_ERROR_STOP 1
begin;
create temp table c (nom text primary key, id uuid default gen_random_uuid()); grant select on c to public;
insert into c(nom) values ('ceo'), ('adminA'), ('gestA'), ('adminB'), ('deux'), ('sans'), ('inconnu'), ('coche');
insert into auth.users(id, email) select id, 'role-' || lower(nom) || '@exemple.test' from c;
insert into public.profiles(id, email, is_admin, role, societe)
  select id, 'role-' || lower(nom) || '@exemple.test', nom = 'ceo', case when nom in ('gestA', 'deux') then 'gestionnaire' when nom = 'inconnu' then 'chauffeur' else 'admin' end, case when nom in ('ceo', 'sans') then null when nom = 'adminB' then 'ROLE-B' else 'ROLE-A' end from c
  on conflict (id) do update set email = excluded.email, is_admin = excluded.is_admin, role = excluded.role, societe = excluded.societe;
insert into public.user_societes(user_id, societe) select id, s from c, unnest(array['ROLE-A', 'ROLE-B']) s where nom = 'deux';
insert into public.app_settings(id, data) values
  ('ROLE-A', '{"societe":{"nom":"A"},"profil":{"mailExpediteur":"a@exemple.test","mailDomaineEnvoi":"a.test"},"km":1}'), ('ROLE-B', '{"societe":{"nom":"B"},"reservationToken":"jeton-b"}');
insert into public.vehicules(id, immat, societe) values ('ROLE-V-A', 'ZZ-901-ZZ', 'ROLE-A'), ('ROLE-V-B', 'ZZ-902-ZZ', 'ROLE-B');
insert into public.conducteurs(id, key, name, prenom, nom, societe) values (gen_random_uuid(), 'role-zorro', 'Zorro VEGA', 'Zorro', 'VEGA', 'ROLE-A');
insert into public.conducteurs(id, key, name, prenom, nom, societe) values (gen_random_uuid(), 'role-b', 'Bravo SUD', 'Bravo', 'SUD', 'ROLE-B');
insert into public.amendes(id, societe) values ('ROLE-M-A', 'ROLE-A'), ('ROLE-M-B', 'ROLE-B'); insert into public.factures(id, societe) values ('ROLE-F-A', 'ROLE-A'), ('ROLE-F-B', 'ROLE-B');
update public.app_settings set data = data || '{"km":2}' where id = 'ROLE-A';   -- crée une copie de secours

-- Rend « n » lignes touchées, ou « refus », ou « doublon ».
create function pg_temp.faire(qui text, ordre text) returns text language plpgsql as $$
declare n int; r text; u record;
begin
  select * into u from c where nom = qui;
  perform set_config('request.jwt.claims', case when u.id is null then '{"role":"anon"}' else json_build_object('sub', u.id, 'role', 'authenticated', 'email', 'role-' || lower(qui) || '@exemple.test')::text end, true);
  begin
    execute 'set local role ' || case when u.id is null then 'anon' else 'authenticated' end;
    execute ordre; get diagnostics n = row_count; r := n::text;
  exception when insufficient_privilege then r := 'refus'; when unique_violation then r := 'doublon'; end;
  reset role; perform set_config('request.jwt.claims', '', true); return r;
end $$;
create function pg_temp.attendu(qui text, quoi text, ordre text, voulu text) returns void language plpgsql as $$
declare r text := pg_temp.faire(qui, ordre);
begin if r is distinct from voulu then raise exception 'ECHEC — % / % : attendu %, obtenu %', qui, quoi, voulu, r; end if; raise notice 'ok — % / % : %', qui, quoi, r; end $$;

do $t$
declare k text; q text; regle constant text := 'update public.app_settings set data = data || jsonb_build_object(%L, %L::jsonb) where id = %L';
begin
  -- 1) chacun chez soi
  foreach q in array array['adminA', 'gestA'] loop
    perform pg_temp.attendu(q, 'lit les véhicules', 'select 1 from public.vehicules where id like ''ROLE-V-%''', '1');
    perform pg_temp.attendu(q, 'modifie chez B', 'update public.vehicules set km = 1 where id = ''ROLE-V-B''', '0');
    perform pg_temp.attendu(q, 'envoie sa fiche chez B', 'update public.vehicules set societe = ''ROLE-B'' where id = ''ROLE-V-A''', 'refus');
    perform pg_temp.attendu(q, 'se nomme CEO', 'update public.profiles set is_admin = true', '0');
  end loop;
  perform pg_temp.attendu('ceo', 'lit les véhicules', 'select 1 from public.vehicules where id like ''ROLE-V-%''', '2');
  perform pg_temp.attendu('sans', 'lit les véhicules', 'select 1 from public.vehicules', '0'); perform pg_temp.attendu('anonyme', 'lit les véhicules', 'select 1 from public.vehicules', 'refus');

  -- 2) configuration : refusée au gestionnaire et au rôle inconnu, permise à l'admin
  foreach k in array array['societe', 'groupes', 'notif', 'customFields', 'docRequis', 'automations', 'portail', 'loueurs', 'tfSeuils', 'aen', 'proprietaires', 'prestatairesPerso', 'iaPlafondMensuel', 'reservationToken', 'reservablesCfg'] loop
    foreach q in array array['gestA', 'inconnu'] loop perform pg_temp.attendu(q, 'configuration ' || k, format(regle, k, '"essai"', 'ROLE-A'), 'refus'); end loop;
    perform pg_temp.attendu('adminA', 'configuration ' || k, format(regle, k, '"essai"', 'ROLE-A'), '1');
  end loop;
  foreach k in array array['condConges', 'prestataires', 'assureurs', 'groupesHidden', 'ventesToken', 'kmMajDates'] loop perform pg_temp.attendu('gestA', 'travail ' || k, format(regle, k, '{"x":1}', 'ROLE-A'), '1'); end loop;
  perform pg_temp.attendu('gestA', 'copie du logo', $q$update public.app_settings set data = jsonb_set(data, '{profil,logoUrl}', '"https://x.test/l.png"') where id = 'ROLE-A'$q$, '1');

  -- 3) réservé au CEO : domaine d'envoi, archivage, listes de sociétés ; jeton d'une autre société
  foreach k in array array['archivee', 'societes', 'societesDeleted'] loop perform pg_temp.attendu('adminA', k, format(regle, k, '["ROLE-B"]', 'ROLE-A'), 'refus'); perform pg_temp.attendu('ceo', k, format(regle, k, '["ROLE-X"]', 'ROLE-A'), '1'); end loop;
  q := $q$update public.app_settings set data = jsonb_set(data, '{profil,mailDomaineEnvoi}', '"b.test"') where id = 'ROLE-A'$q$;
  perform pg_temp.attendu('adminA', 'domaine d''envoi', q, 'refus'); perform pg_temp.attendu('ceo', 'domaine d''envoi', q, '1');
  perform pg_temp.attendu('adminA', 'jeton de B', format(regle, 'reservationToken', '"jeton-b"', 'ROLE-A'), 'refus');

  -- 4) copie de secours des réglages : lecture seule
  foreach q in array array['adminA', 'gestA', 'ceo'] loop
    if pg_temp.faire(q, 'select 1 from public.app_settings_history where societe = ''ROLE-A''') = '0' then raise exception 'ECHEC — % ne lit pas l''historique', q; end if;
    perform pg_temp.attendu(q, 'efface l''historique', 'delete from public.app_settings_history', '0'); perform pg_temp.attendu(q, 'modifie l''historique', 'update public.app_settings_history set summary = ''x''', '0');
  end loop;

  -- 5) plusieurs sociétés : une à la fois, jamais une autre
  perform pg_temp.attendu('deux', 'bascule vers B', 'select public.fp_set_active_societe(''ROLE-B'')', '1'); perform pg_temp.attendu('deux', 'modifie A depuis B', 'update public.vehicules set km = 1 where id = ''ROLE-V-A''', '0');
  begin perform pg_temp.faire('gestA', 'select public.fp_set_active_societe(''ROLE-B'')'); raise exception 'ECHEC — gestA bascule vers B'; exception when raise_exception then if sqlerrm like 'ECHEC%' then raise; end if; end;

  -- 6) doublon de conducteur : dit à sa société, jamais aux autres
  q := 'insert into public.conducteurs(id, key, name, prenom, nom, societe) values (gen_random_uuid(), ''role-z2'', ''Zorro VEGA'', ''Zorro'', ''VEGA'', ''ROLE-A'')';
  perform pg_temp.attendu('gestA', 'doublon chez soi', q, 'doublon'); perform pg_temp.attendu('adminB', 'doublon chez A', q, 'refus'); perform pg_temp.attendu('anonyme', 'doublon chez A', q, 'refus');

  -- 7) journal et support : auteur et heure du compte connecté
  if to_regclass('public.audit_log') is not null then
    perform pg_temp.attendu('gestA', 'écrit au journal', $q$insert into public.audit_log(ts, user_email, action, entity, societe) values ('2020-01-01', 'autre@exemple.test', 'role-essai', 'x', 'ROLE-A')$q$, '1');
    if not exists (select 1 from public.audit_log where action = 'role-essai' and user_email = 'role-gesta@exemple.test' and ts > now() - interval '1 hour') then raise exception 'ECHEC — journal falsifiable'; end if;
  end if;
  perform pg_temp.attendu('gestA', 'demande au support', $q$insert into public.messages(email, body, statut, societe) values ('autre@exemple.test', 'role-essai', 'resolu', 'ROLE-B')$q$, '1');
  if not exists (select 1 from public.messages where body = 'role-essai' and email = 'role-gesta@exemple.test' and statut = 'nouveau' and societe = 'ROLE-A') then raise exception 'ECHEC — demande falsifiable'; end if;

  -- 7 bis) case « is_admin » cochée par erreur sur un compte d'une société : il reste dans sa société (fichiers et messagerie d'aide compris)
  update public.profiles set is_admin = true where id = (select id from c where nom = 'coche');
  perform pg_temp.attendu('coche', 'fichiers de B', $q$select 1 where public.fp_storage_acces('societes/' || public.fp_slug('ROLE-B') || '/x.pdf')$q$, '0');
  perform pg_temp.attendu('coche', 'fichiers de A', $q$select 1 where public.fp_storage_acces('societes/' || public.fp_slug('ROLE-A') || '/x.pdf')$q$, '1');
  perform pg_temp.attendu('ceo', 'fichiers de B', $q$select 1 where public.fp_storage_acces('societes/' || public.fp_slug('ROLE-B') || '/x.pdf')$q$, '1');
  foreach q in array array['coche', 'adminA', 'adminB'] loop
    perform pg_temp.attendu(q, 'aide : lit la demande d''un autre', 'select 1 from public.messages where body = ''role-essai''', '0');
    perform pg_temp.attendu(q, 'aide : modifie la demande d''un autre', 'update public.messages set statut = ''resolu'' where body = ''role-essai''', '0');
  end loop;
  perform pg_temp.attendu('ceo', 'aide : lit les demandes', 'select 1 from public.messages where body = ''role-essai''', '1');

  -- 8) véhicules, conducteurs, amendes, factures, réglages : rien de B en lecture, modification, suppression, création ou transfert ; un compte d'une société VIDE ne voit rien
  update public.profiles set societe = 'ROLE-VIDE' where id = (select id from c where nom = 'sans');
  foreach k in array array['vehicules', 'conducteurs', 'amendes', 'factures'] loop
    foreach q in array array['adminA', 'gestA'] loop
      perform pg_temp.attendu(q, k || ' : lit les siens', format('select 1 from public.%I where societe = ''ROLE-A''', k), '1');
      perform pg_temp.attendu(q, k || ' : transfère chez B', format('update public.%I set societe = ''ROLE-B'' where societe = ''ROLE-A''', k), 'refus');
    end loop;
    foreach q in array array['adminA', 'gestA', 'sans'] loop
      perform pg_temp.attendu(q, k || ' : lit chez les autres', format('select 1 from public.%I where societe is distinct from %L', k, case q when 'sans' then 'ROLE-VIDE' else 'ROLE-A' end), '0');
      perform pg_temp.attendu(q, k || ' : modifie chez B', format('update public.%I set societe = societe where societe = ''ROLE-B''', k), '0');
      perform pg_temp.attendu(q, k || ' : supprime chez B', format('delete from public.%I where societe = ''ROLE-B''', k), '0');
      perform pg_temp.attendu(q, k || ' : crée chez B', format(case k when 'vehicules' then 'insert into public.%I(id, immat, societe) values (''ROLE-X'', ''ZZ-909-ZZ'', ''ROLE-B'')' when 'conducteurs' then 'insert into public.%I(id, key, name, societe) values (gen_random_uuid(), ''role-x'', ''Xray OUEST'', ''ROLE-B'')' else 'insert into public.%I(id, societe) values (''ROLE-X'', ''ROLE-B'')' end, k), 'refus');
    end loop;
    perform pg_temp.attendu('ceo', k || ' : lit A et B', format('select 1 from public.%I where societe in (''ROLE-A'', ''ROLE-B'')', k), '2');
    perform pg_temp.attendu('anonyme', k || ' : lit', format('select 1 from public.%I', k), 'refus');
  end loop;
  foreach q in array array['adminA', 'gestA', 'sans'] loop
    perform pg_temp.attendu(q, 'réglages : lit chez les autres', format('select 1 from public.app_settings where id <> %L', case q when 'sans' then 'ROLE-VIDE' else 'ROLE-A' end), '0'); perform pg_temp.attendu(q, 'réglages : modifie B', 'update public.app_settings set data = data where id = ''ROLE-B''', '0');
    if q <> 'sans' then perform pg_temp.attendu(q, 'réglages : supprime les siens', 'delete from public.app_settings where id = ''ROLE-A''', '0'); end if;   -- réservé au CEO : la base ne garde pas de copie d'une ligne supprimée
    perform pg_temp.attendu(q, 'réglages : supprime B', 'delete from public.app_settings where id = ''ROLE-B''', '0'); perform pg_temp.attendu(q, 'réglages : crée pour une autre société', 'insert into public.app_settings(id, data) values (''ROLE-Z'', ''{}'')', 'refus');
  end loop;

  -- 9) sans compte : une seule fonction (la fiche publique du QR), un seul droit sur une table (envoyer le formulaire de contact), aucune règle ouverte à tous
  select string_agg(p.proname, ', ') into q from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname <> 'vehicule_public_par_plaque'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and has_function_privilege('anon', p.oid, 'execute');
  if q is not null then raise exception 'ECHEC — fonctions ouvertes sans compte : %', q; end if;
  select string_agg(p.proname, ', ') into q from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype and has_function_privilege('authenticated', p.oid, 'execute');
  if q is not null then raise exception 'ECHEC — déclencheurs appelables par un compte : %', q; end if;
  select string_agg(p.proname, ', ') into q from pg_proc p where p.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and not coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false);
  if q is not null then raise exception 'ECHEC — fonctions sans chemin de recherche fixé : %', q; end if;
  select string_agg(distinct c.relname || ' ' || d, ', ') into q from pg_class c, unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) d
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') and has_table_privilege('anon', c.oid, d) and not (c.relname = 'prospects' and d = 'insert');
  if q is not null then raise exception 'ECHEC — tables ouvertes sans compte : %', q; end if;
  select string_agg(c.relname, ', ') into q from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, 'truncate');
  if q is not null then raise exception 'ECHEC — tables qu''un compte peut vider d''un coup : %', q; end if;
  select string_agg(c.relname, ', ') into q from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and (not c.relrowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid));
  if q is not null then raise exception 'ECHEC — tables sans protection ou sans règle : %', q; end if;
  select string_agg(tablename || '.' || policyname, ', ') into q from pg_policies where schemaname = 'public' and 'public' = any(roles::text[]);
  if q is not null then raise exception 'ECHEC — règles ouvertes à tous : %', q; end if;
  -- … et ce qui doit marcher marche : formulaire de contact, support « vu », bascule de société (point 5), doublon de nom refusé (point 6)
  perform pg_temp.attendu('anonyme', 'formulaire de contact', $q$insert into public.prospects(nom, email, message) values ('Essai', 'essai@exemple.test', 'role-essai')$q$, '1');
  perform pg_temp.attendu('anonyme', 'relit les contacts', 'select 1 from public.prospects', 'refus');
  perform pg_temp.attendu('gestA', 'marque l''aide comme vue', 'select public.fp_support_vu(gen_random_uuid())', '1'); perform pg_temp.attendu('anonyme', 'marque l''aide comme vue', 'select public.fp_support_vu(gen_random_uuid())', 'refus');
  raise notice 'DROITS PAR RÔLE : tout est conforme.';
end $t$;
rollback;
