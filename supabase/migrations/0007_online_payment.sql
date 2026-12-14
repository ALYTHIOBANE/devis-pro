-- Devis Pro : paiement en ligne des factures (Wave, Orange Money, carte) + adaptation Sénégal.
-- À exécuter après 0006_invoice_reminders.sql.
--
-- Principe : l'argent va directement du client à l'artisan (numéros Wave / Orange Money de l'artisan,
-- son lien de paiement carte). Le serveur ne touche jamais l'argent : il fournit
--   - une page publique site/payer.html#t=<jeton> par facture (montant, référence, moyens de paiement) ;
--   - la déclaration « J'ai payé » du client (moyen + référence de transaction), notifiée à l'artisan par push ;
--   - l'arrêt des relances tant qu'une déclaration attend la confirmation de l'artisan.

-- ---------- Nouvelles colonnes ----------

alter table public.receivables
  add column if not exists pay_token text,
  add column if not exists country text not null default 'SN',
  add column if not exists wave_number text not null default '',
  add column if not exists om_number text not null default '',
  add column if not exists card_url text not null default '',
  add column if not exists site_url text not null default '',
  add column if not exists declared_at timestamptz,
  add column if not exists declared_method text,
  add column if not exists declared_ref text,
  add column if not exists declared_name text,
  add column if not exists declared_ip text;

-- Jeton secret (256 bits) : 2 UUID v4 aléatoires concaténés, 64 caractères hexadécimaux.
update public.receivables
   set pay_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
 where pay_token is null;
alter table public.receivables
  alter column pay_token set default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  alter column pay_token set not null;
create unique index if not exists receivables_pay_token_idx on public.receivables (pay_token);

alter table public.receivables drop constraint if exists receivables_country_check;
alter table public.receivables add constraint receivables_country_check check (country in ('SN', 'FR'));
alter table public.receivables drop constraint if exists receivables_declared_method_check;
alter table public.receivables add constraint receivables_declared_method_check
  check (declared_method is null or declared_method in ('wave', 'orange_money', 'carte', 'virement', 'especes'));

