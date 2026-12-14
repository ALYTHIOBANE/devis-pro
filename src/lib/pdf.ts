import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { countryOf } from './country';
import { brandColorOf, safeLogo } from './branding';
import { addDays, computeTotals, formatDate, formatMoney, lineTotalHT } from './money';
import { buildCiiXml, OPERATION_NATURE_LABELS } from './einvoice';
import { base64ToBytes, toFacturX } from './facturx';
import { payUrlFor } from './payments';
import { shareTextFile } from './share-file';
import { DOC_TYPE_LABELS, type Client, type Doc, type Settings, type Signature } from './types';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const nl = (s: string) => esc(s).replace(/\n/g, '<br/>');

function renderSignature(sig: Signature) {
  const h = 80;
  const w = Math.round((sig.width / sig.height) * h);
  const at = new Date(sig.signedAt);
  const when = `${formatDate(sig.signedAt)} à ${at.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  const paths = sig.paths
    .map((d) => `<path d="${esc(d)}" fill="none" stroke="#111" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join('');
  return `<div class="signed">
    <div class="small"><strong>BON POUR ACCORD</strong> — signé électroniquement${
      sig.method === 'remote' ? ' à distance (lien sécurisé)' : ''
    }</div>
    <div class="small">${esc(sig.consent)}</div>
    <svg width="${w}" height="${h}" viewBox="0 0 ${sig.width} ${sig.height}" xmlns="http://www.w3.org/2000/svg">${paths}</svg>
    <div><strong>${esc(sig.signerName)}</strong>, le ${when}</div>
    <div class="proof">Empreinte SHA-256 du devis signé : ${esc(sig.fingerprint)}${
      sig.ip ? ` · Adresse IP du signataire : ${esc(sig.ip)}` : ''
    }</div>
  </div>`;
}

/** Moyens de paiement affichés en bas de facture. */
function paymentBlock(doc: Doc, settings: Settings, payUrl: string | null) {
  if (doc.onlinePayment && doc.status === 'paye') {
    return `<div style="margin-top:12px;padding:10px 12px;border:1px solid #1e8e4e;border-radius:6px;color:#1e8e4e;font-weight:700">
      FACTURE ACQUITTÉE — payée en ligne le ${formatDate(doc.onlinePayment.at)} (${formatMoney(doc.onlinePayment.amount)}, PayDunya)
    </div>`;
  }
  const country = countryOf(settings.country);
  const ways: string[] = [];
  if (country.mobileMoney && settings.waveNumber) ways.push(`<strong>Wave :</strong> ${esc(settings.waveNumber)}`);
  if (country.mobileMoney && settings.orangeMoneyNumber)
    ways.push(`<strong>Orange Money :</strong> ${esc(settings.orangeMoneyNumber)}`);
  if (settings.iban) ways.push(`<strong>Virement :</strong> IBAN ${esc(settings.iban)}`);
  const online = payUrl
    ? `<p><strong>Payer en ligne (Wave, Orange Money, carte) :</strong> <a href="${esc(payUrl)}">${esc(payUrl)}</a></p>`
    : settings.cardPaymentUrl
      ? `<p><strong>Payer par carte :</strong> <a href="${esc(settings.cardPaymentUrl)}">${esc(settings.cardPaymentUrl)}</a></p>`
      : '';
  if (!ways.length && !online) return '';
  return `<div style="margin-top:12px;padding:10px 12px;border:1px solid #ddd;border-radius:6px;page-break-inside:avoid">
    <div style="font-weight:700;margin-bottom:4px">Règlement · référence ${esc(doc.number)}</div>
    ${ways.map((w) => `<div>${w}</div>`).join('')}
    ${online}
  </div>`;
}

