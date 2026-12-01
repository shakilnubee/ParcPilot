-- ============================================================================
-- Parc Pilot — Support « Aide & questions » : fil de conversation multi-sociétés
-- ----------------------------------------------------------------------------
-- Évolue la table `messages` (support in-app, créée par supabase/messages-aide.sql)
-- vers un VRAI fil : la demande (messages) + ses messages de fil (support_messages),
-- avec statuts, non-lus et réouverture. 100 % cloisonné par RLS (l'auteur voit SA
-- demande, le support = CEO voit tout) — vrai même si on ouvre l'URL d'une demande.
--
-- IDEMPOTENTE (rejouée à chaque mise à jour de PR, testée d'abord sur le STAGING).
-- Rollback (manuel, si besoin) :
--   drop table if exists public.support_messages cascade;
--   drop function if exists public.fp_support_vu(uuid);
--   drop function if exists public.fp_support_touch_parent();
--   drop function if exists public.fp_support_msg_before();
--   drop function if exists public.fp_support_demande_before();
--   alter table public.messages
--     drop column if exists categorie, drop column if exists last_msg_at,
--     drop column if exists last_msg_role, drop column if exists vu_support_at,
--     drop column if exists vu_client_at;
-- ============================================================================

-- La table `messages` doit exister (messages-aide.sql). On la crée au besoin (staging neuf).
create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  societe    text,
  user_id    uuid not null default auth.uid(),
  email      text,
  sujet      text,
  body       text not null,
  reponse    text,                                   -- hérité (ancien 1-réponse) : conservé, non utilisé par le fil
  statut     text not null default 'nouveau',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── Colonnes de fil sur la demande ────────────────────────────────────────
alter table public.messages add column if not exists categorie     text;         -- 'question' | 'probleme' | 'suggestion'
alter table public.messages add column if not exists last_msg_at    timestamptz;  -- date du dernier message du fil
alter table public.messages add column if not exists last_msg_role  text;         -- 'client' | 'support' (dernier qui a parlé)
alter table public.messages add column if not exists vu_support_at  timestamptz;  -- dernière lecture par le support
alter table public.messages add column if not exists vu_client_at   timestamptz;  -- dernière lecture par le client

-- Nouveau défaut de statut (0 donnée en prod → sans risque). Jeu : nouveau|en_cours|repondu|resolu.
alter table public.messages alter column statut set default 'nouveau';

-- Backfill des demandes existantes (aucune en prod ; utile sur staging rejoué).
update public.messages set last_msg_at = coalesce(last_msg_at, created_at), last_msg_role = coalesce(last_msg_role, 'client')
 where last_msg_at is null or last_msg_role is null;
update public.messages set statut = 'nouveau'   where statut = 'ouvert';
update public.messages set statut = 'resolu'    where statut = 'clos';

-- ── Table des MESSAGES du fil ─────────────────────────────────────────────
create table if not exists public.support_messages (
  id          uuid primary key default gen_random_uuid(),
  message_id  uuid not null references public.messages(id) on delete cascade,
  author_id   uuid not null default auth.uid(),
  author_role text not null default 'client',        -- forcé par trigger (jamais la valeur client)
  body        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists support_messages_msg_idx on public.support_messages (message_id, created_at);

alter table public.support_messages enable row level security;

-- Lecture d'un message du fil = être l'auteur de la demande, OU être le support (CEO).
drop policy if exists support_messages_select on public.support_messages;
create policy support_messages_select on public.support_messages
  for select to authenticated
  using (exists (select 1 from public.messages m
                  where m.id = support_messages.message_id
                    and (m.user_id = auth.uid() or public.fp_is_admin())));

-- Écriture = (c'est MA demande ET j'écris en mon nom) OU je suis le support.
drop policy if exists support_messages_insert on public.support_messages;
create policy support_messages_insert on public.support_messages
  for insert to authenticated
  with check (author_id = auth.uid()
              and exists (select 1 from public.messages m
                           where m.id = message_id
                             and (m.user_id = auth.uid() or public.fp_is_admin())));

-- ── Trigger : force author_role (jamais la valeur fournie par le client) ──
create or replace function public.fp_support_msg_before()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  new.author_id := auth.uid();
  new.author_role := case when public.fp_is_admin() then 'support' else 'client' end;
  return new;
end $$;
drop trigger if exists trg_support_msg_before on public.support_messages;
create trigger trg_support_msg_before before insert on public.support_messages
  for each row execute function public.fp_support_msg_before();

-- ── Trigger : met à jour la demande parente (dernier message, statut, réouverture) ──
create or replace function public.fp_support_touch_parent()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  update public.messages m set
    last_msg_at   = new.created_at,
    last_msg_role = new.author_role,
    updated_at    = now(),
    statut = case
               when new.author_role = 'support' then 'repondu'
               -- une réponse du client rouvre une demande répondue/résolue
               when new.author_role = 'client' and m.statut in ('repondu','resolu','clos') then 'en_cours'
               when new.author_role = 'client' and m.statut = 'nouveau' then 'en_cours'
               else m.statut
             end
  where m.id = new.message_id;
  return new;
end $$;
drop trigger if exists trg_support_touch_parent on public.support_messages;
create trigger trg_support_touch_parent after insert on public.support_messages
  for each row execute function public.fp_support_touch_parent();

-- ── Trigger : init de la demande (1er message = le corps de la demande) ───
create or replace function public.fp_support_demande_before()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  new.last_msg_at   := coalesce(new.last_msg_at, now());
  new.last_msg_role := coalesce(new.last_msg_role, 'client');
  if new.statut is null then new.statut := 'nouveau'; end if;
  return new;
end $$;
drop trigger if exists trg_support_demande_before on public.messages;
create trigger trg_support_demande_before before insert on public.messages
  for each row execute function public.fp_support_demande_before();

-- ── RPC : marquer une demande « lue » par l'appelant (le client ne peut pas UPDATE messages) ──
create or replace function public.fp_support_vu(p_message_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if public.fp_is_admin() then
    update public.messages set vu_support_at = now() where id = p_message_id;
  else
    update public.messages set vu_client_at = now() where id = p_message_id and user_id = auth.uid();
  end if;
end $$;
revoke all on function public.fp_support_vu(uuid) from public;
grant execute on function public.fp_support_vu(uuid) to authenticated;

-- Index de tri/filtre côté support.
create index if not exists messages_lastmsg_idx on public.messages (last_msg_at desc);
create index if not exists messages_societe_idx on public.messages (societe);
