-- Devis Pro : relances automatiques par e-mail des factures impayées.
-- À exécuter après 0005_push_notifications.sql.
--
-- Principe :
--   - l'app envoie, pour chaque facture émise, un résumé (« créance ») : client, e-mail, reste dû, échéance ;
--   - chaque matin, une tâche pg_cron envoie les relances dues (J+1, J+8, J+15 après l'échéance)
--     via l'API Resend (pg_net), et les note dans reminder_log ;
--   - une facture payée, soldée par avoir, ou dont l'option est désactivée n'est plus relancée.
--
-- Prérequis (Dashboard > Project Settings > Vault, ou en SQL) :
--   select vault.create_secret('re_xxx', 'resend_api_key');
--   select vault.create_secret('Devis Pro <relances@votre-domaine.fr>', 'reminder_from');
-- Le domaine de l'adresse d'envoi doit être vérifié dans Resend.

create schema if not exists extensions;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- ---------- Créances (une ligne par facture émise) ----------

create table if not exists public.receivables (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  doc_id text not null,
  doc_number text not null,
  open boolean not null,          -- envoyée, non payée, reste dû > 0
  auto boolean not null,          -- relances automatiques activées par l'artisan
  due_date date not null,
  client_name text not null default '',
  client_email text not null default '',
  amount_label text not null,     -- « 1 440,00 € » (formaté par l'app)
  invoice_date_label text not null,
  due_date_label text not null,
  company_name text not null default '',
  company_email text not null default '',
  company_phone text not null default '',
  iban text not null default '',
  levels_sent int not null default 0 check (levels_sent between 0 and 3),
  last_sent_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, doc_id)
);

create index if not exists receivables_due_idx on public.receivables (due_date) where open and auto;

alter table public.receivables enable row level security;

drop policy if exists "receivables_select_own" on public.receivables;
create policy "receivables_select_own" on public.receivables
  for select to authenticated using (user_id = (select auth.uid()));
-- Pas d'écriture directe : uniquement via sync_receivables (levels_sent n'est jamais modifiable par l'app).
revoke insert, update, delete on public.receivables from anon, authenticated;

-- Historique des relances envoyées par le serveur.
create table if not exists public.reminder_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  doc_id text not null,
  level int not null,
  sent_to text not null,
  request_id bigint,
  sent_at timestamptz not null default now()
);

create index if not exists reminder_log_user_idx on public.reminder_log (user_id, doc_id);

alter table public.reminder_log enable row level security;

drop policy if exists "reminder_log_select_own" on public.reminder_log;
create policy "reminder_log_select_own" on public.reminder_log
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.reminder_log from anon, authenticated;

-- ---------- Envoi depuis l'app ----------

