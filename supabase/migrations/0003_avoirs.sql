-- Devis Pro : numérotation des factures d'avoir (préfixe A-AAAA).
-- À exécuter après 0002_doc_numbers.sql. Seule la validation du préfixe change.

create or replace function public.allocate_doc_number(p_prefix text, p_floor integer default 0)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_value integer;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if p_prefix !~ '^[DFA]-[0-9]{4}$' then
    raise exception 'invalid prefix %', p_prefix;
  end if;

  insert into public.doc_counters as c (user_id, prefix, value)
  values (v_user, p_prefix, greatest(coalesce(p_floor, 0), 0) + 1)
  on conflict (user_id, prefix)
  do update set value = greatest(c.value, coalesce(p_floor, 0)) + 1
  returning c.value into v_value;

  return v_value;
end;
$$;

revoke all on function public.allocate_doc_number(text, integer) from public, anon;
grant execute on function public.allocate_doc_number(text, integer) to authenticated;
