-- ============================================================================
-- Anti-fusion de conducteurs au renommage — GARDE CÔTÉ SERVEUR (incident « deux Daniel », 03/12/2026)
-- ----------------------------------------------------------------------------
-- Contexte : renommer deux conducteurs distincts avec le MÊME nom affiché faisait
-- retomber les deux sur la même clé interne → une fiche écrasait l'autre (perte de
-- données). Le garde CÔTÉ CLIENT (app.js FP.nomConducteurEnDoublon + conducteurs.html
-- applyRename, PR #1569) bloque déjà l'écran. Ce déclencheur ajoute le MÊME contrôle
-- CÔTÉ BASE, pour couvrir le cas de deux renommages/créations concurrents (deux appareils
-- en même temps) que le seul contrôle client ne peut pas attraper.
--
-- RÈGLE : dans une même société, deux conducteurs ne peuvent pas avoir la même IDENTITÉ
-- normalisée = (prénom + nom), insensible aux accents / à la casse / aux espaces. Deux
-- personnes peuvent partager le même PRÉNOM, mais doivent avoir un nom de famille (ou une
-- initiale) qui les distingue. Exemple : « Daniel BERNIER » et « Daniel TOURAINE » = OK ;
-- deux « Daniel » sans nom = BLOQUÉ.
--
-- ⚠️ NON DESTRUCTIF — n'écrit, ne supprime ni ne modifie AUCUNE donnée existante.
-- ⚠️ IDEMPOTENT — rejouable (CREATE OR REPLACE + DROP TRIGGER IF EXISTS).
-- ⚠️ NE CASSE PAS les doublons DÉJÀ présents : sur un UPDATE qui NE CHANGE PAS l'identité
--    (ex. on corrige le téléphone), le contrôle est ignoré → une édition normale d'une
--    fiche existante n'est jamais bloquée. Seule une écriture qui CRÉE une collision
--    (insertion, ou renommage vers un nom déjà pris) est refusée.
-- ============================================================================

-- 1) Normalisation d'identité : minuscules + accents retirés (FR/ES courants) + espaces
--    repliés. Déterministe, sans extension (pas d'unaccent requis). Doit refléter
--    FP.normNomAffiche (app.js) : même intention « nom affiché comparable ».
create or replace function public.fp_norm_identite(txt text)
returns text
language sql
immutable
as $$
  select regexp_replace(
    lower(translate(
      trim(coalesce(txt, '')),
      'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖØòóôõöøÙÚÛÜùúûüÝýÿ',
      'AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOOooooooUUUUuuuuYyy'
    )),
    '\s+', ' ', 'g'
  );
$$;

-- Identité d'une ligne conducteur : prénom (ou, à défaut, le libellé `name`) + nom.
create or replace function public.fp_conducteur_identite(prenom text, name text, nom text)
returns text
language sql
immutable
as $$
  select public.fp_norm_identite(
    concat_ws(' ',
      coalesce(nullif(btrim(prenom), ''), name),
      nullif(btrim(nom), '')
    )
  );
$$;

-- 2) Déclencheur : refuse une écriture qui rendrait deux conducteurs de la MÊME société
--    indiscernables (même identité normalisée).
create or replace function public.fp_conducteur_nom_unique()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_ident text;
  old_ident text;
  clash     record;
begin
  new_ident := public.fp_conducteur_identite(new.prenom, new.name, new.nom);
  -- Identité vide (aucun nom exploitable) : on laisse passer (rien à comparer).
  if new_ident is null or new_ident = '' then
    return new;
  end if;

  -- UPDATE qui ne change PAS l'identité (ni la société) → édition normale, jamais bloquée
  -- (protège les doublons déjà présents : on peut continuer à les modifier).
  if tg_op = 'UPDATE' then
    old_ident := public.fp_conducteur_identite(old.prenom, old.name, old.nom);
    if new_ident = old_ident and new.societe is not distinct from old.societe then
      return new;
    end if;
  end if;

  -- Un AUTRE conducteur de la même société porte-t-il déjà cette identité ?
  select c.key, c.name, c.nom
    into clash
  from public.conducteurs c
  where c.id <> new.id
    and c.societe is not distinct from new.societe
    and public.fp_conducteur_identite(c.prenom, c.name, c.nom) = new_ident
  limit 1;

  if found then
    raise exception
      'PP_CONDUCTEUR_DOUBLON: un autre conducteur de cette société porte déjà le nom « % ». Ajoutez le nom de famille ou une initiale pour distinguer les deux profils.',
      coalesce(nullif(btrim(clash.name), ''), clash.key)
      using errcode = 'unique_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_conducteur_nom_unique on public.conducteurs;
create trigger trg_conducteur_nom_unique
  before insert or update on public.conducteurs
  for each row
  execute function public.fp_conducteur_nom_unique();

-- ============================================================================
-- RETOUR ARRIÈRE (à exécuter manuellement pour annuler cette migration) :
--   drop trigger if exists trg_conducteur_nom_unique on public.conducteurs;
--   drop function if exists public.fp_conducteur_nom_unique();
--   drop function if exists public.fp_conducteur_identite(text, text, text);
--   drop function if exists public.fp_norm_identite(text);
-- (Aucune donnée touchée → le retour arrière est sans risque.)
-- ============================================================================
