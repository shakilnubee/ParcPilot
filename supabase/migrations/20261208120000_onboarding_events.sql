-- Journal d'onboarding — un événement = une ligne, isolé PAR SOCIÉTÉ.
-- Alimenté par la plateforme (création de société, imports, invitations…) et lu par la page CEO
-- « Mes sociétés » (fiche détail → « Journal d'onboarding »).
--
-- Isolation : mêmes règles que les autres tables tenant (fp_is_admin() OU société = fp_societe()),
-- en lecture ET écriture → un compte client ne voit/écrit que le journal de SA société ; le CEO voit tout.
--
-- Idempotente (rejouable à chaque mise à jour de la PR → testée automatiquement sur le staging).
-- RETOUR ARRIÈRE : DROP TABLE IF EXISTS public.onboarding_events;

create table if not exists public.onboarding_events (
  id          uuid primary key default gen_random_uuid(),
  societe     text not null,
  event_type  text not null,                 -- 'societe_creee' | 'import_vehicules' | 'import_conducteurs' | 'gestionnaire_invite' | 'invitation_renvoyee' | 'note' | …
  label       text,                           -- libellé lisible (déjà formaté côté app)
  meta        jsonb not null default '{}'::jsonb,
  actor       text,                           -- e-mail de l'auteur de l'action (facultatif)
  created_at  timestamptz not null default now()
);

create index if not exists onboarding_events_soc_date
  on public.onboarding_events (societe, created_at desc);

alter table public.onboarding_events enable row level security;

-- Policy tenant (créée seulement si absente → idempotent).
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'onboarding_events' and policyname = 'tenant_onboarding_events'
  ) then
    create policy tenant_onboarding_events on public.onboarding_events
      for all
      using      (public.fp_is_admin() or (coalesce(societe, 'PXP') = public.fp_societe()))
      with check (public.fp_is_admin() or (coalesce(societe, 'PXP') = public.fp_societe()));
  end if;
end $$;
