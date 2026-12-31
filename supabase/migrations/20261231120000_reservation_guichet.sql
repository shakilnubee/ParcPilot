-- ============================================================
--  GUICHET DES RÉSERVATIONS — c'est la base qui dit si le véhicule est encore libre.
--
--  Avant : la page (ou la fonction publique) vérifiait, PUIS enregistrait. Deux demandes au même instant se voyaient
--  toutes les deux « libre » et passaient toutes les deux.
--  Maintenant : fp_reserver vérifie ET enregistre d'un seul coup, une demande à la fois par société (verrou sur la ligne
--  de réglages, relâché tout seul à la fin). Elle regarde les deux endroits :
--    • table `reservations` : demandes en attente + créneaux bloqués ;
--    • app_settings.data.reservations : réservations confirmées.
--  Les emprunts en cours restent vérifiés par la page et par la fonction publique.
--
--  p_type : 'demande'  (lien public)  → ajoute une ligne en attente ;
--           'ajouter'  (gestionnaire) → ajoute la réservation confirmée (rejouée avec le même id : pas de double) ;
--           'modifier' (gestionnaire) → la corrige ; raccourcie ou inchangée, elle passe toujours ;
--           'accepter' (gestionnaire) → demande en attente → confirmée + ajoutée aux réservations confirmées.
--  Réponse : { ok: true, resa } ou { ok: false, motif, conflits }.   motif : pris | absente | traitee | invalide | societe
--  Deux créneaux qui se suivent (12:00 → 12:00) sont permis. Sans heure : la journée entière, heure de Paris.
--
--  Droits : ceux de l'appelant (SECURITY INVOKER) → l'isolation entre sociétés (RLS) s'applique telle quelle. Anonyme : refusé.
--  Aucune donnée existante n'est lue pour être modifiée : les réservations qui se chevauchent déjà restent telles quelles.
--  Idempotente. Le site fonctionne avec ou sans elle.
--
--  RETOUR ARRIÈRE (le site reprend tout seul l'ancien chemin) :
--    drop function if exists public.fp_reserver(text, text, jsonb);
--    drop function if exists public.fp_resa_borne(text, text, boolean);
--    notify pgrst, 'reload schema';
-- ============================================================

-- Date + heure saisies → instant, à l'heure de Paris. Sans heure : début = 00:00, fin = minuit le soir. Illisible → null.
create or replace function public.fp_resa_borne(p_date text, p_heure text, p_fin boolean)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare h text := substring(coalesce(p_heure, '') from '^\d{1,2}:\d{2}'); j date; m timestamp; a timestamptz; b timestamptz;
begin
  if coalesce(p_date, '') !~ '^\d{4}-\d{2}-\d{2}' then return null; end if;
  if h is null and p_date ~ '^\d{4}-\d{2}-\d{2}[T ]\d' then
    if p_date ~ '(Z|[+-]\d{2}:?\d{2})$' then return p_date::timestamptz; end if;
    return p_date::timestamp at time zone 'Europe/Paris';
  end if;
  j := left(p_date, 10)::date;
  if h is not null then
    -- Heure qui existe deux fois (fin octobre) : la 1re pour un début, la 2e pour une fin. Heure sautée (fin mars) : 02:30 → 03:30.
    m := j + h::time; a := (m - interval '2 hours') at time zone 'UTC'; b := (m - interval '1 hour') at time zone 'UTC';
    if (a at time zone 'Europe/Paris') = m and not (p_fin and (b at time zone 'Europe/Paris') = m) then return a; end if;
    return b;
  end if;
  return (j + case when p_fin then 1 else 0 end)::timestamp at time zone 'Europe/Paris';
exception when others then return null;
end $$;

create or replace function public.fp_reserver(p_societe text, p_type text, p_resa jsonb)
returns jsonb language plpgsql security invoker set search_path = '' set lock_timeout = '8s' as $$
declare
  v_data jsonb; v_liste jsonb; v_ancien jsonb; v_resa jsonb; v_conflits jsonb;
  v_ligne public.reservations%rowtype;
  v_id text := nullif(p_resa->>'id', ''); v_demande text; v_plaque text; v_veh text;
  d timestamptz; f timestamptz; ad timestamptz; af timestamptz;
begin
  if p_type not in ('demande', 'ajouter', 'modifier', 'accepter') or v_id is null then
    return jsonb_build_object('ok', false, 'motif', 'invalide');
  end if;
  -- LE VERROU : une réservation à la fois par société. La suivante attend ici, puis lit ce que la précédente a enregistré.
  select data into v_data from public.app_settings where id = p_societe for update;
  if not found then return jsonb_build_object('ok', false, 'motif', 'societe'); end if;
  v_liste := case when jsonb_typeof(v_data->'reservations') = 'array' then v_data->'reservations' else '[]'::jsonb end;
  select e into v_ancien from jsonb_array_elements(v_liste) e where e->>'id' = v_id limit 1;

  if p_type = 'accepter' then
    v_demande := p_resa->>'demande';
    select * into v_ligne from public.reservations where id = v_demande and societe = p_societe and deleted_at is null for update;
    if not found then return jsonb_build_object('ok', false, 'motif', 'traitee'); end if;
    -- Même appel rejoué (la réponse s'était perdue) : déjà fait, rien de plus.
    if v_ligne.statut = 'confirmee' and v_ancien->>'resaId' = v_demande then return jsonb_build_object('ok', true, 'resa', v_ancien); end if;
    if v_ligne.statut is distinct from 'en_attente' then return jsonb_build_object('ok', false, 'motif', 'traitee'); end if;
    d := v_ligne.debut; f := v_ligne.fin; v_veh := v_ligne.vehicule_id;
    v_plaque := coalesce(nullif(v_ligne.immat, ''), p_resa->>'vehicule', '');
    v_resa := jsonb_build_object('id', v_id, 'resaId', v_demande, 'vehicule', v_plaque, 'personne', coalesce(v_ligne.demandeur_nom, ''),
      'debut', to_char(d at time zone 'Europe/Paris', 'YYYY-MM-DD'), 'heureDebut', to_char(d at time zone 'Europe/Paris', 'HH24:MI'),
      'fin', to_char(f at time zone 'Europe/Paris', 'YYYY-MM-DD'), 'heureFin', to_char(f at time zone 'Europe/Paris', 'HH24:MI'),
      'note', 'Demande en ligne' || coalesce(' — ' || nullif(v_ligne.motif, ''), ''))
      || case when v_plaque = '' then jsonb_build_object('vehiculeId', v_veh) else '{}'::jsonb end;   -- véhicule sans plaque : retrouvé par son identifiant
  elsif p_type = 'demande' then
    -- Même appel rejoué : la demande est déjà là.
    if exists (select 1 from public.reservations where id = v_id and societe = p_societe) then return jsonb_build_object('ok', true); end if;
    d := public.fp_resa_borne(p_resa->>'debut', '', false); f := public.fp_resa_borne(p_resa->>'fin', '', true);
    v_plaque := coalesce(p_resa->>'immat', ''); v_veh := p_resa->>'vehicule_id';
  else
    if p_type = 'modifier' and v_ancien is null then return jsonb_build_object('ok', false, 'motif', 'absente'); end if;
    v_resa := coalesce(v_ancien, '{}'::jsonb) || p_resa;
    d := public.fp_resa_borne(v_resa->>'debut', v_resa->>'heureDebut', false);
    f := public.fp_resa_borne(coalesce(nullif(v_resa->>'fin', ''), v_resa->>'debut'), v_resa->>'heureFin', true);
    v_plaque := coalesce(v_resa->>'vehicule', '');
  end if;
  v_plaque := regexp_replace(upper(v_plaque), '[^A-Z0-9]', '', 'g');
  if d is null or f is null or f <= d or (v_plaque = '' and coalesce(v_veh, '') = '') then return jsonb_build_object('ok', false, 'motif', 'invalide'); end if;

  -- Réservation corrigée sans prendre plus de temps (note, nom, créneau raccourci) : elle passe, même si elle en chevauchait déjà une autre.
  if v_ancien is not null and p_type in ('ajouter', 'modifier') and regexp_replace(upper(coalesce(v_ancien->>'vehicule', '')), '[^A-Z0-9]', '', 'g') = v_plaque then
    ad := public.fp_resa_borne(v_ancien->>'debut', v_ancien->>'heureDebut', false);
    af := public.fp_resa_borne(coalesce(nullif(v_ancien->>'fin', ''), v_ancien->>'debut'), v_ancien->>'heureFin', true);
  end if;

  if ad is null or af is null or d < ad or f > af then
    select jsonb_agg(c order by c->>'debut') into v_conflits from (
      -- Réservations confirmées
      select jsonb_build_object('type', 'reservation', 'id', r->>'id', 'qui', coalesce(r->>'personne', ''), 'debut', rd, 'fin', rf,
               'jourDebut', coalesce(r->>'heureDebut', '') !~ '^\d{1,2}:\d{2}', 'jourFin', coalesce(r->>'heureFin', '') !~ '^\d{1,2}:\d{2}') c
      from jsonb_array_elements(v_liste) r
        cross join lateral (select public.fp_resa_borne(r->>'debut', r->>'heureDebut', false) rd,
                                   public.fp_resa_borne(coalesce(nullif(r->>'fin', ''), r->>'debut'), r->>'heureFin', true) rf0) b
        cross join lateral (select case when rf0 is null or rf0 <= rd then public.fp_resa_borne(left(r->>'debut', 10), '', true) else rf0 end rf) b2
      where r->>'id' is distinct from v_id and coalesce(r->>'statut', '') !~* '^(refus|annul)'
        and ((v_plaque <> '' and regexp_replace(upper(coalesce(r->>'vehicule', '')), '[^A-Z0-9]', '', 'g') = v_plaque) or r->>'vehiculeId' = v_veh)
        and d < rf and f > rd
      union all
      -- Créneaux bloqués, et demandes en attente (la première arrivée garde son créneau tant qu'elle n'est pas refusée)
      select jsonb_build_object('type', case when t.statut = 'bloc' then 'blocage' else 'demande' end, 'id', t.id, 'qui', coalesce(t.demandeur_nom, ''),
               'debut', t.debut, 'fin', t.fin, 'jourDebut', false, 'jourFin', false)
      from public.reservations t
      where t.societe = p_societe and t.deleted_at is null and t.id is distinct from v_demande
        and (t.statut = 'bloc' or (t.statut = 'en_attente' and p_type <> 'accepter'))
        and ((v_plaque <> '' and regexp_replace(upper(coalesce(t.immat, '')), '[^A-Z0-9]', '', 'g') = v_plaque) or t.vehicule_id = v_veh)
        and d < t.fin and f > t.debut
    ) x;
    if v_conflits is not null then return jsonb_build_object('ok', false, 'motif', 'pris', 'conflits', v_conflits); end if;
  end if;

  if p_type = 'demande' then
    insert into public.reservations (id, societe, vehicule_id, immat, demandeur_nom, demandeur_email, demandeur_tel, motif, debut, fin, statut, verifie, source)
    values (v_id, p_societe, v_veh, coalesce(p_resa->>'immat', ''), coalesce(p_resa->>'demandeur_nom', ''), coalesce(p_resa->>'demandeur_email', ''),
            coalesce(p_resa->>'demandeur_tel', ''), coalesce(p_resa->>'motif', ''), d, f, 'en_attente', false, 'public');
    return jsonb_build_object('ok', true);
  end if;
  if p_type = 'accepter' then
    update public.reservations set statut = 'confirmee', verifie = true, updated_at = now() where id = v_demande and societe = p_societe;
  end if;
  if v_ancien is null then v_liste := v_liste || jsonb_build_array(v_resa);
  else select jsonb_agg(case when e->>'id' = v_id then v_resa else e end order by n) into v_liste from jsonb_array_elements(v_liste) with ordinality x(e, n);
  end if;
  update public.app_settings set data = jsonb_set(v_data, '{reservations}', v_liste, true) where id = p_societe;
  if not found then raise exception 'Réservation non enregistrée : droits insuffisants.' using errcode = '42501'; end if;
  return jsonb_build_object('ok', true, 'resa', v_resa);
end $$;

revoke all on function public.fp_resa_borne(text, text, boolean) from public, anon;
revoke all on function public.fp_reserver(text, text, jsonb) from public, anon;
grant execute on function public.fp_resa_borne(text, text, boolean) to authenticated, service_role;
grant execute on function public.fp_reserver(text, text, jsonb) to authenticated, service_role;
notify pgrst, 'reload schema';
