-- Devis Pro — transmission des factures électroniques via la plateforme agréée B2Brouter.
--
-- Modèle « éditeur » : Devis Pro détient une seule clé API B2Brouter (secret de la fonction einvoice,
-- jamais dans l'app). Chaque artisan a son compte B2Brouter (un par SIREN), créé par la fonction ;
-- l'activation du réglage « dgfip » l'inscrit à l'annuaire de la DGFiP.
-- Les tables ne sont lisibles que par leur propriétaire ; seule la fonction (service_role) y écrit.

create table if not exists public.einvoice_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  b2b_account_id bigint unique,
  siren text not null check (siren ~ '^[0-9]{9}$'),
  -- pending : compte créé, annuaire pas encore activé ; active : inscrit (effectif le lendemain) ;
  -- migration_needed : SIREN déjà inscrit chez une autre plateforme ; error : voir last_error.
  status text not null default 'pending' check (status in ('pending', 'active', 'migration_needed', 'error')),
  start_date date,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.einvoice_submissions (
  user_id uuid not null references auth.users (id) on delete cascade,
  doc_id text not null check (length(doc_id) between 1 and 100),
  doc_number text not null,
  b2b_invoice_id bigint unique,
  -- État B2Brouter (new, sending, sent, registered, read, accepted, annotated, refused, paid, error…).
  state text not null default 'new',
  reasons jsonb not null default '[]',
  last_error text,
  payment_reported_at timestamptz,
  sent_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, doc_id)
);

alter table public.einvoice_accounts enable row level security;
alter table public.einvoice_submissions enable row level security;

drop policy if exists "einvoice_accounts: lecture propriétaire" on public.einvoice_accounts;
create policy "einvoice_accounts: lecture propriétaire" on public.einvoice_accounts
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "einvoice_submissions: lecture propriétaire" on public.einvoice_submissions;
create policy "einvoice_submissions: lecture propriétaire" on public.einvoice_submissions
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.einvoice_accounts, public.einvoice_submissions from anon, authenticated;
grant select on public.einvoice_accounts, public.einvoice_submissions to authenticated;
grant all on public.einvoice_accounts, public.einvoice_submissions to service_role;

-- Notification à l'artisan quand sa facture change d'état chez la plateforme du client.
create or replace function public.notify_einvoice_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_body text;
  v_messages jsonb;
begin
  case new.state
    when 'accepted' then v_title := 'Facture approuvée ✅'; v_body := format('Votre client a approuvé la facture %s.', new.doc_number);
    when 'annotated' then v_title := 'Facture en litige ⚠️'; v_body := format('Votre client conteste la facture %s : ouvrez-la pour voir le motif.', new.doc_number);
    when 'refused' then v_title := 'Facture refusée ❌'; v_body := format('La facture %s a été refusée : ouvrez-la pour voir le motif.', new.doc_number);
    when 'error' then v_title := 'Transmission en erreur'; v_body := format('La facture %s n’a pas pu être transmise.', new.doc_number);
    when 'invalid' then v_title := 'Transmission en erreur'; v_body := format('La facture %s n’a pas pu être transmise.', new.doc_number);
    when 'rejected' then v_title := 'Facture rejetée ❌'; v_body := format('La facture %s a été rejetée par la plateforme.', new.doc_number);
    else return new;
  end case;
  select jsonb_agg(jsonb_build_object(
           'to', t.token, 'title', v_title, 'body', v_body,
           'data', jsonb_build_object('type', 'einvoice_state', 'docId', new.doc_id),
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
  raise warning 'notify_einvoice_state: %', sqlerrm;
  return new;
end;
$$;

revoke execute on function public.notify_einvoice_state() from public, anon, authenticated;

drop trigger if exists einvoice_submissions_state on public.einvoice_submissions;
create trigger einvoice_submissions_state
after update of state on public.einvoice_submissions
for each row
when (old.state is distinct from new.state)
execute function public.notify_einvoice_state();
