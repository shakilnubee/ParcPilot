-- 2026-12-26 — MAILS À NE PLUS PROPOSER : une règle par décision « Retirer » de l'utilisateur (demande du 24/12/2026).
--
-- gmail_regles : lue par la fonction serveur gmail-actions à chaque récupération (automatique ou « Récupérer les mails »),
-- gérée depuis Suivi & alertes → À vérifier → « Mails écartés ». Un mail écarté n'est PAS perdu : il est rangé dans
-- gmail_a_verifier avec le statut 'ecarte' et son motif, et se restaure d'un clic. Rien n'est supprimé dans Gmail.
--
-- Cloisonnement : chaque société ne voit et ne modifie que SES règles (mêmes fonctions que les autres tables : fp_is_ceo / fp_societe).
-- 100 % ADDITIF et IDEMPOTENT (rejouable). Aucune donnée existante touchée.
-- RETOUR ARRIÈRE : drop table if exists public.gmail_regles;   (les mails écartés restent en base et se restaurent)

begin;

create table if not exists public.gmail_regles (
  id            text primary key,
  societe       text not null,
  nom           text not null,
  type          text not null check (type in ('similaire', 'expediteur')),
  expediteur    text not null check (length(trim(expediteur)) > 2),
  objet         text not null default '',
  pieces        text not null default 'toutes' check (pieces in ('sans', 'avec', 'toutes')),
  notification  text not null default '',
  domaine       text not null default '',
  actif         boolean not null default true,
  cree_le       timestamptz not null default now(),
  cree_par      uuid,
  -- une règle « similaire » sans objet type écarterait tout l'expéditeur
  constraint gmail_regles_objet_requis check (type = 'expediteur' or length(replace(replace(objet, '…', ''), ' ', '')) >= 3)
);
create index if not exists gmail_regles_societe_idx on public.gmail_regles (societe);

alter table public.gmail_regles enable row level security;
revoke all on public.gmail_regles from anon, authenticated;
grant select, insert, update, delete on public.gmail_regles to authenticated;

drop policy if exists tenant_gmail_regles on public.gmail_regles;
create policy tenant_gmail_regles on public.gmail_regles
  for all to authenticated
  using (public.fp_is_ceo() or societe = public.fp_societe())
  with check (public.fp_is_ceo() or societe = public.fp_societe());

commit;
