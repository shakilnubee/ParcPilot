-- Lignes enregistrées SANS société (détail carburant et péages, liens d'offre d'achat) : elles reçoivent leur société, seulement là où elle est PROUVÉE.
-- Preuve exigée : le n° de facture de la ligne est celui d'une facture d'UNE SEULE société (détail), ou le véhicule de l'offre appartient à UNE SEULE société.
-- Sans preuve, ou avec deux sociétés possibles : la ligne n'est pas touchée. Rien n'est supprimé, aucun montant ne change.
-- Copie des lignes AVANT dans le schéma « archives » (fermé à l'API). Rejouable. En production : seulement avec accord, après la sauvegarde.
create schema if not exists archives;
revoke all on schema archives from public, anon, authenticated;
create table if not exists archives.sans_societe_20261231 (nom_table text not null, id text not null, societe_donnee text not null, ligne jsonb not null, copie_le timestamptz not null default now(), primary key (nom_table, id));

do $m$
declare attendu int; fait int;
begin
  insert into archives.sans_societe_20261231 (nom_table, id, societe_donnee, ligne)
  select 'total_conso_tx', t.id, min(f.societe), to_jsonb(t)
    from public.total_conso_tx t join public.factures f on f.numero_facture = t.facnum
   where t.societe is null and coalesce(btrim(t.facnum), '') <> ''
   group by t.id, t.* having count(distinct coalesce(f.societe, '')) = 1 and min(f.societe) is not null
  on conflict do nothing;
  insert into archives.sans_societe_20261231 (nom_table, id, societe_donnee, ligne)
  select 'offres_achat', o.id::text, min(v.societe), to_jsonb(o)
    from public.offres_achat o join public.vehicules v on v.id = o.vehicule_id or (coalesce(o.plaque, '') <> '' and regexp_replace(upper(v.immat), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(o.plaque), '[^A-Z0-9]', '', 'g'))
   where o.societe is null
   group by o.id, o.* having count(distinct coalesce(v.societe, '')) = 1 and min(v.societe) is not null
  on conflict do nothing;

  select count(*) into attendu from archives.sans_societe_20261231 a where (a.nom_table = 'total_conso_tx' and exists (select 1 from public.total_conso_tx t where t.id = a.id and t.societe is null))
                                                                       or (a.nom_table = 'offres_achat' and exists (select 1 from public.offres_achat o where o.id::text = a.id and o.societe is null));
  update public.total_conso_tx t set societe = a.societe_donnee from archives.sans_societe_20261231 a where a.nom_table = 'total_conso_tx' and a.id = t.id and t.societe is null;
  get diagnostics fait = row_count; attendu := attendu - fait;
  update public.offres_achat o set societe = a.societe_donnee from archives.sans_societe_20261231 a where a.nom_table = 'offres_achat' and a.id = o.id::text and o.societe is null;
  get diagnostics fait = row_count; attendu := attendu - fait;
  if attendu <> 0 then raise exception 'Rattachement annulé : % ligne(s) d''écart entre la copie et la mise à jour', attendu; end if;
  raise notice 'Lignes encore sans société (aucune preuve) : %', (select count(*) from public.total_conso_tx where societe is null) + (select count(*) from public.offres_achat where societe is null);
end $m$;

-- Retour arrière :
-- update public.total_conso_tx t set societe = null from archives.sans_societe_20261231 a where a.nom_table = 'total_conso_tx' and a.id = t.id;
-- update public.offres_achat o set societe = null from archives.sans_societe_20261231 a where a.nom_table = 'offres_achat' and a.id = o.id::text;
