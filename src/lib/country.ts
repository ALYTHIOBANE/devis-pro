/**
 * Paramètres propres au pays de l'artisan : devise, TVA, identifiants légaux, mentions.
 * Le pays se choisit dans les réglages tant qu'aucune facture n'a été émise.
 */
export type Country = 'SN' | 'FR';

export interface CountryConfig {
  label: string;
  currency: 'XOF' | 'EUR';
  currencyLabel: string;
  decimals: number;
  vatRates: number[];
  defaultVatRate: number;
  /** Identifiant d'entreprise principal (affiché sur les documents). */
  idLabel: string;
  /** Second identifiant (RCCM au Sénégal). */
  secondIdLabel?: string;
  vatExemptLabel: string;
  vatExemptMention: string;
  defaultPaymentTerms: string;
  /** Indemnité légale de recouvrement à citer dans la mise en demeure (France uniquement). */
  recoveryFee?: string;
  /** Moyens de paiement mobile proposés. */
  mobileMoney: boolean;
  phonePlaceholder: string;
}

export const COUNTRIES: Record<Country, CountryConfig> = {
  SN: {
    label: 'Sénégal',
    currency: 'XOF',
    currencyLabel: 'FCFA',
    decimals: 0,
    vatRates: [18, 10, 0],
    defaultVatRate: 18,
    idLabel: 'NINEA',
    secondIdLabel: 'RCCM',
    vatExemptLabel: 'Non assujetti à la TVA (CGU / entreprenant)',
    vatExemptMention: 'TVA non applicable : entreprise non assujettie',
    defaultPaymentTerms: 'Paiement à réception de facture, par Wave, Orange Money, carte bancaire ou virement.',
    mobileMoney: true,
    phonePlaceholder: '77 123 45 67',
  },
  FR: {
    label: 'France',
    currency: 'EUR',
    currencyLabel: '€',
    decimals: 2,
    vatRates: [20, 10, 5.5, 0],
    defaultVatRate: 20,
    idLabel: 'SIRET',
    vatExemptLabel: 'Auto-entrepreneur (TVA non applicable)',
    vatExemptMention: 'TVA non applicable, art. 293 B du CGI',
    defaultPaymentTerms:
      'Paiement à réception de facture. Pénalités de retard : 3 fois le taux d’intérêt légal. Indemnité forfaitaire pour frais de recouvrement : 40 €.',
    recoveryFee: 'l’indemnité forfaitaire de 40 € pour frais de recouvrement',
    mobileMoney: false,
    phonePlaceholder: '06 12 34 56 78',
  },
};

export const DEFAULT_COUNTRY: Country = 'SN';

export function countryOf(c: string | undefined): CountryConfig {
  return COUNTRIES[(c as Country) in COUNTRIES ? (c as Country) : DEFAULT_COUNTRY];
}
