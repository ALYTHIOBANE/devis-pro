-- Devis Pro : numérotation des devis et factures attribuée par le serveur.
-- Garantit des numéros uniques et continus même avec plusieurs appareils.
-- À exécuter après 0001_sync.sql.

create table if not exists public.doc_counters (
  user_id uuid not null references auth.users (id) on delete cascade,
  prefix text not null, -- ex : 'F-2026'
  value integer not null,
  primary key (user_id, prefix)
);

alter table public.doc_counters enable row level security;

-- Lecture seule pour l'utilisateur ; l'écriture passe uniquement par la fonction ci-dessous.
drop policy if exists "doc_counters_select_own" on public.doc_counters;
create policy "doc_counters_select_own" on public.doc_counters
  for select to authenticated using (user_id = (select auth.uid()));

-- Attribue le numéro suivant de façon atomique (verrou de ligne via upsert).
-- p_floor = plus grand numéro déjà connu de l'appareil (ex. numéros attribués avant la création du compte) :
-- le serveur ne redescend jamais en dessous.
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
  if p_prefix !~ '^[DF]-[0-9]{4}$' then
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
