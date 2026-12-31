-- « Administrateur de la plateforme » = CEO, partout.
-- fp_is_admin() ne regardait que la case is_admin : un compte rattaché à une société avec cette case cochée par erreur aurait ouvert les fichiers et la
-- messagerie d'aide de TOUTES les sociétés. Elle rend désormais la même réponse que fp_is_ceo() (is_admin ET aucune société).
-- Les règles qui l'appellent (fichiers « scans », messages, support_messages) suivent sans être réécrites. Aucune donnée modifiée. Rejouable.
create or replace function public.fp_is_admin()
returns boolean language sql stable security definer set search_path to 'public'
as $$ select public.fp_is_ceo() $$;

-- Retour arrière :
-- create or replace function public.fp_is_admin() returns boolean language sql stable security definer set search_path to 'public'
-- as $$ select coalesce((select is_admin from public.profiles where id = auth.uid()), false) $$;
