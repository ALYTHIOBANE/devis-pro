/**
 * Tableau de bord des encaissements : calculs purs à partir des documents.
 *
 * Règles :
 * - une facture « Payée » compte pour son TTC moins ses avoirs non remboursés (ce que le client a réellement réglé),
 *   ou pour le montant exact reçu en ligne (PayDunya) ;
 * - un avoir « Remboursé » est une sortie, comptée à sa date de remboursement ;
 * - la date d'encaissement est paidAt (posée au passage à « Payée ») ; pour les anciennes factures, la date
 *   de dernière modification.
 */
import { amountDue, isOverdue } from './invoices';
import { computeTotals } from './money';
import type { Doc, PaidMethod } from './types';

export type MethodKey = PaidMethod | 'inconnu';

export interface MonthBucket {
  key: string; // « 2026-12 »
  label: string; // « déc. »
  year: number;
  received: number;
  refunded: number;
  net: number;
}

export interface CashEntry {
  doc: Doc;
  at: string;
  amount: number; // négatif pour un remboursement
  method: MethodKey | 'remboursement';
}

export interface CashflowStats {
  months: MonthBucket[]; // 12 derniers mois, du plus ancien au plus récent
  thisMonth: number;
  lastMonth: number;
  last12: number;
  thisYear: number;
  byMethod: { method: MethodKey; total: number; count: number }[]; // 12 derniers mois, décroissant
  refunds12: number;
  toCollect: number;
  toCollectCount: number;
  overdue: number;
  overdueCount: number;
  avgDelayDays: number | null; // délai moyen facture -> paiement (12 derniers mois)
  recent: CashEntry[];
}

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const round = (n: number) => Math.round(n * 100) / 100;
const DAY = 86400000;

/** Montant réellement encaissé pour une facture payée. */
export function receivedAmount(invoice: Doc, docs: Doc[], vatExempt: boolean) {
  if (invoice.onlinePayment) return invoice.onlinePayment.amount;
  const ttc = computeTotals(invoice, vatExempt).ttc;
  const credited = docs
    .filter((d) => d.type === 'avoir' && d.number && d.sourceInvoiceId === invoice.id && d.status !== 'paye')
    .reduce((s, d) => s + computeTotals(d, vatExempt).ttc, 0);
  return Math.max(0, round(ttc - credited));
}

export function cashEntries(docs: Doc[], vatExempt: boolean): CashEntry[] {
  const out: CashEntry[] = [];
  for (const d of docs) {
    if (!d.number || d.status !== 'paye') continue;
    const at = d.paidAt ?? d.updatedAt;
    if (d.type === 'facture') {
      out.push({ doc: d, at, amount: receivedAmount(d, docs, vatExempt), method: d.paidMethod ?? 'inconnu' });
    } else if (d.type === 'avoir') {
      out.push({ doc: d, at, amount: -computeTotals(d, vatExempt).ttc, method: 'remboursement' });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export function cashflowStats(docs: Doc[], vatExempt: boolean, today = new Date()): CashflowStats {
  const entries = cashEntries(docs, vatExempt);

  const months: MonthBucket[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    months.push({ key: monthKey(d), label: MONTHS[d.getMonth()], year: d.getFullYear(), received: 0, refunded: 0, net: 0 });
  }
  const byKey = new Map(months.map((m) => [m.key, m]));
  const start12 = new Date(today.getFullYear(), today.getMonth() - 11, 1).getTime();

  let thisYear = 0;
  const methods = new Map<MethodKey, { total: number; count: number }>();
  let refunds12 = 0;
  const delays: number[] = [];

  for (const e of entries) {
    const at = new Date(e.at);
    if (at.getFullYear() === today.getFullYear()) thisYear += e.amount;
    const bucket = byKey.get(monthKey(at));
    if (bucket) {
      if (e.amount >= 0) bucket.received += e.amount;
      else bucket.refunded += -e.amount;
      bucket.net += e.amount;
    }
    if (at.getTime() >= start12) {
      if (e.method === 'remboursement') {
        refunds12 += -e.amount;
      } else {
        const m = methods.get(e.method) ?? { total: 0, count: 0 };
        m.total += e.amount;
        m.count += 1;
        methods.set(e.method, m);
        const delay = (at.getTime() - new Date(e.doc.date).getTime()) / DAY;
        if (delay >= 0) delays.push(delay);
      }
    }
  }

  let toCollect = 0;
  let toCollectCount = 0;
  let overdue = 0;
  let overdueCount = 0;
  for (const d of docs) {
    if (d.type !== 'facture' || !d.number || d.status !== 'envoye') continue;
    const due = amountDue(d, docs, vatExempt);
    if (due <= 0) continue;
    toCollect += due;
    toCollectCount++;
    if (isOverdue(d, docs, vatExempt, today)) {
      overdue += due;
      overdueCount++;
    }
  }

  const cur = months[11];
  const prev = months[10];
  return {
    months: months.map((m) => ({ ...m, received: round(m.received), refunded: round(m.refunded), net: round(m.net) })),
    thisMonth: round(cur.net),
    lastMonth: round(prev.net),
    last12: round(months.reduce((s, m) => s + m.net, 0)),
    thisYear: round(thisYear),
    byMethod: [...methods.entries()]
      .map(([method, v]) => ({ method, total: round(v.total), count: v.count }))
      .filter((m) => m.total > 0)
      .sort((a, b) => b.total - a.total),
    refunds12: round(refunds12),
    toCollect: round(toCollect),
    toCollectCount,
    overdue: round(overdue),
    overdueCount,
    avgDelayDays: delays.length ? Math.round(delays.reduce((s, x) => s + x, 0) / delays.length) : null,
    recent: entries.slice(0, 8),
  };
}
