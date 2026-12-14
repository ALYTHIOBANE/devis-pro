/**
 * Export comptable : deux fichiers CSV pour l'expert-comptable.
 * - journal des ventes : factures et avoirs émis sur la période (date du document) ;
 * - encaissements : factures payées et avoirs remboursés sur la période (date d'encaissement).
 *
 * Format pensé pour Excel / LibreOffice en français : séparateur « ; », virgule décimale,
 * dates JJ/MM/AAAA, UTF-8 avec BOM (sinon Excel affiche mal les accents).
 * Les brouillons (sans numéro) ne sont jamais exportés.
 */
import { cashEntries } from './cashflow';
import { computeTotals, currentCountry } from './money';
import { PAYMENT_METHOD_LABELS } from './payments';
import type { Client, Doc } from './types';

export type PeriodKey = 'thisMonth' | 'lastMonth' | 'thisQuarter' | 'lastQuarter' | 'thisYear' | 'lastYear';

export interface Period {
  key: PeriodKey;
  label: string;
  start: Date; // inclus
  end: Date; // exclu
  slug: string; // pour le nom de fichier : « 2026-12 », « 2026-T4 », « 2026 »
}

export const PERIOD_KEYS: PeriodKey[] = ['thisMonth', 'lastMonth', 'thisQuarter', 'lastQuarter', 'thisYear', 'lastYear'];

const pad = (n: number) => String(n).padStart(2, '0');

export function periodFor(key: PeriodKey, today = new Date()): Period {
  const y = today.getFullYear();
  const m = today.getMonth();
  const q = Math.floor(m / 3);
  const month = (yy: number, mm: number, label: string): Period => {
    const start = new Date(yy, mm, 1);
    return { key, label, start, end: new Date(yy, mm + 1, 1), slug: `${start.getFullYear()}-${pad(start.getMonth() + 1)}` };
  };
  const quarter = (yy: number, qq: number, label: string): Period => {
    const start = new Date(yy, qq * 3, 1);
    const sq = Math.floor(start.getMonth() / 3) + 1;
    return { key, label, start, end: new Date(yy, qq * 3 + 3, 1), slug: `${start.getFullYear()}-T${sq}` };
  };
  switch (key) {
    case 'thisMonth':
      return month(y, m, 'Ce mois-ci');
    case 'lastMonth':
      return month(y, m - 1, 'Mois dernier');
    case 'thisQuarter':
      return quarter(y, q, 'Ce trimestre');
    case 'lastQuarter':
      return quarter(y, q - 1, 'Trimestre dernier');
    case 'thisYear':
      return { key, label: `Année ${y}`, start: new Date(y, 0, 1), end: new Date(y + 1, 0, 1), slug: String(y) };
    case 'lastYear':
      return { key, label: `Année ${y - 1}`, start: new Date(y - 1, 0, 1), end: new Date(y, 0, 1), slug: String(y - 1) };
  }
}

const inPeriod = (iso: string, p: Period) => {
  const t = new Date(iso).getTime();
  return t >= p.start.getTime() && t < p.end.getTime();
};

/** Date locale JJ/MM/AAAA. */
const day = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

/** Nombre au format français, sans séparateur de milliers (un tableur le relit comme un nombre). */
function num(n: number) {
  const decimals = currentCountry().decimals;
  return (Math.round(n * 10 ** decimals) / 10 ** decimals).toFixed(decimals).replace('.', ',').replace(/^-0(,0*)?$/, '0$1');
}

/** Cellule CSV : guillemets si besoin ; neutralise les formules (=, +, -, @) pour éviter l'injection dans le tableur. */
function cell(v: string | number) {
  if (typeof v === 'number') return num(v);
  let s = v.replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
  return /[;"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const toCsv = (rows: (string | number)[][]) => '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';

const STATUS = (d: Doc) =>
  d.type === 'avoir'
    ? d.status === 'paye'
      ? 'Remboursé'
      : 'Émis'
    : d.status === 'paye'
      ? 'Payée'
      : d.status === 'brouillon'
        ? 'Brouillon'
        : 'Envoyée';

/** Documents du journal des ventes : factures et avoirs numérotés, datés dans la période, par numéro. */
export function salesDocs(docs: Doc[], p: Period) {
  return docs
    .filter((d) => (d.type === 'facture' || d.type === 'avoir') && d.number && inPeriod(d.date, p))
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
}

export function salesJournalCsv(docs: Doc[], clients: Client[], vatExempt: boolean, p: Period) {
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const numbers = new Map(docs.map((d) => [d.id, d.number]));
  const rates = [...currentCountry().vatRates].sort((a, b) => b - a);
  const header = [
    'Date',
    'Numéro',
    'Type',
    'Client',
    'Facture d’origine',
    'Objet',
    ...(vatExempt ? [] : rates.map((r) => `TVA ${String(r).replace('.', ',')} %`)),
    'Total HT',
    'Total TVA',
    'Total TTC',
    'Statut',
    'Date d’encaissement',
    'Moyen',
  ];
  let ht = 0;
  let vat = 0;
  let ttc = 0;
  const rows = salesDocs(docs, p).map((d) => {
    // Un avoir réduit le chiffre d'affaires : montants en négatif.
    const sign = d.type === 'avoir' ? -1 : 1;
    const t = computeTotals(d, vatExempt);
    ht += sign * t.ht;
    vat += sign * t.vat;
    ttc += sign * t.ttc;
    const byRate = new Map(t.vatByRate.map((v) => [v.rate, v.vat]));
    return [
      day(d.date),
      d.number,
      d.type === 'avoir' ? 'Avoir' : 'Facture',
      names.get(d.clientId) ?? '',
      d.sourceInvoiceId ? (numbers.get(d.sourceInvoiceId) ?? '') : '',
      d.title,
      ...(vatExempt ? [] : rates.map((r) => sign * (byRate.get(r) ?? 0))),
      sign * t.ht,
      sign * t.vat,
      sign * t.ttc,
      STATUS(d),
      d.status === 'paye' ? day(d.paidAt ?? d.updatedAt) : '',
      d.status === 'paye' && d.paidMethod ? PAYMENT_METHOD_LABELS[d.paidMethod] : '',
    ];
  });
  const blanks = 6 + (vatExempt ? 0 : rates.length);
  const total = ['TOTAL', ...Array(blanks - 1).fill(''), ht, vat, ttc, '', '', ''];
  return { csv: toCsv([header, ...rows, total]), count: rows.length, ht, vat, ttc };
}

export function paymentsCsv(docs: Doc[], clients: Client[], vatExempt: boolean, p: Period) {
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const entries = cashEntries(docs, vatExempt)
    .filter((e) => inPeriod(e.at, p))
    .sort((a, b) => a.at.localeCompare(b.at));
  const header = ['Date', 'Numéro', 'Client', 'Moyen', 'Montant', 'Référence PayDunya / reçu'];
  let total = 0;
  const rows = entries.map((e) => {
    total += e.amount;
    return [
      day(e.at),
      e.doc.number,
      names.get(e.doc.clientId) ?? '',
      e.method === 'remboursement' ? 'Remboursement (avoir)' : e.method === 'inconnu' ? 'Non précisé' : PAYMENT_METHOD_LABELS[e.method],
      e.amount,
      e.doc.onlinePayment?.receiptUrl ?? '',
    ];
  });
  return { csv: toCsv([header, ...rows, ['TOTAL', '', '', '', total, '']]), count: rows.length, total };
}
