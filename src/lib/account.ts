/**
 * État du compte en ligne (utilisateur connecté, statut de synchronisation).
 * Module séparé de sync.ts pour que les modules appelés par la synchronisation
 * (numérotation…) puissent le lire sans créer de dépendance circulaire.
 */
import { useSyncExternalStore } from 'react';

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'error';

export interface AccountState {
  userId: string | null;
  email: string | null;
  status: SyncStatus;
  error: string | null;
}

let account: AccountState = { userId: null, email: null, status: 'off', error: null };
const listeners = new Set<() => void>();

export function setAccount(patch: Partial<AccountState>) {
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

export const getAccount = () => account;
