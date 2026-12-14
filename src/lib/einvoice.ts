/**
 * Facturation électronique : XML structuré au format UN/CEFACT CII, profil Factur-X EN 16931.
 *
 * C'est la norme européenne retenue par la réforme française (formats Factur-X, UBL ou CII,
 * obligation d'émission pour les TPE en septembre 2027) ; le Sénégal n'a pas encore publié son format,
 * le même XML sert donc de base structurée pour les deux pays.
 *
 * Les montants viennent de computeTotals : le XML et le PDF affichent exactement les mêmes chiffres.
 */
import { countryOf } from './country';
import { computeTotals, lineTotalHT } from './money';
import { dueDate } from './invoices';
import type { Client, Doc, Settings } from './types';

export type OperationNature = 'services' | 'biens' | 'mixte';

export const OPERATION_NATURE_LABELS: Record<OperationNature, string> = {
  services: 'Prestations de services',
  biens: 'Livraisons de biens',
  mixte: 'Mixte (fournitures et main-d’œuvre)',
};

/** Cadre de facturation (BT-23), codes de la réforme française. */
const BUSINESS_PROCESS: Record<OperationNature, string> = { services: 'S1', biens: 'B1', mixte: 'M1' };

const xml = (s: string) =>
  s
    // Caractères interdits en XML 1.0 (sauf tabulation et retours à la ligne).
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

const amount = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
const qty = (n: number) => String(Math.round(n * 10000) / 10000);
const rate = (n: number) => String(Math.round(n * 100) / 100);

/** Date AAAAMMJJ (format 102), en heure locale comme sur le PDF. */
function d102(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

/** Unités saisies librement -> codes UN/ECE Recommandation 20. */
export function unitCode(unit: string) {
  const u = unit
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\.$/, '');
  if (/^(h|hr|hrs|heures?)$/.test(u)) return 'HUR';
  if (/^(min|minutes?)$/.test(u)) return 'MIN';
  if (/^(j|jr|jours?|journees?)$/.test(u)) return 'DAY';
  if (/^(sem|semaines?)$/.test(u)) return 'WEE';
  if (/^(mois)$/.test(u)) return 'MON';
  if (/^(m2|m²|metres? carres?)$/.test(u)) return 'MTK';
  if (/^(m3|m³|metres? cubes?)$/.test(u)) return 'MTQ';
  if (/^(m|ml|metres?( lineaires?)?)$/.test(u)) return 'MTR';
  if (/^(cm)$/.test(u)) return 'CMT';
  if (/^(km)$/.test(u)) return 'KTM';
  if (/^(kg|kilos?|kilogrammes?)$/.test(u)) return 'KGM';
  if (/^(g|grammes?)$/.test(u)) return 'GRM';
  if (/^(t|tonnes?)$/.test(u)) return 'TNE';
  if (/^(l|litres?)$/.test(u)) return 'LTR';
  if (/^(forfaits?|ft|fft|ens|ensemble|lot)$/.test(u)) return 'LS';
  if (/^(sac|sacs)$/.test(u)) return 'BG';
  return 'C62'; // unité
}

/** Découpe une adresse libre : lignes, code postal et ville si la dernière ligne s'y prête (« 75011 Paris »). */
export function splitAddress(address: string) {
  const lines = address
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let postcode = '';
  let city = '';
  const last = lines[lines.length - 1];
  const m = last?.match(/^(\d{4,5})\s+(.+)$/);
  if (m) {
    postcode = m[1];
    city = m[2];
    lines.pop();
  } else if (lines.length > 1) {
    city = lines.pop()!;
  }
  return { lines: lines.slice(0, 3), postcode, city };
}

const digits = (s: string | undefined) => (s ?? '').replace(/\s/g, '');

/** SIREN (9 chiffres) à partir d'un SIREN ou d'un SIRET. */
export function sirenOf(id: string | undefined) {
  const d = digits(id);
  return /^\d{9}(\d{5})?$/.test(d) ? d.slice(0, 9) : '';
}

