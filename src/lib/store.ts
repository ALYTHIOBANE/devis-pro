import Storage from './kv';
import { useSyncExternalStore } from 'react';

import { COUNTRIES, DEFAULT_COUNTRY } from './country';
import { setMoneyCountry } from './money';
import { DOC_TYPE_LABELS, type AppState, type Client, type Doc, type DocType, type EInvoiceState, type Line, type PaidMethod, type RecordKind, type RemindersState, type Settings, type Signature, type SignRequestRef, type SyncMeta } from './types';

const STORAGE_KEY = 'devis-pro:state:v1';

/** Offre gratuite : nombre de documents créés par mois avant de passer Pro. */
export const FREE_MONTHLY_LIMIT = 5;

const EPOCH = new Date(0).toISOString();
const now = () => new Date().toISOString();

const defaultSettings: Settings = {
  companyName: '',
  ownerName: '',
  country: DEFAULT_COUNTRY,
  siret: '',
  rccm: '',
  waveNumber: '',
  orangeMoneyNumber: '',
  cardPaymentUrl: '',
  address: '',
  email: '',
  phone: '',
  iban: '',
  vatExempt: false,
  defaultVatRate: COUNTRIES[DEFAULT_COUNTRY].defaultVatRate,
  paymentTerms: COUNTRIES[DEFAULT_COUNTRY].defaultPaymentTerms,
  isPro: false,
  autoReminders: false,
  counters: {},
  updatedAt: EPOCH,
};

const defaultSync: SyncMeta = { userId: null, dirty: {}, tombstones: {}, cursor: null, lastSyncAt: null };
const defaultReminders: RemindersState = { sent: {}, log: {}, payTokens: {}, declared: {} };
const defaultEInvoice: EInvoiceState = { account: null, submissions: {}, inbox: [] };

function emptyState(): AppState {
  return {
    clients: [],
    docs: [],
    settings: defaultSettings,
    sync: defaultSync,
    reminders: defaultReminders,
    einvoice: defaultEInvoice,
  };
}

function load(): AppState {
  try {
    const raw = Storage.getItemSync(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppState>;
      // Migration : les anciennes données n'avaient pas de updatedAt.
      return {
        clients: (parsed.clients ?? []).map((c) => ({ ...c, updatedAt: c.updatedAt ?? c.createdAt })),
        docs: (parsed.docs ?? []).map((d) => ({ ...d, updatedAt: d.updatedAt ?? d.createdAt })),
        settings: { ...defaultSettings, ...parsed.settings },
        sync: { ...defaultSync, ...parsed.sync },
        reminders: { ...defaultReminders, ...parsed.reminders },
        einvoice: { ...defaultEInvoice, ...parsed.einvoice },
      };
    }
  } catch (e) {
    console.warn('Lecture des données impossible', e);
  }
  return emptyState();
}

let state: AppState = load();
setMoneyCountry(state.settings.country);
const listeners = new Set<() => void>();
const changeListeners = new Set<() => void>();

function persist() {
  Storage.setItem(STORAGE_KEY, JSON.stringify(state)).catch((e) => console.warn('Sauvegarde impossible', e));
  listeners.forEach((l) => l());
}

function setState(updater: (s: AppState) => AppState) {
  state = updater(state);
  setMoneyCountry(state.settings.country); // la synchro peut aussi changer le pays
  persist();
}

