-- Devis Pro : confirmation automatique des paiements via le compte marchand PayDunya de l'artisan.
-- À exécuter après 0007_online_payment.sql, puis déployer l'Edge Function supabase/functions/paydunya.
--
-- Principe :
--   - l'artisan relie son compte PayDunya (3 clés) : elles sont chiffrées dans le Vault et ne sont
--     plus jamais lisibles par l'app ni par la page publique, seulement par l'Edge Function (service_role) ;
--   - sur la page de paiement, « Payer maintenant » crée une facture PayDunya (Wave, Orange Money, carte…) ;
--   - au retour du client, à la notification IPN de PayDunya et à chaque synchro de l'app, l'Edge Function
--     interroge l'API PayDunya (« confirm ») : seule cette réponse fait foi ;
--   - paiement confirmé => notification push à l'artisan, et la facture passe à « Payée » dans l'app.

-- ---------- Comptes marchands ----------

create table if not exists public.merchant_accounts (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  provider text not null default 'paydunya' check (provider = 'paydunya'),
  mode text not null check (mode in ('test', 'live')),
  master_key_id uuid not null,   -- identifiants des secrets dans vault.secrets
  private_key_id uuid not null,
  token_id uuid not null,
  connected_at timestamptz not null default now()
);

alter table public.merchant_accounts enable row level security;
drop policy if exists "merchant_accounts_select_own" on public.merchant_accounts;
create policy "merchant_accounts_select_own" on public.merchant_accounts
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.merchant_accounts from anon, authenticated;
-- Les identifiants de secrets ne servent à rien sans accès au Vault, mais on ne les expose pas non plus.
revoke select on public.merchant_accounts from anon, authenticated;
grant select (user_id, provider, mode, connected_at) on public.merchant_accounts to authenticated;

