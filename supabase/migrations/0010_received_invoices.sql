-- Devis Pro — réception des factures fournisseurs via la plateforme agréée B2Brouter (France).
--
-- La fonction einvoice (service_role) recopie ici les factures reçues sur le compte B2Brouter de l'artisan
-- et y enregistre ses réponses (approuvée, en litige, refusée, payée). L'artisan ne fait que lire.

create table if not exists public.received_invoices (
  user_id uuid not null references auth.users (id) on delete cascade,
  b2b_invoice_id bigint primary key,
  number text not null default '',
  issue_date date,
  due_date date,
  currency text not null default 'EUR',
  total numeric(14, 2),
  taxable_base numeric(14, 2),
  tax_amount numeric(14, 2),
  supplier_name text not null default '',
  supplier_siren text,
  supplier_vat text,
  state text not null default 'received',
  -- Détail chargé à l'ouverture : lignes, taxes, coordonnées du fournisseur.
  lines jsonb,
  details jsonb,
  -- Dernière réponse de l'artisan.
  decision text check (decision in ('accepted', 'annotated', 'refused', 'paid')),
  decision_reason text,
  decided_at timestamptz,
  received_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists received_invoices_user on public.received_invoices (user_id, issue_date desc);

-- Dernière synchronisation de la boîte de réception (limite les appels à l'API).
alter table public.einvoice_accounts add column if not exists inbox_synced_at timestamptz;

alter table public.received_invoices enable row level security;
drop policy if exists "received_invoices: lecture propriétaire" on public.received_invoices;
create policy "received_invoices: lecture propriétaire" on public.received_invoices
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.received_invoices from anon, authenticated;
grant select on public.received_invoices to authenticated;
grant all on public.received_invoices to service_role;

-- Notification à l'arrivée d'une facture fournisseur.
create or replace function public.notify_received_invoice()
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
           'title', 'Nouvelle facture fournisseur 📥',
           'body', format('%s vous a envoyé la facture %s%s.',
                          coalesce(nullif(new.supplier_name, ''), 'Un fournisseur'),
                          new.number,
                          case when new.total is not null
                               then format(' (%s %s)',
                                           replace(replace(to_char(new.total, 'FM999,999,990.00'), ',', ' '), '.', ','),
                                           case when new.currency = 'EUR' then '€' else new.currency end)
                               else '' end),
           'data', jsonb_build_object('type', 'received_invoice', 'invoiceId', new.b2b_invoice_id),
           'sound', 'default', 'channelId', 'signatures', 'priority', 'high'))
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
  raise warning 'notify_received_invoice: %', sqlerrm;
  return new;
end;
$$;

revoke execute on function public.notify_received_invoice() from public, anon, authenticated;

drop trigger if exists received_invoices_created on public.received_invoices;
create trigger received_invoices_created
after insert on public.received_invoices
for each row
-- Pas de notification pour l'historique récupéré à la première synchronisation.
when (new.received_at > now() - interval '1 day')
execute function public.notify_received_invoice();
