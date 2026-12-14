import { COUNTRIES, type Country, type CountryConfig } from './country';
import type { Doc, Line } from './types';

/** Pays courant (réglé par le store au chargement et à chaque changement de réglages). */
let cfg: CountryConfig = COUNTRIES.SN;
let fmt = makeFormatter(cfg);

function makeFormatter(c: CountryConfig) {
  return new Intl.NumberFormat('fr-FR', { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals });
}

export function setMoneyCountry(country: Country) {
  if (COUNTRIES[country] === cfg) return;
  cfg = COUNTRIES[country];
  fmt = makeFormatter(cfg);
}

export function currentCountry() {
  return cfg;
}

/** « 1 440 000 FCFA » ou « 1 440,00 € » selon le pays. */
export function formatMoney(n: number) {
  // Espaces insécables : le montant ne se coupe jamais en fin de ligne.
  return `${fmt.format(Number.isFinite(n) ? n : 0)}\u00a0${cfg.currencyLabel}`.replace(/[\u202f ]/g, '\u00a0');
}

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('fr-FR');
}

export function addDays(iso: string, days: number) {
  const d = new Date(iso);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

/** Arrondi à l'unité monétaire du pays (centime d'euro, franc CFA). */
const round = (n: number) => {
  const f = 10 ** cfg.decimals;
  return Math.round(n * f) / f;
};

export function lineTotalHT(l: Line) {
  return round(l.qty * l.unitPrice);
}

export interface Totals {
  ht: number;
  vatByRate: { rate: number; base: number; vat: number }[];
  vat: number;
  ttc: number;
}

export function computeTotals(doc: Pick<Doc, 'lines'>, vatExempt: boolean): Totals {
  const byRate = new Map<number, number>();
  let ht = 0;
  for (const l of doc.lines) {
    const t = lineTotalHT(l);
    ht += t;
    const rate = vatExempt ? 0 : l.vatRate;
    byRate.set(rate, (byRate.get(rate) ?? 0) + t);
  }
  const vatByRate = [...byRate.entries()]
    .filter(([rate]) => rate > 0)
    .sort(([a], [b]) => b - a)
    .map(([rate, base]) => ({ rate, base: round(base), vat: round((base * rate) / 100) }));
  const vat = round(vatByRate.reduce((s, v) => s + v.vat, 0));
  ht = round(ht);
  return { ht, vatByRate, vat, ttc: round(ht + vat) };
}

/** Parse une saisie française ("12,5" ou "12.5"). */
export function parseNumber(text: string) {
  const n = parseFloat(text.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}
