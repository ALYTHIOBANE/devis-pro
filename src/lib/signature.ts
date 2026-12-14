import * as Crypto from 'expo-crypto';

import { computeTotals } from './money';
import type { Client, Doc, Settings } from './types';

/** Texte « Bon pour accord » accepté par le client au moment de signer. */
export function consentText(doc: Doc, ttc: string) {
  return `Bon pour accord. J’accepte le devis n° ${doc.number} d’un montant de ${ttc} TTC et ses conditions.`;
}

/**
 * Empreinte SHA-256 du contenu engageant du devis (émetteur, client, prestations, montants).
 * Si le devis était modifié après signature, l'empreinte ne correspondrait plus.
 */
export async function fingerprintDoc(doc: Doc, client: Client | undefined, settings: Settings) {
  const totals = computeTotals(doc, settings.vatExempt);
  const canonical = JSON.stringify({
    v: 1,
    issuer: { name: settings.companyName, siret: settings.siret, address: settings.address },
    client: client ? { name: client.name, address: client.address, email: client.email } : null,
    doc: {
      type: doc.type,
      number: doc.number,
      date: doc.date,
      title: doc.title,
      validityDays: doc.validityDays,
      notes: doc.notes,
      lines: doc.lines.map((l) => [l.label, l.qty, l.unit, l.unitPrice, l.vatRate]),
    },
    totals: { ht: totals.ht, vat: totals.vat, ttc: totals.ttc, vatExempt: settings.vatExempt },
  });
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, canonical);
}