/** Ce qui manque pour une facture électronique conforme (vide = prête). */
export function einvoiceIssues(doc: Doc, client: Client | undefined, settings: Settings) {
  const fr = settings.country === 'FR';
  const issues: string[] = [];
  if (!doc.number) issues.push('La facture doit être émise (numérotée).');
  if (!settings.companyName.trim()) issues.push('Nom de votre entreprise (Réglages).');
  if (!settings.address.trim()) issues.push('Adresse de votre entreprise (Réglages).');
  if (fr ? !sirenOf(settings.siret) : !digits(settings.siret))
    issues.push(fr ? 'SIRET de votre entreprise (Réglages).' : 'NINEA de votre entreprise (Réglages).');
  if (fr && !settings.vatExempt && !/^FR[0-9A-Z]{2}\d{9}$/.test(digits(settings.vatNumber).toUpperCase()))
    issues.push('Numéro de TVA intracommunautaire (Réglages).');
  if (!client) issues.push('Client.');
  else {
    if (!client.address.trim()) issues.push('Adresse du client.');
    if (fr && client.companyId && !sirenOf(client.companyId)) issues.push('SIREN du client invalide (9 chiffres).');
  }
  if (!doc.lines.length) issues.push('Au moins une prestation.');
  return issues;
}

/** Facture entre professionnels (le client a un SIREN / NINEA) : concernée par l'obligation d'émission. */
export const isB2B = (client: Client | undefined) => !!digits(client?.companyId);

