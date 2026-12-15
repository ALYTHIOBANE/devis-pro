/**
 * Attribution des numéros de devis et de factures.
 *
 * - Connecté : le serveur attribue le numéro (fonction SQL atomique allocate_doc_number),
 *   ce qui garantit une séquence unique et continue sur tous les appareils.
 *   Une connexion Internet est donc nécessaire pour émettre un document.
 * - Sans compte : un seul appareil, le compteur local suffit.
 */
import { assignNumber, getState, numberPrefix } from './store';
import { supabase } from './supabase';
import { getAccount } from './account';
import type { Doc } from './types';

export class NumberingOfflineError extends Error {
  constructor() {
    super('Connexion Internet requise pour attribuer un numéro à ce document. Réessayez une fois connecté.');
  }
}

/** Retourne le document numéroté (le numérote si ce n'est pas encore fait). */
export async function ensureNumber(docId: string): Promise<Doc> {
  const doc = getState().docs.find((d) => d.id === docId);
  if (!doc) throw new Error('Document introuvable');
  if (doc.number) return doc;

  const prefix = numberPrefix(doc.type);
  const floor = getState().settings.counters[prefix] ?? 0;
  // Données rattachées à un compte (même si la session n'est pas encore restaurée) : numéro serveur obligatoire.
  const userId = getAccount().userId ?? getState().sync.userId;

  let n: number;
  if (supabase && userId) {
    const { data, error } = await supabase.rpc('allocate_doc_number', { p_prefix: prefix, p_floor: floor });
    if (error || typeof data !== 'number') {
      console.warn('[numérotation] échec', error);
      throw new NumberingOfflineError();
    }
    n = data;
  } else {
    n = floor + 1;
  }

  // Un autre appareil a pu numéroter ce document entre-temps (via la synchro).
  const fresh = getState().docs.find((d) => d.id === docId);
  if (fresh?.number) return fresh;
  return assignNumber(docId, prefix, n);
}
