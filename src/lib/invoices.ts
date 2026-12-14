import { countryOf } from './country';
import { addDays, computeTotals, formatDate, formatMoney } from './money';
import type { Client, Doc, Settings } from './types';

/** Calendrier des relances : jours après l'échéance (identique au calcul côté serveur). */
export const REMINDER_SCHEDULE = [1, 8, 15] as const;

const DAY = 86400000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function dueDate(doc: Doc) {
  return addDays(doc.date, doc.validityDays);
}

/** Nombre de jours de retard (0 si pas encore échue). */
export function daysOverdue(doc: Doc, today = new Date()) {
  return Math.max(0, Math.round((startOfDay(today) - startOfDay(new Date(dueDate(doc)))) / DAY));
}

/** Reste dû TTC : facture moins les avoirs émis qui s'y rapportent. */
export function amountDue(invoice: Doc, allDocs: Doc[], vatExempt: boolean) {
  const ttc = computeTotals(invoice, vatExempt).ttc;
  const credited = allDocs
    .filter((d) => d.type === 'avoir' && d.number && d.sourceInvoiceId === invoice.id)
    .reduce((s, d) => s + computeTotals(d, vatExempt).ttc, 0);
  return Math.max(0, Math.round((ttc - credited) * 100) / 100);
}

/** Facture émise, envoyée, non payée, échue et avec un reste dû. */
export function isOverdue(doc: Doc, allDocs: Doc[], vatExempt: boolean, today = new Date()) {
  return (
    doc.type === 'facture' &&
    !!doc.number &&
    doc.status === 'envoye' &&
    daysOverdue(doc, today) > 0 &&
    amountDue(doc, allDocs, vatExempt) > 0
  );
}

/** Message de relance prêt à envoyer (SMS, WhatsApp, e-mail). Le ton se durcit avec le niveau. */
export function reminderMessage(
  doc: Doc,
  client: Client | undefined,
  settings: Settings,
  due: number,
  level: number,
  payUrl: string | null,
) {
  const company = settings.companyName || 'votre artisan';
  const hello = `Bonjour${client?.name ? ' ' + client.name : ''},`;
  const ref = `la facture ${doc.number} du ${formatDate(doc.date)} (${formatMoney(due)} TTC), arrivée à échéance le ${formatDate(dueDate(doc))}`;
  const pay = paymentLines(doc, settings, payUrl);
  const body =
    level <= 1
      ? `Sauf erreur de notre part, ${ref}, reste impayée. Il s'agit peut-être d'un simple oubli : merci de bien vouloir procéder au règlement.`
      : level === 2
        ? `Malgré notre précédent rappel, ${ref}, n'a toujours pas été réglée. Merci d'effectuer le paiement dans les meilleurs délais.`
        : `Malgré nos relances, ${ref}, demeure impayée. Sans règlement sous 8 jours, nous serons contraints d'appliquer les pénalités de retard prévues${
            countryOf(settings.country).recoveryFee ? ` ainsi que ${countryOf(settings.country).recoveryFee}` : ''
          } et d'engager une procédure de recouvrement.`;
  return `${hello}\n\n${body}${pay}\n\nSi vous avez déjà effectué le règlement, merci de ne pas tenir compte de ce message.\n\nCordialement,\n${company}${settings.phone ? '\n' + settings.phone : ''}`;
}

/** Moyens de paiement à ajouter à un message (relance, envoi de facture). */
export function paymentLines(doc: Doc, settings: Settings, payUrl: string | null) {
  const country = countryOf(settings.country);
  const lines: string[] = [];
  if (payUrl) lines.push(`Payer en ligne (Wave, Orange Money, carte) : ${payUrl}`);
  if (country.mobileMoney && settings.waveNumber) lines.push(`Wave : ${settings.waveNumber}`);
  if (country.mobileMoney && settings.orangeMoneyNumber) lines.push(`Orange Money : ${settings.orangeMoneyNumber}`);
  if (!payUrl && /^https:\/\/\S+$/.test(settings.cardPaymentUrl)) lines.push(`Carte bancaire : ${settings.cardPaymentUrl}`);
  if (settings.iban) lines.push(`Virement : IBAN ${settings.iban}`);
  if (!lines.length) return '';
  return `\n\n${lines.join('\n')}\nRéférence à indiquer : ${doc.number}`;
}

/** Message d'envoi du lien de paiement d'une facture. */
export function paymentRequestMessage(doc: Doc, client: Client | undefined, settings: Settings, due: number, payUrl: string | null) {
  const company = settings.companyName || 'votre artisan';
  return `Bonjour${client?.name ? ' ' + client.name : ''},\n\nVoici la facture ${doc.number} de ${company}, d'un montant de ${formatMoney(due)}, à régler avant le ${formatDate(dueDate(doc))}.${paymentLines(doc, settings, payUrl)}\n\nMerci et à bientôt,\n${company}${settings.phone ? '\n' + settings.phone : ''}`;
}
