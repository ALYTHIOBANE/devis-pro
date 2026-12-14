/**
 * Devis Pro — transmission des factures électroniques via la plateforme agréée B2Brouter (France).
 *
 * Appels depuis l'app (utilisateur connecté, jeton Supabase dans Authorization) :
 *   POST { action: 'onboard', company, migrationCode? } crée le compte B2Brouter de l'artisan (un par SIREN)
 *                                                       et l'inscrit à l'annuaire DGFiP (réglage « dgfip »)
 *   POST { action: 'send', docId, invoice }             transmet une facture (JSON B2Brouter) et l'envoie
 *   POST { action: 'refresh' }                          relit l'état des factures transmises non terminées
 *   POST { action: 'payment', docId, date }             déclare l'encaissement (statut 212 « Encaissée »)
 *   POST { action: 'inbox_sync' }                       recopie les factures fournisseurs reçues
 *   POST { action: 'inbox_detail', invoiceId }          charge les lignes d'une facture reçue
 *   POST { action: 'inbox_respond', invoiceId, decision, reason?, reasonCode?, paymentDate? }
 *                                                       approuve / conteste / refuse / déclare payée
 *   POST { action: 'inbox_pdf', invoiceId }             PDF lisible de la facture reçue (base64)
 * Webhook B2Brouter : POST ?webhook=1, signé (X-B2Brouter-Signature: t=…,s=HMAC-SHA256(secret, "t.corps")).
 *   Le contenu du webhook ne fait jamais foi : l'état est relu par l'API avant d'être enregistré.
 *
 * Secrets (supabase secrets set …) :
 *   B2BROUTER_API_KEY         clé API (préfixe test_ = bac à sable)
 *   B2BROUTER_WEBHOOK_SECRET  signing_secret renvoyé à la création du webhook
 *   B2BROUTER_BASE_URL        optionnel : https://api-staging.b2brouter.net pour la recette DGFiP
 *
 * Déploiement : supabase functions deploy einvoice --no-verify-jwt
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SECRET_KEY = (() => {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) return JSON.parse(keys).default as string;
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
})();
const db = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false } });

const API_KEY = Deno.env.get('B2BROUTER_API_KEY') ?? '';
const WEBHOOK_SECRET = Deno.env.get('B2BROUTER_WEBHOOK_SECRET') ?? '';
const BASE = (Deno.env.get('B2BROUTER_BASE_URL') ?? 'https://api.b2brouter.net').replace(/\/$/, '');
const API_VERSION = '2026-06-26';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

/** États après lesquels plus rien ne change (pas besoin de relire). */
const FINAL_STATES = new Set(['paid', 'refused', 'rejected', 'annulled', 'closed', 'error', 'invalid']);
const SEND_PER_DAY = 200;

class B2BError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, body: unknown) {
    super(describe(body) || `B2Brouter : erreur ${status}`);
    this.status = status;
    this.body = body;
  }
}

/** Message lisible à partir d'une erreur B2Brouter (formats variés : errors[], error, message). */
function describe(body: unknown): string {
  if (!body || typeof body !== 'object') return typeof body === 'string' ? body.slice(0, 300) : '';
  const b = body as Record<string, unknown>;
  const list = (b.errors ?? (b.invoice as Record<string, unknown> | undefined)?.errors) as unknown;
  if (Array.isArray(list)) {
    return list
      .map((e) => (typeof e === 'string' ? e : [e?.field, e?.message ?? e?.code].filter(Boolean).join(' : ')))
      .join(' · ')
      .slice(0, 500);
  }
  if (list && typeof list === 'object') {
    return Object.entries(list as Record<string, unknown>)
      .map(([k, v]) => `${k} : ${Array.isArray(v) ? v.join(', ') : String(v)}`)
      .join(' · ')
      .slice(0, 500);
  }
  return String(b.message ?? b.error ?? '').slice(0, 500);
}

