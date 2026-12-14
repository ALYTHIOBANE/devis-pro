/**
 * Devis Pro — paiement des factures via le compte marchand PayDunya de l'artisan.
 *
 * Appels (sans connexion, depuis site/payer.html ou l'app) :
 *   POST { action: 'checkout', pay_token }  -> { url }      crée (ou reprend) une facture PayDunya
 *   POST { action: 'check',    pay_token }  -> { status }   interroge PayDunya et enregistre le paiement
 *   POST ?ipn=<pay_token>                   (notification PayDunya) -> même vérification que « check »
 *
 * Sécurité : le contenu de l'IPN n'est jamais utilisé. Seule la réponse de l'API PayDunya « confirm »,
 * appelée avec les clés de l'artisan, fait foi (statut, jeton et montant vérifiés).
 * Les clés sont lues dans le Vault via merchant_keys_for(), réservée au rôle service_role.
 *
 * Déploiement : supabase functions deploy paydunya --no-verify-jwt
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SECRET_KEY = (() => {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) return JSON.parse(keys).default as string;
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
})();
const db = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false } });

const API = {
  test: 'https://app.paydunya.com/sandbox-api/v1',
  live: 'https://app.paydunya.com/api/v1',
} as const;
type Mode = keyof typeof API;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

const TOKEN_RE = /^[0-9a-f]{64}$/;
const SESSION_REUSE_MS = 30 * 60 * 1000;
const MAX_SESSIONS_PER_DAY = 20;
const MIN_CHECK_INTERVAL_MS = 5000;

interface Keys {
  mode: Mode;
  master_key: string;
  private_key: string;
  token: string;
}

async function keysFor(userId: string): Promise<Keys | null> {
  const { data, error } = await db.rpc('merchant_keys_for', { p_user_id: userId });
  if (error) throw error;
  const k = (data as Keys[] | null)?.[0];
  return k && k.master_key && k.private_key && k.token ? k : null;
}

function headers(k: Keys) {
  return {
    'Content-Type': 'application/json',
    'PAYDUNYA-MASTER-KEY': k.master_key,
    'PAYDUNYA-PRIVATE-KEY': k.private_key,
    'PAYDUNYA-TOKEN': k.token,
  };
}

async function receivable(payToken: string) {
  const { data, error } = await db.from('receivables').select('*').eq('pay_token', payToken).maybeSingle();
  if (error) throw error;
  return data;
}

async function alreadyPaid(payToken: string) {
  const { count, error } = await db
    .from('payment_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('pay_token', payToken)
    .eq('status', 'completed');
  if (error) throw error;
  return (count ?? 0) > 0;
}

async function checkout(payToken: string) {
  const r = await receivable(payToken);
  if (!r) return json({ status: 'not_found' }, 404);
  if (await alreadyPaid(payToken)) return json({ status: 'paid' });
  if (!r.open) return json({ status: 'closed' });
  const amount = Math.round(Number(r.amount_due));
  if (r.country !== 'SN' || !(amount > 0)) return json({ error: 'not_available' }, 400);

  const keys = await keysFor(r.user_id);
  if (!keys) return json({ error: 'not_configured' }, 400);

  // Reprise d'une session récente au même montant (double clic, retour arrière…).
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data: recent, error: recentErr } = await db
    .from('payment_sessions')
    .select('checkout_url, amount, mode, status, created_at')
    .eq('pay_token', payToken)
    .gte('created_at', since)
    .order('created_at', { ascending: false });
  if (recentErr) throw recentErr;
  const reusable = recent?.find(
    (s) =>
      s.status === 'pending' &&
      s.mode === keys.mode &&
      Number(s.amount) === amount &&
      Date.now() - new Date(s.created_at).getTime() < SESSION_REUSE_MS,
  );
  if (reusable) return json({ url: reusable.checkout_url });
  if ((recent?.length ?? 0) >= MAX_SESSIONS_PER_DAY) return json({ error: 'too_many' }, 429);

  const site = /^https:\/\/[^\s"<>]+$/.test(r.site_url ?? '') ? r.site_url : '';
  const page = site ? `${site}/payer.html#t=${payToken}` : '';
  const body = {
    invoice: {
      total_amount: amount,
      description: `Facture ${r.doc_number} — ${r.company_name || 'Artisan'}`.slice(0, 250),
      customer: r.client_name ? { name: r.client_name } : undefined,
    },
    store: {
      name: (r.company_name || 'Artisan').slice(0, 100),
      phone: r.company_phone || undefined,
    },
    custom_data: { pay_token: payToken, doc_id: r.doc_id },
    actions: {
      ...(page ? { return_url: `${page}&retour=1`, cancel_url: `${page}&annule=1` } : {}),
      callback_url: `${SUPABASE_URL}/functions/v1/paydunya?ipn=${payToken}`,
    },
  };

  const res = await fetch(`${API[keys.mode]}/checkout-invoice/create`, {
    method: 'POST',
    headers: headers(keys),
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => null);
  const url = out?.response_text;
  if (
    !res.ok ||
    out?.response_code !== '00' ||
    typeof out?.token !== 'string' ||
    typeof url !== 'string' ||
    !/^https:\/\/([a-z0-9-]+\.)*paydunya\.com\//.test(url)
  ) {
    console.error('[paydunya] création refusée', res.status, out?.response_code, out?.response_text);
    return json({ error: 'provider_error' }, 502);
  }

  const { error } = await db.from('payment_sessions').insert({
    user_id: r.user_id,
    doc_id: r.doc_id,
    pay_token: payToken,
    provider_token: out.token,
    checkout_url: url,
    mode: keys.mode,
    amount,
  });
  if (error) throw error;
  return json({ url });
}

async function check(payToken: string) {
  if (await alreadyPaid(payToken)) return { status: 'paid' };
  const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const { data: sessions, error } = await db
    .from('payment_sessions')
    .select('*')
    .eq('pay_token', payToken)
    .eq('status', 'pending')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(5);
  if (error) throw error;
  if (!sessions?.length) return { status: 'none' };

  const keys = await keysFor(sessions[0].user_id);
  if (!keys) return { status: 'pending' };

  for (const s of sessions) {
    // Anti-abus : pas plus d'une interrogation de PayDunya toutes les 5 s par session.
    if (s.checked_at && Date.now() - new Date(s.checked_at).getTime() < MIN_CHECK_INTERVAL_MS) continue;
    if (s.mode !== keys.mode) continue; // l'artisan a changé de clés (test <-> production)

    const res = await fetch(`${API[keys.mode]}/checkout-invoice/confirm/${encodeURIComponent(s.provider_token)}`, {
      headers: headers(keys),
    });
    const out = await res.json().catch(() => null);
    const patch: Record<string, unknown> = { checked_at: new Date().toISOString() };

    if (res.ok && out?.response_code === '00') {
      const tokenOk = out?.invoice?.token === undefined || out.invoice.token === s.provider_token;
      const amountOk = Number(out?.invoice?.total_amount) >= Number(s.amount);
      const modeOk = out?.mode === undefined || out.mode === s.mode;
      if (out.status === 'completed' && tokenOk && amountOk && modeOk) {
        Object.assign(patch, {
          status: 'completed',
          completed_at: new Date().toISOString(),
          customer_name: String(out?.customer?.name ?? '').slice(0, 120) || null,
          customer_phone: String(out?.customer?.phone ?? '').slice(0, 30) || null,
          receipt_url: /^https:\/\//.test(out?.receipt_url ?? '') ? out.receipt_url : null,
        });
      } else if (out.status === 'completed') {
        console.error('[paydunya] paiement incohérent ignoré', s.id, { tokenOk, amountOk, modeOk });
      } else if (out.status === 'cancelled') {
        patch.status = 'cancelled';
      }
    }
    // « .eq('status', 'pending') » : une seule requête concurrente peut valider la session.
    const { error: upErr } = await db.from('payment_sessions').update(patch).eq('id', s.id).eq('status', 'pending');
    if (upErr) throw upErr;
    if (patch.status === 'completed') return { status: 'paid' };
  }
  return { status: 'pending' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  try {
    const url = new URL(req.url);
    const ipn = url.searchParams.get('ipn');
    if (ipn) {
      // Notification PayDunya : on ignore son contenu et on revérifie auprès de l'API.
      if (TOKEN_RE.test(ipn)) await check(ipn);
      return new Response('ok', { headers: cors });
    }

    const body = await req.json().catch(() => null);
    const payToken = typeof body?.pay_token === 'string' ? body.pay_token : '';
    if (!TOKEN_RE.test(payToken)) return json({ error: 'invalid_token' }, 400);

    if (body.action === 'checkout') return await checkout(payToken);
    if (body.action === 'check') return json(await check(payToken));
    return json({ error: 'unknown_action' }, 400);
  } catch (e) {
    console.error('[paydunya]', e);
    return json({ error: 'server_error' }, 500);
  }
});
