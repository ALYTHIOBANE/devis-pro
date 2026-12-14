/**
 * Transmission des factures électroniques via la plateforme agréée B2Brouter (France, factures entre professionnels).
 *
 * L'app construit la facture au format JSON de B2Brouter (même données que le Factur-X du PDF) et la confie
 * à la fonction serveur « einvoice », qui détient la clé API : B2Brouter génère le format réglementaire,
 * la dépose sur la plateforme du client (adresse d'annuaire 0225 = SIREN) et renvoie les statuts.
 */
import { addDays, computeTotals, formatMoney } from './money';
import { einvoiceIssues, isB2B, sirenOf, splitAddress } from './einvoice';
import { getState, setEInvoiceState } from './store';
import { supabase } from './supabase';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { base64ToBytes } from './facturx';
import type { Client, Doc, EInvoiceState, EInvoiceSubmission, ReceivedDecision, ReceivedInvoice, Settings } from './types';

export type VatRegime = 'reel_normal_mensuel' | 'reel_normal_trimestriel' | 'simplifie';

export const VAT_REGIME_LABELS: Record<VatRegime, string> = {
  simplifie: 'Réel simplifié',
  reel_normal_mensuel: 'Réel normal (mensuel)',
  reel_normal_trimestriel: 'Réel normal (trimestriel)',
};

/** Statuts B2Brouter -> libellés du cycle de vie de la réforme. */
export const EINVOICE_STATE_LABELS: Record<string, string> = {
  new: 'En préparation',
  sending: 'Envoi en cours',
  sent: 'Déposée',
  registered: 'Reçue par la plateforme du client',
  received: 'Reçue par la plateforme du client',
  read: 'Prise en charge par le client',
  downloaded: 'Prise en charge par le client',
  accepted: 'Approuvée',
  annotated: 'En litige',
  refused: 'Refusée',
  rejected: 'Rejetée',
  paid: 'Encaissée',
  payment_processed: 'Encaissée',
  allegedly_paid: 'Paiement annoncé par le client',
  error: 'Erreur de transmission',
  invalid: 'Erreur de transmission',
  annulled: 'Annulée',
  closed: 'Clôturée',
};
export const EINVOICE_PROBLEM_STATES = new Set(['annotated', 'refused', 'rejected', 'error', 'invalid']);

/** Le serveur est configuré et la facture vise un client professionnel en France. */
export function transmitApplies(settings: Settings, client: Client | undefined) {
  return !!supabase && settings.country === 'FR' && isB2B(client);
}

const day = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Clé du n° de TVA intracommunautaire français, calculée à partir du SIREN. */
export function frVatNumber(siren: string) {
  return `FR${String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0')}${siren}`;
}

/** Facture au format JSON de l'API B2Brouter (POST /accounts/{id}/invoices). */
export function buildB2BInvoice(doc: Doc, client: Client, settings: Settings, sourceInvoice?: Doc) {
  const exempt = settings.vatExempt;
  const totals = computeTotals(doc, exempt);
  const siren = sirenOf(client.companyId);
  const addr = splitAddress(client.address);
  const vat = (client.vatNumber ?? '').replace(/\s/g, '').toUpperCase();
  const isCredit = doc.type === 'avoir';

  return {
    number: doc.number,
    date: day(doc.date),
    ...(isCredit || totals.ttc <= 0 ? {} : { due_date: day(addDays(doc.date, doc.validityDays)) }),
    currency: 'EUR',
    ...(settings.paymentTerms.trim() ? { terms: settings.paymentTerms.trim().slice(0, 500) } : {}),
    contact: {
      name: client.name.trim(),
      address: addr.lines.join(', ') || client.address.trim(),
      city: addr.city,
      postalcode: addr.postcode,
      country: 'fr',
      currency: 'EUR',
      language: 'fr',
      ...(client.email.trim() ? { email: client.email.trim() } : {}),
      cin_scheme: '0002',
      cin_value: siren,
      tin_scheme: 9957,
      tin_value: /^FR[0-9A-Z]{2}\d{9}$/.test(vat) ? vat : frVatNumber(siren),
      // Adresse de facturation électronique (annuaire DGFiP) : le SIREN du client.
      pin_scheme: '0225',
      pin_value: siren,
      transport_type_code: 'peppol',
      document_type_code: 'xml.ubl.invoice.frcius.v1',
    },
    coded_notes: [
      {
        subject_code: 'PMD',
        text: 'En cas de retard de paiement, pénalités au taux de trois fois le taux d’intérêt légal, exigibles sans rappel.',
      },
      { subject_code: 'PMT', text: 'Indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement : 40 €.' },
      { subject_code: 'AAB', text: 'Pas d’escompte pour paiement anticipé.' },
    ],
    ...(isCredit
      ? {
          is_credit_note: true,
          ...(sourceInvoice?.number ? { amended_number: sourceInvoice.number, amended_date: day(sourceInvoice.date) } : {}),
        }
      : {}),
    invoice_lines_attributes: doc.lines.map((l) => ({
      description: (l.label.trim() || 'Prestation').slice(0, 500),
      quantity: l.qty,
      price: l.unitPrice,
      taxes_attributes: [
        exempt
          ? { name: 'TVA', category: 'E', percent: 0, exemption_reason_code: 'VATEX-FR-FRANCHISE' }
          : { name: 'TVA', category: l.vatRate > 0 ? 'S' : 'Z', percent: l.vatRate },
      ],
    })),
  };
}

