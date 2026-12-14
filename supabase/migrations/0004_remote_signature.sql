-- Devis Pro : signature des devis à distance (lien envoyé au client).
-- À exécuter après 0003_avoirs.sql.
--
-- Sécurité :
-- - L'artisan crée la demande (insert) et la lit ; il ne peut PAS écrire la signature lui-même.
-- - Le client (non connecté, rôle anon) n'a accès à rien directement : uniquement aux deux
--   fonctions get_sign_request / submit_signature, et seulement avec le jeton secret du lien.

create table if not exists public.sign_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  token text not null unique check (length(token) >= 40),
  doc_id text not null,
  doc_number text not null,
  -- Aperçu du devis (HTML généré par l'app, affiché dans un cadre isolé sur la page de signature).
  html text not null check (length(html) < 500000),
  total_ttc text not null,
  issuer_name text not null default '',
  -- Texte « Bon pour accord » fixé à la création : le client ne peut pas le modifier.
  consent text not null,
  -- Empreinte SHA-256 du devis au moment de l'envoi.
  fingerprint text not null,
  status text not null default 'pending' check (status in ('pending', 'signed', 'cancelled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  signed_at timestamptz,
  signer_name text,
  signature jsonb,
  signer_ip text,
  signer_user_agent text,
  applied_at timestamptz
);

create index if not exists sign_requests_user_idx on public.sign_requests (user_id, status);

alter table public.sign_requests enable row level security;

drop policy if exists "sign_requests_select_own" on public.sign_requests;
create policy "sign_requests_select_own" on public.sign_requests
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "sign_requests_insert_own" on public.sign_requests;
create policy "sign_requests_insert_own" on public.sign_requests
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and signature is null and signed_at is null and signer_name is null and applied_at is null
    and expires_at <= now() + interval '90 days'
  );

-- Aucune mise à jour directe : uniquement via les fonctions ci-dessous.
revoke update, delete on public.sign_requests from authenticated, anon;

-- ---------- Côté artisan ----------

create or replace function public.cancel_sign_request(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.sign_requests
     set status = 'cancelled'
   where id = p_id and user_id = auth.uid() and status = 'pending';
$$;

create or replace function public.mark_sign_request_applied(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.sign_requests
     set applied_at = now()
   where id = p_id and user_id = auth.uid() and status = 'signed';
$$;

revoke all on function public.cancel_sign_request(uuid) from public, anon;
revoke all on function public.mark_sign_request_applied(uuid) from public, anon;
grant execute on function public.cancel_sign_request(uuid) to authenticated;
grant execute on function public.mark_sign_request_applied(uuid) to authenticated;

-- ---------- Côté client (page web publique) ----------

create or replace function public.get_sign_request(p_token text)
returns json
language plpgsql
security definer
set search_path = ''
stable
as $$
declare
  r public.sign_requests;
begin
  select * into r from public.sign_requests where token = p_token;
  if not found then
    return json_build_object('status', 'not_found');
  end if;
  return json_build_object(
    'status', case when r.status = 'pending' and r.expires_at < now() then 'expired' else r.status end,
    'doc_number', r.doc_number,
    'issuer_name', r.issuer_name,
    'total_ttc', r.total_ttc,
    'consent', r.consent,
    'html', case when r.status = 'pending' and r.expires_at >= now() then r.html else null end,
    'expires_at', r.expires_at,
    'signed_at', r.signed_at,
    'signer_name', r.signer_name
  );
end;
$$;

create or replace function public.submit_signature(
  p_token text,
  p_signer_name text,
  p_signature jsonb,
  p_agree boolean
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.sign_requests;
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
  v_ip text;
begin
  if p_agree is not true then
    raise exception 'consent required';
  end if;
  if p_signer_name is null or length(trim(p_signer_name)) not between 2 and 120 then
    raise exception 'invalid name';
  end if;
  if p_signature is null
     or jsonb_typeof(p_signature -> 'paths') <> 'array'
     or jsonb_array_length(p_signature -> 'paths') not between 1 and 300
     or pg_column_size(p_signature) > 200000
     or (p_signature ->> 'width')::numeric not between 50 and 4000
     or (p_signature ->> 'height')::numeric not between 50 and 4000 then
    raise exception 'invalid signature';
  end if;

  -- Verrou de ligne : deux envois simultanés ne peuvent pas signer deux fois.
  select * into r from public.sign_requests where token = p_token for update;
  if not found then
    raise exception 'not found';
  end if;
  if r.status <> 'pending' then
    raise exception 'not pending';
  end if;
  if r.expires_at < now() then
    raise exception 'expired';
  end if;

  v_ip := split_part(coalesce(v_headers ->> 'x-forwarded-for', v_headers ->> 'x-real-ip', ''), ',', 1);

  update public.sign_requests
     set status = 'signed',
         signed_at = now(),
         signer_name = trim(p_signer_name),
         signature = jsonb_build_object(
           'paths', p_signature -> 'paths',
           'width', (p_signature ->> 'width')::numeric,
           'height', (p_signature ->> 'height')::numeric
         ),
         signer_ip = nullif(trim(v_ip), ''),
         signer_user_agent = left(v_headers ->> 'user-agent', 300)
   where id = r.id;

  return json_build_object('status', 'signed', 'signed_at', now());
end;
$$;

revoke all on function public.get_sign_request(text) from public;
revoke all on function public.submit_signature(text, text, jsonb, boolean) from public;
grant execute on function public.get_sign_request(text) to anon, authenticated;
grant execute on function public.submit_signature(text, text, jsonb, boolean) to anon, authenticated;
