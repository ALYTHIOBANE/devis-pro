import type { Country } from './country';

export type DocType = 'devis' | 'facture' | 'avoir';

export type DocStatus = 'brouillon' | 'envoye' | 'accepte' | 'refuse' | 'paye';

export interface Client {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  /** Client professionnel : SIREN / SIRET (France) ou NINEA (Sénégal). Vide = particulier. */
  companyId?: string;
  /** Numéro de TVA intracommunautaire du client (France, optionnel). */
  vatNumber?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Line {
  id: string;
  label: string;
  qty: number;
  unit: string;
  unitPrice: number; // HT, en euros
  vatRate: number; // en %, ex: 20
}

export interface Doc {
  id: string;
  type: DocType;
  number: string;
  clientId: string;
  date: string; // ISO
  validityDays: number; // devis : durée de validité ; facture : délai de paiement
  title: string;
  lines: Line[];
  status: DocStatus;
  notes: string;
  sourceDevisId?: string;
  /** Pour un avoir : la facture qu'il corrige ou annule. */
  sourceInvoiceId?: string;
  /** Pour un devis : signature « Bon pour accord » du client. */
  signature?: Signature;
  /** Pour un devis : lien de signature à distance en attente. */
  signRequest?: SignRequestRef;
  /** Facture payée / avoir remboursé : date et moyen d'encaissement (tableau de bord). */
  paidAt?: string;
  paidMethod?: PaidMethod;
  /** Pour une facture : paiement en ligne confirmé automatiquement par le compte marchand. */
  onlinePayment?: OnlinePayment;
  /** Pour une facture : relances envoyées depuis l'app (les relances e-mail automatiques sont côté serveur). */
  reminders?: { at: string; level: number }[];
  createdAt: string;
  updatedAt: string;
}

/** Signature électronique simple d'un devis, recueillie sur l'appareil. */
export interface Signature {
  signerName: string;
  signedAt: string; // ISO
  /** Tracés de la signature (attribut « d » de chemins SVG), dans un repère width × height. */
  paths: string[];
  width: number;
  height: number;
  /** Empreinte SHA-256 du contenu du devis au moment de la signature. */
  fingerprint: string;
  /** Texte accepté par le signataire. */
  consent: string;
  /** « onsite » : signé sur l'appareil de l'artisan ; « remote » : via le lien envoyé au client. */
  method?: 'onsite' | 'remote';
  /** Signature à distance : adresse IP du signataire. */
  ip?: string;
}

export interface SignRequestRef {
  id: string;
  url: string;
  createdAt: string;
  expiresAt: string;
}

export interface Settings {
  /** Pays de l'entreprise : devise, TVA, mentions légales. */
  country: Country;
  companyName: string;
  ownerName: string;
  /** Identifiant principal : NINEA (Sénégal) ou SIRET (France). */
  siret: string;
  /** RCCM (Sénégal). */
  rccm: string;
  address: string;
  email: string;
  phone: string;
  iban: string;
  /** Paiement mobile (Sénégal) : numéros sur lesquels le client paie. */
  waveNumber: string;
  orangeMoneyNumber: string;
  /** Lien de paiement par carte de l'artisan (optionnel : PayDunya, PayTech, Stripe, SumUp…). */
  cardPaymentUrl: string;
  vatExempt: boolean; // auto-entrepreneur : TVA non applicable, art. 293 B du CGI
  /** Numéro de TVA intracommunautaire (France, si assujetti). */
  vatNumber?: string;
  /** Nature des opérations facturées (mention obligatoire de la réforme française, cadre de facturation). */
  operationNature?: 'services' | 'biens' | 'mixte';
  /** Option pour le paiement de la TVA d'après les débits (France, prestations de services). */
  vatOnDebits?: boolean;
  /** Logo de l'entreprise (data URI PNG/JPEG, 400 px de large au plus). */
  logo?: string;
  /** Couleur de l'entreprise : clé de BRAND_COLORS. */
  brandColor?: string;
  defaultVatRate: number;
  paymentTerms: string;
  isPro: boolean; // jamais synchronisé : vient de RevenueCat
  /** Relances e-mail automatiques des factures impayées (nécessite un compte). */
  autoReminders: boolean;
  counters: Record<string, number>; // ex: "D-2026" -> 12
  updatedAt: string;
}

export type RecordKind = 'client' | 'doc' | 'settings';

/** Métadonnées de synchronisation (locales uniquement). */
export interface SyncMeta {
  /** Utilisateur auquel appartiennent les données locales (null = pas encore lié à un compte). */
  userId: string | null;
  /** Enregistrements modifiés localement à envoyer : clé "kind:id" -> updatedAt au moment de la modif. */
  dirty: Record<string, string>;
  /** Suppressions locales à propager : clé "kind:id" -> date de suppression. */
  tombstones: Record<string, string>;
  /** Curseur serveur (server_updated_at) du dernier téléchargement. */
  cursor: string | null;
  lastSyncAt: string | null;
}

/** Relances automatiques (côté serveur) : propre à l'appareil, jamais dans la synchro des records. */
export interface RemindersState {
  /** Dernière version envoyée au serveur, par facture (évite de tout renvoyer à chaque synchro). */
  sent: Record<string, string>;
  /** Relances e-mail envoyées par le serveur, par facture. */
  log: Record<string, { at: string; level: number }[]>;
  /** Jeton du lien de paiement de chaque facture (attribué par le serveur). */
  payTokens: Record<string, string>;
  /** Paiements déclarés par les clients sur la page de paiement, en attente de confirmation. */
  declared: Record<string, PaymentDeclaration>;
}

export interface OnlinePayment {
  provider: 'paydunya';
  at: string;
  amount: number;
  payerName?: string;
  receiptUrl?: string;
}

export type PaymentMethod = 'wave' | 'orange_money' | 'carte' | 'virement' | 'especes';
/** Moyen d'encaissement enregistré sur une facture payée. */
export type PaidMethod = PaymentMethod | 'paydunya' | 'cheque' | 'autre';

export interface PaymentDeclaration {
  at: string;
  method: PaymentMethod;
  reference: string;
  payerName: string;
}

export interface AppState {
  clients: Client[];
  docs: Doc[];
  settings: Settings;
  sync: SyncMeta;
  reminders: RemindersState;
  einvoice: EInvoiceState;
}

/** Facture électronique transmise via la plateforme agréée (état renvoyé par le serveur, propre à l'appareil). */
export interface EInvoiceSubmission {
  state: string;
  reasons: { code: string; text: string }[];
  lastError: string | null;
  paymentReported: boolean;
  sentAt: string;
}

export interface EInvoiceState {
  account: { status: 'pending' | 'active' | 'migration_needed' | 'error'; startDate: string | null; lastError: string | null } | null;
  submissions: Record<string, EInvoiceSubmission>;
  /** Factures fournisseurs reçues via la plateforme agréée (plus récentes d'abord). */
  inbox: ReceivedInvoice[];
}

export type ReceivedDecision = 'accepted' | 'annotated' | 'refused' | 'paid';

export interface ReceivedInvoice {
  id: number;
  number: string;
  issueDate: string | null;
  dueDate: string | null;
  currency: string;
  total: number | null;
  taxableBase: number | null;
  taxAmount: number | null;
  supplierName: string;
  supplierSiren: string | null;
  supplierVat: string | null;
  state: string;
  lines: { description: string; quantity: number | null; price: number | null; amount: number | null; taxes: { category: string; percent: number | null }[] }[] | null;
  details: {
    supplier: { name: string; address: string; postcode: string; city: string; email: string };
    taxes: { percent: number | null; base: number | null; amount: number | null }[];
    iban: string | null;
    paymentMethod: number | null;
  } | null;
  decision: ReceivedDecision | null;
  decisionReason: string | null;
  decidedAt: string | null;
  receivedAt: string;
}

export const STATUS_LABELS: Record<DocStatus, string> = {
  brouillon: 'Brouillon',
  envoye: 'Envoyé',
  accepte: 'Accepté',
  refuse: 'Refusé',
  paye: 'Payé',
};

/** Libellé d'un statut selon le type (ex. « Remboursé » pour un avoir). */
export function statusLabel(type: DocType, status: DocStatus) {
  if (type === 'avoir' && status === 'envoye') return 'Émis';
  if (type === 'avoir' && status === 'paye') return 'Remboursé';
  return STATUS_LABELS[status];
}

export const DOC_TYPE_LABELS: Record<DocType, string> = { devis: 'Devis', facture: 'Facture', avoir: 'Avoir' };

export const STATUSES_BY_TYPE: Record<DocType, DocStatus[]> = {
  devis: ['brouillon', 'envoye', 'accepte', 'refuse'],
  facture: ['brouillon', 'envoye', 'paye'],
  avoir: ['brouillon', 'envoye', 'paye'],
};
