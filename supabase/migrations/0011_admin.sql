-- Devis Pro — console éditeur (administration de la plateforme).
--
-- Un administrateur est ajouté à la main, une seule fois, dans le SQL Editor :
--   insert into public.admins (user_id) select id from auth.users where email = 'vous@exemple.com';
-- Les statistiques et la liste des comptes ne sont lisibles que par la fonction admin (service_role),
-- qui vérifie d'abord que l'appelant figure dans cette table.

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
drop policy if exists "admins: lecture de sa propre ligne" on public.admins;
create policy "admins: lecture de sa propre ligne" on public.admins
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.admins from anon, authenticated;
grant select on public.admins to authenticated;
grant all on public.admins to service_role;

-- Abonnement Pro déclaré par l'app (il est géré par RevenueCat sur l'appareil) : sert uniquement
-- aux statistiques de la console, jamais à accorder un droit. RevenueCat reste la référence.
create table if not exists public.pro_reports (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  is_pro boolean not null,
  reported_at timestamptz not null default now()
);

alter table public.pro_reports enable row level security;
drop policy if exists "pro_reports: propriétaire" on public.pro_reports;
create policy "pro_reports: propriétaire" on public.pro_reports
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.pro_reports from anon, authenticated;
grant select, insert, update on public.pro_reports to authenticated;
grant all on public.pro_reports to service_role;

-- Journal des actions d'administration (blocages, déblocages).
create table if not exists public.admin_log (
  id bigint generated always as identity primary key,
  admin_id uuid not null references auth.users (id) on delete set null,
  action text not null,
  target_user uuid,
  details jsonb,
  at timestamptz not null default now()
);

alter table public.admin_log enable row level security;
revoke all on public.admin_log from anon, authenticated;
grant all on public.admin_log to service_role;

-- Chiffres clés de la plateforme.
create or replace function public.admin_overview()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with s as (
    select user_id, data from public.records where kind = 'settings' and not deleted
  ), d as (
    select user_id, data from public.records where kind = 'doc' and not deleted
  )
  select jsonb_build_object(
    'users_total', (select count(*) from auth.users),
    'users_new_30d', (select count(*) from auth.users where created_at > now() - interval '30 days'),
    'users_active_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'users_blocked', (select count(*) from auth.users where banned_until > now()),
        'pro_users', (select count(*) from public.pro_reports where is_pro),
    'by_country', coalesce((
      select jsonb_object_agg(c, n) from (
        select coalesce(nullif(s.data ->> 'country', ''), 'SN') c, count(*) n from s group by 1
      ) x), '{}'::jsonb),
    'docs_total', (select count(*) from d),
    'devis_30d', (select count(*) from d where d.data ->> 'type' = 'devis'
                    and (d.data ->> 'createdAt') > to_char(now() - interval '30 days', 'YYYY-MM-DD')),
    'factures_30d', (select count(*) from d where d.data ->> 'type' = 'facture'
                    and (d.data ->> 'createdAt') > to_char(now() - interval '30 days', 'YYYY-MM-DD')),
    'paydunya_linked', (select count(*) from public.merchant_accounts),
    'einvoice_active', (select count(*) from public.einvoice_accounts where status = 'active')
  );
$$;

-- Liste des comptes (recherche sur l'e-mail ou le nom de l'entreprise), du plus récent au plus ancien.
create or replace function public.admin_users(p_search text default '', p_limit int default 50, p_offset int default 0)
returns table (
  user_id uuid,
  email text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  banned_until timestamptz,
  company text,
  country text,
  is_pro boolean,
  docs bigint,
  factures bigint,
  last_activity timestamptz,
  is_admin boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id,
         u.email::text,
         u.created_at,
         u.last_sign_in_at,
         u.banned_until,
         coalesce(s.data ->> 'companyName', ''),
         coalesce(nullif(s.data ->> 'country', ''), 'SN'),
         coalesce((select p.is_pro from public.pro_reports p where p.user_id = u.id), false),
         (select count(*) from public.records r where r.user_id = u.id and r.kind = 'doc' and not r.deleted),
         (select count(*) from public.records r where r.user_id = u.id and r.kind = 'doc' and not r.deleted
                                                 and r.data ->> 'type' = 'facture'),
         (select max(r.server_updated_at) from public.records r where r.user_id = u.id),
         exists (select 1 from public.admins a where a.user_id = u.id)
    from auth.users u
    left join public.records s on s.user_id = u.id and s.kind = 'settings' and not s.deleted
   where coalesce(p_search, '') = ''
      or u.email ilike '%' || p_search || '%'
      or (s.data ->> 'companyName') ilike '%' || p_search || '%'
   order by u.created_at desc
   limit least(greatest(p_limit, 1), 100)
  offset greatest(p_offset, 0);
$$;

revoke execute on function public.admin_overview() from public, anon, authenticated;
revoke execute on function public.admin_users(text, int, int) from public, anon, authenticated;
grant execute on function public.admin_overview() to service_role;
grant execute on function public.admin_users(text, int, int) to service_role;