function party(
  kind: 'Seller' | 'Buyer',
  p: { name: string; legalId: string; legalScheme?: string; address: string; country: string; email: string; vat?: string; taxId?: string },
) {
  const a = splitAddress(p.address);
  const lines = a.lines.map((l, i) => `<ram:Line${['One', 'Two', 'Three'][i]}>${xml(l)}</ram:Line${['One', 'Two', 'Three'][i]}>`);
  return `<ram:${kind}TradeParty>
      <ram:Name>${xml(p.name)}</ram:Name>${
        p.legalId
          ? `
      <ram:SpecifiedLegalOrganization><ram:ID${p.legalScheme ? ` schemeID="${p.legalScheme}"` : ''}>${xml(p.legalId)}</ram:ID></ram:SpecifiedLegalOrganization>`
          : ''
      }
      <ram:PostalTradeAddress>${a.postcode ? `<ram:PostcodeCode>${xml(a.postcode)}</ram:PostcodeCode>` : ''}${lines.join('')}${
        a.city ? `<ram:CityName>${xml(a.city)}</ram:CityName>` : ''
      }<ram:CountryID>${p.country}</ram:CountryID></ram:PostalTradeAddress>${
        p.email
          ? `
      <ram:URIUniversalCommunication><ram:URIID schemeID="EM">${xml(p.email)}</ram:URIID></ram:URIUniversalCommunication>`
          : ''
      }${p.vat ? `\n      <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${xml(p.vat)}</ram:ID></ram:SpecifiedTaxRegistration>` : ''}${
        p.taxId ? `\n      <ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">${xml(p.taxId)}</ram:ID></ram:SpecifiedTaxRegistration>` : ''
      }
    </ram:${kind}TradeParty>`;
}

/** XML CII (Factur-X EN 16931) d'une facture ou d'un avoir émis. */
export function buildCiiXml(doc: Doc, client: Client | undefined, settings: Settings, sourceInvoice?: Doc) {
  if (doc.type === 'devis') throw new Error('Un devis n’est pas une facture électronique.');
  const country = settings.country;
  const cfg = countryOf(country);
  const fr = country === 'FR';
  const currency = cfg.currency;
  const exempt = settings.vatExempt;
  const totals = computeTotals(doc, exempt);
  const nature: OperationNature = settings.operationNature ?? 'mixte';

  // Catégorie de TVA (EN 16931) : S = taux normal/réduit, Z = taux zéro, E = exonéré (franchise).
  const category = (r: number) => (exempt ? 'E' : r > 0 ? 'S' : 'Z');
  const exemption = exempt ? cfg.vatExemptMention : '';

  const sellerSiren = fr ? sirenOf(settings.siret) : digits(settings.siret);
  const sellerVat = fr && !exempt ? digits(settings.vatNumber).toUpperCase() : '';
  const buyerId = fr ? sirenOf(client?.companyId) : digits(client?.companyId);
  const buyerVat = digits(client?.vatNumber).toUpperCase();

  const notes: [string, string][] = [];
  if (doc.title.trim()) notes.push([doc.title.trim(), '']);
  if (doc.notes.trim()) notes.push([doc.notes.trim(), '']);
  if (fr) {
    // Mentions obligatoires entre professionnels, codifiées pour la réforme française.
    notes.push([
      'En cas de retard de paiement, pénalités au taux de trois fois le taux d’intérêt légal, exigibles sans rappel.',
      'PMD',
    ]);
    notes.push(['Indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement : 40 €.', 'PMT']);
    notes.push(['Pas d’escompte pour paiement anticipé.', 'AAB']);
  }
  if (exempt) notes.push([cfg.vatExemptMention, '']);

  const lines = doc.lines
    .map((l, i) => {
      const r = exempt ? 0 : l.vatRate;
      return `
  <ram:IncludedSupplyChainTradeLineItem>
    <ram:AssociatedDocumentLineDocument><ram:LineID>${i + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>
    <ram:SpecifiedTradeProduct><ram:Name>${xml(l.label.trim() || 'Prestation')}</ram:Name></ram:SpecifiedTradeProduct>
    <ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${amount(
      l.unitPrice,
    )}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
    <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${unitCode(l.unit)}">${qty(l.qty)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
    <ram:SpecifiedLineTradeSettlement>
      <ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${category(
        r,
      )}</ram:CategoryCode><ram:RateApplicablePercent>${rate(r)}</ram:RateApplicablePercent></ram:ApplicableTradeTax>
      <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${amount(
        lineTotalHT(l),
      )}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
    </ram:SpecifiedLineTradeSettlement>
  </ram:IncludedSupplyChainTradeLineItem>`;
    })
    .join('');

  // Ventilation de la TVA : une entrée par taux (taux zéro et exonération compris, base sans TVA).
  const bases = new Map<number, number>();
  for (const l of doc.lines) {
    const r = exempt ? 0 : l.vatRate;
    bases.set(r, (bases.get(r) ?? 0) + lineTotalHT(l));
  }
  const vatOf = new Map(totals.vatByRate.map((v) => [v.rate, v]));
  const breakdown = [...bases.entries()]
    .sort(([a], [b]) => b - a)
    .map(([r, base]) => {
      const v = vatOf.get(r);
      return `
    <ram:ApplicableTradeTax>
      <ram:CalculatedAmount>${amount(v?.vat ?? 0)}</ram:CalculatedAmount>
      <ram:TypeCode>VAT</ram:TypeCode>${exemption ? `\n      <ram:ExemptionReason>${xml(exemption)}</ram:ExemptionReason>` : ''}
      <ram:BasisAmount>${amount(v?.base ?? base)}</ram:BasisAmount>
      <ram:CategoryCode>${category(r)}</ram:CategoryCode>${
        exempt && fr ? '\n      <ram:ExemptionReasonCode>VATEX-FR-FRANCHISE</ram:ExemptionReasonCode>' : ''
      }${fr && !exempt && r > 0 && settings.vatOnDebits ? '\n      <ram:DueDateTypeCode>5</ram:DueDateTypeCode>' : ''}
      <ram:RateApplicablePercent>${rate(r)}</ram:RateApplicablePercent>
    </ram:ApplicableTradeTax>`;
    })
    .join('');

  const iban = digits(settings.iban).toUpperCase();
  const payment = iban
    ? `
    <ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:TypeCode>${currency === 'EUR' ? '58' : '30'}</ram:TypeCode>
      <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${xml(iban)}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
    </ram:SpecifiedTradeSettlementPaymentMeans>`
    : cfg.mobileMoney && (settings.waveNumber || settings.orangeMoneyNumber)
      ? `
    <ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:TypeCode>68</ram:TypeCode>
      <ram:Information>${xml(
        [settings.waveNumber && `Wave ${settings.waveNumber}`, settings.orangeMoneyNumber && `Orange Money ${settings.orangeMoneyNumber}`]
          .filter(Boolean)
          .join(' / '),
      )}</ram:Information>
    </ram:SpecifiedTradeSettlementPaymentMeans>`
      : '';

  const isCredit = doc.type === 'avoir';
  const terms =
    !isCredit && totals.ttc > 0
      ? `
    <ram:SpecifiedTradePaymentTerms>${
      settings.paymentTerms.trim() ? `<ram:Description>${xml(settings.paymentTerms.trim())}</ram:Description>` : ''
    }<ram:DueDateDateTime><udt:DateTimeString format="102">${d102(dueDate(doc))}</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>`
      : '';
  const reference =
    isCredit && sourceInvoice?.number
      ? `
    <ram:InvoiceReferencedDocument><ram:IssuerAssignedID>${xml(sourceInvoice.number)}</ram:IssuerAssignedID><ram:FormattedIssueDateTime><qdt:DateTimeString format="102">${d102(
      sourceInvoice.date,
    )}</qdt:DateTimeString></ram:FormattedIssueDateTime></ram:InvoiceReferencedDocument>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
<rsm:ExchangedDocumentContext>
  <ram:BusinessProcessSpecifiedDocumentContextParameter><ram:ID>${BUSINESS_PROCESS[nature]}</ram:ID></ram:BusinessProcessSpecifiedDocumentContextParameter>
  <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
</rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument>
  <ram:ID>${xml(doc.number)}</ram:ID>
  <ram:TypeCode>${isCredit ? '381' : '380'}</ram:TypeCode>
  <ram:IssueDateTime><udt:DateTimeString format="102">${d102(doc.date)}</udt:DateTimeString></ram:IssueDateTime>${notes
    .map(
      ([c, code]) =>
        `\n  <ram:IncludedNote><ram:Content>${xml(c)}</ram:Content>${code ? `<ram:SubjectCode>${code}</ram:SubjectCode>` : ''}</ram:IncludedNote>`,
    )
    .join('')}
</rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>${lines}
  <ram:ApplicableHeaderTradeAgreement>
    ${party('Seller', {
      name: settings.companyName.trim(),
      legalId: sellerSiren,
      legalScheme: fr && sellerSiren ? '0002' : undefined,
      address: settings.address,
      country,
      email: settings.email.trim(),
      vat: sellerVat,
      // Sans numéro de TVA (franchise, Sénégal) : identifiant fiscal.
      taxId: sellerVat ? '' : fr ? digits(settings.siret) : sellerSiren,
    })}
    ${party('Buyer', {
      name: client?.name.trim() || 'Client',
      legalId: buyerId,
      legalScheme: fr && buyerId ? '0002' : undefined,
      address: client?.address ?? '',
      country,
      email: client?.email.trim() ?? '',
      vat: buyerVat,
    })}
  </ram:ApplicableHeaderTradeAgreement>
  <ram:ApplicableHeaderTradeDelivery/>
  <ram:ApplicableHeaderTradeSettlement>
    <ram:PaymentReference>${xml(doc.number)}</ram:PaymentReference>
    <ram:InvoiceCurrencyCode>${currency}</ram:InvoiceCurrencyCode>${payment}${breakdown}${terms}
    <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
      <ram:LineTotalAmount>${amount(totals.ht)}</ram:LineTotalAmount>
      <ram:TaxBasisTotalAmount>${amount(totals.ht)}</ram:TaxBasisTotalAmount>
      <ram:TaxTotalAmount currencyID="${currency}">${amount(totals.vat)}</ram:TaxTotalAmount>
      <ram:GrandTotalAmount>${amount(totals.ttc)}</ram:GrandTotalAmount>
      <ram:DuePayableAmount>${amount(totals.ttc)}</ram:DuePayableAmount>
    </ram:SpecifiedTradeSettlementHeaderMonetarySummation>${reference}
  </ram:ApplicableHeaderTradeSettlement>
</rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;
}
