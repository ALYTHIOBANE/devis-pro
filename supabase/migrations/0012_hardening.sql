-- Devis Pro — durcissement signalé par l'analyse de sécurité Supabase.

-- Fonctions de déclencheur : elles ne doivent pas être exposées comme RPC (/rest/v1/rpc/…).
revoke execute on function public.notify_devis_signed() from public, anon, authenticated;
revoke execute on function public.notify_payment_completed() from public, anon, authenticated;
revoke execute on function public.notify_payment_declared() from public, anon, authenticated;
revoke execute on function public.merchant_accounts_cleanup() from public, anon, authenticated;

-- Chemin de recherche fixe (n'utilise que des fonctions intégrées).
alter function public.records_before_write() set search_path = '';