-- ---------- Envoi depuis l'app (remplace la version de 0006) ----------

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
    -- Seuls des liens https sont acceptés (affichés sur une page publique et dans les e-mails).
    v_card := case when v->>'card_url' ~ '^https://[^\s"<>]+$' then left(v->>'card_url', 500) else '' end;
    v_site := case when v->>'site_url' ~ '^https://[^\s"<>]+$' then left(v->>'site_url', 200) else '' end;

    insert into public.receivables as r (
      user_id, doc_id, doc_number, open, auto, due_date, client_name, client_email,
      amount_label, invoice_date_label, due_date_label, company_name, company_email, company_phone, iban,
      country, wave_number, om_number, card_url, site_url, updated_at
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
      -- Facture payée (ou soldée) : la déclaration du client n'a plus lieu d'être.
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

-- L'artisan a traité la déclaration (confirmée -> payée, ou contestée -> les relances reprennent).
create or replace function public.clear_payment_declaration(p_doc_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.receivables
     set declared_at = null, declared_method = null, declared_ref = null, declared_name = null, declared_ip = null
   where user_id = auth.uid() and doc_id = p_doc_id;
$$;

revoke all on function public.clear_payment_declaration(text) from public, anon;
grant execute on function public.clear_payment_declaration(text) to authenticated;

-- ---------- Page publique (accès par jeton uniquement) ----------

create or replace function public.get_payment(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.receivables;
begin
  if p_token is null or length(p_token) <> 64 then
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into r from public.receivables where pay_token = p_token;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  return jsonb_build_object(
    'status', case when not r.open then 'closed' when r.declared_at is not null then 'declared' else 'open' end,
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

create or replace function public.declare_payment(p_token text, p_method text, p_reference text, p_payer_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.receivables;
  v_ip text;
  v_name text := left(trim(coalesce(p_payer_name, '')), 120);
  v_ref text := left(trim(coalesce(p_reference, '')), 80);
begin
  if p_token is null or length(p_token) <> 64 then
    return jsonb_build_object('status', 'not_found');
  end if;
  if p_method is null or p_method not in ('wave', 'orange_money', 'carte', 'virement', 'especes') then
    raise exception 'invalid method';
  end if;
  if length(v_name) < 2 then
    raise exception 'name required';
  end if;
  -- Mobile money et virement : la référence de transaction permet à l'artisan de vérifier.
  if p_method in ('wave', 'orange_money', 'virement') and length(v_ref) < 4 then
    raise exception 'reference required';
  end if;

  select * into r from public.receivables where pay_token = p_token for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not r.open then
    return jsonb_build_object('status', 'closed');
  end if;
  if r.declared_at is not null then
    return jsonb_build_object('status', 'declared', 'declared_at', r.declared_at);
  end if;

  begin
    v_ip := split_part(current_setting('request.headers', true)::jsonb->>'x-forwarded-for', ',', 1);
  exception when others then
    v_ip := null;
  end;

  update public.receivables
     set declared_at = now(), declared_method = p_method, declared_ref = v_ref,
         declared_name = v_name, declared_ip = nullif(trim(v_ip), '')
   where user_id = r.user_id and doc_id = r.doc_id;

  return jsonb_build_object('status', 'declared', 'declared_at', now());
end;
$$;

revoke all on function public.declare_payment(text, text, text, text) from public;
grant execute on function public.declare_payment(text, text, text, text) to anon, authenticated;

-- ---------- Notification push à l'artisan (mêmes jetons que 0005) ----------

create or replace function public.notify_payment_declared()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_messages jsonb;
  v_method text := case new.declared_method
    when 'wave' then 'Wave' when 'orange_money' then 'Orange Money' when 'carte' then 'carte bancaire'
    when 'virement' then 'virement' else 'espèces' end;
begin
  select jsonb_agg(jsonb_build_object(
           'to', t.token,
           'title', 'Paiement déclaré 💰',
           'body', format('%s dit avoir payé la facture %s (%s) par %s%s. Vérifiez puis confirmez.',
                          new.declared_name, new.doc_number, new.amount_label, v_method,
                          case when coalesce(new.declared_ref, '') <> '' then ', réf. ' || new.declared_ref else '' end),
           'data', jsonb_build_object('type', 'payment_declared', 'docId', new.doc_id),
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
  raise warning 'notify_payment_declared: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists receivables_payment_declared on public.receivables;
create trigger receivables_payment_declared
after update of declared_at on public.receivables
for each row
when (old.declared_at is null and new.declared_at is not null)
execute function public.notify_payment_declared();

-- ---------- E-mails de relance : pays, lien de paiement, numéros Wave / OM ----------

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
  v_pay text := '';
  v_url text;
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
    v_body := format('Malgré nos relances, %s, demeure impayée. Sans règlement sous 8 jours, nous serons contraints d’appliquer les pénalités de retard prévues%s et d’engager une procédure de recouvrement.',
      v_ref,
      case when r.country = 'FR' then ' ainsi que l’indemnité forfaitaire de 40 € pour frais de recouvrement' else '' end);
  end if;

  -- Moyens de paiement
  if r.site_url <> '' then
    v_url := r.site_url || '/payer.html#t=' || r.pay_token;
    v_pay := v_pay || format(
      '<p><a href="%s" style="display:inline-block;background:#1f4fd1;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">Payer la facture</a></p>',
      public.html_escape(v_url));
  end if;
  if r.country = 'SN' and r.wave_number <> '' then
    v_pay := v_pay || format('<div>Wave : <strong>%s</strong></div>', public.html_escape(r.wave_number));
  end if;
  if r.country = 'SN' and r.om_number <> '' then
    v_pay := v_pay || format('<div>Orange Money : <strong>%s</strong></div>', public.html_escape(r.om_number));
  end if;
  if r.iban <> '' then
    v_pay := v_pay || format('<div>Virement : IBAN <strong>%s</strong></div>', public.html_escape(r.iban));
  end if;
  if v_pay <> '' then
    v_pay := format('<div style="margin:16px 0">%s<div style="color:#666;font-size:13px;margin-top:6px">Référence à indiquer : %s</div></div>',
      v_pay, public.html_escape(r.doc_number));
  end if;

  v_msg := jsonb_build_object(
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
      v_pay,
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

revoke all on function public.reminder_email(public.receivables, int, text) from public, anon, authenticated;

-- Pas de relance pendant qu'une déclaration de paiement attend la vérification de l'artisan.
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
