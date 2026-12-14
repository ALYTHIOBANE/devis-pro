-- Devis Pro : synchronisation en ligne
-- À exécuter une fois dans Supabase (SQL Editor > New query > Run),
-- ou avec la CLI : supabase db push

-- Une seule table générique : chaque client, document ou réglage est une ligne.
create table if not exists public.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('client', 'doc', 'settings')),
  id text not null,
  data jsonb,
  deleted boolean not null default false,
  -- Date de modification côté appareil : sert à « la dernière modification gagne ».
  updated_at timestamptz not null,
  -- Date d'écriture côté serveur : sert de curseur pour télécharger les nouveautés.
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, kind, id)
);

create index if not exists records_pull_idx on public.records (user_id, server_updated_at);

-- Horodatage serveur + protection : une écriture plus ancienne n'écrase jamais une plus récente.
create or replace function public.records_before_write()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return old; -- on garde la version la plus récente
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists records_before_write on public.records;
create trigger records_before_write
before insert or update on public.records
for each row execute function public.records_before_write();

-- Sécurité : chaque utilisateur ne voit et ne modifie que ses propres lignes.
alter table public.records enable row level security;

drop policy if exists "records_select_own" on public.records;
create policy "records_select_own" on public.records
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "records_insert_own" on public.records;
create policy "records_insert_own" on public.records
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "records_update_own" on public.records;
create policy "records_update_own" on public.records
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "records_delete_own" on public.records;
create policy "records_delete_own" on public.records
  for delete to authenticated using (user_id = (select auth.uid()));

-- Suppression du compte depuis l'app (obligatoire pour l'App Store).
-- Supprime l'utilisateur ; ses lignes partent avec (on delete cascade).
create or replace function public.delete_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
