/**
 * Paiement en ligne des factures : lien public vers site/payer.html, où le client voit le montant,
 * les numéros Wave / Orange Money de l'artisan et son lien carte, puis déclare son paiement.
 * L'argent va directement de l'appli du client à l'artisan : l'app ne le touche jamais.
 */
import { clearDeclaration, getState, markPaid, markPaidOnline } from './store';
import { supabase } from './supabase';
import type { PaidMethod } from './types';

const SITE_URL = process.env.EXPO_PUBLIC_SITE_URL?.replace(/\/+$/, '');

export const PAYMENT_METHOD_LABELS: Record<PaidMethod, string> = {
  wave: 'Wave',
  orange_money: 'Orange Money',
  paydunya: 'En ligne (PayDunya)',
  carte: 'Carte bancaire',
  virement: 'Virement',
  especes: 'Espèces',
  cheque: 'Chèque',
  autre: 'Autre',
};

/** Moyens proposés quand l'artisan marque lui-même une facture « Payée ». */
export const MANUAL_PAID_METHODS: PaidMethod[] = ['wave', 'orange_money', 'especes', 'virement', 'carte', 'cheque', 'autre'];

export function paymentLinksAvailable() {
  return !!supabase && !!SITE_URL;
}

/** Lien de paiement de la facture, une fois la facture envoyée au serveur (connecté, synchro faite). */
export function payUrlFor(docId: string): string | null {
  const token = getState().reminders.payTokens[docId];
  return SITE_URL && token ? `${SITE_URL}/payer.html#t=${token}` : null;
}

/** L'artisan confirme avoir reçu l'argent : la facture passe à « Payée » (et les relances s'arrêtent). */
export async function confirmDeclaredPayment(docId: string) {
  const declared = getState().reminders.declared[docId];
  markPaid(docId, declared?.method ?? 'autre');
  await resolveDeclaration(docId);
}

/** L'artisan n'a rien reçu : on efface la déclaration, les relances reprennent. */
export async function rejectDeclaredPayment(docId: string) {
  await resolveDeclaration(docId);
}

async function resolveDeclaration(docId: string) {
  clearDeclaration(docId);
  if (!supabase) return;
  const { error } = await supabase.rpc('clear_payment_declaration', { p_doc_id: docId });
  if (error) console.warn('[paiement] effacement de la déclaration', error);
}

// ---------- Compte marchand PayDunya : confirmation automatique des paiements ----------

export interface MerchantAccount {
  provider: 'paydunya';
  mode: 'test' | 'live';
  connectedAt: string;
}

export async function getMerchantAccount(): Promise<MerchantAccount | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('merchant_accounts')
    .select('provider, mode, connected_at')
    .maybeSingle();
  if (error) throw error;
  return data ? { provider: 'paydunya', mode: data.mode, connectedAt: data.connected_at } : null;
}

/** Les clés partent une seule fois au serveur, qui les chiffre : l'app ne les garde pas. */
export async function connectPayDunya(keys: { masterKey: string; privateKey: string; token: string }) {
  if (!supabase) throw new Error('Service indisponible.');
  const { data, error } = await supabase.rpc('connect_paydunya', {
    p_master_key: keys.masterKey,
    p_private_key: keys.privateKey,
    p_token: keys.token,
  });
  if (error) {
    throw new Error(
      /private key/.test(error.message)
        ? 'La clé privée doit commencer par « live_private_ » (ou « test_private_ » pour les essais).'
        : /invalid keys/.test(error.message)
          ? 'Les clés semblent incomplètes : copiez-les en entier depuis PayDunya.'
          : 'Connexion impossible. Vérifiez votre connexion Internet.',
    );
  }
  return data as 'test' | 'live';
}

export async function disconnectPayDunya() {
  if (!supabase) return;
  const { error } = await supabase.rpc('disconnect_paydunya');
  if (error) throw error;
}

/**
 * À chaque synchro : fait vérifier par le serveur les paiements PayDunya en attente
 * (au cas où la notification de PayDunya serait perdue), puis passe à « Payée »
 * les factures dont le paiement est confirmé.
 */
export async function syncOnlinePayments(): Promise<number> {
  if (!supabase) return 0;
  const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const { data: pending, error: pendingErr } = await supabase
    .from('payment_sessions')
    .select('pay_token')
    .eq('status', 'pending')
    .gte('created_at', since)
    .limit(50);
  if (pendingErr) throw pendingErr;
  const tokens = [...new Set((pending ?? []).map((p) => p.pay_token as string))].slice(0, 10);
  for (const pay_token of tokens) {
    const { error } = await supabase.functions.invoke('paydunya', { body: { action: 'check', pay_token } });
    if (error) console.warn('[paiement] vérification PayDunya', error);
  }

  const { data, error } = await supabase
    .from('payment_sessions')
    .select('id, doc_id, amount, customer_name, receipt_url, completed_at')
    .eq('status', 'completed')
    .is('applied_at', null);
  if (error) throw error;

  let applied = 0;
  for (const s of data ?? []) {
    const doc = getState().docs.find((d) => d.id === s.doc_id);
    if (!doc) continue; // facture pas encore synchronisée sur cet appareil : on réessaiera
    if (!doc.onlinePayment) {
      markPaidOnline(doc.id, {
        provider: 'paydunya',
        at: new Date(s.completed_at as string).toISOString(),
        amount: Number(s.amount),
        payerName: (s.customer_name as string | null) ?? undefined,
        receiptUrl: (s.receipt_url as string | null) ?? undefined,
      });
      applied++;
    }
    await supabase.rpc('mark_payment_applied', { p_session_id: s.id });
  }
  return applied;
}
