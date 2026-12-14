/**
 * Synchronisation en ligne (Supabase).
 *
 * Principe : l'app reste « local first ». Toutes les modifications sont faites
 * localement puis envoyées au serveur ; les modifications des autres appareils
 * sont téléchargées. En cas de conflit, la modification la plus récente gagne.
 */
import type { Session } from '@supabase/supabase-js';
import { syncEInvoices } from './einvoice-transmit';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { identifyPurchases, logOutPurchases } from './purchases';
import { enablePush, unregisterPush } from './push';
import { syncOnlinePayments } from './payments';
import { syncReminders } from './reminders-sync';
import { applySignedRequests } from './remote-sign';
import {
  ackPushed,
  applyRemote,
  attachToUser,
  getState,
  onLocalChange,
  pendingRecords,
  resetLocalData,
  setLastSync,
  type SyncRecord,
} from './store';
import { supabase } from './supabase';
import type { RecordKind } from './types';

const PAGE = 500;
/** Marge de recouvrement du curseur (les doublons sont sans effet). */
const CURSOR_OVERLAP_MS = 5000;
const PUSH_DEBOUNCE_MS = 2000;

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'error';

interface AccountState {
  userId: string | null;
  email: string | null;
  status: SyncStatus;
  error: string | null;
}

let account: AccountState = { userId: null, email: null, status: 'off', error: null };
const listeners = new Set<() => void>();

function setAccount(patch: Partial<AccountState>) {
  account = { ...account, ...patch };
  listeners.forEach((l) => l());
}

export function useAccount() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => account,
  );
}

export const syncAvailable = () => supabase !== null;

export const getAccount = () => account;

// ---------- Synchronisation ----------

let running = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function scheduleSync(delay: number) {
  if (!account.userId) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncNow();
  }, delay);
}

const iso = (s: string) => new Date(s).toISOString();

async function pull(userId: string) {
  const sb = supabase!;
  const cursor = getState().sync.cursor;
  let since = cursor ? new Date(new Date(cursor).getTime() - CURSOR_OVERLAP_MS).toISOString() : EPOCH_ISO;
  const all: SyncRecord[] = [];
  let maxCursor = cursor;

  for (;;) {
    const { data, error } = await sb
      .from('records')
      .select('kind, id, data, deleted, updated_at, server_updated_at')
      .eq('user_id', userId)
      .gt('server_updated_at', since)
      .order('server_updated_at', { ascending: true })
      .limit(PAGE);
    if (error) throw error;
    for (const r of data) {
      all.push({
        kind: r.kind as RecordKind,
        id: r.id as string,
        data: r.data,
        deleted: r.deleted as boolean,
        updated_at: iso(r.updated_at as string),
      });
      const su = iso(r.server_updated_at as string);
      if (!maxCursor || su > maxCursor) maxCursor = su;
    }
    if (data.length < PAGE) break;
    since = data[data.length - 1].server_updated_at as string;
  }
  applyRemote(all, maxCursor);
}

async function push(userId: string) {
  const sb = supabase!;
  const pending = pendingRecords();
  for (let i = 0; i < pending.length; i += PAGE) {
    const chunk = pending.slice(i, i + PAGE);
    const { error } = await sb.from('records').upsert(
      chunk.map((r) => ({ ...r, user_id: userId })),
      { onConflict: 'user_id,kind,id' },
    );
    if (error) throw error;
    ackPushed(chunk);
  }
}

const EPOCH_ISO = new Date(0).toISOString();

let reportedPro: { userId: string; isPro: boolean } | null = null;

/** Statut Pro déclaré au serveur (statistiques de la console éditeur), seulement quand il change. */
async function reportPro(userId: string) {
  const isPro = getState().settings.isPro;
  if (reportedPro?.userId === userId && reportedPro.isPro === isPro) return;
  const { error } = await supabase!
    .from('pro_reports')
    .upsert({ user_id: userId, is_pro: isPro, reported_at: new Date().toISOString() });
  if (error) throw error;
  reportedPro = { userId, isPro };
}

export async function syncNow(): Promise<boolean> {
  const userId = account.userId;
  if (!supabase || !userId) return false;
  if (running) {
    again = true;
    return false;
  }
  running = true;
  setAccount({ status: 'syncing', error: null });
  try {
    await pull(userId);
    await push(userId);
    // Signatures faites à distance par les clients (n'empêche pas la synchro en cas d'échec).
    await applySignedRequests().catch((e) => console.warn('[synchro] signatures à distance', e));
    await syncOnlinePayments().catch((e) => console.warn('[synchro] paiements en ligne', e));
    await syncReminders().catch((e) => console.warn('[synchro] relances', e));
    await syncEInvoices().catch((e) => console.warn('[synchro] facture électronique', e));
    await reportPro(userId).catch((e) => console.warn('[synchro] statut Pro', e));
    setLastSync();
    setAccount({ status: 'idle' });
    return true;
  } catch (e) {
    console.warn('[synchro] échec', e);
    setAccount({ status: 'error', error: 'Synchronisation impossible. Vérifiez votre connexion.' });
    return false;
  } finally {
    running = false;
    if (again) {
      again = false;
      scheduleSync(500);
    }
  }
}

// ---------- Session ----------

function handleSession(session: Session | null) {
  const user = session?.user;
  if (!user) {
    setAccount({ userId: null, email: null, status: 'off' });
    return;
  }
  if (account.userId === user.id) return;
  const owner = getState().sync.userId;
  // Données d'un autre compte sur cet appareil : on repart de zéro pour ne pas les mélanger.
  if (owner && owner !== user.id) resetLocalData();
  attachToUser(user.id);
  setAccount({ userId: user.id, email: user.email ?? null, status: 'idle', error: null });
  void identifyPurchases(user.id);
  // Met à jour le jeton de notification si l'autorisation a déjà été donnée (aucune invite ici).
  void enablePush({ ask: false });
  scheduleSync(0);
}

let initialized = false;

/** À appeler une fois au démarrage. */
export function initSync() {
  if (initialized || !supabase) return;
  initialized = true;
  // Ne pas appeler Supabase de façon synchrone dans ce callback (risque de blocage) : on diffère.
  supabase.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => handleSession(session), 0);
  });
  onLocalChange(() => scheduleSync(PUSH_DEBOUNCE_MS));
  AppState.addEventListener('change', (s) => {
    if (s === 'active') scheduleSync(0);
  });
}

// ---------- Connexion par code e-mail ----------

export async function sendLoginCode(email: string) {
  if (!supabase) throw new Error('Synchronisation non configurée');
  const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase() });
  if (error) throw error;
}

export async function verifyLoginCode(email: string, code: string) {
  if (!supabase) throw new Error('Synchronisation non configurée');
  const { error } = await supabase.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: code.trim(),
    type: 'email',
  });
  if (error) throw error;
}

/** Déconnexion : on envoie d'abord les dernières modifications, puis on efface l'appareil. */
export async function signOut() {
  if (!supabase) return;
  const flushed = await syncNow();
  if (!flushed && pendingRecords().length > 0) {
    throw new Error('Des modifications n’ont pas pu être envoyées. Reconnectez-vous à Internet puis réessayez.');
  }
  await unregisterPush(); // tant que la session est encore valide
  await supabase.auth.signOut();
  await logOutPurchases();
  resetLocalData();
}

/** Suppression définitive du compte et de toutes les données en ligne. */
export async function deleteAccount() {
  if (!supabase) return;
  const { error } = await supabase.rpc('delete_account');
  if (error) throw error;
  await supabase.auth.signOut({ scope: 'local' });
  await logOutPurchases();
  resetLocalData();
}
