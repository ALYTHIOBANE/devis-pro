/**
 * Relances automatiques : envoie au serveur le résumé des factures émises (« créances »)
 * et récupère l'historique des relances e-mail envoyées. Appelé à chaque synchro.
 */
import { amountDue, dueDate } from './invoices';
import { formatDate, formatMoney } from './money';
import { getState, markReceivablesSent, setServerReminderData } from './store';
import { supabase } from './supabase';
import type { PaymentDeclaration, PaymentMethod, RemindersState } from './types';

const SITE_URL = process.env.EXPO_PUBLIC_SITE_URL?.replace(/\/+$/, '') ?? '';

function toISODate(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export async function syncReminders() {
  if (!supabase) return;
  const { docs, clients, settings, reminders } = getState();
  const clientById = new Map(clients.map((c) => [c.id, c]));

  const changed: Record<string, string> = {};
  const items = docs
    .filter((d) => d.type === 'facture' && d.number)
    .map((d) => {
      const client = clientById.get(d.clientId);
      const due = amountDue(d, docs, settings.vatExempt);
      const item = {
        doc_id: d.id,
        doc_number: d.number,
        open: d.status === 'envoye' && due > 0,
        auto: settings.autoReminders && settings.isPro,
        due_date: toISODate(dueDate(d)),
        client_name: client?.name ?? '',
        client_email: client?.email ?? '',
        amount_label: formatMoney(due),
        amount_due: due,
        invoice_date_label: formatDate(d.date),
        due_date_label: formatDate(dueDate(d)),
        company_name: settings.companyName,
        company_email: settings.email,
        company_phone: settings.phone,
        iban: settings.iban,
        country: settings.country,
        wave_number: settings.waveNumber,
        om_number: settings.orangeMoneyNumber,
        card_url: settings.cardPaymentUrl,
        site_url: SITE_URL,
      };
      return { item, version: JSON.stringify(item) };
    })
    .filter(({ item, version }) => {
      if (reminders.sent[item.doc_id] === version) return false;
      changed[item.doc_id] = version;
      return true;
    })
    .map(({ item }) => item);

  for (let i = 0; i < items.length; i += 200) {
    const { error } = await supabase.rpc('sync_receivables', { p_items: items.slice(i, i + 200) });
    if (error) throw error;
  }
  if (items.length) markReceivablesSent(changed);

  const [logRes, recRes] = await Promise.all([
    supabase.from('reminder_log').select('doc_id, level, sent_at').order('sent_at', { ascending: true }).limit(2000),
    supabase
      .from('receivables')
      .select('doc_id, pay_token, declared_at, declared_method, declared_ref, declared_name')
      .limit(5000),
  ]);
  if (logRes.error) throw logRes.error;
  if (recRes.error) throw recRes.error;

  const log: RemindersState['log'] = {};
  for (const r of logRes.data ?? []) {
    (log[r.doc_id] ??= []).push({ at: new Date(r.sent_at).toISOString(), level: r.level });
  }
  const payTokens: RemindersState['payTokens'] = {};
  const declared: Record<string, PaymentDeclaration> = {};
  for (const r of recRes.data ?? []) {
    if (r.pay_token) payTokens[r.doc_id] = r.pay_token;
    if (r.declared_at) {
      declared[r.doc_id] = {
        at: new Date(r.declared_at).toISOString(),
        method: r.declared_method as PaymentMethod,
        reference: r.declared_ref ?? '',
        payerName: r.declared_name ?? '',
      };
    }
  }
  setServerReminderData({ log, payTokens, declared });
}
