-- ============================================================================
-- Anti-spam du formulaire PUBLIC « prospect » — GARDE CÔTÉ SERVEUR (07/12/2026)
-- ----------------------------------------------------------------------------
-- Contexte : les deux formulaires publics (index.html « démo/devis/contact » et
-- login.html « intéressé ») insèrent le prospect EN DIRECT via le rôle `anon`,
-- sous la policy `prospects_insert_anon WITH CHECK (true)` → AUCUN contrôle
-- serveur : n'importe quelle soumission (même un POST direct hors du site) est
-- acceptée, avec le statut 'nouveau' par défaut → elle déclenche la notification.
-- Un spam crédible (tarifs/TVA) suivi d'un lien externe est ainsi arrivé dans
-- « Nouveaux » (capture du 07/12).
--
-- Ce déclencheur applique, CÔTÉ BASE (donc pour TOUTE soumission publique, UI ou
-- non), des contrôles simples, sans service payant ni prestataire tiers :
--   1) champs obligatoires + e-mail au format minimal + bornes de longueur ;
--   2) fréquence limitée PAR ADRESSE E-MAIL (jamais par IP → ne bloque pas
--      durablement plusieurs personnes d'un même réseau d'entreprise) ;
--   3) triage : un message avec LIEN EXTERNE ou signal suspect, ou une rafale,
--      part en statut 'a_verifier' (au lieu de 'nouveau') → PAS de notification,
--      la demande n'est PAS supprimée, le propriétaire tranche dans l'écran ;
--   4) le STATUT est FORCÉ côté serveur (le client ne peut pas s'auto-attribuer
--      'nouveau' pour contourner le triage).
--
-- ⚠️ NON DESTRUCTIF — n'écrit, ne supprime ni ne modifie AUCUNE donnée existante.
--    Ne touche QUE les INSERT (les demandes déjà reçues et le pipeline du
--    propriétaire — UPDATE de statut — ne sont jamais affectés).
-- ⚠️ IDEMPOTENT — rejouable (CREATE OR REPLACE + DROP ... IF EXISTS).
-- ============================================================================

-- 1) Déclencheur BEFORE INSERT : validation + triage + statut forcé.
create or replace function public.fp_prospects_antispam()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email   text := lower(btrim(coalesce(new.email, '')));
  v_nom     text := btrim(coalesce(new.nom, ''));
  v_msg     text := btrim(coalesce(new.message, ''));
  v_soc     text := btrim(coalesce(new.societe, ''));
  v_tel     text := btrim(coalesce(new.tel, ''));
  v_suspect boolean := false;
  n_email   integer;
  n_msg     integer;
begin
  -- 0) Garde-fou taille BRUTE (anti-payload) AVANT tout traitement.
  if length(coalesce(new.message, '')) > 20000
     or length(coalesce(new.nom, '')) > 1000
     or length(coalesce(new.societe, '')) > 1000
     or length(coalesce(new.email, '')) > 1000
     or length(coalesce(new.tel, '')) > 1000 then
    raise exception 'Demande trop volumineuse.' using errcode = 'check_violation';
  end if;

  -- 1) Champs obligatoires + format e-mail minimal (vaut AUSSI hors interface du site).
  if v_nom = '' or v_email = '' or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Demande incomplète ou invalide (nom et e-mail requis).' using errcode = 'check_violation';
  end if;

  -- 2) Normalisation + bornes de longueur : on GARDE la saisie, on tronque le superflu.
  new.email   := left(v_email, 160);
  new.nom     := left(v_nom, 160);
  new.societe := nullif(left(v_soc, 160), '');
  new.tel     := nullif(left(v_tel, 40), '');
  new.message := nullif(left(v_msg, 2000), '');

  -- 3) Signaux suspects : LIEN EXTERNE ou démarchage/arnaque courants (un lien seul ne
  --    supprime JAMAIS la demande → il la route seulement vers « À vérifier »).
  if new.message is not null and (
       new.message ~* '(https?://|www\.|t\.me/|bit\.ly|\S+\.(online|xyz|top|site|shop|link|club|icu|buzz|ru|cn|work|live)(/|[[:space:]]|$))'
    or new.message ~* '(crypto|bitcoin|forex|backlink|dropship|viagra|casino|\mloan\M|\mseo\M)'
  ) then
    v_suspect := true;
  end if;

  -- 4) Fréquence PAR E-MAIL (jamais par IP). > bornes raisonnables, fenêtre courte.
  select count(*) into n_email
  from public.prospects
  where lower(email) = new.email
    and created_at > now() - interval '1 hour';
  if n_email >= 6 then
    raise exception 'Trop de demandes récentes depuis cette adresse, merci de réessayer un peu plus tard.'
      using errcode = 'check_violation';
  elsif n_email >= 2 then
    v_suspect := true;   -- 3e envoi et + de la même adresse en 1 h → à vérifier
  end if;

  -- 5) Même message copié-collé en rafale (blast multi-comptes) → suspect, puis bloqué.
  if new.message is not null and length(new.message) >= 20 then
    select count(*) into n_msg
    from public.prospects
    where message = new.message
      and created_at > now() - interval '24 hours';
    if n_msg >= 10 then
      raise exception 'Cette demande a déjà été reçue plusieurs fois.' using errcode = 'check_violation';
    elsif n_msg >= 2 then
      v_suspect := true;
    end if;
  end if;

  -- 6) STATUT FORCÉ CÔTÉ SERVEUR (on ignore tout statut envoyé par le client) :
  --    suspect → 'a_verifier' (AUCUNE notification « Nouveau prospect ») ; sinon 'nouveau'.
  new.statut := case when v_suspect then 'a_verifier' else 'nouveau' end;

  return new;
end;
$$;

drop trigger if exists trg_prospects_antispam on public.prospects;
create trigger trg_prospects_antispam
  before insert on public.prospects
  for each row
  execute function public.fp_prospects_antispam();

-- 2) Durcissement de la policy anon (défense en profondeur, en plus du déclencheur) :
--    nom + e-mail présents, et tailles bornées. Évaluée APRÈS le déclencheur (qui a déjà
--    tronqué/normalisé) → une soumission valide passe, une soumission vide est refusée
--    même si le déclencheur venait à être retiré.
drop policy if exists prospects_insert_anon on public.prospects;
create policy prospects_insert_anon
  on public.prospects for insert to anon
  with check (
    coalesce(btrim(nom), '')   <> ''
    and coalesce(btrim(email), '') <> ''
    and char_length(coalesce(message, '')) <= 2000
    and char_length(coalesce(nom, ''))     <= 160
    and char_length(coalesce(societe, '')) <= 160
    and char_length(coalesce(tel, ''))     <= 40
  );

-- ============================================================================
-- RETOUR ARRIÈRE (à exécuter manuellement pour annuler cette migration) :
--   drop trigger if exists trg_prospects_antispam on public.prospects;
--   drop function if exists public.fp_prospects_antispam();
--   drop policy if exists prospects_insert_anon on public.prospects;
--   create policy prospects_insert_anon on public.prospects
--     for insert to anon with check (true);
-- (Aucune donnée touchée → le retour arrière est sans risque.)
-- ============================================================================
