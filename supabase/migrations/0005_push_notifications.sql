-- Devis Pro : notification push à l'artisan quand un client signe un devis à distance.
-- À exécuter après 0004_remote_signature.sql.
-- Envoi via l'API Expo Push (https://exp.host/--/api/v2/push/send) avec l'extension pg_net,
-- directement depuis un trigger : pas de serveur ni d'Edge Function à déployer.

create schema if not exists extensions;
create extension if not exists pg_net with schema extensions;

-- Appareils de l'artisan (un jeton Expo par téléphone).
create table if not exists public.push_tokens (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[.+\]$'),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);

create index if not exists push_tokens_user_idx on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;

drop policy if exists "push_tokens_select_own" on public.push_tokens;
create policy "push_tokens_select_own" on public.push_tokens
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "push_tokens_delete_own" on public.push_tokens;
create policy "push_tokens_delete_own" on public.push_tokens
  for delete to authenticated using (user_id = (select auth.uid()));

-- Enregistrement via fonction : un téléphone qui change de compte « récupère » son jeton.
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  insert into public.push_tokens (token, user_id, platform, updated_at)
  values (p_token, auth.uid(), p_platform, now())
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end;
$$;

revoke all on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;

-- Envoi de la notification au moment où le devis passe de « en attente » à « signé ».
create or replace function public.notify_devis_signed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_messages jsonb;
begin
  select jsonb_agg(jsonb_build_object(
           'to', t.token,
           'title', 'Devis signé ✍️',
           'body', format('%s a signé le devis %s (%s TTC).', new.signer_name, new.doc_number, new.total_ttc),
           'data', jsonb_build_object('type', 'devis_signed', 'docId', new.doc_id),
           'sound', 'default',
           'channelId', 'signatures',
           'priority', 'high'
         ))
    into v_messages
    from public.push_tokens t
   where t.user_id = new.user_id;

  -- L'API Expo accepte 100 messages par requête : largement assez pour les appareils d'un artisan.
  if v_messages is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_messages,
      headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb,
      timeout_milliseconds := 5000
    );
  end if;
  return new;
exception when others then
  -- Une notification ratée ne doit jamais empêcher l'enregistrement de la signature.
  raise warning 'notify_devis_signed: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists sign_requests_notify on public.sign_requests;
create trigger sign_requests_notify
after update of status on public.sign_requests
for each row
when (old.status = 'pending' and new.status = 'signed')
execute function public.notify_devis_signed();