/** Modification faite par l'utilisateur : on notifie aussi le moteur de synchro. */
function setLocal(updater: (s: AppState) => AppState) {
  setState(updater);
  changeListeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Le sélecteur doit renvoyer une référence stable (un objet du state, pas un nouveau tableau). */
export function useAppState<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

export function getState() {
  return state;
}

/** Appelé après chaque modification locale (utilisé par la synchro). */
export function onLocalChange(listener: () => void) {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export const recordKey = (kind: RecordKind, id: string) => `${kind}:${id}`;

function markDirty(sync: SyncMeta, kind: RecordKind, id: string, at: string): SyncMeta {
  return { ...sync, dirty: { ...sync.dirty, [recordKey(kind, id)]: at } };
}

function markDeleted(sync: SyncMeta, kind: RecordKind, id: string, at: string): SyncMeta {
  const key = recordKey(kind, id);
  return { ...sync, dirty: { ...sync.dirty, [key]: at }, tombstones: { ...sync.tombstones, [key]: at } };
}

// ---------- Clients ----------

export function saveClient(client: Omit<Client, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Client {
  const existing = client.id ? state.clients.find((c) => c.id === client.id) : undefined;
  const at = now();
  const saved: Client = existing
    ? { ...existing, ...client, id: existing.id, updatedAt: at }
    : { ...client, id: uid(), createdAt: at, updatedAt: at };
  setLocal((s) => ({
    ...s,
    clients: existing ? s.clients.map((c) => (c.id === saved.id ? saved : c)) : [saved, ...s.clients],
    sync: markDirty(s.sync, 'client', saved.id, at),
  }));
  return saved;
}

export function deleteClient(id: string) {
  setLocal((s) => ({
    ...s,
    clients: s.clients.filter((c) => c.id !== id),
    sync: markDeleted(s.sync, 'client', id, now()),
  }));
}

// ---------- Documents ----------

/** Les avoirs ne comptent pas dans la limite gratuite : corriger une facture doit toujours être possible. */
export function docsCreatedThisMonth(docs: Doc[] = state.docs): number {
  const d0 = new Date();
  return docs.filter((d) => {
    if (d.type === 'avoir') return false;
    const c = new Date(d.createdAt);
    return c.getFullYear() === d0.getFullYear() && c.getMonth() === d0.getMonth();
  }).length;
}

export function canCreateDoc(): boolean {
  return state.settings.isPro || docsCreatedThisMonth() < FREE_MONTHLY_LIMIT;
}

// ---------- Numérotation ----------
// Un document reçoit son numéro au moment où il est émis (premier envoi du PDF),
// pas à sa création : un brouillon supprimé ne laisse donc aucun trou dans la séquence.
// Voir numbering.ts pour l'attribution (serveur si connecté, local sinon).

const PREFIX_LETTER: Record<DocType, string> = { devis: 'D', facture: 'F', avoir: 'A' };

export function numberPrefix(type: DocType, date = new Date()) {
  return `${PREFIX_LETTER[type]}-${date.getFullYear()}`;
}

export const formatDocNumber = (prefix: string, n: number) => `${prefix}-${String(n).padStart(4, '0')}`;

/** Libellé affichable : « Facture F-2026-0007 » ou « Facture (brouillon) ». */
export function docLabel(doc: Pick<Doc, 'type' | 'number'>) {
  return `${DOC_TYPE_LABELS[doc.type]} ${doc.number || '(brouillon)'}`;
}

/**
 * Document verrouillé : facture ou avoir émis, ou devis signé par le client.
 * Il ne peut plus être modifié (sauf son statut) ni supprimé.
 */
export const isLocked = (doc: Pick<Doc, 'type' | 'number' | 'signature' | 'signRequest'>) =>
  (doc.type !== 'devis' && !!doc.number) || !!doc.signature || !!doc.signRequest;

/** Enregistre le numéro attribué ; la date du document devient la date d'émission. */
export function assignNumber(docId: string, prefix: string, n: number) {
  const at = now();
  setLocal((s) => {
    const counters = { ...s.settings.counters, [prefix]: Math.max(s.settings.counters[prefix] ?? 0, n) };
    let sync = markDirty(s.sync, 'doc', docId, at);
    sync = markDirty(sync, 'settings', 'settings', at);
    return {
      ...s,
      docs: s.docs.map((d) =>
        d.id === docId && !d.number ? { ...d, number: formatDocNumber(prefix, n), date: at, updatedAt: at } : d,
      ),
      settings: { ...s.settings, counters, updatedAt: at },
      sync,
    };
  });
  return state.docs.find((d) => d.id === docId)!;
}

export function newLine(): Line {
  return {
    id: uid(),
    label: '',
    qty: 1,
    unit: 'u',
    unitPrice: 0,
    vatRate: state.settings.vatExempt ? 0 : state.settings.defaultVatRate,
  };
}

function withNewDoc(s: AppState, doc: Doc): AppState {
  return { ...s, docs: [doc, ...s.docs], sync: markDirty(s.sync, 'doc', doc.id, doc.updatedAt) };
}

export function createDoc(type: DocType, clientId: string): Doc {
  const at = now();
  const doc: Doc = {
    id: uid(),
    type,
    number: '',
    clientId,
    date: at,
    validityDays: 30,
    title: '',
    lines: [newLine()],
    status: 'brouillon',
    notes: '',
    createdAt: at,
    updatedAt: at,
  };
  setLocal((s) => withNewDoc(s, doc));
  return doc;
}

export function updateDoc(id: string, patch: Partial<Doc>) {
  const doc = state.docs.find((d) => d.id === id);
  if (doc?.signature) throw new Error('Un devis signé ne peut plus être modifié.');
  if (doc?.signRequest && Object.keys(patch).some((k) => k !== 'status')) {
    throw new Error('Annulez d’abord la demande de signature en cours pour modifier ce devis.');
  }
  if (doc && isLocked(doc) && Object.keys(patch).some((k) => k !== 'status')) {
    throw new Error('Un document émis ne peut plus être modifié (seul son statut peut changer).');
  }
  const at = now();
  setLocal((s) => ({
    ...s,
    docs: s.docs.map((d) => (d.id === id ? withPaidInfo(d, { ...d, ...patch, updatedAt: at }, at) : d)),
    sync: markDirty(s.sync, 'doc', id, at),
  }));
}

export function deleteDoc(id: string) {
  const doc = state.docs.find((d) => d.id === id);
  if (doc && isLocked(doc)) throw new Error('Une facture émise ne peut pas être supprimée.');
  setLocal((s) => ({
    ...s,
    docs: s.docs.filter((d) => d.id !== id),
    sync: markDeleted(s.sync, 'doc', id, now()),
  }));
}

/** Transforme un devis accepté en facture, en recopiant les lignes. */
export function convertToInvoice(devisId: string): Doc | undefined {
  const devis = state.docs.find((d) => d.id === devisId);
  if (!devis) return undefined;
  const already = state.docs.find((d) => d.sourceDevisId === devisId);
  if (already) return already;
  const at = now();
  const facture: Doc = {
    ...devis,
    id: uid(),
    type: 'facture',
    number: '',
    date: at,
    status: 'brouillon',
    lines: devis.lines.map((l) => ({ ...l, id: uid() })),
    sourceDevisId: devis.id,
    createdAt: at,
    updatedAt: at,
  };
  setLocal((s) => {
    const next = withNewDoc(s, facture);
    return {
      ...next,
      docs: next.docs.map((d) => (d.id === devisId ? { ...d, status: 'accepte' as const, updatedAt: at } : d)),
      sync: markDirty(next.sync, 'doc', devisId, at),
    };
  });
  return facture;
}

/**
 * Établit un avoir (brouillon) sur une facture émise.
 * Par défaut il reprend toutes les lignes (annulation totale) ;
 * on peut ensuite ajuster quantités et prix pour un avoir partiel.
 */
export function createCreditNote(invoiceId: string): Doc {
  const invoice = state.docs.find((d) => d.id === invoiceId);
  if (!invoice || invoice.type !== 'facture' || !invoice.number) {
    throw new Error('Un avoir ne peut être établi que sur une facture émise.');
  }
  const draft = state.docs.find((d) => d.type === 'avoir' && d.sourceInvoiceId === invoiceId && !d.number);
  if (draft) return draft; // un seul brouillon d'avoir à la fois par facture
  const at = now();
  const avoir: Doc = {
    id: uid(),
    type: 'avoir',
    number: '',
    clientId: invoice.clientId,
    date: at,
    validityDays: 0,
    title: invoice.title,
    lines: invoice.lines.map((l) => ({ ...l, id: uid() })),
    status: 'brouillon',
    notes: '',
    sourceInvoiceId: invoice.id,
    createdAt: at,
    updatedAt: at,
  };
  setLocal((s) => withNewDoc(s, avoir));
  return avoir;
}

/** Date d'encaissement posée au passage à « Payée », retirée si on revient en arrière. */
function withPaidInfo(before: Doc, after: Doc, at: string): Doc {
  if (after.status === 'paye' && before.status !== 'paye') {
    return { ...after, paidAt: after.paidAt ?? at };
  }
  if (after.status !== 'paye' && before.status === 'paye') {
    const { paidAt: _a, paidMethod: _m, ...rest } = after;
    return rest;
  }
  return after;
}

/** Marque une facture « Payée » (ou un avoir « Remboursé ») avec le moyen d'encaissement. */
export function markPaid(id: string, method: PaidMethod, paidAt?: string) {
  const at = now();
  setLocal((s) => ({
    ...s,
    docs: s.docs.map((d) =>
      d.id === id ? { ...d, status: 'paye', paidAt: paidAt ?? d.paidAt ?? at, paidMethod: method, updatedAt: at } : d,
    ),
    sync: markDirty(s.sync, 'doc', id, at),
  }));
}

/** Paiement en ligne confirmé par le serveur : la facture passe à « Payée ». */
export function markPaidOnline(id: string, payment: Doc['onlinePayment']) {
  const at = now();
  setLocal((s) => ({
    ...s,
    docs: s.docs.map((d) =>
      d.id === id
        ? { ...d, status: 'paye', paidAt: payment?.at ?? at, paidMethod: 'paydunya', onlinePayment: payment, updatedAt: at }
        : d,
    ),
    sync: markDirty(s.sync, 'doc', id, at),
  }));
}

/** Note une relance faite depuis l'app. Autorisé sur une facture émise (n'en modifie pas le contenu). */
export function addManualReminder(id: string, level: number) {
  const at = now();
  setLocal((s) => ({
    ...s,
    docs: s.docs.map((d) =>
      d.id === id ? { ...d, reminders: [...(d.reminders ?? []), { at, level }], updatedAt: at } : d,
    ),
    sync: markDirty(s.sync, 'doc', id, at),
  }));
}

/** Enregistre la signature du client : le devis passe à « Accepté » et devient non modifiable. */
export function signDoc(id: string, signature: Signature) {
  const doc = state.docs.find((d) => d.id === id);
  if (!doc || doc.type !== 'devis') throw new Error('Seul un devis peut être signé.');
  if (!doc.number) throw new Error('Le devis doit être numéroté avant signature.');
  if (doc.signature) throw new Error('Ce devis est déjà signé.');
  const at = now();
  setLocal((s) => ({
    ...s,
    docs: s.docs.map((d) =>
      d.id === id ? { ...d, signature, signRequest: undefined, status: 'accepte' as const, updatedAt: at } : d,
    ),
    sync: markDirty(s.sync, 'doc', id, at),
  }));
}

/** Associe (ou retire) une demande de signature à distance à un devis. */
export function setSignRequest(id: string, signRequest: SignRequestRef | undefined) {
  const at = now();
  setLocal((s) => ({
    ...s,
    docs: s.docs.map((d) =>
      d.id === id
        ? { ...d, signRequest, status: signRequest && d.status === 'brouillon' ? 'envoye' : d.status, updatedAt: at }
        : d,
    ),
    sync: markDirty(s.sync, 'doc', id, at),
  }));
}

// ---------- Réglages ----------

/** Le pays (donc la devise) ne change plus une fois un document émis : les montants passés resteraient faux. */
export function canChangeCountry() {
  return !state.docs.some((d) => d.number);
}

export function setCountry(country: Settings['country']) {
  if (country === state.settings.country) return;
  if (!canChangeCountry()) throw new Error('Le pays ne peut plus être changé après l’émission d’un document.');
  const from = COUNTRIES[state.settings.country];
  const to = COUNTRIES[country];
  const s = state.settings;
  updateSettings({
    country,
    // On remplace les valeurs par défaut de l'ancien pays, pas celles saisies par l'artisan.
    defaultVatRate: s.defaultVatRate === from.defaultVatRate ? to.defaultVatRate : s.defaultVatRate,
    paymentTerms: s.paymentTerms === from.defaultPaymentTerms ? to.defaultPaymentTerms : s.paymentTerms,
  });
}

export function updateSettings(patch: Partial<Settings>) {
  const at = now();
  setLocal((s) => ({
    ...s,
    settings: { ...s.settings, ...patch, updatedAt: at },
    sync: markDirty(s.sync, 'settings', 'settings', at),
  }));
}

/** Statut Pro (venant de RevenueCat) : local uniquement, jamais synchronisé. */
export function setPro(isPro: boolean) {
  if (state.settings.isPro === isPro) return;
  setState((s) => ({ ...s, settings: { ...s.settings, isPro } }));
}

// ---------- API pour le moteur de synchronisation ----------

export interface SyncRecord {
  kind: RecordKind;
  id: string;
  data: unknown;
  deleted: boolean;
  updated_at: string;
}

/** Enregistrements modifiés localement, prêts à être envoyés. */
export function pendingRecords(): SyncRecord[] {
  const out: SyncRecord[] = [];
  for (const [key, at] of Object.entries(state.sync.dirty)) {
    const sep = key.indexOf(':');
    const kind = key.slice(0, sep) as RecordKind;
    const id = key.slice(sep + 1);
    const tomb = state.sync.tombstones[key];
    if (tomb) {
      out.push({ kind, id, data: null, deleted: true, updated_at: tomb });
      continue;
    }
    if (kind === 'settings') {
      const { isPro: _ignored, ...data } = state.settings;
      out.push({ kind, id, data, deleted: false, updated_at: state.settings.updatedAt });
    } else {
      const rec = kind === 'client' ? state.clients.find((c) => c.id === id) : state.docs.find((d) => d.id === id);
      if (rec) out.push({ kind, id, data: rec, deleted: false, updated_at: rec.updatedAt });
      else out.push({ kind, id, data: null, deleted: true, updated_at: at });
    }
  }
  return out;
}

/** Retire de la file les envois confirmés (sauf si modifiés entre-temps). */
export function ackPushed(records: SyncRecord[]) {
  setState((s) => {
    const dirty = { ...s.sync.dirty };
    const tombstones = { ...s.sync.tombstones };
    for (const r of records) {
      const key = recordKey(r.kind, r.id);
      if (dirty[key] && dirty[key] <= r.updated_at) {
        delete dirty[key];
        if (r.deleted) delete tombstones[key];
      }
    }
    return { ...s, sync: { ...s.sync, dirty, tombstones } };
  });
}

function mergeCounters(a: Record<string, number>, b: Record<string, number>) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = Math.max(out[k] ?? 0, v);
  return out;
}

/**
 * Applique les enregistrements téléchargés : la modification la plus récente gagne.
 * Exception : les compteurs de numérotation prennent toujours la valeur max,
 * pour ne jamais réattribuer un numéro de facture déjà utilisé.
 */
export function applyRemote(records: SyncRecord[], cursor: string | null) {
  setState((s) => {
    let { clients, docs, settings, sync } = s;
    const clientIdx = new Map(clients.map((c, i) => [c.id, i]));
    const docIdx = new Map(docs.map((d, i) => [d.id, i]));
    clients = [...clients];
    docs = [...docs];
    const removedClients = new Set<string>();
    const removedDocs = new Set<string>();
    const tombstones = { ...sync.tombstones };
    const dirty = { ...sync.dirty };

    for (const r of records) {
      const key = recordKey(r.kind, r.id);
      const localTomb = tombstones[key];
      if (r.kind === 'settings') {
        const remote = r.data as Partial<Settings> | null;
        if (!remote) continue;
        const counters = mergeCounters(settings.counters, remote.counters ?? {});
        if (r.updated_at > settings.updatedAt) {
          settings = { ...settings, ...remote, counters, isPro: settings.isPro, updatedAt: r.updated_at };
        } else {
          settings = { ...settings, counters };
        }
        // Si nos compteurs locaux sont plus hauts que ceux du serveur, on renvoie.
        const remoteCounters = remote.counters ?? {};
        if (Object.entries(counters).some(([k, v]) => v > (remoteCounters[k] ?? 0))) {
          dirty[key] = settings.updatedAt;
        }
        continue;
      }

      const isClient = r.kind === 'client';
      const idx = isClient ? clientIdx.get(r.id) : docIdx.get(r.id);
      const local = idx !== undefined ? (isClient ? clients[idx] : docs[idx]) : undefined;
      const localAt = local?.updatedAt ?? localTomb ?? EPOCH;
      if (r.updated_at <= localAt) continue; // la version locale est plus récente ou identique

      delete dirty[key];
      if (r.deleted) {
        delete tombstones[key];
        if (idx !== undefined) (isClient ? removedClients : removedDocs).add(r.id);
        continue;
      }
      delete tombstones[key];
      if (isClient) {
        const c = r.data as Client;
        if (idx !== undefined) clients[idx] = c;
        else clients.unshift(c);
      } else {
        const d = r.data as Doc;
        if (idx !== undefined) docs[idx] = d;
        else docs.unshift(d);
      }
    }

    clients = clients.filter((c) => !removedClients.has(c.id));
    docs = docs.filter((d) => !removedDocs.has(d.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      ...s,
      clients,
      docs,
      settings,
      sync: { ...sync, dirty, tombstones, cursor: cursor ?? sync.cursor, lastSyncAt: now() },
    };
  });
}

/** Rattache les données locales à un compte : tout est marqué « à envoyer ». */
export function attachToUser(userId: string) {
  setState((s) => {
    if (s.sync.userId === userId) return s;
    const dirty: Record<string, string> = { ...s.sync.dirty };
    for (const c of s.clients) dirty[recordKey('client', c.id)] = c.updatedAt;
    for (const d of s.docs) dirty[recordKey('doc', d.id)] = d.updatedAt;
    if (s.settings.updatedAt !== EPOCH) dirty[recordKey('settings', 'settings')] = s.settings.updatedAt;
    // Nouveau compte : tout renvoyer au serveur de relances.
    return {
      ...s,
      sync: { ...s.sync, userId, dirty, cursor: null },
      reminders: defaultReminders,
      einvoice: defaultEInvoice,
    };
  });
}

export function setLastSync() {
  setState((s) => ({ ...s, sync: { ...s.sync, lastSyncAt: now() } }));
}

/** Efface toutes les données de l'appareil (déconnexion / suppression du compte). */
/** État de la facture électronique renvoyé par le serveur. */
export function setEInvoiceState(einvoice: EInvoiceState) {
  setState((s) => ({ ...s, einvoice }));
}

/** Versions des factures envoyées au serveur de relances. */
export function markReceivablesSent(sent: Record<string, string>) {
  setState((s) => ({ ...s, reminders: { ...s.reminders, sent: { ...s.reminders.sent, ...sent } } }));
}

/** Données renvoyées par le serveur : relances envoyées, liens et déclarations de paiement. */
export function setServerReminderData(data: Pick<RemindersState, 'log' | 'payTokens' | 'declared'>) {
  setState((s) => ({ ...s, reminders: { ...s.reminders, ...data } }));
}

/** Déclaration de paiement traitée (confirmée ou contestée) : on la retire localement. */
export function clearDeclaration(docId: string) {
  setState((s) => {
    const declared = { ...s.reminders.declared };
    delete declared[docId];
    return { ...s, reminders: { ...s.reminders, declared } };
  });
}

export function resetLocalData() {
  const isPro = state.settings.isPro;
  state = emptyState();
  state.settings = { ...state.settings, isPro };
  persist();
}