/** Message d'erreur lisible renvoyé par la fonction serveur. */
export async function invokeError(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response })?.context;
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = await ctx.json();
      if (body?.error) return String(body.error);
    } catch {
      // corps non JSON
    }
  }
  return error instanceof Error ? error.message : 'Erreur inconnue';
}

async function call(body: Record<string, unknown>) {
  if (!supabase) throw new Error('Synchronisation non configurée.');
  const { data, error } = await supabase.functions.invoke('einvoice', { body });
  if (error) throw new Error(await invokeError(error));
  return data as Record<string, unknown>;
}

/** Inscription de l'artisan auprès de la plateforme agréée et à l'annuaire de la DGFiP. */
export async function activateEInvoicing(opts: { vatRegime: VatRegime; migrationCode?: string }) {
  const s = getState().settings;
  const a = splitAddress(s.address);
  await call({
    action: 'onboard',
    migrationCode: opts.migrationCode?.trim() || undefined,
    company: {
      siren: sirenOf(s.siret),
      name: s.companyName,
      address: a.lines.join(', '),
      postcode: a.postcode,
      city: a.city,
      email: s.email,
      phone: s.phone,
      vatExempt: s.vatExempt,
      vatNumber: s.vatNumber ?? '',
      vatRegime: opts.vatRegime,
      nature: s.operationNature ?? 'mixte',
      vatOnDebits: !!s.vatOnDebits,
    },
  });
  await syncEInvoices();
}

/** Problèmes empêchant la transmission (en plus de ceux du format). */
export function transmitIssues(doc: Doc, client: Client | undefined, settings: Settings) {
  const issues = einvoiceIssues(doc, client, settings);
  if (client && !sirenOf(client.companyId)) issues.push('SIREN du client (9 chiffres).');
  const a = splitAddress(client?.address ?? '');
  if (client && !/^\d{5}$/.test(a.postcode)) issues.push('Code postal et ville du client sur la dernière ligne de son adresse.');
  if (getState().einvoice.account?.status !== 'active') issues.push('Activez la facture électronique (Réglages).');
  return [...new Set(issues)];
}

export async function transmitInvoice(docId: string) {
  const s = getState();
  const doc = s.docs.find((d) => d.id === docId);
  if (!doc || doc.type === 'devis' || !doc.number) throw new Error('Facture non émise.');
  const client = s.clients.find((c) => c.id === doc.clientId);
  const issues = transmitIssues(doc, client, s.settings);
  if (issues.length || !client) throw new Error(issues.join('\n'));
  const source = doc.sourceInvoiceId ? s.docs.find((d) => d.id === doc.sourceInvoiceId) : undefined;
  try {
    await call({ action: 'send', docId, invoice: buildB2BInvoice(doc, client, s.settings, source) });
  } finally {
    await syncEInvoices().catch((e) => console.warn('[facture électronique] synchro', e));
  }
}

const FINAL = ['paid', 'payment_processed', 'refused', 'rejected', 'error', 'invalid', 'annulled', 'closed'];