export function renderDocHtml(doc: Doc, client: Client | undefined, settings: Settings, sourceInvoice?: Doc) {
  const totals = computeTotals(doc, settings.vatExempt);
  const country = countryOf(settings.country);
  const payUrl = doc.type === 'facture' && doc.status === 'envoye' ? payUrlFor(doc.id) : null;
  const isDevis = doc.type === 'devis';
  const isAvoir = doc.type === 'avoir';
  const title = isDevis ? 'DEVIS' : isAvoir ? 'AVOIR' : 'FACTURE';
  // Sur un avoir, tous les montants sont négatifs (ils viennent en déduction de la facture).
  const money = (n: number) => formatMoney(isAvoir ? -n : n);

  const rows = doc.lines
    .map(
      (l) => `<tr>
        <td>${nl(l.label || '—')}</td>
        <td class="r">${l.qty.toLocaleString('fr-FR')} ${esc(l.unit)}</td>
        <td class="r">${money(l.unitPrice)}</td>
        ${settings.vatExempt ? '' : `<td class="r">${l.vatRate} %</td>`}
        <td class="r">${money(lineTotalHT(l))}</td>
      </tr>`,
    )
    .join('');

  const vatRows = settings.vatExempt
    ? `<tr><td colspan="2" class="small">${esc(country.vatExemptMention)}</td></tr>`
    : totals.vatByRate
        .map((v) => `<tr><td>TVA ${v.rate} %</td><td class="r">${money(v.vat)}</td></tr>`)
        .join('');

  const deadline = formatDate(addDays(doc.date, doc.validityDays));

  // Couleur et logo de l'artisan : valeurs contrôlées (clé connue, data URI PNG/JPEG), jamais du texte libre.
  const brand = brandColorOf(settings.brandColor).light;
  const logo = safeLogo(settings.logo);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Roboto, Helvetica, Arial, sans-serif; color: #1a1a1a; font-size: 11px; margin: 32px; }
  .head { display: flex; justify-content: space-between; gap: 24px; }
  h1 { font-size: 26px; margin: 0 0 4px; letter-spacing: 1px; color: ${brand}; }
  .logo { max-height: 64px; max-width: 200px; display: block; margin-bottom: 8px; }
  .box { border: 1px solid #ddd; border-radius: 6px; padding: 10px 12px; min-width: 220px; }
  .muted { color: #666; }
  .small { font-size: 9px; color: #666; }
  table.lines { width: 100%; border-collapse: collapse; margin-top: 24px; }
  table.lines th { background: #f2f4f8; border-bottom: 2px solid ${brand}; text-align: left; padding: 8px; font-size: 10px; text-transform: uppercase; }
  table.lines td { padding: 8px; border-bottom: 1px solid #eee; vertical-align: top; }
  .r { text-align: right; white-space: nowrap; }
  .totals { margin-left: auto; margin-top: 16px; width: 260px; border-collapse: collapse; }
  .totals td { padding: 5px 8px; }
  .totals .ttc td { font-weight: 700; font-size: 14px; border-top: 2px solid #1a1a1a; }
  .foot { margin-top: 32px; }
  .signed { margin-top: 24px; border: 1px solid #1e8e4e; border-radius: 6px; padding: 10px 12px; width: 320px; page-break-inside: avoid; }
  .signed svg { display: block; margin: 4px 0; }
  .proof { font-size: 8px; color: #666; word-break: break-all; }
  .sign { margin-top: 24px; border: 1px dashed #bbb; height: 90px; width: 260px; padding: 8px; }
</style></head><body>
  <div class="head">
    <div>
      ${logo ? `<img class="logo" src="${logo}" alt=""/>` : ''}
      <strong style="font-size:15px">${esc(settings.companyName || 'Mon entreprise')}</strong><br/>
      ${settings.ownerName ? esc(settings.ownerName) + '<br/>' : ''}
      ${nl(settings.address)}<br/>
      ${esc(settings.phone)} ${settings.email ? '· ' + esc(settings.email) : ''}<br/>
      ${settings.siret ? `${country.idLabel} : ${esc(settings.siret)}` : ''}
      ${country.secondIdLabel && settings.rccm ? ` · ${country.secondIdLabel} : ${esc(settings.rccm)}` : ''}
      ${settings.country === 'FR' && !settings.vatExempt && settings.vatNumber ? `<br/>N° TVA : ${esc(settings.vatNumber)}` : ''}
    </div>
    <div style="text-align:right">
      <h1>${title}</h1>
      <div>N° <strong>${esc(doc.number)}</strong></div>
      <div class="muted">Date : ${formatDate(doc.date)}</div>
      ${
        isAvoir
          ? sourceInvoice
            ? `<div class="muted">Avoir sur facture n° ${esc(sourceInvoice.number)} du ${formatDate(sourceInvoice.date)}</div>`
            : ''
          : `<div class="muted">${isDevis ? 'Valable jusqu’au' : 'Échéance'} : ${deadline}</div>`
      }
    </div>
  </div>

  <div class="head" style="margin-top:24px">
    <div>${doc.title ? `<strong>Objet :</strong> ${esc(doc.title)}` : ''}</div>
    <div class="box">
      <div class="small">CLIENT</div>
      <strong>${esc(client?.name ?? 'Client')}</strong><br/>
      ${nl(client?.address ?? '')}<br/>
      ${esc(client?.email ?? '')} ${client?.phone ? '· ' + esc(client.phone) : ''}
      ${client?.companyId ? `<br/>${settings.country === 'FR' ? 'SIREN' : esc(country.idLabel)} : ${esc(client.companyId)}` : ''}
      ${client?.vatNumber ? ` · N° TVA : ${esc(client.vatNumber)}` : ''}
    </div>
  </div>

  <table class="lines">
    <thead><tr>
      <th>Désignation</th><th class="r">Qté</th><th class="r">P.U. HT</th>
      ${settings.vatExempt ? '' : '<th class="r">TVA</th>'}
      <th class="r">Total HT</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <table class="totals">
    <tr><td>Total HT</td><td class="r">${money(totals.ht)}</td></tr>
    ${vatRows}
    <tr class="ttc"><td>${isAvoir ? 'Montant de l’avoir TTC' : 'Total TTC'}</td><td class="r">${money(totals.ttc)}</td></tr>
  </table>

  <div class="foot">
    ${doc.notes ? `<p>${nl(doc.notes)}</p>` : ''}
    ${doc.type === 'facture' ? paymentBlock(doc, settings, payUrl) : ''}
    ${doc.type === 'facture' ? `<p class="small">${nl(settings.paymentTerms)}</p>` : ''}
    ${
      doc.type !== 'devis'
        ? `<p class="small">Nature des opérations : ${esc(OPERATION_NATURE_LABELS[settings.operationNature ?? 'mixte'])}${
            settings.country === 'FR' && !settings.vatExempt && settings.vatOnDebits
              ? ' · Option pour le paiement de la taxe d’après les débits'
              : ''
          }</p>`
        : ''
    }
    ${isAvoir ? '<p class="small">Ce montant vient en déduction de la facture référencée ci-dessus.</p>' : ''}
    ${
      isDevis
        ? doc.signature
          ? renderSignature(doc.signature)
          : `<p class="small">Devis reçu avant l’exécution des travaux. Bon pour accord :</p>
           <div class="sign small">Date, signature et mention « Bon pour accord »</div>`
        : ''
    }
  </div>
</body></html>`;
}

export async function shareDocPdf(doc: Doc, client: Client | undefined, settings: Settings, sourceInvoice?: Doc) {
  const html = renderDocHtml(doc, client, settings, sourceInvoice);
  if (Platform.OS === 'web') {
    await Print.printAsync({ html });
    return;
  }
  // Format A4 à 72 PPI
  const printed = await Print.printToFileAsync({ html, width: 595, height: 842, base64: true });
  let uri = printed.uri;
  // Facture ou avoir émis : PDF Factur-X (XML EN 16931 embarqué). En cas d'échec, PDF simple.
  if (doc.type !== 'devis' && doc.number && printed.base64) {
    try {
      const label = `${DOC_TYPE_LABELS[doc.type]} ${doc.number}`;
      const facturx = await toFacturX(printed.base64, buildCiiXml(doc, client, settings, sourceInvoice), {
        title: label,
        author: settings.companyName || 'Devis Pro',
        subject: `${label}${client?.name ? ' — ' + client.name : ''}`,
        credit: doc.type === 'avoir',
      });
      const file = new File(Paths.cache, `${label.replace(/[^\w\-]+/g, '-')}.pdf`);
      if (file.exists) file.delete();
      file.create();
      await file.write(base64ToBytes(facturx));
      uri = file.uri;
    } catch (e) {
      console.warn('Factur-X impossible, PDF simple', e);
    }
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      UTI: 'com.adobe.pdf',
      mimeType: 'application/pdf',
      dialogTitle: `${DOC_TYPE_LABELS[doc.type]} ${doc.number}`,
    });
  } else {
    await Print.printAsync({ uri });
  }
}

/** Partage le XML seul (CII EN 16931), pour une plateforme de facturation ou un logiciel comptable. */
export async function shareInvoiceXml(doc: Doc, client: Client | undefined, settings: Settings, sourceInvoice?: Doc) {
  const label = `${DOC_TYPE_LABELS[doc.type]} ${doc.number}`;
  await shareTextFile(
    `${label.replace(/[^\w\-]+/g, '-')}.xml`,
    buildCiiXml(doc, client, settings, sourceInvoice),
    'application/xml',
    'public.xml',
    `${label} — XML EN 16931`,
  );
}
