-- 2026-12-28 — PLUS DE SOCIÉTÉ PAR DÉFAUT : une ligne enregistrée sans société était donnée d'office à PXP (valeur par défaut des colonnes).
-- Désormais elle est refusée : l'enregistrement échoue de façon visible au lieu d'arriver chez une autre société.
--
-- Le site et les fonctions serveur inscrivent toujours la société. AUCUNE donnée modifiée, aucune règle d'accès changée. Rejouable.
-- Une table qui contient encore des lignes sans société garde le droit d'en avoir (simple avertissement), seule la valeur par défaut est retirée.
-- RETOUR ARRIÈRE, pour chaque table :
--   alter table public.<table> alter column societe drop not null, alter column societe set default 'PXP';
--   (scans : garder « not null » ; audit_log : garder « not null », défaut coalesce(fp_societe(), 'PXP'))

begin;
set local lock_timeout = '5s';   -- base occupée (sauvegarde en cours) : on abandonne au lieu de bloquer le site ; relancer plus tard
do $mig$
declare t text; vides bigint;
begin
  foreach t in array array['amendes','conducteurs','documents','emprunts','factures','scans','total_conso','ulys_conso','vehicules'] loop
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'societe') then continue; end if;
    execute format('alter table public.%I alter column societe drop default', t);
    execute format('select count(*) from public.%I where societe is null', t) into vides;
    if vides = 0 then execute format('alter table public.%I alter column societe set not null', t);
    else raise warning '% : % ligne(s) sans société, colonne laissée facultative', t, vides; end if;
  end loop;
  -- Journal : la société du compte, jamais PXP à sa place (le CEO, sans société, doit l'indiquer — le site le fait).
  if to_regclass('public.audit_log') is not null then alter table public.audit_log alter column societe set default public.fp_societe(); end if;
end $mig$;
commit;