async function b2b(method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'X-B2B-API-Key': API_KEY,
      'X-B2B-API-Version': API_VERSION,
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw new B2BError(res.status, data);
  return data as Record<string, any>;
}

/** Clé de contrôle du n° de TVA intracommunautaire français à partir du SIREN. */
export function frVatNumber(siren: string) {
  const key = (12 + 3 * (Number(siren) % 97)) % 97;
  return `FR${String(key).padStart(2, '0')}${siren}`;
}

/** Contrôle de Luhn du SIREN. */
export function validSiren(siren: string) {
  if (!/^\d{9}$/.test(siren)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let d = Number(siren[8 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function tomorrow() {
  const d = new Date(Date.now() + 86400000);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- inscription

async function onboard(userId: string, input: Record<string, unknown>) {
  const c = (input.company ?? {}) as Record<string, unknown>;
  const siren = str(c.siren).replace(/\s/g, '').slice(0, 9);
  if (!validSiren(siren)) return json({ error: 'SIRET / SIREN invalide : vérifiez-le dans vos réglages.' }, 400);
  const name = str(c.name);
  const address = str(c.address);
  const postcode = str(c.postcode, 10);
  const city = str(c.city, 100);
  const email = str(c.email);
  const phone = str(c.phone, 30);
  if (!name || !address || !/^\d{5}$/.test(postcode) || !city || !email.includes('@') || !phone) {
    return json(
      { error: 'Complétez dans vos réglages : nom, adresse (avec code postal et ville sur la dernière ligne), e-mail et téléphone.' },
      400,
    );
  }
  const vatExempt = c.vatExempt === true;
  const vatNumber = str(c.vatNumber, 20).replace(/\s/g, '').toUpperCase();
  const nature = ({ services: 'services', biens: 'goods', mixte: 'mixed' } as Record<string, string>)[str(c.nature)] ?? 'mixed';
  const regimes = ['reel_normal_mensuel', 'reel_normal_trimestriel', 'simplifie', 'franchise_en_base'];
  const vatRegime = vatExempt ? 'franchise_en_base' : regimes.includes(str(c.vatRegime)) ? str(c.vatRegime) : 'simplifie';

  const { data: existing } = await db.from('einvoice_accounts').select('*').eq('user_id', userId).maybeSingle();
  if (existing && existing.siren !== siren) {
    return json({ error: 'Votre compte de facturation électronique est lié à un autre SIREN : contactez le support.' }, 409);
  }
  // Un SIREN ne peut être inscrit qu'une fois par Devis Pro.
  const { data: taken } = await db.from('einvoice_accounts').select('user_id').eq('siren', siren).neq('user_id', userId).maybeSingle();
  if (taken) return json({ error: 'Ce SIREN est déjà inscrit depuis un autre compte Devis Pro.' }, 409);

  let accountId: number | null = existing?.b2b_account_id ?? null;
  try {
    if (!accountId) {
      const res = await b2b('POST', '/accounts', {
        account: {
          country: 'fr',
          name,
          address,
          postalcode: postcode,
          city,
          province: city,
          email,
          phone,
          tin_scheme: 9957,
          tin_value: vatNumber && /^FR[0-9A-Z]{2}\d{9}$/.test(vatNumber) ? vatNumber : frVatNumber(siren),
          cin_scheme: '0002',
          cin_value: siren,
          rounding_method: 'half_up',
        },
      });
      accountId = Number(res.account?.id ?? res.id);
      if (!accountId) throw new Error('Réponse B2Brouter inattendue (compte).');
      await db.from('einvoice_accounts').upsert({
        user_id: userId,
        b2b_account_id: accountId,
        siren,
        status: 'pending',
        updated_at: new Date().toISOString(),
      });
    }

    const migrationCode = str(input.migrationCode, 100);
    const start = tomorrow();
    await b2b('POST', `/accounts/${accountId}/tax_report_settings`, {
      tax_report_setting: {
        code: 'dgfip',
        start_date: start,
        type_operation: nature,
        vat_regime: vatRegime,
        enterprise_size: 'micro',
        vat_on_debits: c.vatOnDebits === true,
        email,
        ...(migrationCode ? { peppol_migration_code: migrationCode } : {}),
      },
    });
    await db
      .from('einvoice_accounts')
      .update({ status: 'active', start_date: start, last_error: null, updated_at: new Date().toISOString() })
      .eq('user_id', userId);
    return json({ status: 'active', startDate: start });
  } catch (e) {
    const already = e instanceof B2BError && JSON.stringify(e.body).includes('peppol_225_already_registered');
    const message = already
      ? 'Votre SIREN est déjà inscrit chez une autre plateforme agréée. Demandez-lui un code de migration et saisissez-le ici.'
      : e instanceof Error
        ? e.message
        : 'Erreur inconnue';
    if (accountId) {
      await db
        .from('einvoice_accounts')
        .update({ status: already ? 'migration_needed' : 'error', last_error: message, updated_at: new Date().toISOString() })
        .eq('user_id', userId);
    }
    return json({ error: message, status: already ? 'migration_needed' : 'error' }, already ? 409 : 502);
  }
}

// ---------------------------------------------------------------- envoi

async function send(userId: string, input: Record<string, unknown>) {
  const docId = str(input.docId, 100);
  const invoice = input.invoice as Record<string, unknown> | undefined;
  if (!docId || !invoice || typeof invoice !== 'object') return json({ error: 'Requête invalide.' }, 400);
  const number = str(invoice.number, 35);
  if (!number) return json({ error: 'Numéro de facture manquant.' }, 400);

  const { data: account } = await db.from('einvoice_accounts').select('*').eq('user_id', userId).maybeSingle();
  if (!account?.b2b_account_id || account.status !== 'active') {
    return json({ error: 'Activez d’abord la facture électronique dans Réglages.' }, 409);
  }

  const { data: prev } = await db
    .from('einvoice_submissions')
    .select('*')
    .eq('user_id', userId)
    .eq('doc_id', docId)
    .maybeSingle();
  // Déjà transmise (et pas en erreur) : on ne la renvoie jamais deux fois.
  if (prev?.b2b_invoice_id && !['error', 'invalid'].includes(prev.state)) return json({ state: prev.state });

  const since = new Date(Date.now() - 86400000).toISOString();
  const { count } = await db
    .from('einvoice_submissions')
    .select('doc_id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .gte('sent_at', since);
  if ((count ?? 0) >= SEND_PER_DAY) return json({ error: 'Trop de factures transmises aujourd’hui. Réessayez demain.' }, 429);

  // Le type, la devise et le numéro sont imposés ici, quoi que l'app envoie.
  const body = { send_after_import: true, invoice: { ...invoice, type: 'IssuedInvoice', number, currency: 'EUR' } };
  const now = new Date().toISOString();
  try {
    const res = await b2b('POST', `/accounts/${account.b2b_account_id}/invoices`, body);
    const id = Number(res.invoice?.id);
    const state = String(res.invoice?.state ?? 'sending');
    await db.from('einvoice_submissions').upsert({
      user_id: userId,
      doc_id: docId,
      doc_number: number,
      b2b_invoice_id: id || null,
      state,
      reasons: [],
      last_error: null,
      sent_at: now,
      updated_at: now,
    });
    return json({ state });
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Erreur inconnue';
    await db.from('einvoice_submissions').upsert({
      user_id: userId,
      doc_id: docId,
      doc_number: number,
      b2b_invoice_id: prev?.b2b_invoice_id ?? null,
      state: 'error',
      last_error: message,
      sent_at: now,
      updated_at: now,
    });
    return json({ error: message, state: 'error' }, e instanceof B2BError && e.status < 500 ? 422 : 502);
  }
}

// ---------------------------------------------------------------- statuts

async function readState(invoiceId: number) {
  const res = await b2b('GET', `/invoices/${invoiceId}`);
  return String(res.invoice?.state ?? res.state ?? '');
}

async function refresh(userId: string) {
  const { data: rows } = await db
    .from('einvoice_submissions')
    .select('doc_id, b2b_invoice_id, state, updated_at')
    .eq('user_id', userId)
    .not('b2b_invoice_id', 'is', null);
  // Limite : 20 relectures par appel, et pas plus d'une par facture toutes les 5 minutes.
  const due = (rows ?? [])
    .filter((r) => !FINAL_STATES.has(r.state) && Date.now() - new Date(r.updated_at).getTime() > 5 * 60000)
    .slice(0, 20);
  for (const r of due) {
    try {
      const state = await readState(r.b2b_invoice_id);
      await db
        .from('einvoice_submissions')
        .update({ ...(state ? { state } : {}), updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('doc_id', r.doc_id);
    } catch (e) {
      console.warn('refresh', r.b2b_invoice_id, e);
    }
  }
  return json({ refreshed: due.length });
}

async function payment(userId: string, input: Record<string, unknown>) {
  const docId = str(input.docId, 100);
  const date = str(input.date, 10);
  if (!docId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).getTime() > Date.now()) {
    return json({ error: 'Requête invalide.' }, 400);
  }
  const { data: account } = await db.from('einvoice_accounts').select('b2b_account_id').eq('user_id', userId).maybeSingle();
  const { data: sub } = await db
    .from('einvoice_submissions')
    .select('*')
    .eq('user_id', userId)
    .eq('doc_id', docId)
    .maybeSingle();
  if (!account?.b2b_account_id || !sub?.b2b_invoice_id) return json({ error: 'Facture non transmise.' }, 404);
  if (sub.payment_reported_at) return json({ ok: true });
  try {
    await b2b('POST', `/accounts/${account.b2b_account_id}/payments`, {
      payment: { invoice_id: sub.b2b_invoice_id, full: true, date },
    });
    await db
      .from('einvoice_submissions')
      .update({ payment_reported_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('doc_id', docId);
    return json({ ok: true });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Erreur inconnue' }, 502);
  }
}

// ---------------------------------------------------------------- factures reçues

const REFUSAL_CODES = new Set([
  'ADR_ERR', 'REF_CT_ABSENT', 'CMD_ERR', 'TX_TVA_ERR', 'MONTANTTOTAL_ERR', 'CALCUL_ERR', 'DOUBLON',
  'NON_CONFORME', 'DEST_ERR', 'TRANSAC_INC', 'EMMET_INC', 'CONTRAT_TERM', 'DOUBLE_FACT',
]);
const INBOX_SYNC_MS = 2 * 60000;
const num = (v: unknown) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v));
const dateOrNull = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/** Ligne de received_invoices à partir d'une facture B2Brouter (liste ou détail). */
function receivedRow(userId: string, inv: Record<string, any>) {
  const c = (inv.contact ?? {}) as Record<string, any>;
  return {
    user_id: userId,
    b2b_invoice_id: Number(inv.id),
    number: str(inv.number, 100),
    issue_date: dateOrNull(inv.date),
    due_date: dateOrNull(inv.due_date),
    currency: str(inv.currency, 3).toUpperCase() || 'EUR',
    total: num(inv.total),
    taxable_base: num(inv.taxable_base),
    tax_amount: num(inv.tax_amount),
    supplier_name: str(c.name, 200),
    supplier_siren: str(c.cin_value, 20) || null,
    supplier_vat: str(c.tin_value, 20) || null,
    state: str(inv.state, 40) || 'received',
    updated_at: new Date().toISOString(),
  };
}

async function accountOf(userId: string) {
  const { data } = await db.from('einvoice_accounts').select('*').eq('user_id', userId).maybeSingle();
  return data?.b2b_account_id && data.status === 'active' ? data : null;
}

/** Recopie les factures reçues (modifiées depuis la dernière synchro, ou les 12 derniers mois la première fois). */
async function inboxSyncFor(userId: string, account: Record<string, any>, force = false) {
  const last = account.inbox_synced_at ? new Date(account.inbox_synced_at).getTime() : 0;
  if (!force && Date.now() - last < INBOX_SYNC_MS) return 0;
  const since = new Date((last || Date.now() - 365 * 86400000) - 86400000).toISOString().slice(0, 10);
  let offset = 0;
  let count = 0;
  for (let page = 0; page < 10; page++) {
    const res = await b2b(
      'GET',
      `/accounts/${account.b2b_account_id}/invoices?type=ReceivedInvoice&updated_at_from=${since}&offset=${offset}&limit=100`,
    );
    const list = (res.invoices ?? []) as Record<string, any>[];
    for (const inv of list) {
      if (!inv?.id) continue;
      const row = receivedRow(userId, inv);
      const { data: existing } = await db
        .from('received_invoices')
        .select('b2b_invoice_id, user_id')
        .eq('b2b_invoice_id', row.b2b_invoice_id)
        .maybeSingle();
      if (existing && existing.user_id !== userId) continue;
      if (existing) {
        await db.from('received_invoices').update(row).eq('b2b_invoice_id', row.b2b_invoice_id);
      } else {
        // Date de réception côté plateforme : seules les factures récentes déclenchent une notification.
        const createdAt = typeof inv.created_at === 'string' ? inv.created_at : new Date().toISOString();
        await db.from('received_invoices').insert({ ...row, received_at: createdAt });
      }
      count++;
    }
    const total = Number(res.meta?.total_count ?? res.total_count ?? list.length);
    offset += list.length;
    if (!list.length || offset >= total) break;
  }
  await db.from('einvoice_accounts').update({ inbox_synced_at: new Date().toISOString() }).eq('user_id', userId);
  return count;
}

async function ownReceived(userId: string, input: Record<string, unknown>) {
  const id = Number(input.invoiceId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const { data } = await db
    .from('received_invoices')
    .select('*')
    .eq('b2b_invoice_id', id)
    .eq('user_id', userId)
    .maybeSingle();
  return data;
}

async function inboxDetail(userId: string, input: Record<string, unknown>) {
  const row = await ownReceived(userId, input);
  if (!row) return json({ error: 'Facture introuvable.' }, 404);
  const res = await b2b('GET', `/invoices/${row.b2b_invoice_id}?include=lines`);
  const inv = (res.invoice ?? res) as Record<string, any>;
  const lines = (Array.isArray(inv.invoice_lines) ? inv.invoice_lines : Array.isArray(inv.lines) ? inv.lines : [])
    .slice(0, 500)
    .map((l: Record<string, any>) => ({
      description: str(l.description ?? l.name, 500),
      quantity: num(l.quantity),
      price: num(l.price),
      amount: num(l.amount ?? l.total ?? l.taxable_base),
      taxes: (Array.isArray(l.taxes) ? l.taxes : [])
        .slice(0, 5)
        .map((t: Record<string, any>) => ({ category: str(t.category, 5), percent: num(t.percent) })),
    }));
  const c = (inv.contact ?? {}) as Record<string, any>;
  const bank = (inv.bank_account ?? {}) as Record<string, any>;
  const details = {
    supplier: {
      name: str(c.name),
      address: [str(c.address), str(c.address2)].filter(Boolean).join(', '),
      postcode: str(c.postalcode, 10),
      city: str(c.city, 100),
      email: str(c.email),
    },
    taxes: (Array.isArray(inv.taxes) ? inv.taxes : [])
      .slice(0, 10)
      .map((t: Record<string, any>) => ({ percent: num(t.percent), base: num(t.base), amount: num(t.amount) })),
    iban: str(bank.iban ?? bank.number, 40) || null,
    paymentMethod: num(inv.payment_method),
  };
  await db
    .from('received_invoices')
    .update({ ...receivedRow(userId, { ...inv, id: row.b2b_invoice_id }), lines, details })
    .eq('b2b_invoice_id', row.b2b_invoice_id);
  return json({ ok: true });
}

async function inboxRespond(userId: string, input: Record<string, unknown>) {
  const row = await ownReceived(userId, input);
  if (!row) return json({ error: 'Facture introuvable.' }, 404);
  const decision = str(input.decision, 20);
  const reason = str(input.reason, 500);
  let body: Record<string, unknown>;
  switch (decision) {
    case 'accepted':
      body = { state: 'accepted' };
      break;
    case 'annotated':
      if (!reason) return json({ error: 'Indiquez le motif du litige.' }, 400);
      body = { state: 'annotated', dispute: true, reason };
      break;
    case 'refused': {
      const code = str(input.reasonCode, 30);
      if (!REFUSAL_CODES.has(code)) return json({ error: 'Choisissez un motif de refus.' }, 400);
      body = { state: 'refused', reason_code: code, ...(reason ? { reason } : {}) };
      break;
    }
    case 'paid': {
      const date = str(input.paymentDate, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).getTime() > Date.now()) {
        return json({ error: 'Date de paiement invalide.' }, 400);
      }
      body = { state: 'paid', payment_date: date };
      break;
    }
    default:
      return json({ error: 'Réponse inconnue.' }, 400);
  }
  if (row.decision === 'refused' || row.decision === 'paid') {
    return json({ error: 'Cette facture a déjà reçu une réponse définitive.' }, 409);
  }
  try {
    await b2b('POST', `/invoices/${row.b2b_invoice_id}/mark_as`, body);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Erreur inconnue' }, e instanceof B2BError && e.status < 500 ? 422 : 502);
  }
  let state = row.state;
  try {
    const res = await b2b('GET', `/invoices/${row.b2b_invoice_id}`);
    state = String(res.invoice?.state ?? res.state ?? state);
  } catch {
    // l'état sera relu à la prochaine synchronisation
  }
  await db
    .from('received_invoices')
    .update({
      decision,
      decision_reason: decision === 'refused' ? [str(input.reasonCode, 30), reason].filter(Boolean).join(' — ') : reason || null,
      decided_at: new Date().toISOString(),
      state,
      updated_at: new Date().toISOString(),
    })
    .eq('b2b_invoice_id', row.b2b_invoice_id);
  return json({ state });
}

const MAX_PDF_BYTES = 8 * 1024 * 1024;

async function inboxPdf(userId: string, input: Record<string, unknown>) {
  const row = await ownReceived(userId, input);
  if (!row) return json({ error: 'Facture introuvable.' }, 404);
  const res = await fetch(`${BASE}/invoices/${row.b2b_invoice_id}/as/pdf.invoice`, {
    headers: { 'X-B2B-API-Key': API_KEY, 'X-B2B-API-Version': API_VERSION, Accept: 'application/pdf' },
  });
  if (!res.ok) return json({ error: `PDF indisponible (${res.status}).` }, 502);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_PDF_BYTES) return json({ error: 'PDF trop volumineux.' }, 413);
  // Contrôle minimal : un PDF commence par %PDF.
  if (String.fromCharCode(...bytes.slice(0, 4)) !== '%PDF') return json({ error: 'Le document reçu n’est pas un PDF.' }, 502);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return json({ pdf: btoa(bin) });
}

// ---------------------------------------------------------------- webhook

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Vérifie X-B2Brouter-Signature: t=<horodatage>,s=<HMAC-SHA256(secret, "t.corps")>. */
export async function validSignature(header: string | null, raw: string, secret: string) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.trim().split('=') as [string, string]));
  const t = parts.t;
  const s = (parts.s ?? '').toLowerCase();
  if (!/^\d+$/.test(t ?? '') || !/^[0-9a-f]{64}$/.test(s)) return false;
  // B2Brouter réessaie pendant environ une semaine : on refuse les signatures plus vieilles que 8 jours.
  if (Math.abs(Date.now() / 1000 - Number(t)) > 8 * 86400) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const expected = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${raw}`)));
  // Comparaison en temps constant.
  let diff = expected.length ^ s.length;
  for (let i = 0; i < Math.min(expected.length, s.length); i++) diff |= expected.charCodeAt(i) ^ s.charCodeAt(i);
  return diff === 0;
}

async function webhook(req: Request) {
  const raw = await req.text();
  if (!(await validSignature(req.headers.get('X-B2Brouter-Signature'), raw, WEBHOOK_SECRET))) {
    return new Response('signature', { status: 401 });
  }
  let event: { code?: string; data?: { invoice_id?: number; reasons?: unknown } };
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response('json', { status: 400 });
  }
  // Factures reçues : le contenu de ces événements n'est pas documenté, il sert seulement de signal
  // pour resynchroniser la boîte de réception du compte concerné.
  if (event.code === 'received_invoice.created' || event.code === 'received_invoice.state_change') {
    const accountId = Number((event.data as { account_id?: number } | undefined)?.account_id);
    if (!accountId) return new Response('ignored', { status: 200 });
    const { data: account } = await db.from('einvoice_accounts').select('*').eq('b2b_account_id', accountId).maybeSingle();
    if (account?.status === 'active') await inboxSyncFor(account.user_id, account, true);
    return new Response('ok', { status: 200 });
  }
  const invoiceId = Number(event.data?.invoice_id);
  if (event.code !== 'issued_invoice.state_change' || !invoiceId) return new Response('ignored', { status: 200 });

  const { data: sub } = await db.from('einvoice_submissions').select('user_id, doc_id').eq('b2b_invoice_id', invoiceId).maybeSingle();
  if (!sub) return new Response('unknown', { status: 200 });
  // Les webhooks peuvent arriver dans le désordre : l'état est relu par l'API.
  const state = await readState(invoiceId);
  const reasons = Array.isArray(event.data?.reasons)
    ? (event.data!.reasons as { code?: unknown; text?: unknown }[])
        .slice(0, 10)
        .map((r) => ({ code: String(r?.code ?? '').slice(0, 40), text: String(r?.text ?? '').slice(0, 300) }))
    : [];
  await db
    .from('einvoice_submissions')
    .update({
      ...(state ? { state } : {}),
      ...(reasons.length ? { reasons } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', sub.user_id)
    .eq('doc_id', sub.doc_id);
  return new Response('ok', { status: 200 });
}

// ---------------------------------------------------------------- routage

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  if (!API_KEY) return json({ error: 'Facturation électronique non configurée sur le serveur.' }, 503);
  try {
    if (new URL(req.url).searchParams.has('webhook')) return await webhook(req);

    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } };
    const userId = auth.user?.id;
    if (!userId) return json({ error: 'Connexion requise.' }, 401);

    const input = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    switch (input.action) {
      case 'onboard':
        return await onboard(userId, input);
      case 'send':
        return await send(userId, input);
      case 'refresh':
        return await refresh(userId);
      case 'payment':
        return await payment(userId, input);
      case 'inbox_sync': {
        const account = await accountOf(userId);
        if (!account) return json({ synced: 0 });
        return json({ synced: await inboxSyncFor(userId, account) });
      }
      case 'inbox_detail':
        return await inboxDetail(userId, input);
      case 'inbox_respond':
        return await inboxRespond(userId, input);
      case 'inbox_pdf':
        return await inboxPdf(userId, input);
      default:
        return json({ error: 'Action inconnue.' }, 400);
    }
  } catch (e) {
    console.error(e);
    return json({ error: 'Erreur serveur.' }, 500);
  }
});
