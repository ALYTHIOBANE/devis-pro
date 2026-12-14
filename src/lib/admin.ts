import { useEffect, useState } from 'react';

import { invokeError } from './einvoice-transmit';
import { supabase } from './supabase';
import { useAccount } from './sync';

export interface AdminOverview {
  users_total: number;
  users_new_30d: number;
  users_active_30d: number;
  users_blocked: number;
  pro_users: number;
  by_country: Record<string, number>;
  docs_total: number;
  devis_30d: number;
  factures_30d: number;
  paydunya_linked: number;
  einvoice_active: number;
}

export interface AdminUser {
  user_id: string;
  email: string;
  created_at: string;
  last_sign_in_at: string | null;
  banned_until: string | null;
  company: string;
  country: string;
  is_pro: boolean;
  docs: number;
  factures: number;
  last_activity: string | null;
  is_admin: boolean;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Synchronisation non configurée.');
  const { data, error } = await supabase.functions.invoke('admin', { body });
  if (error) throw new Error(await invokeError(error));
  return data as T;
}

export const loadOverview = () => call<AdminOverview>({ action: 'overview' });

export const loadUsers = (search: string, offset = 0) =>
  call<{ users: AdminUser[] }>({ action: 'users', search, offset }).then((r) => r.users);

export const setBlocked = (userId: string, blocked: boolean, reason?: string) =>
  call<{ ok: boolean }>({ action: 'block', userId, blocked, reason });

export const isBlocked = (u: AdminUser) => !!u.banned_until && new Date(u.banned_until).getTime() > Date.now();

/**
 * Le compte connecté est-il administrateur ? (lecture de sa propre ligne dans public.admins ;
 * le serveur revérifie à chaque action, ce booléen ne sert qu'à afficher l'entrée de la console).
 */
export function useIsAdmin() {
  const { userId } = useAccount();
  const [admin, setAdmin] = useState<{ userId: string; value: boolean } | null>(null);

  useEffect(() => {
    if (!supabase || !userId) return;
    let alive = true;
    supabase
      .from('admins')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data }) => alive && setAdmin({ userId, value: !!data }));
    return () => {
      alive = false;
    };
  }, [userId]);

  return !!userId && admin?.userId === userId && admin.value;
}