create or replace function public.sync_receivables(p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'invalid payload';
  end if;

  for v in select * from jsonb_array_elements(p_items) loop
    insert into public.receivables as r (
      user_id, doc_id, doc_number, open, auto, due_date, client_name, client_email,
      amount_label, invoice_date_label, due_date_label, company_name, company_email, company_phone, iban, updated_at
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
      now()
    )
    on conflict (user_id, doc_id) do update set
      doc_number = excluded.doc_number,
      open = excluded.open,
      auto = excluded.auto,
      due_date = excluded.due_date,
      client_name = excluded.client_name,
      -- Nouvelle adresse du client : le cycle de relances repart (le client n'a peut-être rien reçu).
      levels_sent = case when r.client_email <> excluded.client_email then 0 else r.levels_sent end,
      client_email = excluded.client_email,
      amount_label = excluded.amount_label,
      invoice_date_label = excluded.invoice_date_label,
      due_date_label = excluded.due_date_label,
      company_name = excluded.company_name,
      company_email = excluded.company_email,
      company_phone = excluded.company_phone,
      iban = excluded.iban,
      updated_at = now();
  end loop;
end;
$$;

revoke all on function public.sync_receivables(jsonb) from public, anon;
grant execute on function public.sync_receivables(jsonb) to authenticated;

-- ---------- Contenu des e-mails ----------

create or replace function public.html_escape(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(replace(replace(replace(replace(coalesce(p, ''),
    '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;');
$$;

create or replace function public.reminder_email(r public.receivables, p_level int, p_from text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_company text := coalesce(nullif(r.company_name, ''), 'Votre artisan');
  v_ref text;
  v_body text;
  v_subject text;
  v_msg jsonb;
begin
  v_ref := format('la facture n° <strong>%s</strong> du %s, d’un montant de <strong>%s</strong>, arrivée à échéance le %s',
    public.html_escape(r.doc_number), public.html_escape(r.invoice_date_label),
    public.html_escape(r.amount_label), public.html_escape(r.due_date_label));

  if p_level = 1 then
    v_subject := format('Rappel : facture %s à régler', r.doc_number);
    v_body := format('Sauf erreur de notre part, %s, reste impayée. Il s’agit peut-être d’un simple oubli : merci de bien vouloir procéder au règlement.', v_ref);
  elsif p_level = 2 then
    v_subject := format('2e rappel : facture %s impayée', r.doc_number);
    v_body := format('Malgré notre précédent rappel, %s, n’a toujours pas été réglée. Merci d’effectuer le paiement dans les meilleurs délais.', v_ref);
  else
    v_subject := format('Dernier rappel avant recouvrement : facture %s', r.doc_number);
    v_body := format('Malgré nos relances, %s, demeure impayée. Sans règlement sous 8 jours, nous serons contraints d’appliquer les pénalités de retard prévues ainsi que l’indemnité forfaitaire de 40 € pour frais de recouvrement, et d’engager une procédure de recouvrement.', v_ref);
  end if;

  v_msg := jsonb_build_object(
    -- Nom de l'artisan affiché, adresse d'envoi technique (domaine vérifié) ; les réponses vont à l'artisan.
    'from', format('%s <%s>',
      regexp_replace(v_company, '[<>"\r\n]', '', 'g'),
      coalesce(substring(p_from from '<([^>]+)>'), p_from)),
    'to', jsonb_build_array(r.client_email),
    'subject', format('%s — %s', v_subject, v_company),
    'html', format(
      '<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1b1b1f;max-width:560px">'
      '<p>Bonjour%s,</p><p>%s</p>%s'
      '<p>Si vous avez déjà effectué le règlement, merci de ne pas tenir compte de ce message.</p>'
      '<p>Cordialement,<br>%s%s</p></div>',
      case when r.client_name <> '' then ' ' || public.html_escape(r.client_name) else '' end,
      v_body,
      case when r.iban <> '' then format('<p>Règlement par virement : IBAN <strong>%s</strong></p>', public.html_escape(r.iban)) else '' end,
      public.html_escape(v_company),
      case when r.company_phone <> '' then '<br>' || public.html_escape(r.company_phone) else '' end
    )
  );
  if r.company_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    v_msg := v_msg || jsonb_build_object('reply_to', r.company_email);
  end if;
  return v_msg;
end;
$$;

-- ---------- Tâche quotidienne ----------

create or replace function public.send_due_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_from text;
  v_today date := (now() at time zone 'Europe/Paris')::date;
  v_schedule int[] := array[1, 8, 15];   -- jours après l'échéance (identique à l'app)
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
       and x.levels_sent < 3
       and x.client_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
       and v_today >= x.due_date + v_schedule[x.levels_sent + 1]
       -- au moins 7 jours entre deux relances (même pour une facture déjà très en retard)
       and (x.last_sent_at is null or (x.last_sent_at at time zone 'Europe/Paris')::date <= v_today - 7)
       -- garde-fou anti-abus : 50 relances par jour et par compte au maximum
       and (select count(*) from public.reminder_log l
             where l.user_id = x.user_id and l.sent_at > now() - interval '1 day') < 50
     order by x.due_date
     limit 500
     for update skip locked
  loop
    v_level := r.levels_sent + 1;
    -- La requête part à la validation de la transaction ; la clé d'idempotence évite tout doublon côté Resend.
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
revoke all on function public.reminder_email(public.receivables, int, text) from public, anon, authenticated;

-- Tous les jours à 8 h UTC (9 h ou 10 h en France).
select cron.unschedule(jobid) from cron.job where jobname = 'devis-pro-relances';
select cron.schedule('devis-pro-relances', '0 8 * * *', $$select public.send_due_reminders()$$);
