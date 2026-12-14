-- ============================================================
--  interventions — ENTRETIEN SANS FACTURE (« Enregistrer l'entretien uniquement »)
--
--  Cas d'usage : un véhicule en LEASING dont l'entretien est INCLUS dans le loyer mensuel. On reçoit un
--  PDF de garage qui AFFICHE un montant, mais ce montant N'EST PAS facturé à notre société. On veut garder
--  la trace dans le CARNET D'ENTRETIEN (date, km, garage, travaux, révision/pneus) SANS créer de facture,
--  SANS montant à payer, et SANS impact sur les KPI de dépenses / le coût véhicule / le TCO / les exports.
--
--  1 intervention = 1 ligne. Isolation par société via RLS (patron reservations / driver_absences).
--  La société est portée par la LIGNE (colonne societe = app_settings.id).
--
--  ⚠️ FINANCES : cette table n'est JAMAIS lue par les KPI/dépenses/TCO (par construction, pas par filtrage).
--     Les interventions RÉELLEMENT facturées à notre société restent dans `factures` (parcours inchangé).
--
--  Anti-doublon de ré-import d'un mail : `mail_piece` = clé stable (messageId:attachmentId) → on ne recrée
--  pas une 2e intervention si on reprend le même document (contrôle côté client + index).
--
--  À lancer UNE FOIS par environnement. Idempotent.
--  STAGING d'abord (CI migration-staging.yml), PRODUCTION seulement avec accord + sauvegarde vérifiée.
--
--  RETOUR ARRIÈRE (rollback) — à exécuter manuellement si besoin :
--    drop policy if exists tenant_interventions on public.interventions;
--    drop index if exists interventions_soc_immat_idx;
--    drop index if exists interventions_mail_piece_idx;
--    drop table if exists public.interventions;
-- ============================================================

create table if not exists public.interventions (
  id            text primary key,              -- id généré (ex. 'INT-<rand>')
  societe       text not null,                 -- isolation par société (= app_settings.id)
  vehicule_id   text,                          -- véhicule concerné (id flotte, repli)
  immat         text default '',               -- plaque NORMALISÉE (rapprochement carnet/révision/pneus)
  date          date,                          -- date de l'intervention
  km            integer,                       -- kilométrage à l'intervention (null = « à vérifier »)
  garage        text default '',               -- garage / prestataire
  travaux       text default '',               -- description des travaux réalisés
  revision      boolean default false,         -- compte comme LA révision (met à jour dernière révision)
  pneus         boolean default false,         -- changement de pneus (met à jour le suivi pneus)
  type_entretien text default 'entretien',     -- 'entretien' | 'reparation' (icône carnet)
  source        text default 'leasing-inclus', -- 'leasing-inclus' | 'manuel' | 'mail'
  mail_piece    text default '',               -- '<messageId>:<attachmentId>' (anti-doublon ré-import)
  doc_url       text default '',               -- lien éventuel vers le PDF d'origine (non obligatoire)
  notes         text default '',
  created_at    timestamptz default now(),
  updated_at    timestamptz default now(),
  deleted_at    timestamptz                    -- soft-delete
);

create index if not exists interventions_soc_immat_idx on public.interventions (societe, immat);
create index if not exists interventions_mail_piece_idx on public.interventions (societe, mail_piece);

grant all on public.interventions to authenticated;
alter table public.interventions enable row level security;

-- Lecture/gestion : réservée aux membres de la société (patron tenant habituel). Pas de policy anon.
drop policy if exists tenant_interventions on public.interventions;
create policy tenant_interventions on public.interventions
  for all to authenticated
  using      (fp_is_admin() or coalesce(societe, 'PXP') = fp_societe())
  with check (fp_is_admin() or coalesce(societe, 'PXP') = fp_societe());

-- Vérif : doit lister la policy
select tablename, policyname, cmd from pg_policies where tablename = 'interventions';