async function loadEInvoiceState(): Promise<EInvoiceState> {
  const [{ data: acc, error: e1 }, { data: subs, error: e2 }, { data: inbox, error: e3 }] = await Promise.all([
    supabase!.from('einvoice_accounts').select('status, start_date, last_error').maybeSingle(),
    supabase!.from('einvoice_submissions').select('doc_id, state, reasons, last_error, payment_reported_at, sent_at'),
    supabase!.from('received_invoices').select('*').order('received_at', { ascending: false }).limit(300),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  if (e3) throw e3;
  const submissions: Record<string, EInvoiceSubmission> = {};
  for (const r of subs ?? []) {
    submissions[r.doc_id] = {
      state: r.state,
      reasons: Array.isArray(r.reasons) ? r.reasons : [],
      lastError: r.last_error,
      paymentReported: !!r.payment_reported_at,
      sentAt: r.sent_at,
    };
  }
  return {
    account: acc ? { status: acc.status, startDate: acc.start_date, lastError: acc.last_error } : null,
    submissions,
    inbox: (inbox ?? []).map(toReceived),
  };
}

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function toReceived(r: Record<string, any>): ReceivedInvoice {
  return {
    id: Number(r.b2b_invoice_id),
    number: r.number ?? '',
    issueDate: r.issue_date,
    dueDate: r.due_date,
    currency: r.currency ?? 'EUR',
    total: n(r.total),
    taxableBase: n(r.taxable_base),
    taxAmount: n(r.tax_amount),
    supplierName: r.supplier_name ?? '',
    supplierSiren: r.supplier_siren,
    supplierVat: r.supplier_vat,
    state: r.state,
    lines: Array.isArray(r.lines) ? r.lines : null,
    details: r.details && typeof r.details === 'object' ? r.details : null,
    decision: r.decision,
    decisionReason: r.decision_reason,
    decidedAt: r.decided_at,
    receivedAt: r.received_at,
  };
}

/** Factures fournisseurs qui attendent une réponse de l'artisan. */
export const needsAction = (r: ReceivedInvoice) =>
  !r.decision && !['refused', 'rejected', 'paid', 'payment_processed', 'invalid', 'error'].includes(r.state);

/** Libellés des motifs de refus (cycle de vie DGFiP, statut 210 « Refusée »). */
export const REFUSAL_REASONS: Record<string, string> = {
  CALCUL_ERR: 'Erreur de calcul',
  MONTANTTOTAL_ERR: 'Montant total erroné',
  TX_TVA_ERR: 'Taux de TVA erroné',
  DOUBLON: 'Facture en double',
  DOUBLE_FACT: 'Prestation déjà facturée',
  CMD_ERR: 'Référence de commande erronée',
  REF_CT_ABSENT: 'Référence de contrat absente',
  TRANSAC_INC: 'Achat inconnu',
  EMMET_INC: 'Fournisseur inconnu',
  DEST_ERR: 'Pas le bon destinataire',
  ADR_ERR: 'Adresse de facturation erronée',
  CONTRAT_TERM: 'Contrat terminé',
  NON_CONFORME: 'Facture non conforme',
};

export const DECISION_LABELS: Record<ReceivedDecision, string> = {
  accepted: 'Approuvée',
  annotated: 'En litige',
  refused: 'Refusée',
  paid: 'Payée',
};

/** Montant d'une facture reçue : le symbole de l'app pour l'euro, le code ISO sinon. */
export function receivedAmount(r: ReceivedInvoice) {
  if (r.total === null) return '—';
  return r.currency === 'EUR' ? formatMoney(r.total) : `${r.total.toFixed(2).replace('.', ',')} ${r.currency}`;
}

export function receivedStatus(r: ReceivedInvoice) {
  if (r.decision) return DECISION_LABELS[r.decision];
  return EINVOICE_STATE_LABELS[r.state] ?? 'Reçue';
}

async function reloadEInvoiceState() {
  setEInvoiceState(await loadEInvoiceState());
}

/** Charge les lignes et coordonnées d'une facture reçue. */
export async function loadReceivedDetail(invoiceId: number) {
  await call({ action: 'inbox_detail', invoiceId });
  await reloadEInvoiceState();
}

/** Répond au fournisseur : approuver, contester, refuser ou déclarer le paiement. */
export async function respondReceived(
  invoiceId: number,
  decision: ReceivedDecision,
  opts: { reason?: string; reasonCode?: string; paymentDate?: string } = {},
) {
  try {
    await call({ action: 'inbox_respond', invoiceId, decision, ...opts });
  } finally {
    await reloadEInvoiceState().catch(() => undefined);
  }
}

/** Ouvre le PDF de la facture reçue dans la feuille de partage. */
export async function shareReceivedPdf(r: ReceivedInvoice) {
  const data = await call({ action: 'inbox_pdf', invoiceId: r.id });
  const pdf = typeof data.pdf === 'string' ? data.pdf : '';
  if (!pdf) throw new Error('PDF indisponible.');
  const name = `Facture-${(r.supplierName || 'fournisseur').replace(/[^\w\-]+/g, '-')}-${r.number.replace(/[^\w\-]+/g, '-')}.pdf`;
  const file = new File(Paths.cache, name.slice(0, 120));
  if (file.exists) file.delete();
  file.create();
  await file.write(base64ToBytes(pdf));
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `Facture ${r.number}` });
}

/** Récupère l'état côté serveur, fait relire les statuts en cours et déclare les encaissements. */
export async function syncEInvoices() {
  if (!supabase) return;
  let st = await loadEInvoiceState();
  setEInvoiceState(st);
  if (!st.account) return;

  let changed = false;
  // Factures fournisseurs : le serveur limite la fréquence des appels à la plateforme.
  if (st.account.status === 'active') {
    await call({ action: 'inbox_sync' })
      .then((r) => (changed = changed || Number(r.synced) > 0))
      .catch((e) => console.warn('[facture électronique] factures reçues', e));
  }
  if (Object.values(st.submissions).some((x) => !FINAL.includes(x.state))) {
    await call({ action: 'refresh' }).catch((e) => console.warn('[facture électronique] statuts', e));
    changed = true;
  }
  // Facture transmise puis payée : statut « Encaissée » (e-reporting du paiement).
  for (const [docId, sub] of Object.entries(st.submissions)) {
    if (sub.paymentReported || EINVOICE_PROBLEM_STATES.has(sub.state)) continue;
    const doc = getState().docs.find((d) => d.id === docId);
    if (doc?.type !== 'facture' || doc.status !== 'paye') continue;
    await call({ action: 'payment', docId, date: day(doc.paidAt ?? doc.updatedAt) })
      .then(() => (changed = true))
      .catch((e) => console.warn('[facture électronique] encaissement', e));
  }
  if (changed) {
    st = await loadEInvoiceState();
    setEInvoiceState(st);
  }
}