create or replace function public.connect_paydunya(p_master_key text, p_private_key text, p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_mode text;
  v_old public.merchant_accounts;
  v_master uuid;
  v_private uuid;
  v_token uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  p_master_key := trim(coalesce(p_master_key, ''));
  p_private_key := trim(coalesce(p_private_key, ''));
  p_token := trim(coalesce(p_token, ''));
  if length(p_master_key) < 10 or length(p_private_key) < 10 or length(p_token) < 10
     or length(p_master_key) > 200 or length(p_private_key) > 200 or length(p_token) > 200 then
    raise exception 'invalid keys';
  end if;
  -- Les clés privées PayDunya commencent par test_private_ (bac à sable) ou live_private_ (production).
  v_mode := case
    when p_private_key like 'test\_private\_%' then 'test'
    when p_private_key like 'live\_private\_%' then 'live'
  end;
  if v_mode is null then
    raise exception 'invalid private key';
  end if;

  select * into v_old from public.merchant_accounts where user_id = v_uid;
  if found then
    perform vault.update_secret(v_old.master_key_id, p_master_key);
    perform vault.update_secret(v_old.private_key_id, p_private_key);
    perform vault.update_secret(v_old.token_id, p_token);
    update public.merchant_accounts set mode = v_mode, connected_at = now() where user_id = v_uid;
  else
    v_master := vault.create_secret(p_master_key, 'paydunya_master_' || v_uid);
    v_private := vault.create_secret(p_private_key, 'paydunya_private_' || v_uid);
    v_token := vault.create_secret(p_token, 'paydunya_token_' || v_uid);
    insert into public.merchant_accounts (user_id, mode, master_key_id, private_key_id, token_id)
    values (v_uid, v_mode, v_master, v_private, v_token);
  end if;
  return v_mode;
end;
$$;

revoke all on function public.connect_paydunya(text, text, text) from public, anon;
grant execute on function public.connect_paydunya(text, text, text) to authenticated;

create or replace function public.disconnect_paydunya()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.merchant_accounts;
begin
  select * into v from public.merchant_accounts where user_id = auth.uid();
  if not found then
    return;
  end if;
  delete from vault.secrets where id in (v.master_key_id, v.private_key_id, v.token_id);
  delete from public.merchant_accounts where user_id = v.user_id;
end;
$$;

revoke all on function public.disconnect_paydunya() from public, anon;
grant execute on function public.disconnect_paydunya() to authenticated;

-- Suppression du compte : on efface aussi les clés du Vault.
create or replace function public.merchant_accounts_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets where id in (old.master_key_id, old.private_key_id, old.token_id);
  return old;
end;
$$;

drop trigger if exists merchant_accounts_cleanup on public.merchant_accounts;
create trigger merchant_accounts_cleanup
after delete on public.merchant_accounts
for each row execute function public.merchant_accounts_cleanup();

-- Lecture des clés : réservée à l'Edge Function (rôle service_role).
create or replace function public.merchant_keys_for(p_user_id uuid)
returns table (mode text, master_key text, private_key text, token text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.mode,
         (select decrypted_secret from vault.decrypted_secrets where id = m.master_key_id),
         (select decrypted_secret from vault.decrypted_secrets where id = m.private_key_id),
         (select decrypted_secret from vault.decrypted_secrets where id = m.token_id)
    from public.merchant_accounts m
   where m.user_id = p_user_id;
$$;

revoke all on function public.merchant_keys_for(uuid) from public, anon, authenticated;
grant execute on function public.merchant_keys_for(uuid) to service_role;

-- ---------- Montant dû (entier, en FCFA) envoyé par l'app ----------

alter table public.receivables add column if not exists amount_due numeric(14, 2) not null default 0;

-- sync_receivables : même version que 0007 + amount_due.
create or replace function public.sync_receivables(p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v jsonb;
  v_card text;
  v_site text;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'invalid payload';
  end if;

  for v in select * from jsonb_array_elements(p_items) loop
    v_card := case when v->>'card_url' ~ '^https://[^\s"<>]+$' then left(v->>'card_url', 500) else '' end;
    v_site := case when v->>'site_url' ~ '^https://[^\s"<>]+$' then left(v->>'site_url', 200) else '' end;

    insert into public.receivables as r (
      user_id, doc_id, doc_number, open, auto, due_date, client_name, client_email,
      amount_label, invoice_date_label, due_date_label, company_name, company_email, company_phone, iban,
      country, wave_number, om_number, card_url, site_url, amount_due, updated_at
    ) values (
      v_uid,
      left(v->>'doc_id', 100),
      left(v->>'doc_number', 40),
      coalesce((v->>'open')::boolean, false),
      coalesce((v->>'auto')::boolean, false),
      (v->>'due_date')::date,
      left(coalesce(v->>'client_name', ''), 200),
      left(lower(trim(coalesce(v->>'client_email', ''))), 254),
      left(v->>'amount_label', 40),
      left(v->>'invoice_date_label', 40),
      left(v->>'due_date_label', 40),
      left(coalesce(v->>'company_name', ''), 200),
      left(lower(trim(coalesce(v->>'company_email', ''))), 254),
      left(coalesce(v->>'company_phone', ''), 40),
      left(coalesce(v->>'iban', ''), 50),
      case when v->>'country' = 'FR' then 'FR' else 'SN' end,
      left(coalesce(v->>'wave_number', ''), 30),
      left(coalesce(v->>'om_number', ''), 30),
      v_card,
      v_site,
      greatest(0, least(coalesce((v->>'amount_due')::numeric, 0), 1e12)),
      now()
    )
    on conflict (user_id, doc_id) do update set
      doc_number = excluded.doc_number,
      open = excluded.open,
      auto = excluded.auto,
      due_date = excluded.due_date,
      client_name = excluded.client_name,
      levels_sent = case when r.client_email <> excluded.client_email then 0 else r.levels_sent end,
      client_email = excluded.client_email,
      amount_label = excluded.amount_label,
      invoice_date_label = excluded.invoice_date_label,
      due_date_label = excluded.due_date_label,
      company_name = excluded.company_name,
      company_email = excluded.company_email,
      company_phone = excluded.company_phone,
      iban = excluded.iban,
      country = excluded.country,
      wave_number = excluded.wave_number,
      om_number = excluded.om_number,
      card_url = excluded.card_url,
      site_url = excluded.site_url,
      amount_due = excluded.amount_due,
      declared_at = case when excluded.open then r.declared_at end,
      declared_method = case when excluded.open then r.declared_method end,
      declared_ref = case when excluded.open then r.declared_ref end,
      declared_name = case when excluded.open then r.declared_name end,
      declared_ip = case when excluded.open then r.declared_ip end,
      updated_at = now();
  end loop;
end;
$$;

revoke all on function public.sync_receivables(jsonb) from public, anon;
grant execute on function public.sync_receivables(jsonb) to authenticated;

-- ---------- Sessions de paiement PayDunya ----------

create table if not exists public.payment_sessions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  doc_id text not null,
  pay_token text not null,               -- jeton de la page publique (receivables.pay_token)
  provider text not null default 'paydunya',
  provider_token text not null unique,    -- jeton de la facture PayDunya
  checkout_url text not null,
  mode text not null check (mode in ('test', 'live')),
  amount numeric(14, 2) not null,
  status text not null default 'pending' check (status in ('pending', 'completed', 'cancelled', 'failed')),
  customer_name text,
  customer_phone text,
  receipt_url text,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  completed_at timestamptz,
  applied_at timestamptz                  -- pris en compte par l'app (facture passée à « Payée »)
);

create index if not exists payment_sessions_pay_token_idx on public.payment_sessions (pay_token, status);
create index if not exists payment_sessions_user_idx on public.payment_sessions (user_id, status);

alter table public.payment_sessions enable row level security;
drop policy if exists "payment_sessions_select_own" on public.payment_sessions;
create policy "payment_sessions_select_own" on public.payment_sessions
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.payment_sessions from anon, authenticated;

create or replace function public.mark_payment_applied(p_session_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payment_sessions set applied_at = now()
   where id = p_session_id and user_id = auth.uid() and status = 'completed' and applied_at is null;
$$;

revoke all on function public.mark_payment_applied(bigint) from public, anon;
grant execute on function public.mark_payment_applied(bigint) to authenticated;

-- Pas de relance tant qu'un paiement en ligne vient d'aboutir (le temps que l'app synchronise).
create or replace function public.receivable_paid_online(p_user_id uuid, p_doc_id text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.payment_sessions s
                  where s.user_id = p_user_id and s.doc_id = p_doc_id and s.status = 'completed');
$$;

-- ---------- Page publique : indique si le paiement en ligne est disponible ----------

create or replace function public.get_payment(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.receivables;
  v_paid timestamptz;
begin
  if p_token is null or length(p_token) <> 64 then
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into r from public.receivables where pay_token = p_token;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  select max(completed_at) into v_paid from public.payment_sessions
   where pay_token = p_token and status = 'completed';
  return jsonb_build_object(
    'status', case
      when v_paid is not null then 'paid'
      when not r.open then 'closed'
      when r.declared_at is not null then 'declared'
      else 'open' end,
    'paid_at', v_paid,
    'online', r.country = 'SN' and r.amount_due > 0
              and exists (select 1 from public.merchant_accounts m where m.user_id = r.user_id),
    'doc_number', r.doc_number,
    'amount_label', r.amount_label,
    'invoice_date_label', r.invoice_date_label,
    'due_date_label', r.due_date_label,
    'client_name', r.client_name,
    'company_name', r.company_name,
    'company_phone', r.company_phone,
    'country', r.country,
    'wave_number', case when r.country = 'SN' then r.wave_number else '' end,
    'om_number', case when r.country = 'SN' then r.om_number else '' end,
    'card_url', r.card_url,
    'iban', r.iban,
    'declared_at', r.declared_at,
    'declared_method', r.declared_method
  );
end;
$$;

revoke all on function public.get_payment(text) from public;
grant execute on function public.get_payment(text) to anon, authenticated;

-- ---------- Notification push : paiement reçu ----------

create or replace function public.notify_payment_completed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_messages jsonb;
  r public.receivables;
begin
  select * into r from public.receivables where user_id = new.user_id and doc_id = new.doc_id;
  select jsonb_agg(jsonb_build_object(
           'to', t.token,
           'title', 'Paiement reçu ✅',
           'body', format('%s a payé la facture %s (%s) via PayDunya.',
                          coalesce(nullif(new.customer_name, ''), nullif(r.client_name, ''), 'Votre client'),
                          r.doc_number, r.amount_label),
           'data', jsonb_build_object('type', 'payment_completed', 'docId', new.doc_id),
           'sound', 'default',
           'channelId', 'signatures',
           'priority', 'high'
         ))
    into v_messages
    from public.push_tokens t
   where t.user_id = new.user_id;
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
  raise warning 'notify_payment_completed: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists payment_sessions_completed on public.payment_sessions;
create trigger payment_sessions_completed
after update of status on public.payment_sessions
for each row
when (old.status <> 'completed' and new.status = 'completed')
execute function public.notify_payment_completed();

-- ---------- Relances : jamais après un paiement en ligne abouti ----------

create or replace function public.send_due_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_from text;
  v_today date := (now() at time zone 'Africa/Dakar')::date;
  v_schedule int[] := array[1, 8, 15];
  v_count int := 0;
  r public.receivables;
  v_level int;
  v_req bigint;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key';
  select decrypted_secret into v_from from vault.decrypted_secrets where name = 'reminder_from';
  if v_key is null or v_from is null then
    raise warning 'send_due_reminders : secrets resend_api_key / reminder_from absents du Vault';
    return 0;
  end if;

  for r in
    select * from public.receivables x
     where x.open and x.auto
       and x.declared_at is null
       and not public.receivable_paid_online(x.user_id, x.doc_id)
       and x.levels_sent < 3
       and x.client_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
       and v_today >= x.due_date + v_schedule[x.levels_sent + 1]
       and (x.last_sent_at is null or (x.last_sent_at at time zone 'Africa/Dakar')::date <= v_today - 7)
       and (select count(*) from public.reminder_log l
             where l.user_id = x.user_id and l.sent_at > now() - interval '1 day') < 50
     order by x.due_date
     limit 500
     for update skip locked
  loop
    v_level := r.levels_sent + 1;
    v_req := net.http_post(
      url := 'https://api.resend.com/emails',
      body := public.reminder_email(r, v_level, v_from),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || v_key,
        'Idempotency-Key', format('reminder/%s/%s/%s', r.user_id, r.doc_id, v_level)
      ),
      timeout_milliseconds := 10000
    );
    update public.receivables
       set levels_sent = v_level, last_sent_at = now()
     where user_id = r.user_id and doc_id = r.doc_id;
    insert into public.reminder_log (user_id, doc_id, level, sent_to, request_id)
    values (r.user_id, r.doc_id, v_level, r.client_email, v_req);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.send_due_reminders() from public, anon, authenticated;
